import { createRoot } from 'react-dom/client'
import { QuoteExport } from '../src/components/quote-export'
import { getDocument, saveDocument, saveRevision, type DocumentRecord } from '../src/core/store'
import { tradeValues, type EvidenceBook } from '../src/core/trade-review'
import '../src/styles.css'

const account = 'p24-' + crypto.randomUUID()
const fields = { 건명: 'P24 이전 확정 개정', 거래처: '株式会社サンプル', 담당: 'Fixture',
  상태: '승인', 유효기한: '2027-01-01', 항목: [{ 품목: 'Part', 수량: 5, 단가: 12000 }], 소비세: 6000 }
const date = '2026-12-07T00:00:00.000Z'
function approval(values: typeof fields) {
  const keys = Object.keys(tradeValues('견적서', values))
  const evidence: EvidenceBook = Object.fromEntries(['소계', '합계'].map(key => [key, ['a', 'b'].map(origin => ({
    id: key + origin, value: tradeValues('견적서', values)[key], source: {
      kind: 'person', original: origin, version: '1', position: key, observedAt: date, recordedAt: date,
      actor: { kind: 'person', id: origin }, observation: { id: origin, controller: origin, path: origin },
    },
  }))]))
  return { candidate: { evidence }, selected: keys, individual: keys.filter(key => !Object.hasOwn(evidence, key)) }
}
const edited = { ...fields, 항목: [{ 품목: 'Part', 수량: 4, 단가: 12000 }], 소비세: 4800 }
const original = await saveDocument('estimate', fields, account, approval(fields))
const earlier = await saveRevision(original, edited, 'correction', account, undefined, approval(edited))
const db = await new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('kata-local-account-' + account)
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
// The signed-in save path stages a revision until sync. Simulate the normal
// acknowledgment using the product's acknowledgement entry point.
db.close()
const { confirmRevisions, pendingRevisions } = await import('../src/core/store')
await confirmRevisions(await pendingRevisions(account), account)
const snapshot = (await getDocument(original.id, account))!
const params = new URLSearchParams(location.search)
const mode = params.get('case')
let selected: DocumentRecord = snapshot
let latest: string | undefined
if (mode === 'latest' || mode === 'stale') {
  await saveRevision(snapshot, { ...fields, 건명: 'P24 최신 확정 개정' }, 'correction', account, undefined, approval(fields))
  await confirmRevisions(await pendingRevisions(account), account)
  const head = (await getDocument(original.id, account))!
  latest = String(head.review?.fields.합계.value)
  if (mode === 'latest') selected = head
}
if (earlier.revisionId !== snapshot.revisionId) throw new Error('Unexpected fixture revision')
const facts = { selected: selected.revisionId, selectedTotal: selected.review?.fields.합계.value, latest, mode }
createRoot(document.getElementById('root')!).render(
  <main><h1>P24 PDF recovery fixture</h1><pre id="facts">{JSON.stringify(facts)}</pre>
    <QuoteExport record={selected} accountId={account} locale="en" />
  </main>,
)
