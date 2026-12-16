import { createHash, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateVAPIDKeys } from 'web-push'
import { createApp } from '../server/app.ts'
import { clientIp, RateLimiter } from '../server/security.ts'
import { openDb } from '../server/db.ts'

const ORIGIN = 'https://sleep.example.com'

function setup() {
  const db = openDb(':memory:')
  const app = createApp(db, { origin: ORIGIN, proxyHops: 0, accounts: true, vapid: { ...generateVAPIDKeys(), subject: 'mailto:a@example.com' }, google: null, staticDir: null })
  const login = (name: string) => {
    const id = randomUUID()
    const token = randomUUID()
    db.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, 0)').run(id, name)
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 864e5)
    return { cookie: `__Host-ss=${token}` }
  }
  const req = (path: string, init: RequestInit & { cookie?: string } = {}) =>
    app.request(path, {
      ...init,
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.headers as object) },
    })
  return { db, app, login, req }
}

const night = (id = randomUUID()) => ({
  version: 1,
  id,
  startedAt: '2026-11-26T22:00:00.000Z',
  endedAt: '2026-11-27T06:00:00.000Z',
  wave: Buffer.from(new Int16Array([10, -10, 20]).buffer).toString('base64'),
  moves: [[12, 3]],
  summary: { tracked: 28800, rate: { avg: 14, min: 12, max: 17 }, perMinute: [14, null], events: [{ t: 100, dur: 14, kind: 'pause' }], eventsPerHour: 0.1, longest: 14, restless: 1 },
})

