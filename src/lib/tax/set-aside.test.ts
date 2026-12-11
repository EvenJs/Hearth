import { describe, expect, it } from 'vitest';
import { afterTaxIncomeCents, TAX_SET_ASIDE_PERCENT, taxSetAsideCents } from './set-aside';

// 期望值来自 business-rules.md R10.1b

describe('预留税款（R10.1b）', () => {
  it('R10.1b: rate is a flat 32%', () => {
    expect(TAX_SET_ASIDE_PERCENT).toBe(32);
  });

  it('R10.1b: pre-tax 5,000.00 sets aside 1,600.00', () => {
    expect(taxSetAsideCents(500000)).toBe(160000);
  });

  it('R10.1b: pre-tax 1.01 sets aside 0.32 (0.3232 rounded to the cent)', () => {
    expect(taxSetAsideCents(101)).toBe(32);
  });

  it('R10.1b: half a cent rounds up (0.25 × 32% = 0.08)', () => {
    expect(taxSetAsideCents(25)).toBe(8);
  });

  it('R10.1b: no pre-tax income sets aside 0', () => {
    expect(taxSetAsideCents(0)).toBe(0);
  });

  it('R10.1b: negative pre-tax income (B2B refunded) sets aside 0', () => {
    expect(taxSetAsideCents(-50000)).toBe(0);
  });
});

describe('税后收入（R10.1b）', () => {
  it('R10.1b: income 10,000.00 with 5,000.00 pre-tax → after-tax 8,400.00', () => {
    expect(afterTaxIncomeCents(1000000, 500000)).toBe(840000);
  });

  it('R10.1b: income with no pre-tax part is unchanged', () => {
    expect(afterTaxIncomeCents(300000, 0)).toBe(300000);
  });

  it('R10.1b: Tax (ATO) payment stays in income, so after-tax can be ≤ 0', () => {
    expect(afterTaxIncomeCents(-90000, 0)).toBe(-90000);
  });
});
