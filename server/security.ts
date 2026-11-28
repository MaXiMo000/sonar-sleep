// Response headers, rate limiting and cross-site request protection.
import type { Context } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { fail, type Env, type Guard } from './http.ts'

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

export const securityHeaders = (secure: boolean) =>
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
  })

/**
 * Applied to every /api request: no caching, per-IP rate limits (tighter for
 * sign-in), and same-origin JSON only for writes (CSRF defence on top of
 * SameSite=Strict cookies).
 */
export function apiGuard(origin: string, trustProxy: boolean): Guard {
  const apiLimit = new RateLimiter(240, 60_000)
  const authLimit = new RateLimiter(20, 60_000)
  const clientIp = (c: Context<Env>) => {
    const fwd = trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() : undefined
    return fwd || c.env?.incoming?.socket?.remoteAddress || 'unknown'
  }
  return async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const ip = clientIp(c)
    if (!apiLimit.take(ip)) return fail(c, 429, 'Too many requests, slow down')
    if (c.req.path.startsWith('/api/auth/') && !authLimit.take(ip)) return fail(c, 429, 'Too many sign-in attempts, try again in a minute')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      if (c.req.header('origin') !== origin) return fail(c, 403, 'Cross-origin request blocked')
      if (c.req.method !== 'DELETE' && !c.req.header('content-type')?.startsWith('application/json')) return fail(c, 400, 'Expected JSON')
    }
    await next()
  }
}
