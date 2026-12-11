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

/** Adds the lower-case pair of every entry: `Љ: 'Lj'` also gives `љ: 'lj'`. */
function withLowerCase(upper: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>()
  for (const [from, to] of Object.entries(upper)) {
    map.set(from, to)
    map.set(from.toLowerCase(), to.toLowerCase())
  }
  return map
}

/** Serbian Cyrillic to Latin: the exact pairs of the two alphabets. Digraphs are in title case, see {@link cased}. */
const SERBIAN = withLowerCase({
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Ђ: 'Đ', Е: 'E', Ж: 'Ž', З: 'Z', И: 'I', Ј: 'J', К: 'K', Л: 'L', Љ: 'Lj',
  М: 'M', Н: 'N', Њ: 'Nj', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', Ћ: 'Ć', У: 'U', Ф: 'F', Х: 'H', Ц: 'C', Ч: 'Č',
  Џ: 'Dž', Ш: 'Š',
})

/**
 * Letters that have no exact form in the NBS character set and no canonical decomposition to one
 * (`é` and `ö` need no entry: they lose their mark). The Latin written for them is an approximation.
 *
 * Cyrillic follows the scholarly transliteration, which is the one that uses the Serbian Latin
 * letters: Russian, Ukrainian, Belarusian, Bulgarian, Macedonian, and the extra Kazakh and Tajik
 * letters. `ь`, `ъ` and `ё` after a sibilant depend on their neighbours, see {@link approximate}.
 */
const APPROXIMATE = withLowerCase({
  Ё: 'Jo', Й: 'J', Щ: 'Šč', Ы: 'Y', Э: 'E', Ю: 'Ju', Я: 'Ja',
  Ґ: 'G', Є: 'Je', І: 'I', Ї: 'Ji', Ў: 'U',
  Ѓ: 'Đ', Ќ: 'Ć', Ѕ: 'Dz',
  Ә: 'A', Ғ: 'G', Қ: 'K', Ң: 'N', Ө: 'O', Ұ: 'U', Ү: 'U', Һ: 'H', Ҳ: 'H', Ҷ: 'Dž',
  Ł: 'L', Ø: 'O', Æ: 'Ae', Œ: 'Oe', ẞ: 'SS', Þ: 'Th', Ħ: 'H', Ŧ: 'T', Ŋ: 'N', Ə: 'A',
  // Serbian text decoded as Windows-1252 instead of Windows-1250 shows Đ and đ as the Icelandic eth.
  Ð: 'Đ', Ɖ: 'Đ',
})
APPROXIMATE.set('ı', 'i').set('ĸ', 'k').set('ƒ', 'f')

const UPPER_CASE = /^\p{Lu}/u
const LETTER = /^\p{L}/u

/**
 * Case of a digraph that stands for one capital letter: `Lj` in `Ljubica`, `LJ` in `LJUBICA`.
 * It is all capitals when the next letter is a capital, or, at the end of a word, when the previous one is.
 */
function cased(latin: string, prev: string | undefined, next: string | undefined): string {
  if (latin.length < 2 || latin === latin.toLowerCase()) return latin
  const upper = next !== undefined && LETTER.test(next) ? UPPER_CASE.test(next) : prev !== undefined && UPPER_CASE.test(prev)
  return upper ? latin.toUpperCase() : latin
}

/**
 * Serbian Cyrillic to Latin, letter for letter (Љ to Lj, Њ to Nj, Џ to Dž; LJ, NJ, DŽ inside a word
 * in capitals). The IPS QR code takes Latin letters only. Anything that is not in the Cyrillic block
 * (U+0400 to U+04FF) is left alone, and so are Cyrillic letters outside the Serbian alphabet;
 * {@link sanitizeText} transliterates those too.
 *
 * @example toLatin('Ђорђе Џајић') // 'Đorđe Džajić'
 * @example toLatin('ЉУБИЦА') // 'LJUBICA'
 */
export function toLatin(text: string): string {
  return text.replace(/[\u0400-\u04FF]/g, (ch, at: number) => {
    const latin = SERBIAN.get(ch)
    return latin === undefined ? ch : cased(latin, text[at - 1], text[at + 1])
  })
}

/**
 * Characters of tags N, P and S. The NBS recommendations (item 11) allow "numbers, letters and
 * special characters" and list the special ones: ! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ ] ^ _ ` { } ~
 * and the quotes “ ” ‘ ’ „. They do not say which letters; the official validator takes A-Z, a-z and
 * ČĆŽŠĐ čćžšđ, and rejects every other letter (Cyrillic, ö, é, ł, ß), the backslash and other signs
 * such as the en dash, € or § (checked 2026-12). "|" is the tag separator, so it cannot be part of a value.
 */
const ASCII_SET = 'A-Za-zČčĆćŽžŠšĐđ0-9 !"#$%&\'()*+,\\-./:;<=>?@[\\]^_{}~`'

/** What {@link sanitizeText} writes: the set above without the typographic quotes, which become ASCII ones. */
const WRITTEN = new RegExp(`^[${ASCII_SET}]$`)

