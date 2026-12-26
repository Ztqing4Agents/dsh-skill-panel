# 文件清单与依赖

> 类型：契约
> 读者：找「这个文件管哪一段」、要加删文件，或要核对依赖包与宿主区间的人
> 真源：`git ls-files` 的实况、`package.json` 与 `scripts/hosts.mjs`
> 更新触发：加删文件、换目录归属、改依赖或宿主区间时同步改 §2 / §6 / 附录 G
> 规模上限：300

2026-11-29 从 `docs/contracts/architecture.md` 迁出（原 §2 文件清单、§6 依赖包），并从 `docs/contracts/market.md` 收进附录 G；编号保持原值。

## 范围

一张「哪个文件是什么」的表（§2）、依赖包与 peer 区间（§6），以及市场半部逐文件的职责与归属（附录 G）。

它回答「东西在哪、引了谁」；为什么这样接在 `docs/contracts/architecture.md` §1，接口与错误码在各自契约里。

## 条款

### 2 文件清单

相对仓库根；标 **★** 的由构建产出并入库。

#### 2.1 包根与接线

| 文件 | 职责 |
| --- | --- |
| `package.json` | 包清单：`exports` / `dsh.client` / `peerDependencies` / `scripts`（build、check（九门）、check:i18n、check:syntax、check:arch、check:types、check:docs:standards、check:host-drift、prepublishOnly、sync:host-tokens、test、test:coverage）/ `files` |
| `cordis.patch.yml` | bundle 层：一条 `insert` 让包可被 profile 选中 |
| `index.js` | **Host 半部入口**：`name` / `inject` / `apply(ctx, config)`；解析 `dshHome`/`skillsRoot`，装配 `makeRoutes()`，`ctx.effect` 注册与释放路由；重入守卫是 `WeakSet<ctx>`（同一 ctx 幂等、不同 ctx 各自挂载、dispose 后删除该 ctx 可重挂） |
| `client.js` ★ | **Client 半部产物**：`__ModuleLoader__.load` 外壳 + 全部页面代码（由 `scripts/build-client.mjs` 生成） |
| `.github/workflows/ci.yml` | CI：push `main` + `pull_request`；`permissions: contents: read`；按 PR/ref 的 concurrency（`cancel-in-progress`）；Node 20/22/24 矩阵（`fail-fast: false`），每档 `npm ci` 后跑 `npm run check && npm test`；两个 action 与 `publish.yml` 同 SHA 锁定，无 `registry-url`/token |
| `tsconfig.json` / `tsconfig.lib.json` / `tsconfig.client.json` | 类型门禁三件（`check:types` = `tsc -p tsconfig.lib.json && tsc -p tsconfig.client.json`，根文件只做 references）：lib 的 include 显式列出 16 个已纳管文件（`ledger.js`、`names.js`、`shared/{bounded-cache,constants,errors,fs-utils,map-limit,meta-flatten,write-lock}.js`、`local/errors.js`、`market/errors.js`、`market/skill-dir.js`、`http.js`、`loopback.js`、`routes/wrapper.js`、`routes/skills.js`；`allowJs` / `checkJs`、`module`/`moduleResolution: NodeNext`、`strict: false`、`types: ["node"]`，全 lib 无 `@ts-nocheck`、不给未纳管文件贴注释）；client include `src/client/**/*`（客户端全量 TS、`styles.ts`，`allowJs: false` / `allowImportingTsExtensions: true` / `checkJs: false`，TS 面 `strict: true`、`noUncheckedIndexedAccess`、`jsx: react-jsx`、`types: []`） |
| `assets/icon.svg` | 插件列表图标（`package.json` 的 `icon` 指向它） |
| `README.md` / `AGENTS.md` | 使用者视角（能力、安装、已知限制）与维护者视角（命令、真源文件地图、硬约束：不手改产物、不硬编码中文） |
| `locale/{zh,en}.json` | 两语唯一文案真源（`zh.json` 含 `meta.title` = 插件名、`panel.label`、全部 UI 键）；两语键集必须完全一致，`check:i18n` 强制 |

#### 2.2 Host 半部（`lib/`，纯 node ESM，无构建）

