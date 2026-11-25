export type Locale = 'en' | 'ko' | 'ja'
export type Localized = readonly [string, string, string]
export const locales: Locale[] = ['en', 'ko', 'ja']
export const text = (locale: Locale, copy: Localized) => copy[locales.indexOf(locale)]

export const labels = {
  docs: ['Docs', '문서', 'ドキュメント'],
  readDocs: ['Read the docs', '문서 읽기', 'ドキュメントを読む'],
  docNavigation: ['Document navigation', '문서 이동', 'ドキュメントの移動'],
  previousDoc: ['Previous', '이전 문서', '前へ'],
  nextDoc: ['Next', '다음 문서', '次へ'],
  pricing: ['Pricing', '요금', '料金'],
  app: ['Open app', '앱 열기', 'アプリを開く'],
  continue: ['Continue in the app', '앱에서 계속하기', 'アプリで続ける'],
  language: ['Language', '언어', '言語'],
  theme: ['Theme', '테마', 'テーマ'],
  system: ['System', '시스템', 'システム'],
  light: ['Light', '라이트', 'ライト'],
  dark: ['Dark', '다크', 'ダーク'],
  title: ['Work documents with a type.', '문서는 타입이 있는 데이터다.', '業務文書は、型のあるデータ。'],
  subtitle: ['Write a sentence. Kata fills the fields and checks what’s missing.', '한 문장을 쓰면 카타가 칸을 채우고 빠진 내용을 확인합니다.', '一文を書くと、Kataが項目を埋め、不足を確認します。'],
  playDemo: ['Play demo', '데모 재생', 'デモを再生'],
  pauseDemo: ['Pause demo', '데모 멈추기', 'デモを一時停止'],
  demo: ['Try a work order', '작업지시 써 보기', '作業指示を試す'],
  input: ['Work order text', '작업지시 문장', '作業指示の文'],
  hint: ['The demo uses the app’s Korean input labels. Enter checks the draft. Shift + Enter adds a line.', '데모는 앱의 한국어 입력 라벨을 사용합니다. Enter로 검사하고 Shift + Enter로 줄을 바꿉니다.', 'デモはアプリと同じ韓国語の入力ラベルを使います。Enterで確認、Shift + Enterで改行できます。'],
  complete: ['Complete example', '완성 예문', '入力済みの例'],
  reordered: ['Reordered example', '순서가 뒤섞인 예문', '項目の順序が異なる例'],
  requiredFields: ['Required fields', '필수 칸', '必須項目'],
  exampleInput: ['Example input', '입력 예문', '入力例'],
  pitfalls: ['Common mistakes', '자주 틀리는 곳', 'よくある間違い'],
  exampleSource: ['Public estimate sample', '공개 견적 기재례', '公開の見積記入例'],
  fictionalTrade: ['Fictional documents using items and amounts from a public example.', '공개 기재례의 품목과 금액을 사용한 가상 문서입니다.', '公開記入例の品目と金額を使った架空の文書です。'],
  client: ['Client', '거래처', '取引先'],
  total: ['Total', '합계', '合計'],
  sourceEstimate: ['Source estimate', '근거 견적', '元の見積書'],
  missing: ['Missing assignee', '담당이 빠진 예문', '担当者が未入力の例'],
  check: ['Check draft', '초안 검사', '下書きを確認'],
  pass: ['Check passed', '검사 통과', '確認済み'],
  ask: ['Needs clarification', '되묻기', '要確認'],
  required: ['Fill in this field.', '이 칸을 채워 주세요.', 'この項目を入力してください。'],
  invalid: ['Check the field format.', '칸 형식을 확인해 주세요.', '項目の形式を確認してください。'],
  ref: ['Choose an existing document in the app.', '앱에서 기존 문서를 선택해 주세요.', 'アプリで既存の文書を選んでください。'],
  privacy: ['The demo runs on this page and saves no documents.', '데모는 이 페이지에서만 실행되며 문서를 저장하지 않습니다.', 'デモはこのページ内で動作し、文書は保存されません。'],
  showcase: ['See what a document can do', '문서로 되는 일', '文書でできること'],
  docView: ['Document view', '문서로 보기', '文書ビュー'],
  dataView: ['Data view', '데이터로 보기', 'データビュー'],
  explainerTitle: ['Kata in action', '카타 사용 흐름', 'Kataの使い方'],
  explainerDescription: ['See how a sentence becomes a checked work order, how views switch, and how an estimate becomes an invoice.', '한 문장이 검사된 작업지시가 되는 과정과 보기 전환, 견적에서 청구로 이어지는 흐름을 보세요.', '一文から作業指示を作成して確認する流れ、ビューの切り替え、見積書から請求書を作る手順を紹介します。'],
  rules: ['Three checks before saving', '저장 전 세 가지 검사', '保存前の3つの確認'],
  ruleOne: ['Required fields must have a value.', '필수 칸이 비어 있으면 저장할 수 없습니다.', '必須項目には値が必要です。'],
  ruleTwo: ['Each value must match its field type. A date field needs a valid date.', '값은 칸 타입과 맞아야 합니다. 날짜 칸에는 유효한 날짜만 들어갑니다.', '値は項目の型と一致する必要があります。日付欄には有効な日付を入力します。'],
  ruleThree: ['References must point to existing documents.', '참조한 문서는 실제로 있어야 합니다.', '参照先の文書が存在する必要があります。'],
  local: ['Your device comes first', '내 기기부터', 'まずは自分の端末に'],
  localBody: ['Start with documents in your device’s local cell. Create an account when you need cloud storage, sharing, or purchases.', '문서는 먼저 내 기기의 로컬 셀에 저장합니다. 클라우드 저장, 공유, 구매가 필요할 때 계정을 만듭니다.', '文書はまず端末のローカルセルに保存されます。クラウド保存、共有、購入が必要になったらアカウントを作成します。'],
  agent: ['Agents draft. People confirm.', '에이전트는 초안까지만 쓴다. 확정은 사람이 한다.', 'エージェントは下書きまで。確定は人が行います。'],
  agentBody: ['Kata’s MCP connection is live.', '카타의 MCP 연결은 이미 열려 있습니다.', 'KataのMCP接続はすでに利用できます。'],
  recipient: ['Recipients can read and use documents for free.', '문서를 받는 사람은 무료로 열람하고 사용할 수 있습니다.', '受け取った文書の閲覧と利用は無料です。'],
  faq: ['Frequently asked questions', '자주 묻는 질문', 'よくある質問'],
  final: ['Make your first work order', '첫 작업지시를 만들어 보세요', '最初の作業指示を作ってみましょう'],
  contents: ['Contents', '목차', '目次'],
  sample: ['Example document', '예시 문서', '文書サンプル'],
} satisfies Record<string, Localized>

