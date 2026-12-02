// ING PDF 对账单解析（business-rules.md R1H 第二层）
// 输入是 src/server/pdf/ 读出来的行 { page, text }[]，输出和 R1G 一样的形状
// 不抛错，返回结果对象。任何一条检查不过，整份失败，什么都不返回
// 纯函数，不 import 数据库和 Next.js
import type { StatementLine } from './anz-statement';
import { parseAuDate } from '@/lib/rules/date';
import { formatAud, parseAmountToCents, parseBalanceToCents } from '@/lib/rules/money';
import type { ParsedRow } from '@/lib/rules/types';

export type ParseIngStatementResult =
  | {
      ok: true;
      rows: ParsedRow[]; // 旧的在前（就是表里的顺序，R1H，同 R1G）。balanceCents 是每笔余额（R4.1）
      periodFrom: string; // YYYY-MM-DD，账期是闭区间 [periodFrom, periodTo]（R1H，同 R1D 到 R1G）
      periodTo: string;
      openingCents: number;
      closingCents: number;
    }
  | {
      ok: false;
      message: string; // 不含 BSB、客户号和完整账号，最多带后 4 位
      page: number | null; // 出错交易所在的页，和交易无关的错误为 null
      index: number | null; // 这一页的第几笔，从 1 开始
    };

// R1H 日期：DD Mon YYYY，月份三个字母首字母大写
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE = `(\\d{2}) (${MONTHS.join('|')}) (\\d{4})`;

// 金额：$1,234.56，前面可以有 -（取出、透支）。千分位逗号可有可无
const MONEY = '(-?)\\$((?:\\d{1,3}(?:,\\d{3})+|\\d+)\\.\\d{2})';

// R1H 认格式：页脚整行 + 有表头 + 有 Brought Forward
const FOOTER = 'ING is a business name of ING Bank (Australia) Limited';
const NOT_ING_MESSAGE = '这不像 ING 对账单';

// R1H 账期：表头之前，以 Statement Start Date / Statement End Date 加日期结尾的第一行
const PERIOD_START = new RegExp(`(?:^|\\s)Statement Start Date\\s+${DATE}$`);
const PERIOD_END = new RegExp(`(?:^|\\s)Statement End Date\\s+${DATE}$`);

// R1H 账号：表头之前，整行 ACC: 加 9 位数字
const ACCOUNT_LINE = /^ACC:(\d{9})$/;

// R1H 交易表
const TABLE_HEADER = /^Date\s+Description\s+Deposit\(\$\)\s+Withdrawal\(\$\)\s+Balance\(\$\)$/;
const OPENING_ROW = new RegExp(`^Brought Forward\\s+${MONEY}$`);
const CLOSING_ROW = new RegExp(`^Closing Balance\\s+${MONEY}$`);
// 一笔一行：DD Mon YYYY  描述  金额  余额
const TRANSACTION = new RegExp(`^${DATE} {2}(.+?)\\s+${MONEY}\\s+${MONEY}$`);

const OVERDRAFT_MESSAGE = '没见过透支的对账单';

class StatementError extends Error {
  constructor(
    message: string,
    readonly page: number | null = null,
    readonly index: number | null = null,
  ) {
    super(message);
  }
}

type Position = { page: number; index: number }; // index：这一页的第几笔，从 1 开始

type Transaction = Position & {
  date: string;
  amountCents: number; // 带正负号，存入正、取出负
  balanceCents: number;
  description: string;
};

export function parseIngStatement(
  lines: readonly StatementLine[],
  accountSuffix: string | null,
): ParseIngStatementResult {
  try {
    return parse(cleanLines(lines), accountSuffix);
  } catch (error) {
    if (error instanceof StatementError) {
      return { ok: false, message: error.message, page: error.page, index: error.index };
    }
    throw error;
  }
}

// R1H 认格式（自动选解析器用）
export function looksLikeIngStatement(lines: readonly StatementLine[]): boolean {
  return isIng(cleanLines(lines));
}

// R1H 自动认账户（照 R1G）：在调用方给的账户（没归档的 ING）里，找 number_suffix 和对账单账号尾部对得上的
// BSB 和账号不返回；错误信息里只带后 4 位
export function identifyIngStatementAccount(
  lines: readonly StatementLine[],
  accounts: readonly { id: string; numberSuffix: string | null }[],
): { ok: true; accountId: string } | { ok: false; message: string } {
  const cleaned = cleanLines(lines);
  if (!isIng(cleaned)) return { ok: false, message: NOT_ING_MESSAGE };
  const headerAt = cleaned.findIndex((l) => TABLE_HEADER.test(l.text));
  let digits: string;
  try {
    digits = readAccountDigits(cleaned.slice(0, headerAt));
  } catch (error) {
    if (error instanceof StatementError) return { ok: false, message: error.message };
    throw error;
  }

  const matches = accounts.filter((a) => a.numberSuffix && digits.endsWith(a.numberSuffix));
  if (matches.length === 1) return { ok: true, accountId: matches[0].id };
  if (matches.length === 0) {
    return {
      ok: false,
      message: `找不到尾号是 ${digits.slice(-4)} 的 ING 账户，先去账户设置填上尾号`,
    };
  }
  return {
    ok: false,
    message: `有 ${matches.length} 个 ING 账户的尾号都对得上，去账户设置把尾号填长一点`,
  };
}