const NBS_ONLY = new RegExp(`^[${ASCII_SET}“”‘’„]*$`)

/**
 * True when the text consists of characters the NBS validator accepts in N, P and S, as is, with no
 * cleaning: no Cyrillic, no letters other than A-Z and ČĆŽŠĐ, no control characters, no `|`. Lines
 * may be separated by `\r\n`, `\n` or `\r` unless `singleLine` is set, where any line break is rejected.
 */
export function isNbsText(text: string, options: { singleLine?: boolean } = {}): boolean {
  if (typeof text !== 'string') return false
  return (options?.singleLine ? [text] : text.split(/\r\n|\r|\n/)).every(line => NBS_ONLY.test(line))
}

const LINE_BREAK = /^(?:\r\n|[\r\n\v\f\u0085\u2028\u2029])$/

/** Signs with a plain equivalent in the NBS set: nothing is lost when they are replaced. */
const EQUIVALENT: [RegExp, string][] = [
  [/^[\u2010-\u2015\u2212]$/, '-'],
  [/^[\u201C-\u201F\u00AB\u00BB\u2033]$/, '"'],
  [/^[\u2018-\u201B\u2039\u203A\u2032\u02B9\u02BB\u02BC\u00B4]$/, '\''],
  [/^\u2026$/, '...'],
  [/^\u20AC$/, 'EUR'],
  [/^\u00D7$/, 'x'],
  // The backslash is not in the NBS set; in a house number (12\4) the slash says the same.
  [/^[\\\u2044\u2215]$/, '/'],
  // Unusual spaces, the tab and the tag separator.
  [/^[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t|]$/, ' '],
]

/** First code point of a neighbouring cluster, in lower case; '' when there is no neighbour. */
const firstLower = (cluster: string | undefined): string =>
  cluster ? String.fromCodePoint(cluster.codePointAt(0)!).toLowerCase() : ''

/**
 * Latin for a letter outside the NBS set, or `undefined` when there is none.
 *
 * Three Cyrillic letters depend on their neighbours:
 * - `ь` is `j` before е, и, о, э, і (`Васильев` to `Vasiljev`) and nothing elsewhere (`Игорь` to `Igor`,
 *   `Татьяна` to `Tatjana`);
 * - `ъ` is `j` before е (`подъезд` to `podjezd`), nothing before ё, ю, я, є, ї and at the end of a
 *   word, and `a` elsewhere, where it is the Bulgarian vowel (`Димитър` to `Dimitar`);
 * - `ё` is `o` after ж, ч, ш, щ (`Хрущёв` to `Hruščov`) and `jo` elsewhere (`Фёдор` to `Fjodor`).
 */
function approximate(c: string, prev: string | undefined, next: string | undefined): string | undefined {
  const lower = c.toLowerCase()
  const match = (latin: string) => (c === lower ? latin : latin.toUpperCase())
  const after = firstLower(next)
  if (lower === 'ь') return after && 'еиоэі'.includes(after) ? match('j') : ''
  if (lower === 'ъ') {
    if (after === 'е') return match('j')
    if (!after || !LETTER.test(after) || 'ёюяєї'.includes(after)) return ''
    return match('a')
  }
  const before = firstLower(prev)
  if (lower === 'ё' && before && 'жчшщ'.includes(before)) return match('o')
  const latin = APPROXIMATE.get(c)
  return latin === undefined ? undefined : cased(latin, prev, next)
}

/** How a piece of the input reached the output. */
const EXACT = 0
const APPROXIMATED = 1
const DROPPED = 2

interface Piece {
  out: string
  kind: typeof EXACT | typeof APPROXIMATED | typeof DROPPED
}

/** A character with the combining marks that follow it; `\r\n` is one unit. */
const CLUSTER = /\r\n|\P{M}\p{M}*|\p{M}+/gu

/** Converts a run of clusters; neighbours outside the run come from `prev` and `next`. */
function convertAll(text: string, prev: string | undefined, next: string | undefined, depth: number): Piece {
  const clusters = text.match(CLUSTER) ?? []
  let out = ''
  let exact = true
  clusters.forEach((c, i) => {
    const piece = convert(c, clusters[i - 1] ?? prev, clusters[i + 1] ?? next, depth)
    out += piece.out
    if (piece.kind !== EXACT) exact = false
  })
  return { out, kind: exact ? EXACT : out.trim() ? APPROXIMATED : DROPPED }
}

