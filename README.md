# Hearth

一个家庭记账 web app，给两个人（一个家庭）一起用。

核心流程：导入银行 CSV 或 PDF 对账单 → 自动脱敏、清洗、去重、识别内部转账、分类、分归属人 → 看板和流水查询。现金和随手记的消费手动录入，小票可以拍照识别。

目标是**快速能用、一个人维护、全部用免费服务**。

## 功能

- **导入**：ANZ、CBA 的 CSV；ANZ、ANZ Plus、CBA、BOQ、Westpac、ING 的 PDF 对账单。原文件不保存，长数字（账号、卡号）入库前脱敏
- **自动处理**：去重、内部转账配对、按规则分类、按"钱用在谁身上"分归属人
- **手动录入**：现金、pending 交易，手机上也能快速记；小票拍照识别（可选，要配 LLM）
- **看板和流水**：按周按月汇总、筛选、批量改分类、拆分
- **预算和税**：预算、税前收入和税后估算、月均支出
- **账户**：余额和用途、每月条件（bonus interest、月费）、目标和应急金
- **多家庭**：邀请码注册，每个家庭的数据互相隔离

需求细节见 [`docs/prd.md`](docs/prd.md)。

## 技术栈

Next.js 16（App Router）· TypeScript strict · Neon Postgres · Drizzle ORM · Better Auth · Tailwind + shadcn/ui · Recharts · Zod + react-hook-form · Papa Parse · unpdf · nodemailer · Vitest · pnpm · Vercel

选型原因见 [`docs/tech-stack.md`](docs/tech-stack.md)。

## 本地开发

### 1. 准备

- **Node 22**（版本见 `.nvmrc`）：`nvm use`
- **pnpm 10**（版本见 `package.json` 的 `packageManager`）：`corepack enable`
- **一个 Neon 账号**（免费版就行）。建一个项目，然后：
  - 本地开发用一个 branch，比如 `dev`。**不要直接连 prod**
  - 想跑集成测试的话，再建一个 `test` branch（测试会清空业务表，不能和 dev 是同一个库）

### 2. 装依赖

```bash
git clone <repo-url> hearth
cd hearth
pnpm install
```

### 3. 配环境变量

```bash
cp .env.example .env.local
```

本地跑起来只需要这三个：

| 变量                 | 填什么                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | dev branch 的连接串。Neon → Connect，**关掉 Connection pooling**（主机名不带 `-pooler`） |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` 生成                                                           |
| `BETTER_AUTH_URL`    | `http://localhost:5000`                                                                  |

其他都是可选的，不配时对应功能不可用，其余照常：

| 变量                                                   | 用途                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| `TEST_DATABASE_URL`                                    | 集成测试（`pnpm test:db`）用的 test branch。没设时整组跳过 |
| `DEV_DATABASE_HOST`                                    | dev 的主机名，开发脚本用来确认没连错库                     |
| `SMTP_USER`、`SMTP_PASS`                               | Gmail + 应用专用密码，发注册验证和重置密码邮件             |
| `ADMIN_EMAILS`                                         | 站长邮箱，只有他们能发"新建家庭"的邀请码                   |
| `RECEIPT_READER`、`LLM_*`、`RECEIPT_LLM_MONTHLY_LIMIT` | 小票识别，见 `docs/tech-stack.md` 第 11 节                 |

`.env.local` 不进 git。每个变量的说明见 `.env.example` 和 `docs/tech-stack.md` 第 7 节。

### 4. 建表和第一个用户

```bash
pnpm db:ping                  # 确认能连上数据库
pnpm db:migrate               # 把 drizzle/ 里的迁移跑到 dev
pnpm user:create --email you@example.com --name 你的名字 --password '至少 8 位'
pnpm db:seed --email you@example.com --household "My Family"
```

- `user:create` 直接建好已验证的账号，本地不用配邮件也能登录
- `db:seed` 给这个用户建家庭、归属人，以及预置分类和规则。可以重复跑，不会重复插
- 第二个人**不要**再跑 `db:seed`（会给他单独建一个家庭）。登录后在设置里发 `join` 邀请码，让对方去 `/signup` 注册。注册要验证邮箱，所以要先配好 SMTP（规则见 R26）

### 5. 启动

```bash
pnpm dev
```

打开 <http://localhost:5000>（端口固定是 5000）。

没有真实银行数据时，可以导入 `fixtures/` 里的假数据试一下，说明见 [`fixtures/README.md`](fixtures/README.md)。

## 常用命令

```
pnpm dev            本地开发（:5000）
pnpm test           单元测试（不连数据库）
pnpm test:db        集成测试（连 TEST_DATABASE_URL，会自动先迁移 test 库）
pnpm lint           ESLint
pnpm format         Prettier
pnpm db:generate    改完 src/db/schema.ts 后生成迁移
pnpm db:migrate     执行迁移（对 DATABASE_URL 指向的库）
pnpm db:seed        种子数据
pnpm db:ping        测试数据库连接
pnpm user:create    直接建用户（邮件发不出去时的后门）
pnpm db:backup      备份 prod，见 docs/backup.md
```

只跑一个文件：`pnpm test src/lib/import/anz-statement`。

## 目录

```
src/
  app/          页面和路由
  components/   UI 组件（shadcn/ui 在 components/ui）
  db/           Drizzle schema 和连接
  lib/          业务规则（纯函数，不碰数据库）：import/ 解析器、rules/ 清洗分类转账、tax/ 税
  server/       数据访问层和 Server Actions，所有查询都带 household_id
drizzle/        生成的迁移 SQL
fixtures/       测试用的假数据
tests/          测试 helper 和集成测试
scripts/        seed、create-user、backup 等脚本
docs/           需求、规则、任务、设计
```

## 开发约定

几条最重要的，完整的见 [`CLAUDE.md`](CLAUDE.md)：

- 金额一律用整数分，不用浮点数
- 不存完整账号卡号，不保存上传的原文件
- 真实银行数据不进 git，测试只用 `fixtures/` 里的假数据
- `src/lib/` 下的规则先写测试再写实现，期望值来自 `docs/business-rules.md`
- 改表结构：改 `src/db/schema.ts` → `pnpm db:generate` → 看一遍生成的 SQL → 迁移 dev

## 文档

| 文档                                               | 内容                                        |
| -------------------------------------------------- | ------------------------------------------- |
| [`docs/prd.md`](docs/prd.md)                       | 需求和功能列表                              |
| [`docs/business-rules.md`](docs/business-rules.md) | 业务规则索引，具体规则在 `docs/rules/R*.md` |
| [`docs/schema.md`](docs/schema.md)                 | 数据库表                                    |
| [`docs/tech-stack.md`](docs/tech-stack.md)         | 选型、环境变量、部署、免费额度              |
| [`docs/roadmap.md`](docs/roadmap.md)               | 里程碑                                      |
| [`docs/tasks/`](docs/tasks/)                       | 每个里程碑的任务                            |
| [`docs/design/`](docs/design/)                     | 页面清单和设计图                            |
| [`docs/backup.md`](docs/backup.md)                 | prod 备份和恢复                             |

## 部署

Vercel（Hobby）+ Neon prod branch。push 到 `main` 后 GitHub Action 会：有新迁移就先建 Neon 快照、迁移 prod，再触发 Vercel 部署。Vercel 的 git 自动部署是关掉的。细节和要配的 Secrets 见 `docs/tech-stack.md` 第 7 节和 10.2。
