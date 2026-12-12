import type { LookupResult } from '../core/lookup'
import type { Field } from '../core/validator'
import { formatYen } from '../core/yen'

const missing = { ko: '참조 없음', en: 'Reference missing', ja: '参照先なし' }
type Locale = keyof typeof missing

export function LookupSource({ field }: { field: Field }) {
  return <small className="lookup-source">↗ {field.lookup?.ref_field}</small>
}

export function LookupValue({ result, locale = 'ko' }: { result?: LookupResult; locale?: Locale }) {
  if (result?.state === 'missing') return <span className="lookup-missing">{missing[locale]}</span>
  if (result?.state !== 'value') return <>—</>
  const { value } = result
  if (result.format === 'yen') return <>{formatYen.format(String(value))}</>
  return <>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</>
}
