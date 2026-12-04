export const quoteSkin = {
  id: 'quotation-submission', version: '1.0.0',
  targetType: { typeName: '견적서', typeVersion: 2 },
  fields: [
    { slot: 'title', field: '건명', kind: 'word' },
    { slot: 'customer', field: '거래처', kind: 'word' },
    { slot: 'expiry', field: '유효기한', kind: 'date' },
    { slot: 'items', field: '항목', kind: 'items' },
    { slot: 'tax', field: '소비세', kind: 'number' },
  ],
  reviewedAmounts: ['소계', '합계'],
} as const

export type QuoteSkin = Omit<typeof quoteSkin, 'fields'> & {
  fields: readonly { slot: string; field: string; kind: string }[]
}

export type QuoteCopy = {
  title: string
  customer: string
  expiry: string
  items: { name: string; quantity: string; price: string }[]
  subtotal: string
  tax: string
  total: string
}
