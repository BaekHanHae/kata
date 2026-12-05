import type { AnyD1Database } from 'drizzle-orm/d1'

// Better Auth supplies the same key and rule as its standard database limiter.
export function sessionRateLimitStorage(db: AnyD1Database) {
  return {
    async consume(key: string, rule: { window: number; max: number }) {
      for (;;) {
        const id = crypto.randomUUID()
        const now = Date.now()
        const cutoff = now - rule.window * 1000
        const entry = await db.prepare(`INSERT INTO rate_limit (id, key, count, last_request)
          VALUES (?, ?, 1, ?)
          ON CONFLICT(key) DO UPDATE SET
            count = CASE WHEN last_request <= ? THEN 1 ELSE count + 1 END,
            last_request = max(last_request, ?)
          WHERE last_request <= ? OR count < ?
          RETURNING id, count`).bind(id, key, now, cutoff, now, cutoff, rule.max).first<{ id: string; count: number }>()
        if (entry) {
          // Keep the existing database limiter's cleanup window, including its
          // longer built-in credential rules. Cleanup failure cannot allow a request.
          if (entry.count === 1 && entry.id !== id) {
            await db.prepare('DELETE FROM rate_limit WHERE last_request < ?').bind(now - Math.max(60, rule.window) * 1000)
              .run().catch(() => {})
          }
          return { allowed: true, retryAfter: null }
        }
        const current = await db.prepare('SELECT last_request FROM rate_limit WHERE key = ?')
          .bind(key).first<{ last_request: number }>()
        if (!current || current.last_request <= cutoff) continue
        return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.last_request + rule.window * 1000 - Date.now()) / 1000)) }
      }
    },
  }
}