| 文件 | 职责 |
| --- | --- |
| `lib/names.js` | `isSkillName()`（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）、`isAbsoluteSkillFile()`、`isWithin(root, path)`、`identityKey(provider,name)`、上游身份三段正则 + `isUpstreamIdentity(sourceId, owner, slug)`（市场路由的白名单也取这三个常量） |
| `lib/loopback.js` | loopback 围栏纯函数：`isLoopbackAddress` / `isLoopbackHostname` / `isProxiedRequest` / `isLoopbackRequest(req)` |
| `lib/http.js` | `readJsonBody(req, {maxBytes, objectOnly})`、`asJsonObject`、`writeJson(res, status, body)`、`ok()/fail()` 信封 |
| `lib/frontmatter.js` | `parseFrontmatter(text)`、`stripFrontmatter(text)`、`setDisableModelInvocation(bytes, disabled)`（**字节级纯函数**） |
| `lib/write-skill.js` | 指纹 → 临时文件 → fsync → rename → 回读校验 → 失败回滚（`writeDisableFlag(path, disabled)`） |
| `lib/ledger.js` | R5 四个台账的只读解析（`installed.json` / `repositories.json` / `.skills-lock.json` / 自有记录），全部损坏降级 |
| `lib/scan.js` | 扫描 `$DSH_HOME/skills`（跳过 `.system`、点文件、非技能条目）；产出 `ScanCandidate[]`（含 `symlink`/`realPath`、`upstream` 身份三元组、`version`）；`readSkillCandidate(skillsRoot, name)` 按安全技能名直读单个候选（detail 用）；`readSkillContent(row)` = 详情页那一次读盘（围栏见 `docs/contracts/routes.md` §3.3.3） |
| `lib/registry.js` | `snapshotRegistry(ctx.skills, cwd)` + `rankOfSummary(summary)`（= 先按 `source`/`provider` 映射成 level，再调 `classify.rankOf(level)`；映射表见 1.4.3）；summary 的 `resourceBase.path` 由 `lib/classify.js` 的 `buildRow` 透出成 `Row.originPath`（内置块靠它算包名，纯展示，不参与判据） |
| `lib/classify.js` | **纯函数核心**：`rankOf(level)`、`classifySkill(input)`、`buildRow(facts)`（导出的行构造器，merge 与 detail 直查共用）、`mergeCatalog({scanned, registry, ledger})`、`buildGroups()` |
| `lib/provider-toggles.js` | 自有存储 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`：`deserialize`/`serialize`/`read`/`setEnabled`（进程内写串行、fsync 原子写、损坏降级）。同族的另一份自有存储是 `lib/market/store.js` 的安装台账（形状与 `writeAtomic` 见 `docs/contracts/market-install.md` §3.7.4） |
| `lib/routes.js` | 路由入口：`ROUTES` / `WRITE_STATUS`（从 `lib/shared/errors.js` 原样 re-export）/ `statusOf` 与 `makeRoutes(ctx, deps) → WebRoute[]`；`makeRoutes` 只负责装配，顺序固定为 skills（5）→ market（8）→ local（2）。本地面逐条清单见 `docs/contracts/routes.md` §3.3，市场面见 `docs/contracts/market-routes.md` §3.7（两条图片端点与收藏写路由已不存在）；逐条清单与条数以两份契约为准 |
| `lib/routes/wrapper.js` | `createRouteWrapper({logger})` → `guard` / `logFailure` / `respondFailure` / `route()`：**统一包装**（`auth: 'anonymous'`；不再有 `kind`）——`guard` 先 loopback 围栏、再对 `mutating` 路由做 `Origin` 校验（携带非回环 Origin ⇒ `403 E_FORBIDDEN`）、再判方法；`route({mutating, parseBody})` 不把这两个字段泄漏到注册对象上；`parseBody` 统一 `readJsonBody` 并转成 `400 E_BAD_REQUEST`；所有失败经 `respondFailure`：`RouteError` 用自身 status，其余带已知 code 异常查四张 status 表，并**恰好记一行**日志（`{route,code}`，仅 `E_INTERNAL` 附 `error`）；不 import 入口、上下文或域模块 |
| `lib/routes/context.js` | `createRouteContext({ctx, deps, ROUTES})`：解析 logger 与 market，构造 `panelCwd` / `collect`（出参含 `ledger.sources`、`providerToggles{readable,disabled}`）/ `rescan` / `withWriteLock` / `localSkills` / `findRow` / `rowByName`（detail 直查：registry 低 rank 胜出，否则 `readSkillCandidate` 直读目录；直读仅当 `candidate.declaredName === name`，否则回退一次完整 `collect` + `findRow`，再回退 registry）/ `countOf` / `queryCwd` / `queryOf` / `requireSource` / `requireScope` 与 `route`；只 import `wrapper.js` 与核心 helper，不 import 入口或三个域 |
| `lib/routes/skills.js` | `createSkillsRoutes(context)`：已安装面 5 条（`list` / `toggle` / `provider-toggle` / `health` / `detail`）；`detail` 用 `rowByName` 直查 + `publicUrlOf(row.upstream)`；`toggle` 持 `local:<name>` 写锁、`provider-toggle` 持固定 key `__provider_toggles__`（导出 `PROVIDER_TOGGLES_LOCK_KEY`），锁覆盖 collect→校验→写整段；`health` 复用 `collect(cwd,{icons:false})`；不 import 入口 / 上下文 / wrapper / 其他域 |
| `lib/routes/market.js` | `createMarketRoutes(context)`：市场面 8 条（bootstrap / list / detail / installed / install / versions / update / icons）；bootstrap 保留 scope 计数与 `sources: scopesFor()`，versions 在 `writeJson` 后 `await backfillPublisherId`；不 import 入口 / 上下文 / wrapper / 其他域 |
| `lib/routes/local.js` | `createLocalRoutes(context)`：本地写面 2 条（`add` / `remove`），只把 HTTP 请求适配到 context 的 `localSkills`；不 import 入口 / 上下文 / wrapper / 其他域 |
| `lib/local/`（本地写入面） | `errors.js`（`LocalError extends RouteError`，构造时带 status（`LOCAL_STATUS ?? SHARED_STATUS ?? FACE_STATUS ?? 500`）；`LOCAL_STATUS` 四个新码 + `asLocalError` 归一，状态表沿用 `SHARED_STATUS`）、`rules.js`（纯判据：`expandHome` / `skillNameOf` / `shadowOf` / `LOCAL_LIMITS` / `checkPlan` / **`classifyAddSpec`**（`spec` → path 或 github）/ **`locateSkillDir`**（克隆后定位源目录），见 `docs/contracts/routes.md` §3.2.6）、**`git.js`**（唯一的子进程出口：`cloneRepo` 走 `execFile` + `--depth 1 --single-branch [--branch <ref>] --no-recurse-submodules`；**env 自建、不带父环境**（`PATH`/`HOME`/可选 `TMPDIR` + `LC_ALL=C`/`GIT_TERMINAL_PROMPT=0`/空 `GIT_ASKPASS`·`SSH_ASKPASS`/`SSH_ASKPASS_REQUIRE=never`/`GCM_INTERACTIVE=never` + `GIT_CONFIG_COUNT|KEY_0|VALUE_0` 表达 `credential.helper=''`，共 11–12 键）；输出 ≤16384、60s 超时 + SIGKILL、诊断不落日志也不过 `message`）、`copy.js`（复制管线：`.skc-install-*` 临时目录 → 逐文件复制 → 目录 fsync → 占位 `mkdir` + `rename`）、`index.js`（`createLocalSkills({skillsRoot, dshHome, store, withWriteLock, rescan, copy?, git?})` → `{add, remove}`，守卫 S0–S12 / D0–D9 / G0–G12 在 `docs/contracts/routes.md` §3.3.4；**`copy` 与 `git` 都可注入**——缺省用 `copy.js` 的真实实现，前者只为让 S10「落位失败」与 S11「回读名不一致」在 node 里造得出失败点、后者让「无 git / 超时 / 404 / 定位多候选」在 L2 里造得出来；两者都**不改变守卫顺序与错误码**）。**它不弹自己的锁**：`withWriteLock` 由 `createInstaller` 提供（同一张锁表，见 `docs/contracts/decisions.md` 附录 S-8） |
| `lib/market/`（市场面） | 源适配器、上游客户端、安装**与覆盖安装**链路、一份自有存储（台账）；本表不展开，逐个职责与文件清单见 `docs/contracts/file-map.md` 附录 G |
| `lib/shared/`（两面共用的零依赖基元） | 只 import `node:*`：`fs-utils.js`（`syncDirectory` / `pathExists`）、`meta-flatten.js`（`flattenMeta`，`scan.js` 与 `market/meta-schema.js` 共用这一份）、`map-limit.js`（`mapLimit` 按输入序返回；`market/upstream.js` 仍 re-export）、`errors.js`（`RouteError` 基类（实例带 `code/status/detail`，构造第 4 参可显式给 status）+ `routeError` + `SHARED_STATUS` 7 个两面共有码 + `WRITE_STATUS` 6 个写面码）、`constants.js`（`.skc-install-` / `.skc-update-` / `.skc-backup-`）、`bounded-cache.js`（`createBoundedCache(maxEntries)` LRU，默认 1000）、`write-lock.js`（`MAX_CONCURRENT_WRITES = 2` + `createWriteLock({maxConcurrent})` → `{withWriteLock,isLocked,running}`：同 key 或全局满立即抛带 `code='E_INSTALL_BUSY'`、`status=429` 的错误，坏参数 `E_BAD_QUERY` 400，`try/finally` 释放；不 import 同目录文件）。**依赖方向守卫**：`lib/local/**` 与 `lib/market/**` 互不 import（含 JSDoc 形式），由 `test/unit/shared.test.mjs` 静态断言 |

#### 2.3 Client 半部源码（`src/client/`，ESM + JSX，esbuild 打包）

| 文件 | 职责 |
| --- | --- |
| `src/client/app/index.tsx` | `apply(ctx)`：注册 locale 字典、注入样式表、注册 `sidebar.panellist` + `main` + `shell.overlay`（toast），`createAppRuntime({t})` 建一套 runtime，cleanup 先跑 disposer 再 `runtime.dispose()` |
| `src/client/app/page.tsx` | 薄组合根 `SkillsPage`：绑定 runtime、`useCompactViewport`、侧栏宽度持久化、页头 / 已安装工作区 / 市场面板 / 添加弹窗拼装（无业务分支） |
| `src/client/app/header.tsx` | `PageHeader` 包装：算好文案/页签后渲染 `host-shell/page-chrome.tsx` 的 `PageChrome`，无 DOM 量测 |
| `src/client/app/runtime.ts` | `createStore()` 合并三切片 store（`getSnapshot` 形状不变、64 个 action 名保留、跨切片 action 原子写）；`createAppRuntime()` 建 store + api + 三 controller + coordinator；`bindAppRuntime({store,api,t})` 按 store WeakMap 缓存 |
| `src/client/app/coordinator.ts` | 四条跨切片联动：市场安装标脏 → 已安装重读一次（仅 installed 页签）、升级落地 → `updateApplied`（写 identity/fromIdentity 两条 checks + payload/detailCache/notice）、locale 切换 → `marketLocale`、`detailOrigin:'market'` 往返还原 |
| `src/client/app/selectors.ts` | **纯函数 selector**：`selectSkillsView(state)`、`skillsViewEqual(a, b)`、`selectIconSync(state)`、`installedVisualsOf(payload, icons, names)` |
| `src/client/shared/api.ts` | `SkillCenterApi`：`list()` / `toggle({name,path,enabled})` / `toggleProvider({provider,name,enabled})` / `skillDetail({name})` 与市场六法；文档相对 URL；把 `{code,data,message}` 归一成 `ApiError{code}` |
| `src/client/shared/hooks.ts` | **共享 hook**：`useStoreSelector`、`shallowEqual`、`useMenuScrollGuard`、`useCompactViewport`（`useSyncExternalStore` 三参） |
| `src/client/shared/workspace.ts` | **纯函数**：侧栏宽度 `clampSidebarWidth` / `readSidebarWidth` / `writeSidebarWidth`、`normalizeSearch` / `entryMatches` / `filterEntries`、`collapsedEntries`、`safeExternalUrl`、`needsVersionCheck`（TTL）、`normalizeMarketView` / `readMarketView` / `writeMarketView` |
| `src/client/shared/avatar.ts` | **纯函数（无 React）**：`SKC_AVATAR_TONES`（6 组 `{bg, ink}` 粉彩）+ `avatarOf(name)`（首个字母/数字大写 + FNV-1a 散列选色），node 可直接测 |
| `src/client/shared/translate.ts` | `Translate` 类型 + `identityTranslate`（无 locale 座位的恒等翻译，全仓唯一一份） |
| `src/client/shared/markdown.tsx` | 两页共用的正文渲染 `MarkdownBlock` + 兜底 |
| `src/client/shared/toast.tsx` | `shell.overlay` 占位者：渲染刷新失败 toast（primitives `Toast`），离开页面后仍可见 |
| `src/client/domains/installed/store.ts` | 已安装切片 store：`createInstalledStore()` + 26 个 action 原名原语义；状态 = 原 `initialState()` 去掉 `checks/refreshProgress/market` |
| `src/client/domains/installed/controller.ts` | 已安装页异步编排：`load` / `readList` / `loadDetail` / `openRow` / `openPlugin` / `selectEntry` / `toggle` / `runUpdate` / `runAdd` / `runRemove` / `refreshAll`；视图快照 `refreshing/add/updatingKey/deletingKey` |
| `src/client/domains/installed/model.ts` | **纯函数**：`toGroups(payload)`、`rowViewState`、`isPending`、`rowByKey`、`detailStateOf`、`needsVersions`（5 分钟 TTL）、`deletable`、`reasonText`、`identityOf` / `targetOf` / `detectionTargets` / `verdictOf` / `checkPhaseOf` |
| `src/client/domains/installed/sidebar.tsx` | `SidebarList` / `buildSidebarGroups` / `SidebarResizeHandle`：已安装→本地→内置分组、搜索、折叠、更新蓝点、拖拽 / 键盘宽度手柄 |
| `src/client/domains/installed/detail.tsx` | `InstalledDetail` / `PluginDetail` / `WelcomePane` / `DetailControls`（`EnableControl`、`ReadonlyTag`）：详情壳包装与欢迎态 |
| `src/client/domains/installed/dialogs.tsx` | 「我的」页签的两个弹窗：`AddSkillDialog` 与 `DeleteConfirm`，规范见 `docs/contracts/client.md` §3.9.7 |
| `src/client/domains/installed/workspace.tsx` | 已安装工作区 JSX（`MasterDetail` + `SidebarList` + `DetailPane` + 滚动效应），从 page 抽出的组合块 |
| `src/client/domains/market/store.ts` | 市场切片 store：`initialMarket()` 33 字段 + 33 个 action 原名原语义 |
| `src/client/domains/market/controller.ts` | 市场异步编排：`boot` / `loadInstalled` / `loadFirst` / `loadMore` / `loadDetail` / `refresh` / `askInstall` / `askUpdate` / `confirmInstall` / `confirmUpdate` / `syncIcons`（headless 图标/标题循环） |
| `src/client/domains/market/model.ts` | **纯函数**：`marketKeyOf` / `marketQueryKeyOf` / `mergeBatches` / `metaSegments` / `visibleCategories` / `chipList` / `installViewOf` / `updateFailKeyOf` / `emptyKindOf` / `detailFacts` / `reasonKeyOf` |
| `src/client/domains/market/panel.tsx` | `MarketPanel`：默认 list / 可选 grid 双视图、工具栏、分类 chips、骨架 / 尾部、整页态、`DetailDocument` 详情切换、确认弹窗、触底预取、市场滚动保存与已安装跨页签回调 |
| `src/client/domains/market/filters.tsx` | 搜索框（250ms 防抖 + 回车立即 + 清空复位）、来源菜单、排序菜单、手动刷新、list/grid 切换（aria-pressed + Tooltip）、分类 chips |
| `src/client/domains/market/card.tsx` | 一个市场条目：list 行与 grid 卡共用；`MarketIcon` / `InstallAction` 七态（已安装/已是最新可点跨页签） |
| `src/client/domains/market/detail.tsx` | 内嵌详情：面包屑返回 + 头 + `FactsTable` 事实表 + `DetailDocument` 正文 + 文件清单 |
| `src/client/domains/market/confirm.tsx` | `MarketConfirm`（安装确认）与 `UpdateConfirm`（更新确认，带作者漂移行） |
| `src/client/domains/market/marks.tsx` | 两枚来源品牌位图（data URI 常量）+ 三段字形；无 hook、无状态 |
| `src/client/domains/updates/store.ts` | 版本检测切片 store：`checks` + `refreshProgress`、`appliedChecks` 与 4 个 action 语义（`versionsPatch/dropStaleVersions/progressSet/checkLanded`）；`updateApplied` 由 `app/runtime.ts` 合并 store 组装 |
| `src/client/domains/updates/controller.ts` | 版本检测控制器：`ensure`（5 分钟 TTL）、`checkOne`（in-flight 表去重 + `updatingKey` 跳过）、`checkAll`、`recheck`、`setUpdating`、原子 `refresh`（loading → reload → checking → 400ms 下限）、`askVersions` |
| `src/client/styles.ts` | 薄拼装：`import tokens/layout/feature from '*.css'` → `[tokens, layout, feature].join('\n')`，导出只有 `cn` 与 `injectStyles()`（按 `data-plugin-css` 注入单份样式表） |
| `src/client/host-shell/tokens.css` | 由 `scripts/sync-host-tokens.mjs` 从 `docs/reference/host-baseline.json` 确定性生成的宿主刻度令牌（`:root` 15 个 `--skc-host-*` + 末尾窄屏 `@media` 覆写；宿主私有变量归一化为独立求值表达式）；由 `styles.ts` 拼装进最终样式表 |
| `src/client/host-shell/dsh-primitives.d.ts` | ambient 声明：`@deepseek-ai/dsh-client-ui-primitives/client` 实际用到的 39 个导出、`*.css` 默认导出与 `DshSkillPanelHost.HostContext`（供 M2 与类型门禁） |
| `src/client/host-shell/primitives.ts` | 宿主原语唯一出口：单个 `export { … } from '@deepseek-ai/dsh-client-ui-primitives/client'` 重导出 39 个符号 + 只读 `PRIMITIVE_NAMES`；全仓 `src/client` 只有本文件与 `.d.ts` 出现宿主包 specifier |
| `src/client/host-shell/breakpoints.ts` | 断点真源：`PAGE_FRAME_MAX_WIDTH=767`、`PAGE_FRAME_MEDIA_QUERY='(max-width: 767px)'`、`DETAIL_FOLD_MAX_WIDTH=740`；`shared/hooks.ts` 与 `detail-shell.tsx` 读取它，CSS 保留 767 字面量、740 不进 CSS |
| `src/client/host-shell/layout.css` | 真实 CSS：页框/顶栏/页签/添加菜单、两栏 workspace/侧栏/拖拽/返回栏/欢迎态、共享原子/骨架/iconTile/failure/tabPanel、详情壳与版本卡/repo link、市场骨架与 MarketCardFrame 骨架 |
| `src/client/shared/feature.css` | 真实 CSS：业务微调（roTag/refreshCount/reason/footer、市场 toolbar/search/chips/notice/文案区、市场详情内容、DetailAction 按钮群/danger/plugin 行/弹窗宽度、toast 副行） |
| `src/client/host-shell/cordis-bridge.ts` | `ctx.*` 桥接：`agentCreatorOf` / `activeLocaleOf` / `watchLocale` / `uiDictionary` / `registerPanel(ctx, seat, shared)` / `registerToast(ctx, seat, shared)`；`app/index.tsx` 只保留身份、字面量 `inject` 与 `apply` 编排 |
| `src/client/host-shell/page-chrome.tsx` | 纯展示壳 `PageChrome`（顶栏、页签、添加组/菜单）；无 hook、无 locale key，文案与页签由 `app/header.tsx` 算好传入 |
| `src/client/host-shell/master-detail.tsx` | 纯展示壳与手柄：`SIDEBAR_MIN/MAX/DEFAULT/KEY_STEP`、`clampSidebarWidth`、`SidebarResizeHandle`、`SidebarSearchField`、`SidebarNavigation`、`MasterDetail`、`DetailPane`、`MobileBackBar`、`WelcomeSurface`（`shared/workspace.ts` 再导出宽度 helper） |
| `src/client/host-shell/detail-shell.tsx` | 统一详情壳：`DetailHero`、`DetailRailSection`、`DetailFrame`（`useId`/`useRef`/`useState` detailTab、ResizeObserver + `DETAIL_FOLD_MAX_WIDTH`、SSR 无 ResizeObserver 不进 compact、`resetKey` 回 overview、rootAttrs 与 columns 后 children） |
| `src/client/host-shell/discover-shell.tsx` | 发现/市场展示壳：`tileElement`/`useIconState`/`IconTile`、`MarkdownBoundary`/`MarkdownSurface`、`OverlayToast`、`MarketCardFrame`、`CardSkeleton`、`MarketChipsSkeleton`/`MarketSkeleton`/`MarketTailSkeleton` |
| `src/client/domains/`（三切片） | 业务切片 `installed/` / `market/` / `updates/`：各自 `store.ts` + `controller.ts` + 组件；跨切片只经 `app/runtime.ts` 与 `app/coordinator.ts`；`test/contracts/client-css.test.mjs` 守 host-shell 零业务依赖；已安装详情与正文渲染见 `docs/contracts/installed-detail.md` |

#### 2.4 构建与门禁脚本（`scripts/`）

| 文件 | 职责 |
| --- | --- |
| `scripts/build-client.mjs` | esbuild 打包（`minifyWhitespace` + `minifySyntax`，identifiers 保留）+ `__ModuleLoader__` 外壳；`.css` onLoad 读文件经 `doublePrimitiveSelectors` 后以 `text` 导入；两次构建逐字节一致才写盘（不生成 sourcemap） |
| `scripts/client-css.mjs` | 共享零依赖 CSS 模块：`readPrimitiveNames(clientDir)`（解析 `primitives.ts` 的 39 项重导出）、`primitiveClassNames(clientDir)`（递归扫 `.js/.jsx/.ts/.tsx`，识别宿主包与 `host-shell/primitives` 导入的标签、`className`/`listClassName`，当前 18 类）、`doublePrimitiveSelectors(css, set)`（选择器 prelude 里原语类 `.skc_x` → `.skc_x.skc_x`，幂等、跳过字符串/属性/伪类括号与 `@keyframes`/`@font-face`）；构建与测试加载器共用 |
| `scripts/check-client.mjs` | 重新构建到临时文件并与 `client.js` 逐字节比对；校验产物含 `__ModuleLoader__.load({ id: "<包名>"`；无 esbuild 时给出可读报错 |
| `scripts/check-i18n.mjs` | `zh.json`/`en.json` 键集一致；`src/client/**` 与 `lib/**`（`.js/.jsx/.mjs/.ts/.tsx`）中**禁止 CJK 字面量**；`panel.label` 键存在 |
| `scripts/check-syntax.mjs` | 零依赖递归语法门禁：`lib/**` 全部 `.js` + 根 `index.js`/`client.js` + `scripts/*.mjs` 逐个 `node --check`；失败打印文件与 stderr 并 exit 1；`.jsx` 由 `check:client` 的 esbuild 守 |
| `scripts/check-arch.mjs` | 零依赖架构门禁（`check:arch`）：扫 `src/client/host-shell/` 与 domains 三切片（installed/market/updates）目录（缺侧按 0 文件，`--root` 自测边界）的三条机械规则（host-shell 不引 domains、domains 不直连 primitives、domains 切片互不引对方 `store.*`/`store/**`），支持 `--root <dir>`，违规 `rel:line [rule-N] "<specifier>"` |
| `scripts/run-tests.mjs` | 零依赖测试入口（`npm test` 与 `test:coverage` 共用）：递归扫描 `test/**/*.test.mjs`（四栏 unit/client/routes/contracts，跳过点目录、`node_modules`、`fixtures`），按 POSIX 相对路径排序后 spawn `node --test`，以 `--import` 预载 `test/helpers/register-ts.mjs`，透传参数（如 `--experimental-test-coverage`）与退出码；不依赖 Node 22+ 的 glob 展开，Node 20.6+ 跨平台稳定 |
| `scripts/sync-host-tokens.mjs` | 从 `docs/reference/host-baseline.json`（支持 `DSH_HOST_BASELINE`）确定性生成 `src/client/host-shell/tokens.css`（宿主私有变量归一化为独立求值表达式）；导出 `renderTokens(baseline)`，默认同内容不重写，`--check` 不一致/缺文件 exit 1；坏基线/坏 `mobileRule` 输出中文可读错误 |
| `scripts/host-drift.mjs` | 宿主漂移检查（不进 `check`）：8 个宿主包入口字节/导出、9 个核心 UI 文件 sha256、12 条 CSS 刻度（schemaVersion 2 的 `detailColumns`/`tabs`/`marketCard` 为固定子键对象，兼容读取 v1 串）；L1/L2/L3 分级与 `--update-baseline` 刷新 `docs/reference/host-baseline.json` |
| `scripts/check-docs.mjs`、`scripts/check-board.mjs` | 文档门禁（白名单 / 头注 / 章节 / 锚点 / 引用 / 零行号 / 体积 R10–R12 / 用例落点 R14，自测在 `test/contracts/docs-gate.test.mjs`）与看板门禁（格式 + 依据锚点，无 `.agents/work/` 时跳过） |
| `scripts/hosts.mjs`、`scripts/sync-hosts.mjs`、`scripts/semver-lite.mjs` | 宿主真源：`supportedHosts` / `peerRange` / `developmentHost` / `requiredHostPeers` 与 `assertHostPeers()`；`sync-hosts` 就是九门里的 `check:hosts`——**默认只读校验**（`package.json` 与两条 README 漂移即红），**回写必须显式 `--write`**；`semver-lite` 是前两者与 `check-version` 共用的最小 semver 实现（含 `includePrerelease` 口径） |
| `scripts/check-version.mjs`、`scripts/test-compat.mjs`、`scripts/asar-read.mjs`、`scripts/cdp.mjs` | 发布前四断言（tag 逐字等于 `v<package.json version>`、`engines` 与 peer 同串且覆盖 `supportedHosts`、预发布禁发 `latest`、每个 `vX.Y.Z` tag 须有 `docs/releases/` 下与 tag 同名的 Release 文档）与真机冒烟 **H1–H13**（`--host <ver>`，隔离 `DSH_HOME` 起实例；不进本地门禁）；后两只只在冒烟脚本内用——读 `app.asar` 与零依赖 CDP 驱动 |
| `scripts/release-body.mjs` | GitHub Release 正文生成器：由 `docs/releases/` 下与 tag 同名的正文去掉 `# vX.Y.Z` 标题与紧随空行、其余原样输出，不追加任何收尾句，仓库正文与线上 Release 正文 1:1（仅去首行标题）；工作流的建 Release 步骤与手工补建共用同一条命令（体例见 `docs/standards/release-doc-standard.md`，链路见 `docs/contracts/host-support.md` §12.4 的 Z-16） |

