import { sendNotification } from 'web-push'
import type { DB } from './db.ts'

export type Vapid = { publicKey: string; privateKey: string; subject: string }
type Sub = { endpoint: string; keys: string }

export async function sendPush(db: DB, vapid: Vapid, sub: Sub, payload: { title: string; body: string; url: string }) {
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

/** Local HH:MM and date in a time zone. */
export function localClock(tz: string, now: Date) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now)
  return { time, date }
}

/** Sends each subscriber's bedtime reminder once per local day. */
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
