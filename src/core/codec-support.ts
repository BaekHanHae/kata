import { quoteSkin } from '../export/quote-skin'

export const quoteRendererRelease = { id: 'kata-typst-quotation', version: '1.0.0' } as const
export const quoteRenderContract = { id: 'kata-export-renderer', version: 1 } as const
export const transferContract = { id: 'kata-document-transfer', version: 1 } as const

const quoteType = { kind: 'builtin', ...quoteSkin.targetType } as const
const invoiceType = { kind: 'builtin', typeName: '청구서', typeVersion: 2 } as const

export const quoteRenderSupport = {
  operation: 'render', direction: 'output', implementation: quoteRendererRelease, type: quoteType,
  skin: { id: quoteSkin.id, version: quoteSkin.version }, contract: quoteRenderContract,
} as const

export const transferSupport = [quoteType, invoiceType].map(type => ({
  operation: 'transfer', directions: ['send', 'receive'], implementation: transferContract, type,
  eligibility: 'confirmed-revision-and-valid-invite',
} as const))
