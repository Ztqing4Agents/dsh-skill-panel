# 架构与接线

> 类型：契约
> 读者：判断「为什么这样接」、加删模块、改构建/接线/依赖或从源码反推档位的人
> 真源：`package.json`、`cordis.patch.yml`、`index.js`、`lib/**`、`src/client/**` 的实际导出、`scripts/build-client.mjs`、`test/contracts/**`
> 更新触发：加删模块（含索引源模块）、换构建方式、改依赖或座位接线、改 Git 出网注入或合并与 rank 反推表时同步改本文件
> 规模上限：300

## 范围

两半拆分与接线、模块边界红线、构建与测试分层、数据源策略。类型判据见 [data-model.md](data-model.md)，接口与安装链路见 [backend-api.md](backend-api.md)，前端与视觉见 [client.md](client.md)，宿主版本与区间见 [host-support.md](host-support.md)。

## 架构与模式

一个包、两半、四个导出点：Host 半部是纯数据面（node ESM，扫描/判定/写入/全量路由，零 React），Client 半部是纯展示面（esbuild 单产物 `client.js`），二者只通过 `/api/dsh-skill-panel/*` 的 JSON 契约耦合。已安装详情正文本地读盘（`lib/scan.js` 的 `readSkillContent`），不借 `market/detail`：详情答的是「磁盘上这一份」，与上游允许不一致。

前端分层固定为 `app/`（组合根、`createAppRuntime()` 每 apply 建一套三切片 store、`coordinator.ts` 跨切片联动、`dispose()` 收尾）→ `domains/{installed,market,updates}`（各含 `store.ts`/`controller.ts`）→ `shared/`；`host-shell/` 只留展示壳与 `primitives.ts` 唯一原语出口。

`PRIMITIVE_NAMES` 43 个，含 `IconEyeOutlineRegular`/`IconEyeOffOutlineRegular`。样式由 `tokens.css`（生成物）、`layout.css`、`feature.css` 三份真实 CSS 拼装。写路由统一走 `wrapper.js` 并共用 `lib/shared/write-lock.js` 同一锁表。

## 模块边界

目录与文件清单以仓库树为唯一真源，这里只写层间红线：

| 层 | 边界红线 |
| --- | --- |
| `index.js` / `cordis.patch.yml` | Host 入口（`name`/`inject`/`apply`、`dshHome`/`skillsRoot`、装配路由、`ctx.effect` 释放、`WeakSet<ctx>` 重入）；bundle 层一行 `insert` |
| `lib/` 数据面 | `routes.js` 与 `routes/{wrapper,context,skills,market,local}.js` 按 skills→market→local 固定顺序装配，路由域互不 import；`shared/` 只 import `node:*`；`market/` 出网只经 `upstream.js`，`sources/**` 的 git 只经注入的 `run`；`market/**` 不 import `lib/local` 与 `node:child_process` |
| `src/client/` 展示面 | `domains` 不互引对方 `store.*`、不直连 primitives（只经 `host-shell/primitives.ts`）；`host-shell` 不 import domains；跨切片只走 `coordinator.ts`；`styles.ts` 只拼装三份 CSS |
| `locale/{zh,en}.json` | 文案唯一真源（单层扁平点号键 + 顶层 `meta` 例外） |
| `scripts/` / `test/` | 构建、门禁、宿主同步与测试入口；`test/` 按 `unit/` `client/` `routes/` `contracts/` 四栏组织 |

## 包形态与接线

