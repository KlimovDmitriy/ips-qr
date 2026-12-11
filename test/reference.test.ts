import { describe, expect, it } from 'vitest'
import { describeModel97, isModel97Valid, model97Control, normalizeReference } from '../src'

describe('model 97', () => {
  it('validates and computes the control number (NBS example)', () => {
    expect(isModel97Valid('163220000111111111000')).toBe(true)
    expect(isModel97Valid('17-3220000111111111000')).toBe(false)
    expect(model97Control('3220000111111111000')).toBe('16')
  })

  it('matches the NBS RO example 9714123412', () => {
    expect(isModel97Valid('14123412')).toBe(true)
    expect(model97Control('123412')).toBe('14')
  })

  it('ignores dashes, spaces and letter case', () => {
    expect(isModel97Valid('16 3220000-111111111000')).toBe(true)
    expect(isModel97Valid('54-567812f48k012')).toBe(true)
  })

  it('accepts Latin capital letters as A=10 ... Z=35 (NBS Odluka, Prilog, item 9)', () => {
    // RO:9781AB12 is accepted by the NBS IPS validator.
    expect(model97Control('AB12')).toBe('81')
    expect(isModel97Valid('81AB12')).toBe(true)
    expect(isModel97Valid('82AB12')).toBe(false)
    // Body from the Odluka example: 567812F48K012 -> 5678121548 20 012.
    expect(model97Control('567812F48K012')).toBe('54')
    expect(isModel97Valid('54567812F48K012')).toBe(true)
    expect(isModel97Valid('AB12')).toBe(false)
    expect(isModel97Valid('81AB-Č')).toBe(false)
    expect(isModel97Valid('')).toBe(false)
    expect(isModel97Valid('81')).toBe(false)
  })

  it('round-trips model97Control for numeric and alphanumeric bodies', () => {
    for (const body of ['1', '0', '99', '123456789', '0000000000', 'A', 'Z9', 'AB12CD34', 'X'.repeat(23)]) {
      const control = model97Control(body)
      expect(control).toMatch(/^\d{2}$/)
      expect(isModel97Valid(control + body), body).toBe(true)
    }
  })
})

describe('normalizeReference', () => {
  it('drops dashes and upper-cases for model 97, keeps dashes for other models', () => {
    expect(normalizeReference('97', '81-ab12')).toBe('81AB12')
    expect(normalizeReference('00', 'ab-12')).toBe('ab-12')
    expect(normalizeReference('', ' 12 34 ')).toBe('1234')
  })
})

describe('describeModel97 (ePlati / eUprava structures, Pravilnik cl. 14a, 24b, 24a)', () => {
  const withControl = (body: string) => model97Control(body) + body

  it('recognises 14a: municipality, JB KJS, year, system letter', () => {
    const ref = withControl('12345678' + '26' + 'SE' + 'A1B2C3D4E')
    expect(isModel97Valid(ref)).toBe(true)
    expect(describeModel97(ref)).toEqual({
      kind: '14a',
      parts: { municipality: '123', jbkjs: '45678', year: '26', system: 'E' },
    })
  })

  it('recognises 24b: year, system letter, procedure number', () => {
    const ref = withControl('26' + 'SP' + '12345678' + 'X9Y8Z7W6V')
    expect(isModel97Valid(ref)).toBe(true)
    expect(describeModel97(ref)).toEqual({
      kind: '24b',
      parts: { year: '26', system: 'P', procedure: '12345678' },
    })
  })

  it('recognises 24a: service type and identifier', () => {
    const ref = withControl('0123' + 'AB12CD34' + 'G' + 'Q7')
    expect(isModel97Valid(ref)).toBe(true)
    expect(describeModel97(ref)).toEqual({
      kind: '24a',
      parts: { service: '0123', identifier: 'AB12CD34' },
    })
  })

  it('does not depend on the control digits', () => {
    expect(describeModel97('00' + '26' + 'SP' + '12345678' + 'X9Y8Z7W6V')?.kind).toBe('24b')
  })

  it('returns null for a classic numeric reference and for near misses', () => {
    expect(describeModel97('163220000111111111000')).toBeNull()
    expect(describeModel97(withControl('12345678' + '26' + 'SE' + 'A1B2C3D4'))).toBeNull()
    expect(describeModel97('00' + '26' + 'Sp' + '12345678' + 'X9Y8Z7W6V')).toBeNull()
    expect(describeModel97('')).toBeNull()
  })
})

describe('model97Control input', () => {
  it('throws RangeError unless the body is digits and Latin capital letters', () => {
    for (const body of ['', '12 34-56x'.replace('x', 'č'), '12|34', '12.34', 'ЖЖ12', '1\u0000', '--']) {
      expect(() => model97Control(body), JSON.stringify(body)).toThrow(RangeError)
    }
    for (const body of [undefined, null, 123, {}, ['12']]) {
      expect(() => model97Control(body as unknown as string)).toThrow(RangeError)
    }
  })

  it('still ignores dashes, spaces and case', () => {
    expect(model97Control('3220-000 111111111-000')).toBe('16')
    expect(model97Control('ab12')).toBe('81')
  })

  it('isModel97Valid returns false on non-strings', () => {
    expect(isModel97Valid(undefined as unknown as string)).toBe(false)
    expect(isModel97Valid(123 as unknown as string)).toBe(false)
  })
})

describe('non-ASCII look-alikes of Latin letters', () => {
  // toUpperCase would turn them into SS, S and I and the check would pass for other characters.
  const looks = ['ß', 'ſ', 'ı', 'ﬁ']

  it.each(looks)('model97Control rejects %s', (ch) => {
    expect(() => model97Control(`12${ch}`)).toThrow(RangeError)
  })

  it.each(looks)('isModel97Valid rejects %s', (ch) => {
    expect(isModel97Valid(`81AB12${ch}`)).toBe(false)
    expect(isModel97Valid(`81${ch}`)).toBe(false)
  })

  it.each(looks)('normalizeReference keeps %s so validation can see it', (ch) => {
    expect(normalizeReference('97', `12${ch}`)).toBe(`12${ch}`)
    expect(normalizeReference('97', 'ab12')).toBe('AB12')
  })
})

describe('describeModel97 on a non-string', () => {
  it('returns null', () => {
    expect(describeModel97(undefined as unknown as string)).toBeNull()
    expect(describeModel97(123 as unknown as string)).toBeNull()
  })
})
