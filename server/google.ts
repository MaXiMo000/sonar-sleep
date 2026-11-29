// "Continue with Google": OpenID Connect authorization-code flow with PKCE.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { DB } from './db.ts'
import type { Env } from './http.ts'

export type GoogleConfig = { clientId: string; clientSecret: string }

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const FLOW_MS = 10 * 60_000

type Claims = { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean; given_name?: string; name?: string }

const b64url = (buf: Buffer) => buf.toString('base64url')

/**
 * Checks the ID token's claims. The token comes straight from Google's token
 * endpoint over TLS, which OpenID Connect accepts in place of checking its
 * signature (Core §3.1.3.7).
 */
export function validClaims(c: Claims, clientId: string, nonce: string, now = Date.now()): c is Claims & { sub: string } {
  return (
    ISSUERS.includes(c.iss ?? '') &&
    c.aud === clientId &&
    typeof c.exp === 'number' &&
    c.exp * 1000 > now &&
    c.nonce === nonce &&
    typeof c.sub === 'string' &&
    c.sub.length > 0
  )
}

function decodeIdToken(token: unknown): Claims | null {
  if (typeof token !== 'string') return null
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Claims
  } catch {
    return null
  }
}

export function googleRoutes(db: DB, origin: string, google: GoogleConfig, auth: { startSession: (c: Context, userId: string) => void; secure: boolean }) {
  const routes = new Hono<Env>()
  const redirectUri = `${origin}/api/auth/google/callback`
  // Lax, not Strict: the callback is a top-level navigation coming back from Google.
  const flowCookie = auth.secure ? '__Host-ss_g' : 'ss_g'
  const flowCookieOpts = { httpOnly: true, secure: auth.secure, sameSite: 'Lax', path: '/' } as const

  routes.get('/start', (c) => {
    const state = b64url(randomBytes(24))
    const verifier = b64url(randomBytes(48))
    const nonce = b64url(randomBytes(24))
    db.prepare('INSERT INTO challenges (id, purpose, challenge, expires_at) VALUES (?, ?, ?, ?)').run(
      state, 'google', JSON.stringify({ verifier, nonce }), Date.now() + FLOW_MS,
    )
    setCookie(c, flowCookie, state, { ...flowCookieOpts, maxAge: FLOW_MS / 1000 })
    const params = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })
    return c.redirect(`${AUTH_URL}?${params}`)
  })

  routes.get('/callback', async (c) => {
    const done = (status: string) => c.redirect(`/#/account/${status}`)
    const state = c.req.query('state')
    const cookie = getCookie(c, flowCookie)
    deleteCookie(c, flowCookie, flowCookieOpts)
    if (c.req.query('error')) return done('cancelled')
    // The state must match the one this browser started with (CSRF and replay protection).
    if (!state || state !== cookie) return done('expired')
    const row = db.prepare("DELETE FROM challenges WHERE id = ? AND purpose = 'google' RETURNING challenge, expires_at").get(state) as
      | { challenge: string; expires_at: number }
      | undefined
    const code = c.req.query('code')
    if (!row || row.expires_at < Date.now() || !code) return done('expired')
    const { verifier, nonce } = JSON.parse(row.challenge) as { verifier: string; nonce: string }

    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: google.clientId,
        client_secret: google.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    }).catch(() => null)
    const claims = res?.ok ? decodeIdToken(((await res.json()) as { id_token?: unknown }).id_token) : null
    if (!claims || !validClaims(claims, google.clientId, nonce)) return done('failed')

    const email = claims.email_verified ? (claims.email ?? null) : null
    const linked = db.prepare("SELECT user_id FROM identities WHERE provider = 'google' AND subject = ?").get(claims.sub) as { user_id: string } | undefined
    let userId = linked?.user_id
    if (userId) {
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, userId)
    } else {
      userId = randomUUID()
      const name = (claims.given_name || claims.name || 'Sleeper').slice(0, 40)
      db.prepare('INSERT INTO users (id, name, email, created_at) VALUES (?, ?, ?, ?)').run(userId, name, email, Date.now())
      db.prepare("INSERT INTO identities (provider, subject, user_id) VALUES ('google', ?, ?)").run(claims.sub, userId)
    }
    auth.startSession(c, userId)
    return done('welcome')
  })

  return routes
}
