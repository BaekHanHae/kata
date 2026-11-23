import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle, type AnyD1Database } from 'drizzle-orm/d1'
import * as schema from './accounts-schema'

export type AuthEnv = {
  ACCOUNTS_DB?: AnyD1Database
  BETTER_AUTH_URL?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
}

export function createAuth(env: AuthEnv) {
  const { ACCOUNTS_DB, BETTER_AUTH_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = env
  if (!ACCOUNTS_DB || !BETTER_AUTH_URL || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32) return
  const db = drizzle(ACCOUNTS_DB, { schema })
  return betterAuth({
    appName: 'KATA',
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
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, secure: true, sameSite: 'lax' },
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    rateLimit: { enabled: true, storage: 'database' },
    telemetry: { enabled: false },
  })
}
