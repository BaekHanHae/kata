#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"
node_version="$(cat .nvmrc)"

if ! command -v npm >/dev/null 2>&1; then
  printf 'Install Node.js %s with npm, then rerun this script.\n' "$node_version" >&2
  exit 1
fi

# Cloud workspaces can provide npm with a read-only home cache.
npm_cache="$(npm config get cache)"
if ! mkdir -p -- "$npm_cache" 2>/dev/null || [[ ! -w "$npm_cache" ]]; then
  temporary_cache="$(mktemp -d "${TMPDIR:-/tmp}/kata-npm.XXXXXXXX")"
  trap 'rm -rf -- "$temporary_cache"' EXIT
  export npm_config_cache="$temporary_cache"
fi

if [[ "$(node --version)" != "v$node_version" ]]; then
  pinned_node="$(npm exec --yes --package="node@$node_version" -- node -p 'process.execPath')"
  export PATH="$(dirname -- "$pinned_node"):$PATH"
fi

if [[ "$(node --version)" != "v$node_version" ]]; then
  printf 'Could not activate Node.js %s.\n' "$node_version" >&2
  exit 1
fi

printf 'Installing Kata dependencies with Node.js %s\n' "$(node --version)"
npm ci --include=dev
npm ci --include=dev --prefix homepage