- `exports["./client"]` 必须是字符串 `"./client.js"`（宿主 `clientExportOf()` 硬契约）。
- `dsh.client` 只有 `platform`/`inject`/`external`/`immediately` 四个合法字段，`immediately: true` 是启动时预取 bundle 而非立即 apply；声明的宿主包以 `package.json` 的 `dsh.client.inject` 为准。
- `cordis.patch.yml` 只有一行 `- insert: [{ id: dsh-skill-panel, name: '@ztqing4agents/dsh-skill-panel' }]`。
- Client 按宿主「插件」页同构注册：`sidebar.panellist` 传 `id: PANEL_ID` / `order: PANEL_ORDER = 40` / `label: () => t('panel.label')`；`main` 传 `key: PANEL_ID` / `locale: NS` 与 `inject: () => ({store, api, runtime})`；`shell.overlay` 挂 ToastHost。`inject` 必须覆盖读到的每个 `ctx.*`（`uiWorkspace` 读前声明，`ctx.effect` 不进 inject）。
- 浏览器 `factory(require)` 三档：平台 seed（`@deepseek-ai/cordis`、`zod`、`@deepseek-ai/dsh-client-store`）→ provides（`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@tanstack/react-virtual`）→ 已注册 client 模块 → 抛错。primitives 浏览器导出只在 `@deepseek-ai/dsh-client-ui-primitives/client` 子路径；node 测组件先映射 `/client`，`useSyncExternalStore` 必须带第三个参数。
- 接线硬事实：`client.js` 自己调用 `window.__ModuleLoader__.load({id, factory})`，`id` 与 **scoped 包名**一致；样式自注入 `<style data-plugin-css="dsh-skill-panel/client.css">` 并按同选择器去重；客户端路由 URL 文档相对（`api/dsh-skill-panel/*`，无前导 `/`）。
- scoped 包名 `@ztqing4agents/dsh-skill-panel` ≠ 内部短 id `dsh-skill-panel`（cordis `name`、路由前缀、`NS`/`PANEL_ID`/`STYLE_ID`、`$DSH_HOME/dsh-skill-panel/`、patch `insert[].id` 不动，只有 `client.js` 装载 id 跟包名）。

## 构建方式

esbuild 打单一 CJS `client.js` 并套 `__ModuleLoader__.load` 外壳，产物入库（`scripts/build-client.mjs`）：入口 `src/client/app/index.tsx`，`bundle`、`format: 'cjs'`、`platform: 'browser'`、`target: 'es2022'`，`external` 通配 `@deepseek-ai/*` 并排除 `react`/`react-dom` 等宿主提供模块，locale JSON 内联，`minifyWhitespace` 连注释一起剥，`.css` 按文本导入并做原语类双写。`npm run check:client` 重打一次与已提交产物逐字节比对；改 `src/client/**` 或 `locale/*.json` 必须重打。

## 数据源与 rank 反推

两个数据源：A 自扫描 `$DSH_HOME/skills`（目录条目、软链事实、realpath、`SKILL.md` frontmatter、`_meta.json`），B `ctx.skills` 注册表快照（bundled/runtime/其它 provider 条目、项目级计数、同名裁决的 rank 参照）。
`SkillSummary` 不暴露 `rank`，由 `lib/registry.js` 的 `rankOfSummary` 反推：`source` → 100/200/300/400/500/600，`provider==='runtime'` 且缺 source → 250，其它 provider → 600；加新来源先补表。`mergeCatalog` 先按 name 取 rank 最小者（同 rank 自扫描优先）再对胜者判级，新鲜扫描不缓存。判据阶梯见 [data-model.md](data-model.md)。

## 索引源与 Git/JSON 边界

| 模块（`lib/market/sources/`） | 职责 |
| --- | --- |
| `git-address.js` | Git 输入规范化（只收 https，拒凭据、私网回环与 `-` 开头段）、canonical URL 与 `src-<12hex>` ID、owner 与 label/address 派生 |
| `public-host.js` | 主机公网性校验 `createHostGuard({lookup})` → `assertPublicHost(url)`（字面量 + DNS），`index.js` 同一实例注入 git 缓存与 registry，`git-cache.js` 不 import registry |
| `json-address.js` | JSON spec（`.json` 直连或两处 `.well-known` 探测）、canonical 索引 URL、`jsonSourceIdOf`、`ownerHandle`、label/address |
| `json-fetch.js` | JSON 出网：每跳 https + `assertPublicHost`，重定向 ≤3 跳，索引/文件大小与超时、`parseIndexDocument`（skill-md 与 files 两形） |
| `json-cache.js` | `$DSH_HOME/dsh-skill-panel/json-cache/<id>/index.json`：TTL、单源串行队列、降级、整目录清理 |
| `json-adapter.js` | JSON 源的 `MarketSource` 适配器：`ensureSkillFrontmatter` 三态合成、`jsonVersionOf`、digest 校验、`plan`/`fetchFile`/`versions` |
| `store.js` | `$DSH_HOME/dsh-skill-panel/sources.json`（`schemaVersion: 1`，含 `hiddenBuiltins` 与 `kind`）读写与上限；损坏降级空表，写侧原子替换 |
| `git-remote.js` | 唯一 git 子命令集（`ls-remote`、浅克隆、sparse-checkout、`ls-tree`、`rev-parse`），全部经注入的 `run` |
| `git-cache.js` | `$DSH_HOME/dsh-skill-panel/git-cache/<id>/{index.json,repo/}`：串行刷新队列、TTL、整目录换位、过期后复检 `assertPublicHost`、降级读缓存 |
| `git-adapter.js` | Git 源的 `MarketSource` 适配器：读缓存快照、`plan` 现算 size/sha256、`fetchFile` 只认清单路径；仅 `update===true` 严格比版本 |
| `registry.js` | 内置源与已注册 Git/JSON 源的运行时注册表：`reload()`、增删编排、`hiddenBuiltins`、`setHidden`、`builtins`/`defaultScopeId` |