export const plans = [
  {
    name: ['Free core app', '본체 무료', '基本アプリは無料'],
    body: ['Create, check, and keep documents on your device.', '기기에서 문서를 만들고 검사하고 보관하세요.', '端末で文書を作成、確認、保存できます。'],
    features: [
      ['Start as a guest', '게스트로 시작', 'ゲストとして開始'],
      ['Check required fields in drafts', '초안의 필수 칸 검사', '下書きの必須項目を確認'],
      ['Switch between document and data views', '문서 보기와 데이터 보기 전환', '文書ビューとデータビューを切り替え'],
    ],
  },
  {
    name: ['Cloud subscription', '클라우드 구독', 'クラウドのサブスクリプション'],
    body: ['A subscription for cloud features is in preparation.', '클라우드 기능을 위한 구독을 준비 중입니다.', 'クラウド機能向けの契約プランを準備中です。'],
    features: [
      ['Personal cloud cell', '개인 클라우드 셀', '個人用クラウドセル'],
      ['Sync across signed-in devices', '로그인한 기기 간 동기화', 'ログインした端末間で同期'],
      ['Review devices and revoke sessions', '기기 목록 확인과 세션 해제', '端末の確認とセッションの無効化'],
    ],
  },
  {
    name: ['Templates', '템플릿', 'テンプレート'],
    body: ['Individual templates are planned for the store.', '템플릿은 스토어에서 개별 구매할 수 있게 할 예정입니다.', 'ストアでテンプレートを個別購入できるよう準備しています。'],
    features: [
      ['Browse templates in the store', '스토어에서 템플릿 둘러보기', 'ストアでテンプレートを閲覧'],
      ['Choose templates by document type', '문서 타입에 맞는 템플릿 선택', '文書タイプに合うテンプレートを選択'],
      ['Buy templates individually', '필요한 템플릿만 개별 구매', '必要なテンプレートを個別に購入'],
    ],
  },
] as const

export const faq = [
  [['Do I need an account to start?', '시작하려면 계정이 필요한가요?', '始めるにはアカウントが必要ですか？'], ['No. You can start as a guest and create local documents.', '게스트로 시작해 내 기기에 문서를 만들 수 있습니다.', 'ゲストとして端末に文書を作成できます。']],
  [['Does the demo save my text?', '데모에 쓴 문장은 저장되나요?', 'デモに入力した文は保存されますか？'], ['The demo checks your text in the browser. Open the app to save a document.', '데모는 브라우저에서 문장을 검사합니다. 문서를 저장하려면 앱을 열어 주세요.', 'デモはブラウザー内で文を確認します。保存するときはアプリを開いてください。']],
  [['What if a field is missing?', '칸이 비어 있으면 어떻게 되나요?', '未入力の項目があるとどうなりますか？'], ['Kata asks for the missing value so you can complete the draft.', '카타가 빠진 값을 되물어 초안을 완성할 수 있게 합니다.', 'Kataが不足している値を尋ね、下書きを完成できるようにします。']],
  [['Can an agent confirm my document?', '에이전트가 문서를 확정할 수 있나요?', 'エージェントが文書を確定できますか？'], ['An agent can prepare a draft. You confirm it yourself.', '에이전트는 초안을 만들 수 있고 확정은 사람이 합니다.', 'エージェントは下書きを作成でき、確定は利用者が行います。']],
] as const

export const fieldLabels: Record<string, Localized> = {
  제목: ['Title', '제목', '件名'], 담당: ['Assignee', '담당', '担当者'], 기한: ['Due date', '기한', '期限'],
  상태: ['Status', '상태', '状態'], 할일: ['Tasks', '할 일', '作業'], 금지: ['Restrictions', '금지', '禁止事項'],
  참조문서: ['Reference', '참조 문서', '参照文書'], 메모: ['Note', '메모', 'メモ'],
}