#### 2.5 测试与文档

全部用例按四栏分在 `test/unit/`、`test/client/`、`test/routes/`、`test/contracts/`（`test/**/*.test.mjs`），`npm test` 一次跑完；测试 loader 在 `test/helpers/ts-loader.mjs`，由 `test/helpers/register-ts.mjs` 预载（primitives 映射、TS/TSX 转换、CSS 文本导入并做原语类双写、相对 `.js→.ts/.tsx` 回退）；`test/helpers/ssr.mjs` 用同款 CSS onLoad 插件，`test/helpers/skc-css.mjs` 委托 `scripts/client-css.mjs` 并提供 `readClientCss(root)`；视图测试用 `test/helpers/dom-tree.mjs` 展开无 hook 展示壳；**分层依据、夹具与用例编号见附录 D**（本设计只给口径，不给骨架）。本文件是架构与接口契约，「想知道什么该看哪份」的读者入口见 `AGENTS.md` 的文档地图；页面视觉刻度在 `docs/contracts/visual.md`，宿主页面形状（外部取值来源）在 `docs/reference/host-plugin-page.md`。

### 6 依赖包

运行时**零依赖**；以下全部是 devDependency（不进 `dependencies`，因为本插件靠 `link:` 安装、Host 半部只用 node 内置模块）。

