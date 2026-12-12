import { lookupFields, resolveLookup, type LookupValues } from './core/document-lookups'
import { SavedTradeSources, TradeReviewForm } from './components/trade-review'
import { calculatedTax, tradeType, usableTrade, type EvidenceBook } from './core/trade-review'
import { ArrowUp, BookOpen, Braces, Calculator, ClipboardList, FileCheck, FileText, Link, Menu, Mic, Pin, Plus, Receipt, Search, Settings, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AccountChip, AccountSettings, AuthForm, accountLabels } from './components/account'
import { PluginStore } from './components/plugin-store'
import { DocumentExchangePanel } from './components/document-exchange-panel'
import { CellTransfer } from './components/cell-transfer'
import { LibraryImport } from './components/library-import'
import { InvoicePayments } from './components/invoice-payments'
import { QuoteExport } from './components/quote-export'
import { DocumentSearch } from './components/document-search'
import { CellSyncCard, cellLabels } from './components/cell-sync'
import { CellTokens, DraftInbox } from './components/cell-management'
import { CustomDocumentCard, TypeDialog, typeLabels, type TypePanel } from './components/custom-types'
import { RevisionPanel } from './components/revisions'
import { boardLabels, TypeBoard, type BoardType } from './components/type-board'
import { DocumentMap, mapLabels } from './components/document-map'
import { useComposerSpeech } from './components/composer-speech'
import { authClient, type AuthSession } from './lib/auth-client'
import { StoredDocumentCard, WorkOrderQuestions, workOrderLabels } from './components/work-order'
import { firstExample, guideLabels, guideStateKey, secondExample, WorkOrderGuide, type Guide } from './components/work-order-guide'
import { ruleBasedCodec } from './core/codec'
import { extractEstimate } from './core/estimate-codec'
import { extractInvoice } from './core/invoice-codec'
import { fetchDocumentLookups, useCellSync } from './core/cell-sync'
import { customDefinitionType, customDocumentDetails, customDocumentType, latestDefinitions } from './core/custom-type'
import { documentTitle } from './core/document-search'
import { estimateReference, listVisibleDocuments, matchEstimate, MissingEstimateError, saveDocument, seedProjectOverview, type DocumentRecord } from './core/store'
import { draftSchemas, estimateSchema, invoiceSchema, projectSchema, validate, workOrderSchema, type Candidates, type DraftType } from './core/validator'
import { localSeedId } from './core/sync-documents'

type Locale = 'en' | 'ko' | 'ja'
type Theme = 'light dark' | 'light' | 'dark'
type DocKind = 'workOrder' | 'estimate' | 'invoice'
type DraftMessage = {
  saveId: string
  id: number
  kind: 'draft'
  draftType: DraftType
  fields: Candidates
  estimate?: DocumentRecord
  referenceFailed?: boolean
  failed?: boolean
  saveIssue?: string
}
type Message =
  | { id: number; kind: 'text'; role: 'user' | 'assistant'; text: string }
  | { id: number; kind: 'document'; document: DocKind }
  | DraftMessage
  | { id: number; kind: 'saved-document'; record: DocumentRecord }

function draftFields({ fields, estimate, draftType }: DraftMessage): Candidates {
  const values = estimate ? { 항목: estimate.fields.항목, ...fields, 근거견적: estimateReference(estimate),
    ...(estimate.revisionId ? { 견적개정: 'doc:' + estimate.revisionId } : {}) } : fields
  const type = draftSchemas[draftType].type_name
  return tradeType(type) ? { ...values, 소비세: calculatedTax(type, values) } : values
}

