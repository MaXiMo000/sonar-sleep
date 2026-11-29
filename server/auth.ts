// Passkey (WebAuthn) sign-up and sign-in, and cookie sessions.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
} from '@simplewebauthn/server'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { DB } from './db.ts'
import { fail, parseBody, type Env, type Guard } from './http.ts'
import { credentialSchema, nameSchema } from './schemas.ts'

const SESSION_MS = 30 * 864e5
const CHALLENGE_MS = 5 * 60_000

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export type User = { id: string; name: string }

/** Account details for the signed-in user's settings screen. */
export function profile(db: DB, userId: string) {
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email,
        (SELECT COUNT(*) FROM credentials WHERE user_id = u.id) AS passkeys,
        EXISTS (SELECT 1 FROM identities WHERE user_id = u.id AND provider = 'google') AS google
       FROM users u WHERE u.id = ?`,
    )
    .get(userId) as { id: string; name: string; email: string | null; passkeys: number; google: number } | undefined
  return row && { id: row.id, name: row.name, email: row.email, passkeys: row.passkeys, google: !!row.google }
}

export function createAuth(db: DB, origin: string) {
  const secure = origin.startsWith('https://')
  const rpID = new URL(origin).hostname
  const sessionCookie = secure ? '__Host-ss' : 'ss'
  const challengeCookie = secure ? '__Host-ss_c' : 'ss_c'
  const cookieOpts = { httpOnly: true, secure, sameSite: 'Strict', path: '/' } as const

  // Tokens are stored only as hashes, so a database leak does not leak sessions.
  const setSessionCookie = (c: Context, token: string) => setCookie(c, sessionCookie, token, { ...cookieOpts, maxAge: SESSION_MS / 1000 })
  const startSession = (c: Context, userId: string) => {
    const token = randomBytes(32).toString('base64url')
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, Date.now() + SESSION_MS)
    setSessionCookie(c, token)
  }

  /** The signed-in user, sliding the session forward once it is past halfway. */
  const currentUser = (c: Context): User | null => {
    const token = getCookie(c, sessionCookie)
    if (!token) return null
    const hash = sha256(token)
    const row = db
      .prepare('SELECT s.user_id AS id, s.expires_at AS exp, u.name AS name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
      .get(hash) as { id: string; exp: number; name: string } | undefined
    const now = Date.now()
    if (!row || row.exp < now) return null
    if (row.exp - now < SESSION_MS / 2) {
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(now + SESSION_MS, hash)
      setSessionCookie(c, token)
    }
    return { id: row.id, name: row.name }
  }

  const requireUser: Guard = async (c, next) => {
    const u = currentUser(c)
    if (!u) return fail(c, 401, 'Sign in first')
    c.set('userId', u.id)
    await next()
  }

  // Single-use challenge, bound to this browser by an HttpOnly cookie.
  const saveChallenge = (c: Context, purpose: 'register' | 'login', challenge: string, userId: string | null = null, name: string | null = null) => {
    const id = randomBytes(24).toString('base64url')
    db.prepare('INSERT INTO challenges (id, purpose, challenge, user_id, name, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id, purpose, challenge, userId, name, Date.now() + CHALLENGE_MS,
    )
    setCookie(c, challengeCookie, id, { ...cookieOpts, maxAge: CHALLENGE_MS / 1000 })
  }
  const takeChallenge = (c: Context, purpose: 'register' | 'login') => {
    const id = getCookie(c, challengeCookie)
    deleteCookie(c, challengeCookie, cookieOpts)
    if (!id) return null
    const row = db.prepare('DELETE FROM challenges WHERE id = ? RETURNING purpose, challenge, user_id, name, expires_at').get(id) as
      | { purpose: string; challenge: string; user_id: string | null; name: string | null; expires_at: number }
      | undefined
    return row && row.purpose === purpose && row.expires_at > Date.now() ? row : null
  }

  const routes = new Hono<Env>()

  // Signed out: creates a new account. Signed in: adds a passkey to the current account.
  routes.post('/register/options', async (c) => {
    const signedIn = currentUser(c)
    const body = signedIn ? null : await parseBody(c, nameSchema)
    if (!signedIn && !body) return fail(c, 400, 'Name must be 1–40 characters')
    const userId = signedIn?.id ?? randomUUID()
    const name = signedIn?.name ?? body!.name
    const existing = db.prepare('SELECT id, transports FROM credentials WHERE user_id = ?').all(userId) as { id: string; transports: string }[]
    const options = await generateRegistrationOptions({
      rpName: 'Sonar Sleep',
      rpID,
      userName: name,
      userDisplayName: name,
      userID: new TextEncoder().encode(userId),
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      excludeCredentials: existing.map((e) => ({ id: e.id, transports: JSON.parse(e.transports) as AuthenticatorTransport[] })),
    })
    saveChallenge(c, 'register', options.challenge, userId, name)
    return c.json(options)
  })

  routes.post('/register/verify', async (c) => {
    const body = await parseBody(c, credentialSchema)
    const chal = takeChallenge(c, 'register')
    if (!body || !chal?.user_id || !chal.name) return fail(c, 400, 'Sign-up expired, try again')
    const result = await verifyRegistrationResponse({
      response: body as never,
      expectedChallenge: chal.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
    }).catch(() => null)
    if (!result?.verified || !result.registrationInfo) return fail(c, 400, 'Could not verify the passkey')
    const cred = result.registrationInfo.credential
    const now = Date.now()
    const exists = db.prepare('SELECT 1 FROM users WHERE id = ?').get(chal.user_id)
    // Adding to an existing account needs that account's own session, not just the challenge.
    if (exists && currentUser(c)?.id !== chal.user_id) return fail(c, 401, 'Sign in first')
    if (!exists) db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').run(chal.user_id, chal.name, now)
    db.prepare('INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      cred.id, chal.user_id, cred.publicKey, cred.counter, JSON.stringify(cred.transports ?? []), now,
    )
    if (!exists) startSession(c, chal.user_id)
    return c.json({ user: { id: chal.user_id, name: chal.name } })
  })

  routes.post('/login/options', async (c) => {
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' })
    saveChallenge(c, 'login', options.challenge)
    return c.json(options)
  })

  routes.post('/login/verify', async (c) => {
    const body = await parseBody(c, credentialSchema)
    const chal = takeChallenge(c, 'login')
    if (!body || !chal) return fail(c, 400, 'Sign-in expired, try again')
    const row = db
      .prepare('SELECT c.id, c.user_id, c.public_key, c.counter, c.transports, u.name FROM credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
      .get(body.id) as { id: string; user_id: string; public_key: Uint8Array; counter: number; transports: string; name: string } | undefined
    if (!row) return fail(c, 401, 'Passkey not recognised')
    const result = await verifyAuthenticationResponse({
      response: body as never,
      expectedChallenge: chal.challenge,
      expectedOrigin: origin,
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

  routes.post('/logout', (c) => {
    const token = getCookie(c, sessionCookie)
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    deleteCookie(c, sessionCookie, cookieOpts)
    return c.json({ ok: true })
  })

  /** Deletes the account and, through foreign-key cascades, everything it owns. */
  const deleteAccount = (c: Context<Env>) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(c.get('userId'))
    deleteCookie(c, sessionCookie, cookieOpts)
    return c.json({ ok: true })
  }

  return { routes, currentUser, requireUser, deleteAccount, startSession, secure }
}