```
esbuild@0.25.0            —— 打包 client 半部；与 PROF/@michengai/dsh-skills-manager 同版本
react@19.3.1              —— JSX 类型与本地渲染测试（运行时由宿主的 provides 提供，见 `docs/contracts/architecture.md` §1.2.4）
react-dom@19.3.1          —— renderToStaticMarkup 结构测试（同上，provides）
typescript@7.1.2 / @types/node@20.19.43 —— 类型门禁（tsconfig.lib/client）与测试脚本的类型
@types/react@~19.3 / @types/react-dom@~19.3 —— 编辑器补全（仅类型）
```

`peerDependencies`（声明我们依赖宿主提供什么，不安装；七条宿主包共用一条**代际区间** `>=0.4.0-0 <0.5.0-0`，**字面量与 `package.json` 逐字一致**；改区间只改 `scripts/hosts.mjs` 一处——`check:hosts` **只校验**（默认只读，漂移即红），要补齐声明得显式 `node scripts/sync-hosts.mjs --write`）：

```
@deepseek-ai/cordis                    >=4.2.2-alpha.3                             —— Host 半部 ctx（0.4.0-alpha.1 宿主七包 peer 都是 ~4.2.2-alpha.3，npm 需能解析到该预发布）
@deepseek-ai/dsh-host-webserver        >=0.4.0-0 <0.5.0-0                       —— ctx.webServer.register
@deepseek-ai/dsh-skill                 >=0.4.0-0 <0.5.0-0                       —— ctx.skills.snapshot
@deepseek-ai/dsh-session               >=0.4.0-0 <0.5.0-0                       —— ctx.sessions.list（解析 cwd）
@deepseek-ai/dsh-client-locale         >=0.4.0-0 <0.5.0-0                       —— ctx.locale.register/bind
@deepseek-ai/dsh-client-ui-layout      >=0.4.0-0 <0.5.0-0                       —— main 座位
@deepseek-ai/dsh-client-ui-sidebar     >=0.4.0-0 <0.5.0-0                       —— sidebar.panellist 座位
@deepseek-ai/dsh-client-ui-primitives  >=0.4.0-0 <0.5.0-0                       —— 控件与图标（经 dsh.client.inject 预取）
react / react-dom                      ^19.3.1
```

