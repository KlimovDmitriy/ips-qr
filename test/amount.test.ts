import { describe, expect, it } from 'vitest'
import { formatIpsAmount } from '../src'
import { decimalPlaces } from '../src/amount'

describe('formatIpsAmount', () => {
  it('uses a decimal comma and two decimals', () => {
    expect(formatIpsAmount(1000)).toBe('1000,00')
    expect(formatIpsAmount(0.5)).toBe('0,50')
    expect(formatIpsAmount(1234.56)).toBe('1234,56')
    expect(formatIpsAmount(3596.13)).toBe('3596,13')
    expect(formatIpsAmount(0)).toBe('0,00')
    expect(formatIpsAmount(0.01)).toBe('0,01')
    expect(formatIpsAmount(999999999999.99)).toBe('999999999999,99')
  })

  it('rounds on the decimal value, not the binary one', () => {
    expect(formatIpsAmount(1.005)).toBe('1,01')
    expect(formatIpsAmount(2.675)).toBe('2,68')
    expect(formatIpsAmount(1.255)).toBe('1,26')
    expect(formatIpsAmount(8.345)).toBe('8,35')
    expect(formatIpsAmount(1.004)).toBe('1,00')
    expect(formatIpsAmount(1.994999)).toBe('1,99')
  })

  it('is not thrown off by floating-point noise', () => {
    expect(formatIpsAmount(0.1 + 0.2)).toBe('0,30')
    expect(formatIpsAmount(1.1 * 3)).toBe('3,30')
    expect(formatIpsAmount(19.99 * 100 / 100)).toBe('19,99')
    expect(formatIpsAmount(4.35 * 100)).toBe('435,00')
    expect(formatIpsAmount(0.07 * 100)).toBe('7,00')
  })

  it('handles tiny and large magnitudes that print in exponent form', () => {
    expect(formatIpsAmount(1e-7)).toBe('0,00')
    expect(formatIpsAmount(5e-3)).toBe('0,01')
    expect(formatIpsAmount(4e-3)).toBe('0,00')
    expect(formatIpsAmount(123456789012.345)).toBe('123456789012,35')
    expect(formatIpsAmount(1e21)).toBe('1000000000000000000000,00')
  })

  it('has no negative zero', () => {
    expect(formatIpsAmount(-0)).toBe('0,00')
    expect(formatIpsAmount(-0.001)).toBe('0,00')
    expect(formatIpsAmount(-1.5)).toBe('-1,50')
  })

  it('throws on NaN and infinity', () => {
    expect(() => formatIpsAmount(Number.NaN)).toThrow(RangeError)
    expect(() => formatIpsAmount(Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })
})

describe('decimalPlaces', () => {
  it('counts places in the decimal representation', () => {
    expect(decimalPlaces(10)).toBe(0)
    expect(decimalPlaces(10.5)).toBe(1)
    expect(decimalPlaces(10.50)).toBe(1)
    expect(decimalPlaces(0.01)).toBe(2)
    expect(decimalPlaces(1.005)).toBe(3)
    expect(decimalPlaces(0.1 + 0.2)).toBe(17)
    expect(decimalPlaces(1e-7)).toBe(7)
    expect(decimalPlaces(1e21)).toBe(0)
    expect(decimalPlaces(-1.25)).toBe(2)
  })

  it('throws on NaN and infinity', () => {
    expect(() => decimalPlaces(Number.NaN)).toThrow(RangeError)
  })
})
