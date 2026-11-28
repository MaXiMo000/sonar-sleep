import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HttpBindings } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
} from '@simplewebauthn/server'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import type { z } from 'zod'
import type { DB } from './db.ts'
import { sendPush, type Vapid } from './push.ts'
import { credentialSchema, nameSchema, nightSchema, subscribeSchema, unsubscribeSchema } from './schemas.ts'

export type Config = {
  origin: string
  trustProxy: boolean
  vapid: Vapid | null
  /** Built frontend to serve, or null in development (Vite serves it). */
  staticDir: string | null
}

type Env = { Bindings: Partial<HttpBindings>; Variables: { userId: string } }

const SESSION_DAYS = 30
const MAX_NIGHTS = 3650

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** Fixed-window counter per key. shortcut: in-memory, single process; use a shared store if you run several instances. */
export class RateLimiter {
  private hits = new Map<string, { n: number; reset: number }>()
  private limit: number
  private windowMs: number
  constructor(limit: number, windowMs: number) {
    this.limit = limit
    this.windowMs = windowMs
  }
  take(key: string, now = Date.now()): boolean {
    if (this.hits.size > 50_000) for (const [k, v] of this.hits) if (v.reset < now) this.hits.delete(k)
    const h = this.hits.get(key)
    if (!h || h.reset < now) {
      this.hits.set(key, { n: 1, reset: now + this.windowMs })
      return true
    }
    return ++h.n <= this.limit
  }
}

