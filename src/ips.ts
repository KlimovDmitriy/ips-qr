/**
 * IPS QR (NBS "Instant Payment Serbia") payload: build, validate, parse.
 *
 * Payload of a printed slip (K:PR), tags in the order NBS requires:
 *   K:PR|V:01|C:1|R:<18 digits>|N:<payee>|I:RSD<amount>|P:<payer>|SF:<code>|S:<purpose>|RO:<model+ref>
 *
 * Full tag order of the specification (annex to the NBS decision on instant credit transfers):
 *   K V C R N I O P SF S M JS RK RO RL RP
 *
 * Spec: https://ips.nbs.rs/PDF/pdfPreporukeValidacija.pdf
 * Official validator: https://ips.nbs.rs/sr_lat/qr-validacija-generisanje
 */
import { isAccountValid, normalizeAccount } from './account'
import { MAX_AMOUNT_CENTS, decimalPlaces, formatIpsAmount, toCents } from './amount'
import { upperAscii } from './mod97'
import { isModel97Valid, normalizeReference } from './reference'
import { LIMITS, isNbsText, sanitizeText } from './text'

/** Identification code (tag K): printed bill (PR), point of sale shown by the merchant (PT) or the buyer (PK), e-commerce (EK). */
export type IpsKind = 'PR' | 'PT' | 'PK' | 'EK'

/** Payload where the payee shows the code: a printed slip (PR), a merchant's till (PT) or e-commerce (EK). */
export interface IpsPayeeInput {
  /** Identification code, defaults to `PR` (printed slip). */
  kind?: 'PR' | 'PT' | 'EK'
  /** Payee account, any common notation: "845-0000000404849-87", "845-404849-87" or 18 digits. */
  account: string
  /** Payee name and address; up to 3 lines. */
  payee: string
  /** Amount in RSD; 0 means the payer enters the amount in the banking app (K:PR only). */
  amount: number
  /** Payer name and address; optional, not allowed for PT and EK. */
  payer?: string
  /** 3-digit payment code (sifra placanja), first digit 1 or 2. */
  paymentCode: string
  /** Purpose of payment; optional, a single line. */
  purpose?: string
  /** 2-digit model, e.g. "97"; empty when there is none. */
  model?: string
  /** Reference number (poziv na broj). */
  reference?: string
  /** Tag M: merchant category code, 4 digits, ISO 18245. Mandatory for PT and EK, not allowed for PR. */
  merchantCategory?: string
  /** Tag RP: reference identifying the transaction at the point of sale, 19 letters and digits. PT and EK only; exclusive with `reference`. */
  posReference?: string
  /** Tag RL: payee's reference, up to 140 letters and digits. PR only; exclusive with `reference`. */
  payeeReference?: string
}

/** Payload where the payer (buyer) shows the code at the point of sale (K:PK). It carries the payer's account, not the payee's. */
export interface IpsPayerInput {
  kind: 'PK'
  /** Tag O: payer account, any notation {@link normalizeAccount} reads. */
  payerAccount: string
  /** Amount in RSD; optional for PK. */
  amount?: number
  /** Payer name and address; optional. */
  payer?: string
  /** Purpose of payment; optional. */
  purpose?: string
  /** Tag JS: payer's one-time code (TOTP), 5 to 10 letters and digits. */
  oneTimeCode?: string
  /** Tag RK: payer's reference set by the payer's bank, 5 to 8 letters and digits. */
  payerReference?: string
}

/** Input of the builder and the validator. The `kind` field tells the shapes apart. */
export type IpsInput = IpsPayeeInput | IpsPayerInput

/**
 * Stable validation codes, `<field>.<problem>`. Safe to use as i18n keys.
 */
