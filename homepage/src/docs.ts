import { workOrderSchema, estimateSchema, invoiceSchema } from '../../src/core/validator'
import { firstExample } from '../../src/core/work-order-examples'
import type { Localized } from './copy'

type Article = { slug: string; title: Localized; paragraphs: Localized[]; steps?: Localized[]; typeGuide?: {
  schema: typeof workOrderSchema | typeof estimateSchema | typeof invoiceSchema; example: string; pitfalls: Localized[]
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
    slug: '', title: ['Getting started in five minutes', '시작하기 · 5분 실습', 'はじめに · 5分で試す'], paragraphs: [
      ['Open the app as a guest and select Work order above the input box. Use the in-app guide to insert a sample, or paste the example below and send it. Enter sends and Shift + Enter inserts a new line.', '게스트로 앱을 열고 입력창 위에서 작업지시를 선택합니다. 앱 가이드에서 예문을 넣거나 아래 예문을 붙여 넣고 보냅니다. Enter는 전송, Shift + Enter는 줄바꿈입니다.', 'ゲストとしてアプリを開き、入力欄の上で作業指示を選択します。アプリ内ガイドで例文を入力するか、下の例文を貼り付けて送信します。Enterで送信、Shift + Enterで改行します。'],
      ['When the check passes, switch between document and data views. Next, send a sentence without an assignee and fill in the requested field. You can reopen both saved documents from Recent.', '검사를 통과하면 문서 보기와 데이터 보기를 전환해 보세요. 그다음 담당이 빠진 문장을 보내고 되묻는 칸을 채우세요. 저장한 두 문서는 최근 문서에서 다시 열 수 있습니다.', '確認を通過したら文書ビューとデータビューを切り替えます。次に担当者を省いた文を送り、尋ねられた項目を埋めます。保存した文書は「最近」から開き直せます。'],
    ],
    steps: [
      ['Open Kata as a guest and select Work order.', '카타를 게스트로 열고 작업지시를 선택합니다.', 'Kataをゲストで開き、作業指示を選びます。'],
      ['Send the first example and switch the saved document to Data view.', '첫 예문을 보내고 저장된 문서를 데이터 보기로 전환합니다.', '最初の例を送り、保存した文書をデータビューに切り替えます。'],
      ['Send the second example, choose or enter an assignee when asked, then open the saved result from Recent.', '두 번째 예문을 보내고 담당을 되물으면 선택하거나 입력합니다. 최근 문서에서 저장 결과를 다시 엽니다.', '二つ目の例を送り、担当者を尋ねられたら選択または入力し、「最近」から結果を開きます。'],
    ],
  }] },
  { label: ['Core concepts', '핵심 개념', '基本概念'], articles: [
    { slug: 'types-and-fields', title: ['Types and fields', '타입과 칸', '型と項目'], paragraphs: [
      ['A document type defines its fields, the values they accept, and which fields are required. A work order, for example, has an assignee, due date, and task list.', '문서 타입은 어떤 칸이 있는지, 어떤 값을 받는지, 무엇이 필수인지 정합니다. 예를 들어 작업지시에는 담당, 기한, 할 일 목록이 있습니다.', '文書の型は項目、受け付ける値、必須項目を定義します。例えば作業指示には担当者、期限、作業一覧があります。'],
    ] },
    { slug: 'create-a-type', title: ['Create or import a type', '타입 만들기와 가져오기', '型の作成と取り込み'], paragraphs: [
      ['Open Types in settings and choose Create type. Give the type a name and provide a definition or example. Check each suggested field against the quoted source, then keep or exclude it.', '설정에서 타입을 열고 새 타입을 만듭니다. 이름과 정의 문장 또는 예시를 넣으세요. 후보 칸의 인용 근거를 보고 수락하거나 제외합니다.', '設定で型を開き、新しい型を作ります。名前と定義文または例を入力し、候補の引用元を見て採用または除外します。'],
      ['Set each kept field’s value kind and whether it is required. Save the type and open it from Types to create a document.', '남긴 칸의 값 종류와 필수 여부를 정합니다. 타입을 저장한 뒤 타입 목록에서 열어 문서를 작성합니다.', '採用した項目の値の種類と必須かどうかを決めます。保存した型を一覧から開き、文書を作ります。'],
      ['In an active account cell, open Settings → Document library pack. Choose an existing pack JSON, inspect its preview and any conflicts, then apply it. Store purchases are not available yet.', '계정 셀을 시작한 뒤 설정 → 문서 라이브러리 팩을 엽니다. 기존 팩 JSON을 선택해 미리보기와 충돌을 확인한 뒤 셀에 적용합니다. 스토어 구매는 미구현입니다.', 'アカウントのセルを開始し、設定の文書ライブラリパックを開きます。既存のパックJSONを選択し、プレビューと競合を確認して適用します。ストアでの購入は未実装です。'],
    ] },
    { slug: 'validator', title: ['Validator', '검사기', '検証'], paragraphs: [
      ['The codec extracts possible field values. The validator checks required values and their types. An invoice can only be saved if its source estimate exists.', '코덱은 칸에 들어갈 후보 값을 추출합니다. 검사기는 필수 값과 칸 타입을 확인합니다. 청구서를 저장하려면 근거 견적서가 존재해야 합니다.', 'コーデックは項目に入る値の候補を抽出します。検証機能は必須の値と型を確認します。請求書を保存するには元の見積書が必要です。'],
    ] },
    { slug: 'clarification', title: ['Clarification', '되묻기', '聞き返し'], paragraphs: [
      ['Kata points to the missing or invalid field. Answer it to continue. Trade drafts also require human confirmation of the reviewed values.', '카타가 빠졌거나 잘못된 칸을 알려줍니다. 해당 칸에 답해 계속합니다. 거래 초안은 사람이 검토한 값의 확정도 거칩니다.', 'Kataは不足または不正な項目を示します。該当欄に入力して進みます。取引の下書きでは人による確認と確定も必要です。'],
    ] },
    { slug: 'cells', title: ['Cells', '셀', 'セル'], paragraphs: [
      ['Each type has its own table view, with one document per row and columns derived from the type definition. The cell stores type definitions, documents, and the links between them.', '타입별 표에서는 문서 하나가 한 행이고 타입 정의에서 열이 정해집니다. 셀에는 타입 정의, 문서, 문서 사이 참조가 저장됩니다.', '型ごとの表では文書1件が1行になり、列は型の定義から決まります。セルには型の定義、文書、文書間の参照が保存されます。'],
      ['A cell holds work documents. Guest documents start on this device. When you start cloud sync, your personal cloud cell holds your synced work documents.', '셀은 업무 문서를 담는 단위입니다. 게스트 문서는 이 기기에 저장됩니다. 클라우드 동기화를 시작하면 개인 클라우드 셀에 동기화된 업무 문서가 들어갑니다.', 'セルは業務文書を入れる単位です。ゲストの文書は端末に保存されます。クラウド同期を開始すると、同期した業務文書は個人のクラウドセルに入ります。'],
    ] },
    { slug: 'manage-documents', title: ['Drafts and revisions', '초안과 개정', '下書きと改訂'], paragraphs: [
      ['In the draft inbox, open a proposal and compare its fields and evidence. Check the fields you can verify. If a subtotal or total needs a separate comparison, enter the amount you checked before confirming.', '초안함에서 제안을 열어 칸과 근거를 대조합니다. 확인한 칸을 체크하고, 소계·합계의 별도 대조가 필요하면 확인한 금액을 재입력해 확정합니다.', '下書き一覧で提案を開き、項目と根拠を照合します。確認した項目にチェックを入れ、小計・合計を別途照合する場合は確認した金額を再入力して確定します。'],
      ['In a saved document, open Revision history to see saved changes. The previous record remains available when a new revision is saved.', '저장한 문서에서 개정 이력을 열면 변경 내용을 확인할 수 있습니다. 새 개정을 저장해도 이전 기록은 남습니다.', '保存した文書の改訂履歴で変更内容を確認できます。新たな改訂を保存しても過去の記録は残ります。'],
    ] },
    { slug: 'dual-view', title: ['Two views', '이중 보기', '2つのビュー'], paragraphs: [
      ['Document view presents a readable document. Data view shows its named fields and values. Both views describe the same document.', '문서 보기는 읽기 좋은 문서를 보여줍니다. 데이터 보기에서는 칸 이름과 값을 확인합니다. 두 화면은 같은 문서를 보여줍니다.', '文書ビューは読みやすい形で、データビューは項目名と値で表示します。どちらも同じ文書を表示します。'],
    ] },
    { slug: 'references', title: ['References and links', '참조와 링크', '参照とリンク'], paragraphs: [
      ['Use an approved, confirmed estimate as the source for an invoice in the same cell. The reference lets you open the source and check the items. An agent connected through MCP can propose a draft. The reviewer confirms it in Kata.', '같은 셀에서 확인을 마친 승인 견적을 청구서의 근거로 선택하세요. 참조를 열면 원본과 품목을 확인할 수 있습니다. MCP로 연결한 에이전트가 초안을 제안하면 카타에서 사람이 검토해 확정합니다.', '同じセルの確認済み・承認済みの見積書を請求書の根拠に選びます。参照から元の見積書と明細を確認できます。MCPエージェントが下書きを提案し、人がKataで確定します。'],
      ['A reference identifies another document by its key. For example, an invoice can point to its source estimate. Open the linked estimate to check the source.', '참조는 키로 다른 문서를 가리킵니다. 예를 들어 청구서에는 근거 견적을 연결할 수 있습니다. 링크를 열어 근거 견적을 확인합니다.', '参照はキーで別の文書を指します。例えば請求書に元の見積書を紐づけられます。リンクを開いて根拠となる見積書を確認できます。'],
    ] },
  ] },
  { label: ['Document types', '타입별 문서', '文書の型'], articles: [
    { slug: 'work-order', title: ['Work order', '작업지시', '作業指示'], paragraphs: [
      ['Required fields are title, assignee, due date, status, and tasks. Status defaults to 대기 (waiting). Write a short title and use YYYY-MM-DD for an exact date.', '필수 칸은 제목, 담당, 기한, 상태, 할 일입니다. 상태의 기본값은 대기입니다. 제목은 짧게 쓰고 정확한 날짜는 YYYY-MM-DD 형식으로 입력하세요.', '必須項目は件名、担当者、期限、状態、作業です。状態の初期値は대기（待機）です。件名を短く書き、正確な日付はYYYY-MM-DDで入力します。'],
      ['Use a single name for the assignee and separate tasks with commas. If Kata asks for a missing assignee or an invalid date, correct the indicated field.', '담당은 이름 하나를 쓰고 할 일은 쉼표로 구분합니다. 담당 누락이나 날짜 오류로 되물으면 표시된 칸을 고치세요.', '担当者には名前を一つ入力し、作業はコンマで区切ります。担当者の不足や日付の誤りを尋ねられたら、指定された項目を直します。'],
    ], typeGuide: { schema: workOrderSchema, example: firstExample, pitfalls: [
      ['When the assignee is missing, answer the clarification in the Assignee field.', '담당이 빠졌다면 되묻기의 담당 칸에 답합니다.', '担当者が不足していたら聞き返しの担当者欄に入力します。'],
    ] } },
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
      ['Open document search and enter words or add a field condition, such as status or due date. Eligible estimates and invoices contribute to the totals shown in the result.', '문서 검색에서 단어를 쓰거나 상태·기한 같은 칸 조건을 추가합니다. 검색 결과는 집계 대상인 견적서와 청구서의 합계를 보여줍니다.', '文書検索でキーワードを入力したり、状態や期限などの条件を追加したりできます。結果には集計対象の見積書と請求書の合計が表示されます。'],
      ['Full text shortcut entry is not implemented. Use the type chips and the app’s document search.', '텍스트 단축어 문법 전체는 미구현입니다. 현재는 타입 칩과 앱의 문서 검색을 사용하세요.', 'テキストのショートカット構文全体は未実装です。現在は型のチップと文書検索を使います。'],
      ['The shortcut design reserves / for commands, @ for naming a type or calling another document, and ! for declaring the new document’s key. The design recognizes them only at the start or after whitespace. In the current composer, select the type with the chips above the input.', '단축어 설계에서 /는 명령, @는 타입 지정이나 다른 문서 호출, !는 새 문서의 업무 키 선언입니다. 입력 첫머리나 공백 뒤에서만 단축어로 해석하도록 설계되어 있습니다. 현재 입력창에서는 위쪽 타입 칩으로 선택하세요.', 'ショートカットの設計では、/は命令、@は型の指定や他の文書の呼び出し、!は新規文書の業務キーの宣言です。先頭か空白の直後で認識する設計です。現在の入力欄では上部のチップで型を選びます。'],
    ] },
    { slug: 'account-and-sync', title: ['Account and sync', '계정과 동기화', 'アカウントと同期'], paragraphs: [
      ['After signing in, start cloud sync to create your personal cell. Confirm the transfer when Kata offers to move your guest documents. Signed-in devices are listed in account settings, where you can revoke sessions.', '로그인한 뒤 클라우드 동기화를 시작해 개인 셀을 만듭니다. 게스트 문서 이관 안내가 뜨면 확인합니다. 계정 설정에서 로그인한 기기를 확인하고 세션을 해제할 수 있습니다.', 'ログイン後にクラウド同期を開始して個人セルを作成します。ゲスト文書の移行が提示されたら確認します。アカウント設定でログイン済みの端末を確認し、セッションを解除できます。'],
      ['Issue a cell token in settings to connect an MCP client to your cell. Revoke a token there when you no longer need it.', 'MCP 클라이언트를 연결하려면 설정에서 셀 토큰을 발급합니다. 필요 없는 토큰은 같은 곳에서 폐기합니다.', 'MCPクライアントを接続するには設定でセルトークンを発行します。不要なトークンは同じ場所で失効できます。'],
    ] },
    { slug: 'troubleshooting', title: ['Troubleshooting', '문제 해결', 'トラブル解決'], paragraphs: [
      ['If a work order remains a draft, check the fields listed in the clarification card. If you cannot find a guest document, open the same browser profile on the device where you created it and look under Recent.', '작업지시가 초안에 머무르면 되묻기 카드에 표시된 칸을 확인하세요. 게스트 문서를 찾을 수 없다면 만든 기기의 같은 브라우저 프로필에서 최근 문서를 확인하세요.', '作業指示が下書きのままなら聞き返しカードに表示された項目を確認します。ゲスト文書が見つからないときは、作成した端末の同じブラウザープロファイルで「最近」を確認します。'],
      ['If a trade draft cannot be confirmed, read the reason on the blocked field. Supply missing evidence, resolve conflicting values, or re-enter an independently checked subtotal or total when the form asks for one.', '거래 초안이 확정되지 않으면 막힌 칸의 이유를 보세요. 빠진 근거를 보충하거나 충돌을 해결하고, 필요하면 따로 대조한 소계·합계를 재입력합니다.', '取引の下書きを確定できないときは項目ごとの理由を確認します。根拠を追加し、矛盾する値を解決し、必要に応じて別途照合した小計・合計を再入力します。'],
      ['If a reference fails, reopen the source document and select it again. If cloud sync fails, check the connection and sign-in state before retrying.', '참조가 실패하면 원본 문서를 열어 대상을 다시 선택하세요. 클라우드 동기화가 실패하면 연결과 로그인 상태를 확인한 후 다시 시도하세요.', '参照に失敗したら元の文書を開き、対象を選び直します。クラウド同期に失敗したら接続とログイン状況を確認して再試行します。'],
    ] },
  ] },
]

export const articles = groups.flatMap(group => group.articles)
export const docPath = (slug: string) => slug ? `/docs/${slug}` : '/docs'
