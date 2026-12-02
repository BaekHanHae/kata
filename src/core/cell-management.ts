export async function manageCell<T>(accountId: string, resource: 'tokens' | 'drafts' | 'plugins' | `plugins?${string}`,
  method: 'GET' | 'POST' | 'DELETE' = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/cell/' + resource, {
    method, cache: 'no-store',
    headers: { 'X-Kata-User': accountId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Cell request failed')
  return data as T
}