export type IpsError =
  | 'kind.invalid'
  | 'account.invalid'
  | 'account.checksum'
  | 'payee.required'
  | 'payee.tooLong'
  | 'payee.tooManyLines'
  | 'payer.tooLong'
  | 'payer.tooManyLines'
  | 'amount.invalid'
  | 'paymentCode.invalid'
  | 'purpose.tooLong'
  | 'model.invalid'
  | 'reference.tooLong'
  | 'reference.invalid'
  | 'reference.checksum'
  | 'reference.exclusive'
  | 'merchantCategory.invalid'
  | 'merchantCategory.notAllowed'
  | 'posReference.invalid'
  | 'posReference.notAllowed'
  | 'payeeReference.invalid'
  | 'payeeReference.tooLong'
  | 'payeeReference.notAllowed'
  | 'payer.notAllowed'
  | 'payerAccount.invalid'
  | 'payerAccount.checksum'
  | 'oneTimeCode.invalid'
  | 'payerReference.invalid'
  // Raw payload problems, reported by validatePayload only.
  | 'payload.invalid'
  | 'payload.whitespace'
  | 'payload.emptySegment'
  | 'payload.malformed'
  | 'tag.unknown'
  | 'tag.notUppercase'
  | 'tag.duplicate'
  | 'tag.empty'
  | 'tag.notAllowed'
  | 'version.invalid'
  | 'charset.invalid'
  | 'payee.invalidChars'
  | 'payer.invalidChars'
  | 'purpose.invalidChars'
  | 'purpose.multiline'

/** Options of the builders. */
export interface IpsBuildOptions {
  /** Line break inside tags N and P: `\r\n` (the default, as in the NBS example) or `\n`. Anything else throws a RangeError. */
  newline?: '\r\n' | '\n'
}

const KINDS: readonly string[] = ['PR', 'PT', 'PK', 'EK']

/** Characters that would break the payload apart: the tag separator, control characters and line breaks (incl. U+2028, U+2029). */
const UNSAFE = /[|\x00-\x1f\x7f-\x9f\u2028\u2029]/

/**
 * Value of a field that goes into the payload as is. Missing is '', a non-string or a value holding
 * `|`, CR or LF would let the caller add tags of their own, so those throw.
 */
function plain(field: string, value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new RangeError(`${field} must be a string`)
  if (UNSAFE.test(value)) throw new RangeError(`${field} must not contain "|", line breaks or control characters`)
  return value
}

/** Coerces a missing or non-string field to '' so plain JavaScript callers get an error code, not a TypeError. */
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** A value that is set (not undefined or null) but is not a string; the validator reports it, the builder throws on it. */
const nonString = (v: unknown): boolean => v !== undefined && v !== null && typeof v !== 'string'

const lineCount = (s: string) => s.split(/\r?\n/).length

const isPayerInput = (input: IpsInput): input is IpsPayerInput => input.kind === 'PK'

/** S and RL are single lines: validation measures the same string that goes into the payload. */
const singleLine = (s: string | undefined) => sanitizeText(s, { singleLine: true })

function amountProblem(amount: unknown, minCents: number): boolean {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return true
  // More than 2 decimals (1.005, 0.1 + 0.2, 0.001) is not an amount of money: refuse instead of rounding.
  if (decimalPlaces(amount) > 2) return true
  const cents = toCents(amount)
  // Tag I is "RSD" + at most 15 chars ("999999999999,99"), so the amount stays below 1e12.
  return cents > MAX_AMOUNT_CENTS || cents < BigInt(minCents)
}

function validateText(input: IpsInput, errors: IpsError[]) {
  if (nonString(input.payer)) errors.push('payer.invalidChars')
  const payer = sanitizeText(str(input.payer))
  if (payer.length > LIMITS.payer) errors.push('payer.tooLong')
  else if (lineCount(payer) > LIMITS.lines) errors.push('payer.tooManyLines')
}

/**
 * Checks the input against the NBS rules and returns every problem found, or an empty array.
 *
 * Text fields are measured after cleaning ({@link sanitizeText}), i.e. as they would appear in the
 * payload. Codes are stable strings such as `account.checksum`; see {@link IpsError}.
 */
