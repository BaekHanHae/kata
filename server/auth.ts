import { observedAccountsDb } from './accounts-d1'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { relations } from 'drizzle-orm'
import { drizzle, type AnyD1Database } from 'drizzle-orm/d1'
import * as schema from './accounts-schema'
import { sessionRateLimitStorage } from './auth-session-rate-limit'

export type AuthEnv = {
  ACCOUNTS_DB?: AnyD1Database
  BETTER_AUTH_URL?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
}

const sessionRelations = relations(schema.session, ({ one }) => ({
  user: one(schema.user, { fields: [schema.session.userId], references: [schema.user.id] }),
}))

const sessionSchema = { ...schema, sessionRelations }

export function createAuth(env: AuthEnv, httpSessionRead = false) {
  const { ACCOUNTS_DB, BETTER_AUTH_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = env
  if (!ACCOUNTS_DB || !BETTER_AUTH_URL || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32) return
  const accounts = observedAccountsDb(ACCOUNTS_DB)
  const db = drizzle(accounts, { schema: httpSessionRead ? sessionSchema : schema })
  return betterAuth({
    appName: 'KATA',
    logger: { disabled: true },
    baseURL: BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: 'sqlite', schema, transaction: false }),
    emailAndPassword: { enabled: true },
    socialProviders: GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
      ? { google: { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET } }
      : {},
    session: {
      expiresIn: 30 * 24 * 60 * 60,
      updateAge: 0,
      cookieCache: { enabled: false },
    },
    advanced: {
      ...(httpSessionRead ? { database: { joins: true } } : {}),
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, secure: true, sameSite: 'lax' },
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    rateLimit: { enabled: true, storage: 'database',
      ...(httpSessionRead ? { customStorage: sessionRateLimitStorage(accounts) } : {}),
    },
    telemetry: { enabled: false },
  })
}
