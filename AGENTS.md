# AGENTS.md — dsh-skill-panel 维护者开工地图

## 项目概览

DSH 技能面板：Host node ESM + Client esbuild 单产物 `client.js`；真源在 `docs/contracts/*.md`。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run build` | `src/client/**` → `client.js`（入库；改源码/locale 必重打） |
| `npm run check` | 七门全绿：i18n/client/docs:standards/hosts/syntax/arch/types |
| `npm test` | `scripts/run-tests.mjs` 递归 `test/**/*.test.mjs`（四栏） |
| `npm run check:host-drift` | 本机 `app.asar` 与 `host-baseline.json` 比对（`--update-baseline` 才写） |
| `npm run sync:host-tokens` | 由 host-baseline.json 生成 `tokens.css`（不手改） |
| `npm run test:compat [-- --host <ver>]` | 隔离 `DSH_HOME` 真机冒烟 H1–H13 |
| `git tag v<version> && git push origin v<version>` | 唯一发布入口（OIDC + `release-body.mjs`）；预发布只发 `beta` |

## 文档地图

| 想知道什么 | 看哪份 |
| --- | --- |
| 接线、模块边界、构建、数据源、测试分层 | `docs/contracts/architecture.md` |
| 类型判据、frontmatter、身份、归一化 | `docs/contracts/data-model.md` |
| 路由、守卫、写盘、错误码、市场安装链路 | `docs/contracts/backend-api.md` |
| 前端分层、状态机、详情页、视觉硬不变量、i18n | `docs/contracts/client.md` |
| 索引源存储、Git 与 .well-known/JSON 引擎、增删显隐链路 | `docs/contracts/index-sources.md` |
| 宿主区间、换代、发布契约 | `docs/contracts/host-support.md` |
| 宿主「插件」页 DOM 与交互 | `docs/reference/host-plugin-page.md`（机器刻度在 `host-baseline.json`） |
| 使用者视角与历史 | `README*.md`、`CHANGELOG.md`、`docs/releases/`、`git log` |

## 硬约束（改错就是返工）

1. **生成物不手改**：`client.js` 由 `npm run build` 产出且入库；`tokens.css` 由 `npm run sync:host-tokens` 生成；`styles.ts` 只拼装三份 CSS。
2. **样式单源**：只用 `--dsw-*` 与 `--skc-host-*`；不写同名 `--dsw-*`、第二套样式或宿主哈希类；`skc_` 前缀，覆盖 primitive 由构建期按 `host-shell/primitives.ts` 白名单双写。
3. **文案与字典**：`lib/**`/`src/client/**` 零 CJK；文案只在 `locale/*.json`，单层扁平点号键（唯一嵌套顶层 `meta`）；`panel.label`/`meta.title` 只改 locale。
4. **接线与分层**：`exports["./client"]` 为字符串 `"./client.js"`，装载 id 等于 scoped 包名；`inject` 覆盖读到的 `ctx.*`；路由文档相对、不直连上游；`domains` 不互引 store、不直连 primitives，`host-shell` 不 import domains，跨切片只走 `coordinator.ts`。
5. **写路由与锁**：写路由走 `wrapper.js`（loopback → `mutating` Origin → 方法）；所有写共用 `lib/shared/write-lock.js`；按 name 重扫，`row.path !== path` ⇒ `409 E_STALE_PATH`；软链只读；frontmatter 只走 `lib/frontmatter.js`。
6. **安全与落盘**：只写清单文件、不执行包脚本、不跟软链、不写包外（空清单/无 `SKILL.md`/路径不安全 ⇒ `422 E_PACKAGE_INVALID`）；失败必删 `.skc-install-*` 与 `.skc-clone-*`；台账与目录要么都有要么都没有；别人存储只读；`publisherId` 稳定 id、不读 `ownerId`、不反推目录名；`_meta.json` 仅 `schemaVersion: 2` 八键。
7. **宿主与发布**：区间只在 `scripts/hosts.mjs`（`>=0.4.0-0 <0.5.0-0`，`-0` 不省）；不碰 `.github/workflows/publish.yml`；发布只走 `git tag v* && git push`；换代不 `npm deprecate`。
8. **改代码同批改契约与测试**：改路由/错误码/文案键/字段/视觉取值同批改 `docs/contracts/` 与测试；`check:docs:standards` 是唯一文档门禁；K 号只增不复用、真源在测试；契约零行号、相对链接、不写墓碑。
9. **对齐宿主前先读全量真源**：先用 `scripts/asar-read.mjs` 核对宿主完整 JSX 状态分支与 `corner-shape` 等全局样式，禁止脑补未截到的中间态或用静态空框伪对齐。