test('sends strict security headers', async () => {
  const { req } = setup()
  const res = await req('/api/me')
  assert.equal(res.status, 200)
  const csp = res.headers.get('content-security-policy') ?? ''
  assert.match(csp, /default-src 'self'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(res.headers.get('permissions-policy') ?? '', /microphone=\(self\)/)
  assert.match(res.headers.get('strict-transport-security') ?? '', /max-age/)
  assert.equal(res.headers.get('cache-control'), 'no-store')
})

test('requires a session for night data', async () => {
  const { req } = setup()
  assert.equal((await req('/api/nights')).status, 401)
  assert.equal((await req('/api/nights/x', { cookie: '__Host-ss=forged' })).status, 401)
})

test('blocks cross-origin and non-JSON writes', async () => {
  const { req, login } = setup()
  const { cookie } = login('a')
  const n = night()
  const evil = await req(`/api/nights/${n.id}`, { method: 'PUT', cookie, body: JSON.stringify(n), headers: { origin: 'https://evil.example' } })
  assert.equal(evil.status, 403)
  const form = await req(`/api/nights/${n.id}`, { method: 'PUT', cookie, body: 'x=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
  assert.equal(form.status, 400)
})

test('stores nights per user and hides other users’ nights', async () => {
  const { req, login } = setup()
  const a = login('a')
  const b = login('b')
  const n = night()
  assert.equal((await req(`/api/nights/${n.id}`, { method: 'PUT', cookie: a.cookie, body: JSON.stringify(n) })).status, 200)
  const got = await req(`/api/nights/${n.id}`, { cookie: a.cookie })
  assert.deepEqual(await got.json(), n)
  // b cannot read, overwrite or delete a's night
  assert.equal((await req(`/api/nights/${n.id}`, { cookie: b.cookie })).status, 404)
  assert.equal((await req(`/api/nights/${n.id}`, { method: 'PUT', cookie: b.cookie, body: JSON.stringify(n) })).status, 404)
  await req(`/api/nights/${n.id}`, { method: 'DELETE', cookie: b.cookie })
  assert.equal((await req(`/api/nights/${n.id}`, { cookie: a.cookie })).status, 200)
  assert.deepEqual(((await (await req('/api/nights', { cookie: b.cookie })).json()) as { nights: unknown[] }).nights, [])
})

test('a deleted night leaves a tombstone that its owner sees and that blocks re-uploads', async () => {
  const { req, login, db } = setup()
  const a = login('a')
  const b = login('b')
  const n = night()
  const list = async (cookie: string) => (await (await req('/api/nights', { cookie })).json()) as { nights: { id: string }[]; deleted: string[] }
  await req(`/api/nights/${n.id}`, { method: 'PUT', cookie: a.cookie, body: JSON.stringify(n) })
  await req(`/api/nights/${n.id}`, { method: 'DELETE', cookie: b.cookie }) // not b's: no effect
  assert.deepEqual(await list(b.cookie), { nights: [], deleted: [] })
  assert.equal((await req(`/api/nights/${n.id}`, { method: 'DELETE', cookie: a.cookie })).status, 200)
  assert.deepEqual(await list(a.cookie), { nights: [], deleted: [n.id] })
  // A device that missed the deletion cannot bring the night back.
  assert.equal((await req(`/api/nights/${n.id}`, { method: 'PUT', cookie: a.cookie, body: JSON.stringify(n) })).status, 410)
  // Deleting the account removes its tombstones too.
  await req('/api/me', { method: 'DELETE', cookie: a.cookie })
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM deleted_nights').get() as { n: number }).n, 0)
})

test('rejects malformed nights', async () => {
  const { req, login } = setup()
  const { cookie } = login('a')
  const n = night()
  const bad = [{ ...n, extra: 1 }, { ...n, wave: '***' }, { ...n, summary: { ...n.summary, events: [{ t: -1, dur: 5, kind: 'pause' }] } }, { ...n, id: randomUUID() }]
  for (const body of bad) assert.equal((await req(`/api/nights/${n.id}`, { method: 'PUT', cookie, body: JSON.stringify(body) })).status, 400)
})

test('only accepts real push services', async () => {
  const { req, login } = setup()
  const { cookie } = login('a')
  const sub = (endpoint: string) => JSON.stringify({ subscription: { endpoint, keys: { p256dh: 'k', auth: 'a' } }, reminder: '22:30', timeZone: 'Asia/Kolkata' })
  assert.equal((await req('/api/push/subscribe', { method: 'POST', cookie, body: sub('http://169.254.169.254/latest') })).status, 400)
  assert.equal((await req('/api/push/subscribe', { method: 'POST', cookie, body: sub('https://evil.com/fcm.googleapis.com') })).status, 400)
  assert.equal((await req('/api/push/subscribe', { method: 'POST', cookie, body: sub('https://fcm.googleapis.com/fcm/send/abc') })).status, 200)
})

test('passkey challenges are single-use and verified', async () => {
  const { req } = setup()
  const opt = await req('/api/auth/register/options', { method: 'POST', body: JSON.stringify({ name: 'Sam' }) })
  assert.equal(opt.status, 200)
  assert.ok(((await opt.json()) as { challenge: string }).challenge)
  const chal = opt.headers.get('set-cookie')!.split(';')[0]
  const fake = JSON.stringify({ id: 'abc', rawId: 'abc', type: 'public-key', response: { clientDataJSON: 'x', attestationObject: 'y' } })
  assert.equal((await req('/api/auth/register/verify', { method: 'POST', body: fake, cookie: chal })).status, 400)
  // the same challenge cannot be replayed
  assert.equal((await req('/api/auth/register/verify', { method: 'POST', body: fake, cookie: chal })).status, 400)
})

test('health check and unknown API paths', async () => {
  const { req } = setup()
  assert.equal((await req('/api/health')).status, 200)
  assert.equal((await req('/api/nope')).status, 404)
})

test('push routes need a session', async () => {
  const { req } = setup()
  assert.equal((await req('/api/push/test', { method: 'POST', body: '{}' })).status, 401)
})

test('the client address comes from the trusted proxy hop, not from what the client wrote', () => {
  // The client sent "6.6.6.6"; one trusted proxy appended the address it saw.
  assert.equal(clientIp('6.6.6.6, 203.0.113.7', '10.0.0.1', 1), '203.0.113.7')
  assert.equal(clientIp('6.6.6.6, 203.0.113.7, 10.1.1.1', '10.0.0.1', 2), '203.0.113.7')
  assert.equal(clientIp('6.6.6.6', '10.0.0.1', 0), '10.0.0.1') // no proxy trusted: the header is ignored
  assert.equal(clientIp('203.0.113.7', '10.0.0.1', 2), '10.0.0.1') // fewer entries than proxies
  assert.equal(clientIp(undefined, undefined, 1), 'unknown')
})

test('a client cannot dodge the sign-in limit by faking X-Forwarded-For', async () => {
  const app = createApp(openDb(':memory:'), { origin: ORIGIN, proxyHops: 1, accounts: true, vapid: null, google: null, staticDir: null })
  const hit = (fake: string, real: string) => app.request('/api/auth/nope', { headers: { 'x-forwarded-for': `${fake}, ${real}` } })
  for (let i = 0; i < 20; i++) assert.equal((await hit(`6.6.6.${i}`, '203.0.113.7')).status, 404)
  assert.equal((await hit('6.6.6.99', '203.0.113.7')).status, 429)
  assert.equal((await hit('6.6.6.99', '198.51.100.2')).status, 404) // someone else is unaffected
})

test('demo mode turns accounts, sync and reminders off', async () => {
  const app = createApp(openDb(':memory:'), { origin: ORIGIN, proxyHops: 0, accounts: false, vapid: null, google: null, staticDir: null })
  assert.deepEqual(await (await app.request('/api/me')).json(), { user: null, pushKey: null, googleSignIn: false, accounts: false })
  const headers = { origin: ORIGIN, 'content-type': 'application/json' }
  for (const [method, path] of [['POST', '/api/auth/register/options'], ['GET', '/api/nights'], ['POST', '/api/push/subscribe'], ['DELETE', '/api/me']])
    assert.equal((await app.request(path, { method, headers, body: method === 'POST' ? '{}' : undefined })).status, 404, `${method} ${path}`)
})

test('rate limiter caps a window', () => {
  const rl = new RateLimiter(2, 1000)
  assert.deepEqual([rl.take('a', 0), rl.take('a', 1), rl.take('a', 2), rl.take('a', 1001)], [true, true, false, true])
})
