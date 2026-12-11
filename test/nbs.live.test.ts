import { describe, expect, it } from 'vitest'
import { buildIpsString, createIpsString, validatePayload, type IpsInput, type IpsPayeeInput } from '../src'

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
  ['amount with paras', { ...base, amount: 10.5 }],
  ['Cyrillic in N, P and S', { ...base, payee: 'ЈП ЕПС Београд', payer: 'Ђорђе Џајић', purpose: 'Уплата' }],
  ['typographic punctuation', { ...base, payee: 'Kirija – “oktobar”', purpose: 'A — B 10€' }],
  ['Russian Cyrillic', { ...base, payee: 'Юлия Яковлева', payer: 'Щербаков Ёжик\nподъезд 3', purpose: 'Оплата за ёлку' }],
  ['Ukrainian, Bulgarian and Macedonian Cyrillic', { ...base, payee: 'Київ Їжак Євген', payer: 'Димитър Ѓорѓе Ќирил', purpose: 'Қазақстан' }],
  ['Latin letters of other languages', { ...base, payee: 'Paweł Świątek, Łódź', payer: 'Jörg Müller\nStraße 5', purpose: 'Æsir Þór İstanbul Ðorðe' }],
  ['compatibility forms and a backslash', { ...base, payee: 'ǆ ﬁ m² № 5 ½', payer: 'Bulevar 12\\4', purpose: '2×3 x\u030c 日本 §' }],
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

// Payloads validatePayload rejects must be rejected by the validator too, or the strict check is stricter than NBS.
describe.skipIf(!process.env.NBS_LIVE)('validatePayload against the NBS validator (live)', () => {
  const ok = 'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS|I:RSD10,00|SF:189'
  it.each<[string, string]>([
    ['duplicate R', ok.replace('|N:', '|R:160000000000000000|N:')],
    ['unknown tag', `${ok}|X:1`],
    ['lower-case tag', ok.replace('|N:', '|n:')],
    ['trailing |', `${ok}|`],
    ['amount without comma', ok.replace('RSD10,00', 'RSD10')],
    ['Cyrillic in N', ok.replace('JP EPS', 'ЈП ЕПС')],
    ['line break in S', `${ok}|S:one\r\ntwo`],
    ['dashes in R', ok.replace('845000000040484987', '845-0000000404849-87')],
    ['empty P', ok.replace('|SF', '|P:|SF')],
    ['empty S', `${ok}|S:`],
    ['empty M', `${ok}|M:`],
    ['empty RO', `${ok}|RO:`],
    ['RO with only a model', `${ok}|RO:00`],
    ['trailing CRLF', `${ok}\r\n`],
    ['ö in N', ok.replace('JP EPS', 'Jörg')],
    ['ł in P', ok.replace('|SF', '|P:Paweł|SF')],
    ['backslash in S', `${ok}|S:a\\b`],
    ['dash in a model 97 reference', `${ok}|RO:9716-3220000111111111000`],
    ['lower-case letters in a model 97 reference', `${ok}|RO:9754567812f48k012`],
  ])('rejects %s', async (_name, payload) => {
    expect(validatePayload(payload).length).toBeGreaterThan(0)
    const r = await validate(payload)
    expect(r.s.code, JSON.stringify(r)).not.toBe(0)
  })

  it.each<[string, string]>([
    ['empty lines in N', ok.replace('JP EPS', 'JP EPS\r\n\r\nBALKANSKA')],
    ['double space in N', ok.replace('JP EPS', 'JP  EPS')],
    ['lone LF in N', ok.replace('JP EPS', 'JP EPS\nX')],
    ['lone CR in N', ok.replace('JP EPS', 'JP EPS\rX')],
    ['typographic quotes of the NBS table', `${ok}|S:“a” ‘b’ „c”`],
    ['model 11 reference, which nobody checks', `${ok}|RO:11ab-12-34`],
    ['model 97 reference with capital letters', `${ok}|RO:9754567812F48K012`],
  ])('accepts %s, like validatePayload', async (_name, payload) => {
    expect(validatePayload(payload)).toEqual([])
    const r = await validate(payload)
    expect(r.s, JSON.stringify(r)).toMatchObject({ code: 0 })
  })

  it('accepts the payload that passes validatePayload', async () => {
    expect(validatePayload(ok)).toEqual([])
    const r = await validate(ok)
    expect(r.s, JSON.stringify(r)).toMatchObject({ code: 0 })
  })
})
