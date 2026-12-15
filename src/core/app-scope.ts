import manifests from '../../templates/library/apps.json'

export type AppManifest = {
  appId: string
  name?: string
  pack: { id: string; version: string }
  permissions: Record<string, ('read' | 'create' | 'update')[]>
}
export type AppRegistry = ReadonlyMap<string, AppManifest>
type Pack = AppManifest['pack'] & { types: { key: string }[] }

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function appRegistry(input: unknown, packs: Pack[] = []): AppRegistry {
  if (!Array.isArray(input)) throw new Error('Expected app manifest array')
  const apps = new Map<string, AppManifest>()
  for (const entry of input) {
    if (!object(entry) || typeof entry.appId !== 'string' || !/^[a-z][a-z0-9-]{2,63}$/.test(entry.appId)
      || apps.has(entry.appId)) throw new Error('Invalid or duplicate appId')
    const { appId, name, pack, permissions } = entry
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw new Error('Invalid app name')
    if (!object(pack) || typeof pack.id !== 'string' || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(pack.id)
      || typeof pack.version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pack.version))
      throw new Error('Invalid app pack')
    const source = packs.find(p => p.id === pack.id && p.version === pack.version)
    if (!object(permissions) || !Object.keys(permissions).length) throw new Error('Missing app permissions')
    for (const [key, actions] of Object.entries(permissions)) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key) || (source && !source.types.some(t => t.key === key)))
        throw new Error(`Unknown typeKey for ${appId}: ${key}`)
      if (!Array.isArray(actions) || !actions.length || actions.some(a => !['read','create','update'].includes(a)))
        throw new Error(`Invalid action for ${appId}: ${key}`)
    }
    apps.set(appId, entry as AppManifest)
  }
  return apps
}

export const apps = appRegistry(manifests)
