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

export const workflows = [
  {
    id: 'type', guide: 'create-a-type',
    title: ['Add a document type', '타입 넣기', '文書の型を追加する'],
    summary: ['Give Kata a definition or a sample document. Review the suggested fields and their source phrases, keep or exclude each field, and choose which fields are required. Save the type and use it to write a document.', '정의 문장이나 예시 문서를 넣으세요. 원문 근거가 있는 칸 후보를 보고, 칸마다 수락·제외와 필수 여부를 정합니다. 저장한 타입으로 바로 문서를 쓸 수 있습니다.', '定義文や見本文書を入力します。根拠となる原文と項目候補を見ながら、採用・除外と必須かどうかを決めます。保存した型で文書を作成できます。'],
    note: ['Create a type in the app without writing JSON. To use an existing template pack, open Settings → Document library pack in an active account cell, preview the pack, then apply it.', '타입을 직접 만들 때 JSON을 쓸 필요가 없습니다. 기존 템플릿 팩은 계정 셀을 시작한 뒤 설정 → 문서 라이브러리 팩에서 미리 보고 적용하세요.', '型を作るときにJSONを書く必要はありません。既存のテンプレートパックはアカウントのセルを開始し、設定の「文書ライブラリパック」で確認してから適用します。'],
  },
  {
    id: 'manage', guide: 'manage-documents',
    title: ['Manage your documents', '문서 관리하기', '文書を管理する'],
    summary: ['Your cell holds your documents. Open the draft inbox to review a proposed document and its evidence. A person confirms it. Open a saved document to see its revision history.', '셀은 내 문서가 모이는 공간입니다. 초안함에서 제안된 문서와 근거를 검토하고 사람이 확정합니다. 저장한 문서를 열면 개정 이력을 볼 수 있습니다.', 'セルは自分の文書を保管する場所です。下書き一覧で文書と根拠を確認し、人が確定します。保存した文書を開くと改訂履歴を見られます。'],
    note: ['Guest documents stay in this browser on this device. Start a personal cloud cell to sync across signed-in devices.', '게스트 문서는 이 기기의 브라우저에 머뭅니다. 로그인한 기기끼리 동기화하려면 개인 클라우드 셀을 시작하세요.', 'ゲスト文書はこの端末のブラウザーに保存されます。ログイン済みの端末間で同期するには個人クラウドセルを開始します。'],
  },
  {
    id: 'use', guide: 'input',
    title: ['Write and find documents', '문서 쓰고 찾기', '文書を作成して探す'],
    summary: ['Use 담당 (assignee), 기한 (due date), and 할일 (tasks) in a work order. Answer any clarification, then switch between document and data views.', '작업지시에 담당·기한·할일 라벨을 쓰세요. 카타가 되묻는 값을 채운 뒤 문서 보기와 데이터 보기를 오갈 수 있습니다.', '作業指示に担当者の담당、期限の기한、作業の할일を使います。聞き返された値を入力したら、文書ビューとデータビューを切り替えられます。'],
    note: ['Search with words and field conditions. The results show totals for eligible trade documents.', '검색어와 칸 조건으로 문서를 찾으세요. 집계 대상인 거래 문서는 검색 결과에 합계가 표시됩니다.', 'キーワードと項目条件で文書を探せます。集計対象の取引文書は検索結果に合計が表示されます。'],
  },
  {
    id: 'connect', guide: 'references',
    title: ['Connect documents and tools', '문서와 도구 연결하기', '文書とツールをつなぐ'],
    summary: ['Select a confirmed estimate as an invoice’s source. The invoice keeps the reference and brings in its items. An MCP agent can submit a draft for someone to review in the inbox.', '확정 견적서를 청구서의 근거견적으로 선택하세요. 청구서가 참조를 남기고 항목을 가져옵니다. MCP 에이전트는 초안을 보내고, 초안함에서 사람이 검토합니다.', '確定済みの見積書を請求書の根拠に選びます。請求書に参照が残り、明細が引き継がれます。MCPエージェントが提出した下書きは人が確認します。'],
    note: ['An XLSX plug-in uses a codec to turn spreadsheet observations into a draft. Review the values in Kata before confirming them.', 'XLSX 플러그인은 코덱으로 스프레드시트 관측값을 초안으로 바꿉니다. 카타에서 값을 대조한 뒤 확정하세요.', 'XLSXプラグインはコーデックで表計算ファイルの観測値を下書きに変換します。Kataで値を照合してから確定します。'],
  },
] as const

export const cellTables = {
  title: ['Tables in your cell', '셀 안의 테이블', 'セル内のテーブル'],
  body: ['Each type has a table view. Each document is a row, and the type determines the columns. A cell can hold tables with different columns. There is no fixed number of type tables.', '타입 하나를 표 하나로 봅니다. 문서 하나가 한 행이고, 열 구성은 타입마다 다릅니다. 한 셀에 서로 다른 표를 여러 개 둘 수 있고, 타입 표 개수에 별도 상한을 두지 않습니다.', '型ごとに表があり、文書1件が1行です。列の構成は型によって違います。一つのセルに異なる表を複数置け、型の表の数に固定の上限はありません。'],
  storage: ['These are views of the cell’s stored documents. Adding a type adds a definition to the cell.', '이 표는 셀에 저장된 문서를 타입별로 본 모습입니다. 타입을 추가하면 셀에 정의가 하나 더 저장됩니다.', 'この表はセルに保存された文書を型別に表示したものです。型を追加すると、セルに定義が一つ保存されます。'],
  examples: [
    {
      name: ['Work orders', '작업지시', '作業指示'],
      columns: [['Title', '제목', '件名'], ['Assignee', '담당', '担当者'], ['Due date', '기한', '期限']],
      rows: [
        [['Book the kickoff room', '킥오프 회의실 예약', 'キックオフ会議室予約'], ['Mina', '미나', 'ミナ'], ['12/15', '12/15', '12/15']],
        [['Send the print proof', '인쇄 교정본 보내기', '印刷校正を送付'], ['Kai', '카이', 'カイ'], ['12/16', '12/16', '12/16']],
      ],
    },
    {
      name: ['Estimates', '견적서', '見積書'],
      columns: [['Title', '건명', '件名'], ['Client', '거래처', '取引先'], ['Valid until', '유효기한', '有効期限']],
      rows: [
        [['Poster print', '포스터 인쇄', 'ポスター印刷'], ['Studio North', '스튜디오 노스', 'スタジオノース'], ['12/20', '12/20', '12/20']],
        [['Site update', '사이트 개편', 'サイト更新'], ['Paper Press', '페이퍼 프레스', 'ペーパープレス'], ['12/22', '12/22', '12/22']],
      ],
    },
  ],
} as const

