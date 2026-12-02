import { describe, expect, it } from 'vitest';
import {
  readFixture,
  readIngStatementFixture,
  readWestpacStatementFixture,
  toStatementLines,
} from '../../../tests/helpers/fixtures';
import {
  identifyIngStatementAccount,
  looksLikeIngStatement,
  parseIngStatement,
} from './ing-statement';

// 期望值来自 business-rules.md R1H、R1H.1 和 fixtures/cases/20-ing-statement.md
// fixture 是编的：ING Orange Everyday Male 尾号 0011，ING Savings Booster Male 尾号 0012（20 号另加的账户）

const SUFFIX = '0011';
const MAIN_TEXT = readFixture('ing-statement/everyday-2026-11.txt');

// 在 everyday-2026-11.txt 上改几处再解析。每个 from 必须正好出现一次，免得改错地方测试还通过
function parseEdited(edits: [from: string, to: string][], suffix: string | null = SUFFIX) {
  return parseIngStatement(toStatementLines(edit(edits)), suffix);
}

function edit(edits: [from: string, to: string][]) {
  let text = MAIN_TEXT;
  for (const [from, to] of edits) {
    expect(text.split(from)).toHaveLength(2);
    text = text.replace(from, to);
  }
  return text;
}

type Result = ReturnType<typeof parseIngStatement>;

function expectFailure(result: Result) {
  if (result.ok) throw new Error('期望解析失败，实际成功了');
  return result;
}

function expectSuccess(result: Result) {
  if (!result.ok) throw new Error(`期望解析成功，实际失败了: ${result.message}`);
  return result;
}

function rows(
  list: [date: string, amountCents: number, description: string, balanceCents: number][],
) {
  return list.map(([date, amountCents, description, balanceCents], i) => ({
    date,
    amountCents,
    description,
    balanceCents,
    rowIndex: i + 1,
  }));
}

// R1H.1 那张表：7 行，旧的在前，rowIndex 按输出顺序
const MAIN_ROWS = rows([
  ['2026-11-03', 10, 'TEST FRIEND', 10],
  ['2026-11-03', 199990, 'TEST FRIEND', 200000],
  ['2026-11-05', -150000, 'Transfer to Savings Booster', 50000],
  ['2026-11-12', 275000, 'ACME PTY LTD', 325000],
  ['2026-11-20', -200000, 'Transfer to Savings Booster', 125000],
  ['2026-11-28', 30000, 'Transfer from Savings Booster', 155000],
  ['2026-11-30', -30000, 'Transfer to Savings Booster', 125000],
]);

