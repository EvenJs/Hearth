# ING 对账单用例（R1H，M9.6）

> 测试数据的一部分。格式、家庭配置（账户、卡、成员）、文件清单见 [`fixtures/README.md`](../README.md)，写测试前先看那里。
> 前提：看各用例自己的前提。

**这一组另加的账户**（导入用例要先建好，解析用例只用尾号）。`statement_name` 照对账单 `Account Type` 那行填：

| 账户 | bank | type | 默认归属人 | number_suffix | statement_name |
| --- | --- | --- | --- | --- | --- |
| ING Orange Everyday Male | ing | everyday | Male | `0011` | `Orange Everyday` |
| ING Savings Booster Male | ing | savings | Male | `0012` | `Savings Booster` |

`ing-statement/` 里是**编的**对账单文字，模拟 `unpdf` 读出来再拼成行的样子（R1H 第一层的输出），不是 PDF，也不是真对账单。格式照 2026-12-02 看到的 4 份真实 interim 的行结构（R1H）：`Interim statement`、户名地址、`Client Number … Statement Start Date …`、`Account  Statement End Date …`、`ACC:` 账号、`BSB:`、`Account Type`、交易表（表头、`Brought Forward`、一笔一行、`Closing Balance`）、页脚。都只有 1 页。

户名、地址、客户号 `100000001`、BSB `999999`、账号 `900000011` / `900000012`、收据号、金额都是编的。

## 文件

| 文件 | 导入到 | 账期 | 笔数 | 期初 | 期末 |
| --- | --- | --- | --- | --- | --- |
| `everyday-2026-11.txt`（主文件，R1H.1） | ING Orange Everyday Male | 2026-07-01 到 2026-11-30 | 7 | 0 | 125000 |
| `booster-2026-11.txt` | ING Savings Booster Male | 2026-07-01 到 2026-11-30 | 7 | 0 | 351200 |
| `booster-2026-10-empty.txt` | ING Savings Booster Male | 2026-07-01 到 2026-10-31 | 0 | 0 | 0 |

`booster-2026-11.txt` 解析出（旧的在前）：

| date | amountCents | description | balanceCents |
| --- | --- | --- | --- |
| 2026-11-05 | 150000 | `Transfer from Orange Everyday` | 150000 |
| 2026-11-20 | 200000 | `Transfer from Orange Everyday` | 350000 |
| 2026-11-28 | -30000 | `Transfer to Orange Everyday` | 320000 |
| 2026-11-30 | 412 | `Interest Credit` | 320412 |
| 2026-11-30 | 685 | `Boost Interest Credit - Receipt 100001` | 321097 |
| 2026-11-30 | 103 | `Bonus Interest Credit - Receipt 100001` | 321200 |
| 2026-11-30 | 30000 | `Transfer from Orange Everyday` | 351200 |

## 解析（R1H，`src/lib/import/ing-statement.test.ts`）

| 编号 | 输入 | 期望 |
| --- | --- | --- |
| I1 | `everyday-2026-11.txt`，尾号 `0011` | R1H.1 那张表，7 笔；账期闭区间，11-30 那笔在里面 |
| I2 | `booster-2026-11.txt`，尾号 `0012` | 上面那张表，7 笔；三行利息是普通存入 |
| I3 | `booster-2026-10-empty.txt`，尾号 `0012` | 0 笔，成功，期初 = 期末 = 0 |
| I4 | 主文件第 4 笔余额改成 `$3,250.01` | 失败"第 4 笔余额接不上"，page 1，index 4 |
| I5 | `Brought Forward  -$5.00` | 失败"没见过透支的对账单" |
| I6 | 主文件，尾号 `0012` | 失败"这份对账单不是这个账户的"，信息里没有账号 |
| I7 | 去掉 `ACC:` 那行 | 失败"找不到账号" |
| I8 | 第 4 笔下面多一行 `SALARY NOVEMBER` | 失败"交易表里第 4 笔下面有一行认不出来"，信息里没有这行的内容 |
| I9 | 第 5 笔前面分页 | 失败"交易表跨页了，还没见过跨页的 ING 对账单"，page 1，index 空 |
| I10 | 自动认账户，家里有 `0011`、`0012` 两个 ING 账户 | 主文件认成 Orange Everyday |

## 自动选解析器、自动认账户（R1H 六选一，`src/lib/import/index.test.ts`）

| 编号 | 输入 | 期望 |
| --- | --- | --- |
| ID1 | 三个 ING 文件 | `statementBank` = `ing` |
| ID2 | 主文件、`booster-2026-11.txt`，家里是 README 的账户 + 18 号 + 上面两个 | 分别认成 Orange Everyday、Savings Booster |
| ID3 | 主文件，家里只有一个尾号 `0011` 的 BOQ 账户 | 失败"找不到尾号是 0011 的 ING 账户…"（不和别家银行混着找） |
| ID4 | `parseBankStatement('ing', 主文件)` | `date_from` = `2026-07-01`（不加一天），`date_to` = `2026-11-30` |

## 同行内部转账（R6.1 按账户名认，`src/lib/rules/transfer.test.ts`）

| 编号 | 当前账户 | 描述 | 期望 |
| --- | --- | --- | --- |
| IT1 | Orange Everyday | `Transfer to Savings Booster` | auto，对方 Savings Booster |
| IT2 | Orange Everyday | `Transfer from Savings Booster` | auto，对方 Savings Booster |
| IT3 | Savings Booster | `Transfer to Orange Everyday` | auto，对方 Orange Everyday |
| IT4 | Savings Booster | `Transfer from Orange Everyday` | auto，对方 Orange Everyday |
| IT5 | Orange Everyday | `TEST FRIEND` | none（外行转入，靠 R6.3） |
| IT6 | Orange Everyday | `Transfer to Westpac Life` | none（只在 `ing` 账户里找） |
| IT7 | Savings Booster | `Interest Credit` | none |

## 导入（集成测试，M9.6-5 写）

前提：README 的家庭 + 上面两个账户，空数据库。

| 编号 | 操作 | 期望 |
| --- | --- | --- |
| IN1 | 导入 `everyday-2026-11.txt` | 新增 7 笔；4 笔 `Transfer …` 是 auto 内部转账（对方 Savings Booster，还没配对）；`import_batch.date_from` = `2026-07-01`，`source = pdf` |
| IN2 | 接着导入 `booster-2026-11.txt` | 新增 7 笔；4 笔转账 auto，R6.2 和 Everyday 那 4 笔一一配上（05、20 号各一对；28 号 Everyday +300 ↔ Booster -300；30 号 Everyday -300 ↔ Booster +300） |
| IN3 | 再导一次 `everyday-2026-11.txt` | 新增 0 笔，跳过 7 笔（R4.2）；R12.2 提示账期重叠，不拦 |
| IN4 | 导入 IN2 之后看 11 月收支 | 转账不计收支；收入只有 `TEST FRIEND` 两笔、`ACME PTY LTD`、三行利息（看分类，R7 认不出就是未分类） |
