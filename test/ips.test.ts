import { describe, expect, it } from 'vitest'
import {
  IpsValidationError,
  buildIpsString,
  createIpsString,
  isValidIps,
  parseIpsString,
  validateIps,
  type IpsPayeeInput,
  type IpsPayerInput,
} from '../src'

// Example from the NBS IPS QR recommendations.
const nbsExample: IpsPayeeInput = {
  account: '845-0000000404849-87',
  payee: 'JP EPS BEOGRAD\nBALKANSKA 13',
  amount: 3596.13,
  payer: 'MRĐO MAČKATOVIĆ\nŽUPSKA 13\nBEOGRAD 6',
  paymentCode: '189',
  purpose: 'UPLATA PO RAČUNU ZA EL. ENERGIJU',
  model: '97',
  reference: '163220000111111111000',
}

const pt: IpsPayeeInput = {
  kind: 'PT',
  account: '845000000040484987',
  payee: 'Kafic Mir Beograd',
  amount: 450,
  paymentCode: '221',
  merchantCategory: '5812',
  posReference: 'TERM000126123000001',
}

const pk: IpsPayerInput = {
  kind: 'PK',
  payerAccount: '260-0056010016113-79',
  amount: 100,
  oneTimeCode: 'AB12345',
  payerReference: 'REF12345',
}

describe('buildIpsString', () => {
  it('matches the NBS example', () => {
    expect(validateIps(nbsExample)).toEqual([])
    expect(buildIpsString(nbsExample)).toBe(
      'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD\r\nBALKANSKA 13|I:RSD3596,13'
      + '|P:MRĐO MAČKATOVIĆ\r\nŽUPSKA 13\r\nBEOGRAD 6|SF:189|S:UPLATA PO RAČUNU ZA EL. ENERGIJU'
      + '|RO:97163220000111111111000',
    )
  })

  it('omits optional tags and defaults the model to 00', () => {
    const s = buildIpsString({ account: '160-0000000000000-00', payee: 'X', amount: 10, paymentCode: '289', reference: '123-45' })
    expect(s).toBe('K:PR|V:01|C:1|R:160000000000000000|N:X|I:RSD10,00|SF:289|RO:00123-45')
  })

  it('has no trailing delimiter, whitespace or empty optional tags', () => {
    const s = buildIpsString({ account: '845000000040484987', payee: 'X', amount: 1, paymentCode: '289', payer: '  ', purpose: '', reference: '' })
    expect(s).toBe('K:PR|V:01|C:1|R:845000000040484987|N:X|I:RSD1,00|SF:289')
  })

  it('writes the amount with decimal rounding', () => {
    expect(buildIpsString({ ...nbsExample, amount: 1.005 })).toContain('|I:RSD1,01|')
    expect(buildIpsString({ ...nbsExample, amount: 0.1 + 0.2 })).toContain('|I:RSD0,30|')
  })

  it('can use plain \\n inside N and P', () => {
    const s = buildIpsString(nbsExample, { newline: '\n' })
    expect(s).toContain('N:JP EPS BEOGRAD\nBALKANSKA 13|')
    expect(s).not.toContain('\r')
  })

  it('builds PT with M before RO and RP', () => {
    expect(buildIpsString({ ...pt, posReference: undefined, model: '00', reference: '123' }))
      .toBe('K:PT|V:01|C:1|R:845000000040484987|N:Kafic Mir Beograd|I:RSD450,00|SF:221|M:5812|RO:00123')
  })

  it('builds PT with the POS reference', () => {
    expect(validateIps(pt)).toEqual([])
    expect(buildIpsString(pt)).toBe(
      'K:PT|V:01|C:1|R:845000000040484987|N:Kafic Mir Beograd|I:RSD450,00|SF:221|M:5812|RP:TERM000126123000001',
    )
  })

  it('builds EK', () => {
    expect(buildIpsString({ ...pt, kind: 'EK' })).toMatch(/^K:EK\|V:01\|C:1\|/)
  })

  it('builds PR with RL', () => {
    const s = buildIpsString({ ...nbsExample, model: '', reference: '', payeeReference: 'Invoice42' })
    expect(s.endsWith('|S:UPLATA PO RAČUNU ZA EL. ENERGIJU|RL:Invoice42')).toBe(true)
  })

  it('builds PK with the payer account, without R, N, SF', () => {
    expect(validateIps(pk)).toEqual([])
    expect(buildIpsString(pk)).toBe('K:PK|V:01|C:1|I:RSD100,00|O:260005601001611379|JS:AB12345|RK:REF12345')
    expect(buildIpsString({ kind: 'PK', payerAccount: '260005601001611379' })).toBe('K:PK|V:01|C:1|O:260005601001611379')
  })
})