describe('parseIngStatement（R1H）', () => {
  describe('everyday-2026-11.txt（I1，R1H.1）', () => {
    const result = expectSuccess(parseIngStatement(toStatementLines(MAIN_TEXT), SUFFIX));

    it('R1H: I1 parses 7 rows oldest first, sign from the amount, rowIndex in output order', () => {
      expect(result.rows).toEqual(MAIN_ROWS);
    });

    it('R1H: I1 reads the closed period [periodFrom, periodTo], Brought Forward and Closing Balance', () => {
      expect(result.periodFrom).toBe('2026-07-01');
      expect(result.periodTo).toBe('2026-11-30');
      expect(result.openingCents).toBe(0);
      expect(result.closingCents).toBe(125000);
    });

    it('R1H: I1 the last day of the period (30 Nov) is in this statement', () => {
      expect(result.rows.at(-1)?.date).toBe('2026-11-30');
    });

    it('R1H: name, address, client number, BSB, account type and footer are not in any description', () => {
      const descriptions = result.rows.map((r) => r.description).join('\n');
      for (const text of [
        'MALE A TEST',
        'TEST STREET',
        '100000001',
        '999999',
        'Orange Everyday',
        'Page',
        'ING is',
      ]) {
        expect(descriptions).not.toContain(text);
      }
    });

    it('R1H: result does not contain the BSB or the full account number', () => {
      const json = JSON.stringify(result);
      expect(json).not.toContain('900000011');
      expect(json).not.toContain('999999');
    });
  });

  it('R1H: I2 booster-2026-11.txt parses 7 rows including three interest lines on the last day', () => {
    const result = expectSuccess(
      parseIngStatement(readIngStatementFixture('booster-2026-11.txt'), '0012'),
    );
    expect(result.rows).toEqual(
      rows([
        ['2026-11-05', 150000, 'Transfer from Orange Everyday', 150000],
        ['2026-11-20', 200000, 'Transfer from Orange Everyday', 350000],
        ['2026-11-28', -30000, 'Transfer to Orange Everyday', 320000],
        ['2026-11-30', 412, 'Interest Credit', 320412],
        ['2026-11-30', 685, 'Boost Interest Credit - Receipt 100001', 321097],
        ['2026-11-30', 103, 'Bonus Interest Credit - Receipt 100001', 321200],
        ['2026-11-30', 30000, 'Transfer from Orange Everyday', 351200],
      ]),
    );
    expect(result.openingCents).toBe(0);
    expect(result.closingCents).toBe(351200);
  });

  it('R1H: I3 booster-2026-10-empty.txt with no transactions is ok, Brought Forward equals Closing Balance', () => {
    const result = expectSuccess(
      parseIngStatement(readIngStatementFixture('booster-2026-10-empty.txt'), '0012'),
    );
    expect(result.rows).toEqual([]);
    expect(result.periodFrom).toBe('2026-07-01');
    expect(result.periodTo).toBe('2026-10-31');
    expect(result.openingCents).toBe(0);
    expect(result.closingCents).toBe(0);
  });

  it('R1H: a non-zero Brought Forward is the opening, thousands separators are removed', () => {
    const result = expectSuccess(
      parseEdited([
        ['Brought Forward  $0.00', 'Brought Forward  $1,000.00'],
        ['03 Nov 2026  TEST FRIEND  $0.10  $0.10', '03 Nov 2026  TEST FRIEND  $0.10  $1,000.10'],
        ['$1,999.90  $2,000.00', '$1,999.90  $3,000.00'],
        ['-$1,500.00  $500.00', '-$1,500.00  $1,500.00'],
        ['$2,750.00  $3,250.00', '$2,750.00  $4,250.00'],
        ['-$2,000.00  $1,250.00', '-$2,000.00  $2,250.00'],
        ['$300.00  $1,550.00', '$300.00  $2,550.00'],
        ['-$300.00  $1,250.00\n', '-$300.00  $2,250.00\n'],
        ['Closing Balance  $1,250.00', 'Closing Balance  $2,250.00'],
      ]),
    );
    expect(result.openingCents).toBe(100000);
    expect(result.closingCents).toBe(225000);
    expect(result.rows.map((r) => r.balanceCents)).toEqual([
      100010, 300000, 150000, 425000, 225000, 255000, 225000,
    ]);
  });

  it('R1H: a statement crossing the new year reads the year from each date', () => {
    const result = expectSuccess(
      parseIngStatement(
        toStatementLines(
          edit([
            ['Statement Start Date  01 Jul 2026', 'Statement Start Date  01 Dec 2026'],
            ['Statement End Date  30 Nov 2026', 'Statement End Date  05 Jan 2027'],
            ['28 Nov 2026  Transfer from', '31 Dec 2026  Transfer from'],
            ['30 Nov 2026  Transfer to', '02 Jan 2027  Transfer to'],
            ['03 Nov 2026  TEST FRIEND  $0.10', '03 Dec 2026  TEST FRIEND  $0.10'],
            ['03 Nov 2026  TEST FRIEND  $1,999.90', '03 Dec 2026  TEST FRIEND  $1,999.90'],
            ['05 Nov 2026', '05 Dec 2026'],
            ['12 Nov 2026', '12 Dec 2026'],
            ['20 Nov 2026', '20 Dec 2026'],
          ]),
        ),
        SUFFIX,
      ),
    );
    expect(result.periodTo).toBe('2027-01-05');
    expect(result.rows.slice(-2).map((r) => r.date)).toEqual(['2026-12-31', '2027-01-02']);
  });

  describe('检查', () => {
    it('R1H: I4 a balance that does not follow from the previous one fails with the row and page', () => {
      const failure = expectFailure(
        parseEdited([['$2,750.00  $3,250.00', '$2,750.00  $3,250.01']]),
      );
      expect(failure.message).toContain('第 4 笔余额接不上');
      expect(failure.page).toBe(1);
      expect(failure.index).toBe(4);
    });

    it('R1H: a wrong sign makes the balance not follow (the sign is not guessed from the balance)', () => {
      const failure = expectFailure(
        parseEdited([
          [
            '05 Nov 2026  Transfer to Savings Booster  -$1,500.00',
            '05 Nov 2026  Transfer to Savings Booster  $1,500.00',
          ],
        ]),
      );
      expect(failure.message).toContain('第 3 笔余额接不上');
      expect(failure.index).toBe(3);
    });

    it('R1H: last balance differs from Closing Balance', () => {
      const failure = expectFailure(
        parseEdited([['Closing Balance  $1,250.00', 'Closing Balance  $1,250.01']]),
      );
      expect(failure.message).toContain('Closing Balance');
      expect(failure.page).toBeNull();
    });

    it('R1H: no transactions but Brought Forward differs from Closing Balance', () => {
      const text = readFixture('ing-statement/booster-2026-10-empty.txt').replace(
        'Closing Balance  $0.00',
        'Closing Balance  $1.00',
      );
      const failure = expectFailure(parseIngStatement(toStatementLines(text), '0012'));
      expect(failure.message).toContain('没有交易');
    });

    it('R1H: I5 an overdrawn Brought Forward (-$x) fails', () => {
      const failure = expectFailure(
        parseEdited([['Brought Forward  $0.00', 'Brought Forward  -$5.00']]),
      );
      expect(failure.message).toBe('没见过透支的对账单');
    });

    it('R1H: an overdrawn Closing Balance fails too', () => {
      const failure = expectFailure(
        parseEdited([['Closing Balance  $1,250.00', 'Closing Balance  -$1,250.00']]),
      );
      expect(failure.message).toBe('没见过透支的对账单');
    });

    it('R1H: an overdrawn balance on a transaction fails too', () => {
      const failure = expectFailure(parseEdited([['-$1,500.00  $500.00', '-$1,500.00  -$500.00']]));
      expect(failure.message).toBe('没见过透支的对账单');
    });

    it('R1H: a zero amount fails', () => {
      const failure = expectFailure(parseEdited([['$0.10  $0.10', '$0.00  $0.00']]));
      expect(failure.message).toContain('第 1 笔');
      expect(failure.index).toBe(1);
    });
  });

  describe('账号尾号', () => {
    it('R1H: I6 a statement of another account fails without the BSB or full account number in the message', () => {
      const failure = expectFailure(parseEdited([], '0012'));
      expect(failure.message).toBe('这份对账单不是这个账户的');
      expect(failure.message).not.toContain('900000011');
    });

    it('R1H: account without number_suffix fails and asks to fill it in account settings', () => {
      const failure = expectFailure(parseEdited([], null));
      expect(failure.message).toContain('尾号');
    });

    it('R1H: a 6-digit suffix matching the end of the account number is accepted', () => {
      expectSuccess(parseEdited([], '000011'));
    });

    it('R1H: I7 without the ACC: line fails', () => {
      const failure = expectFailure(parseEdited([['ACC:900000011\n', '']]));
      expect(failure.message).toBe('找不到账号');
    });

    it('R1H: an ACC: line that is not 9 digits fails', () => {
      const failure = expectFailure(parseEdited([['ACC:900000011', 'ACC:90000011']]));
      expect(failure.message).toBe('找不到账号');
    });
  });

  describe('交易', () => {
    it('R1H: I8 a line that is not a transaction fails on the line under the previous transaction', () => {
      const failure = expectFailure(
        parseEdited([
          [
            '12 Nov 2026  ACME PTY LTD  $2,750.00  $3,250.00',
            '12 Nov 2026  ACME PTY LTD  $2,750.00  $3,250.00\nSALARY NOVEMBER',
          ],
        ]),
      );
      expect(failure.message).toBe('交易表里第 4 笔下面有一行认不出来');
      expect(failure.page).toBe(1);
      expect(failure.index).toBe(4);
      expect(failure.message).not.toContain('SALARY');
    });

    it('R1H: an unknown line right under Brought Forward says Brought Forward 下面', () => {
      const failure = expectFailure(
        parseEdited([['Brought Forward  $0.00', 'Brought Forward  $0.00\nsomething else']]),
      );
      expect(failure.message).toBe('交易表里 Brought Forward 下面有一行认不出来');
      expect(failure.index).toBeNull();
    });

    it('R1H: a line between the table header and Brought Forward fails', () => {
      const failure = expectFailure(
        parseEdited([['Balance($)\nBrought Forward', 'Balance($)\nsomething\nBrought Forward']]),
      );
      expect(failure.message).toBe('找不到 Brought Forward');
    });

    it('R1H: without Closing Balance fails', () => {
      const failure = expectFailure(parseEdited([['Closing Balance  $1,250.00\n', '']]));
      expect(failure.message).toBe('找不到 Closing Balance');
    });

    it('R1H: I9 a table spanning pages fails, page is the header page, index null', () => {
      const failure = expectFailure(parseEdited([['20 Nov 2026', '<<<PAGE>>>\n20 Nov 2026']]));
      expect(failure.message).toBe('交易表跨页了，还没见过跨页的 ING 对账单');
      expect(failure.page).toBe(1);
      expect(failure.index).toBeNull();
    });

    it('R1H: a date earlier than the previous transaction fails', () => {
      const failure = expectFailure(parseEdited([['12 Nov 2026', '04 Nov 2026']]));
      expect(failure.message).toContain('第 4 笔的日期比上一笔早');
      expect(failure.index).toBe(4);
    });

    it('R1H: a date outside the period fails', () => {
      const failure = expectFailure(
        parseEdited([['Statement End Date  30 Nov 2026', 'Statement End Date  29 Nov 2026']]),
      );
      expect(failure.message).toContain('第 7 笔的日期不在账期里');
    });

    it('R1H: an invalid date fails', () => {
      const failure = expectFailure(parseEdited([['12 Nov 2026', '31 Nov 2026']]));
      expect(failure.message).toContain('第 4 笔的日期不对');
    });

    it('R1H: an unknown month abbreviation makes the line unrecognised', () => {
      const failure = expectFailure(parseEdited([['12 Nov 2026', '12 Sept 2026']]));
      expect(failure.message).toBe('交易表里第 3 笔下面有一行认不出来');
    });
  });

  describe('账期', () => {
    it('R1H: without Statement Start Date fails', () => {
      const failure = expectFailure(parseEdited([['  Statement Start Date  01 Jul 2026', '']]));
      expect(failure.message).toBe('找不到账期');
    });

    it('R1H: a start date after the end date fails', () => {
      const failure = expectFailure(
        parseEdited([['Statement Start Date  01 Jul 2026', 'Statement Start Date  01 Dec 2026']]),
      );
      expect(failure.message).toContain('账期不对');
    });

    it('R1H: a period of 12 months or more fails', () => {
      const failure = expectFailure(
        parseEdited([['Statement Start Date  01 Jul 2026', 'Statement Start Date  30 Nov 2025']]),
      );
      expect(failure.message).toBe('账期超过 12 个月，还没见过这么长的 ING 对账单');
    });

    it('R1H: a period just under 12 months is fine', () => {
      expectSuccess(
        parseEdited([['Statement Start Date  01 Jul 2026', 'Statement Start Date  01 Dec 2025']]),
      );
    });
  });

  describe('认格式', () => {
    it('R1H: without the ING footer line it is not an ING statement', () => {
      const failure = expectFailure(
        parseEdited([['ING is a business name of ING Bank (Australia) Limited\n', '']]),
      );
      expect(failure.message).toBe('这不像 ING 对账单');
    });

    it('R1H: without the table header it is not an ING statement', () => {
      const failure = expectFailure(
        parseEdited([['Date  Description  Deposit($)  Withdrawal($)  Balance($)\n', '']]),
      );
      expect(failure.message).toBe('这不像 ING 对账单');
    });
  });
});

