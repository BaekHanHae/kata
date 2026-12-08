import type { ReviewIssue } from './trade-review'

export class CellManagementError extends Error {
  constructor(message: string, readonly issues: ReviewIssue[]) {
    super(message)
  }
}

export async function manageCell<T>(accountId: string, resource: 'tokens' | 'drafts' | 'plugins' | `plugins?${string}`,
  method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/cell/' + resource, {
    method, cache: 'no-store',
    headers: { 'X-Kata-User': accountId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  if (!response.ok) throw new CellManagementError(typeof data.message === 'string' ? data.message : 'Cell request failed',
    Array.isArray(data.issues) ? data.issues : [])
  return data as T
}
