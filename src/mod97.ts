/** Remainder of a decimal digit string divided by 97, without BigInt (safe for any length). */
export function mod97(digits: string): number {
  let r = 0
  for (let i = 0; i < digits.length; i++) r = (r * 10 + (digits.charCodeAt(i) - 48)) % 97
  return r
}

/**
 * Upper-cases a-z only. `toUpperCase` also turns the German sharp s into SS, the long s into S and
 * the dotless i into I, so a string that is not ASCII could pass a check meant for ASCII.
 */
export const upperAscii = (s: string): string => s.replace(/[a-z]/g, c => c.toUpperCase())

/** NBS Odluka, Prilog, item 9: letters A-Z count as 10-35 before MOD 97. */
export const lettersToDigits = (s: string): string => s.replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55))
