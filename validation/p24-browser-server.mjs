import { createServer, mergeConfig, loadConfigFromFile } from 'vite'

const env = { command: 'serve', mode: 'development' }
const base = await loadConfigFromFile(env)
if (!base) throw new Error('Missing project Vite config')
const server = await createServer(mergeConfig(base.config, {
  configFile: false, server: { host: '127.0.0.1', port: 5225, strictPort: true },
  plugins: [{
    name: 'p24-pdf-fault-fixture',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/src/export/browser-quote-engine.ts')) return
      return source.replace('export async function browserQuoteEngine()', 'async function originalEngine()') + `
export async function browserQuoteEngine() {
  const engine = await originalEngine()
  if (new URLSearchParams(location.search).get('case') !== 'mismatch') return engine
  return { ...engine, async readText(pdf) {
    const text = await engine.readText(pdf)
    return text.replace('52800', '52801')
  } }
}
`
    },
  }],
}))
await server.listen()
server.printUrls()
