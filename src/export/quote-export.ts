import { quoteRenderSupport, quoteRendererRelease, quoteRenderContract as exportContract } from '../core/codec-support'
import { validateManifest, type Manifest } from '../core/plugin-store'
import { findBuiltinType } from '../core/builtin-types'
import type { DocumentRecord } from '../core/store'
import { reviewVersion, stable, validReview, tradeValues } from '../core/trade-review'
import { validate, type EstimateItem } from '../core/validator'
import { quoteSkin, type QuoteCopy, type QuoteSkin } from './quote-skin'

const quoteManifest: Manifest = {
  manifestVersion: 1, ...quoteRendererRelease, name: 'Typst quotation PDF', kind: 'export-renderer',
  requiredContract: exportContract,
  inputFormats: [{ mediaType: 'application/json', extensions: [] }],
  targetTypes: [quoteSkin.targetType],
  requiredConnections: [],
}
export const quoteRenderer = { manifest: quoteManifest, outputMediaType: 'application/pdf' } as const

export class QuoteExportIssue extends Error {
  constructor(readonly stage: 'input' | 'skin' | 'render' | 'output', readonly path: string, readonly code: string) {
    super(`${stage} · ${path} · ${code}`)
  }
}

type Engine = {
  compile(copy: QuoteCopy): Promise<Uint8Array>
  readText(pdf: Uint8Array): Promise<string>
}

export async function prepareQuoteExport(record: DocumentRecord, skin: QuoteSkin = quoteSkin): Promise<QuoteCopy> {
  const type = findBuiltinType(record.type, record.typeVersion)
  const latest = findBuiltinType(record.type)
  if (record.typeVersion !== quoteRenderSupport.type.typeVersion || record.type !== quoteRenderSupport.type.typeName || !type || !latest) {
    throw new QuoteExportIssue('input', '/typeVersion', 'unsupported-type')
  }
  if (skin.targetType.typeName !== record.type || skin.targetType.typeVersion !== record.typeVersion) {
    throw new QuoteExportIssue('skin', '/targetType', 'wrong-skin-type')
  }
  for (const [index, { slot, field, kind }] of skin.fields.entries()) {
    if (!type.fields.some(candidate => candidate.name === field && candidate.type === kind)) {
      throw new QuoteExportIssue('skin', `/fields/${index}/field`, 'unknown-or-incompatible-field')
    }
    if (!latest.fields.some(candidate => candidate.name === field) ||
        !quoteSkin.fields.some(approved => approved.slot === slot && approved.field === field)) {
      throw new QuoteExportIssue('skin', `/fields/${index}/field`, 'field-not-approved')
    }
  }
  if (stable(skin) !== stable(quoteSkin)) throw new QuoteExportIssue('skin', '/version', 'unregistered-skin')

  const fields = record.fields
  const review = record.review
  // The existing review predicate checks the saved review envelope. The renderer
  // receives the stored reviewed amounts, without access to document storage.
  const values = tradeValues(record.type, fields)
  if (record.pendingRevision || fields.상태 === '작성중' || !review ||
      review.version !== await reviewVersion(fields) || !validReview(review, values) ||
      Object.keys(values).some(key => !Object.hasOwn(review.fields, key))) {
    throw new QuoteExportIssue('input', '/review', 'not-confirmed')
  }
  const [fieldIssue] = validate(type.fields, fields)
  if (fieldIssue) throw new QuoteExportIssue('input', `/fields/${fieldIssue.field.name}`, fieldIssue.code)
  const items = fields.항목 as EstimateItem[]
  const reviewed = (name: string) => review.fields[name]?.value
  function text(value: unknown, path: string) {
    if (typeof value !== 'string' || !value.trim()) throw new QuoteExportIssue('input', path, 'missing-value')
    return value
  }
  function amount(value: unknown, path: string) {
    if (typeof value !== 'string' && typeof value !== 'number' || !/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/.test(String(value))) {
      throw new QuoteExportIssue('input', path, 'missing-or-invalid-amount')
    }
    return String(value)
  }
  const copy = {
    title: text(fields.건명, '/fields/건명'),
    customer: text(fields.거래처, '/fields/거래처'),
    expiry: text(fields.유효기한, '/fields/유효기한'),
    items: items.map(({ 품목, 수량, 단가 }, index) => ({
      name: text(품목, `/fields/항목/${index}/품목`),
      quantity: amount(수량, `/fields/항목/${index}/수량`),
      price: amount(단가, `/fields/항목/${index}/단가`),
    })),
    subtotal: amount(reviewed('소계'), '/review/fields/소계'),
    tax: amount(reviewed('소비세'), '/review/fields/소비세'),
    total: amount(reviewed('합계'), '/review/fields/합계'),
  }
  if (!copy.items.length || new TextEncoder().encode(JSON.stringify(copy)).length > 64 * 1024) {
    throw new QuoteExportIssue('input', '/fields/항목', 'unsupported-size')
  }
  return copy
}

const normalize = (text: string) => text.normalize('NFC').replace(/\s/gu, '')

export function compareQuotePdf(copy: QuoteCopy, extracted: string) {
  const expected = [
    '御見積書', '件名：', copy.title, '取引先：', copy.customer, '有効期限：', copy.expiry,
    'No.', '品目', '数量', '単価 JPY',
    ...copy.items.flatMap((item, i) => [`${i + 1}.`, item.name, '×', item.quantity, '¥', item.price]),
    '小計 JPY', copy.subtotal, '消費税 JPY', copy.tax, '合計 JPY', copy.total,
  ].join('')
  if (normalize(expected) !== normalize(extracted)) {
    throw new QuoteExportIssue('output', '/pdf/text', 'document-values-mismatch')
  }
}

export async function exportQuotePdf(record: DocumentRecord, load: () => Promise<Engine>, skin: QuoteSkin = quoteSkin,
  release = { id: quoteManifest.id, version: quoteManifest.version }) {
  const registered = validateManifest(quoteRenderer.manifest)
  if (!('manifest' in registered) || release.id !== registered.manifest.id || release.version !== registered.manifest.version
    || stable(registered.manifest.requiredContract) !== stable(exportContract)) {
    throw new QuoteExportIssue('input', '/renderer', 'unregistered-renderer')
  }
  const copy = await prepareQuoteExport(record, skin)
  let engine: Engine
  let pdf: Uint8Array
  try {
    engine = await load()
    pdf = await engine.compile(copy)
  } catch {
    throw new QuoteExportIssue('render', '/pdf', 'local-compile-failed')
  }
  if (new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-' || pdf.length > 10 * 1024 * 1024) {
    throw new QuoteExportIssue('output', '/pdf', 'invalid-pdf')
  }
  let extracted: string
  try { extracted = await engine.readText(pdf) }
  catch { throw new QuoteExportIssue('output', '/pdf/text', 'pdf-read-failed') }
  compareQuotePdf(copy, extracted)
  return {
    pdf, copy, mediaType: quoteRenderer.outputMediaType, filename: 'quotation.pdf',
    document: { id: record.id, revision: record.revisionId ?? 'base', type: record.type, version: record.typeVersion },
    skin: { id: skin.id, version: skin.version }, renderer: { id: quoteManifest.id, version: quoteManifest.version },
    contract: exportContract,
  }
}
