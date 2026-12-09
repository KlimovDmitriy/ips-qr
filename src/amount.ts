/** Largest amount tag I can carry: "RSD" + 999999999999,99 is 18 characters. */
export const MAX_AMOUNT_CENTS = BigInt('99999999999999')

/**
 * Amount in para (1/100 RSD), rounded half away from zero on the decimal representation of the
 * number (what `String(amount)` shows), not on its binary value. So 1.005 gives 101 and
 * 0.1 + 0.2 gives 30, where `(1.005).toFixed(2)` is `'1.00'`.
 *
 * @throws RangeError when the amount is not a finite number.
 */
export function toCents(amount: number): bigint {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new RangeError('amount must be a finite number')
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(amount))
  if (!m) throw new RangeError('amount must be a finite number')
  const frac = m[3] ?? ''
  // value = digits * 10^(-scale); we want round(value * 100) = round(digits * 10^(2 - scale)).
  const scale = frac.length - Number(m[4] ?? 0)
  const digits = BigInt(m[2]! + frac)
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
  return m[1] ? -cents : cents
}

/**
 * Formats an amount for tag I with a decimal comma and two decimals, without the `RSD` prefix.
 * Rounds on the decimal representation, so floating-point noise does not leak in.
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
