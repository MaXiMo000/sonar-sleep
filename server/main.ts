import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { openDb, prune } from './db.ts'
import { startReminders } from './push.ts'

const env = process.env
const port = Number(env.PORT ?? 8787)
if (env.NODE_ENV === 'production' && !env.ORIGIN) throw new Error('Set ORIGIN to the public URL of the app, e.g. https://sleep.example.com')
const origin = env.ORIGIN ?? 'http://localhost:5173'
if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error('ORIGIN must be scheme://host[:port] with no path')
if (!origin.startsWith('https://') && !/^http:\/\/localhost(:\d+)?$/.test(origin)) throw new Error('ORIGIN must use https outside localhost')

const dataDir = resolve(env.DATA_DIR ?? './data')
mkdirSync(dataDir, { recursive: true, mode: 0o700 })
const db = openDb(join(dataDir, 'sonar-sleep.db'))

const vapid =
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT ?? 'mailto:admin@example.com' }
    : null
if (!vapid) console.warn('VAPID keys not set: bedtime reminders are disabled (run `npm run vapid`).')

const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
const app = createApp(db, { origin, trustProxy: env.TRUST_PROXY === '1', vapid, staticDir: existsSync(join(staticDir, 'index.html')) ? staticDir : null })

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
