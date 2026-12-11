import { mod97, upperAscii } from './mod97'

/**
 * Parses a Serbian payee account into the 18 digits that go into tag R.
 *
 * Accepts the three common notations: `845-0000000404849-87` (bank-account-control, account part
 * zero-padded to 13), `845-404849-87` (short account part, padded to 13 digits) and a bare
 * `845000000040484987`. Whitespace is ignored. Does not check the control number.
 *
 * @returns The 18 digits, or `null` when the notation cannot be parsed or the input is not a string.
 */
export function normalizeAccount(input: string): string | null {
  if (typeof input !== 'string') return null
  const raw = input.replace(/\s/g, '')
  if (/^\d{18}$/.test(raw)) return raw
  const m = raw.match(/^(\d{3})-(\d{1,13})-(\d{2})$/)
  if (!m) return null
  return m[1]! + m[2]!.padStart(13, '0') + m[3]!
}

/**
 * Formats 18 account digits as `bank-account-control`.
 *
 * @example formatAccount('845000000040484987') // '845-0000000404849-87'
 */
export function formatAccount(account18: string): string {
  return `${account18.slice(0, 3)}-${account18.slice(3, 16)}-${account18.slice(16)}`
}

/**
 * True when the account parses (see {@link normalizeAccount}) and its control number is right
 * (the 18 digits taken as a number give 1 modulo 97).
 */
export function isAccountValid(input: string): boolean {
  const account = normalizeAccount(input)
  return account !== null && mod97(account) === 1
}

/**
 * Serbian account (any notation {@link normalizeAccount} reads) to IBAN: `RS` + check digits + the 18 digits.
 *
 * The check digits are computed per ISO 13616 (the 18 digits, then `RS` as 2728, then `00`;
 * 98 minus the remainder modulo 97). Returns `null` when the notation cannot be parsed or the account
 * fails its own control number: an IBAN for a mistyped account would pass the IBAN check yet point nowhere.
 *
 * @example accountToIban('260-0056010016113-79') // 'RS35260005601001611379'
 */
export function accountToIban(input: string): string | null {
  const account = normalizeAccount(input)
  if (!account || mod97(account) !== 1) return null
  const check = 98 - mod97(`${account}272800`)
  return `RS${String(check).padStart(2, '0')}${account}`
}

/**
 * Serbian IBAN (`RS` + 2 check digits + 18 digits, spaces and lower case allowed) to the 18 account digits.
 *
 * Verifies the IBAN check digits (ISO 13616, modulo 97) and the account's own control number.
 *
 * @returns The 18 digits, or `null` when the IBAN is malformed or any check fails.
 */
export function ibanToAccount(iban: string): string | null {
  if (typeof iban !== 'string') return null
  const s = upperAscii(iban.replace(/\s/g, ''))
  const m = s.match(/^RS(\d{2})(\d{18})$/)
  if (!m) return null
  // Move "RS" + check digits to the end; R = 27, S = 28.
  if (mod97(`${m[2]}2728${m[1]}`) !== 1) return null
  return mod97(m[2]!) === 1 ? m[2]! : null
}
