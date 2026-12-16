import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.ts'
import { openDb } from '../server/db.ts'
import { validClaims } from '../server/google.ts'

const ORIGIN = 'https://sleep.example.com'
const google = { clientId: 'client-123.apps.googleusercontent.com', clientSecret: 'test-secret' }

function setup() {
  const db = openDb(':memory:')
  const app = createApp(db, { origin: ORIGIN, proxyHops: 0, accounts: true, vapid: null, google, staticDir: null })
  return { db, app }
}

const idToken = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`

/** Runs start → Google → callback, with Google's token endpoint replaced by `tokenClaims`. */
async function signIn(app: ReturnType<typeof setup>['app'], tokenClaims: (nonce: string) => object, opts: { state?: string } = {}) {
  const start = await app.request('/api/auth/google/start')
  const auth = new URL(start.headers.get('location')!)
  const cookie = start.headers.get('set-cookie')!.split(';')[0]
  const nonce = auth.searchParams.get('nonce')!
  const real = globalThis.fetch
  let tokenBody: URLSearchParams | null = null
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    tokenBody = new URLSearchParams(init.body as string)
    return new Response(JSON.stringify({ id_token: idToken(tokenClaims(nonce)) }), { status: 200 })
  }) as typeof fetch
  try {
    const cb = await app.request(`/api/auth/google/callback?code=abc&state=${opts.state ?? auth.searchParams.get('state')}`, { headers: { cookie } })
    return { start, auth, cb, tokenBody: tokenBody as URLSearchParams | null, session: cb.headers.getSetCookie().find((c) => c.startsWith('__Host-ss='))?.split(';')[0] }
  } finally {
    globalThis.fetch = real
  }
}

const good = (sub = 'g-1') => (nonce: string) => ({
  iss: 'https://accounts.google.com', aud: google.clientId, exp: Date.now() / 1000 + 300, nonce, sub,
  email: 'sam@example.com', email_verified: true, given_name: 'Sam',
})

test('start sends the browser to Google with PKCE, state and nonce', async () => {
  const { app } = setup()
  const { start, auth } = await signIn(app, good())
  assert.equal(start.status, 302)
  assert.equal(auth.origin + auth.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(auth.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/google/callback`)
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(auth.searchParams.get('scope'), 'openid email profile')
  assert.match(start.headers.get('set-cookie')!, /HttpOnly.*Secure.*SameSite=Lax|SameSite=Lax.*Secure/i)
})

test('callback signs in, creates the account once, and reuses it next time', async () => {
  const { app, db } = setup()
  const first = await signIn(app, good())
  assert.equal(first.cb.headers.get('location'), '/#/account/welcome')
  assert.ok(first.session)
  assert.equal(first.tokenBody?.get('code_verifier')?.length, 64) // PKCE verifier was sent
  const me = (await (await app.request('/api/me', { headers: { cookie: first.session! } })).json()) as { user: { name: string; email: string; google: boolean } }
  assert.deepEqual([me.user.name, me.user.email, me.user.google], ['Sam', 'sam@example.com', true])
  await signIn(app, good())
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, 1)
})

test('callback rejects a forged state, a wrong audience and a replayed nonce', async () => {
  const { app, db } = setup()
  assert.equal((await signIn(app, good(), { state: 'forged' })).cb.headers.get('location'), '/#/account/expired')
  assert.equal((await signIn(app, (n) => ({ ...good()(n), aud: 'someone-else' }))).cb.headers.get('location'), '/#/account/failed')
  assert.equal((await signIn(app, (n) => ({ ...good()(n), nonce: n + 'x' }))).cb.headers.get('location'), '/#/account/failed')
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n, 0)
})

test('a user who cancels at Google is told so', async () => {
  const { app } = setup()
  const start = await app.request('/api/auth/google/start')
  const cookie = start.headers.get('set-cookie')!.split(';')[0]
  const cb = await app.request('/api/auth/google/callback?error=access_denied', { headers: { cookie } })
  assert.equal(cb.headers.get('location'), '/#/account/cancelled')
})

test('id token claims are checked strictly', () => {
  const claims = (over: object = {}) => ({ iss: 'accounts.google.com', aud: 'a', exp: 2000, nonce: 'n', sub: 's', ...over })
  assert.equal(validClaims(claims(), 'a', 'n', 1_000_000), true)
  assert.equal(validClaims(claims({ iss: 'https://evil.example' }), 'a', 'n', 1_000_000), false)
  assert.equal(validClaims(claims(), 'a', 'n', 3_000_000), false) // expired
  assert.equal(validClaims(claims({ sub: '' }), 'a', 'n', 1_000_000), false)
})

test('Google routes are off when not configured', async () => {
  const db = openDb(':memory:')
  const app = createApp(db, { origin: ORIGIN, proxyHops: 0, accounts: true, vapid: null, google: null, staticDir: null })
  assert.equal((await app.request('/api/auth/google/start')).status, 404)
  assert.equal(((await (await app.request('/api/me')).json()) as { googleSignIn: boolean }).googleSignIn, false)
})