describe('Cyrillic input', () => {
  it('is transliterated to Latin in the payload', () => {
    const s = buildIpsString({ ...nbsExample, payee: 'ЈП ЕПС Београд', payer: 'Ђорђе Џајић', purpose: 'Уплата' })
    expect(s).toContain('N:JP EPS Beograd|')
    expect(s).toContain('P:Đorđe Džajić|')
    expect(s).toContain('S:Uplata|')
  })
})

describe('characters outside the NBS set', () => {
  const tag = (name: string, field: 'payee' | 'purpose' | 'payer', text: string) =>
    buildIpsString({ ...nbsExample, [field]: text }).split('|').find(t => t.startsWith(`${name}:`))

  it('replaces dashes, quotes and euro', () => {
    expect(tag('N', 'payee', 'Kirija – oktobar')).toBe('N:Kirija - oktobar')
    expect(tag('S', 'purpose', '“Brod” 10€')).toBe('S:"Brod" 10EUR')
  })

  it('strips "|" so it cannot inject a tag', () => {
    expect(tag('N', 'payee', 'A|SF:999|B')).toBe('N:A SF:999 B')
    expect(buildIpsString({ ...nbsExample, purpose: 'x|RO:00' }).split('|')).toHaveLength(10)
  })

  it('drops other characters', () => {
    expect(tag('P', 'payer', 'A\u{1F600}B')).toBe('P:AB')
  })

  it('validates the cleaned text', () => {
    // 35 characters once the en dash became a hyphen, nothing is lost
    const purpose = `${'a'.repeat(17)} – ${'b'.repeat(15)}`
    expect(validateIps({ ...nbsExample, purpose })).toEqual([])
    expect(buildIpsString({ ...nbsExample, purpose })).toContain(`S:${'a'.repeat(17)} - ${'b'.repeat(15)}|`)
  })
})

