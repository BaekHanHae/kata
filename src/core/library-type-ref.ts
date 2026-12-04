import { findBuiltinType } from './builtin-types'

/** Resolve the core arm of a pack's type reference. Local/dependency arms belong to pack import. */
export function resolvePackCoreType(reference: unknown) {
  if (!reference || typeof reference !== 'object' || Array.isArray(reference)) return
  const { scope, typeName, typeVersion } = reference as Record<string, unknown>
  if (scope === 'core' && typeof typeName === 'string' && typeof typeVersion === 'number'
    && Number.isSafeInteger(typeVersion) && typeVersion > 0) return findBuiltinType(typeName, typeVersion)
}
