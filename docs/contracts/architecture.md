# 架构与接线

> 类型：契约
> 读者：判断「为什么这样接」、加删模块、改构建/接线/依赖或从源码反推档位的人
> 真源：`package.json`、`cordis.patch.yml`、`index.js`、`lib/**`、`src/client/**` 的实际导出、`scripts/build-client.mjs`
> 更新触发：加删模块、换构建方式、改依赖或座位接线、改合并与 rank 反推表时同步改本文件
> 规模上限：300

## 范围

两半拆分与接线、模块边界、构建与测试分层、数据源与视觉实现策略。类型判据与错误码分别见 [data-model.md](data-model.md)、[routes.md](routes.md)，宿主版本与区间见 [host-support.md](host-support.md)。

## 架构与模式

一个包、两半、四个导出点：Host 半部是纯数据面（node ESM，扫描/判定/写入/全量路由，零 React），Client 半部是纯展示面（esbuild 单产物 `client.js`），二者只通过 `/api/dsh-skill-panel/*` 的 JSON 契约耦合。已安装详情正文本地读盘（`lib/scan.js` 的 `readSkillContent`），不借 `market/detail`：详情答的是「磁盘上这一份」，与上游允许不一致。

v2.0.0 口径：`app/`（组合根、`createAppRuntime()` 每 apply 建一套三切片 store、`coordinator.ts` 跨切片联动、`dispose()` 收尾）→ `domains/{installed,market,updates}`（各含 `store.ts`/`controller.ts`）→ `shared/`；`host-shell/` 只留展示壳与 `primitives.ts` 唯一原语出口。
样式由 `host-shell/tokens.css`、`host-shell/layout.css`、`shared/feature.css` 三份真实 CSS 拼装，令牌由 `docs/reference/host-baseline.json` 生成，构建期按白名单把原语类双写提特异性。`index.js` 以 `WeakSet<ctx>` 守重入；写路由统一走 `wrapper.js` 并共用 `lib/shared/write-lock.js` 同一锁表；`install` 拆 fetch/stage/swap 三段、三级回滚语义不变。

## 模块边界

| 路径 | 职责与边界 |
| --- | --- |
| `index.js` / `cordis.patch.yml` | Host 入口（`name`/`inject`/`apply`、`dshHome`/`skillsRoot`、装配路由、`ctx.effect` 释放、`WeakSet<ctx>` 重入）；bundle 层一行 `insert` |
| `lib/classify.js`、`lib/scan.js`、`lib/registry.js`、`lib/ledger.js`、`lib/names.js`、`lib/provider-toggles.js` | 本地数据面：9 级判据/合并（纯函数）、技能根扫描与单条直读、注册表快照与 rank 反推、四台账只读降级、名字/路径判据、自有开关存储 |
| `lib/frontmatter.js`、`lib/write-skill.js` | 字节级 frontmatter 读写（只替一行、保 CRLF/BOM）与原子写 + 指纹 + 回读回滚；不碰路由 |
| `lib/routes.js`、`lib/routes/{wrapper,context,skills,market,local}.js` | 路由装配（固定顺序 skills→market→local）与统一 wrapper（围栏/Origin/日志）/上下文/三个路由域；互不 import 对方域模块 |
| `lib/shared/` | 零依赖基元：常量、错误基类与状态表、写锁 `write-lock.js`、bounded-cache、fs-utils、map-limit；只 import `node:*` |
| `lib/local/` | 本地写面（`rules` 纯判据、`copy`、`git`、`errors`、编排）；只经 context 与路由层耦合 |
| `lib/market/` | 市场面：`sources/`（skillhub/clawhub 配置 + mirror 公共部件）、`upstream.js`（唯一出网口）、`install{,-fetch,-stage,-swap}.js`、`store.js`、`identity.js`/`normalize.js`/`query.js`/`backfill.js`/`meta-schema.js`、errors |
| `src/client/app/` | 组合根：`index.tsx`（inject/注册）、`runtime.ts`（每 apply 一套 store/控制器）、`coordinator.ts`、`page.tsx`、`header.tsx`、`selectors.ts` |
| `src/client/domains/{installed,market,updates}/` | 三切片：`store.ts` + `controller.ts` + 视图组件；不互引他人 `store.*`、不直连 primitives，跨切片只经 coordinator |
| `src/client/host-shell/` | 宿主展示壳（page-chrome、master-detail、detail-shell、discover-shell）、`primitives.ts` 唯一原语出口、`tokens.css`（生成）/`layout.css`；不 import domains |
| `src/client/shared/` | `api.ts`、`avatar.ts`（6 组色板）、`feature.css`、`hooks.ts`、`markdown.tsx`、`toast.tsx`、`translate.ts`、`types.ts`、`workspace.ts` |
| `src/client/styles.ts` | 只拼装三份 CSS，不写模板字符串 |
| `locale/{zh,en}.json` | 文案唯一真源（单层扁平点号键 + 顶层 `meta` 例外） |
| `scripts/` | 构建（`build-client`/`client-css`）、门禁（`check-*`、`hosts`/`host-drift`/`sync-hosts`/`sync-host-tokens`/`check-version`/`release-body`）、测试入口（`run-tests`/`test-compat`/`cdp`）、`asar-read`、`semver-lite` |
| `test/` | `unit/` `client/` `routes/` `contracts/` 四栏，QA 维护 |
| 依赖与包清单 | 以 `package.json` 为唯一真源，不抄依赖包表 |

