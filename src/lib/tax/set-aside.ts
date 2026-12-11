// 预留税款和税后收入（business-rules.md R10.1b）
// 只是估个数，不按税率表分档：精确的年底补税见 R14（estimate.ts）
// 纯函数，不 import 数据库和 Next.js

// R10.1b：30% 档 + 2% Medicare，固定一个数
export const TAX_SET_ASIDE_PERCENT = 32;

// R10.1b：max(0, 税前收入) × 32%，四舍五入到分。只用整数运算
export function taxSetAsideCents(preTaxIncomeCents: number): number {
  if (preTaxIncomeCents <= 0) return 0;
  return Math.floor((preTaxIncomeCents * TAX_SET_ASIDE_PERCENT + 50) / 100);
}

// R10.1b：税后收入 = 收入 − 预留税款。收入照旧含 Tax (ATO) 的负数
export function afterTaxIncomeCents(incomeCents: number, preTaxIncomeCents: number): number {
  return incomeCents - taxSetAsideCents(preTaxIncomeCents);
}