export function validateIps(input: IpsInput): IpsError[] {
  const errors: IpsError[] = []
  if (typeof input !== 'object' || input === null) return ['kind.invalid']
  // Missing kind means PR; anything else, including '' and non-strings, has to be a known kind.
  const kind = input.kind ?? 'PR'
  if (typeof kind !== 'string' || !KINDS.includes(kind)) errors.push('kind.invalid')

  if (isPayerInput(input)) {
    const account = normalizeAccount(str(input.payerAccount))
    if (!account) errors.push('payerAccount.invalid')
    else if (!isAccountValid(account)) errors.push('payerAccount.checksum')
    if (input.amount !== undefined && amountProblem(input.amount, 1)) errors.push('amount.invalid')
    validateText(input, errors)
    if (nonString(input.purpose)) errors.push('purpose.invalidChars')
    else if (singleLine(input.purpose).length > LIMITS.purpose) errors.push('purpose.tooLong')
    const { oneTimeCode, payerReference } = input
    const { min: jsMin, max: jsMax } = LIMITS.oneTimeCode
    const { min: rkMin, max: rkMax } = LIMITS.payerReference
    if (nonString(oneTimeCode) || (oneTimeCode && !new RegExp(`^[A-Za-z0-9]{${jsMin},${jsMax}}$`).test(oneTimeCode))) errors.push('oneTimeCode.invalid')
    if (nonString(payerReference) || (payerReference && !new RegExp(`^[A-Za-z0-9]{${rkMin},${rkMax}}$`).test(payerReference))) errors.push('payerReference.invalid')
    return errors
  }

  const merchant = kind === 'PT' || kind === 'EK'
  const account = normalizeAccount(str(input.account))
  if (!account) errors.push('account.invalid')
  else if (!isAccountValid(account)) errors.push('account.checksum')

  const payee = sanitizeText(str(input.payee))
  if (!payee) errors.push('payee.required')
  else if (payee.length > LIMITS.payee) errors.push('payee.tooLong')
  else if (lineCount(payee) > LIMITS.lines) errors.push('payee.tooManyLines')

  validateText(input, errors)
  // The NBS validator allows P only on printed slips (checked 2026-12).
  if (merchant && sanitizeText(str(input.payer))) errors.push('payer.notAllowed')
  // 0 ("I:RSD0,00") is valid on a printed slip: the NBS validator accepts it and the banking app asks the payer
  // for the amount. Other codes need at least 0,01.
  if (amountProblem(input.amount, kind === 'PR' ? 0 : 1)) errors.push('amount.invalid')
  if (!/^[12]\d{2}$/.test(str(input.paymentCode))) errors.push('paymentCode.invalid')
  if (nonString(input.purpose)) errors.push('purpose.invalidChars')
  else if (singleLine(input.purpose).length > LIMITS.purpose) errors.push('purpose.tooLong')

  const model = str(input.model)
  const reference = normalizeReference(model, str(input.reference))
  if (nonString(input.model) || (model && !/^\d{2}$/.test(model))) errors.push('model.invalid')
  if (nonString(input.reference)) errors.push('reference.invalid')
  else if (reference.length > LIMITS.reference) errors.push('reference.tooLong')
  else if (reference && !/^[\dA-Za-z-]+$/.test(reference)) errors.push('reference.invalid')
  else if (model === '97' && reference && !isModel97Valid(reference)) errors.push('reference.checksum')

  // M is mandatory for PT and EK and not allowed on a printed slip; RP is the other way round (checked 2026-12).
  const mcc = str(input.merchantCategory)
  if (merchant && !/^\d{4}$/.test(mcc)) errors.push('merchantCategory.invalid')
  else if (!merchant && mcc) errors.push('merchantCategory.notAllowed')
  else if (nonString(input.merchantCategory)) errors.push('merchantCategory.invalid')
  const pos = str(input.posReference)
  if (merchant && pos && !new RegExp(`^[A-Za-z0-9]{${LIMITS.posReference}}$`).test(pos)) errors.push('posReference.invalid')
  else if (!merchant && pos) errors.push('posReference.notAllowed')
  else if (nonString(input.posReference)) errors.push('posReference.invalid')
  const rl = str(input.payeeReference)
  if (merchant && rl) errors.push('payeeReference.notAllowed')
  else if (rl.length > LIMITS.payeeReference) errors.push('payeeReference.tooLong')
  else if (rl && !/^[A-Za-z0-9]+$/.test(rl)) errors.push('payeeReference.invalid')
  else if (nonString(input.payeeReference)) errors.push('payeeReference.invalid')
  // RO, RL and RP exclude each other.
  if ([reference, pos, rl].filter(Boolean).length > 1) errors.push('reference.exclusive')

  return errors
}

/** True when {@link validateIps} finds no problem. */
export function isValidIps(input: IpsInput): boolean {
  return validateIps(input).length === 0
}

