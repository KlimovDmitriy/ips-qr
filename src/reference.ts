import { lettersToDigits, mod97 } from './mod97'

/** Upper-cases a-z only: `toUpperCase` would turn the German sharp s into SS and a dotless i into I. */
const upperAscii = (s: string): string => s.replace(/[a-z]/g, c => c.toUpperCase())

/**
 * Reference as it goes into tag RO: for model 97 dashes are dropped and the letters a-z are
 * upper-cased, for other models dashes are kept. Whitespace is always removed. Other letters
 * (`ß`, `ı`) are left as they are, so validation sees them.
 */
export function normalizeReference(model: string, reference: string): string {
  const ref = reference.replace(/\s/g, '')
  return model === '97' ? upperAscii(ref.replace(/-/g, '')) : ref
}

/**
 * Checks a model 97 reference (ISO 7064 MOD 97-10): the leading two digits are the control number,
 * the rest is digits or digits and Latin capital letters (A = 10 ... Z = 35). Dashes, spaces and
 * letter case are ignored.
 *
 * @param reference Control digits + body, without the model, e.g. `163220000111111111000`.
 */
export function isModel97Valid(reference: string): boolean {
  if (typeof reference !== 'string') return false
  const raw = reference.replace(/[\s-]/g, '')
  if (!/^\d{2}[\dA-Za-z]+$/.test(raw)) return false
  const ref = upperAscii(raw)
  return mod97(lettersToDigits(ref.slice(2)) + ref.slice(0, 2)) === 1
}

/**
 * Control digits to put in front of a model 97 reference body (digits and A-Z). Dashes, spaces and
 * letter case are ignored.
 *
 * @example model97Control('3220000111111111000') // '16'
 * @throws RangeError when the body is not a string or holds anything but digits and Latin letters
 * (after dashes and spaces are removed): the digits would be wrong, not just unusual.
 */
export function model97Control(body: string): string {
  if (typeof body !== 'string') throw new RangeError('model 97 body must be a string')
  const raw = body.replace(/[\s-]/g, '')
  if (!/^[0-9A-Za-z]+$/.test(raw)) throw new RangeError('model 97 body must consist of digits and Latin letters A-Z')
  const ref = upperAscii(raw)
  return String(98 - mod97(lettersToDigits(ref) + '00')).padStart(2, '0')
}

/** Structure of an e-government model 97 reference, see {@link describeModel97}. */
export interface Model97Structure {
  /** Article of the Pravilnik o uslovima i nacinu vodjenja racuna za uplatu javnih prihoda. */
  kind: '14a' | '24b' | '24a'
  parts: {
    municipality?: string
    jbkjs?: string
    year?: string
    system?: string
    procedure?: string
    service?: string
    identifier?: string
  }
}

/**
 * Recognises the reference structures of e-government payments (ePlati, eUprava) from the Pravilnik,
 * in force since 1.01.2026: article 14a, 24b, 24a, tried in this order.
 *
 * Takes the full normalised reference (control digits + body); says nothing about validity.
 * Only the parts the Pravilnik names are returned; the system letter and the free characters
 * are not interpreted.
 *
 * @returns The matched structure, or `null` for a classic reference and for near misses.
 */
export function describeModel97(reference: string): Model97Structure | null {
  const body = reference.slice(2)
  let m = /^(\d{3})(\d{5})(\d{2})S([A-Z])[0-9A-Z]{9}$/.exec(body)
  if (m) return { kind: '14a', parts: { municipality: m[1], jbkjs: m[2], year: m[3], system: m[4] } }
  m = /^(\d{2})S([A-Z])(\d{8})[0-9A-Z]{9}$/.exec(body)
  if (m) return { kind: '24b', parts: { year: m[1], system: m[2], procedure: m[3] } }
  m = /^(\d{4})([0-9A-Z]{1,14})G[0-9A-Z]{2}$/.exec(body)
  if (m) return { kind: '24a', parts: { service: m[1], identifier: m[2] } }
  return null
}
