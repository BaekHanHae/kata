import { reviewVersion } from '../src/core/trade-review'
import type { PublicTransferKey } from '../src/core/transfer-envelope'
import type { CellEnv } from './cell-storage'

export function transferKeyRegistry(db: NonNullable<CellEnv['ACCOUNTS_DB']>) {
  return {
    async key(address: string, version: number): Promise<PublicTransferKey> {
      const entry = await db.prepare(`SELECT address, version, signing, encryption, fingerprint
        FROM transfer_keys WHERE address = ? AND version = ? AND closed_at IS NULL`)
        .bind(address, version).first<PublicTransferKey>()
      if (!entry) throw new Error('transfer-key-unavailable')
      return entry
    },
    // Callers bind this address to the already authorized local cell before publishing.
    async publish(key: PublicTransferKey, expectedVersion?: number, reopen = false) {
      const { address, version, signing, encryption, fingerprint } = key
      const validAddress = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(address)
      if (!validAddress || version !== (expectedVersion ?? 0) + 1
        || fingerprint !== await reviewVersion({ address, version, signing, encryption })) throw new Error('invalid-transfer-key')
      const point = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))
      await Promise.all([
        crypto.subtle.importKey('raw', point(signing), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']),
        crypto.subtle.importKey('raw', point(encryption), { name: 'ECDH', namedCurve: 'P-256' }, false, []),
      ])
      const insert = db.prepare(`INSERT INTO transfer_keys (address, version, signing, encryption, fingerprint)
        SELECT ?, ?, ?, ?, ? WHERE
        ${expectedVersion === undefined
    ? 'NOT EXISTS (SELECT 1 FROM transfer_keys WHERE address = ?)'
    : reopen ? 'EXISTS (SELECT 1 FROM transfer_keys WHERE address = ? AND version = ? AND closed_at IS NOT NULL)'
    : 'EXISTS (SELECT 1 FROM transfer_keys WHERE address = ? AND version = ? AND closed_at = ?)'}`)
      const closedAt = new Date().toISOString() + '/' + crypto.randomUUID()
      const values = [address, version, signing, encryption, fingerprint, address]
      const rows = await db.batch(expectedVersion === undefined
        ? [insert.bind(...values)]
        : reopen ? [insert.bind(...values, expectedVersion)] : [
            db.prepare('UPDATE transfer_keys SET closed_at = ? WHERE address = ? AND version = ? AND closed_at IS NULL')
              .bind(closedAt, address, expectedVersion),
            insert.bind(...values, expectedVersion, closedAt),
          ])
      if (!rows.at(-1)?.meta.changes) throw new Error('transfer-key-version-conflict')
    },
    async close(address: string, version: number) {
      const result = await db.prepare(`UPDATE transfer_keys SET closed_at = ?
        WHERE address = ? AND version = ? AND closed_at IS NULL`).bind(new Date().toISOString(), address, version).run()
      return !!result.meta.changes
    },
  }
}