/** Thrown by {@link createIpsString} when the input is invalid. */
export class IpsValidationError extends Error {
  /** Every problem found, as returned by {@link validateIps}. */
  readonly errors: IpsError[]

  constructor(errors: IpsError[]) {
    super(`Invalid IPS QR input: ${errors.join(', ')}`)
    this.name = 'IpsValidationError'
    this.errors = errors
  }
}

/** Result of {@link parseIpsString}. */
export interface ParsedIps {
  /** Raw tag to value pairs, in payload order. Tag names are upper-cased. */
  tags: [string, string][]
  /** Fields read from the tags. Pass to {@link validateIps} to check them. */
  input: IpsInput
  /** Payload-level problems (unknown header, bad amount notation) as tag names; field problems come from {@link validateIps}. */
  formatErrors: string[]
}

/**
 * Parses an IPS QR payload (any K: type) back into fields.
 *
 * Reads what is there and reports header and amount problems in `formatErrors` (`K`, `V`, `C`, `I`);
 * run `validateIps(parsed.input)` for the field rules. For `K:PK` the result has the PK shape.
 * Lines of N and P come back separated by `\n`. Lenient on purpose: it reads what it can and does
 * not check characters, duplicate tags or notation; use {@link validatePayload} to verify a payload
 * that was scanned or received. A non-string argument gives no tags and `K`, `V`, `C`, `I` in `formatErrors`.
 *
 * @example
 * const { input, formatErrors } = parseIpsString(payload)
 */
export function parseIpsString(payload: string): ParsedIps {
  const parts = typeof payload === 'string' ? payload.trim().split('|') : []
  const tags: [string, string][] = parts.map((part) => {
    const i = part.indexOf(':')
    return i < 0 ? [part, ''] : [upperAscii(part.slice(0, i)), part.slice(i + 1)]
  })
  const get = (tag: string) => tags.find(([t]) => t === tag)?.[1] ?? ''
  const has = (tag: string) => tags.some(([t]) => t === tag)
  const lines = (s: string) => s.replace(/\r\n?/g, '\n')
  const formatErrors: string[] = []

  const k = get('K')
  if (!KINDS.includes(k)) formatErrors.push('K')
  if (get('V') !== '01') formatErrors.push('V')
  if (get('C') !== '1') formatErrors.push('C')

  const kind = (KINDS.includes(k) ? k : 'PR') as IpsKind
  const amountTag = get('I')
  const amountMatch = amountTag.match(/^RSD(\d+)(?:,(\d{0,2}))?$/)
  // Tag I is optional only for PK.
  if (!amountMatch && (kind !== 'PK' || has('I'))) formatErrors.push('I')
  const amount = amountMatch ? Number(`${amountMatch[1]}.${amountMatch[2] || '0'}`) : Number.NaN

  let input: IpsInput
  if (kind === 'PK') {
    input = {
      kind,
      payerAccount: get('O'),
      payer: lines(get('P')),
      purpose: get('S'),
    }
    if (has('I')) input.amount = amount
    if (has('JS')) input.oneTimeCode = get('JS')
    if (has('RK')) input.payerReference = get('RK')
  }
  else {
    const ro = get('RO')
    input = {
      kind,
      account: get('R'),
      payee: lines(get('N')),
      amount,
      payer: lines(get('P')),
      paymentCode: get('SF'),
      purpose: get('S'),
      model: ro.slice(0, 2),
      reference: ro.slice(2),
    }
    if (has('M')) input.merchantCategory = get('M')
    if (has('RP')) input.posReference = get('RP')
    if (has('RL')) input.payeeReference = get('RL')
  }
  return { tags, formatErrors, input }
}

const PAYEE_TAGS: ReadonlySet<string> = new Set(['K', 'V', 'C', 'R', 'N', 'I', 'P', 'SF', 'S', 'M', 'RO', 'RL', 'RP'])
const PAYER_TAGS: ReadonlySet<string> = new Set(['K', 'V', 'C', 'I', 'O', 'P', 'S', 'JS', 'RK'])

