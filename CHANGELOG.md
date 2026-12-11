# Changelog

## 0.3.1

Documentation only: the live demo moved to https://uplatnice.rs. No code changes.

## 0.3.0

Text cleaning no longer loses letters without a word. Until now `sanitizeText` dropped every letter outside the Serbian alphabet that had no accent to strip: `Юлия Яковлева` reached the QR code as `li kovleva`, `Paweł` as `Pawe`, `Straße` as `Strae`.

### Added

- `inspectText(text, options)` returns `{ text, approximated, dropped }`: the cleaned text (the same string `sanitizeText` returns), the letters that were written approximately (`é` as `e`, `Ю` as `Ju`) and the characters that were dropped (`日`, an emoji). Use it to warn the user that the QR code will not carry the text exactly as typed. Type `TextReport`.
- `isNbsText(text, { singleLine })` is exported: `true` when the text is already in the NBS character set.

### Changed (potentially breaking)

- `sanitizeText`, and with it `buildIpsString`, `createIpsString` and `validateIps`, transliterates what it used to drop:
  - Cyrillic outside the Serbian alphabet (Russian, Ukrainian, Belarusian, Bulgarian, Macedonian, the extra Kazakh and Tajik letters) becomes Serbian Latin: `Щербаков Ёжик` is `Ščerbakov Jožik`, `Васильев` is `Vasiljev`, `Димитър` is `Dimitar`.
  - Latin letters with no accent to strip are spelled out: `ł` to `l`, `ø` to `o`, `ß` to `ss`, `æ` to `ae`, `œ` to `oe`, `þ` to `th`, `ı` to `i`; `Ð` and `ð` become `Đ` and `đ`.
  - Compatibility forms keep their meaning: `ǆ` to `dž`, `ﬁ` to `fi`, `²` to `2`, `№` to `No`, full-width letters and digits to plain ones.
  - A backslash becomes `/` and `×` becomes `x`; the accent and prime signs `´ ‹ › ′ ʹ ʻ ʼ` become `'`, `″` becomes `"`, the fraction and division slashes `⁄ ∕` become `/`. All of them used to be dropped.
  - VT, FF, NEL, U+2028 and U+2029 are line breaks; they used to be removed, which joined two words.
- A digraph that stands for a capital letter is written in capitals inside a word in capitals: `toLatin('ЉУБИЦА')` and `sanitizeText('ЉУБИЦА')` give `LJUBICA`, not `LjUBICA`. `Љубица` is still `Ljubica`.
- `validatePayload` follows the NBS validator more closely. It accepts the quotes `“ ” ‘ ’ „`, which are in the NBS table of special characters, and a lone CR as a line break in N and P. It rejects a model 97 reference written with dashes or lower-case letters (`reference.invalid`); the builders never produce one.
- `parseIpsString` and `validatePayload` upper-case tag names for a-z only: `ſ:` is not read as tag `S` and `ı:` is not read as tag `I`. `ibanToAccount` does the same with the country code.
- `normalizeAccount`, `isAccountValid`, `accountToIban`, `ibanToAccount` and `describeModel97` return `null` or `false` for a value that is not a string instead of throwing a `TypeError`.

### Migrating from 0.2.0

- No call has to change. Payloads for text in Serbian Latin or Serbian Cyrillic with ordinary punctuation are the same as before, with these exceptions: a word in capitals with Љ, Њ or Џ (`LJ`, `NJ`, `DŽ`), a backslash (now `/`), `×` (now `x`), the signs `´ ‹ › ′ ʹ ʻ ʼ` (now `'`), `″` (now `"`), `⁄ ∕` (now `/`) and the line breaks VT, FF, NEL, U+2028, U+2029. All of them used to be dropped.
- Payloads for other text differ: they now hold the transliterated letters. Regenerate stored payloads and snapshot tests.
- Transliterated text is longer (`Щ` is `Šč`, `Ю` is `Ju`, `ß` is `ss`), and the limits count the text as written. Input that passed while it was losing letters can now report `payee.tooLong`, `payer.tooLong` or `purpose.tooLong`.
- To show a warning when the QR code differs from what was typed, call `inspectText` on the payee, the payer and the purpose (`{ singleLine: true }` for the purpose) and check `approximated` and `dropped`.

