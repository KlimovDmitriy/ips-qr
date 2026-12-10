import { describe, expect, it } from 'vitest'
import { LIMITS, sanitizeText, toLatin } from '../src'

describe('toLatin', () => {
  it('transliterates the Serbian alphabet', () => {
    expect(toLatin('Ђорђе Џајић')).toBe('Đorđe Džajić')
    expect(toLatin('Љубица Његош')).toBe('Ljubica Njegoš')
    expect(toLatin('ЉУБИЦА')).toBe('LjUBICA')
    expect(toLatin('АБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШ')).toBe('ABVGDĐEŽZIJKLLjMNNjOPRSTĆUFHCČDžŠ')
  })

  it('leaves Latin, digits and punctuation alone', () => {
    expect(toLatin('Beograd 11000, Knez Mihailova 5/3')).toBe('Beograd 11000, Knez Mihailova 5/3')
    expect(toLatin('Čačak Šabac')).toBe('Čačak Šabac')
  })
})

describe('sanitizeText', () => {
  it('transliterates Cyrillic', () => {
    expect(sanitizeText('ЈП ЕПС Београд')).toBe('JP EPS Beograd')
  })

  it('replaces dashes, quotes, ellipsis, euro and non-breaking spaces', () => {
    // The live NBS validator rejects the en dash (error 608), so it must never reach the QR.
    expect(sanitizeText('Kirija – oktobar')).toBe('Kirija - oktobar')
    expect(sanitizeText('A — B')).toBe('A - B')
    expect(sanitizeText('“Brod” „Mir“')).toBe('"Brod" "Mir"')
    expect(sanitizeText('Mile’s ‘bar’')).toBe('Mile\'s \'bar\'')
    expect(sanitizeText('10€')).toBe('10EUR')
    expect(sanitizeText('a…')).toBe('a...')
    expect(sanitizeText('A\u00A0B\tC')).toBe('A B C')
  })

  it('drops disallowed characters, keeps allowed punctuation and Serbian letters', () => {
    expect(sanitizeText('A\u{1F600}B')).toBe('AB')
    expect(sanitizeText('Müller & sin, "Čačak" (d.o.o.) 5/3 #1')).toBe('Muller & sin, "Čačak" (d.o.o.) 5/3 #1')
    expect(sanitizeText('Šđčćž ŠĐČĆŽ')).toBe('Šđčćž ŠĐČĆŽ')
    expect(sanitizeText('!#$%&()*+,-./:;<=>?@[]^_{}~`')).toBe('!#$%&()*+,-./:;<=>?@[]^_{}~`')
    expect(sanitizeText('naïve café')).toBe('naive cafe')
    expect(sanitizeText('日本語')).toBe('')
  })

  it('strips the tag separator', () => {
    expect(sanitizeText('A | B')).toBe('A B')
    expect(sanitizeText('A|B')).toBe('A B')
    expect(sanitizeText('||')).toBe('')
  })

  it('collapses spaces and trims lines, drops empty lines', () => {
    expect(sanitizeText('  a   b  \n\n  c  \r\n')).toBe('a b\r\nc')
    expect(sanitizeText('a\rb')).toBe('a\r\nb')
    expect(sanitizeText(undefined)).toBe('')
  })

  it('can join lines with a space', () => {
    expect(sanitizeText('a\nb\r\nc', { singleLine: true })).toBe('a b c')
  })
})

describe('LIMITS', () => {
  it('exposes the NBS field limits', () => {
    expect(LIMITS.payee).toBe(70)
    expect(LIMITS.payer).toBe(70)
    expect(LIMITS.purpose).toBe(35)
    expect(LIMITS.reference).toBe(23)
    expect(LIMITS.lines).toBe(3)
  })
})

describe('Unicode normalisation', () => {
  it('composes base letter + combining mark before cleaning', () => {
    expect(sanitizeText('S\u030cabac')).toBe('\u0160abac')
    expect(sanitizeText('S\u030cabac')).toBe('Šabac')
    expect(sanitizeText('C\u030cac\u030cak Z\u030cupa')).toBe('Čačak Župa')
    expect(sanitizeText('D\u0301ord\u0301e')).not.toContain('\u0301')
    // Precomposed and decomposed input give the same payload text.
    expect(sanitizeText('Đoković Ćirić')).toBe(sanitizeText('Đoković Ćirić'.normalize('NFD')))
  })

  it('keeps accent stripping for other Latin letters', () => {
    expect(sanitizeText('e\u0301')).toBe('e')
    expect(sanitizeText('Zürich')).toBe('Zurich')
  })
})
