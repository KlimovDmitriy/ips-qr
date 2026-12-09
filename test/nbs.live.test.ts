import { describe, expect, it } from 'vitest'
import { buildIpsString, createIpsString, type IpsInput, type IpsPayeeInput } from '../src'

// Opt-in: posts generated payloads to the official NBS validator.
//   npm run test:nbs
// Response shape: { s: { code, desc }, t: <payload>, n: <parsed tags>, e?: <error messages> }, code 0 = OK.
const URL = 'https://nbs.rs/QRcode/api/qr/v1/validate'

interface NbsResponse {
  s: { code: number, desc: string }
  e?: string[]
}

// The service resets connections now and then: retry a few times and pause between calls.
async function validate(payload: string): Promise<NbsResponse> {
  let lastError: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 300 * attempt + 100))
    try {
      const res = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: payload,
      })
      expect(res.ok, `HTTP ${res.status}`).toBe(true)
      return await res.json() as NbsResponse
    }
    catch (e) {
      lastError = e
    }
  }
  throw lastError
}

const base: IpsPayeeInput = {
  account: '845-0000000404849-87',
  payee: 'JP EPS BEOGRAD\nBALKANSKA 13',
  amount: 3596.13,
  payer: 'MRĐO MAČKATOVIĆ\nŽUPSKA 13\nBEOGRAD 6',
  paymentCode: '189',
  purpose: 'UPLATA PO RAČUNU ZA EL. ENERGIJU',
  model: '97',
  reference: '163220000111111111000',
}

const valid: [string, IpsInput][] = [
  ['NBS example', base],
  ['minimal', { account: '845000000040484987', payee: 'X', amount: 10, paymentCode: '289' }],
  ['amount 0', { ...base, amount: 0 }],
  ['maximum amount', { ...base, amount: 999999999999.99 }],
  ['rounded amount', { ...base, amount: 1.005 }],
  ['Cyrillic in N, P and S', { ...base, payee: 'ЈП ЕПС Београд', payer: 'Ђорђе Џајић', purpose: 'Уплата' }],
  ['typographic punctuation', { ...base, payee: 'Kirija – “oktobar”', purpose: 'A — B 10€' }],
  ['model 97 with letters', { ...base, reference: '54-567812f48k012' }],
  ['model 00 with dashes', { ...base, model: '00', reference: '0014-1234-12' }],
  ['three lines of N', { ...base, payee: 'Čigra doo\nKnez Mihailova 5\nLeskovac' }],
  ['70 character payee', { ...base, payee: 'a'.repeat(70) }],
  ['35 character purpose', { ...base, purpose: 'a'.repeat(35) }],
]

describe.skipIf(!process.env.NBS_LIVE)('NBS validator (live)', () => {
  it.each(valid)('accepts %s', async (_name, input) => {
    const payload = createIpsString(input)
    const r = await validate(payload)
    expect(r.s, JSON.stringify(r)).toMatchObject({ code: 0 })
  })

  const merchant: IpsPayeeInput = {
    kind: 'PT',
    account: '845000000040484987',
    payee: 'Kafic Mir Beograd',
    amount: 450,
    paymentCode: '221',
    merchantCategory: '5812',
    posReference: 'TERM000126123000001',
  }

  it.each<[string, IpsInput]>([
    ['PT with RP', merchant],
    ['PT with RO', { ...merchant, posReference: undefined, model: '00', reference: '123' }],
    ['EK with RP', { ...merchant, kind: 'EK' }],
    ['PR with RL', { ...base, model: '', reference: '', payeeReference: 'Invoice42' }],
  ])('accepts %s', async (_name, input) => {
    const r = await validate(createIpsString(input))
    expect(r.s, JSON.stringify(r)).toMatchObject({ code: 0 })
  })

  // K:PK is not supported by the validator (code 622), so it is not covered here.

  it('rejects what the library flags as invalid (the validator is really checking)', async () => {
    const r = await validate(buildIpsString({ ...base, account: '845000000040484988' }))
    expect(r.s.code).not.toBe(0)
  })
})
