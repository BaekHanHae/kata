import { CompileFormatEnum, createTypstCompiler } from '@myriaddreamin/typst.ts/compiler'
import { loadFonts, type InitOptions } from '@myriaddreamin/typst.ts'
import type { QuoteCopy } from './quote-skin'

export async function createQuoteCompiler(source: string, font: Uint8Array, wasm: InitOptions['getModule']) {
  const compiler = createTypstCompiler()
  await compiler.init({ getModule: wasm, beforeBuild: [loadFonts([font], { assets: false })] })
  const mainFilePath = '/quotation.typ'
  compiler.addSource(mainFilePath, source)
  return async (copy: QuoteCopy) => {
    const result = await compiler.compile({
      mainFilePath, inputs: { quote: JSON.stringify(copy) }, format: CompileFormatEnum.pdf, diagnostics: 'full',
    })
    if (!result.result || result.diagnostics?.length) throw new Error('Typst did not generate a clean PDF')
    return result.result
  }
}

export async function readPdfText(pdf: Uint8Array, workerUrl?: string) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (workerUrl) GlobalWorkerOptions.workerSrc = workerUrl
  const loading = getDocument({ data: pdf.slice(), useSystemFonts: false, useWasm: false, stopAtErrors: true })
  try {
    const document = await loading.promise
    const texts: string[] = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent({ disableNormalization: true })
      texts.push(...content.items.flatMap(item => 'str' in item ? [item.str] : []))
      page.cleanup()
    }
    return texts.join('')
  } finally {
    await loading.destroy()
  }
}