describe('validateIps', () => {
  it('reports every broken field', () => {
    expect(validateIps({ account: '1', payee: '', amount: -1, paymentCode: '389', model: '97', reference: '11123' }))
      .toEqual(['account.invalid', 'payee.required', 'amount.invalid', 'paymentCode.invalid', 'reference.checksum'])
  })

  it('reports a bad account checksum', () => {
    expect(validateIps({ ...nbsExample, account: '845000000040484988' })).toEqual(['account.checksum'])
  })

  it('does not throw on missing fields in plain JavaScript', () => {
    expect(validateIps({} as IpsPayeeInput)).toEqual(['account.invalid', 'payee.required', 'amount.invalid', 'paymentCode.invalid'])
  })

  it('applies the payment code rule: 3 digits starting with 1 or 2', () => {
    for (const ok of ['189', '289', '121', '222', '100', '299']) {
      expect(validateIps({ ...nbsExample, paymentCode: ok }), ok).toEqual([])
    }
    for (const bad of ['', '89', '1890', '389', '089', '18a', ' 189', '1 89']) {
      expect(validateIps({ ...nbsExample, paymentCode: bad }), bad).toEqual(['paymentCode.invalid'])
    }
  })

  it('limits payee and payer to 70 characters', () => {
    expect(validateIps({ ...nbsExample, payee: 'a'.repeat(70) })).toEqual([])
    expect(validateIps({ ...nbsExample, payee: 'a'.repeat(71) })).toEqual(['payee.tooLong'])
    expect(validateIps({ ...nbsExample, payer: 'a'.repeat(71) })).toEqual(['payer.tooLong'])
  })

  it('allows 3 lines of payee and payer, not 4', () => {
    expect(validateIps({ ...nbsExample, payee: 'a\nb\nc' })).toEqual([])
    expect(validateIps({ ...nbsExample, payee: 'a\nb\nc\nd' })).toEqual(['payee.tooManyLines'])
    expect(validateIps({ ...nbsExample, payer: 'a\nb\nc\nd' })).toEqual(['payer.tooManyLines'])
  })

  it('limits the purpose to 35 characters and measures it as one line', () => {
    expect(validateIps({ ...nbsExample, purpose: 'a'.repeat(35) })).toEqual([])
    expect(validateIps({ ...nbsExample, purpose: 'a'.repeat(36) })).toEqual(['purpose.tooLong'])
    // 17 + space + 17 = 35 once the two lines are joined; counted with \r\n it would be 36
    const two = (a: number) => `${'a'.repeat(a)}\n${'b'.repeat(17)}`
    expect(validateIps({ ...nbsExample, purpose: two(17) })).toEqual([])
    expect(buildIpsString({ ...nbsExample, purpose: two(17) })).toContain(`S:${'a'.repeat(17)} ${'b'.repeat(17)}|`)
    expect(validateIps({ ...nbsExample, purpose: two(18) })).toEqual(['purpose.tooLong'])
  })

  it('limits the reference to 23 characters and checks its characters', () => {
    expect(validateIps({ ...nbsExample, model: '00', reference: '1'.repeat(23) })).toEqual([])
    expect(validateIps({ ...nbsExample, model: '00', reference: '1'.repeat(24) })).toEqual(['reference.tooLong'])
    expect(validateIps({ ...nbsExample, model: '00', reference: '12/34' })).toEqual(['reference.invalid'])
    expect(validateIps({ ...nbsExample, model: '9', reference: '1234' })).toEqual(['model.invalid'])
  })

  it('upper-cases a model 97 reference for the QR and validates it', () => {
    const input = { account: '845000000040484987', payee: 'X', amount: 10, paymentCode: '289', model: '97', reference: '81-ab12' }
    expect(validateIps(input)).toEqual([])
    expect(buildIpsString(input)).toContain('|RO:9781AB12')
    expect(validateIps({ ...input, reference: '80AB12' })).toEqual(['reference.checksum'])
  })

  it('allows amount 0, rejects negative, non-finite and >= 1e12', () => {
    expect(validateIps({ ...nbsExample, amount: 0 })).toEqual([])
    expect(validateIps({ ...nbsExample, amount: 999999999999.99 })).toEqual([])
    expect(validateIps({ ...nbsExample, amount: 1e12 })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: 999999999999.999 })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: -0.01 })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: -0.001 })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: Number.NaN })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: Number.POSITIVE_INFINITY })).toEqual(['amount.invalid'])
    expect(validateIps({ ...nbsExample, amount: '10' as unknown as number })).toEqual(['amount.invalid'])
  })

  it('writes amount 0 as I:RSD0,00 and reads it back as valid', () => {
    const payload = buildIpsString({ ...nbsExample, amount: 0 })
    expect(payload).toContain('|I:RSD0,00|')
    const parsed = parseIpsString(payload)
    expect(parsed.formatErrors).toEqual([])
    expect(parsed.input).toMatchObject({ amount: 0 })
    expect(validateIps(parsed.input)).toEqual([])
    for (const tag of ['I:RSD0,00', 'I:RSD0']) {
      const p = parseIpsString(`K:PR|V:01|C:1|R:845000000040484987|N:X|${tag}|SF:189`)
      expect(p.formatErrors).toEqual([])
      expect(validateIps(p.input)).toEqual([])
    }
  })

  it('rejects an unknown kind', () => {
    expect(validateIps({ ...nbsExample, kind: 'XX' as 'PR' })).toEqual(['kind.invalid'])
  })

  describe('PT and EK', () => {
    it('require the MCC and a non-zero amount', () => {
      expect(validateIps({ ...pt, merchantCategory: undefined })).toEqual(['merchantCategory.invalid'])
      expect(validateIps({ ...pt, kind: 'EK', amount: 0 })).toEqual(['amount.invalid'])
      expect(validateIps({ ...pt, posReference: undefined })).toEqual([])
    })

    it('check the MCC and POS reference formats', () => {
      expect(validateIps({ ...pt, merchantCategory: '581' })).toEqual(['merchantCategory.invalid'])
      expect(validateIps({ ...pt, merchantCategory: '58a2' })).toEqual(['merchantCategory.invalid'])
      expect(validateIps({ ...pt, posReference: 'TERM00012612300000' })).toEqual(['posReference.invalid'])
      expect(validateIps({ ...pt, posReference: 'TERM00012612300000-1' })).toEqual(['posReference.invalid'])
    })

    it('do not take the payer or RL', () => {
      expect(validateIps({ ...pt, payer: 'Pera' })).toEqual(['payer.notAllowed'])
      expect(validateIps({ ...pt, posReference: undefined, payeeReference: 'abc' })).toEqual(['payeeReference.notAllowed'])
    })
  })

  describe('PR optional tags', () => {
    it('take RL (letters and digits, up to 140), not M or RP', () => {
      const rl = { ...nbsExample, model: '', reference: '' }
      expect(validateIps({ ...rl, payeeReference: 'x'.repeat(140) })).toEqual([])
      expect(validateIps({ ...rl, payeeReference: 'x'.repeat(141) })).toEqual(['payeeReference.tooLong'])
      expect(validateIps({ ...rl, payeeReference: 'free text' })).toEqual(['payeeReference.invalid'])
      expect(validateIps({ ...nbsExample, merchantCategory: '5812' })).toEqual(['merchantCategory.notAllowed'])
      expect(validateIps({ ...nbsExample, posReference: 'TERM000126123000001' }).sort()).toEqual(['posReference.notAllowed', 'reference.exclusive'])
    })

    it('RO, RL and RP exclude each other', () => {
      expect(validateIps({ ...nbsExample, payeeReference: 'abc' })).toEqual(['reference.exclusive'])
      expect(validateIps({ ...pt, model: '00', reference: '123' })).toEqual(['reference.exclusive'])
    })
  })

  describe('PK', () => {
    it('checks the payer account, one-time code and reference', () => {
      expect(validateIps({ ...pk, payerAccount: '1' })).toEqual(['payerAccount.invalid'])
      expect(validateIps({ ...pk, payerAccount: '260005601001611378' })).toEqual(['payerAccount.checksum'])
      expect(validateIps({ ...pk, oneTimeCode: '1234' })).toEqual(['oneTimeCode.invalid'])
      expect(validateIps({ ...pk, oneTimeCode: '12345678901' })).toEqual(['oneTimeCode.invalid'])
      expect(validateIps({ ...pk, payerReference: '123456789' })).toEqual(['payerReference.invalid'])
      expect(validateIps({ ...pk, amount: 0 })).toEqual(['amount.invalid'])
      expect(validateIps({ kind: 'PK', payerAccount: '260005601001611379' })).toEqual([])
    })
  })
})

