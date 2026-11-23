import { createAuthClient } from 'better-auth/react'

export const authClient = createAuthClient({
  sessionOptions: { refetchOnWindowFocus: true, refetchInterval: 30 },
})

export type AuthSession = typeof authClient.$Infer.Session