/**
 * Strictly checks a raw IPS QR payload, the way the NBS validator reads it. Use it on a payload you
 * scanned or received; {@link parseIpsString} and {@link validateIps} read fields leniently (they
 * take the first of two `R:` tags, clean up text, ignore tags they do not know).
 *
 * On top of the field rules of {@link validateIps} (applied to the parsed fields) it rejects:
 * - empty segments, such as a trailing `|` or `||` (`payload.emptySegment`), a segment without `:`
 *   (`payload.malformed`) and whitespace around the payload (`payload.whitespace`);
 * - unknown tags (`tag.unknown`), tags not in upper case (`tag.notUppercase`), duplicate tags
 *   (`tag.duplicate`) and tags the kind does not carry, such as `O` on `K:PR` (`tag.notAllowed`);
 * - a header other than `V:01`, `C:1` (`version.invalid`, `charset.invalid`);
 * - N, P and S with characters outside the NBS set: Cyrillic, letters such as `ö` or `ł`, control characters (`payee.invalidChars`,
 *   `payer.invalidChars`, `purpose.invalidChars`), and S with a line break (`purpose.multiline`);
 * - R and O that are not exactly 18 digits, with no dashes or spaces (`account.invalid`, `payerAccount.invalid`);
 * - I that is not `RSD<digits>,<0 to 2 digits>`, so `RSD1` without a comma fails (`amount.invalid`);
 * - tags with no value, such as `S:` or `P:` (`tag.empty`, NBS 602);
 * - RO that is not 2 digits for the model followed by at least one letter, digit or dash (`reference.invalid`);
 *   a bare model such as `RO:00` is refused by NBS (608), and so is a model 97 reference with dashes or
 *   lower-case letters;
 *
 * Does not throw: anything that is not a string gives `['payload.invalid']`. Tag order is not checked.
 *
 * @returns Every problem found, or an empty array for a payload that passes.
 *
 * @example
 * validatePayload('K:PR|V:01|C:1|R:845000000040484987|R:160000000000000000|N:X|I:RSD1,00|SF:289')
 * // ['tag.duplicate']
 */
export function validatePayload(payload: string): IpsError[] {
  if (typeof payload !== 'string' || !payload) return ['payload.invalid']
  const errors = new Set<IpsError>()
  if (payload !== payload.trim()) errors.add('payload.whitespace')

  const parsed = parseIpsString(payload)
  const kind = parsed.tags.find(([t]) => t === 'K')?.[1] ?? ''
  const allowed = kind === 'PK' ? PAYER_TAGS : KINDS.includes(kind) ? PAYEE_TAGS : undefined
  const seen = new Set<string>()
  for (const segment of payload.split('|')) {
    if (segment === '') {
      errors.add('payload.emptySegment')
      continue
    }
    const i = segment.indexOf(':')
    if (i < 0) {
      errors.add('payload.malformed')
      continue
    }
    const name = segment.slice(0, i)
    const tag = upperAscii(name)
    const value = segment.slice(i + 1)
    if (name !== tag) errors.add('tag.notUppercase')
    if (!PAYEE_TAGS.has(tag) && !PAYER_TAGS.has(tag)) {
      errors.add('tag.unknown')
      continue
    }
    if (seen.has(tag)) errors.add('tag.duplicate')
    seen.add(tag)
    if (allowed && !allowed.has(tag)) errors.add('tag.notAllowed')
    // NBS 602: "a tag must have a value".
    if (value === '') {
      errors.add('tag.empty')
      continue
    }

    if (tag === 'R' && !/^\d{18}$/.test(value)) errors.add('account.invalid')
    else if (tag === 'O' && !/^\d{18}$/.test(value)) errors.add('payerAccount.invalid')
    else if (tag === 'I' && !/^RSD\d+,\d{0,2}$/.test(value)) errors.add('amount.invalid')
    else if (tag === 'RO' && !/^\d{2}[\dA-Za-z-]+$/.test(value)) errors.add('reference.invalid')
    // Model 97 goes in as one run of digits and capital letters: NBS refuses dashes and lower case there (608).
    else if (tag === 'RO' && value.startsWith('97') && !/^[\dA-Z]+$/.test(value)) errors.add('reference.invalid')
    else if (tag === 'N' && !isNbsText(value)) errors.add('payee.invalidChars')
    else if (tag === 'P' && !isNbsText(value)) errors.add('payer.invalidChars')
    else if (tag === 'S') {
      if (/[\r\n]/.test(value)) errors.add('purpose.multiline')
      else if (!isNbsText(value, { singleLine: true })) errors.add('purpose.invalidChars')
    }
  }

  const header: Record<string, IpsError> = { K: 'kind.invalid', V: 'version.invalid', C: 'charset.invalid', I: 'amount.invalid' }
  for (const tag of parsed.formatErrors) errors.add(header[tag]!)
  for (const code of validateIps(parsed.input)) errors.add(code)
  return [...errors]
}

