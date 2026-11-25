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
    title: ['Studio identity design', '스튜디오 아이덴티티 디자인', 'スタジオのアイデンティティデザイン'],
    document: ['Issue the invoice for North Studio’s identity design using the approved estimate as its source.', '확정된 견적을 근거로 노스 스튜디오의 아이덴티티 디자인 청구서를 발행합니다.', '確定した見積書をもとに、ノーススタジオのアイデンティティデザインの請求書を発行します。'],
    fields: [
      [['Client', '거래처', '取引先'], ['North Studio', '노스 스튜디오', 'ノーススタジオ']],
      [['Item', '품목', '品目'], ['Identity design', '아이덴티티 디자인', 'アイデンティティデザイン']],
      [['Source estimate', '근거 견적', '元の見積書'], ['doc:north-identity-estimate', 'doc:north-identity-estimate', 'doc:north-identity-estimate']],
    ],
  },
  {
    name: ['Approval', '결재', '承認'],
    title: ['Approve the print proof', '인쇄 교정본 결재', '印刷校正の承認'],
    document: ['Jin reviews the final proof and confirms approval before it goes to print.', '진이 최종 교정본을 검토하고 인쇄 전에 승인합니다.', 'ジンが最終校正を確認し、印刷前に承認します。'],
    fields: [
      [['Reviewer', '검토자', '確認者'], ['Jin', '진', 'ジン']],
      [['Decision', '판정', '判定'], ['Approved', '승인', '承認済み']],
      [['Proof', '교정본', '校正刷り'], ['doc:print-proof', 'doc:print-proof', 'doc:print-proof']],
    ],
  },
] satisfies { name: Localized; title: Localized; document: Localized; fields: [Localized, Localized][] }[]
