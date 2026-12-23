// Composes the HTTP app: security middleware, API routes, then the built frontend.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { createAuth, profile } from './auth.ts'
import type { DB } from './db.ts'
import { googleRoutes, type GoogleConfig } from './google.ts'
import { fail, type Env } from './http.ts'
import { nightRoutes } from './nights.ts'
import { pushRoutes, type Vapid } from './push.ts'
import { apiGuard, securityHeaders } from './security.ts'

export type Config = {
  origin: string
  /** Reverse proxies in front of the app that append to X-Forwarded-For. */
  proxyHops: number
  /** False in demo mode: no sign-in, sync or reminders, so the server stores nothing. */
  accounts: boolean
  vapid: Vapid | null
  google: GoogleConfig | null
  /** Built frontend to serve, or null in development (Vite serves it). */
  staticDir: string | null
}

export function createApp(db: DB, cfg: Config) {
  const app = new Hono<Env>()
  const auth = createAuth(db, cfg.origin)

  app.use('*', compress())
  app.use('*', securityHeaders(cfg.origin.startsWith('https://')))
  app.use('/api/*', apiGuard(cfg.origin, cfg.proxyHops))
  app.use('/api/*', bodyLimit({ maxSize: 1024 * 1024, onError: (c) => fail(c, 413, 'Request too large') }))

  app.get('/api/health', (c) => c.json({ ok: true }))
  app.get('/api/me', (c) => {
    const user = cfg.accounts ? auth.currentUser(c) : null
    return c.json({ user: user && profile(db, user.id), pushKey: cfg.vapid?.publicKey ?? null, googleSignIn: !!cfg.google, accounts: cfg.accounts })
  })
  if (cfg.accounts) {
    app.delete('/api/me', auth.requireUser, auth.deleteAccount)
    if (cfg.google) app.route('/api/auth/google', googleRoutes(db, cfg.origin, cfg.google, auth))
    app.route('/api/auth', auth.routes)
    app.route('/api/nights', nightRoutes(db, auth.requireUser))
    app.route('/api/push', pushRoutes(db, cfg.vapid, auth.requireUser))
  }
  app.all('/api/*', (c) => fail(c, 404, 'Not found'))

  if (cfg.staticDir) {
    const index = readFileSync(join(cfg.staticDir, 'index.html'), 'utf8')
    app.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
    })
    app.use('/sw.js', async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-cache')
    })
    app.use('*', serveStatic({ root: cfg.staticDir }))
    // Single-page app: every other GET gets the shell.
    app.get('*', (c) => c.html(index, 200, { 'Cache-Control': 'no-cache' }))
  }

  app.onError((err, c) => {
    console.error(err)
    return c.json({ error: 'Something went wrong' }, 500)
  })

  return app
}