## 包形态与接线

### 两半拆分与导出

`exports["./client"]` 必须是字符串 `"./client.js"`（宿主 `clientExportOf()` 硬契约）；`dsh.client` 只有 `platform`/`inject`/`external`/`immediately` 四个合法字段，`immediately: true` 表示启动时预取 bundle，不是立即 apply。
`dsh.client.inject` 只影响 bundle 加载顺序，真正座位等待由 `ctx.slots.inject` 完成；实际声明的四个宿主包为 `@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-layout`、`@deepseek-ai/dsh-client-ui-sidebar`、`@deepseek-ai/dsh-client-ui-primitives`。

### cordis.patch.yml 与侧栏/主区注册

`cordis.patch.yml` 只有一行 `- insert: [{ id: dsh-skill-panel, name: '@ztqing4agents/dsh-skill-panel' }]`，让包可被 profile bundle 选中。
Client 半部按宿主「插件」页同构注册：`ctx.slots.inject('sidebar.panellist', ...)` 传 `id: PANEL_ID` / `order: PANEL_ORDER = 40` / `label: () => t('panel.label')`；`ctx.slots.inject('main', ...)` 传 `key: PANEL_ID` / `locale: NS` 与 `inject: () => ({store, api, runtime})`；`ctx.slots.inject('shell.overlay', ...)` 挂 ToastHost。

### 运行时 require 三档

浏览器 `factory(require)` 解析顺序：平台 seed（`@deepseek-ai/cordis`、`zod`、`@deepseek-ai/dsh-client-store`）→ provides（`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@tanstack/react-virtual`，由 `dsh-client-ui-react` 转发）→ 已注册 client 模块 → 抛错。
primitives 是独立包，0.4.0 起浏览器导出只在 `@deepseek-ai/dsh-client-ui-primitives/client` 子路径；node 测组件先映射 `/client`，`useSyncExternalStore` 必须带第三个参数否则 SSR 抛错。客户端只允许 `require` 这三档里的模块，其余走 `ctx.*` 或自己的路由。

### 接线硬事实

1. `client.js` 自己调用 `window.__ModuleLoader__.load({id, factory})`，`id` 与 **scoped 包名**一致（宿主强制，`check:client` 守 `id == pkg.name`）。
2. 样式自注入为 `<style data-plugin-css="dsh-skill-panel/client.css">` 并按同选择器去重。
3. 客户端路由 URL 必须**文档相对**（`api/dsh-skill-panel/*`，无前导 `/`），GUI 用 `<base href="./">`。
4. scoped 包名 `@ztqing4agents/dsh-skill-panel` ≠ 插件内部短 id `dsh-skill-panel`：cordis `name`、全量路由前缀、`NS`/`PANEL_ID`/`STYLE_ID`、`$DSH_HOME/dsh-skill-panel/`、patch `insert[].id` 一律不动，只有 `client.js` 装载 id 跟包名。

