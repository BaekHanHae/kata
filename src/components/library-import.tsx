import { useId, useRef, useState, type FormEvent } from 'react'
import type { previewCellLibraryPack } from '../../server/cell-library'
import { Button } from './ui/button'

type Preview = Awaited<ReturnType<typeof previewCellLibraryPack>>
type Result = Omit<Preview, 'state'> & { state: Preview['state'] | 'applied' }
type Issue = { path: string; code: string }

const copy = {
  ko: {
    title: '문서 라이브러리 팩', file: '팩 JSON 파일 (필수)', preview: '검사 및 미리보기', apply: '셀에 적용',
    applied: '팩을 적용했습니다.', already: '이미 적용된 팩입니다.', working: '처리 중…',
    failed: '팩을 처리하지 못했습니다.', review: '팩 검토', details: '팩 구조·예시·출처 보기',
    types: '타입', chains: '체인', skins: '스킨', examples: '합성 예시', sources: '출처', claims: '구조 주장',
    draft: '초안 · 등록 심사 및 시뮬레이션 미실행', sample: '합성 예시는 팩 안에 보관합니다.',
  },
  en: {
    title: 'Document library pack', file: 'Pack JSON file (required)', preview: 'Validate and preview', apply: 'Apply to cell',
    applied: 'Pack applied.', already: 'This pack is already applied.', working: 'Working…',
    failed: 'Could not process the pack.', review: 'Review pack', details: 'Show structure, examples and sources',
    types: 'Types', chains: 'Chains', skins: 'Skins', examples: 'Synthetic examples', sources: 'Sources', claims: 'Claims',
    draft: 'Draft · Registration review and simulation pending', sample: 'Synthetic examples stay inside the pack.',
  },
  ja: {
    title: '文書ライブラリパック', file: 'パック JSON ファイル（必須）', preview: '検証とプレビュー', apply: 'セルに適用',
    applied: 'パックを適用しました。', already: 'このパックは適用済みです。', working: '処理中…',
    failed: 'パックを処理できませんでした。', review: 'パックを確認', details: '構造・例・出典を表示',
    types: '型', chains: 'チェーン', skins: 'スキン', examples: '合成例', sources: '出典', claims: '構造の根拠',
    draft: '草案 · 登録審査とシミュレーションは未実施', sample: '合成例はパック内に保持します。',
  },
} as const

const endpoint = '/api/cell/library'

export function LibraryImport({ accountId, locale, onApplied }: {
  accountId: string
  locale: keyof typeof copy
  onApplied: () => void
}) {
  const t = copy[locale]
  const id = useId()
  const active = useRef(false)
  const review = useRef<HTMLHeadingElement>(null)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<{ file: File; result: Result }>()
  const [issues, setIssues] = useState<Issue[]>([])
  const [failed, setFailed] = useState(false)
  const result = selected?.result

  async function submit(file: File, confirmation?: string) {
    if (active.current) return
    active.current = true
    setBusy(true)
    setFailed(false)
    setIssues([])
    try {
      const response = await fetch(`${endpoint}?action=${confirmation ? 'apply' : 'preview'}`, {
        method: 'POST', body: file,
        headers: { 'Content-Type': 'application/json', 'X-Kata-User': accountId,
          ...(confirmation ? { 'X-Kata-Pack-Confirmation': confirmation } : {}) },
      })
      const body = await response.json()
      if (!response.ok) {
        setIssues(body.issues ?? [])
        setFailed(!body.issues?.length)
        setSelected(undefined)
        return
      }
      setSelected({ file, result: body })
      requestAnimationFrame(() => review.current?.focus())
      if (body.state === 'applied' || confirmation && body.state === 'already-applied') onApplied()
    } catch {
      setFailed(true)
    } finally {
      active.current = false
      setBusy(false)
    }
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const file = new FormData(event.currentTarget).get('library-file')
    if (file instanceof File && file.name) void submit(file)
  }

  return <section className="cell-transfer" aria-labelledby={id}>
    <h3 id={id}>{t.title}</h3>
    <form method="post" action={endpoint + '?action=preview'} onSubmit={preview} aria-labelledby={id}>
      <label htmlFor={id + '-file'}>{t.file}</label>
      <input type="file" name="library-file" id={id + '-file'} accept=".json,application/json"
        required disabled={busy} aria-invalid={issues.length > 0 || undefined} aria-describedby={id + '-status'}
        onChange={() => { setSelected(undefined); setIssues([]); setFailed(false) }} />
      <Button type="submit" disabled={busy}>{t.preview}</Button>
    </form>
    <div id={id + '-status'} role="status">
      {busy && <p>{t.working}</p>}
      {failed && <p>{t.failed}</p>}
      {issues.length > 0 && <ul>{issues.map(({ path, code }) => <li key={path + code}>{path} · {code}</li>)}</ul>}
      {result?.state === 'applied' && <p>{t.applied}</p>}
      {result?.state === 'already-applied' && <p>{t.already}</p>}
    </div>
    {result && <div>
      <h4 ref={review} tabIndex={-1}>{t.review} · {String(result.pack.name)} {result.version}</h4>
      <p>{t.draft}</p>
      <p>{t.sources} {result.evidence.sources} · {t.claims} {result.evidence.claims}</p>
      <p>{(['types', 'chains', 'skins', 'examples'] as const).map(key =>
        `${t[key]} ${(result.pack[key] as unknown[]).length}`).join(' · ')}</p>
      <p>{t.sample}</p>
      <details>
        <summary>{t.details}</summary>
        <pre className="whitespace-pre-wrap break-all">{JSON.stringify({
          sha256: result.fileHash, dependencies: result.dependencies, mapping: result.mapping,
          evidenceIssues: result.evidence.issues, pack: result.pack,
        }, null, 2)}</pre>
      </details>
      {result.state === 'ready' && selected && <Button type="button" disabled={busy}
        onClick={() => void submit(selected.file, result.confirmation)}>{t.apply}</Button>}
    </div>}
  </section>
}
