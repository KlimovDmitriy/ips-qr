/** Field limits of the NBS IPS QR specification. */
export const LIMITS = {
  /** Tag N, payee name and address, characters. */
  payee: 70,
  /** Tag P, payer name and address, characters. */
  payer: 70,
  /** Tag S, payment purpose, characters; a single line. */
  purpose: 35,
  /** Tag RO is at most 25 chars: 2 for the model + 23 for the reference. */
  reference: 23,
  /** Lines allowed in tags N and P. */
  lines: 3,
  /** Tag RL, payee's reference (free form), characters. */
  payeeReference: 140,
  /** Tag JS, payer's one-time code, minimum and maximum length. */
  oneTimeCode: { min: 5, max: 10 },
  /** Tag RK, payer's reference, minimum and maximum length. */
  payerReference: { min: 5, max: 8 },
  /** Tag RP, reference identifying the transaction at the point of sale, exact length. */
  posReference: 19,
} as const

const LETTERS: Record<string, string> = {
  A: 'А', B: 'Б', V: 'В', G: 'Г', D: 'Д', Đ: 'Ђ', E: 'Е', Ž: 'Ж', Z: 'З', I: 'И', J: 'Ј', K: 'К', L: 'Л',
  M: 'М', N: 'Н', O: 'О', P: 'П', R: 'Р', S: 'С', T: 'Т', Ć: 'Ћ', U: 'У', F: 'Ф', H: 'Х', C: 'Ц', Č: 'Ч', Š: 'Ш',
  a: 'а', b: 'б', v: 'в', g: 'г', d: 'д', đ: 'ђ', e: 'е', ž: 'ж', z: 'з', i: 'и', j: 'ј', k: 'к', l: 'л',
  m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', ć: 'ћ', u: 'у', f: 'ф', h: 'х', c: 'ц', č: 'ч', š: 'ш',
}

const TO_LATIN: Record<string, string> = Object.fromEntries([
  ...Object.entries(LETTERS).map(([lat, cyr]) => [cyr, lat]),
  ['Љ', 'Lj'], ['љ', 'lj'], ['Њ', 'Nj'], ['њ', 'nj'], ['Џ', 'Dž'], ['џ', 'dž'],
])

/**
 * Serbian Cyrillic to Latin, one-to-one with the standard alphabet (Љ to Lj, Њ to Nj, Џ to Dž).
 * The IPS QR standard allows Latin letters only. Anything that is not in the Cyrillic block
 * (U+0400 to U+04FF) is left alone, and so are Cyrillic letters outside the Serbian alphabet.
 *
 * @example toLatin('Ђорђе Џајић') // 'Đorđe Džajić'
 */
export function toLatin(text: string): string {
  return text.replace(/[\u0400-\u04FF]/g, ch => TO_LATIN[ch] ?? ch)
}

/**
 * Characters NBS accepts in N/P/S: Latin letters (incl. čćžšđ), digits, space and
 * ! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ ] ^ _ { } ~ ` (the validator rejects
 * en dash, checked 2026-10). "|" is the tag separator, so it is not allowed either.
 */
const NBS_DISALLOWED = /[^A-Za-zČčĆćŽžŠšĐđ0-9 !"#$%&'()*+,\-./:;<=>?@[\]^_{}~`\r\n]/g

const NBS_ONLY = /^[A-Za-zČčĆćŽžŠšĐđ0-9 !"#$%&'()*+,\-./:;<=>?@[\]^_{}~`]*$/

/**
 * True when the text consists of characters the NBS validator accepts in N, P and S, as is, with no
 * cleaning: no Cyrillic, no control characters, no `|`. Lines may be separated by `\r\n` or `\n`
 * unless `singleLine` is set, where any line break is rejected.
 */
export function isNbsText(text: string, options: { singleLine?: boolean } = {}): boolean {
  if (typeof text !== 'string') return false
  return (options.singleLine ? [text] : text.split(/\r\n|\n/)).every(line => NBS_ONLY.test(line))
}

/** Typographic characters that have a plain ASCII equivalent. */
function asciiPunctuation(s: string): string {
  return s
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, '\'')
    .replace(/\u2026/g, '...')
    .replace(/\u20AC/g, 'EUR')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t|]/g, ' ')
}

/** Other Latin letters lose their marks (é to e, ü to u); the rest outside the NBS set is dropped. */
function keepAllowed(s: string): string {
  return s.replace(NBS_DISALLOWED, ch => ch.normalize('NFD').replace(NBS_DISALLOWED, ''))
}

/**
 * Cleans free text for the QR payload so the NBS validator accepts it.
 *
 * - Cyrillic is transliterated to Latin ({@link toLatin}).
 * - Typographic dashes, quotes, ellipsis, euro sign and unusual spaces become their ASCII forms.
 * - Other accented Latin letters lose their marks (`é` to `e`); `čćžšđ` stay.
 * - Anything else outside the NBS character set is dropped, including `|` (the tag separator).
 * - Runs of spaces collapse, each line is trimmed, empty lines are removed.
 *
 * Text is normalised to NFC first, so a letter written as base + combining mark (`S` + U+030C) is
 * the same as the precomposed one (`Š`).
 *
 * Lines are joined with `\r\n`, as in the NBS example, or with a space when `singleLine` is set
 * (tags S and RL are single-line).
 *
 * @param text Input text; `undefined` is treated as an empty string.
 * @param options `singleLine`: join lines with a space instead of `\r\n`.
 */
export function sanitizeText(text: string | undefined, options: { singleLine?: boolean } = {}): string {
  return keepAllowed(asciiPunctuation(toLatin((text ?? '').normalize('NFC'))))
    .split(/\r\n|\r|\n/)
    .map(l => l.replace(/ {2,}/g, ' ').trim())
    .filter(Boolean)
    .join(options.singleLine ? ' ' : '\r\n')
}