describe('isValidIps and createIpsString', () => {
  it('isValidIps is the boolean form of validateIps', () => {
    expect(isValidIps(nbsExample)).toBe(true)
    expect(isValidIps({ ...nbsExample, paymentCode: '389' })).toBe(false)
  })

  it('createIpsString builds valid input', () => {
    expect(createIpsString(nbsExample)).toBe(buildIpsString(nbsExample))
    expect(createIpsString(nbsExample, { newline: '\n' })).toContain('JP EPS BEOGRAD\nBALKANSKA 13')
  })

  it('createIpsString throws IpsValidationError with .errors', () => {
    const bad = { ...nbsExample, account: '845000000040484988', paymentCode: '389' }
    expect(() => createIpsString(bad)).toThrow(IpsValidationError)
    try {
      createIpsString(bad)
      expect.unreachable()
    }
    catch (e) {
      expect(e).toBeInstanceOf(Error)
      expect((e as IpsValidationError).errors).toEqual(['account.checksum', 'paymentCode.invalid'])
      expect((e as Error).message).toContain('account.checksum')
      expect((e as Error).name).toBe('IpsValidationError')
    }
  })
})

describe('parseIpsString', () => {
  it('round-trips the NBS example', () => {
    const parsed = parseIpsString(buildIpsString(nbsExample))
    expect(parsed.formatErrors).toEqual([])
    expect(parsed.input).toEqual({ ...nbsExample, kind: 'PR', account: '845000000040484987' })
    expect(parsed.tags.map(([t]) => t)).toEqual(['K', 'V', 'C', 'R', 'N', 'I', 'P', 'SF', 'S', 'RO'])
  })

  it('round-trips PT', () => {
    const parsed = parseIpsString(buildIpsString(pt))
    expect(parsed.formatErrors).toEqual([])
    expect(parsed.input).toMatchObject({ kind: 'PT', merchantCategory: '5812', posReference: 'TERM000126123000001' })
    expect(validateIps(parsed.input)).toEqual([])
  })

  it('round-trips PK', () => {
    const parsed = parseIpsString(buildIpsString(pk))
    expect(parsed.formatErrors).toEqual([])
    expect(parsed.input).toMatchObject({ kind: 'PK', payerAccount: '260005601001611379', amount: 100, oneTimeCode: 'AB12345', payerReference: 'REF12345' })
    expect(validateIps(parsed.input)).toEqual([])
    expect(parseIpsString('K:PK|V:01|C:1|O:260005601001611379').formatErrors).toEqual([])
  })

  it('reads the NBS example from the spec', () => {
    const p = parseIpsString('K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD|I:RSD3702,65|SF:289|S:UPLATA PO RAČUNU ZA EL. ENERGIJU|RO:97163220000111111111000')
    expect(p.formatErrors).toEqual([])
    expect(p.input).toMatchObject({ amount: 3702.65, model: '97', reference: '163220000111111111000' })
    expect(validateIps(p.input)).toEqual([])
  })

  it('flags a broken header and amount', () => {
    expect(parseIpsString('K:XX|V:02|C:1|R:1|I:EUR5').formatErrors).toEqual(['K', 'V', 'I'])
    expect(parseIpsString('K:PR|V:01|C:1|R:1|N:X|SF:189').formatErrors).toEqual(['I'])
  })

  it('accepts the amount notations of the spec', () => {
    for (const [tag, amount] of [['RSD1025,', 1025], ['RSD1025,1', 1025.1], ['RSD1025,12', 1025.12], ['RSD0,01', 0.01]] as const) {
      const p = parseIpsString(`K:PR|V:01|C:1|R:845000000040484987|N:X|I:${tag}|SF:189`)
      expect(p.formatErrors, tag).toEqual([])
      expect(p.input).toMatchObject({ amount })
    }
    expect(parseIpsString('K:PR|V:01|C:1|N:X|I:RSD,01|SF:189').formatErrors).toEqual(['I'])
  })

  it('separates lines of N and P with \\n', () => {
    const p = parseIpsString('K:PR|V:01|C:1|N:A\r\nB|I:RSD1,00|SF:189')
    expect(p.input).toMatchObject({ payee: 'A\nB' })
  })
})
