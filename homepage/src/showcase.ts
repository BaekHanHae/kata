import type { Localized } from './copy'

export const examples = [
  {
    name: ['Work order', '작업지시', '作業指示'],
    title: ['Prepare the kickoff', '킥오프 준비', 'キックオフの準備'],
    document: ['Mina will collect agenda items and book a room by November 28.', '미나는 11월 28일까지 안건을 모으고 회의실을 예약합니다.', 'ミナは11月28日までに議題を集め、会議室を予約します。'],
    fields: [
      [['Assignee', '담당', '担当者'], ['Mina', '미나', 'ミナ']],
      [['Due date', '기한', '期限'], ['2026-11-28', '2026-11-28', '2026-11-28']],
      [['Tasks', '할 일', '作業'], ['Collect agenda items · Book a room', '안건 모으기 · 회의실 예약', '議題を集める・会議室を予約する']],
    ],
  },
  {
    name: ['Estimate → invoice', '견적서 → 청구서', '見積書 → 請求書'],
  },
  {
    name: ['Approval', '결재', '承認'],
    title: ['Approve the print proof', '인쇄 교정본 결재', '印刷校正の承認'],
    document: ['A proof was submitted for approval. Jin is reviewing it, and printing is on hold until approval.', '인쇄 교정본 결재를 요청했습니다. 진의 승인을 기다리는 중이며, 승인 후 인쇄합니다.', '印刷校正の承認を申請しました。ジンの承認を待ってから印刷します。'],
    fields: [
      [['Reviewer', '검토자', '確認者'], ['Jin', '진', 'ジン']],
      [['Status', '상태', '状態'], ['Requested → Awaiting approval', '요청 → 승인 대기', '申請 → 承認待ち']],
      [['Proof', '교정본', '校正刷り'], ['doc:print-proof', 'doc:print-proof', 'doc:print-proof']],
    ],
  },
] satisfies ({ name: Localized } | { name: Localized; title: Localized; document: Localized; fields: [Localized, Localized][] })[]

export const tradeSource = 'https://www.onamae.com/business/article/305187/'
export const tradeId = 'example-web-estimate'
export const tradeName: Localized = ['Example website project', '예시 웹사이트 제작', 'サンプルサイト制作']
export const tradeClient: Localized = ['Sample Studio (fictional)', '샘플 스튜디오 (가상)', 'サンプルスタジオ（架空）']
export const tradeItems: { name: Localized; quantity: number; price: number }[] = [
  { name: ['Page design', '페이지 디자인', 'ページデザイン'], quantity: 4, price: 30000 },
  { name: ['Page coding', '페이지 코딩', 'ページのコーディング'], quantity: 4, price: 20000 },
]
export const tradeTotal = tradeItems.reduce((sum, item) => sum + item.quantity * item.price, 0)
export const tradeDocuments = [
  {
    id: tradeId, type: ['Estimate', '견적서', '見積書'], state: ['Approved', '승인', '承認済み'],
    dates: [[['Valid until', '유효기한', '有効期限'], '2026-11-30']],
  },
  {
    id: 'example-web-invoice', type: ['Invoice', '청구서', '請求書'], state: ['Issued', '발행됨', '発行済み'],
    dates: [
      [['Issued on', '청구일', '請求日'], '2026-11-19'],
      [['Payment due', '입금기한', '支払期限'], '2026-12-19'],
    ],
    source: tradeId,
  },
] satisfies { id: string; type: Localized; state: Localized; dates: [Localized, string][]; source?: string }[]