const copy = {
  en: {
    menu: 'Menu', close: 'Close menu', newDocument: 'New document', pinned: 'Pinned', noPins: 'Pin documents from the launcher.',
    workOrder: 'Work order', estimate: 'Estimate', invoice: 'Invoice', approval: 'Approval', settings: 'Settings',
    projectOverview: 'Project overview', seedInvalid: 'Project overview failed validation and was skipped.',
    expired: 'Validity period expired', computedValue: 'Calculated value',
    overdue: 'Overdue', missingReference: 'Reference missing',
    workspace: 'KATA workspace', launcher: 'Search and commands', greeting: 'What would you like to structure?',
    intro: 'Write a short instruction. KATA turns it into typed fields and checks what is missing.',
    promptWork: 'Create work order', promptEstimate: 'Create Café Momo estimate', promptInvoice: 'Create invoice',
    message: 'Describe a document…', attach: 'Add attachment', voice: 'Voice input', voiceListening: 'Listening…', send: 'Send message',
    documentView: 'Document view', dataView: 'Data view', calculated: 'Calculated', passed: 'Validation passed',
    missing: 'Required fields are missing', missingHelp: 'Choose each value to complete the document.',
    language: 'Language', theme: 'Theme', english: 'English', korean: '한국어', japanese: '日本語',
    light: 'Light', system: 'System', dark: 'Dark', preferences: 'Preferences', save: 'Done',
    empty: 'Start with one concise instruction.', unrecognized: 'I can turn this into a document. Choose a type to continue.',
  },
  ko: {
    menu: '메뉴', close: '메뉴 닫기', newDocument: '새 문서', pinned: '핀 고정', noPins: '실행창에서 문서를 고정하세요.',
    workOrder: '작업지시', estimate: '견적서', invoice: '청구서', approval: '결재', settings: '설정',
    projectOverview: '프로젝트 개요', seedInvalid: '프로젝트 개요가 검사를 통과하지 못해 저장하지 않았습니다.',
    expired: '유효기한 경과', computedValue: '계산값',
    overdue: '연체', missingReference: '참조 없음',
    workspace: 'KATA 작업 공간', launcher: '검색 및 실행', greeting: '무엇을 구조화할까요?',
    intro: '짧은 지시를 쓰세요. KATA가 타입이 있는 칸으로 바꾸고 누락을 검사합니다.',
    promptWork: '작업지시 만들기', promptEstimate: '카페 모모 견적서 만들기', promptInvoice: '청구서 만들기',
    message: '문서를 설명하세요…', attach: '첨부 추가', voice: '음성 입력', voiceListening: '듣고 있어요…', send: '메시지 보내기',
    documentView: '문서로 보기', dataView: '데이터로 보기', calculated: '계산', passed: '검사 통과',
    missing: '필수 칸이 비어 있습니다', missingHelp: '각 값을 선택하면 문서가 완성됩니다.',
    language: '언어', theme: '테마', english: 'English', korean: '한국어', japanese: '日本語',
    light: '라이트', system: '시스템', dark: '다크', preferences: '환경설정', save: '완료',
    empty: '간결한 지시 하나로 시작하세요.', unrecognized: '문서로 바꿀 수 있습니다. 계속할 타입을 고르세요.',
  },
  ja: {
    menu: 'メニュー', close: 'メニューを閉じる', newDocument: '新規文書', pinned: 'ピン留め', noPins: 'ランチャーから文書をピン留めできます。',
    workOrder: '作業指示', estimate: '見積書', invoice: '請求書', approval: '承認', settings: '設定',
    projectOverview: 'プロジェクト概要', seedInvalid: 'プロジェクト概要の検証に失敗したため、保存されませんでした。',
    expired: '有効期限切れ', computedValue: '計算値',
    overdue: '支払期限超過', missingReference: '参照なし',
    workspace: 'KATAワークスペース', launcher: '検索とコマンド', greeting: '何を構造化しますか？',
    intro: '短い指示を書いてください。KATAが型付きフィールドに変換し、不足を確認します。',
    promptWork: '作業指示を作成', promptEstimate: 'カフェモモの見積書を作成', promptInvoice: '請求書を作成',
    message: '文書を説明してください…', attach: '添付を追加', voice: '音声入力', voiceListening: '聞き取り中…', send: 'メッセージを送信',
    documentView: '文書表示', dataView: 'データ表示', calculated: '計算', passed: '検証済み',
    missing: '必須フィールドが不足しています', missingHelp: '各値を選択すると文書が完成します。',
    language: '言語', theme: 'テーマ', english: 'English', korean: '한국어', japanese: '日本語',
    light: 'ライト', system: 'システム', dark: 'ダーク', preferences: '設定', save: '完了',
    empty: '簡潔な指示から始めましょう。', unrecognized: '文書に変換できます。続けるタイプを選んでください。',
  },
} as const

type Copy = (typeof copy)[Locale]
const workOrder = {
  title: '로그인 화면에 실패 코드 표시', assignee: 'opencode', reviewer: 'Muse', due: '2026-11-20', status: '대기',
  tasks: ['실패 응답 코드 매핑', '로그인 폼 오류 위치에 코드 표시', '회귀 테스트 추가'],
  prohibited: ['인증 흐름 변경', '서버 응답 형식 변경'], reference: 'g1-fix',
}
const estimate = {
  title: '카페 모모 웹사이트 개편', client: '카페 모모', assignee: 'hanhae', validUntil: '2026-11-30', status: '제출됨',
  items: [
    { name: '디자인', quantity: 1, unit: '식', price: 120000 },
    { name: '코딩', quantity: 1, unit: '식', price: 80000 },
    { name: '검수', quantity: 1, unit: '식', price: 20000 },
  ],
}
const invoice = {
  title: '카페 모모 웹사이트 개편', client: '카페 모모', assignee: 'hanhae', issued: '2026-11-19', due: '2026-12-19',
  status: '발행됨', reference: 'doc:estimate-good',
  items: [
    { name: '디자인', quantity: 1, unit: '식', price: 120000 },
    { name: '코딩', quantity: 1, unit: '식', price: 80000 },
    { name: '검수', quantity: 1, unit: '식', price: 20000 },
  ],
}
const initialMessages: Message[] = [
  { id: 1, kind: 'text', role: 'assistant', text: 'intro' },
  { id: 2, kind: 'document', document: 'estimate' },
]
const yen = (value: number) => new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(value)

function Wordmark({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? 'wordmark compact' : 'wordmark'}><strong>KATA</strong><span>CONCISE. FAST. ACCURATE.</span></div>
}

function AccountEntry({ locale, pending, onEnter }: { locale: Locale; pending: boolean; onEnter: () => void }) {
  const t = accountLabels[locale]
  const [showForm, setShowForm] = useState(() => new URLSearchParams(location.search).has('auth-error'))
  const [oauthError, setOauthError] = useState(showForm)
  return (
    <main className="login-shell" lang={locale}>
      <section className="login-panel" aria-label="KATA">
        <Wordmark />
      </section>
      <section className="account-panel" aria-labelledby="account-title">
        <h1 id="account-title">{t.title}</h1>
        {pending && <p role="status">{t.loading}</p>}
        {oauthError && <p role="alert">{t.googlePending}</p>}
        {showForm ? <AuthForm t={t} onSignedIn={onEnter} /> : (
          <Button type="button" onClick={() => { setShowForm(true); setOauthError(false) }}>{t.signIn} / {t.signUp}</Button>
        )}
        <Button type="button" variant="outline" onClick={onEnter}>{t.guest}</Button>
      </section>
    </main>
  )
}

