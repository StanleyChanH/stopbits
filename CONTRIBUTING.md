# Contributing to StopBits / 参与贡献

Bug reports, new protocols, translations and pull requests are all welcome.
欢迎报 bug、贡献新协议、翻译和提交 PR。

[English](#english) · [简体中文](#简体中文)

---

## English

### Ways to help

- **Report a bug** — use the issue template. Include OS, browser, board, baud rate and, if you
  can, a hex sample from the Terminal's **Hex** view.
- **Add a protocol** — the most valuable contribution. Follow
  [Adding a protocol](docs/protocols.md#adding-a-protocol) and attach a short hex capture.
- **Translate** — add or fix strings in `src/i18n/`. `en.ts` is the source of truth; `zh-CN.ts`
  must have exactly the same keys (TypeScript enforces it).
- **Improve the docs** — typos, unclear paragraphs and missing examples are fair game.

### Development setup

Requires Node.js 22.12+ and pnpm 11 (`corepack enable` picks it up from `package.json`).

```bash
git clone https://github.com/StanleyChanH/stopbits.git
cd stopbits
pnpm install
pnpm dev # http://localhost:5173
```

Web Serial needs a secure context; `localhost` counts, so real hardware works with the dev
server.

| Script                         | What it does                                              |
| ------------------------------ | --------------------------------------------------------- |
| `pnpm dev`                     | Vite dev server with HMR                                  |
| `pnpm format`                  | Prettier (also formats Markdown and YAML)                 |
| `pnpm lint` / `pnpm typecheck` | ESLint 10 / `tsc -b`                                      |
| `pnpm test`                    | Vitest unit tests plus the throughput suite               |
| `pnpm bench`                   | the throughput suite only, with timing output             |
| `pnpm check`                   | format check, lint, typecheck, test, build — what CI runs |

### Ground rules

1. **Keep `src/core` pure.** No DOM, no React, no clocks. Functions take a timestamp as an
   argument so they stay deterministic and testable.
2. **Every buffer on the ingest path is bounded.** New code there must not allocate in
   proportion to the length of the stream.
3. **Never put per-sample data in React state.** High-rate views render from `session.live`
   inside `requestAnimationFrame`; React only sees the 4 Hz store.
4. **i18n parity.** New UI text goes in both `en.ts` and `zh-CN.ts`. Use `t()` for static keys
   and `tx()` for keys computed at runtime.
5. **Tests with the code.** Parsers and pipeline changes need unit tests (`*.test.ts` next to
   the module). A parser test should feed a frame split across two calls and a corrupted frame
   followed by a good one. Throughput-critical changes need a case in
   `benchmarks/throughput.bench.ts`.
6. **Conventional Commits** (`feat:`, `fix:`, `docs:`, `perf:`, `i18n:`, `chore:` …) — they
   drive the changelog.

### Pull requests

1. Fork and create a topic branch from `main`.
2. Make the change, then run `pnpm format && pnpm check`.
3. Fill in the pull request template. For a new protocol, attach a hex capture.
4. Keep it focused: one protocol or one feature per PR.

CI runs format, lint, typecheck, tests and the production build on every push; `main` also
deploys to GitHub Pages automatically.

---

## 简体中文

### 可以怎么帮

- **报 bug** —— 使用 Issue 模板。附上操作系统、浏览器、板子、波特率，可能的话再从终端的 **Hex** 视图贴一段十六进制采样。
- **加协议** —— 最有价值的贡献。按[添加协议](docs/protocols.md#adding-a-protocol)（英文）操作，并附上一小段十六进制采样。
- **翻译** —— 在 `src/i18n/` 增补或修正文案。`en.ts` 是唯一的真源；`zh-CN.ts` 必须有完全相同的键（由 TypeScript 强制）。
- **完善文档** —— 错别字、说不清楚的段落、缺的示例，都欢迎。

### 开发环境

需要 Node.js 22.12+ 与 pnpm 11（`corepack enable` 会按 `package.json` 自动选择版本）。

```bash
git clone https://github.com/StanleyChanH/stopbits.git
cd stopbits
pnpm install
pnpm dev # http://localhost:5173
```

Web Serial 需要安全上下文；`localhost` 算数，所以开发服务器可以直接接真实硬件。

| 脚本                           | 作用                                        |
| ------------------------------ | ------------------------------------------- |
| `pnpm dev`                     | Vite 开发服务器，支持热更新                 |
| `pnpm format`                  | Prettier（也会格式化 Markdown 和 YAML）     |
| `pnpm lint` / `pnpm typecheck` | ESLint 10 / `tsc -b`                        |
| `pnpm test`                    | Vitest 单元测试 + 吞吐量测试                |
| `pnpm bench`                   | 只跑吞吐量测试并输出计时                    |
| `pnpm check`                   | 格式检查、lint、类型检查、测试、构建——即 CI |

### 基本规则

1. **保持 `src/core` 纯净。** 不碰 DOM、不碰 React、不读时钟。函数通过参数接收时间戳，保持确定性与可测试性。
2. **采集路径上的每个缓冲区都有界。** 这里的新代码不能随数据流长度分配内存。
3. **永远不要把逐采样数据放进 React 状态。** 高速视图在 `requestAnimationFrame` 里直接读 `session.live` 渲染；React 只接触 4 Hz 的状态仓。
4. **i18n 对齐。** 新的界面文案要同时写进 `en.ts` 和 `zh-CN.ts`。静态键用 `t()`，运行时拼出的键用 `tx()`。
5. **测试随代码一起提交。** 解析器和管线的改动需要单元测试（模块旁的 `*.test.ts`）。解析器测试应包含“一帧拆成两次喂入”和“坏帧之后跟好帧”两种情形。影响吞吐的改动要在 `benchmarks/throughput.bench.ts` 里加用例。
6. **使用 Conventional Commits**（`feat:`、`fix:`、`docs:`、`perf:`、`i18n:`、`chore:`……），更新日志由它驱动。

### Pull Request

1. Fork，然后从 `main` 拉一个主题分支。
2. 完成改动后运行 `pnpm format && pnpm check`。
3. 填写 PR 模板。新协议请附上十六进制采样。
4. 保持聚焦：一个 PR 只做一个协议或一个功能。

每次推送 CI 都会跑格式检查、lint、类型检查、测试和构建；`main` 分支还会自动部署到 GitHub Pages。