/**
 * Builds the IPS QR payload string, tags in NBS order, optional tags omitted when empty.
 *
 * Does not validate field rules: bad input produces a payload the banking app will reject. Use
 * {@link createIpsString} to validate first. Text is cleaned with {@link sanitizeText}.
 *
 * It does refuse input that would corrupt the payload structure. Fields other than the free text
 * N, P and S (codes, references, kind) must be strings without `|`, CR or LF, an amount must not
 * have more than 2 decimals, and `options.newline` must be `\n` or `\r\n`.
 *
 * @throws RangeError for any of the above.
 *
 * @example
 * buildIpsString({ account: '845-0000000404849-87', payee: 'JP EPS BEOGRAD', amount: 3596.13, paymentCode: '189' })
 * // 'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD|I:RSD3596,13|SF:189'
 */
export function buildIpsString(original: IpsInput, options: IpsBuildOptions = {}): string {
  // Read every field once: a getter or proxy cannot return a checked value first and another one later.
  const input = { ...original } as IpsInput
  const nl = options?.newline ?? '\r\n'
  if (nl !== '\r\n' && nl !== '\n') throw new RangeError('newline must be "\\n" or "\\r\\n"')
  const free = (name: string, value: unknown): string | undefined => {
    if (nonString(value)) throw new RangeError(`${name} must be a string`)
    return value as string | undefined
  }
  const text = (name: string, value: unknown) => sanitizeText(free(name, value)).replace(/\r\n/g, nl)
  const purpose = (value: unknown) => singleLine(free('purpose', value))
  const optional = (tag: string, value: string | undefined) => (value ? [`${tag}:${value.trim()}`] : [])
  const kind = plain('kind', input.kind)
  const amount = (value: number) => {
    if (decimalPlaces(value) > 2) throw new RangeError('amount must have at most 2 decimal places')
    return `I:RSD${formatIpsAmount(value)}`
  }

  if (isPayerInput(input)) {
    return [
      'K:PK',
      'V:01',
      'C:1',
      ...(input.amount === undefined ? [] : [amount(input.amount)]),
      `O:${normalizeAccount(str(input.payerAccount)) ?? ''}`,
      ...optional('P', text('payer', input.payer)),
      ...optional('S', purpose(input.purpose)),
      ...optional('JS', plain('oneTimeCode', input.oneTimeCode)),
      ...optional('RK', plain('payerReference', input.payerReference)),
    ].join('|')
  }

  const model = plain('model', input.model)
  const reference = normalizeReference(model, plain('reference', input.reference))
  return [
    `K:${input.kind == null ? 'PR' : kind}`,
    'V:01',
    'C:1',
    `R:${normalizeAccount(str(input.account)) ?? ''}`,
    `N:${text('payee', input.payee)}`,
    amount(input.amount),
    ...optional('P', text('payer', input.payer)),
    `SF:${plain('paymentCode', input.paymentCode)}`,
    ...optional('S', purpose(input.purpose)),
    ...optional('M', plain('merchantCategory', input.merchantCategory)),
    ...(reference ? [`RO:${model || '00'}${reference}`] : []),
    ...optional('RL', plain('payeeReference', input.payeeReference)),
    ...optional('RP', plain('posReference', input.posReference)),
  ].join('|')
}

/**
 * Validates the input and builds the payload; throws {@link IpsValidationError} (with `.errors`)
 * when the input is invalid. The safe default; {@link buildIpsString} is the unchecked builder.
 *
 * @throws IpsValidationError
 */
export function createIpsString(original: IpsInput, options: IpsBuildOptions = {}): string {
  // Validate and build the same snapshot, so a getter or proxy cannot pass validation and then change.
  const input = { ...original } as IpsInput
  const errors = validateIps(input)
  if (errors.length) throw new IpsValidationError(errors)
  return buildIpsString(input, options)
}
