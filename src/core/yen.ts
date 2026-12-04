type Decimal = { coefficient: bigint; scale: number }
export type YenAmount = bigint | string

function decimal(value: YenAmount | number): Decimal {
  const [mantissa, exponent = '0'] = String(value).split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  const coefficient = BigInt(whole + fraction)
  const scale = fraction.length - Number(exponent)
  return scale < 0 ? { coefficient: coefficient * 10n ** BigInt(-scale), scale: 0 } : { coefficient, scale }
}

function amount({ coefficient, scale }: Decimal): YenAmount {
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n
    scale -= 1
  }
  if (scale === 0) return coefficient
  const digits = (coefficient < 0n ? -coefficient : coefficient).toString().padStart(scale + 1, '0')
  return (coefficient < 0n ? '-' : '') + digits.slice(0, -scale) + '.' + digits.slice(-scale)
}

export function itemSubtotal(price: number, quantity: number): YenAmount {
  const { coefficient, scale } = decimal(quantity)
  return amount({ coefficient: BigInt(price) * coefficient, scale })
}

export function addYen(left: YenAmount, right: YenAmount): YenAmount {
  if (typeof left === 'bigint' && typeof right === 'bigint') return left + right
  const a = decimal(left)
  const b = decimal(right)
  const scale = Math.max(a.scale, b.scale)
  return amount({ coefficient: a.coefficient * 10n ** BigInt(scale - a.scale)
    + b.coefficient * 10n ** BigInt(scale - b.scale), scale })
}

const yen = new Intl.NumberFormat('en-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 })

export const formatYen = {
  format(value: YenAmount | number) {
    if (typeof value !== 'string') return yen.format(value)
    const { coefficient, scale } = decimal(value)
    const unit = 10n ** BigInt(scale)
    const magnitude = coefficient < 0n ? -coefficient : coefficient
    // Keep the existing display rounding (half away from zero) without
    // converting a fractional or large integer amount through binary floats.
    const rounded = (magnitude + unit / 2n) / unit
    if (coefficient >= 0n) return yen.format(rounded)
    return yen.format(rounded === 0n ? -0 : -rounded)
  },
}

export function compareYen(left: string, right: string) {
  const a = decimal(left)
  const b = decimal(right)
  const scale = Math.max(a.scale, b.scale)
  const difference = a.coefficient * 10n ** BigInt(scale - a.scale) - b.coefficient * 10n ** BigInt(scale - b.scale)
  return difference < 0n ? -1 : difference > 0n ? 1 : 0
}

// P0-8 applies one standard-rate calculation to the entire subtotal.
export const standardConsumptionTaxRate = 10n

export function standardConsumptionTax(subtotal: YenAmount) {
  const { coefficient, scale } = decimal(subtotal)
  const value = coefficient * standardConsumptionTaxRate / (100n * 10n ** BigInt(scale))
  return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : undefined
}