### Documented

- Model 11 and every model other than 97 have no control number check: no regulation defines one, and the NBS validator accepts any reference under them.
- The library does not limit the size of the whole payload.

## 0.2.0

Hardening release. Several changes make the library stricter and can break callers that relied on the lenient behaviour.

### Added

- `validatePayload(payload)`: strict check of a raw payload string, matching what the NBS validator rejects: duplicate, unknown and lower-case tags, empty segments (a trailing `|`), Cyrillic and control characters in N, P and S, a line break in S, R that is not 18 digits, I without a decimal comma, tags the kind does not carry. Never throws. New `IpsError` codes: `payload.*`, `tag.*` (including `tag.empty` for a tag with no value), `version.invalid`, `charset.invalid`, `payee.invalidChars`, `payer.invalidChars`, `purpose.invalidChars`, `purpose.multiline`.
- `SECURITY.md`, Dependabot, and a publish workflow with npm provenance (trusted publishing).

### Changed (potentially breaking)

- Amounts with more than 2 decimals in their decimal representation (`1.005`, `0.001`, `0.1 + 0.2`) are rejected: `validateIps` and `createIpsString` report `amount.invalid`, `buildIpsString` throws `RangeError`. They used to be rounded. `formatIpsAmount` still rounds. Amounts of `10.5`, `10.50` and `0.01` are unchanged.
- `buildIpsString` (and so `createIpsString`) throws `RangeError` when `paymentCode`, `merchantCategory`, `oneTimeCode`, `payerReference`, `payeeReference`, `posReference`, `model`, `reference` or `kind` is not a string or contains `|`, a line break (CR, LF, U+2028, U+2029) or a control character. It used to write the value as is, which let a caller add tags to the payload. `options.newline` other than `\n` or `\r\n` throws too.
- `validateIps` and `createIpsString` reject a non-string or empty `kind` with `kind.invalid`; they used to treat it as `PR`. A missing `kind` still means `PR`. `validateIps(null)` returns `['kind.invalid']` instead of throwing.
- `model97Control` throws `RangeError` unless the body (after removing dashes and spaces) is digits and Latin letters; it used to return wrong control digits for other characters. Model 97 references are upper-cased for a-z only, so `ß`, `ſ` and `ı` are reported as `reference.invalid` instead of turning into other letters.
- `validateIps` reports a value that is set but not a string (for example `reference: 12345`) with the field's error code, so `createIpsString` throws `IpsValidationError` for it. `createIpsString` and `buildIpsString` read the input once.
- `sanitizeText` normalises to NFC first (`S` + combining caron gives `Š`, not `S`).
- `parseIpsString` on a non-string returns no tags and `K`, `V`, `C`, `I` in `formatErrors` instead of throwing a `TypeError`. `isModel97Valid` returns `false` for a non-string.
- Node 20 or newer (`engines`); Node 18 is no longer tested.
- Dev dependencies updated (vitest 4, esbuild); `npm audit` is clean.

## 0.1.0

Initial release.

- `buildIpsString`, `createIpsString`, `validateIps`, `isValidIps`, `parseIpsString` for K:PR, PT, PK and EK payloads.
- Account helpers: `normalizeAccount`, `formatAccount`, `isAccountValid`, `accountToIban`, `ibanToAccount`.
- Reference helpers: `isModel97Valid`, `model97Control`, `normalizeReference`, `describeModel97`.
- `formatIpsAmount` with decimal (not binary float) rounding.
- `sanitizeText`, `toLatin` and `LIMITS`.
