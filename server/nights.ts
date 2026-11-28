// Night sync: each user can list, read, upsert and delete only their own nights.
import { Hono } from 'hono'
import type { DB } from './db.ts'
import { fail, parseBody, type Env, type Guard } from './http.ts'
import { nightSchema } from './schemas.ts'

const MAX_NIGHTS = 3650

export function nightRoutes(db: DB, requireUser: Guard) {
  const routes = new Hono<Env>()
  routes.use('*', requireUser)

  routes.get('/', (c) => {
    const rows = db.prepare('SELECT id, updated_at FROM nights WHERE user_id = ? ORDER BY started_at DESC').all(c.get('userId')) as { id: string; updated_at: number }[]
    return c.json({ nights: rows.map((r) => ({ id: r.id, updatedAt: r.updated_at })) })
  })

  routes.get('/:id', (c) => {
    const row = db.prepare('SELECT data FROM nights WHERE id = ? AND user_id = ?').get(c.req.param('id'), c.get('userId')) as { data: string } | undefined
    return row ? c.body(row.data, 200, { 'Content-Type': 'application/json' }) : fail(c, 404, 'Not found')
  })

  routes.put('/:id', async (c) => {
    const night = await parseBody(c, nightSchema)
    if (!night || night.id !== c.req.param('id')) return fail(c, 400, 'Invalid night data')
    const userId = c.get('userId')
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM nights WHERE user_id = ?').get(userId) as { n: number }
    if (n >= MAX_NIGHTS) return fail(c, 409, 'Storage limit reached, delete old nights first')
    const r = db
      .prepare(
        `INSERT INTO nights (id, user_id, started_at, data, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, started_at = excluded.started_at, updated_at = excluded.updated_at
         WHERE nights.user_id = excluded.user_id`,
      )
      .run(night.id, userId, night.startedAt, JSON.stringify(night), Date.now())
    // Zero changes means the id belongs to someone else; answer as if it does not exist.
    return r.changes ? c.json({ ok: true }) : fail(c, 404, 'Not found')
  })

  routes.delete('/:id', (c) => {
    db.prepare('DELETE FROM nights WHERE id = ? AND user_id = ?').run(c.req.param('id'), c.get('userId'))
    return c.json({ ok: true })
  })

  return routes
}
