// Web Push: device subscriptions, test sends, and the daily bedtime reminder.
import { Hono } from 'hono'
import { sendNotification } from 'web-push'
import type { DB } from './db.ts'
import { fail, parseBody, type Env, type Guard } from './http.ts'
import { subscribeSchema, unsubscribeSchema } from './schemas.ts'

export type Vapid = { publicKey: string; privateKey: string; subject: string }
type Sub = { endpoint: string; keys: string }
type Payload = { title: string; body: string; url: string }

async function sendPush(db: DB, vapid: Vapid, sub: Sub, payload: Payload) {
  try {
    await sendNotification({ endpoint: sub.endpoint, keys: JSON.parse(sub.keys) }, JSON.stringify(payload), {
      vapidDetails: vapid,
      TTL: 3600,
      urgency: 'normal',
    })
  } catch (err) {
    const code = (err as { statusCode?: number }).statusCode
    // The browser dropped this subscription; forget it.
    if (code === 404 || code === 410) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(sub.endpoint)
    else console.warn('push failed', code ?? err)
  }
}

export function pushRoutes(db: DB, vapid: Vapid | null, requireUser: Guard) {
  const routes = new Hono<Env>()
  routes.use('*', requireUser)
  routes.use('*', async (c, next) => (vapid ? next() : fail(c, 503, 'Notifications are not configured on this server')))

  routes.post('/subscribe', async (c) => {
    const body = await parseBody(c, subscribeSchema)
    if (!body) return fail(c, 400, 'Invalid subscription')
    const { endpoint, keys } = body.subscription
    db.prepare(
      `INSERT INTO push_subs (endpoint, user_id, keys, reminder, tz) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, keys = excluded.keys, reminder = excluded.reminder, tz = excluded.tz, last_sent = NULL`,
    ).run(endpoint, c.get('userId'), JSON.stringify(keys), body.reminder, body.timeZone)
    return c.json({ ok: true })
  })

  routes.post('/unsubscribe', async (c) => {
    const body = await parseBody(c, unsubscribeSchema)
    if (!body) return fail(c, 400, 'Invalid request')
    db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(body.endpoint, c.get('userId'))
    return c.json({ ok: true })
  })

  routes.post('/test', async (c) => {
    const subs = db.prepare('SELECT endpoint, keys FROM push_subs WHERE user_id = ?').all(c.get('userId')) as Sub[]
    if (!subs.length) return fail(c, 404, 'No device is subscribed')
    await Promise.all(subs.map((s) => sendPush(db, vapid!, s, { title: 'Sonar Sleep', body: 'Notifications are working.', url: '/#/settings' })))
    return c.json({ ok: true, sent: subs.length })
  })

  return routes
}

/** Local HH:MM and YYYY-MM-DD in a time zone. */
function localClock(tz: string, now: Date) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now)
  return { time, date }
}

/** Sends each subscriber's bedtime reminder once per local day. Returns a stop function. */
export function startReminders(db: DB, vapid: Vapid) {
  const tick = async () => {
    const now = new Date()
    const subs = db.prepare('SELECT endpoint, keys, reminder, tz, last_sent FROM push_subs WHERE reminder IS NOT NULL').all() as (Sub & {
      reminder: string
      tz: string
      last_sent: string | null
    })[]
    for (const s of subs) {
      const { time, date } = localClock(s.tz, now)
      if (time !== s.reminder || s.last_sent === date) continue
      db.prepare('UPDATE push_subs SET last_sent = ? WHERE endpoint = ?').run(date, s.endpoint)
      await sendPush(db, vapid, s, { title: 'Time to wind down', body: 'Put your phone on the nightstand and start tonight’s sonar.', url: '/#/tonight' })
    }
  }
  const timer = setInterval(() => void tick().catch((e) => console.error(e)), 20_000)
  return () => clearInterval(timer)
}