依据：`PROF/@michengai/dsh-skills-manager/package.json` 与 `PROF/@linxin666/dsh-client-ui-skill-explorer/package.json` 的 peer 集合（我们只取真正用到的子集）。四条口径：①**区间只在一处维护**——`scripts/hosts.mjs` 的 `supportedHosts` / `peerRange` 是真源，`npm run check` 九门里的 `check:hosts`（`scripts/sync-hosts.mjs`，默认只校验、`--write` 才回写）守 `package.json` 与两条 README 的声明与它一致，改别处即红；②**`-0` 不许省**——写成 `>=0.4.0` 会把 `0.4.0-alpha.*` 全部挡在门外（预发布只有其 `major.minor.patch` 出现在比较子里才可比较，`-0` 就是把它显式放进来的写法）；③**宿主与 npm 是两套比较器**——宿主 `satisfies(..., { includePrerelease: true })`、npm / pnpm 走默认模式，同一条区间两侧可以给出不同结论，声明必须以「npm 侧装得上」为准（两侧语义与逐条实测见 `docs/contracts/host-support.md` §12.1 的 Z-8）；④换代际的触发与代价见同附录 Z-9–Z-19；当前支持面是 `0.4.0` 代际：`supportedHosts` 为 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-rc.1`，`developmentHost` 为 `0.4.0-rc.1`；`supportedHosts` 里只列真机验过的版本（清单见 `scripts/hosts.mjs`）。

市场面同样**不新增任何 dependency / devDependency**：`node:https`、`node:crypto`、`node:fs/promises` 都是 node 内置；没有 zip 读取器（`package:'zip'` 那条路已不存在）。

### 附录 G 市场半部文件清单

Host 半部（`lib/market/`，纯 node ESM，无构建）：

| 文件 | 职责 |
| --- | --- |
| `lib/market/upstream.js` | 唯一对外出口：`getJson` / `getBytes`（`node:https`）、连接（到 `secureConnect` 为止）与总超时两段、响应字节上限、302 白名单跟随、`maxSockets` 与两道并发闸、网络失败映射成 `E_SOURCE_*` |
| `lib/market/query.js` | 参数白名单（`source/sort/category/keyword/limit/cursor` 与 `owner/slug/version`）、游标 `encodeCursor`/`decodeCursor`、`limit` 夹取、`buildUrl` 的 origin 断言 |
| `lib/market/normalize.js` | 两源原始条目 → `MarketItem`、`overviewOf`/`declaredNameOf` 派生、`namespaceIdOf` 候选证据、`sortByUpdatedDesc`；「缺 = null」的唯一落点 |
| `lib/market/identity.js` | **判据纯函数（无 I/O、无时钟）**：`identityKeyOf` / `slugKeyOf` / `sameSkill` / `pickRow`——「是不是同一个技能」只有这一处实现，卡片认领、P5 与读侧兜底各自只喂候选集 |
| `lib/market/errors.js` | `MarketError{code,message,detail}`（构造带 `MARKET_STATUS` status）、`code → HTTP status` 表、`asMarketError` 兜底 |
| `lib/market/sources/index.js` | 源注册表（`SOURCES` / `getSource` / `descriptors` / `descriptorsOf`）、`publicUrlOf(upstream)`（detail 的 `repoUrl`：`https://skillhub.cn/skills/<ownerHandle>/<slug>`，缺身份 null）与 `makeMarketDeps`（装配 io / store / installer，供 `index.js` 注入路由） |
| `lib/market/sources/skillhub.js` | SkillHub 的**配置**：身份（owner 即 namespace）、SkillHub 行归一化、图标事实（一次 detail）、`caps`、`counts: true`；另有 `resetSkillhubIconCache` / `resetCategoryCache` / `resetCountCache` 三个转发 |
| `lib/market/sources/clawhub.js` | ClawHub 的**配置**：身份（`upstream_owner_login`）、镜像行归一化、`namespace` 解析（`keyword=<slug>` 双匹配）、图标事实（同一次查询）、`caps`；HTTP 那半在 `mirror.js` |
| `lib/market/sources/mirror.js` | 市场面唯一的 HTTP 实现：`export const ORIGIN = 'https://api.skillhub.cn'` 与 `createMirrorAdapter(config)`（列表 / 搜索 / 详情 / 清单 / 单文件 / **版本列表** / plan / fetchFile / 短概览等核心读取），装配三个控制器并把 `icons` / `categories` / `counts` 与三个 reset 方法挂到返回的 adapter 上；`resetIconCache` 同时清图标缓存与 namespace / drift 解析缓存；只连接这一个 origin |
| `lib/market/sources/mirror-drift.js` | `createMirrorDrift({id, config, cacheLimit, ttlMs, missTtlMs})`：每实例一份 namespace / drift 解析缓存，提供 `refKey` / `ownerOfResolved` / `rememberedDrift` / `withDrift` / `resolveRef` / `rememberedNamespace` / `resetResolveCaches`；不 import `mirror.js` 或其他 mirror 子模块 |
| `lib/market/sources/mirror-icons.js` | `createMirrorIcons({id, config, cacheLimit, drift, ttlMs, missTtlMs, concurrency, budgetMs, timeoutMs})`：每实例一份 iconCache，提供 `factsOf` / `icons` / `clearIconCache`；通过参数使用 drift 控制器，不 import `mirror.js`、drift 文件或 counts 文件 |
| `lib/market/sources/mirror-counts.js` | `createMirrorCounts({id, sourceParam, cacheLimit, origin, categoryTtlMs, countTtlMs, ...})`：每实例一份分类表槽与按 scope 分 key 的 countCache，提供 `categories` / `readTotal` / `counts` / `resetCategoryCache` / `resetCountCache`；origin 由参数注入，本文件不写任何上游 host 字面量 |
| `lib/market/install.js` | 安装**与覆盖安装**的薄装配：`createInstaller` 持有共享写锁（`createWriteLock({maxConcurrent: MAX_CONCURRENT_WRITES})`，`MAX_CONCURRENT_INSTALLS = MAX_CONCURRENT_WRITES`）、re-export `INSTALL_BUDGET_MS` / `FIRST_FILE` / 三个临时前缀；`install` / `update` 外层 `withLock`（`update` 用 `local:<name>` 键）；阶段逻辑拆到 `install-fetch.js` / `install-stage.js` / `install-swap.js` |
| `lib/market/install-fetch.js` | 取包半部：`readIfPresent` / `describe` / `writePackageFile` / `fetchVerified` 与 `INSTALL_BUDGET_MS` / `FILE_CONCURRENCY` / `FIRST_FILE` |
| `lib/market/install-stage.js` | 暂存半部：`dotPath` / `makeDotDir` / `writeMeta` / `existingVersion` / `verifyLanded` / `readDisabledState` / `carryDisabledState` / `verifyStaged` / `stagePackage`（两条链路共用的暂存阶段，语义不变） |
| `lib/market/install-swap.js` | 落位半部：`restoreBackup` / `installLocked` / `updateLocked`（落位、两次 rename 交换、三级回滚、台账与各自 `finally` 清理，语义不变） |
| `lib/market/meta-schema.js` | `_meta.json` 的形状真源：`META_SCHEMA_VERSION`（=2）、`OUR_META_KEYS`（八个自有键）、`flattenMeta`（拍平 R9 的 `_skc`）、`carriesOurKeys`、`dropStaleOwnOwnerId`、`instantOf`、`migrateMetaDocument`（三形态 → 当前形状，只改形态不补身份）、`composeMeta` |
| `lib/market/migrate.js` | 启动时的静默迁移 `migrateInstalledMeta({skillsRoot, store, logger})`：待迁移集合 = 台账记录 ∪ skills 根下目录；纯本地、幂等、原子、单条失败只记日志（只读/软链按跳过计，缺失目录静默跳过），顺便把台账 `version` 抬到 2 |
| `lib/market/backfill.js` | `market/versions` 解析后的身份回写：`backfillPublisherId`（按 `source`+`slug`+handle+空 `publisherId` 找记录，在写锁里跑）与 `carryPublisherId`（补 `_meta.json` 与台账，只填空值，失败不影响响应） |
| `lib/market/skill-dir.js` | 每个技能目录的写前门禁与锁键：`refusalOf`（`lstat` 判软链 / 只读 / 缺失，启动迁移与身份回写共用同一套跳过码）与 `writeLockKeyOf`（`local:<name>`，让回写 / 更新 / 卸载 / 迁移对同一目录互斥） |
| `lib/market/store.js` | 自有台账 `$DSH_HOME/dsh-skill-panel/installed.json` 的读/写（临时文件 + fsync + rename；损坏降级为空；形状与 `lib/ledger.js` 的 `own-record` 兼容）；`writeAtomic(file, text, tempPrefix)` 是唯一的原子写原语 |

