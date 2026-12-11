import { describe, expect, it } from 'vitest'
import {
  IpsValidationError,
  buildIpsString,
  createIpsString,
  isValidIps,
  parseIpsString,
  validateIps,
  validatePayload,
  type IpsInput,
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

  it('writes the amount with a decimal comma and two decimals', () => {
    expect(buildIpsString({ ...nbsExample, amount: 10.5 })).toContain('|I:RSD10,50|')
    expect(buildIpsString({ ...nbsExample, amount: 10.50 })).toContain('|I:RSD10,50|')
    expect(buildIpsString({ ...nbsExample, amount: 0.01 })).toContain('|I:RSD0,01|')
    expect(buildIpsString({ ...nbsExample, amount: 3 })).toContain('|I:RSD3,00|')
  })

  it('refuses amounts with more than 2 decimals instead of rounding them', () => {
    for (const amount of [1.005, 0.1 + 0.2, 0.001, 0.005, 1e-7, 10.999]) {
      expect(() => buildIpsString({ ...nbsExample, amount }), String(amount)).toThrow(RangeError)
    }
    expect(() => buildIpsString({ ...pk, amount: 1.005 })).toThrow(RangeError)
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

describe('buildIpsString refuses structural injection', () => {
  const fields = ['paymentCode', 'merchantCategory', 'payeeReference', 'posReference', 'model', 'reference'] as const

  it.each(fields)('%s with "|", CR or LF throws', (field) => {
    for (const bad of ['1|S:x', 'a\nb', 'a\rb', '|']) {
      expect(() => buildIpsString({ ...nbsExample, [field]: bad }), `${field}=${JSON.stringify(bad)}`).toThrow(RangeError)
    }
  })

  it('stops the "SF|RO" style tag injection even when no validation ran', () => {
    expect(() => buildIpsString({ ...nbsExample, paymentCode: '189|RO:97000000000000000000000' })).toThrow(RangeError)
    expect(() => buildIpsString({ ...nbsExample, reference: '1\r\nRL:x' })).toThrow(RangeError)
  })

  it('covers the PK fields', () => {
    for (const field of ['oneTimeCode', 'payerReference'] as const) {
      expect(() => buildIpsString({ ...pk, [field]: 'AB12|O:260' })).toThrow(RangeError)
    }
  })

  it('rejects a non-string value instead of stringifying it', () => {
    expect(() => buildIpsString({ ...nbsExample, paymentCode: 189 as unknown as string })).toThrow(RangeError)
    expect(() => buildIpsString({ ...nbsExample, kind: ['PR', 'PT'] as unknown as 'PR' })).toThrow(RangeError)
    expect(() => buildIpsString({ ...nbsExample, kind: { toString: () => 'PR|X:1' } as unknown as 'PR' })).toThrow(RangeError)
  })

  it('rejects "|" in kind', () => {
    expect(() => buildIpsString({ ...nbsExample, kind: 'PR|X:1' as 'PR' })).toThrow(RangeError)
  })

  it('accepts only \\n and \\r\\n as newline', () => {
    expect(() => buildIpsString(nbsExample, { newline: '\r\n' })).not.toThrow()
    expect(() => buildIpsString(nbsExample, { newline: '\n' })).not.toThrow()
    for (const newline of ['|S:x|', '$&', '\r', '', ' ', 1]) {
      expect(() => buildIpsString(nbsExample, { newline: newline as '\n' }), JSON.stringify(newline)).toThrow(RangeError)
    }
  })

  it('still strips "|" from the free text fields', () => {
    expect(buildIpsString({ ...nbsExample, purpose: 'a|S:b', payer: 'x|y' })).not.toContain('|S:b')
  })
})

describe('look-alike letters in a model 97 reference', () => {
  it('are reported instead of being upper-cased into other characters', () => {
    for (const ch of ['ß', 'ſ', 'ı']) {
      const input = { ...nbsExample, reference: `12${ch}` }
      expect(validateIps(input), ch).toContain('reference.invalid')
      expect(() => createIpsString(input)).toThrow(IpsValidationError)
    }
  })
})

describe('non-string field values', () => {
  const cases: [string, IpsInput, string][] = [
    ['reference', { ...nbsExample, reference: 12345 as unknown as string }, 'reference.invalid'],
    ['model', { ...nbsExample, model: 97 as unknown as string }, 'model.invalid'],
    ['paymentCode', { ...nbsExample, paymentCode: 189 as unknown as string }, 'paymentCode.invalid'],
    ['merchantCategory on PR', { ...nbsExample, merchantCategory: 5812 as unknown as string }, 'merchantCategory.invalid'],
    ['merchantCategory on PT', { ...pt, merchantCategory: 5812 as unknown as string }, 'merchantCategory.invalid'],
    ['posReference on PT', { ...pt, posReference: 12345678901234567 as unknown as string }, 'posReference.invalid'],
    ['payeeReference', { ...nbsExample, model: '', reference: '', payeeReference: 123 as unknown as string }, 'payeeReference.invalid'],
    ['payee', { ...nbsExample, payee: 5 as unknown as string }, 'payee.required'],
    ['payer', { ...nbsExample, payer: 5 as unknown as string }, 'payer.invalidChars'],
    ['purpose', { ...nbsExample, purpose: {} as unknown as string }, 'purpose.invalidChars'],
    ['account', { ...nbsExample, account: 845000000040484987 as unknown as string }, 'account.invalid'],
    ['payerReference', { ...pk, payerReference: 12345 as unknown as string }, 'payerReference.invalid'],
    ['oneTimeCode', { ...pk, oneTimeCode: 12345 as unknown as string }, 'oneTimeCode.invalid'],
    ['payerAccount', { ...pk, payerAccount: 1 as unknown as string }, 'payerAccount.invalid'],
    ['PK purpose', { ...pk, purpose: 1 as unknown as string }, 'purpose.invalidChars'],
    ['falsy oneTimeCode', { ...pk, oneTimeCode: 0 as unknown as string }, 'oneTimeCode.invalid'],
  ]

  it.each(cases)('%s is reported by validateIps and createIpsString throws IpsValidationError, not RangeError', (_name, input, code) => {
    expect(validateIps(input)).toContain(code)
    expect(() => createIpsString(input)).toThrow(IpsValidationError)
  })

  it('null and undefined still mean "not given"', () => {
    expect(validateIps({ ...nbsExample, merchantCategory: null as unknown as string, posReference: undefined })).toEqual([])
  })

  it('buildIpsString throws RangeError instead of TypeError for non-string text', () => {
    expect(() => buildIpsString({ ...nbsExample, payee: 5 as unknown as string })).toThrow(RangeError)
    expect(() => buildIpsString({ ...nbsExample, purpose: 5 as unknown as string })).toThrow(RangeError)
  })
})

describe('control characters and Unicode line breaks in code fields', () => {
  it('throw in buildIpsString', () => {
    for (const bad of ['1\u2028x', '1\u2029x', '1\u0000x', '1\u001fx', '1\u007fx', '1\u0085x', '1\tx']) {
      expect(() => buildIpsString({ ...nbsExample, paymentCode: bad }), JSON.stringify(bad)).toThrow(RangeError)
      expect(() => buildIpsString({ ...nbsExample, reference: bad }), JSON.stringify(bad)).toThrow(RangeError)
      expect(() => buildIpsString({ ...pk, oneTimeCode: bad }), JSON.stringify(bad)).toThrow(RangeError)
    }
  })
})

describe('snapshot of the input', () => {
  it('createIpsString validates and builds the same values even if a getter changes', () => {
    let reads = 0
    const input = { ...nbsExample }
    Object.defineProperty(input, 'paymentCode', { get: () => (reads++ === 0 ? '189' : '189|S:evil'), enumerable: true })
    const s = createIpsString(input)
    expect(s).toContain('|SF:189|')
    expect(s).not.toContain('evil')
    expect(reads).toBe(1)
  })

  it('buildIpsString reads each field once', () => {
    let reads = 0
    const input = { ...nbsExample }
    Object.defineProperty(input, 'reference', { get: () => (reads++ === 0 ? '163220000111111111000' : '1|S:evil'), enumerable: true })
    expect(buildIpsString(input)).not.toContain('evil')
    expect(reads).toBe(1)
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

describe('letters outside the Serbian alphabet', () => {
  const input: IpsPayeeInput = {
    account: '840000000000000000',
    payee: 'Юлия Яковлева',
    amount: 100,
    payer: 'Щербаков Ёжик',
    paymentCode: '289',
    purpose: 'Оплата за ёлку',
  }

  it('are transliterated, not dropped', () => {
    expect(buildIpsString(input)).toBe(
      'K:PR|V:01|C:1|R:840000000000000000|N:Julija Jakovleva|I:RSD100,00|P:Ščerbakov Jožik|SF:289|S:Oplata za jolku',
    )
    const s = buildIpsString({ ...input, payee: 'Paweł Świątek', payer: 'Jörg Müller, Straße 5', purpose: 'Łódź' })
    expect(s).toContain('|N:Pawel Swiatek|')
    expect(s).toContain('|P:Jorg Muller, Strasse 5|')
    expect(s).toContain('|S:Lodz')
  })

  it('give a payload that passes the strict check', () => {
    expect(validatePayload(buildIpsString({ ...input, account: '845000000040484987' }))).toEqual([])
  })

  it('count against the limits as written in the payload', () => {
    // 35 letters, each of them two in Latin.
    expect(validateIps({ ...input, purpose: 'Щ'.repeat(18) })).toContain('purpose.tooLong')
    expect(validateIps({ ...input, purpose: 'Щ'.repeat(17) })).not.toContain('purpose.tooLong')
    expect(validateIps({ ...input, payee: 'Ю'.repeat(36) })).toContain('payee.tooLong')
    // Text that is dropped as a whole is missing, not valid.
    expect(validateIps({ ...input, payee: '日本語' })).toContain('payee.required')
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

  it('rejects a non-string, empty or unknown kind', () => {
    for (const kind of [1, [], {}, true, '', 'pr', 'XX']) {
      expect(validateIps({ ...nbsExample, kind: kind as 'PR' }), JSON.stringify(kind)).toContain('kind.invalid')
      expect(() => createIpsString({ ...nbsExample, kind: kind as 'PR' })).toThrow(IpsValidationError)
    }
    // Missing or null kind means PR.
    expect(validateIps({ ...nbsExample, kind: undefined })).toEqual([])
    expect(validateIps({ ...nbsExample, kind: null as unknown as 'PR' })).toEqual([])
    expect(validateIps(null as unknown as IpsPayeeInput)).toEqual(['kind.invalid'])
  })

  it('rejects amounts with more than 2 decimals and below 0,01', () => {
    for (const amount of [1.005, 0.1 + 0.2, 0.001, 0.005, 1e-7, 10.999, 2.675]) {
      expect(validateIps({ ...nbsExample, amount }), String(amount)).toEqual(['amount.invalid'])
    }
    expect(validateIps({ ...pk, amount: 0.001 })).toEqual(['amount.invalid'])
    expect(validateIps({ ...pt, amount: 0.005 })).toEqual(['amount.invalid'])
    // Fine: at most 2 decimals in the decimal representation.
    for (const amount of [10.5, 10.50, 0.01, 0.1, 1234.56, 3596.13, 19.99, 0, 999999999999.99]) {
      expect(validateIps({ ...nbsExample, amount }), String(amount)).toEqual([])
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

describe('parseIpsString on bad input', () => {
  it('does not throw on non-strings and reports a format error', () => {
    for (const value of [undefined, null, 5, {}, ['K:PR'], Symbol.iterator]) {
      const r = parseIpsString(value as unknown as string)
      expect(r.tags).toEqual([])
      expect(r.formatErrors).toEqual(['K', 'V', 'C', 'I'])
      expect(validateIps(r.input).length).toBeGreaterThan(0)
    }
  })
})

describe('validatePayload', () => {
  const ok = buildIpsString(nbsExample)
  const okPt = buildIpsString(pt)
  const okPk = buildIpsString(pk)
  const base = 'K:PR|V:01|C:1|R:845000000040484987|N:JP EPS|I:RSD10,00|SF:189'

  it('passes what the builders produce', () => {
    expect(validatePayload(ok)).toEqual([])
    expect(validatePayload(buildIpsString(nbsExample, { newline: '\n' }))).toEqual([])
    expect(validatePayload(okPt)).toEqual([])
    expect(validatePayload(okPk)).toEqual([])
    expect(validatePayload(buildIpsString({ ...nbsExample, amount: 0 }))).toEqual([])
    expect(validatePayload(buildIpsString({ ...nbsExample, payeeReference: 'ABC123', model: '', reference: '' }))).toEqual([])
    expect(validatePayload('K:PR|V:01|C:1|R:845000000040484987|N:X|I:RSD1,|SF:189')).toEqual([])
  })

  it('does not throw on non-string input', () => {
    for (const value of [undefined, null, 5, {}, [], '', Symbol.iterator]) {
      expect(validatePayload(value as unknown as string)).toEqual(['payload.invalid'])
    }
  })

  it('rejects a duplicate tag (NBS 605), e.g. two R tags', () => {
    expect(validatePayload(base.replace('|N:', '|R:160000000000000000|N:'))).toEqual(['tag.duplicate'])
    expect(validatePayload(`${base}|SF:289`)).toEqual(['tag.duplicate'])
    // The lenient parser takes the first R and the validator of fields does not notice.
    const twoR = base.replace('|N:', '|R:160000000000000000|N:')
    expect(validateIps(parseIpsString(twoR).input)).toEqual([])
  })

  it('rejects a duplicate tag that differs only in case', () => {
    expect(validatePayload(`${base}|sf:289`)).toEqual(expect.arrayContaining(['tag.duplicate', 'tag.notUppercase']))
  })

  it('rejects an unknown tag (NBS 601)', () => {
    expect(validatePayload(`${base}|X:1`)).toEqual(['tag.unknown'])
    expect(validatePayload(`${base}|ZZ:1`)).toEqual(['tag.unknown'])
  })

  it('rejects tag names that are not upper case', () => {
    expect(validatePayload(base.replace('|N:', '|n:'))).toEqual(['tag.notUppercase'])
    expect(validatePayload(base.replace('K:', 'k:'))).toEqual(['tag.notUppercase'])
    // The long s and the dotless i are not lower-case forms of S and I.
    expect(validatePayload(`${base}|\u017f:x`)).toEqual(['tag.unknown'])
    expect(parseIpsString(`${base}|\u017f:x`).input.purpose).toBe('')
    expect(parseIpsString(base.replace('|I:', '|\u0131:')).formatErrors).toEqual(['I'])
  })

  it('rejects a trailing "|" and empty segments (NBS 620)', () => {
    expect(validatePayload(`${base}|`)).toEqual(['payload.emptySegment'])
    expect(validatePayload(base.replace('|N:', '||N:'))).toEqual(['payload.emptySegment'])
    expect(validatePayload(`|${base}`)).toEqual(['payload.emptySegment'])
  })

  it('rejects a segment without a colon', () => {
    expect(validatePayload(`${base}|junk`)).toEqual(['payload.malformed'])
  })

  it('rejects whitespace around the payload', () => {
    expect(validatePayload(`${base}\n`)).toEqual(['payload.whitespace'])
    expect(validatePayload(` ${base}`)).toContain('payload.whitespace')
  })

  it('rejects Cyrillic and control characters in N, P and S', () => {
    expect(validatePayload(base.replace('JP EPS', 'ЈП ЕПС'))).toEqual(['payee.invalidChars'])
    expect(validatePayload(`${base}|P:Pera\u0000`)).toEqual(['payer.invalidChars'])
    expect(validatePayload(`${base}|S:Uplata\u0007`)).toEqual(['purpose.invalidChars'])
    expect(validatePayload(`${base}|S:Уплата`)).toEqual(['purpose.invalidChars'])
    expect(validatePayload(base.replace('JP EPS', 'JP\tEPS'))).toEqual(['payee.invalidChars'])
    // Letters outside the Serbian Latin alphabet and the backslash are rejected by the NBS validator too.
    expect(validatePayload(base.replace('JP EPS', 'Müller'))).toEqual(['payee.invalidChars'])
    expect(validatePayload(`${base}|P:Paweł`)).toEqual(['payer.invalidChars'])
    expect(validatePayload(`${base}|S:a\\b`)).toEqual(['purpose.invalidChars'])
    // Decomposed letters are not NBS characters either: S + combining caron.
    expect(validatePayload(base.replace('JP EPS', 'S\u030cabac'))).toEqual(['payee.invalidChars'])
    // En dash is rejected by the NBS validator.
    expect(validatePayload(`${base}|S:a \u2013 b`)).toEqual(['purpose.invalidChars'])
  })

  it('allows a line break in N and P but not in S', () => {
    expect(validatePayload(base.replace('JP EPS', 'JP EPS\r\nBALKANSKA 13'))).toEqual([])
    expect(validatePayload(base.replace('JP EPS', 'JP EPS\nBALKANSKA 13'))).toEqual([])
    // NBS accepts a lone CR in N as well.
    expect(validatePayload(base.replace('JP EPS', 'JP EPS\rBALKANSKA 13'))).toEqual([])
    expect(validatePayload(`${base}|P:A\r\nB|S:one\r\ntwo`)).toEqual(['purpose.multiline'])
    expect(validatePayload(`${base}|S:one\ntwo`)).toEqual(['purpose.multiline'])
  })

  it('requires R to be exactly 18 digits, without dashes or spaces', () => {
    expect(validatePayload(base.replace('845000000040484987', '845-0000000404849-87'))).toEqual(['account.invalid'])
    expect(validatePayload(base.replace('845000000040484987', '845 000000040484987'))).toEqual(['account.invalid'])
    expect(validatePayload(base.replace('845000000040484987', '84500000004048498'))).toEqual(['account.invalid'])
    expect(validatePayload(base.replace('845000000040484987', '845000000040484988'))).toEqual(['account.checksum'])
    expect(validatePayload(okPk.replace('O:260005601001611379', 'O:260-0056010016113-79'))).toEqual(['payerAccount.invalid'])
  })

  it('requires I to be <currency><digits>,<0-2 digits>', () => {
    for (const i of ['RSD1', 'RSD1.50', 'RSD', 'RSD,50', 'rsd1,00', 'RSD1,005', 'RSD-1,00', 'RSD1,5x', 'RSD 1,00', '1,00']) {
      expect(validatePayload(base.replace('RSD10,00', i)), i).toContain('amount.invalid')
    }
    expect(validatePayload(base.replace('RSD10,00', 'EUR10,00'))).toContain('amount.invalid')
    expect(validatePayload(base.replace('|I:RSD10,00', ''))).toContain('amount.invalid')
  })

  it('checks the header', () => {
    expect(validatePayload(base.replace('K:PR', 'K:XX'))).toContain('kind.invalid')
    expect(validatePayload(base.replace('V:01', 'V:02'))).toEqual(['version.invalid'])
    expect(validatePayload(base.replace('C:1', 'C:2'))).toEqual(['charset.invalid'])
  })

  it('rejects tags with no value (NBS 602)', () => {
    for (const tag of ['P', 'S', 'RL']) {
      expect(validatePayload(`${base}|${tag}:`), tag).toContain('tag.empty')
    }
    expect(validatePayload(`${base}|RO:`)).toContain('tag.empty')
    expect(validatePayload(`${base}|M:`)).toContain('tag.empty')
    expect(validatePayload(base.replace('R:845000000040484987', 'R:'))).toContain('tag.empty')
  })

  it('rejects RO that is only a model (NBS 608)', () => {
    expect(validatePayload(`${base}|RO:00`)).toEqual(['reference.invalid'])
    expect(validatePayload(`${base}|RO:97`)).toEqual(['reference.invalid'])
  })

  it('accepts empty lines and extra spaces in N, which NBS accepts', () => {
    expect(validatePayload(base.replace('JP EPS', 'JP  EPS\r\n\r\nBALKANSKA'))).toEqual([])
    expect(validatePayload(base.replace('N:JP', 'N: JP'))).toEqual([])
    expect(validatePayload(base.replace('JP EPS', 'JP EPS\r\n'))).toEqual([])
  })

  it('checks RO strictly and the field rules of validateIps', () => {
    expect(validatePayload(`${base}|RO:97 163220000111111111000`)).toEqual(['reference.invalid'])
    expect(validatePayload(`${base}|RO:97163220000111111111000`)).toEqual([])
    expect(validatePayload(`${base}|RO:97163220000111111111001`)).toEqual(['reference.checksum'])
    // Model 97 is one run of digits and capital letters; other models may carry dashes and lower case.
    expect(validatePayload(`${base}|RO:9716-3220000111111111000`)).toEqual(['reference.invalid'])
    expect(validatePayload(`${base}|RO:9754567812F48K012`)).toEqual([])
    expect(validatePayload(`${base}|RO:9754567812f48k012`)).toEqual(['reference.invalid'])
    expect(validatePayload(`${base}|RO:11ab-12-34`)).toEqual([])
    expect(validatePayload(base.replace('SF:189', 'SF:389'))).toEqual(['paymentCode.invalid'])
    expect(validatePayload(base.replace('N:JP EPS|', ''))).toEqual(['payee.required'])
    expect(validatePayload(`${base}|M:5812`)).toEqual(['merchantCategory.notAllowed'])
    expect(validatePayload(`${base}|RL:abc|RO:9700`)).toContain('reference.exclusive')
  })

  it('rejects tags the kind does not carry', () => {
    expect(validatePayload(`${base}|O:260005601001611379`)).toEqual(['tag.notAllowed'])
    expect(validatePayload(`${base}|JS:AB12345`)).toEqual(['tag.notAllowed'])
    expect(validatePayload(`${okPk}|SF:189`)).toEqual(['tag.notAllowed'])
    expect(validatePayload(`${okPk}|N:X`)).toEqual(['tag.notAllowed'])
  })

  it('catches a payload an attacker pushed through a lenient builder', () => {
    // paymentCode "189|S:x" would have produced two S-style tags; the strict check sees them.
    expect(validatePayload(`${base}|S:a|S:b`)).toEqual(['tag.duplicate'])
  })
})
