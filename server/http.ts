// Shared request types and helpers for every route module.
import type { HttpBindings } from '@hono/node-server'
import type { Context, MiddlewareHandler } from 'hono'
import type { z } from 'zod'

export type Env = { Bindings: Partial<HttpBindings>; Variables: { userId: string } }
export type Guard = MiddlewareHandler<Env>

export const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429 | 503, error: string) => c.json({ error }, status)

/** Parses the JSON body against a schema; null when it is missing or invalid. */
export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  const body = await c.req.json().catch(() => undefined)
  const r = schema.safeParse(body)
  return r.success ? r.data : null
}