describe('looksLikeIngStatement（R1H 认格式）', () => {
  it('R1H: the three ING fixtures look like ING', () => {
    for (const name of [
      'everyday-2026-11.txt',
      'booster-2026-11.txt',
      'booster-2026-10-empty.txt',
    ] as const) {
      expect(looksLikeIngStatement(readIngStatementFixture(name))).toBe(true);
    }
  });

  it('R1H: a Westpac statement does not look like ING', () => {
    expect(looksLikeIngStatement(readWestpacStatementFixture('choice-2026-11.txt'))).toBe(false);
  });

  it('R1H: without Brought Forward it does not look like ING', () => {
    expect(
      looksLikeIngStatement(toStatementLines(MAIN_TEXT.replace('Brought Forward  $0.00\n', ''))),
    ).toBe(false);
  });
});

describe('identifyIngStatementAccount（R1H 自动认账户）', () => {
  const lines = toStatementLines(MAIN_TEXT);
  const everyday = { id: 'acc:everyday', numberSuffix: '0011' };
  const booster = { id: 'acc:booster', numberSuffix: '0012' };

  it('R1H: I10 exactly one ING account with a matching suffix', () => {
    expect(identifyIngStatementAccount(lines, [everyday, booster])).toEqual({
      ok: true,
      accountId: everyday.id,
    });
  });

  it('R1H: no matching account says which last 4 digits to fill in', () => {
    expect(identifyIngStatementAccount(lines, [booster])).toEqual({
      ok: false,
      message: '找不到尾号是 0011 的 ING 账户，先去账户设置填上尾号',
    });
  });

  it('R1H: two matching accounts ask for a longer suffix', () => {
    const other = { id: 'acc:other', numberSuffix: '011' };
    expect(identifyIngStatementAccount(lines, [everyday, other])).toEqual({
      ok: false,
      message: '有 2 个 ING 账户的尾号都对得上，去账户设置把尾号填长一点',
    });
  });

  it('R1H: accounts without a suffix are skipped', () => {
    expect(identifyIngStatementAccount(lines, [{ id: 'x', numberSuffix: null }, everyday])).toEqual(
      {
        ok: true,
        accountId: everyday.id,
      },
    );
  });

  it('R1H: not an ING statement', () => {
    expect(
      identifyIngStatementAccount(readWestpacStatementFixture('choice-2026-11.txt'), [everyday]),
    ).toEqual({ ok: false, message: '这不像 ING 对账单' });
  });
});