## 构建方式

esbuild 打单一 CJS `client.js` 并套 `__ModuleLoader__.load` 外壳，产物入库（`scripts/build-client.mjs`）：入口 `src/client/app/index.tsx`，`bundle: true`，`format: 'cjs'`，`platform: 'browser'`，`target: 'es2022'`，`external` 通配 `@deepseek-ai/*` 并排除 `react`/`react-dom` 等宿主提供模块，locale JSON 内联，`minifyWhitespace` 连注释一起剥（`legalComments: 'none'`），`.css` 按文本导入并做原语类双写。
`npm run check:client` 重打一次与已提交产物逐字节比对；改 `src/client/**` 或 `locale/*.json` 必须重打。

## 数据源、合并与 rank 反推

两个数据源：A 自扫描 `$DSH_HOME/skills`（目录条目、软链事实、realpath、`SKILL.md` frontmatter、`_meta.json`），B `ctx.skills` 注册表快照（bundled/runtime/其它 provider 条目、项目级计数、同名裁决的 rank 参照）。
`SkillSummary` 不暴露 `rank`，由 `lib/registry.js` 的 `rankOfSummary` 反推：`source` → 100/200/300/400/500/600，`provider==='runtime'` 且缺 source → 250，其它 provider → 600；加新来源先补表。`mergeCatalog` 先按 name 取 rank 最小者（同 rank 自扫描优先）再对胜者判级，新鲜扫描不缓存，`list` 单请求、`complete: false` 时仍返回已收集项。判据见 [data-model.md](data-model.md)。

## 视觉实现策略

三条路径：能拿到宿主组件就用 `@deepseek-ai/dsh-client-ui-primitives/client`（SegmentedTabs / Switch / Button / Tooltip / Toast / StateDot / 图标）；拿不到就把规则逐字转写成 `skc_` 前缀自有类（宿主类名是构建哈希、不可进选择器）；新造只用宿主已有配方（软链只读标记、页脚计数行、添加组禁用态），不引入新视觉语言。
构建期按 `host-shell/primitives.ts` 的白名单把覆盖宿主 primitive 的单类双写为 `.skc_x.skc_x`（特异性 (0,2,0)，取值不变）。禁止：同名 `--dsw-*`、import 宿主 `*.module.css`、第二套样式系统、宿主哈希类名、`lib/**` 与 `src/client/**` 出现 CJK。刻度见 [visual.md](visual.md)，宿主形状见 [host-plugin-page.md](../reference/host-plugin-page.md)。

## 测试与验收分层

- L1 纯函数（无 I/O、时钟、DOM）：`node --test` 直接 import ESM，不需构建与浏览器。
- L2 临时目录 / 假请求：`fs.mkdtemp(os.tmpdir())` 或手工构造 `{socket, headers}`，结束清理。
- L3 假 DOM：`renderToStaticMarkup`（`react-dom/server`）断言组件树与 ARIA，**不用 jsdom**，不验样式计算；所以组件接受显式 props（页面只从 store + api props 取数，`PageHeader` 纯 props）。
- L4 只能真机：像素几何、令牌解析、暗色、滚动停靠、热刷新、coarse 指针；用 `scripts/cdp.mjs` 隔离实例采集，命令见 [host-support.md](host-support.md)。

用例编号 K 只增不复用、退役号不复用，真源在 `test/**/*.test.mjs` 的标题与断言，不在契约抄用例清单；夹具树在 `test/fixtures/`。测试四栏：`unit/` `client/` `routes/` `contracts/`。

## 验收

`npm run check`、`npm test`、`npm run check:host-drift`（手动）；`test/contracts/bundle-contract.test.mjs` 守运行时白名单与产物上限，`test/contracts/client-css.test.mjs` 与 `test/client/styles.test.mjs` 守样式单点与原语类双写。
