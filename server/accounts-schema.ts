import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
})

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, table => [index('session_user_idx').on(table.userId)])

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
}, table => [index('account_user_idx').on(table.userId)])

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
}, table => [index('verification_identifier_idx').on(table.identifier)])

export const rateLimit = sqliteTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: integer('last_request').notNull(),
})

export const cells = sqliteTable('cells', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  cellDbId: text('cell_db_id').notNull().unique(),
  createdAt: timestamp('created_at').notNull(),
})

export const apiTokens = sqliteTable('api_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  appId: text('app_id'),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at').notNull(),
  lastUsedAt: timestamp('last_used_at'),
  revokedAt: timestamp('revoked_at'),
}, table => [index('api_tokens_user_idx').on(table.userId)])

export const transferKeys = sqliteTable('transfer_keys', {
  address: text('address').notNull(),
  version: integer('version').notNull(),
  signing: text('signing').notNull(),
  encryption: text('encryption').notNull(),
  fingerprint: text('fingerprint').notNull(),
  closedAt: text('closed_at'),
}, table => [
  primaryKey({ columns: [table.address, table.version] }),
  uniqueIndex('transfer_keys_active').on(table.address).where(sql`${table.closedAt} IS NULL`),
])

export const exchangeOwners = sqliteTable('exchange_owners', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  address: text('address').notNull().unique(),
  checkpoint: text('checkpoint').notNull(),
  pending: text('pending'),
  restoring: integer('restoring').notNull().default(0),
})

export const exchangeMutex = sqliteTable('exchange_mutex', {
  id: integer('id').primaryKey(),
  holder: text('holder').notNull(),
})
