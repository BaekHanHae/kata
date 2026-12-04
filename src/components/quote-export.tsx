import { useEffect, useId, useRef, useState } from 'react'
import { getDocument, type DocumentRecord } from '../core/store'
import { stable } from '../core/trade-review'
import { exportQuotePdf, QuoteExportIssue } from '../export/quote-export'
import { Button } from './ui/button'

const copy = {
  ko: { open: '제출용 PDF 미리보기', wait: 'PDF 검사 중…', download: 'PDF 저장', close: '닫기', failed: '견적을 PDF로 만들지 못했습니다.' },
  en: { open: 'Preview submission PDF', wait: 'Checking PDF…', download: 'Save PDF', close: 'Close', failed: 'Could not create the quotation PDF.' },
  ja: { open: '提出用 PDF をプレビュー', wait: 'PDF を確認中…', download: 'PDF を保存', close: '閉じる', failed: '見積書の PDF を作成できませんでした。' },
} as const

const signature = (record: DocumentRecord) => stable([
  record.id, record.revisionId, record.typeVersion, record.updatedAt, record.pendingRevision, record.fields, record.review,
])

export function QuoteExport({ record, accountId, locale }: {
  record: DocumentRecord
  accountId?: string
  locale: keyof typeof copy
}) {
  const t = copy[locale]
  const label = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  useEffect(() => () => { sequence.current++ }, [])

  async function current() {
    const saved = await getDocument(record.id, accountId)
    if (!saved || signature(saved) !== signature(record)) {
      throw new QuoteExportIssue('input', '/document/revision', 'document-changed')
    }
    return saved
  }
  function showError(cause: unknown) {
    setError(cause instanceof QuoteExportIssue ? cause.message : t.failed)
  }
  async function preview() {
    const attempt = ++sequence.current
    setBusy(true)
    setError(undefined)
    setUrl(undefined)
    dialog.current?.showModal()
    try {
      const result = await exportQuotePdf(await current(), async () =>
        (await import('../export/browser-quote-engine')).browserQuoteEngine())
      await current()
      if (sequence.current === attempt) setUrl(URL.createObjectURL(new Blob([new Uint8Array(result.pdf)], { type: result.mediaType })))
    } catch (cause) {
      if (sequence.current === attempt) showError(cause)
    } finally {
      if (sequence.current === attempt) setBusy(false)
    }
  }
  async function download() {
    const attempt = sequence.current
    try {
      await current()
      if (sequence.current !== attempt || !url) return
      const link = document.createElement('a')
      link.href = url
      link.download = 'quotation.pdf'
      link.click()
    } catch (cause) {
      if (sequence.current === attempt) {
        setUrl(undefined)
        showError(cause)
      }
    }
  }
  return <>
    <Button type="button" variant="outline" onClick={() => void preview()}>{t.open}</Button>
    <dialog ref={dialog} aria-labelledby={label} className="max-h-[90dvh] w-[min(92vw,56rem)] rounded-lg border bg-background p-4 text-foreground backdrop:bg-black/45"
      onClose={() => { sequence.current++; setBusy(false); setUrl(undefined) }}>
      <h2 id={label} className="mb-3 text-base font-semibold">{t.open}</h2>
      <div role="status">{busy ? t.wait : error}</div>
      {url && <iframe title={t.open} src={url} className="my-3 h-[60dvh] w-full border" />}
      <div className="mt-3 flex flex-wrap gap-2">
        {url && <Button type="button" onClick={() => void download()}>{t.download}</Button>}
        <form method="dialog"><Button type="submit" variant="outline">{t.close}</Button></form>
      </div>
    </dialog>
  </>
}
