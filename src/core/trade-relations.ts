import { confirmedTrade, tradeValues, usableTrade, type TradeRecord } from './trade-review'
import { compareYen } from './yen'

export function tradeIssue(candidate: TradeRecord, targets: Map<string, TradeRecord>, prior?: TradeRecord) {
  if (candidate.type !== '청구서') return
  const fields = candidate.fields
  const get = (ref: unknown) => typeof ref === 'string' ? targets.get(ref.slice(4)) : undefined
  const base = get(fields.근거견적)
  if (!base || base.type !== '견적서') return 'estimate-reference'
  const revision = get(fields.견적개정)
  if (fields.견적개정 && (revision?.type !== '문서 개정' || revision.fields.원본 !== fields.근거견적
    || revision.fields.타입 !== '견적서')) return 'estimate-revision'
  const quote = revision ? { ...base, fields: revision.fields.값 as TradeRecord['fields'], review: revision.review } : base
  if (!candidate.review) return
  if (!confirmedTrade(candidate.type, fields, candidate.review)) return 'unconfirmed-fields'
  if (!usableTrade(quote.type, quote.fields, quote.review)) return 'estimate-unconfirmed'
  if (fields.거래근거 !== fields.근거견적 || prior?.fields.근거견적 && prior.fields.근거견적 !== fields.근거견적
    || fields.거래처 !== quote.fields.거래처) return 'different-trade'
  if (fields.원청구 || prior?.fields.원청구) {
    const original = get(fields.원청구)
    if (!original || original.id === candidate.id || original.type !== '청구서'
      || original.fields.근거견적 !== fields.근거견적 || original.fields.거래처 !== fields.거래처
      || typeof fields.연결사유 !== 'string' || !fields.연결사유.trim()
      || prior && prior.fields.원청구 !== fields.원청구) return 'reissue-reference'
  }
  if (fields.상태 === '취소') {
    if (!prior || prior.fields.상태 === '취소') return 'cancellation-transition'
    if (!['발행됨', '입금완료', '연체'].includes(String(prior.fields.상태))) return 'cancellation-transition'
  }
  if (prior?.fields.상태 === '취소') return 'cancelled-invoice'
  const limit = tradeValues(quote.type, quote.fields)
  const values = tradeValues(candidate.type, fields)
  for (const key of ['소계', '합계']) {
    const amount = values[key]
    const maximum = limit[key]
    if (typeof amount !== 'string' || typeof maximum !== 'string' || compareYen(amount, '0') < 0
      || compareYen(amount, maximum) > 0) return 'estimate-amount-range'
    if (compareYen(amount, maximum) < 0 && (typeof fields.연결사유 !== 'string' || !fields.연결사유.trim())) {
      return 'split-reason-required'
    }
  }
}