Client 半部（`src/client/`，纯逻辑模块 node 可直接 import）：

| 文件 | 职责 |
| --- | --- |
| `src/client/domains/market/model.ts` | **纯函数**：`marketKeyOf` / `marketQueryKeyOf` / `mergeBatches` / `metaSegments` / `visibleCategories` / `chipList` / `installViewOf` / `updateFailKeyOf` / `emptyKindOf` / `detailFacts` / `reasonKeyOf` |
| `src/client/domains/market/panel.tsx` | `MarketPanel`：默认 list / 可选 grid 双视图、工具栏（刷新 + 视图切换）、分类 chips、骨架 / 尾部（重试 / 到底）、整页态、`DetailDocument` 详情切换、确认弹窗、触底预取、市场滚动保存与已安装跨页签回调 |
| `src/client/domains/market/filters.tsx` | 搜索框（250ms 防抖 + 回车立即 + 清空复位）、来源菜单（ghost/sm）、排序菜单、手动刷新（ghost/sm）、list/grid 切换（aria-pressed + Tooltip）、分类 chips、分类作用域说明 |
| `src/client/domains/market/card.tsx` | 一个市场条目：list 行（`skc_marketRow`：48×48 全幅圆角图标 + 标题/单行描述/单行版本·来源·统计 + 动作位）与 grid 卡（描述 3 行 + 标签 + 三段数字）共用；`MarketIcon` / `InstallAction` 七态（已安装/已是最新可点跨页签） |
| `src/client/domains/market/detail.tsx` | 内嵌详情：面包屑返回 + 头（头像/标题/版本 Tag/动作）+ 事实表 + `DetailDocument` 正文（`MarkdownBoundary` 兜底；加载骨架 / `FailureNotice` + `useRetryNotice`）+ 文件清单 |
| `src/client/domains/market/confirm.tsx` | 安装确认（primitives `Modal` + 头像 + 名称 + 版本 + 事实表 + 第三方提示） |
| `src/client/domains/market/marks.tsx` | 两枚来源品牌位图（data URI 常量）+ 三段字形；无 hook、无状态 |

三句不变量：

1. **不新增依赖**：`node:https` / `node:zlib` / `node:crypto` / `node:fs/promises` 全是内置；`dependencies` 恒空。
2. **客户端不新增 require**：仍只用模块表三档里的 `react` / `react/jsx-runtime` / primitives（seed / provides / 已注册 client 模块，见 `docs/contracts/architecture.md` §1.2.4），`inject` 见 `AGENTS.md` 硬约束 11。
3. **不新增座位**：安装成功的 toast 复用既有 `shell.overlay`，市场页仍是 `main` 槽里的同一个全局页。

## 验收

- 本表点名的每条路径都由 `npm run check:docs` 的 R8「引用可达」与 `npm run check:docs:standards` 的 G8 逐条核对：表里出现、磁盘上没有即红。
- `test/routes/index.test.mjs` 守 §2.1 的包根清单，`test/contracts/bundle-contract.test.mjs` 守 `exports["./client"]` 是字符串 `./client.js`。
- `npm run check:hosts` 守 §6 的宿主区间与七条 peer 同串，声明只改 `scripts/hosts.mjs` 一处。