- **出网红线**：`lib/market/**` 不 import `lib/local` 与 `node:child_process`；git runner 由 `index.js` 注入 `makeMarketDeps({git: {run: runGit}})`，`runGit` 属 `lib/local/git.js`；JSON 出网经 `upstream.js` 的 `getRaw`（单跳不跟随，重定向与每跳校验在 `json-fetch.js`），测试注入 `makeMarketDeps({http: {getRaw}, lookup})`。
- 自定义源台账与缓存都在 `$DSH_HOME/dsh-skill-panel/` 下（`sources.json`、`git-cache/`、`json-cache/`），不碰 `$DSH_HOME/skills/`；删源删两棵缓存与台账行。
- 路由接线：`routes/wrapper.js` 的 `route()` 支持 `kind`（`exact`/`prefix`）、`method` 数组与 `parseBody` 谓词（按请求决定是否读 body），既有 exact 路由不变；宿主 `match` 只看 pathname、exact 恒先于 prefix 且不看方法，`market/sources` 因此只挂一条 prefix 路由按方法分派（方法集 `GET`/`POST`/`PATCH`/`DELETE`，PATCH 切内置源可见性）。
- `market/sources` 的默认源由 `registry.defaultScopeId()`（首个可见来源）解析，`bootstrap`/`list` 缺 `source` 都走它；隐藏内置源仍注册在 `sourceById`。

## 视觉实现策略

三条路径：能拿到宿主组件就用 `@deepseek-ai/dsh-client-ui-primitives/client`；拿不到就把规则逐字转写成 `skc_` 自有类（宿主类名是构建哈希、不可进选择器）；新造只用宿主已有配方。构建期按 `host-shell/primitives.ts` 白名单把覆盖宿主 primitive 的单类双写为 `.skc_x.skc_x`（特异性 (0,2,0)，取值不变）。禁止同名 `--dsw-*`、import 宿主 `*.module.css`、第二套样式系统、宿主哈希类名，以及 `lib/**` 与 `src/client/**` 出现 CJK。视觉硬不变量见 [client.md](client.md)。

## 测试与验收分层

- L1 纯函数（无 I/O、时钟、DOM）：`node --test` 直接 import ESM，不需构建与浏览器。
- L2 临时目录 / 假请求：`fs.mkdtemp(os.tmpdir())` 或手工构造 `{socket, headers}`，结束清理。
- L3 假 DOM：`renderToStaticMarkup`（`react-dom/server`）断言组件树与 ARIA，**不用 jsdom**、不验样式计算；组件因此接受显式 props（页面只从 store + api props 取数，`PageHeader` 纯 props）。
- L4 只能真机：像素几何、令牌解析、暗色、滚动停靠、热刷新、coarse 指针；用 `scripts/cdp.mjs` 隔离实例采集，见 [host-support.md](host-support.md)。

用例编号 K 只增不复用、退役号不复用，真源在 `test/**/*.test.mjs` 的标题与断言，不在契约抄用例清单；夹具树在 `test/fixtures/`。

## 验收

`npm run check`、`npm test`、`npm run check:host-drift`（手动）；`test/contracts/bundle-contract.test.mjs` 守运行时白名单与产物上限，`test/contracts/client-css.test.mjs` 与 `test/client/styles.test.mjs` 守样式单点与原语类双写，`test/contracts/hosts.test.mjs` 守宿主声明面。