function convert(c: string, prev: string | undefined, next: string | undefined, depth = 0): Piece {
  if (WRITTEN.test(c)) return { out: c, kind: EXACT }
  if (LINE_BREAK.test(c)) return { out: '\n', kind: EXACT }
  for (const [signs, plain] of EQUIVALENT) {
    if (signs.test(c)) return { out: plain, kind: EXACT }
  }
  const serbian = SERBIAN.get(c)
  if (serbian !== undefined) return { out: cased(serbian, prev, next), kind: EXACT }
  const latin = approximate(c, prev, next)
  if (latin !== undefined) return { out: latin, kind: APPROXIMATED }
  if (depth > 3) return { out: '', kind: DROPPED }

  // A base with marks NFC could not compose (x + caron): keep the base, lose the marks.
  const base = String.fromCodePoint(c.codePointAt(0)!)
  if (base !== c) {
    const piece = /^\p{M}/u.test(base) ? { out: '' } : convert(base, prev, next, depth + 1)
    return { out: piece.out, kind: piece.out.trim() ? APPROXIMATED : DROPPED }
  }
  // Compatibility forms say the same in other characters: the digraph letter ǆ is dž, ﬁ is fi, ² is 2, № is No.
  const compatible = c.normalize('NFKC')
  if (compatible !== c) return convertAll(compatible, prev, next, depth + 1)
  // Other accented letters lose their marks: é to e, ö to o, ń to n.
  const bare = c.normalize('NFD').replace(/\p{M}+/gu, '')
  if (bare && bare !== c) {
    const piece = convertAll(bare, prev, next, depth + 1)
    return { out: piece.out, kind: piece.out.trim() ? APPROXIMATED : DROPPED }
  }
  return { out: '', kind: DROPPED }
}

/** Dropped characters nobody sees: control and format characters, lone surrogates and marks, spaces. */
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Cs}\p{M}\p{Z}]*$/u

/** Result of {@link inspectText}. */
export interface TextReport {
  /** The cleaned text, the same string {@link sanitizeText} returns. */
  text: string
  /**
   * Letters and signs of the input that the NBS character set cannot hold and that were written
   * approximately: `é` as `e`, `ł` as `l`, `Ю` as `Ju`. Each one once, in input order, as typed
   * (normalised to NFC). Serbian Cyrillic and typographic punctuation are not listed: their Latin
   * and ASCII forms are exact.
   */
  approximated: string[]
  /**
   * Characters that were removed because nothing stands for them: `日`, `§`, an emoji. Each one once,
   * in input order. Invisible characters (control and format characters) are removed without a mention.
   */
  dropped: string[]
}

/**
 * Cleans free text like {@link sanitizeText} and also tells what the cleaning cost: which letters
 * were written approximately and which characters were dropped. Use it to warn the user that the
 * QR code will not carry the text exactly as typed.
 *
 * @example
 * inspectText('Zoë Щербаков 😀')
 * // { text: 'Zoe Ščerbakov', approximated: ['ë', 'Щ'], dropped: ['😀'] }
 */
export function inspectText(text: string | undefined, options: { singleLine?: boolean } = {}): TextReport {
  const clusters = (text ?? '').normalize('NFC').match(CLUSTER) ?? []
  const approximated = new Set<string>()
  const dropped = new Set<string>()
  let out = ''
  clusters.forEach((c, i) => {
    const piece = convert(c, clusters[i - 1], clusters[i + 1])
    out += piece.out
    if (piece.kind === APPROXIMATED) approximated.add(c)
    else if (piece.kind === DROPPED && !INVISIBLE.test(c)) dropped.add(c)
  })
  const cleaned = out
    .split('\n')
    .map(l => l.replace(/ {2,}/g, ' ').trim())
    .filter(Boolean)
    .join(options?.singleLine ? ' ' : '\r\n')
  return { text: cleaned, approximated: [...approximated], dropped: [...dropped] }
}

/**
 * Cleans free text for the QR payload so the NBS validator accepts it.
 *
 * - Serbian Cyrillic is transliterated to Latin ({@link toLatin}).
 * - Other Cyrillic (Russian, Ukrainian, Bulgarian, Macedonian ...) is transliterated to the Serbian
 *   Latin letters: `Юлия Щербакова` becomes `Julija Ščerbakova`.
 * - Other Latin letters lose their marks or are spelled out: `é` to `e`, `ö` to `o`, `ł` to `l`,
 *   `ß` to `ss`, `æ` to `ae`; `čćžšđ` stay.
 * - Typographic dashes, quotes, ellipsis, euro sign and unusual spaces become their ASCII forms;
 *   compatibility forms too (`ǆ` to `dž`, `ﬁ` to `fi`, `²` to `2`, `№` to `No`); `\` becomes `/`.
 * - `|`, the tag separator, becomes a space.
 * - Anything else outside the NBS character set is dropped: other scripts, emoji, signs such as `§`.
 * - Runs of spaces collapse, each line is trimmed, empty lines are removed.
 *
 * Text is normalised to NFC first, so a letter written as base + combining mark (`S` + U+030C) is
 * the same as the precomposed one (`Š`).
 *
 * Lines are joined with `\r\n`, as in the NBS example, or with a space when `singleLine` is set
 * (tag S is a single line). Any line break counts: CR, LF, CRLF, VT, FF, NEL, U+2028, U+2029.
 *
 * To learn whether letters were approximated or characters dropped, call {@link inspectText}.
 *
 * @param text Input text; `undefined` is treated as an empty string.
 * @param options `singleLine`: join lines with a space instead of `\r\n`.
 */
export function sanitizeText(text: string | undefined, options: { singleLine?: boolean } = {}): string {
  return inspectText(text, options).text
}
