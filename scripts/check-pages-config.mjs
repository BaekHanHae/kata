import { readFileSync } from 'node:fs'

const [mode, path] = process.argv.slice(2)
if (!['production', 'local'].includes(mode) || !path) {
  throw new Error('Usage: node scripts/check-pages-config.mjs <production|local> <config>')
}

const config = JSON.parse(readFileSync(path, 'utf8'))
const envs = [config, ...Object.values(config.env ?? {})]
const localNames = new Set(['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'])
const bindingNames = (env) => (env.d1_databases ?? []).map(({ binding }) => binding).sort().join(',')
const fail = (reason) => { throw new Error(`${mode}: ${reason}`) }

if (!config.pages_build_output_dir || !config.compatibility_date) fail('missing Pages output or compatibility date')
if (mode === 'production') {
  if (bindingNames(config) !== 'ACCOUNTS_DB') fail('expected only ACCOUNTS_DB in production')
  if (!config.vars?.BETTER_AUTH_URL || !config.vars?.CF_ACCOUNT_ID) fail('missing production runtime variables')
  for (const env of envs) {
    if (Object.hasOwn(env.vars ?? {}, 'LOCAL_CELLS_DB') ||
      (env.d1_databases ?? []).some(({ binding, database_id }) =>
        binding === 'LOCAL_CELLS_DB' || !database_id || localNames.has(database_id.toLowerCase()))) {
      fail('local or unpinned D1 binding')
    }
    if (Object.keys(env.vars ?? {}).some((name) => !['BETTER_AUTH_URL', 'CF_ACCOUNT_ID'].includes(name))) {
      fail('unexpected plaintext runtime variable')
    }
  }
} else {
  if (config.env || bindingNames(config) !== 'ACCOUNTS_DB,LOCAL_CELLS_DB') fail('expected isolated local bindings')
  for (const { binding, database_id, remote } of config.d1_databases) {
    const expected = binding === 'ACCOUNTS_DB' ? '00000000-0000-4000-8000-000000000001' :
      '00000000-0000-4000-8000-000000000002'
    if (remote || database_id !== expected) fail('expected simulated D1 IDs')
  }
  if (Object.keys(config.vars ?? {}).length) fail('local configuration must omit runtime variables')
}

console.log(JSON.stringify({
  output: config.pages_build_output_dir,
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags ?? [],
  bindings: bindingNames(config).split(','),
  variableNames: Object.keys(config.vars ?? {}).sort(),
}))
