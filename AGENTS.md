# AGENTS.md — dsh-skill-panel 维护者开工地图

## 项目概览

DSH 技能面板：Host node ESM + Client esbuild 单产物 `client.js`；真源在 `docs/contracts/*.md`。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run build` | `src/client/**` → `client.js`（入库；改源码/locale 必重打） |
| `npm run check:docs:standards` | 唯一文档门禁（G1–G14，配置 `.docs-standards.json`，同 v1.4.0，无 selftest） |
| `npm run check` | 七门全绿：i18n/client/docs:standards/hosts/syntax/arch/types |
| `npm test` | `scripts/run-tests.mjs` 递归 `test/**/*.test.mjs`（四栏）；`test:coverage` 只出报告 |
| `npm run check:host-drift` | 本机 `app.asar` 与 `host-baseline.json` 比对（手动跑；`--update-baseline` 才写） |
| `npm run sync:host-tokens` | 由 host-baseline.json 生成 `tokens.css`（不手改） |
| `npm run test:compat [-- --host <ver>]` | 隔离 `DSH_HOME` 真机冒烟 H1–H13（加宿主前必跑） |
| `git tag v<version> && git push origin v<version>` | 唯一发布入口：push `v*` 触发 `.github/workflows/publish.yml`（OIDC + `release-body.mjs`）；不手改；预发布只发 `beta`；换代不 `npm deprecate` |

## 文档地图

| 想知道什么 | 看哪份 |
| --- | --- |
| 接线、模块边界、构建、数据源、测试分层 | `docs/contracts/architecture.md` |
| 类型判据、frontmatter、身份、归一化 | `docs/contracts/data-model.md` |
| 路由、守卫、写盘、错误码分组 | `docs/contracts/routes.md` |
| 单上游镜像、图标/版本、安装与覆盖安装 | `docs/contracts/market.md` |
| 前端分层、状态机、详情页、i18n | `docs/contracts/client.md` |
| 页面/工作区/市场视觉刻度 | `docs/contracts/visual.md` |
| 读侧/写侧调用顺序 | `docs/contracts/flows.md` |
| 宿主区间、换代、发布契约 | `docs/contracts/host-support.md` |
| 宿主「插件」页 DOM 与交互 | `docs/reference/host-plugin-page.md`（真源基线 JSON） |
| 使用者视角与历史 | `README*.md`、`CHANGELOG.md`、`docs/releases/`、`git log` |

## 硬约束（改错就是返工）

1. **不手改生成物**：`client.js` 由 `npm run build` 产出且入库；改 `src/client/**`/`locale/*.json` 必重打；`styles.ts` 只拼装三份 CSS。
2. **不手改 `tokens.css`**：由 `npm run sync:host-tokens` 生成；不写同名 `--dsw-*`、第二套样式或宿主哈希类；`skc_` 前缀，覆盖 primitive 由构建期按 `host-shell/primitives.ts` 白名单双写。
3. **文案与字典**：`lib/**`/`src/client/**` 零 CJK；文案只在 `locale/*.json`，单层扁平点号键（唯一嵌套顶层 `meta`）；`panel.label`/`meta.title` 独立取值、仅改 locale。
4. **接线硬契约**：`exports["./client"]` 必须是字符串 `"./client.js"`，装载 id 等于 scoped 包名；`inject` 覆盖读到的 `ctx.*`（`uiWorkspace` 读前声明，`ctx.effect` 不进 inject）；路由文档相对、不直连上游；包名 ≠ 内部 id。
5. **写路由与锁**：走 `wrapper.js`（loopback → `mutating` Origin → 方法；统一 responder + 单行失败日志）；所有写共用 `lib/shared/write-lock.js`（同 key 或全局满 2 即 `429 E_INSTALL_BUSY`）；不信请求路径（按 name 重扫，`row.path !== path` ⇒ `409 E_STALE_PATH`）；软链三层只读；frontmatter 只走 `lib/frontmatter.js`。
6. **安全底线**：只写清单文件（不执行包脚本、不跟软链、不写包外；空清单/无 `SKILL.md`/路径不安全 ⇒ `422 E_PACKAGE_INVALID`）；失败必删 `.skc-install-*` 与 `.skc-clone-*`，目录与台账要么都有要么都没有（台账写失败保留目录报 `E_INSTALL_IO`）；别人存储只读；安装经 `createInstaller`，fetch/stage/swap 与三级回滚不回并。
7. **身份与落盘**：`publisherId` 装稳定 id、`ownerHandle` 装当刻 handle，只认 `publisherId`、不读 `ownerId`、不反推目录名；`_meta.json` 一层 `schemaVersion: 2` 八键，其余上游键只读；v2 无启动迁移与旧形态兼容。
8. **宿主与发布**：区间只在 `scripts/hosts.mjs`（`>=0.4.0-0 <0.5.0-0`，`-0` 不省；`engines.dsh` 与七条 peer 同串），改区间/清单同轮改 CHANGELOG/README/Release 旧宿主指引；不碰 `.github/workflows/publish.yml`；发布只走 `git tag v* && git push`；**不废弃 `1.3.0`/`1.2.2`、换代不 `npm deprecate`**（仅严重缺陷废弃，旧代际热修 `--tag legacy-<gen>`）。
9. **Client 分层**：domains 不互引对方 `store.*`、不直连 primitives（只经 `host-shell/primitives.ts`）；`host-shell` 不 import domains；跨切片只走 `coordinator.ts`；runtime 每 apply 一套无单例、`dispose()` 收尾；新前端 `.ts/.tsx` 过 `check:types`。
10. **改代码同批改契约**：改路由/错误码/文案键/字段/视觉取值同批改契约与测试；`check:docs:standards` 是唯一门禁（无第二套、不复制规范）；K 号只增不复用、真源在测试；契约零行号、相对链接、不写墓碑/过程/会变计数。