// 去首尾空白，空行跳过
function cleanLines(lines: readonly StatementLine[]): StatementLine[] {
  return lines.map((l) => ({ page: l.page, text: l.text.trim() })).filter((l) => l.text !== '');
}

// R1H 认格式：三条缺一条就不是
function isIng(lines: StatementLine[]): boolean {
  return (
    lines.some((l) => l.text === FOOTER) &&
    lines.some((l) => TABLE_HEADER.test(l.text)) &&
    lines.some((l) => OPENING_ROW.test(l.text))
  );
}

function parse(lines: StatementLine[], accountSuffix: string | null): ParseIngStatementResult {
  if (!isIng(lines)) throw new StatementError(NOT_ING_MESSAGE);
  const headerAt = lines.findIndex((l) => TABLE_HEADER.test(l.text));
  const beforeHeader = lines.slice(0, headerAt);

  const { periodFrom, periodTo } = readPeriod(beforeHeader);

  // R1H：账号只拿来核对，不返回、不写进错误信息
  if (!accountSuffix) {
    throw new StatementError('这个账户还没填账号尾号，先去账户设置填，才能核对对账单');
  }
  if (!readAccountDigits(beforeHeader).endsWith(accountSuffix)) {
    throw new StatementError('这份对账单不是这个账户的');
  }

  // R1H：表头下面紧挨着 Brought Forward，后面某一行是 Closing Balance
  const openingAt = headerAt + 1;
  const opening = readBalanceRow(lines[openingAt], OPENING_ROW);
  if (opening === null) throw new StatementError('找不到 Brought Forward');
  const closingOffset = lines.slice(openingAt + 1).findIndex((l) => CLOSING_ROW.test(l.text));
  if (closingOffset === -1) throw new StatementError('找不到 Closing Balance');
  const closingAt = openingAt + 1 + closingOffset;
  const closing = readBalanceRow(lines[closingAt], CLOSING_ROW);
  if (closing === null) throw new StatementError('找不到 Closing Balance');

  // R1H：表头到表底必须在同一页，先查这一条再逐笔读
  if (lines[closingAt].page !== lines[openingAt].page) {
    throw new StatementError('交易表跨页了，还没见过跨页的 ING 对账单', lines[headerAt].page, null);
  }

  const transactions = readTable(
    lines.slice(openingAt + 1, closingAt),
    lines[openingAt].page,
    periodFrom,
    periodTo,
  );

  // R1H：方向看金额的正负号，再核对"期初 + 逐笔 = 每一笔的余额"
  let balance = opening;
  for (const t of transactions) {
    if (balance + t.amountCents !== t.balanceCents) {
      throw new StatementError(
        `第 ${t.index} 笔余额接不上：上一笔余额 ${cents(balance)} 加 ${cents(t.amountCents)} 不等于 ${cents(t.balanceCents)}`,
        t.page,
        t.index,
      );
    }
    balance = t.balanceCents;
  }

  // R1H：最后一笔的余额 = Closing Balance；一笔都没有时 Brought Forward = Closing Balance
  if (balance !== closing) {
    throw new StatementError(
      transactions.length === 0
        ? `没有交易，但 Brought Forward ${cents(opening)} 和 Closing Balance ${cents(closing)} 不一样`
        : `最后一笔的余额是 ${cents(balance)}，Closing Balance 是 ${cents(closing)}`,
    );
  }

  // R1H：输出旧的在前（表里的顺序，同 R1G），rowIndex 按输出顺序从 1 开始
  return {
    ok: true,
    rows: transactions.map((t, i) => ({
      date: t.date,
      amountCents: t.amountCents,
      description: t.description,
      balanceCents: t.balanceCents, // R1H、R4.1：ING 的 key 放余额
      rowIndex: i + 1,
    })),
    periodFrom,
    periodTo,
    openingCents: opening,
    closingCents: closing,
  };
}

// ---------- 表头部分 ----------

