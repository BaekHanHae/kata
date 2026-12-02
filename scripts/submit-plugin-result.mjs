import { readFile } from 'node:fs/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

async function main() {
  const [endpoint, filename] = process.argv.slice(2)
  const credential = process.env.KATA_PLUGIN_TOKEN
  const fileId = process.env.KATA_PLUGIN_FILE_ID
  if (!endpoint || !filename || !credential?.startsWith('kata_plugin.') || !fileId
    || !/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)) {
    throw new Error('Usage: KATA_PLUGIN_TOKEN=… KATA_PLUGIN_FILE_ID=… node scripts/submit-plugin-result.mjs <MCP URL> <result.json>')
  }
  const url = new URL(endpoint)
  const localhost = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(localhost && url.protocol === 'http:')) || url.username || url.password
    || url.pathname !== '/api/mcp' || url.search || url.hash) throw new Error('Use the Kata /api/mcp URL')
  // Import only the converter's result JSON. The source workbook stays in the external tool.
  const bytes = await readFile(filename)
  if (bytes.length > 128 * 1024) throw new Error('Result exceeds the MCP request limit')
  const { tool, arguments: args } = JSON.parse(bytes.toString('utf8'))
  if (!['estimate_propose', 'record_import_failure'].includes(tool) || !args || typeof args !== 'object'
    || Array.isArray(args) || (tool === 'estimate_propose' && args.input !== 'plugin')) throw new Error('Invalid plugin result')
  // 0.3.2 reports the local path. Carry the operator's opaque logical ID through both T04 tools.
  if (tool === 'estimate_propose') {
    const { conversion, evidence } = args.candidate ?? {}
    if (typeof conversion?.file !== 'string' || !evidence || typeof evidence !== 'object') throw new Error('Missing conversion evidence')
    const localPath = conversion.file
    conversion.file = fileId
    for (const entries of Object.values(evidence)) {
      if (!Array.isArray(entries)) throw new Error('Invalid conversion evidence')
      for (const { source } of entries) {
        if (source?.kind !== 'file' || source.original !== localPath) continue
        source.original = fileId
        if (source.observation?.controller === 'file:' + localPath) source.observation.controller = 'file:' + fileId
      }
    }
  } else {
    if (typeof args.file !== 'string' || !args.file || typeof args.reason !== 'string') throw new Error('Missing import failure details')
    args.reason = args.reason.replaceAll(args.file, fileId)
    args.file = fileId
  }
  const client = new Client({ name: 'kata-plugin-result', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: 'Bearer ' + credential } },
    fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
  })
  try {
    await client.connect(transport)
    const response = await client.callTool({ name: tool, arguments: args })
    const result = response.structuredContent ?? response.content
    process.stdout.write(JSON.stringify(result) + '\n')
    if (response.isError || response.structuredContent?.valid === false) process.exitCode = 1
  } finally {
    await client.close()
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
  process.exitCode = 1
})
