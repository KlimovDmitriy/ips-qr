# Changelog

## 0.1.0

Initial release.

- `buildIpsString`, `createIpsString`, `validateIps`, `isValidIps`, `parseIpsString` for K:PR, PT, PK and EK payloads.
- Account helpers: `normalizeAccount`, `formatAccount`, `isAccountValid`, `accountToIban`, `ibanToAccount`.
- Reference helpers: `isModel97Valid`, `model97Control`, `normalizeReference`, `describeModel97`.
- `formatIpsAmount` with decimal (not binary float) rounding.
- `sanitizeText`, `toLatin` and `LIMITS`.
