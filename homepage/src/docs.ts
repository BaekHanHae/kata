import estimateSchema from '../../schema-estimate.json' with { type: 'json' }
import invoiceSchema from '../../schema-invoice.json' with { type: 'json' }
import type { Localized } from './copy'

type Article = { slug: string; title: Localized; paragraphs: Localized[]; typeGuide?: {
  schema: typeof estimateSchema | typeof invoiceSchema; example: string; pitfalls: Localized[]
} }

export const tradeFieldLabels: Record<string, Localized> = {
  건명: ['Title', '건명', '件名'], 거래처: ['Client', '거래처', '取引先'],
  담당: ['Assignee', '담당', '担当者'], 상태: ['Status', '상태', '状態'],
  유효기한: ['Valid until', '유효기한', '有効期限'], 항목: ['Items', '항목', '明細'],
  청구일: ['Issue date', '청구일', '請求日'], 입금기한: ['Payment due', '입금기한', '支払期限'],
  근거견적: ['Source estimate', '근거견적', '元の見積書'],
}
type Group = { label?: Localized; articles: Article[] }

export const groups: Group[] = [
  { articles: [{
    slug: '', title: ['Getting started', '시작하기', 'はじめに'], paragraphs: [
      ['Open the app as a guest and select Work order above the input box. Use the in-app guide to insert a sample, or paste the example below and send it. Enter sends and Shift + Enter inserts a new line.', '게스트로 앱을 열고 입력창 위에서 작업지시를 선택합니다. 앱 가이드에서 예문을 넣거나 아래 예문을 붙여 넣고 보냅니다. Enter는 전송, Shift + Enter는 줄바꿈입니다.', 'ゲストとしてアプリを開き、入力欄の上で作業指示を選択します。アプリ内ガイドで例文を入力するか、下の例文を貼り付けて送信します。Enterで送信、Shift + Enterで改行します。'],
      ['When the check passes, switch between document and data views. Next, send a sentence without an assignee and fill in the requested field. You can reopen both saved documents from Recent.', '검사를 통과하면 문서 보기와 데이터 보기를 전환해 보세요. 그다음 담당이 빠진 문장을 보내고 되묻는 칸을 채우세요. 저장한 두 문서는 최근 문서에서 다시 열 수 있습니다.', '確認を通過したら文書ビューとデータビューを切り替えます。次に担当者を省いた文を送り、尋ねられた項目を埋めます。保存した文書は「最近」から開き直せます。'],
    ],
  }] },
  { label: ['Core concepts', '핵심 개념', '基本概念'], articles: [
    { slug: 'types-and-fields', title: ['Types and fields', '타입과 칸', '型と項目'], paragraphs: [
      ['A document type defines its fields, the values they accept, and which fields are required. A work order, for example, has an assignee, due date, and task list.', '문서 타입은 어떤 칸이 있는지, 어떤 값을 받는지, 무엇이 필수인지 정합니다. 예를 들어 작업지시에는 담당, 기한, 할 일 목록이 있습니다.', '文書の型は項目、受け付ける値、必須項目を定義します。例えば作業指示には担当者、期限、作業一覧があります。'],
    ] },
    { slug: 'validator', title: ['Validator', '검사기', '検証'], paragraphs: [
      ['The codec extracts possible field values. The validator checks required values and their types. An invoice can only be saved if its source estimate exists.', '코덱은 칸에 들어갈 후보 값을 추출합니다. 검사기는 필수 값과 칸 타입을 확인합니다. 청구서를 저장하려면 근거 견적서가 존재해야 합니다.', 'コーデックは項目に入る値の候補を抽出します。検証機能は必須の値と型を確認します。請求書を保存するには元の見積書が必要です。'],
    ] },
    { slug: 'clarification', title: ['Clarification', '되묻기', '聞き返し'], paragraphs: [
      ['Kata presents fields that need attention. Fill in the missing value or correct its format. The app saves the document when the draft passes its checks.', '카타는 확인이 필요한 칸을 보여줍니다. 빠진 값을 채우거나 형식을 고치면 초안이 검사를 통과할 때 앱에 저장됩니다.', 'Kataは確認が必要な項目を表示します。不足した値を入力するか形式を修正すると、検証を通過した文書が保存されます。'],
    ] },
    { slug: 'cells', title: ['Cells', '셀', 'セル'], paragraphs: [
      ['A cell holds work documents. Guest documents start on this device. When you start cloud sync, your personal cloud cell holds your synced work documents.', '셀은 업무 문서를 담는 단위입니다. 게스트 문서는 이 기기에 저장됩니다. 클라우드 동기화를 시작하면 개인 클라우드 셀에 동기화된 업무 문서가 들어갑니다.', 'セルは業務文書を入れる単位です。ゲストの文書は端末に保存されます。クラウド同期を開始すると、同期した業務文書は個人のクラウドセルに入ります。'],
    ] },
    { slug: 'dual-view', title: ['Two views', '이중 보기', '2つのビュー'], paragraphs: [
      ['Document view presents a readable document. Data view shows its named fields and values. Both views describe the same document.', '문서 보기는 읽기 좋은 문서를 보여줍니다. 데이터 보기에서는 칸 이름과 값을 확인합니다. 두 화면은 같은 문서를 보여줍니다.', '文書ビューは読みやすい形で、データビューは項目名と値で表示します。どちらも同じ文書を表示します。'],
    ] },
    { slug: 'references', title: ['References and links', '참조와 링크', '参照とリンク'], paragraphs: [
      ['A reference identifies another document by its key. For example, an invoice can point to its source estimate. Open the linked estimate to check the source.', '참조는 키로 다른 문서를 가리킵니다. 예를 들어 청구서에는 근거 견적을 연결할 수 있습니다. 링크를 열어 근거 견적을 확인합니다.', '参照はキーで別の文書を指します。例えば請求書に元の見積書を紐づけられます。リンクを開いて根拠となる見積書を確認できます。'],
    ] },
  ] },
  { label: ['Document types', '타입별 문서', '文書の型'], articles: [
    { slug: 'work-order', title: ['Work order', '작업지시', '作業指示'], paragraphs: [
      ['Required fields are title, assignee, due date, status, and tasks. Status defaults to 대기 (waiting). Write a short title and use YYYY-MM-DD for an exact date.', '필수 칸은 제목, 담당, 기한, 상태, 할 일입니다. 상태의 기본값은 대기입니다. 제목은 짧게 쓰고 정확한 날짜는 YYYY-MM-DD 형식으로 입력하세요.', '必須項目は件名、担当者、期限、状態、作業です。状態の初期値は대기（待機）です。件名を短く書き、正確な日付はYYYY-MM-DDで入力します。'],
      ['Use a single name for the assignee and separate tasks with commas. If Kata asks for a missing assignee or an invalid date, correct the indicated field.', '담당은 이름 하나를 쓰고 할 일은 쉼표로 구분합니다. 담당 누락이나 날짜 오류로 되물으면 표시된 칸을 고치세요.', '担当者には名前を一つ入力し、作業はコンマで区切ります。担当者の不足や日付の誤りを尋ねられたら、指定された項目を直します。'],
    ] },
    { slug: 'estimate', title: ['Estimate', '견적서', '見積書'], paragraphs: [
      ['Select Estimate above the input. Kata calculates the total from each item’s unit price and quantity.', '입력창 위에서 견적서를 선택하세요. 카타가 항목별 단가와 수량으로 합계를 계산합니다.', '入力欄の上で見積書を選択します。Kataが明細の単価と数量から合計を計算します。'],
    ], typeGuide: {
      schema: estimateSchema,
      example: '카페 모모 홈페이지 제작 견적을 만들어줘. 거래처는 카페 모모, 담당은 hanhae, 유효기한은 2026-11-30, 항목: 디자인 1식 120000원, 코딩 1식 80000원, 검수 1식 20000원',
      pitfalls: [
        ['Use YYYY-MM-DD for the date and separate items with commas. End unit prices with 원. To set a quantity, use a whole number such as x2. Status defaults to 작성중 (draft).', '유효기한은 YYYY-MM-DD로 쓰고, 항목은 쉼표로 나눕니다. 단가 뒤에 원을 붙이고 수량은 x2처럼 정수로 입력합니다. 상태 기본값은 작성중입니다.', '有効期限はYYYY-MM-DDで記入し、明細はコンマで区切ります。単価には원を付け、数量はx2のような整数で指定します。状態の初期値は작성중（作成中）です。'],
      ],
    } },
    { slug: 'invoice', title: ['Invoice', '청구서', '請求書'], paragraphs: [
      ['Save an estimate first, then select Invoice. Use the estimate as the source to carry its items into the invoice.', '먼저 견적서를 저장한 뒤 청구서를 선택하세요. 근거견적을 연결하면 저장된 견적의 항목을 가져옵니다.', '見積書を保存してから請求書を選びます。元の見積書を指定すると、その明細を引き継ぎます。'],
    ], typeGuide: {
      schema: invoiceSchema,
      example: '홈페이지 제작 청구를 만들어줘. 거래처는 카페 모모, 담당은 hanhae, 청구일은 2026-11-19, 입금기한은 2026-12-19, 근거견적은 카페 모모 견적',
      pitfalls: [
        ['If the estimate name is missing or matches multiple records, choose one of the saved estimates. Create it first if none exists. Enter the issue date and payment due date separately in YYYY-MM-DD.', '근거견적을 생략하거나 여러 견적이 일치하면 저장된 견적서 중 하나를 고릅니다. 저장된 견적이 없다면 먼저 만드세요. 청구일과 입금기한은 각각 YYYY-MM-DD로 입력합니다.', '元の見積書を省略した場合や複数候補がある場合は、保存済みの見積書を1件選びます。候補がなければ先に見積書を作成します。請求日と支払期限はそれぞれYYYY-MM-DDで入力します。'],
      ],
    } },
  ] },
  { articles: [
    { slug: 'input', title: ['Input syntax', '입력 문법', '入力構文'], paragraphs: [
      ['Use the work order labels 담당 (assignee), 기한 (due date), and 할일: (tasks). For instance: 담당은 나, 기한은 2026-11-28, 할일: 안건 모으기, 회의실 예약.', '작업지시 라벨은 담당, 기한, 할일:입니다. 예: 담당은 나, 기한은 2026-11-28, 할일: 안건 모으기, 회의실 예약.', '作業指示のラベルは担当者の담당、期限の기한、作業の할일:です。例：담당은 나, 기한은 2026-11-28, 할일: 안건 모으기, 회의실 예약。'],
      ['The shortcut design reserves / for commands, @ for naming a type or calling another document, and ! for declaring the new document’s key. The design recognizes them only at the start or after whitespace. In the current composer, select the type with the chips above the input.', '단축어 설계에서 /는 명령, @는 타입 지정이나 다른 문서 호출, !는 새 문서의 업무 키 선언입니다. 입력 첫머리나 공백 뒤에서만 단축어로 해석하도록 설계되어 있습니다. 현재 입력창에서는 위쪽 타입 칩으로 선택하세요.', 'ショートカットの設計では、/は命令、@は型の指定や他の文書の呼び出し、!は新規文書の業務キーの宣言です。先頭か空白の直後で認識する設計です。現在の入力欄では上部のチップで型を選びます。'],
    ] },
    { slug: 'account-and-sync', title: ['Account and sync', '계정과 동기화', 'アカウントと同期'], paragraphs: [
      ['After signing in, start cloud sync to create your personal cell. Confirm the transfer when Kata offers to move your guest documents. Signed-in devices are listed in account settings, where you can revoke sessions.', '로그인한 뒤 클라우드 동기화를 시작해 개인 셀을 만듭니다. 게스트 문서 이관 안내가 뜨면 확인합니다. 계정 설정에서 로그인한 기기를 확인하고 세션을 해제할 수 있습니다.', 'ログイン後にクラウド同期を開始して個人セルを作成します。ゲスト文書の移行が提示されたら確認します。アカウント設定でログイン済みの端末を確認し、セッションを解除できます。'],
      ['Issue a cell token in settings to connect an MCP client to your cell. Revoke a token there when you no longer need it.', 'MCP 클라이언트를 연결하려면 설정에서 셀 토큰을 발급합니다. 필요 없는 토큰은 같은 곳에서 폐기합니다.', 'MCPクライアントを接続するには設定でセルトークンを発行します。不要なトークンは同じ場所で失効できます。'],
    ] },
    { slug: 'troubleshooting', title: ['Troubleshooting', '문제 해결', 'トラブル解決'], paragraphs: [
      ['If a work order remains a draft, check the fields listed in the clarification card. If you cannot find a guest document, open the same browser profile on the device where you created it and look under Recent.', '작업지시가 초안에 머무르면 되묻기 카드에 표시된 칸을 확인하세요. 게스트 문서를 찾을 수 없다면 만든 기기의 같은 브라우저 프로필에서 최근 문서를 확인하세요.', '作業指示が下書きのままなら聞き返しカードに表示された項目を確認します。ゲスト文書が見つからないときは、作成した端末の同じブラウザープロファイルで「最近」を確認します。'],
      ['If a reference fails, reopen the source document and select it again. If cloud sync fails, check the connection and sign-in state before retrying.', '참조가 실패하면 원본 문서를 열어 대상을 다시 선택하세요. 클라우드 동기화가 실패하면 연결과 로그인 상태를 확인한 후 다시 시도하세요.', '参照に失敗したら元の文書を開き、対象を選び直します。クラウド同期に失敗したら接続とログイン状況を確認して再試行します。'],
    ] },
  ] },
]

export const articles = groups.flatMap(group => group.articles)
export const docPath = (slug: string) => slug ? `/docs/${slug}` : '/docs'
