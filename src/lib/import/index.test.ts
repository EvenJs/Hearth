import { describe, expect, it } from 'vitest';
import {
  readAnzPlusStatementFixture,
  readBoqStatementFixture,
  readCbaStatementFixture,
  readFixture,
  readIngStatementFixture,
  readStatementFixture,
  readWestpacStatementFixture,
} from '../../../tests/helpers/fixtures';
import {
  identifyBankStatement,
  parseBankCsv,
  parseBankStatement,
  statementBank,
  statementPeriod,
} from './index';

// 期望值来自 business-rules.md R1、R1.0-6、R1C、R1D 和 fixtures/README.md（P9）、
// fixtures/cases/08-anz-statement.md（S1、S11）、10-anz-plus-statement.md（B1、B3、B4）、
// 13-cba-statement.md（C22、D1、D3、D8、D10）、18-boq-westpac-statement.md（W24、Q31、WD1、WD3、WD6 到 WD8、
// QD1、QD6 到 QD8）、20-ing-statement.md（ID1 到 ID4）

describe('parseBankCsv（R1 按 bank 选解析器）', () => {
  it('R1: anz uses the ANZ parser', () => {
    const result = parseBankCsv('anz', readFixture('anz/joint-2026-09.csv'));
    expect(result.ok && result.rows).toHaveLength(19);
  });

  it('R1: cba uses the CBA parser', () => {
    const result = parseBankCsv('cba', readFixture('cba/female-2026-09.csv'));
    expect(result.ok && result.rows).toHaveLength(20);
  });

  it.each(['anz_plus', 'boq', 'westpac', 'ing', 'cash', 'other'] as const)('R1: %s cannot import CSV (P9)', (bank) => {
    const result = parseBankCsv(bank, readFixture('anz/joint-2026-09.csv'));
    expect(result).toEqual({ ok: false, message: '这个账户不能导入 CSV', line: null });
  });

  it('R1.0-6: a bad row fails the whole file with its line number', () => {
    const result = parseBankCsv('anz', readFixture('anz/invalid-date.csv'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.line).toBe(1);
    expect(result.message).toMatch(/第 1 行/);
  });

  it('R1: a file with no rows is an error', () => {
    expect(parseBankCsv('anz', '\r\n')).toEqual({
      ok: false,
      message: '文件里没有交易',
      line: null,
    });
  });
});

// M8.5-5、M9.5-9、M9.6：PDF 对账单按格式六选一（R1H 认格式），都不像 → null
describe('statementBank（R1C 到 R1H 六选一）', () => {
  it('R1E / C22: CBA, ANZ and ANZ Plus statements each go to their own parser', () => {
    expect(statementBank(readCbaStatementFixture('female-2026-09.txt'))).toBe('cba');
    expect(statementBank(readStatementFixture('joint-2026-09.txt'))).toBe('anz');
    expect(statementBank(readAnzPlusStatementFixture('growth-2026-09.txt'))).toBe('anz_plus');
  });

  it('R1F / Q31, R1G / W24: BOQ and Westpac statements each go to their own parser', () => {
    expect(statementBank(readBoqStatementFixture('everyday-2026-11.txt'))).toBe('boq');
    expect(statementBank(readBoqStatementFixture('saver-2026-11.txt'))).toBe('boq');
    expect(statementBank(readWestpacStatementFixture('choice-2026-11.txt'))).toBe('westpac');
    expect(statementBank(readWestpacStatementFixture('life-2026-11.txt'))).toBe('westpac');
  });

  it('R1H / ID1: ING Orange Everyday and Savings Booster statements go to the ING parser', () => {
    expect(statementBank(readIngStatementFixture('everyday-2026-11.txt'))).toBe('ing');
    expect(statementBank(readIngStatementFixture('booster-2026-11.txt'))).toBe('ing');
    expect(statementBank(readIngStatementFixture('booster-2026-10-empty.txt'))).toBe('ing');
  });

  it('R1E / C22: a text that looks like none of them → null', () => {
    expect(statementBank([{ page: 1, text: 'Hello' }])).toBeNull();
  });

  it('R1E: a CBA statement with 0 transactions is still cba', () => {
    expect(statementBank(readCbaStatementFixture('female-2026-10.txt'))).toBe('cba');
  });
});

// fixtures/README.md 的家庭账户 + 18 号的 4 个 + 20 号的 2 个（都没归档）
const ACCOUNTS = [
  { id: 'joint', bank: 'anz', numberSuffix: '0001' },
  { id: 'male', bank: 'anz', numberSuffix: '0002' },
  { id: 'female', bank: 'cba', numberSuffix: '0003' },
  { id: 'plus', bank: 'anz_plus', numberSuffix: '0004' },
  { id: 'everyday', bank: 'boq', numberSuffix: '0007' },
  { id: 'saver', bank: 'boq', numberSuffix: '0008' },
  { id: 'choice', bank: 'westpac', numberSuffix: '005' },
  { id: 'life', bank: 'westpac', numberSuffix: '006' },
  { id: 'orange', bank: 'ing', numberSuffix: '0011' },
  { id: 'booster', bank: 'ing', numberSuffix: '0012' },
] as const;

describe('identifyBankStatement（R1C 到 R1H 自动认账户，几家不混着找）', () => {
  it('R1C / S11: an ANZ statement → ANZ Joint', () => {
    expect(identifyBankStatement(readStatementFixture('joint-2026-09.txt'), ACCOUNTS)).toEqual({
      ok: true,
      accountId: 'joint',
    });
  });

  it('R1D / B1: an ANZ Plus statement → ANZ Plus Male', () => {
    expect(
      identifyBankStatement(readAnzPlusStatementFixture('growth-2026-09.txt'), ACCOUNTS),
    ).toEqual({ ok: true, accountId: 'plus' });
  });

  it('R1D / B4: wrong-account.txt (…0002) does not pick ANZ Male', () => {
    expect(
      identifyBankStatement(readAnzPlusStatementFixture('wrong-account.txt'), ACCOUNTS),
    ).toEqual({ ok: false, message: '找不到尾号是 0002 的 ANZ Plus 账户，先去账户设置填上尾号' });
  });

  it('R1C: an ANZ statement does not pick an ANZ Plus account with the same suffix', () => {
    expect(
      identifyBankStatement(readStatementFixture('joint-2026-09.txt'), [
        { id: 'plus', bank: 'anz_plus', numberSuffix: '0001' },
      ]),
    ).toEqual({ ok: false, message: '找不到尾号是 0001 的 ANZ 账户，先去账户设置填上尾号' });
  });

  it('R1E / D1: a CBA statement → CBA Female', () => {
    expect(identifyBankStatement(readCbaStatementFixture('female-2026-09.txt'), ACCOUNTS)).toEqual({
      ok: true,
      accountId: 'female',
    });
  });

  it('R1E / D8: wrong-account.txt (…0002) does not pick ANZ Male', () => {
    expect(
      identifyBankStatement(readCbaStatementFixture('wrong-account.txt'), ACCOUNTS),
    ).toEqual({ ok: false, message: '找不到尾号是 0002 的 CBA 账户，先去账户设置填上尾号' });
  });

  it('R1E / D10: two CBA accounts match the suffix → fail', () => {
    expect(
      identifyBankStatement(readCbaStatementFixture('female-2026-09.txt'), [
        ...ACCOUNTS,
        { id: 'female2', bank: 'cba', numberSuffix: '00003' },
      ]),
    ).toEqual({ ok: false, message: '有 2 个 CBA 账户的尾号都对得上，去账户设置把尾号填长一点' });
  });

  it.each([
    ['QD1', readBoqStatementFixture('everyday-2026-11.txt'), 'everyday'],
    ['QD6', readBoqStatementFixture('saver-2026-11.txt'), 'saver'],
    ['WD1', readWestpacStatementFixture('choice-2026-11.txt'), 'choice'],
    ['WD8', readWestpacStatementFixture('life-2026-11.txt'), 'life'],
  ])('R1F / R1G %s: picks the account by suffix within the same bank', (_id, lines, accountId) => {
    expect(identifyBankStatement(lines, ACCOUNTS)).toEqual({ ok: true, accountId });
  });

  it('R1F / QD7: BOQ wrong-account.txt (…0002) does not pick ANZ Male', () => {
    expect(identifyBankStatement(readBoqStatementFixture('wrong-account.txt'), ACCOUNTS)).toEqual({
      ok: false,
      message: '找不到尾号是 0002 的 BOQ 账户，先去账户设置填上尾号',
    });
  });

  it('R1G / WD6: Westpac wrong-account.txt (…0002) does not pick ANZ Male', () => {
    expect(
      identifyBankStatement(readWestpacStatementFixture('wrong-account.txt'), ACCOUNTS),
    ).toEqual({
      ok: false,
      message: '找不到尾号是 0002 的 Westpac 账户，先去账户设置填上尾号',
    });
  });

  it('R1F / QD8: two BOQ accounts match the suffix → fail', () => {
    expect(
      identifyBankStatement(readBoqStatementFixture('everyday-2026-11.txt'), [
        ...ACCOUNTS,
        { id: 'everyday2', bank: 'boq', numberSuffix: '00007' },
      ]),
    ).toEqual({ ok: false, message: '有 2 个 BOQ 账户的尾号都对得上，去账户设置把尾号填长一点' });
  });

  it('R1G / WD7: two Westpac accounts match the suffix → fail', () => {
    expect(
      identifyBankStatement(readWestpacStatementFixture('choice-2026-11.txt'), [
        ...ACCOUNTS,
        { id: 'choice2', bank: 'westpac', numberSuffix: '0005' },
      ]),
    ).toEqual({
      ok: false,
      message: '有 2 个 Westpac 账户的尾号都对得上，去账户设置把尾号填长一点',
    });
  });

  it('R1F / R1G: a BOQ statement does not pick a Westpac account with the same suffix', () => {
    expect(
      identifyBankStatement(readBoqStatementFixture('everyday-2026-11.txt'), [
        { id: 'w', bank: 'westpac', numberSuffix: '0007' },
      ]),
    ).toEqual({ ok: false, message: '找不到尾号是 0007 的 BOQ 账户，先去账户设置填上尾号' });
  });

  it.each([
    ['ID2', 'everyday-2026-11.txt', 'orange'],
    ['ID2', 'booster-2026-11.txt', 'booster'],
  ] as const)('R1H %s: %s picks the ING account by suffix', (_id, name, accountId) => {
    expect(identifyBankStatement(readIngStatementFixture(name), ACCOUNTS)).toEqual({
      ok: true,
      accountId,
    });
  });

  it('R1H / ID3: an ING statement does not pick a non-ING account with the same suffix', () => {
    expect(
      identifyBankStatement(readIngStatementFixture('everyday-2026-11.txt'), [
        { id: 'w', bank: 'boq', numberSuffix: '0011' },
      ]),
    ).toEqual({ ok: false, message: '找不到尾号是 0011 的 ING 账户，先去账户设置填上尾号' });
  });

  it('R1F / Q31: a text that looks like none of them → fail', () => {
    expect(identifyBankStatement([{ page: 1, text: 'Hello' }], ACCOUNTS)).toEqual({
      ok: false,
      message: '认不出这份对账单，只支持 ANZ、ANZ Plus、CBA、BOQ、Westpac、ING 的 PDF 对账单',
    });
  });
});

describe('parseBankStatement（R1C / R1D / R1E 按 bank 选解析器）', () => {
  it('R1C / S1: anz → 19 rows, batch date_from is the day after periodFrom', () => {
    const r = parseBankStatement('anz', readStatementFixture('joint-2026-09.txt'), '0001');
    if (!r.ok) throw new Error(r.message);
    expect(r.rows).toHaveLength(19);
    expect(r.rows.every((row) => row.balanceCents === null)).toBe(true);
    expect({ dateFrom: r.dateFrom, dateTo: r.dateTo }).toEqual({
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
    });
  });

  it('R1D / B1: anz_plus → 4 rows with balances, batch date_from = periodFrom', () => {
    const r = parseBankStatement(
      'anz_plus',
      readAnzPlusStatementFixture('growth-2026-09.txt'),
      '0004',
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.rows.map((row) => row.balanceCents)).toEqual([1100000, 1070000, 1070500, 1072500]);
    expect(r).toMatchObject({
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
      openingCents: 1000000,
      closingCents: 1072500,
    });
  });

  it('R1D / B3: anz_plus with 0 transactions still succeeds', () => {
    const r = parseBankStatement(
      'anz_plus',
      readAnzPlusStatementFixture('growth-2026-10.txt'),
      '0004',
    );
    expect(r).toMatchObject({ ok: true, rows: [], dateFrom: '2026-10-01', dateTo: '2026-10-31' });
  });

  it('R1D / A6: failures keep page and index', () => {
    const r = parseBankStatement(
      'anz_plus',
      readAnzPlusStatementFixture('broken-balance.txt'),
      '0004',
    );
    expect(r).toMatchObject({ ok: false, page: 1, index: 3 });
  });

  it('R1: the parser follows the bank, an ANZ Plus statement on an ANZ account fails', () => {
    const r = parseBankStatement('anz', readAnzPlusStatementFixture('growth-2026-09.txt'), '0004');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('找不到对账单标题');
  });

  it('R1E / D1: cba → 20 rows with balances, batch date_from = periodFrom (closed period)', () => {
    const r = parseBankStatement('cba', readCbaStatementFixture('female-2026-09.txt'), '0003');
    if (!r.ok) throw new Error(r.message);
    expect(r.rows).toHaveLength(20);
    expect(r.rows.every((row) => row.balanceCents !== null)).toBe(true);
    expect(r).toMatchObject({
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
      openingCents: 1000000,
      closingCents: 1156159,
    });
  });

  it('R1E / D3: cba with 0 transactions still succeeds', () => {
    const r = parseBankStatement('cba', readCbaStatementFixture('female-2026-10.txt'), '0003');
    expect(r).toMatchObject({ ok: true, rows: [], dateFrom: '2026-10-01', dateTo: '2026-10-31' });
  });

  it('R1E / C5: cba failures keep page and index', () => {
    const r = parseBankStatement('cba', readCbaStatementFixture('broken-balance.txt'), '0003');
    expect(r).toMatchObject({ ok: false, page: 2, index: 2 });
  });

  it('R1F / QD1: boq → 10 rows with balances, batch date_from = periodFrom (closed period)', () => {
    const r = parseBankStatement('boq', readBoqStatementFixture('everyday-2026-11.txt'), '0007');
    if (!r.ok) throw new Error(r.message);
    expect(r.rows).toHaveLength(10);
    expect(r.rows.every((row) => row.balanceCents !== null)).toBe(true);
    expect(r).toMatchObject({
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      openingCents: 0,
      closingCents: 198750,
    });
  });

  it('R1G / WD1: westpac → 5 rows, batch date_from = periodFrom', () => {
    const r = parseBankStatement('westpac', readWestpacStatementFixture('choice-2026-11.txt'), '005');
    if (!r.ok) throw new Error(r.message);
    expect(r.rows).toHaveLength(5);
    expect(r).toMatchObject({
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      openingCents: 100000,
      closingCents: 246355,
    });
  });

  it('R1G / WD3: westpac one-day statement → date_from = date_to', () => {
    const r = parseBankStatement('westpac', readWestpacStatementFixture('one-day.txt'), '005');
    expect(r).toMatchObject({ ok: true, dateFrom: '2026-11-03', dateTo: '2026-11-03' });
  });

  it('R1H / ID4: ing → 7 rows, batch date_from = periodFrom (closed interval)', () => {
    const r = parseBankStatement('ing', readIngStatementFixture('everyday-2026-11.txt'), '0011');
    if (!r.ok) throw new Error(r.message);
    expect(r.rows).toHaveLength(7);
    expect(r).toMatchObject({
      dateFrom: '2026-07-01',
      dateTo: '2026-11-30',
      openingCents: 0,
      closingCents: 125000,
    });
  });

  it('R1F: boq failures keep page and index (Q9)', () => {
    const r = parseBankStatement('boq', readBoqStatementFixture('broken-balance.txt'), '0007');
    expect(r).toMatchObject({ ok: false, page: 2, index: 3 });
  });

  it.each(['cash', 'other'] as const)('R1: %s cannot import a PDF statement', (bank) => {
    expect(
      parseBankStatement(bank, readAnzPlusStatementFixture('growth-2026-09.txt'), '0004'),
    ).toEqual({ ok: false, message: '这个账户不能导入 PDF 对账单', page: null, index: null });
  });
});

// 结果页、历史页显示纸面对账单印的账期
describe('statementPeriod（R1C / R1D / R1E 页面显示的账期）', () => {
  it('R1C: anz batch date_from 2026-09-01 → printed period starts 2026-08-31', () => {
    expect(statementPeriod('anz', '2026-09-01', '2026-09-30')).toEqual({
      from: '2026-08-31',
      to: '2026-09-30',
    });
  });

  it('R1D: anz_plus batch date_from is the printed periodFrom, unchanged', () => {
    expect(statementPeriod('anz_plus', '2026-09-01', '2026-09-30')).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
    });
  });

  it.each(['boq', 'westpac', 'ing'] as const)('R1F / R1G / R1H: %s batch date_from is the printed periodFrom, unchanged', (bank) => {
    expect(statementPeriod(bank, '2026-11-01', '2026-11-30')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('R1E: cba batch date_from is the printed periodFrom, unchanged', () => {
    expect(statementPeriod('cba', '2026-12-16', '2027-01-15')).toEqual({
      from: '2026-12-16',
      to: '2027-01-15',
    });
  });
});
