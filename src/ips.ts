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
import { MAX_AMOUNT_CENTS, formatIpsAmount, toCents } from './amount'
import { isModel97Valid, normalizeReference } from './reference'
import { LIMITS, sanitizeText } from './text'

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

/** Options of the builders. */
export interface IpsBuildOptions {
  /** Line break inside tags N and P. Defaults to `\r\n`, as in the NBS example. */
  newline?: '\r\n' | '\n'
}

const KINDS: readonly string[] = ['PR', 'PT', 'PK', 'EK']

/** Coerces a missing or non-string field to '' so plain JavaScript callers get an error code, not a TypeError. */
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const lineCount = (s: string) => s.split(/\r?\n/).length

const isPayerInput = (input: IpsInput): input is IpsPayerInput => input.kind === 'PK'

/** S and RL are single lines: validation measures the same string that goes into the payload. */
const singleLine = (s: string | undefined) => sanitizeText(s, { singleLine: true })

function amountProblem(amount: unknown, minCents: number): boolean {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return true
  const cents = toCents(amount)
  // Tag I is "RSD" + at most 15 chars ("999999999999,99"), so the amount stays below 1e12.
  return cents > MAX_AMOUNT_CENTS || cents < BigInt(minCents)
}

function validateText(input: IpsInput, errors: IpsError[]) {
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
  const kind = str(input.kind) || 'PR'
  if (!KINDS.includes(kind)) errors.push('kind.invalid')

  if (isPayerInput(input)) {
    const account = normalizeAccount(str(input.payerAccount))
    if (!account) errors.push('payerAccount.invalid')
    else if (!isAccountValid(account)) errors.push('payerAccount.checksum')
    if (input.amount !== undefined && amountProblem(input.amount, 1)) errors.push('amount.invalid')
    validateText(input, errors)
    if (singleLine(input.purpose).length > LIMITS.purpose) errors.push('purpose.tooLong')
    const { oneTimeCode, payerReference } = input
    const { min: jsMin, max: jsMax } = LIMITS.oneTimeCode
    const { min: rkMin, max: rkMax } = LIMITS.payerReference
    if (oneTimeCode && !new RegExp(`^[A-Za-z0-9]{${jsMin},${jsMax}}$`).test(oneTimeCode)) errors.push('oneTimeCode.invalid')
    if (payerReference && !new RegExp(`^[A-Za-z0-9]{${rkMin},${rkMax}}$`).test(payerReference)) errors.push('payerReference.invalid')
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
  if (singleLine(input.purpose).length > LIMITS.purpose) errors.push('purpose.tooLong')

  const model = str(input.model)
  const reference = normalizeReference(model, str(input.reference))
  if (model && !/^\d{2}$/.test(model)) errors.push('model.invalid')
  if (reference.length > LIMITS.reference) errors.push('reference.tooLong')
  else if (reference && !/^[\dA-Za-z-]+$/.test(reference)) errors.push('reference.invalid')
  else if (model === '97' && reference && !isModel97Valid(reference)) errors.push('reference.checksum')

  // M is mandatory for PT and EK and not allowed on a printed slip; RP is the other way round (checked 2026-12).
  const mcc = str(input.merchantCategory)
  if (merchant && !/^\d{4}$/.test(mcc)) errors.push('merchantCategory.invalid')
  else if (!merchant && mcc) errors.push('merchantCategory.notAllowed')
  const pos = str(input.posReference)
  if (merchant && pos && !new RegExp(`^[A-Za-z0-9]{${LIMITS.posReference}}$`).test(pos)) errors.push('posReference.invalid')
  else if (!merchant && pos) errors.push('posReference.notAllowed')
  const rl = str(input.payeeReference)
  if (merchant && rl) errors.push('payeeReference.notAllowed')
  else if (rl.length > LIMITS.payeeReference) errors.push('payeeReference.tooLong')
  else if (rl && !/^[A-Za-z0-9]+$/.test(rl)) errors.push('payeeReference.invalid')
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
 * Lines of N and P come back separated by `\n`.
 *
 * @example
 * const { input, formatErrors } = parseIpsString(payload)
 */
export function parseIpsString(payload: string): ParsedIps {
  const tags: [string, string][] = payload.trim().split('|').map((part) => {
    const i = part.indexOf(':')
    return i < 0 ? [part, ''] : [part.slice(0, i).toUpperCase(), part.slice(i + 1)]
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

/**
 * Builds the IPS QR payload string, tags in NBS order, optional tags omitted when empty.
 *
 * Does not validate: bad input produces a payload the banking app will reject. Use
 * {@link createIpsString} to validate first. Text is cleaned with {@link sanitizeText}.
 *
 * @example
 * buildIpsString({ account: '845-0000000404849-87', payee: 'JP EPS BEOGRAD', amount: 3596.13, paymentCode: '189' })
 * // 'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD|I:RSD3596,13|SF:189'
 */
export function buildIpsString(input: IpsInput, options: IpsBuildOptions = {}): string {
  const nl = options.newline ?? '\r\n'
  const text = (s: string | undefined) => sanitizeText(s).replace(/\r\n/g, nl)
  const optional = (tag: string, value: string | undefined) => (value ? [`${tag}:${value.trim()}`] : [])

  if (isPayerInput(input)) {
    return [
      'K:PK',
      'V:01',
      'C:1',
      ...(input.amount === undefined ? [] : [`I:RSD${formatIpsAmount(input.amount)}`]),
      `O:${normalizeAccount(str(input.payerAccount)) ?? ''}`,
      ...optional('P', text(input.payer)),
      ...optional('S', singleLine(input.purpose)),
      ...optional('JS', input.oneTimeCode),
      ...optional('RK', input.payerReference),
    ].join('|')
  }

  const model = str(input.model)
  const reference = normalizeReference(model, str(input.reference))
  return [
    `K:${input.kind ?? 'PR'}`,
    'V:01',
    'C:1',
    `R:${normalizeAccount(str(input.account)) ?? ''}`,
    `N:${text(input.payee)}`,
    `I:RSD${formatIpsAmount(input.amount)}`,
    ...optional('P', text(input.payer)),
    `SF:${input.paymentCode}`,
    ...optional('S', singleLine(input.purpose)),
    ...optional('M', input.merchantCategory),
    ...(reference ? [`RO:${model || '00'}${reference}`] : []),
    ...optional('RL', input.payeeReference),
    ...optional('RP', input.posReference),
  ].join('|')
}

/**
 * Validates the input and builds the payload; throws {@link IpsValidationError} (with `.errors`)
 * when the input is invalid. The safe default; {@link buildIpsString} is the unchecked builder.
 *
 * @throws IpsValidationError
 */
export function createIpsString(input: IpsInput, options: IpsBuildOptions = {}): string {
  const errors = validateIps(input)
  if (errors.length) throw new IpsValidationError(errors)
  return buildIpsString(input, options)
}
