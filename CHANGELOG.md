# Changelog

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
