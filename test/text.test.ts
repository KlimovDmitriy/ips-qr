import { describe, expect, it } from 'vitest'
import { LIMITS, inspectText, isNbsText, sanitizeText, toLatin } from '../src'

describe('toLatin', () => {
  it('transliterates the Serbian alphabet', () => {
    expect(toLatin('Ђорђе Џајић')).toBe('Đorđe Džajić')
    expect(toLatin('Љубица Његош')).toBe('Ljubica Njegoš')
    expect(toLatin('АБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШ')).toBe('ABVGDĐEŽZIJKLLJMNNJOPRSTĆUFHCČDŽŠ')
    expect(toLatin('абвгдђежзијклљмнњопрстћуфхцчџш')).toBe('abvgdđežzijklljmnnjoprstćufhcčdžš')
  })

  it('writes a digraph in capitals inside a word in capitals', () => {
    expect(toLatin('ЉУБИЦА')).toBe('LJUBICA')
    expect(toLatin('ЊЕГОШ ЏАЈИЋ')).toBe('NJEGOŠ DŽAJIĆ')
    expect(toLatin('ПОЉЕ')).toBe('POLJE')
    // At the end of a word the previous letter decides.
    expect(toLatin('КОЊ')).toBe('KONJ')
    expect(toLatin('Коњ')).toBe('Konj')
    // A lone capital stays in title case.
    expect(toLatin('Љ. Њ')).toBe('Lj. Nj')
  })

  it('leaves Cyrillic letters outside the Serbian alphabet alone', () => {
    expect(toLatin('Юлия Щербакова')).toBe('Юliя Щerbakova')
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
    expect(sanitizeText('§ 5 ° x')).toBe('5 x')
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
    // Every kind of line break separates lines, so two words never run together.
    expect(sanitizeText('a\u2028b\u2029c\u000bd\u000ce\u0085f')).toBe('a\r\nb\r\nc\r\nd\r\ne\r\nf')
    expect(sanitizeText('a\u2028b', { singleLine: true })).toBe('a b')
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

describe('letters outside the Serbian alphabet', () => {
  it('transliterates Russian Cyrillic instead of dropping it', () => {
    expect(sanitizeText('Юлия Яковлева')).toBe('Julija Jakovleva')
    expect(sanitizeText('Щербаков Ёжик')).toBe('Ščerbakov Jožik')
    expect(sanitizeText('Оплата за ёлку')).toBe('Oplata za jolku')
    expect(sanitizeText('Чайковский Эдуард Крылов Цой')).toBe('Čajkovskij Eduard Krylov Coj')
    expect(sanitizeText('съешь ещё этих мягких французских булок')).toBe('sješ eščo etih mjagkih francuzskih bulok')
  })

  it('writes digraphs in capitals inside a word in capitals', () => {
    expect(sanitizeText('ЮЛИЯ ЩЕРБАКОВА')).toBe('JULIJA ŠČERBAKOVA')
    expect(sanitizeText('ЉУБИЦА ЊЕГОШ')).toBe('LJUBICA NJEGOŠ')
    expect(sanitizeText('Я')).toBe('Ja')
  })

  it('reads the soft sign, the hard sign and ё from their neighbours', () => {
    expect(sanitizeText('Васильев Ильич Игорь Татьяна Ольга')).toBe('Vasiljev Iljič Igor Tatjana Olga')
    expect(sanitizeText('ВАСИЛЬЕВ')).toBe('VASILJEV')
    expect(sanitizeText('подъезд объявление')).toBe('podjezd objavlenie')
    expect(sanitizeText('Хрущёв Фёдор Пётр')).toBe('Hruščov Fjodor Pjotr')
    // In Bulgarian the hard sign is a vowel.
    expect(sanitizeText('Димитър България ъгъл')).toBe('Dimitar Balgarija agal')
  })

  it('transliterates Ukrainian, Belarusian, Macedonian and Kazakh letters', () => {
    expect(sanitizeText('Київ Їжак Євген Ґанок')).toBe('Kijiv Jižak Jevgen Ganok')
    expect(sanitizeText('Быкаў')).toBe('Bykau')
    expect(sanitizeText('Ѓорѓе Ќирил Ѕвезда')).toBe('Đorđe Ćiril Dzvezda')
    expect(sanitizeText('Қазақстан Әлия')).toBe('Kazakstan Alija')
  })

  it('strips marks from Latin letters and spells out the ones that have none', () => {
    expect(sanitizeText('Łódź Paweł Wąż Grzegorz Świątek Ńowak')).toBe('Lodz Pawel Waz Grzegorz Swiatek Nowak')
    expect(sanitizeText('Müller Straße Jörg Æsir Œuvre Þór Øre')).toBe('Muller Strasse Jorg Aesir Oeuvre Thor Ore')
    expect(sanitizeText('GROẞE ÆSIR')).toBe('GROSSE AESIR')
    expect(sanitizeText('İstanbul ığdır Ərdoğan')).toBe('Istanbul igdir Ardogan')
    // Serbian text decoded as Windows-1252 shows the eth in place of Đ.
    expect(sanitizeText('Ðorðe')).toBe('Đorđe')
  })

  it('keeps the meaning of compatibility forms', () => {
    expect(sanitizeText('ǆ ǅ Ǆ ǉ ǌ')).toBe('dž Dž DŽ lj nj')
    expect(sanitizeText('ﬁ m² № 5 ½ ™')).toBe('fi m2 No 5 1/2 TM')
    expect(sanitizeText('Ｂｅｏｇｒａｄ １１０００')).toBe('Beograd 11000')
    expect(sanitizeText('Bulevar 12\\4')).toBe('Bulevar 12/4')
    expect(sanitizeText('2×3')).toBe('2x3')
  })

  it('keeps a Serbian letter that carries one more mark', () => {
    expect(sanitizeText('c\u030c\u0323')).toBe('č')
    expect(sanitizeText('x\u030c')).toBe('x')
  })

  it('never returns a character outside the NBS set', () => {
    // Every code point, lone surrogates included, each between two letters.
    for (let from = 0; from <= 0x10FFFF; from += 0x1000) {
      let chunk = ''
      for (let cp = from; cp < from + 0x1000; cp++) chunk += `a${String.fromCodePoint(cp)}Щ`
      const out = sanitizeText(chunk)
      const where = `U+${from.toString(16)}`
      expect(isNbsText(out), where).toBe(true)
      expect(/[|\\“”‘’„]|\r(?!\n)|(?<!\r)\n/.test(out), where).toBe(false)
      expect(isNbsText(sanitizeText(chunk, { singleLine: true }), { singleLine: true }), where).toBe(true)
    }
  })
})

describe('inspectText', () => {
  it('returns the text sanitizeText returns', () => {
    for (const s of ['Юлия Яковлева', ' a  b \n\n c ', 'Zoë – “x” | 日本', '']) {
      expect(inspectText(s).text).toBe(sanitizeText(s))
      expect(inspectText(s, { singleLine: true }).text).toBe(sanitizeText(s, { singleLine: true }))
    }
    expect(inspectText(undefined)).toEqual({ text: '', approximated: [], dropped: [] })
  })

  it('reports nothing for text that is exact in the payload', () => {
    const exact = { approximated: [], dropped: [] }
    expect(inspectText('JP EPS Beograd, Čačak (d.o.o.) 5/3')).toMatchObject(exact)
    // Serbian Cyrillic, typographic punctuation and whitespace clean-up lose nothing.
    expect(inspectText('ЈП ЕПС Београд, Љубица Његош')).toMatchObject(exact)
    expect(inspectText('  Kirija – “oktobar”…  10€ \t a|b\u00a0c ')).toMatchObject(exact)
    expect(inspectText('S\u030cabac ǆ m² №')).toMatchObject(exact)
  })

  it('lists the letters written approximately, once each, in input order', () => {
    expect(inspectText('Юлия Яковлева')).toEqual({ text: 'Julija Jakovleva', approximated: ['Ю', 'я', 'Я'], dropped: [] })
    expect(inspectText('Щербаков Ёжик').approximated).toEqual(['Щ', 'Ё'])
    expect(inspectText('Оплата за ёлку').approximated).toEqual(['ё'])
    expect(inspectText('Zoë Müller, Łódź').approximated).toEqual(['ë', 'ü', 'Ł', 'ó', 'ź'])
    expect(inspectText('Игорь').approximated).toEqual(['ь'])
    // Decomposed input is reported in its composed form.
    expect(inspectText('e\u0301').approximated).toEqual(['é'])
    expect(inspectText('x\u030c').approximated).toEqual(['x\u030c'])
  })

  it('lists the characters that were dropped', () => {
    expect(inspectText('Zoë Щербаков \u{1F600}')).toEqual({ text: 'Zoe Ščerbakov', approximated: ['ë', 'Щ'], dropped: ['\u{1F600}'] })
    expect(inspectText('日本語 § 5°').dropped).toEqual(['日', '本', '語', '§', '°'])
    expect(inspectText('αβγ').dropped).toEqual(['α', 'β', 'γ'])
    expect(inspectText('a\u2764\ufe0fb')).toEqual({ text: 'ab', approximated: [], dropped: ['\u2764\ufe0f'] })
  })

  it('does not mention invisible characters', () => {
    expect(inspectText('a\u0000b\u200bc\u00add\ufeff\u0007')).toEqual({ text: 'abcd', approximated: [], dropped: [] })
    expect(inspectText('a\uD800b')).toEqual({ text: 'ab', approximated: [], dropped: [] })
  })
})

describe('isNbsText', () => {
  it('accepts the letters, digits and special characters of the NBS table', () => {
    expect(isNbsText('Čačak Šabac Đorđe Žarko Ćirić 123')).toBe(true)
    expect(isNbsText('!"#$%&\'()*+,-./:;<=>?@[]^_`{}~')).toBe(true)
    expect(isNbsText('“a” ‘b’ „c”')).toBe(true)
  })

  it('rejects every other letter and sign', () => {
    for (const ch of ['ö', 'é', 'ł', 'ß', 'Ю', 'ј', 'ǆ', '\\', '|', '–', '€', '§', '\t', '\u00a0', '‚', '«'])
      expect(isNbsText(`a${ch}b`), ch).toBe(false)
  })

  it('takes line breaks unless the text is a single line', () => {
    expect(isNbsText('a\r\nb\nc\rd')).toBe(true)
    expect(isNbsText('a\nb', { singleLine: true })).toBe(false)
    expect(isNbsText(1 as unknown as string)).toBe(false)
  })
})
