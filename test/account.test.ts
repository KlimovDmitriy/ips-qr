import { describe, expect, it } from 'vitest'
import { accountToIban, formatAccount, ibanToAccount, isAccountValid, normalizeAccount } from '../src'

describe('normalizeAccount', () => {
  it('reads the three notations', () => {
    expect(normalizeAccount('845-0000000404849-87')).toBe('845000000040484987')
    expect(normalizeAccount('845-404849-87')).toBe('845000000040484987')
    expect(normalizeAccount('845000000040484987')).toBe('845000000040484987')
  })

  it('matches the NBS examples for tag R', () => {
    expect(normalizeAccount('840-955845-10')).toBe('840000000095584510')
    expect(normalizeAccount('165-55-74')).toBe('165000000000005574')
    expect(normalizeAccount('310-1234567891211-86')).toBe('310123456789121186')
  })

  it('ignores whitespace', () => {
    expect(normalizeAccount(' 845 - 404849 - 87 ')).toBe('845000000040484987')
  })

  it('returns null for anything else', () => {
    expect(normalizeAccount('')).toBeNull()
    expect(normalizeAccount('845-404849')).toBeNull()
    expect(normalizeAccount('84500000004048498')).toBeNull()
    expect(normalizeAccount('8450000000404849871')).toBeNull()
    expect(normalizeAccount('845-00000004048490-87')).toBeNull()
    expect(normalizeAccount('RS35260005601001611379')).toBeNull()
    expect(normalizeAccount('845-40484a-87')).toBeNull()
  })
})

describe('formatAccount', () => {
  it('writes bank-account-control', () => {
    expect(formatAccount('845000000040484987')).toBe('845-0000000404849-87')
    expect(normalizeAccount(formatAccount('160000000000000000'))).toBe('160000000000000000')
  })
})

describe('isAccountValid', () => {
  it('accepts real accounts in any notation', () => {
    expect(isAccountValid('845000000040484987')).toBe(true)
    expect(isAccountValid('845-0000000404849-87')).toBe(true)
    expect(isAccountValid('845-404849-87')).toBe(true)
    expect(isAccountValid('260-0056010016113-79')).toBe(true)
    expect(isAccountValid('840-955845-10')).toBe(true)
    expect(isAccountValid('310-1234567891211-86')).toBe(true)
  })

  it('rejects a wrong control number', () => {
    expect(isAccountValid('845000000040484988')).toBe(false)
    expect(isAccountValid('260-0056010016113-78')).toBe(false)
  })

  it('rejects an unreadable notation', () => {
    expect(isAccountValid('')).toBe(false)
    expect(isAccountValid('845-404849')).toBe(false)
  })
})

describe('accountToIban', () => {
  it('reproduces the example IBAN of the ISO 13616 registry for Serbia', () => {
    expect(accountToIban('260-0056010016113-79')).toBe('RS35260005601001611379')
  })

  it('reads every notation of the account', () => {
    expect(accountToIban('260005601001611379')).toBe('RS35260005601001611379')
    expect(accountToIban(' 260-56010016113-79 ')).toBe('RS35260005601001611379')
  })

  it('pads a short middle part with zeros like the slip does', () => {
    expect(accountToIban('845-404849-87')).toBe(accountToIban('845-0000000404849-87'))
    expect(accountToIban('845-404849-87')).toMatch(/^RS\d{2}845000000040484987$/)
  })

  it('refuses a notation it cannot read', () => {
    expect(accountToIban('')).toBeNull()
    expect(accountToIban('845-404849')).toBeNull()
    expect(accountToIban('RS35260005601001611379')).toBeNull()
  })

  it('refuses an account whose own control number is wrong', () => {
    expect(accountToIban('260-0056010016113-78')).toBeNull()
  })

  it('always yields check digits 35 and a valid IBAN, for any valid account', () => {
    let seed = 12345
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
    for (let i = 0; i < 200; i++) {
      const body = Array.from({ length: 16 }, () => next() % 10).join('')
      const control = String(98 - Number(BigInt(`${body}00`) % BigInt(97))).padStart(2, '0')
      const account = body + control
      const iban = accountToIban(account)
      expect(iban, account).toMatch(/^RS35\d{18}$/)
      expect(ibanToAccount(iban!), iban!).toBe(account)
    }
  })
})

describe('ibanToAccount', () => {
  it('round-trips', () => {
    expect(ibanToAccount('RS35260005601001611379')).toBe('260005601001611379')
    const iban = accountToIban('845-404849-87')!
    expect(ibanToAccount(iban)).toBe('845000000040484987')
  })

  it('accepts spaces and lower case', () => {
    expect(ibanToAccount('rs35 2600 0560 1001 6113 79')).toBe('260005601001611379')
  })

  it('does not take the long s for an S', () => {
    expect(ibanToAccount('R\u017f35260005601001611379')).toBeNull()
  })

  it('rejects wrong IBAN check digits', () => {
    expect(ibanToAccount('RS36260005601001611379')).toBeNull()
    expect(ibanToAccount('RS00260005601001611379')).toBeNull()
  })

  it('rejects a valid IBAN of another country or a wrong length', () => {
    expect(ibanToAccount('DE89370400440532013000')).toBeNull()
    expect(ibanToAccount('RS3526000560100161137')).toBeNull()
    expect(ibanToAccount('RS352600056010016113799')).toBeNull()
    expect(ibanToAccount('')).toBeNull()
  })

  it('rejects an IBAN whose account has a bad control number', () => {
    // Correct IBAN check digits for an account that fails its own mod 97.
    const bban = '260005601001611378'
    let check = 98
    // brute force the IBAN check digits (not 35 for an invalid account)
    for (let c = 2; c <= 98; c++) {
      const cc = String(c).padStart(2, '0')
      if (BigInt(`${bban}2728${cc}`) % BigInt(97) === BigInt(1)) check = c
    }
    expect(ibanToAccount(`RS${String(check).padStart(2, '0')}${bban}`)).toBeNull()
  })
})

describe('non-string input', () => {
  it('gives null or false instead of a TypeError', () => {
    for (const value of [undefined, null, 845000000040484987, {}, []] as unknown as string[]) {
      expect(normalizeAccount(value)).toBeNull()
      expect(isAccountValid(value)).toBe(false)
      expect(accountToIban(value)).toBeNull()
      expect(ibanToAccount(value)).toBeNull()
    }
  })
})
