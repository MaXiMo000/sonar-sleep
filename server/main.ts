import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { openDb, prune } from './db.ts'
import { startReminders } from './push.ts'

const env = process.env
const port = Number(env.PORT ?? 8787)
// On Render, the service's own https://…onrender.com address is the default.
const configured = env.ORIGIN || env.RENDER_EXTERNAL_URL
if (env.NODE_ENV === 'production' && !configured) throw new Error('Set ORIGIN to the public URL of the app, e.g. https://sleep.example.com')
const origin = (configured ?? 'http://localhost:5173').replace(/\/$/, '')
if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error('ORIGIN must be scheme://host[:port] with no path')
if (!origin.startsWith('https://') && !/^http:\/\/localhost(:\d+)?$/.test(origin)) throw new Error('ORIGIN must use https outside localhost')

const proxyHops = Number(env.TRUST_PROXY || 0)
if (!Number.isInteger(proxyHops) || proxyHops < 0) throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the app (0, 1, 2…)')

// For hosts that wipe the disk on every restart (Render's Free plan): with no accounts there is
// nothing a restart could lose or orphan, and nights stay on each device.
const demo = env.DEMO_MODE === '1'
if (demo) console.warn('Demo mode: accounts, sync and reminders are off, and the server stores nothing.')

const dataDir = resolve(env.DATA_DIR ?? './data')
if (!demo) mkdirSync(dataDir, { recursive: true, mode: 0o700 })
const db = openDb(demo ? ':memory:' : join(dataDir, 'sonar-sleep.db'))

const vapid =
  !demo && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT ?? 'mailto:admin@example.com' }
    : null
if (!vapid && !demo) console.warn('VAPID keys not set: bedtime reminders are disabled (run `npm run vapid`).')

if (!env.GOOGLE_CLIENT_ID !== !env.GOOGLE_CLIENT_SECRET) throw new Error('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither')
const google = !demo && env.GOOGLE_CLIENT_ID ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET! } : null
if (!google && !demo) console.warn('Google sign-in is off (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it).')

const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
const app = createApp(db, { origin, proxyHops, accounts: !demo, vapid, google, staticDir: existsSync(join(staticDir, 'index.html')) ? staticDir : null })

const stopReminders = vapid ? startReminders(db, vapid) : () => {}
prune(db)
const pruneTimer = setInterval(() => prune(db), 3600_000)

const server = serve({ fetch: app.fetch, port }, () => console.log(`Sonar Sleep API on http://localhost:${port} (origin ${origin})`))

const shutdown = () => {
  stopReminders()
  clearInterval(pruneTimer)
  server.close(() => {
    db.close()
    process.exit(0)
  })
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