// R1H 账期：表头之前，闭区间，日期带年份；不能超过 12 个月
function readPeriod(beforeHeader: StatementLine[]) {
  const read = (pattern: RegExp) => {
    for (const l of beforeHeader) {
      const match = pattern.exec(l.text);
      if (match) return toIsoDate(match[1], match[2], match[3]);
    }
    return null;
  };
  const periodFrom = read(PERIOD_START);
  const periodTo = read(PERIOD_END);
  if (periodFrom === null || periodTo === null) throw new StatementError('找不到账期');
  if (periodFrom > periodTo) throw new StatementError('账期不对：开始日晚于结束日');
  const oneYearLater = `${Number(periodFrom.slice(0, 4)) + 1}${periodFrom.slice(4)}`;
  if (periodTo >= oneYearLater) {
    throw new StatementError('账期超过 12 个月，还没见过这么长的 ING 对账单');
  }
  return { periodFrom, periodTo };
}

// R1H：整行 ACC: 加 9 位数字（不含 BSB）
function readAccountDigits(beforeHeader: StatementLine[]): string {
  for (const l of beforeHeader) {
    const match = ACCOUNT_LINE.exec(l.text);
    if (match) return match[1];
  }
  throw new StatementError('找不到账号');
}

// Brought Forward / Closing Balance 那行：只有一个金额，-$ 是透支
function readBalanceRow(line: StatementLine | undefined, pattern: RegExp): number | null {
  const match = line ? pattern.exec(line.text) : null;
  if (!match) return null;
  const [, sign, raw] = match;
  if (sign === '-') throw new StatementError(OVERDRAFT_MESSAGE);
  return toCents(raw, '余额', parseBalanceToCents);
}

// ---------- 交易表 ----------

// Brought Forward 和 Closing Balance 之间的行 → 交易，表里的顺序（旧的在前），一笔一行
function readTable(
  lines: StatementLine[],
  openingPage: number,
  periodFrom: string,
  periodTo: string,
): Transaction[] {
  const transactions: Transaction[] = [];
  const countByPage = new Map<number, number>();
  let previousDate = periodFrom;

  for (const { page, text } of lines) {
    const match = TRANSACTION.exec(text);
    if (!match) {
      // R1H：不是一笔交易（比如续行）。不带这一行的内容，免得带出号码
      const last = transactions.at(-1);
      throw new StatementError(
        `交易表里${last ? `第 ${last.index} 笔` : ' Brought Forward '}下面有一行认不出来`,
        last?.page ?? openingPage,
        last?.index ?? null,
      );
    }

    const index = (countByPage.get(page) ?? 0) + 1;
    countByPage.set(page, index);
    const at: Position = { page, index };

    const [, day, month, year, description, amountSign, rawAmount, balanceSign, rawBalance] = match;
    const date = toIsoDate(day, month, year);
    if (date === null) throw rowError(at, `的日期不对：${day} ${month} ${year}`);
    if (date < previousDate) throw rowError(at, `的日期比上一笔早：${date} 早于 ${previousDate}`);
    if (date < periodFrom || date > periodTo) {
      throw rowError(at, `的日期不在账期里：${date} 不在 ${periodFrom} 到 ${periodTo} 里`);
    }
    previousDate = date;

    if (balanceSign === '-') throw new StatementError(OVERDRAFT_MESSAGE, page, index);
    const unsigned = toCents(rawAmount, '金额', parseAmountToCents, at);

    transactions.push({
      ...at,
      date,
      amountCents: amountSign === '-' ? -unsigned : unsigned,
      balanceCents: toCents(rawBalance, '余额', parseBalanceToCents, at),
      description: description.trim(), // R1H、R1.0-5：去首尾空白，其余原样
    });
  }

  return transactions;
}

// ---------- 工具 ----------

// 1,234.56 → 去掉千分位逗号，按 R1.0-4 转成分。调用前已经用正则检查过格式
function toCents(
  raw: string,
  label: string,
  parser: (input: string) => number,
  at: Position | null = null,
): number {
  try {
    return parser(raw.replace(/,/g, ''));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (at === null) throw new StatementError(`${label}：${reason}`);
    throw rowError(at, `的${label}：${reason}`);
  }
}

// 错误带页码和这一页的第几笔（R1H 检查）
function rowError(at: Position, message: string): StatementError {
  return new StatementError(`第 ${at.index} 笔${message}`, at.page, at.index);
}

// 日、月份缩写、四位年 → YYYY-MM-DD，日期不存在时返回 null。复用 R1.0-3，不转 JS Date
function toIsoDate(day: string, month: string, year: string): string | null {
  const m = MONTHS.indexOf(month) + 1;
  if (m < 1) return null;
  try {
    return parseAuDate(`${day}/${String(m).padStart(2, '0')}/${year}`);
  } catch {
    return null;
  }
}

// 错误信息里的金额
const cents = formatAud;
