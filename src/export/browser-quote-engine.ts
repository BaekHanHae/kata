import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import wasmUrl from 'virtual:quote-compiler-wasm'
import skin from './quote.typ?raw'
import { createQuoteCompiler, readPdfText } from './quote-engine'

let compiler: ReturnType<typeof createQuoteCompiler> | undefined

export async function browserQuoteEngine() {
  if (!compiler) {
    compiler = fetch('/fonts/noto-cjk-pdf/NotoSansCJKjp-Regular.otf').then(async response => {
      if (!response.ok) throw new Error('Could not load quotation font')
      return createQuoteCompiler(skin, new Uint8Array(await response.arrayBuffer()), async () => {
        const wasm = await fetch(wasmUrl)
        if (!wasm.ok || !wasm.body) throw new Error('Could not load quotation compiler')
        if (import.meta.env.DEV) return wasm.arrayBuffer()
        return new Response(wasm.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      })
    }).catch(error => {
      compiler = undefined
      throw error
    })
  }
  return { compile: await compiler, readText: (pdf: Uint8Array) => readPdfText(pdf, workerUrl) }
}