function readDocumentPins(key: string): string[] {
  try {
    const pins: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(pins) ? pins.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function SidebarContent({ t, pinned, onOpen, localNotice, onSettings, onAccount, locale, accountEmail, onNavigate, guideTitle, onGuide }: {
  t: Copy; onSettings: () => void; onAccount: () => void; onNavigate?: () => void
  locale: Locale; accountEmail?: string
  pinned: DocumentRecord[]; onOpen: (record: DocumentRecord) => void; localNotice: string
  guideTitle: string; onGuide: () => void
}) {
  return <div className="sidebar-inner">
    <div className="sidebar-brand"><Wordmark compact /></div>
    <nav className="pinned-nav" aria-label={t.pinned}>
      <p className="nav-label">{t.pinned}</p>
      {pinned.length ? <ul>{pinned.map(record => <li key={record.id}>
        <button type="button" onClick={() => { onNavigate?.(); onOpen(record) }}>
          <Pin aria-hidden="true" /><span className="pinned-title">{documentTitle(record) || record.id}</span>
        </button>
      </li>)}</ul> : <p className="pinned-empty">{t.noPins}</p>}
    </nav>
    <div className="sidebar-footer">
      <p className="local-storage-note">{localNotice}</p>
      <button className="guide-link" type="button" onClick={() => { onGuide(); onNavigate?.() }}><BookOpen aria-hidden="true" />{guideTitle}</button>
      <AccountChip email={accountEmail} locale={locale} onOpen={() => { onNavigate?.(); onAccount() }} />
      <button className="settings-link" type="button" aria-haspopup="dialog" onClick={() => { onNavigate?.(); onSettings() }}><Settings aria-hidden="true" />{t.settings}</button>
    </div>
  </div>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="doc-field"><dt>{label}</dt><dd>{children}</dd></div>
}

function DocumentCard({ kind, t }: { kind: DocKind; t: Copy }) {
  const [dataView, setDataView] = useState(false)
  const config = {
    workOrder: { icon: ClipboardList, label: t.workOrder, id: 'WO-2026-027', title: workOrder.title },
    estimate: { icon: Calculator, label: t.estimate, id: 'EST-2026-011', title: estimate.title },
    invoice: { icon: Receipt, label: t.invoice, id: 'INV-2026-011', title: invoice.title },
  }[kind]
  const Icon = config.icon
  const source = kind === 'workOrder' ? workOrder : kind === 'estimate' ? estimate : invoice
  const total = 'items' in source ? source.items.reduce((sum, item) => sum + item.quantity * item.price, 0) : 0
  return <article className="document-card" aria-labelledby={`${config.id}-title`}>
    <header className="doc-header">
      <div className="doc-type"><span><Icon aria-hidden="true" /></span><div><p>{config.label}</p><code>{config.id} · v1</code></div></div>
      <div className="view-switch" role="group" aria-label={`${t.documentView} / ${t.dataView}`}>
        <button type="button" aria-pressed={!dataView} onClick={() => setDataView(false)}><FileText aria-hidden="true" /><span>{t.documentView}</span></button>
        <button type="button" aria-pressed={dataView} onClick={() => setDataView(true)}><Braces aria-hidden="true" /><span>{t.dataView}</span></button>
      </div>
    </header>
    {dataView ? <pre className="data-view" tabIndex={0}>{JSON.stringify({ type: kind, version: 1, fields: source }, null, 2)}</pre> :
      <div className="document-view">
        <div className="doc-title-row"><div><p className="document-kicker">{config.label.toUpperCase()}</p><h3 id={`${config.id}-title`}>{config.title}</h3></div><span className="status-stamp"><FileCheck aria-hidden="true" />{t.passed}</span></div>
        {kind === 'workOrder' ? <>
          <dl className="field-grid"><Field label="담당">{workOrder.assignee}</Field><Field label="검수자">{workOrder.reviewer}</Field><Field label="기한"><time>{workOrder.due}</time></Field><Field label="상태"><span className="status-chip indigo">{workOrder.status}</span></Field><Field label="근거문서"><a href="#reference"><Link aria-hidden="true" />{workOrder.reference}</a></Field></dl>
          <div className="doc-lists"><div><h4>할일</h4><ol>{workOrder.tasks.map((task) => <li key={task}>{task}</li>)}</ol></div><div><h4>금지</h4><ul>{workOrder.prohibited.map((item) => <li key={item}>{item}</li>)}</ul></div></div>
        </> : <>
          <dl className="field-grid"><Field label="거래처">{kind === 'estimate' ? estimate.client : invoice.client}</Field><Field label="담당">{kind === 'estimate' ? estimate.assignee : invoice.assignee}</Field>
            {kind === 'estimate' ? <><Field label="유효기한"><time>{estimate.validUntil}</time></Field><Field label="상태"><span className="status-chip indigo">{estimate.status}</span></Field></> :
              <><Field label="청구일"><time>{invoice.issued}</time></Field><Field label="입금기한"><time>{invoice.due}</time></Field><Field label="상태"><span className="status-chip vermillion">{invoice.status}</span></Field><Field label="근거견적"><a href="#estimate"><Link aria-hidden="true" />{invoice.reference}</a></Field></>}</dl>
          <div className="items-table" role="table" aria-label="항목"><div className="items-row head" role="row"><span role="columnheader">항목</span><span role="columnheader">수량</span><span role="columnheader">단가</span><span role="columnheader">금액</span></div>
            {(kind === 'estimate' ? estimate.items : invoice.items).map((item) => <div className="items-row" role="row" key={item.name}><span role="cell">{item.name}</span><span role="cell">{item.quantity}{item.unit}</span><span role="cell">{yen(item.price)}</span><span role="cell">{yen(item.price * item.quantity)}</span></div>)}</div>
          <div className="total-row"><span className="calculate-badge">{t.calculated}</span><span>합계</span><strong>{yen(total)}</strong></div>
        </>}
      </div>}
  </article>
}

function SettingsDialog({ dialogRef, locale, theme, onLocale, onTheme, t, account, onClose }: {
  dialogRef: React.RefObject<HTMLDialogElement | null>; locale: Locale; theme: Theme;
  onLocale: (locale: Locale) => void; onTheme: (theme: Theme) => void; t: Copy; account: ReactNode; onClose: () => void
}) {
  return <dialog className="settings-dialog" ref={dialogRef} onClose={onClose} aria-labelledby="settings-title" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
    <div className="settings-sheet"><header><div><p className="eyebrow">KATA / VIEW</p><h2 id="settings-title">{t.preferences}</h2></div><Button type="button" variant="ghost" size="icon" aria-label={t.close} onClick={() => dialogRef.current?.close()}><X aria-hidden="true" /></Button></header>
      <fieldset><legend>{t.language}</legend><div className="segmented">{([['en', t.english], ['ko', t.korean], ['ja', t.japanese]] as const).map(([value, label]) => <label key={value}><input type="radio" name="language" value={value} checked={locale === value} onChange={() => onLocale(value)} /><span>{label}</span></label>)}</div></fieldset>
      <fieldset><legend>{t.theme}</legend><div className="theme-options">{([['light', t.light], ['light dark', t.system], ['dark', t.dark]] as const).map(([value, label]) => <label key={value}><input type="radio" name="theme" value={value} checked={theme === value} onChange={() => onTheme(value)} /><span className={`theme-swatch ${value.replace(' ', '-')}`} aria-hidden="true" /><strong>{label}</strong></label>)}</div></fieldset>
      {account}
      <Button type="button" onClick={() => dialogRef.current?.close()}>{t.save}</Button>
    </div>
  </dialog>
}

function Workspace({ session, onSignedIn }: { session?: AuthSession | null; onSignedIn: () => void }) {
  const accountId = session?.user.id
  const pinsKey = accountId ? `kata-document-pins:account:${accountId}` : 'kata-document-pins:guest'
  const [pins, setPins] = useState(() => readDocumentPins(pinsKey))
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('kata-locale') as Locale) || 'en')
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('kata-theme') as Theme) || 'light dark')
  const [settingsSection, setSettingsSection] = useState<'preferences' | 'account'>()
  const [typePanel, setTypePanel] = useState<TypePanel>({ mode: 'library' })
  const [messages, setMessages] = useState<Message[]>(initialMessages)
  const [draft, setDraft] = useState('')
  const speech = useComposerSpeech(locale, setDraft)
  const [draftType, setDraftType] = useState<DraftType>('workOrder')
  const [collapsed, setCollapsed] = useState(false)
  const [browse, setBrowse] = useState(false)
  const [browseType, setBrowseType] = useState(workOrderSchema.type_name)
  const [boardView, setBoardView] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [recent, setRecent] = useState<DocumentRecord[]>([])
  const [readFailed, setReadFailed] = useState(false)
  const [seedInvalid, setSeedInvalid] = useState(false)
  const [guide, setGuide] = useState<Guide>()
  const sequence = useRef(2)
  const pendingSaves = useRef(new Set<number>())
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const settingsRef = useRef<HTMLDialogElement>(null)
  const typeRef = useRef<HTMLDialogElement>(null)
  const navRef = useRef<HTMLDialogElement>(null)
  const mapRef = useRef<HTMLDialogElement>(null)
  const searchRef = useRef<HTMLDialogElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const t = copy[locale]
  const workCopy = workOrderLabels[locale]
  const typeCopy = typeLabels[locale]
  const customTypes = latestDefinitions(recent)
  const applySyncedDocuments = useCallback((records: DocumentRecord[]) => {
    if (!records.length) return
    void listVisibleDocuments(accountId).then(visible => {
      const updates = new Map(visible.map(record => [record.id, record]))
      setRecent(visible)
      setMessages(current => current.map(message => {
        if (message.kind !== 'saved-document') return message
        const record = updates.get(message.record.id)
        return record ? { ...message, record } : message
      }))
    }).catch(() => setReadFailed(true))
  }, [accountId])
  const cellSync = useCellSync(accountId, applySyncedDocuments)
  const openLookup = [...messages].reverse().find(message =>
    message.kind === 'saved-document' && lookupFields(message.record).fields.length > 0)
  const lookupId = browse ? '*' : openLookup?.kind === 'saved-document' ? openLookup.record.id : undefined
  const lookupOpening = browse ? undefined : openLookup?.id
  const [remoteLookups, setRemoteLookups] = useState<Record<string, LookupValues>>({})
  useEffect(() => {
    if (!accountId || !cellSync.state.exists || !lookupId) return
    const request = new AbortController()
    void fetchDocumentLookups(lookupId, accountId, request.signal).then(values => {
      if (!request.signal.aborted) setRemoteLookups(current => ({ ...current, ...values }))
    }, () => { /* The local document snapshot remains available offline. */ })
    return () => request.abort()
  }, [accountId, boardView, browse, browseType, cellSync.state.exists, lookupId, lookupOpening, recent])

  const lookupTypes = new Map(customTypes.map(({ definition }) => [definition.key, definition]))
  const lookupTargets = new Map(recent.map(record => [record.id, record]))
  function lookupsFor(record: DocumentRecord) {
    if (!record.pendingRevision && Object.hasOwn(remoteLookups, record.id)) return remoteLookups[record.id]
    const { fields, values } = lookupFields(record)
    return Object.fromEntries(fields.map(field => [field.name, resolveLookup(field, values, id => lookupTargets.get(id), key => lookupTypes.get(key))]))
  }
  const openSettings = (section: 'preferences' | 'account') => {
    settingsRef.current?.showModal()
    if (section === 'preferences') settingsRef.current?.querySelector('.settings-sheet')?.scrollTo(0, 0)
    setSettingsSection(section)
  }
  const openTypes = (panel: TypePanel) => {
    setTypePanel(panel)
    settingsRef.current?.close()
    typeRef.current?.showModal()
  }
  useEffect(() => {
    let active = true
    seedProjectOverview(accountId).then(valid => {
      if (active) setSeedInvalid(!valid)
      return listVisibleDocuments(accountId)
    }).then(records => {
      if (!active) return
      if (!localStorage.getItem(guideStateKey) && !records.some(record => record.type === workOrderSchema.type_name)) {
        setGuide(current => current ?? { step: 0 })
      }
      setRecent(current => {
        const known = new Set(current.map(record => record.id))
        const supported = records.filter(record => [workOrderSchema.type_name, projectSchema.type_name, estimateSchema.type_name,
          invoiceSchema.type_name, customDefinitionType, customDocumentType].includes(record.type))
        return [...current, ...supported.filter(record => !known.has(record.id))]
      })
    }, () => { if (active) setReadFailed(true) })
    return () => { active = false }
  }, [accountId])
  useEffect(() => { document.documentElement.lang = locale; localStorage.setItem('kata-locale', locale) }, [locale])
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    if (meta) meta.content = theme
    if (theme === 'light dark') localStorage.removeItem('kata-theme'); else localStorage.setItem('kata-theme', theme)
  }, [theme])
  useEffect(() => {
    if (textareaRef.current && !CSS.supports('field-sizing', 'content')) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`
    }
  }, [draft])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [messages, guide?.step])

  const startGuide = () => {
    setBrowse(false)
    setGuide({ step: 1 })
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }
  const closeGuide = (result: 'completed' | 'skipped') => {
    localStorage.setItem(guideStateKey, result)
    setGuide(undefined)
  }
  const insertExample = (example: string) => {
    setDraftType('workOrder')
    setDraft(example)
    textareaRef.current?.focus()
  }
  const observeGuideView = (recordId: string, dataView: boolean) => {
    setGuide(current => {
      if (current?.step !== 2 || current.recordId !== recordId) return current
      if (dataView) return { ...current, sawData: true }
      return current.sawData ? { step: 3 } : current
    })
  }
  const openDocument = (record: DocumentRecord) => {
    setBrowse(false)
    const id = ++sequence.current
    setMessages(items => [...items, { id, kind: 'saved-document', record }])
  }
  const onCustomSaved = (record: DocumentRecord) => {
    setRecent(items => [record, ...items.filter(item => item.id !== record.id)])
    if (record.type === customDocumentType) {
      typeRef.current?.close()
      openDocument(record)
    } else {
      setTypePanel({ mode: 'library' })
    }
    cellSync.sync()
  }
  const newDocument = () => {
    setBrowse(false)
    setMessages([{ id: ++sequence.current, kind: 'text', role: 'assistant', text: 'empty' }])
  }
  function onRevisionSaved(record: DocumentRecord) {
    if (accountId) { cellSync.sync(); return }
    setRecent(items => [record, ...items.filter(item => item.id !== record.id)])
    setMessages(items => items.map(item => item.kind === 'saved-document' && item.record.id === record.id
      ? { ...item, record } : item))
    cellSync.sync()
  }
  const saveDraft = async (message: DraftMessage, evidence: EvidenceBook = {}, selected: string[] = [], individual: string[] = []) => {
    const { id, draftType: kind } = message
    const fields = draftFields(message)
    if (pendingSaves.current.has(id) || validate(draftSchemas[kind].fields, fields).length) return
    pendingSaves.current.add(id)
    try {
      const record = await saveDocument(kind, fields, accountId, {
        id: message.saveId, candidate: { evidence }, selected, individual, invoiceLookups: cellSync.state.invoiceLookups,
      })
      setRecent(items => [record, ...items.filter(item => item.id !== record.id)])
      setReadFailed(false)
      setMessages(items => items.map(item => item.id === id ? { id, kind: 'saved-document', record } : item))
      cellSync.sync()
      setGuide(current => {
        if (current?.step === 1 && current.submission === id) return { step: 2, recordId: record.id, sawData: false }
        if (current?.step === 3 && current.submission === id) return { step: 4 }
        return current
      })
    } catch (error) {
      if (error instanceof MissingEstimateError) {
        setRecent(items => items.filter(item => item.id !== message.estimate?.id))
        setMessages(items => items.map(item => item.id === id
          ? { ...message, estimate: undefined, referenceFailed: true } : item))
      } else {
        setMessages(items => items.map(item => item.id === id ? { ...message, failed: true, saveIssue: error instanceof Error ? error.message : undefined } : item))
      }
    } finally {
      pendingSaves.current.delete(id)
    }
  }
  const submitText = (value = draft, kind = draftType, shortcut?: DocKind) => {
    const text = value.trim()
    if (!text) return
    const userMessage: Message = { id: ++sequence.current, kind: 'text', role: 'user', text }
    const id = ++sequence.current
    if (shortcut === 'estimate' || shortcut === 'invoice') {
      setMessages(items => [...items, userMessage, { id, kind: 'document', document: shortcut }])
    } else {
      const input = kind === 'workOrder' && text === t.promptWork ? '' : text
      const year = new Date().getFullYear()
      const parsed = kind === 'invoice' ? extractInvoice(input, year) : undefined
      const fields = parsed?.fields ?? (kind === 'estimate' ? extractEstimate(input, year) : ruleBasedCodec.extract(input, year))
      const message: DraftMessage = { id, saveId: crypto.randomUUID(), kind: 'draft', draftType: kind, fields, estimate: matchEstimate(recent, parsed?.estimateHint) }
      if (kind === 'workOrder') setGuide(current => {
        if (current?.step === 1 && text === firstExample) return { step: 1, submission: id }
        if (current?.step === 3 && text === secondExample) return { step: 3, submission: id }
        return current
      })
      setMessages(items => [...items, userMessage, message])
    }
    setDraft('')
  }
  const handleKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      event.currentTarget.form?.requestSubmit()
    }
  }
  const updateDraft = (message: DraftMessage) => {
    if (pendingSaves.current.has(message.id)) return
    setMessages(items => items.map(item => item.id === message.id ? message : item))
  }
  useEffect(() => {
    if (guide?.step === 4) localStorage.setItem(guideStateKey, 'completed')
  }, [guide?.step])
  const openSearch = useCallback(() => {
    const dialog = searchRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
  }, [])
  useEffect(() => {
    const openWithShortcut = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey ||
        !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return
      if (Array.from(document.querySelectorAll('dialog[open]')).some(dialog => dialog !== searchRef.current)) return
      event.preventDefault()
      openSearch()
    }
    window.addEventListener('keydown', openWithShortcut)
    return () => window.removeEventListener('keydown', openWithShortcut)
  }, [openSearch])
  const togglePin = (id: string) => {
    const next = pins.includes(id) ? pins.filter(pin => pin !== id) : [...pins, id]
    localStorage.setItem(pinsKey, JSON.stringify(next))
    setPins(next)
  }
  const openMap = () => { setMapOpen(true); mapRef.current?.showModal() }
  const referenceDraft = [...messages].reverse().find((message): message is DraftMessage =>
    message.kind === 'draft' && message.draftType === 'invoice'
    && validate(invoiceSchema.fields, draftFields(message))[0]?.field.name === '근거견적')
  const visibleRecords = recent.filter(record => record.type !== customDefinitionType)
  const pinned = new Map(visibleRecords.map(record => [record.id, record]))
  const sidebarProps = {
    pinned: pins.flatMap(id => pinned.get(id) ?? []), onOpen: openDocument,
    localNotice: readFailed ? workCopy.readError : cellSync.state.exists ? cellLabels[locale].synced : workCopy.local,
    guideTitle: guideLabels[locale].title, onGuide: startGuide,
    locale, accountEmail: session?.user.email,
    onSettings: () => openSettings('preferences'), onAccount: () => openSettings('account'),
  }
  const estimates = recent.filter(record => record.type === estimateSchema.type_name && usableTrade(record.type, record.fields, record.review))
  const boardTypes: BoardType[] = [
    { key: workOrderSchema.type_name, name: t.workOrder, fields: workOrderSchema.fields },
    { key: estimateSchema.type_name, name: t.estimate, fields: estimateSchema.fields },
    { key: invoiceSchema.type_name, name: t.invoice, fields: invoiceSchema.fields },
    { key: projectSchema.type_name, name: t.projectOverview, fields: projectSchema.fields },
    ...customTypes.map(({ definition }) => ({ key: definition.key, name: definition.name, fields: definition.fields })),
  ]
  const currentBoardType = boardTypes.find(item => item.key === browseType) ?? boardTypes[0]
  const canBoard = currentBoardType.fields.some(field => field.type === 'status' && field.values?.length)
  const boardRecords = visibleRecords.filter(record => record.type === customDocumentType
    ? customDocumentDetails(record.fields)?.definition.key === currentBoardType.key : record.type === currentBoardType.key)
  return <div className={collapsed ? 'app-shell sidebar-collapsed' : 'app-shell'}>
    <aside className="desktop-sidebar"><SidebarContent {...sidebarProps} t={t} /></aside>
    <dialog id="mobile-navigation" className="mobile-nav" ref={navRef} aria-label={t.menu} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}><div><Button variant="ghost" size="icon" aria-label={t.close} className="drawer-close" onClick={() => navRef.current?.close()}><X aria-hidden="true" /></Button><SidebarContent {...sidebarProps} t={t} onNavigate={() => navRef.current?.close()} /></div></dialog>
    <main className={browse ? 'chat-main is-type-board' : 'chat-main'}>
      <header className="app-header"><div><Button variant="ghost" size="icon" aria-label={t.menu} aria-expanded={!collapsed} className="desktop-menu" onClick={() => setCollapsed((value) => !value)}><Menu aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label={t.menu} aria-controls="mobile-navigation" className="mobile-menu" onClick={() => navRef.current?.showModal()}><Menu aria-hidden="true" /></Button><div><p>{t.workspace}</p></div></div>
        <div>
          {!accountId && <DraftInbox locale={locale} onConfirm={() => { void listVisibleDocuments().then(setRecent) }} />}
          <Button type="button" variant="outline" aria-label={t.launcher} aria-haspopup="dialog"
            aria-controls="document-search" aria-keyshortcuts="Meta+K Control+K" onClick={openSearch}>
            <Search aria-hidden="true" /><span>{t.launcher}</span>
          </Button>
        </div>
      </header>
      {accountId && <CellSyncCard sync={cellSync} locale={locale} actions={cellSync.state.exists
        ? <DraftInbox accountId={accountId} locale={locale} onConfirm={cellSync.sync} /> : undefined} />}
      <div className="conversation"><section className="conversation-intro"><p className="eyebrow">CONCISE · FAST · ACCURATE</p><h1>{t.greeting}</h1><div className="prompt-row"><button onClick={() => submitText(t.promptWork, 'workOrder', 'workOrder')} type="button"><ClipboardList aria-hidden="true" />{t.promptWork}</button><button onClick={() => submitText(t.promptEstimate, 'workOrder', 'estimate')} type="button"><Calculator aria-hidden="true" />{t.promptEstimate}</button><button onClick={() => submitText(t.promptInvoice, 'workOrder', 'invoice')} type="button"><Receipt aria-hidden="true" />{t.promptInvoice}</button></div></section>
        <div className="message-list">
          {seedInvalid && <p role="status">{t.seedInvalid}</p>}
          {messages.map((message) => {
          if (message.kind === 'text') return <div key={message.id} className={`message ${message.role}`}><p>{message.role === 'assistant' && message.text in t ? t[message.text as keyof Copy] : message.text}</p></div>
          if (message.kind === 'document') return <DocumentCard key={message.id} kind={message.document} t={t} />
          if (message.kind === 'saved-document') {
            const record = message.record
            const cardProps = {
              record, t, locale, lookups: lookupsFor(record), estimate: record.type === invoiceSchema.type_name
                ? estimates.find(estimate => estimateReference(estimate) === record.fields.근거견적) : undefined,
              onViewChange: guide?.step === 2 && guide.recordId === record.id
                ? (dataView: boolean) => observeGuideView(record.id, dataView) : undefined,
            }
            if (record.id === localSeedId) return <StoredDocumentCard key={message.id} {...cardProps} />
            return <RevisionPanel key={message.id} record={record} accountId={accountId}
              synced={!!cellSync.state.exists} locale={locale} records={visibleRecords} onSaved={onRevisionSaved}>
              {onEdit => record.type === customDocumentType ? <CustomDocumentCard record={record} onEdit={onEdit} lookups={cardProps.lookups} locale={locale} />
                : <><StoredDocumentCard {...cardProps} onEdit={onEdit} /><SavedTradeSources type={record.type} fields={record.fields} review={record.review} locale={locale} />
                  {record.type === invoiceSchema.type_name && record.review &&
                    <InvoicePayments key={record.id + ':' + (record.revisionId ?? 'base')} record={record}
                      accountId={accountId} synced={!!cellSync.state.exists} locale={locale} />}
                  {record.type === estimateSchema.type_name && record.typeVersion === 2 && record.fields.상태 !== '작성중' && record.review &&
                    <QuoteExport key={`${accountId ?? 'guest'}:${record.id}:${record.revisionId ?? 'base'}:${record.updatedAt}`}
                      record={record} accountId={accountId} locale={locale} />}</>}
            </RevisionPanel>
          }
          const issues = validate(draftSchemas[message.draftType].fields, draftFields(message))
            .map(issue => message.referenceFailed && issue.field.name === '근거견적'
              ? { ...issue, code: 'reference' as const } : issue)
          if (issues.length) return <WorkOrderQuestions key={message.id} issues={issues} t={workCopy} draftType={message.draftType}
            estimates={estimates} onEstimate={estimate => updateDraft({ ...message, estimate, referenceFailed: false })}
            onCancel={() => setMessages(items => items.filter(item => item.id !== message.id))}
            onAnswer={(name, value) => updateDraft({ ...message, fields: { ...message.fields, [name]: value } })} />
          const kind = draftSchemas[message.draftType].type_name
          const editReviewField = (field: string, value: unknown) => {
            const fields = { ...message.fields }
            if (value === '') delete fields[field]
            else fields[field] = value
            updateDraft({ ...message, fields, failed: false, saveIssue: undefined })
          }
          const tradeLabels = {
            ko: { tax: '소비세 (JPY)', anchor: '예상 거래의 견적', original: '재발행 원청구', reason: '분할·재발행 사유', select: '선택' },
            en: { tax: 'Consumption tax (JPY)', anchor: 'Estimate for the intended trade', original: 'Invoice being reissued',
              reason: 'Reason for split or reissue', select: 'Choose' },
            ja: { tax: '消費税（JPY）', anchor: '対象取引の見積書', original: '再発行元の請求書',
              reason: '分割・再発行の理由', select: '選択' },
          }[locale]
          return <div key={message.id} className="message assistant">
            {tradeType(kind) && <p>{tradeLabels.tax} <output>{String(draftFields(message).소비세 ?? '—')}</output></p>}
            {kind === invoiceSchema.type_name && <>
              <p>{t.estimate} · {message.estimate ? String(message.estimate.fields.건명) + ' · ' + message.estimate.id : ''}</p>
              <label>{tradeLabels.anchor}<select value={String(message.fields.거래근거 ?? '')}
                onChange={event => editReviewField('거래근거', event.target.value)}>
                <option value="">{tradeLabels.select}</option>
                {estimates.map(item => <option key={item.id} value={estimateReference(item)}>{String(item.fields.건명)} · {item.id}</option>)}
              </select></label>
              <label>{tradeLabels.original}<select value={String(message.fields.원청구 ?? '')}
                onChange={event => editReviewField('원청구', event.target.value)}>
                <option value="">{tradeLabels.select}</option>
                {recent.filter(item => item.type === invoiceSchema.type_name && item.review && item.fields.상태 !== '작성중')
                  .map(item => <option key={item.id} value={estimateReference(item)}>{String(item.fields.건명)} · {item.id}</option>)}
              </select></label>
              <label>{tradeLabels.reason}<input value={String(message.fields.연결사유 ?? '')}
                onChange={event => editReviewField('연결사유', event.target.value)} /></label>
            </>}
            <TradeReviewForm key={JSON.stringify(draftFields(message))} type={kind} fields={draftFields(message)}
              candidate={{ evidence: {} }} actor={accountId} locale={locale} onConfirm={(evidence, selected, individual) =>
                void saveDraft(message, evidence, selected, individual)} />
            <Button type="button" onClick={() => setMessages(items => items.filter(item => item.id !== message.id))}>{t.close}</Button>
            <p role="status">{message.failed ? [workCopy.saveError, message.saveIssue].filter(Boolean).join(' · ') : pendingSaves.current.has(message.id) ? workCopy.saving : ''}</p>
          </div>
        })}
          {guide && <WorkOrderGuide step={guide.step} t={guideLabels[locale]} onStart={startGuide}
            onSkip={() => closeGuide(guide.step === 4 ? 'completed' : 'skipped')}
            onInsert={insertExample} onFinish={() => closeGuide('completed')} />}
          <div ref={endRef} />
        </div>
      </div>
      <div className="composer-wrap">
        <fieldset className="composer-types">
          <legend className="sr-only">{typeCopy.types}</legend>
          {(['workOrder', 'estimate', 'invoice'] as const).map(kind => (
            <label key={kind} className="type-chip">
              <input type="radio" name="draft-type" value={kind} checked={draftType === kind} onChange={() => setDraftType(kind)} />
              <span>{t[kind]}</span>
            </label>
          ))}
          {customTypes.map(entry => <Button key={entry.definition.key} type="button" variant="outline"
            onClick={() => openTypes({ mode: 'write', entry })}>{entry.definition.name}</Button>)}
          <Button type="button" variant="ghost" onClick={() => openTypes({ mode: 'new' })}><Plus aria-hidden="true" />{typeCopy.newType}</Button>
        </fieldset>
        <form className="composer" onSubmit={(event) => { event.preventDefault(); submitText() }}>
          <Button type="button" variant="ghost" size="icon" aria-label={t.attach}><Plus aria-hidden="true" /></Button>
          <label className="sr-only" htmlFor="message-input">{t.message}</label>
          <textarea ref={textareaRef} id="message-input" name="message" rows={1} value={draft}
            placeholder={t.message} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKey} />
          <Button type="button" variant="ghost" size="icon"
            className={speech.listening ? 'composer-speech is-listening' : 'composer-speech'} aria-label={t.voice}
            aria-busy={speech.listening} aria-disabled={speech.listening} onClick={speech.start}>
            <Mic aria-hidden="true" />
          </Button>
          <Button type="submit" size="icon" aria-label={t.send} disabled={!draft.trim()}><ArrowUp aria-hidden="true" /></Button>
        </form>
        <p className="composer-speech-note" role="status">{speech.notice || (speech.listening ? t.voiceListening : '')}</p>
        <p>Enter to send · Shift + Enter for new line</p>
      </div>
      <TypeBoard key={currentBoardType.key} active={browse} type={currentBoardType} types={boardTypes} board={boardView}
        records={boardRecords} allRecords={visibleRecords} lookupsFor={lookupsFor} accountId={accountId} locale={locale}
        onType={key => { setBrowseType(key); setBoardView(false) }}
        onBoard={setBoardView} onMap={openMap}
        onClose={() => setBrowse(false)} onOpen={openDocument} onSaved={onRevisionSaved} />
    </main>
    <DocumentMap dialog={mapRef} active={mapOpen} onClose={() => setMapOpen(false)}
      records={visibleRecords} types={boardTypes} locale={locale} canBoard={canBoard}
      onView={board => { setBrowse(true); setBoardView(board); mapRef.current?.close() }}
      onOpen={record => { mapRef.current?.close(); openDocument(record) }} />
    <DocumentSearch key={accountId ?? 'guest'} dialog={searchRef} accountId={accountId} locale={locale}
      records={visibleRecords} pins={pins} onTogglePin={togglePin} onOpen={openDocument}
      actions={[
        { label: t.newDocument, run: newDocument },
        { label: boardLabels[locale].board, run: () => {
          if (!canBoard) setBrowseType(workOrderSchema.type_name)
          setBoardView(true)
          setBrowse(true)
        } },
        { label: mapLabels[locale].title, run: openMap },
      ]} onReference={referenceDraft
        ? estimate => updateDraft({ ...referenceDraft, estimate, referenceFailed: false }) : undefined} />
    <SettingsDialog dialogRef={settingsRef} locale={locale} theme={theme} onLocale={setLocale} onTheme={setTheme} t={t} onClose={() => setSettingsSection(undefined)}
      account={<>
        <Button type="button" variant="outline" onClick={() => openTypes({ mode: 'library' })}>{typeCopy.types}</Button>
        {settingsSection && <>
          <AccountSettings session={session} locale={locale} focusOnOpen={settingsSection === 'account'} onSignedIn={onSignedIn} />
          {accountId && cellSync.state.exists && <>
            <DocumentExchangePanel key={accountId} accountId={accountId} documents={visibleRecords} onConfirmed={cellSync.sync} />
            <CellTokens accountId={accountId} locale={locale} />
            <PluginStore key={accountId} accountId={accountId} locale={locale} />
            <LibraryImport key={accountId} accountId={accountId} locale={locale} onApplied={cellSync.sync} />
          </>}
        </>}
        <CellTransfer accountId={accountId} locale={locale} onRestore={cellSync.restoreArchive}
          onPrepare={async () => !accountId || (!navigator.onLine && cellSync.state.exists === false)
            || await cellSync.refreshForTransfer() === true}
          onImported={records => { applySyncedDocuments(records); cellSync.sync() }} />
      </>} />
    <TypeDialog dialog={typeRef} panel={typePanel} locale={locale} entries={customTypes} records={recent}
      accountId={accountId} onPanel={setTypePanel} onSaved={onCustomSaved}
      builtins={[
        { name: t.workOrder, fields: workOrderSchema.fields }, { name: t.estimate, fields: estimateSchema.fields },
        { name: t.invoice, fields: invoiceSchema.fields }, { name: t.approval, fields: [] },
      ]} />
  </div>
}

export default function App() {
  const { data: session, isPending } = authClient.useSession()
  const [entered, setEntered] = useState(false)
  useEffect(() => { if (session) setEntered(true) }, [session])

  const enter = () => setEntered(true)
  const locale = (localStorage.getItem('kata-locale') as Locale) || 'en'
  return entered || session ? <Workspace key={session?.user.id ?? 'guest'} session={session} onSignedIn={enter} />
    : <AccountEntry locale={locale} pending={isPending} onEnter={enter} />
}
