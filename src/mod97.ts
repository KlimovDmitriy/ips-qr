/** Remainder of a decimal digit string divided by 97, without BigInt (safe for any length). */
export function mod97(digits: string): number {
  let r = 0
  for (let i = 0; i < digits.length; i++) r = (r * 10 + (digits.charCodeAt(i) - 48)) % 97
  return r
}

/** NBS Odluka, Prilog, item 9: letters A-Z count as 10-35 before MOD 97. */
export const lettersToDigits = (s: string): string => s.replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55))
