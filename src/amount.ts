/** Largest amount tag I can carry: "RSD" + 999999999999,99 is 18 characters. */
export const MAX_AMOUNT_CENTS = BigInt('99999999999999')

/** Splits the decimal representation of a number (what `String(amount)` shows) into sign, digits and decimal scale. */
function scan(amount: number): { negative: boolean, digits: bigint, scale: number } {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new RangeError('amount must be a finite number')
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(amount))
  if (!m) throw new RangeError('amount must be a finite number')
  const frac = m[3] ?? ''
  // value = digits * 10^(-scale)
  return { negative: m[1] === '-', digits: BigInt(m[2]! + frac), scale: frac.length - Number(m[4] ?? 0) }
}

/**
 * Number of decimal places in the decimal representation of the number (what `String(amount)` shows):
 * 10.5 and 10.50 have 1, 1.005 has 3, 0.1 + 0.2 has 17 (0.30000000000000004). Whole numbers have 0.
 * Amounts with more than 2 places are not valid payment amounts.
 *
 * @throws RangeError when the amount is not a finite number.
 */
export function decimalPlaces(amount: number): number {
  return Math.max(0, scan(amount).scale)
}

/**
 * Amount in para (1/100 RSD), rounded half away from zero on the decimal representation of the
 * number (what `String(amount)` shows), not on its binary value. So 1.005 gives 101 and
 * 0.1 + 0.2 gives 30, where `(1.005).toFixed(2)` is `'1.00'`.
 *
 * @throws RangeError when the amount is not a finite number.
 */
export function toCents(amount: number): bigint {
  const { negative, digits, scale } = scan(amount)
  // we want round(value * 100) = round(digits * 10^(2 - scale)).
  const shift = 2 - scale
  let cents: bigint
  if (shift >= 0) {
    cents = digits * BigInt(10) ** BigInt(shift)
  }
  else {
    const div = BigInt(10) ** BigInt(-shift)
    cents = digits / div
    if ((digits % div) * BigInt(2) >= div) cents += BigInt(1)
  }
  return negative ? -cents : cents
}

/**
 * Formats an amount for tag I with a decimal comma and two decimals, without the `RSD` prefix.
 * Rounds on the decimal representation, so floating-point noise does not leak in. The builders
 * (`buildIpsString`, `createIpsString`) do not round: they reject more than 2 decimals.
 *
 * @example formatIpsAmount(1234.5) // '1234,50'
 * @example formatIpsAmount(1.005) // '1,01'
 * @throws RangeError when the amount is not a finite number.
 */
export function formatIpsAmount(amount: number): string {
  const cents = toCents(amount)
  const abs = cents < BigInt(0) ? -cents : cents
  const s = abs.toString().padStart(3, '0')
  const sign = cents < BigInt(0) ? '-' : ''
  return `${sign}${s.slice(0, -2)},${s.slice(-2)}`
}
