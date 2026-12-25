import { describe, it, expect } from 'vitest';
import { parseStrictCashAmount, roundMoney } from './currency';

describe('parseStrictCashAmount', () => {
  it('parses valid non-negative numbers with up to 2 decimal places', () => {
    expect(parseStrictCashAmount('0')).toBe(0);
    expect(parseStrictCashAmount('0.00')).toBe(0);
    expect(parseStrictCashAmount('100')).toBe(100);
    expect(parseStrictCashAmount('46.5')).toBe(46.5);
    expect(parseStrictCashAmount('46.55')).toBe(46.55);
    expect(parseStrictCashAmount('.5')).toBe(0.5);
    expect(parseStrictCashAmount('  250.25  ')).toBe(250.25);
  });

  it('rejects junk suffixes, non-numeric strings, negatives, scientific notation, and >2 decimals', () => {
    expect(parseStrictCashAmount('')).toBeNull();
    expect(parseStrictCashAmount('   ')).toBeNull();
    expect(parseStrictCashAmount('12abc')).toBeNull();
    expect(parseStrictCashAmount('abc')).toBeNull();
    expect(parseStrictCashAmount('-10')).toBeNull();
    expect(parseStrictCashAmount('+10')).toBeNull();
    expect(parseStrictCashAmount('12.')).toBeNull();
    expect(parseStrictCashAmount('.')).toBeNull();
    expect(parseStrictCashAmount('12.345')).toBeNull();
    expect(parseStrictCashAmount('1e5')).toBeNull();
    expect(parseStrictCashAmount('Infinity')).toBeNull();
  });

  it('roundMoney avoids floating-point drift', () => {
    expect(roundMoney(46.49999999999994)).toBe(46.5);
  });
});
