import { z } from 'zod'

const DAY = 86400
// 16 h of Int16 samples at 4 Hz, base64-encoded.
const MAX_WAVE = Math.ceil((16 * 3600 * 4 * 2 * 4) / 3) + 4

export const nightSchema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime(),
    wave: z.base64().max(MAX_WAVE),
    moves: z.array(z.tuple([z.number().min(0).max(DAY), z.number().min(0).max(DAY)])).max(20000),
    summary: z
      .object({
        tracked: z.number().int().min(0).max(DAY),
        rate: z.object({ avg: z.number().min(0).max(100), min: z.number().min(0).max(100), max: z.number().min(0).max(100) }).strict().nullable(),
        perMinute: z.array(z.number().min(0).max(100).nullable()).max(1440),
        events: z
          .array(z.object({ t: z.number().min(0).max(DAY), dur: z.number().min(0).max(600), kind: z.enum(['pause', 'shallow']) }).strict())
          .max(5000),
        eventsPerHour: z.number().min(0).max(10000).nullable(),
        longest: z.number().min(0).max(600),
        restless: z.number().int().min(0).max(1440),
      })
      .strict(),
  })
  .strict()

export const nameSchema = z.object({ name: z.string().trim().min(1).max(40) }).strict()

/** Shape check only; the WebAuthn library verifies the contents. */
export const credentialSchema = z
  .object({
    id: z.string().min(1).max(1024),
    rawId: z.string().min(1).max(1024),
    type: z.literal('public-key'),
    response: z.record(z.string(), z.unknown()),
  })
  .passthrough()

// Only real browser push services, so the server never POSTs to arbitrary hosts.
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com']
const isPushHost = (u: string) => {
  const url = new URL(u)
  return url.protocol === 'https:' && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))
}
const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export const subscribeSchema = z
  .object({
    subscription: z.object({
      endpoint: z.url().max(1000).refine(isPushHost, 'Unsupported push service'),
      keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
    }),
    reminder: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
    timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone'),
  })
  .strict()

export const unsubscribeSchema = z.object({ endpoint: z.url().max(1000) }).strict()
