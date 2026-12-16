// Response headers, rate limiting and cross-site request protection.
import { secureHeaders } from 'hono/secure-headers'
import { fail, type Guard } from './http.ts'

/** Fixed-window counter per key, held in memory: limits apply per server process, and the app runs as one (see README). */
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
 * The client's address. Each proxy in front of the app appends the address it
 * got the request from to X-Forwarded-For, so behind `proxyHops` trusted
 * proxies it is that many entries from the end. Entries further left come
 * from the client and can be faked. Without trusted proxies, or when the
 * header is shorter than expected, it is the connection's own address.
 */
export function clientIp(forwardedFor: string | undefined, peer: string | undefined, proxyHops: number): string {
  const hops = proxyHops > 0 && forwardedFor ? forwardedFor.split(',').map((h) => h.trim()).filter(Boolean) : []
  return hops[hops.length - proxyHops] || peer || 'unknown'
}

/**
 * Applied to every /api request: no caching, per-IP rate limits (tighter for
 * sign-in), and same-origin JSON only for writes (CSRF defence on top of
 * SameSite=Strict cookies).
 */
export function apiGuard(origin: string, proxyHops: number): Guard {
  const apiLimit = new RateLimiter(240, 60_000)
  const authLimit = new RateLimiter(20, 60_000)
  return async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const ip = clientIp(c.req.header('x-forwarded-for'), c.env?.incoming?.socket?.remoteAddress, proxyHops)
    if (!apiLimit.take(ip)) return fail(c, 429, 'Too many requests, slow down')
    if (c.req.path.startsWith('/api/auth/') && !authLimit.take(ip)) return fail(c, 429, 'Too many sign-in attempts, try again in a minute')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      if (c.req.header('origin') !== origin) return fail(c, 403, 'Cross-origin request blocked')
      if (c.req.method !== 'DELETE' && !c.req.header('content-type')?.startsWith('application/json')) return fail(c, 400, 'Expected JSON')
    }
    await next()
  }
}