export const roadmap = {
  title: ['Where Kata is heading', '카타의 발전 방향', 'Kataの進む方向'],
  body: ['Kata is not just a document app. It is a small platform where type definitions themselves are data. One canonical source, and everything else derived from it. The items below are direction, not promises; each starts when real use calls for it.', '카타는 문서 앱이 아니라, 타입 정의 자체가 데이터인 작은 플랫폼을 지향합니다. 정본은 하나, 나머지는 전부 거기서 파생됩니다. 아래는 약속이 아니라 방향이며, 실사용에서 필요해지는 순서대로 착수합니다.', 'Kataは単なる文書アプリではなく、型の定義そのものがデータである小さなプラットフォームを目指します。正本は一つ、他はすべてそこから派生します。以下は約束ではなく方向であり、実際の利用で必要になった順に着手します。'],
  items: [
    {
      name: ['Lookup between documents', '문서 간 룩업', '文書間のルックアップ'],
      status: ['Implemented', '구현 완료', '実装済み'],
      body: ['An invoice pulls the client and total from its source estimate. Derived values are computed at read time, never stored as a second copy.', '청구서가 근거 견적의 거래처와 합계를 끌어와 보여줍니다. 파생 값은 조회 시점에 계산하며, 복사본으로 저장하지 않습니다.', '請求書が元の見積書から取引先と合計を引き継いで表示します。派生値は参照時に計算し、複製として保存しません。'],
    },
    {
      name: ['A map of your tables', '테이블 지도', 'テーブルマップ'],
      status: ['Planned', '예정', '予定'],
      body: ['A built-in meta type that lists every table in your cell and how they connect. It updates itself when types are created, changed, or retired. The map is for reading; type definitions stay the canonical source.', '셀 안의 모든 테이블과 연결을 한눈에 보는 메타 타입을 기본 탑재할 예정입니다. 타입이 생기고 바뀌고 종료될 때마다 스스로 갱신됩니다. 지도는 보는 곳이고, 정본은 타입 정의입니다.', 'セル内のすべてのテーブルと接続を一覧できるメタ型を標準搭載する予定です。型の作成・変更・終了に合わせて自動で更新されます。マップは閲覧用で、正本は型の定義です。'],
    },
    {
      name: ['Types written by AI, checked by Kata', 'AI가 쓰고 카타가 검사하는 타입', 'AIが書き、Kataが検証する型'],
      status: ['Planned', '예정', '予定'],
      body: ['Anyone can ask an AI to design a table. The proposal arrives as a draft, Kata validates it against the spec, and a person confirms it — the same draft-and-confirm pattern as documents.', '누구든 AI에게 테이블 설계를 맡길 수 있게 할 예정입니다. 제안은 초안으로 도착하고, 카타가 규격으로 검증하고, 사람이 확정합니다. 문서와 같은 초안→확정 패턴입니다.', '誰でもAIにテーブルの設計を頼めるようにする予定です。提案は下書きとして届き、Kataが仕様で検証し、人が確定します。文書と同じ下書き→確定のパターンです。'],
    },
    {
      name: ['Duplicate rules as declarations', '중복 기준을 선언으로', '重複基準を宣言で'],
      status: ['Planned', '예정', '予定'],
      body: ['Each type will declare what counts as a duplicate, so checking is part of the definition instead of hidden code.', '타입마다 무엇이 중복인지 선언하게 할 예정입니다. 중복 검사가 숨은 코드가 아니라 정의의 일부가 됩니다.', '型ごとに何が重複かを宣言できるようにする予定です。重複チェックが隠れたコードではなく、定義の一部になります。'],
    },
    {
      name: ['Screens on demand, saved as definitions', '필요할 때 그리는 화면, 정의로 저장', '必要なときに描く画面、定義として保存'],
      status: ['Direction', '방향', '方向性'],
      body: ['Instead of pre-building every view, an agent draws the screen you need and always returns a saveable type or view definition with it. Save it once and it becomes a fixed view you can reuse or share as a template. Input still goes through validation into the canonical document.', '모든 보기를 미리 만드는 대신, 에이전트가 필요한 화면을 그때그때 그리고 저장 가능한 타입·뷰 정의를 항상 함께 냅니다. 한 번 저장하면 고정 보기가 되어 재사용하거나 템플릿으로 공유할 수 있습니다. 입력은 여전히 검증을 거쳐 정본 문서로 들어갑니다.', 'すべてのビューを事前に作る代わりに、エージェントが必要な画面をその場で描き、保存可能な型・ビュー定義を必ず添えます。一度保存すれば固定ビューになり、再利用やテンプレート共有ができます。入力は検証を経て正本の文書に入ります。'],
    },
  ],
} as const
