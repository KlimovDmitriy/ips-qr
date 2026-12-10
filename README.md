# ips-qr

[![CI](https://github.com/KlimovDmitriy/ips-qr/actions/workflows/ci.yml/badge.svg)](https://github.com/KlimovDmitriy/ips-qr/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/ips-qr)](https://www.npmjs.com/package/ips-qr)
[![license](https://img.shields.io/npm/l/ips-qr)](LICENSE)

Build, validate and parse the **NBS IPS QR** payload: the QR code on Serbian payment slips (uplatnica) and invoices that banking apps scan to fill in a payment.

- Zero runtime dependencies, TypeScript types included, ESM and CommonJS, Node 20+ and browsers.
- Rules follow the [NBS specification](https://ips.nbs.rs/PDF/pdfPreporukeValidacija.pdf) and were checked against the official validator (see [Tests](#tests)).
- Returns the payload as a string. Render it with any QR library.

It is the code behind the free generator at **https://uplatnica.minitoolbox.app**.

## Install

```sh
npm install ips-qr
```

## Quick start

```ts
import { createIpsString } from 'ips-qr'

const payload = createIpsString({
  account: '845-0000000404849-87', // any notation, or 18 digits
  payee: 'JP EPS BEOGRAD\nBALKANSKA 13',
  amount: 3596.13, // RSD; 0 lets the payer enter the amount
  payer: 'Petar Petrović\nNjegoševa 5\n11000 Beograd', // optional
  paymentCode: '189',
  purpose: 'Uplata po računu za el. energiju', // optional, max 35 chars
  model: '97', // optional
  reference: '163220000111111111000', // optional (poziv na broj)
})
// K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD
// BALKANSKA 13|I:RSD3596,13|P:...|SF:189|S:...|RO:97163220000111111111000
```

Render it with any QR library. Use error correction level `L`, as NBS does:

```ts
import QRCode from 'qrcode'

const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'L' })
```

`createIpsString` validates first and throws `IpsValidationError` (with `.errors`) on bad input. `buildIpsString` skips the field rules, but it still throws `RangeError` for input that would corrupt the payload: a non-text field (`paymentCode`, `reference`, `model`, `kind`, `merchantCategory`, `payeeReference`, `posReference`, `oneTimeCode`, `payerReference`) that is not a string or holds `|`, a line break (CR, LF, U+2028, U+2029) or a control character, an amount with more than 2 decimals, and a `newline` option other than `\n` or `\r\n`.

## Validation

```ts
import { validateIps, isValidIps } from 'ips-qr'

validateIps({ account: '845000000040484988', payee: '', amount: -1, paymentCode: '389' })
// ['account.checksum', 'payee.required', 'amount.invalid', 'paymentCode.invalid']

isValidIps(input) // boolean
```

`validateIps` returns every problem as a stable string code (type `IpsError`), so you can map them to translations.

| Code | Meaning |
| --- | --- |
| `kind.invalid` | `kind` is not `PR`, `PT`, `PK` or `EK` (a missing `kind` means `PR`; a non-string or empty one is invalid) |
| `account.invalid` | payee account is not in a readable notation |
| `account.checksum` | payee account fails its mod 97 control number |
| `payee.required` | payee name is empty |
| `payee.tooLong` | payee longer than 70 characters |
| `payee.tooManyLines` | payee has more than 3 lines |
| `payer.tooLong` / `payer.tooManyLines` | same limits for the payer |
| `payer.notAllowed` | payer given for PT or EK |
| `amount.invalid` | not a finite number, negative, 1e12 and above, or more than 2 decimals (`1.005`, `0.1 + 0.2`); PT, PK, EK also need at least 0.01 |
| `paymentCode.invalid` | not 3 digits starting with 1 or 2 |
| `purpose.tooLong` | purpose longer than 35 characters (counted after cleaning, as one line) |
| `model.invalid` | model is not 2 digits |
| `reference.tooLong` | reference longer than 23 characters |
| `reference.invalid` | reference has characters other than letters, digits, dash |
| `reference.checksum` | model 97 control number is wrong |
| `reference.exclusive` | more than one of `reference` (RO), `payeeReference` (RL), `posReference` (RP) |
| `merchantCategory.invalid` | PT/EK: MCC is not 4 digits |
| `merchantCategory.notAllowed` | MCC given for PR |
| `posReference.invalid` / `posReference.notAllowed` | RP is not 19 letters and digits / given for PR |
| `payeeReference.invalid` / `.tooLong` / `.notAllowed` | RL is not letters and digits / over 140 / given for PT or EK |
| `payerAccount.invalid` / `payerAccount.checksum` | PK: payer account problems |
| `oneTimeCode.invalid` / `payerReference.invalid` | PK: JS is not 5 to 10 and RK not 5 to 8 letters and digits |

Text fields are measured after cleaning, as they appear in the payload.

`validateIps` checks fields, and checks them leniently: text is cleaned before it is measured, so Cyrillic or stray characters do not count as errors there. To verify a payload you scanned or received, use `validatePayload` below.

### Verifying a payload

```ts
import { validatePayload } from 'ips-qr'

validatePayload('K:PR|V:01|C:1|R:845000000040484987|R:160000000000000000|N:X|I:RSD1,00|SF:289')
// ['tag.duplicate']
validatePayload(payload) // [] when the payload passes
```

`validatePayload(payload: string): IpsError[]` is the strict check of the raw string. Its rules were tested against the official NBS validator on a set of cases (see `npm run test:nbs`); it is not a copy of that validator. Trim scanner output first: a trailing CR/LF or space is an error (`payload.whitespace`), as in NBS. `parseIpsString` followed by `validateIps` reads a payload leniently (it takes the first of two `R:` tags, cleans text, ignores tags it does not know), so it can approve a payload the banking app would refuse. `validatePayload` rejects:

| Code | Meaning (NBS error) |
| --- | --- |
| `payload.invalid` | not a string, or empty; never throws |
| `payload.emptySegment` | empty segment, e.g. a trailing `\|` or `\|\|` (620) |
| `payload.malformed` | segment without `:` |
| `payload.whitespace` | whitespace around the payload |
| `tag.duplicate` | a tag appears twice (605) |
| `tag.empty` | tag with no value, e.g. `S:` or `P:` (602) |
| `tag.unknown` | tag name not in the specification (601) |
| `tag.notUppercase` | tag name not in upper case |
| `tag.notAllowed` | tag the kind does not carry, e.g. `O` on `K:PR` or `R` on `K:PK` |
| `version.invalid` / `charset.invalid` | `V` is not `01` / `C` is not `1` |
| `payee.invalidChars` / `payer.invalidChars` / `purpose.invalidChars` | N, P or S with characters outside the NBS set: Cyrillic, control characters, `\|` |
| `purpose.multiline` | S contains a line break |
| `account.invalid` / `payerAccount.invalid` | R or O is not exactly 18 digits (no dashes, no spaces) |
| `amount.invalid` | I is not `RSD<digits>,<0 to 2 digits>`; `RSD1` without a comma fails |
| `reference.invalid` | RO is not 2 digits followed by at least one letter, digit or dash (`RO:00` alone fails, 608) |

On top of that it runs `validateIps` on the parsed fields, so every code of the table above can appear too. Tag order is not checked.

## Kinds and tags

`kind` sets tag K. The default is `PR`, the printed slip.

| Kind | Where | Tags (in payload order) |
| --- | --- | --- |
| `PR` (default) | printed bill or invoice | K V C R N I P SF S RO RL |
| `PT` | merchant's point of sale, shown by the merchant | K V C R N I SF S M RO RP |
| `EK` | e-commerce | K V C R N I SF S M RO RP |
| `PK` | point of sale, shown by the buyer | K V C I O P S JS RK |

```ts
createIpsString({
  kind: 'PT',
  account: '845000000040484987',
  payee: 'Kafic Mir Beograd',
  amount: 450,
  paymentCode: '221',
  merchantCategory: '5812', // tag M
  posReference: 'TERM000126123000001', // tag RP, 19 letters and digits
})
```

The tag sets above come from the NBS validator, which rejects tags that are not allowed for the kind and treats RO, RL and RP as mutually exclusive. The validator does not cover `K:PK` (it answers "not supported"), so PK follows the table in the NBS annex only.

## Parsing

`parseIpsString` reads what is there and does not judge it. For a payload from outside, pass it to `validatePayload` as well.

```ts
import { parseIpsString, validateIps } from 'ips-qr'

const { tags, input, formatErrors } = parseIpsString(payload)
// tags: [['K', 'PR'], ['V', '01'], ...]
// input: { kind: 'PR', account: '845000000040484987', payee: 'JP EPS BEOGRAD\nBALKANSKA 13', amount: 3596.13, ... }
// formatErrors: [] or tag names with a broken header or amount: 'K', 'V', 'C', 'I'
validateIps(input)
```

A non-string argument does not throw: you get no tags and `['K', 'V', 'C', 'I']` in `formatErrors`.

## Account and IBAN

```ts
import { normalizeAccount, formatAccount, isAccountValid, accountToIban, ibanToAccount } from 'ips-qr'

normalizeAccount('845-404849-87') // '845000000040484987'
formatAccount('845000000040484987') // '845-0000000404849-87'
isAccountValid('845-0000000404849-87') // true (parses and passes mod 97)
accountToIban('260-0056010016113-79') // 'RS35260005601001611379'
ibanToAccount('RS35 2600 0560 1001 6113 79') // '260005601001611379'
```

`accountToIban` and `ibanToAccount` return `null` when the notation is unreadable or a check digit is wrong.

## Reference number, model 97

```ts
import { isModel97Valid, model97Control, normalizeReference, describeModel97 } from 'ips-qr'

model97Control('3220000111111111000') // '16'; throws RangeError unless the body is digits and letters A-Z
isModel97Valid('163220000111111111000') // true
isModel97Valid('54567812F48K012') // true: letters count as A=10 ... Z=35
normalizeReference('97', '81-ab12') // '81AB12': model 97 drops dashes, upper-cases
describeModel97(reference) // structure of ePlati / eUprava references (Pravilnik 14a, 24b, 24a) or null
```

## Amount

`formatIpsAmount(1234.5)` gives `'1234,50'`. Rounding works on the decimal value, not the binary float: `1.005` gives `'1,01'` and `0.1 + 0.2` gives `'0,30'`. Throws `RangeError` for NaN and Infinity. Amounts reach `RSD999999999999,99`.

The builders do not round. An amount counts its decimals in its decimal representation (what `String(amount)` shows): `10.5`, `10.50` and `0.01` are fine, `1.005`, `0.001` and `0.1 + 0.2` (0.30000000000000004) have more than 2 decimals, so `validateIps` reports `amount.invalid` and `buildIpsString` throws `RangeError`. Round money yourself (`Math.round(x * 100) / 100`) before you pass it in.

## Text cleaning

NBS accepts a limited character set, so N, P, S (and RL) go through `sanitizeText` before they reach the payload:

- Cyrillic is transliterated to Latin (`toLatin`: `Ђорђе Џајић` becomes `Đorđe Džajić`).
- Typographic dashes, quotes, ellipsis, the euro sign and unusual spaces become ASCII (`–` to `-`, `“` to `"`, `€` to `EUR`). The validator rejects the en dash, so it is never passed through.
- Text is normalised to NFC first, so `S` + a combining caron becomes `Š`.
- Other accented Latin letters lose their marks (`é` to `e`); `čćžšđ` stay.
- Everything else outside the NBS set is dropped, including `|`, the tag separator.
- Runs of spaces collapse, empty lines go. Lines are joined with `\r\n`, as in the NBS example (`{ newline: '\n' }` changes that); S is a single line.

`LIMITS` exports the field limits (`payee: 70`, `payer: 70`, `purpose: 35`, `reference: 23`, ...).

## Tests

```sh
npm test            # unit tests
npm run test:nbs    # also posts generated payloads to the official NBS validator (needs network)
```

The live suite POSTs payloads as `text/plain` to `https://nbs.rs/QRcode/api/qr/v1/validate`. The reply is `{ s: { code, desc }, t, n, e? }` and `code: 0` means valid.

## Links

- Live demo: https://uplatnica.minitoolbox.app, a free generator of Serbian payment slips built on this code
- NBS recommendations: https://ips.nbs.rs/PDF/pdfPreporukeValidacija.pdf
- NBS validator and generator: https://ips.nbs.rs/sr_lat/qr-validacija-generisanje

## License

MIT