export function createApp(db: DB, cfg: Config) {
  const app = new Hono<Env>()
  const secure = cfg.origin.startsWith('https://')
  const rpID = new URL(cfg.origin).hostname
  const sessionCookie = secure ? '__Host-ss' : 'ss'
  const challengeCookie = secure ? '__Host-ss_c' : 'ss_c'
  const cookieOpts = { httpOnly: true, secure, sameSite: 'Strict', path: '/' } as const
  const apiLimit = new RateLimiter(240, 60_000)
  const authLimit = new RateLimiter(20, 60_000)

  const clientIp = (c: Context<Env>) => {
    const fwd = cfg.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() : undefined
    return fwd || c.env?.incoming?.socket?.remoteAddress || 'unknown'
  }
  const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503, error: string) => c.json({ error }, status)
  async function parse<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
    const body = await c.req.json().catch(() => undefined)
    const r = schema.safeParse(body)
    return r.success ? r.data : null
  }

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      permissionsPolicy: { microphone: ['self'], camera: [], geolocation: [], payment: [], usb: [] },
      strictTransportSecurity: secure ? 'max-age=63072000; includeSubDomains' : false,
      referrerPolicy: 'no-referrer',
    }),
  )

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const ip = clientIp(c)
    if (!apiLimit.take(ip)) return fail(c, 429, 'Too many requests, slow down')
    if (c.req.path.startsWith('/api/auth/') && !authLimit.take(ip)) return fail(c, 429, 'Too many sign-in attempts, try again in a minute')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      // CSRF: same-origin only, JSON only (on top of SameSite=Strict cookies).
      if (c.req.header('origin') !== cfg.origin) return fail(c, 403, 'Cross-origin request blocked')
      if (c.req.method !== 'DELETE' && !c.req.header('content-type')?.startsWith('application/json')) return fail(c, 400, 'Expected JSON')
    }
    await next()
  })
  app.use('/api/*', bodyLimit({ maxSize: 1024 * 1024, onError: (c) => fail(c, 413, 'Request too large') }))

  // ---- sessions ----
  const startSession = (c: Context, userId: string) => {
    const token = randomBytes(32).toString('base64url')
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, Date.now() + SESSION_DAYS * 864e5)
    setCookie(c, sessionCookie, token, { ...cookieOpts, maxAge: SESSION_DAYS * 86400 })
  }
  const currentUser = (c: Context) => {
    const token = getCookie(c, sessionCookie)
    if (!token) return null
    const row = db
      .prepare('SELECT s.user_id AS id, s.expires_at AS exp, u.name AS name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
      .get(sha256(token)) as { id: string; exp: number; name: string } | undefined
    if (!row || row.exp < Date.now()) return null
    if (row.exp - Date.now() < (SESSION_DAYS / 2) * 864e5) {
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() + SESSION_DAYS * 864e5, sha256(token))
      setCookie(c, sessionCookie, token, { ...cookieOpts, maxAge: SESSION_DAYS * 86400 })
    }
    return { id: row.id, name: row.name }
  }
  const requireUser: MiddlewareHandler<Env> = async (c, next) => {
    const u = currentUser(c)
    if (!u) return fail(c, 401, 'Sign in first')
    c.set('userId', u.id)
    await next()
  }

  // Single-use challenge, bound to this browser by an HttpOnly cookie.
  const saveChallenge = (c: Context, purpose: string, challenge: string, userId: string | null = null, name: string | null = null) => {
    const id = randomBytes(24).toString('base64url')
    db.prepare('INSERT INTO challenges (id, purpose, challenge, user_id, name, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id, purpose, challenge, userId, name, Date.now() + 5 * 60_000,
    )
    setCookie(c, challengeCookie, id, { ...cookieOpts, maxAge: 300 })
  }
  const takeChallenge = (c: Context, purpose: string) => {
    const id = getCookie(c, challengeCookie)
    deleteCookie(c, challengeCookie, cookieOpts)
    if (!id) return null
    const row = db.prepare('DELETE FROM challenges WHERE id = ? RETURNING purpose, challenge, user_id, name, expires_at').get(id) as
      | { purpose: string; challenge: string; user_id: string | null; name: string | null; expires_at: number }
      | undefined
    return row && row.purpose === purpose && row.expires_at > Date.now() ? row : null
  }

  app.get('/api/me', (c) => c.json({ user: currentUser(c), pushKey: cfg.vapid?.publicKey ?? null }))

  app.post('/api/auth/register/options', async (c) => {
    const body = await parse(c, nameSchema)
    if (!body) return fail(c, 400, 'Name must be 1–40 characters')
    const userId = randomUUID()
    const options = await generateRegistrationOptions({
      rpName: 'Sonar Sleep',
      rpID,
      userName: body.name,
      userDisplayName: body.name,
      userID: new TextEncoder().encode(userId),
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
    })
    saveChallenge(c, 'register', options.challenge, userId, body.name)
    return c.json(options)
  })

  app.post('/api/auth/register/verify', async (c) => {
    const body = await parse(c, credentialSchema)
    const chal = takeChallenge(c, 'register')
    if (!body || !chal?.user_id || !chal.name) return fail(c, 400, 'Sign-up expired, try again')
    const result = await verifyRegistrationResponse({
      response: body as never,
      expectedChallenge: chal.challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: rpID,
    }).catch(() => null)
    if (!result?.verified || !result.registrationInfo) return fail(c, 400, 'Could not verify the passkey')
    const cred = result.registrationInfo.credential
    const now = Date.now()
    db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').run(chal.user_id, chal.name, now)
    db.prepare('INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      cred.id, chal.user_id, cred.publicKey, cred.counter, JSON.stringify(cred.transports ?? []), now,
    )
    startSession(c, chal.user_id)
    return c.json({ user: { id: chal.user_id, name: chal.name } })
  })

  app.post('/api/auth/login/options', async (c) => {
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' })
    saveChallenge(c, 'login', options.challenge)
    return c.json(options)
  })

  app.post('/api/auth/login/verify', async (c) => {
    const body = await parse(c, credentialSchema)
    const chal = takeChallenge(c, 'login')
    if (!body || !chal) return fail(c, 400, 'Sign-in expired, try again')
    const row = db.prepare('SELECT c.id, c.user_id, c.public_key, c.counter, c.transports, u.name FROM credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?').get(body.id) as
      | { id: string; user_id: string; public_key: Uint8Array; counter: number; transports: string; name: string }
      | undefined
    if (!row) return fail(c, 401, 'Passkey not recognised')
    const result = await verifyAuthenticationResponse({
      response: body as never,
      expectedChallenge: chal.challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: rpID,
      credential: {
        id: row.id,
        publicKey: new Uint8Array(row.public_key),
        counter: row.counter,
        transports: JSON.parse(row.transports) as AuthenticatorTransport[],
      },
    }).catch(() => null)
    if (!result?.verified) return fail(c, 401, 'Passkey not recognised')
    db.prepare('UPDATE credentials SET counter = ? WHERE id = ?').run(result.authenticationInfo.newCounter, row.id)
    startSession(c, row.user_id)
    return c.json({ user: { id: row.user_id, name: row.name } })
  })

  app.post('/api/auth/logout', (c) => {
    const token = getCookie(c, sessionCookie)
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    deleteCookie(c, sessionCookie, cookieOpts)
    return c.json({ ok: true })
  })

  app.delete('/api/me', requireUser, (c) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(c.get('userId'))
    deleteCookie(c, sessionCookie, cookieOpts)
    return c.json({ ok: true })
  })

  // ---- nights ----
  app.get('/api/nights', requireUser, (c) => {
    const rows = db.prepare('SELECT id, updated_at FROM nights WHERE user_id = ? ORDER BY started_at DESC').all(c.get('userId')) as { id: string; updated_at: number }[]
    return c.json({ nights: rows.map((r) => ({ id: r.id, updatedAt: r.updated_at })) })
  })

  app.get('/api/nights/:id', requireUser, (c) => {
    const row = db.prepare('SELECT data FROM nights WHERE id = ? AND user_id = ?').get(c.req.param('id'), c.get('userId')) as { data: string } | undefined
    return row ? c.body(row.data, 200, { 'Content-Type': 'application/json' }) : fail(c, 404, 'Not found')
  })

  app.put('/api/nights/:id', requireUser, async (c) => {
    const night = await parse(c, nightSchema)
    if (!night || night.id !== c.req.param('id')) return fail(c, 400, 'Invalid night data')
    const userId = c.get('userId')
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM nights WHERE user_id = ?').get(userId) as { n: number }
    if (n >= MAX_NIGHTS) return fail(c, 409, 'Storage limit reached, delete old nights first')
    const r = db
      .prepare(
        `INSERT INTO nights (id, user_id, started_at, data, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, started_at = excluded.started_at, updated_at = excluded.updated_at
         WHERE nights.user_id = excluded.user_id`,
      )
      .run(night.id, userId, night.startedAt, JSON.stringify(night), Date.now())
    // Zero changes means the id belongs to someone else; answer as if it does not exist.
    return r.changes ? c.json({ ok: true }) : fail(c, 404, 'Not found')
  })

  app.delete('/api/nights/:id', requireUser, (c) => {
    db.prepare('DELETE FROM nights WHERE id = ? AND user_id = ?').run(c.req.param('id'), c.get('userId'))
    return c.json({ ok: true })
  })

  // ---- push ----
  app.post('/api/push/subscribe', requireUser, async (c) => {
    if (!cfg.vapid) return fail(c, 503, 'Notifications are not configured on this server')
    const body = await parse(c, subscribeSchema)
    if (!body) return fail(c, 400, 'Invalid subscription')
    const { endpoint, keys } = body.subscription
    db.prepare(
      `INSERT INTO push_subs (endpoint, user_id, keys, reminder, tz) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, keys = excluded.keys, reminder = excluded.reminder, tz = excluded.tz, last_sent = NULL`,
    ).run(endpoint, c.get('userId'), JSON.stringify(keys), body.reminder, body.timeZone)
    return c.json({ ok: true })
  })

  app.post('/api/push/unsubscribe', requireUser, async (c) => {
    const body = await parse(c, unsubscribeSchema)
    if (!body) return fail(c, 400, 'Invalid request')
    db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(body.endpoint, c.get('userId'))
    return c.json({ ok: true })
  })

  app.post('/api/push/test', requireUser, async (c) => {
    if (!cfg.vapid) return fail(c, 503, 'Notifications are not configured on this server')
    const subs = db.prepare('SELECT endpoint, keys FROM push_subs WHERE user_id = ?').all(c.get('userId')) as { endpoint: string; keys: string }[]
    if (!subs.length) return fail(c, 404, 'No device is subscribed')
    await Promise.all(subs.map((s) => sendPush(db, cfg.vapid!, s, { title: 'Sonar Sleep', body: 'Notifications are working.', url: '/#/settings' })))
    return c.json({ ok: true, sent: subs.length })
  })

  app.all('/api/*', (c) => fail(c, 404, 'Not found'))

  // ---- frontend ----
  if (cfg.staticDir) {
    const root = cfg.staticDir
    const index = readFileSync(join(root, 'index.html'), 'utf8')
    app.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
    })
    app.use('/sw.js', async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-cache')
    })
    app.use('*', serveStatic({ root }))
    app.get('*', (c) => c.html(index, 200, { 'Cache-Control': 'no-cache' }))
  }

  app.onError((err, c) => {
    console.error(err)
    return c.json({ error: 'Something went wrong' }, 500)
  })

  return app
}
