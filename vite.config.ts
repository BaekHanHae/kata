import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function quoteCompilerAsset(command: 'build' | 'serve'): Plugin {
  const moduleId = 'virtual:quote-compiler-wasm'
  const wasm = '@myriaddreamin/typst-ts-web-compiler/wasm'
  return {
    name: 'kata-quote-compiler-asset',
    resolveId(id) { if (id === moduleId) return '\0' + id },
    async load(id) {
      if (id !== '\0' + moduleId) return
      if (command === 'serve') return `export { default } from '${wasm}?url'`
      const source = gzipSync(await readFile(fileURLToPath(import.meta.resolve(wasm))))
      const asset = this.emitFile({ type: 'asset', name: 'quote-compiler.wasm.gz', source })
      return `export default import.meta.ROLLUP_FILE_URL_${asset}`
    },
  }
}

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), quoteCompilerAsset(command)],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
