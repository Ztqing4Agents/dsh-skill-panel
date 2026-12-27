# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典、视觉取值或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`src/client/host-shell/layout.css`、`src/client/shared/feature.css`、`src/client/host-shell/tokens.css`（生成物）、`docs/reference/host-baseline.json`、`test/client/**`
> 更新触发：改组件结构、状态机、文案键、命名、i18n 形状、详情页布局、视觉取值或交互动作时同步改本文件
> 规模上限：300

## 范围

Client 边界、读侧状态流、页面与市场状态机、添加/卸载与「我的」详情、视觉硬不变量、i18n 与命名。宿主见 [host-plugin-page.md](../reference/host-plugin-page.md)，后端见 [backend-api.md](backend-api.md)，类型见 [data-model.md](data-model.md)。

## 客户端分层与运行时

- `ClientPlugin.apply(ctx)` 顺序：`ctx.effect(() => ctx.locale.register(NS, {zh, en}))` → `injectStyles()` → `slots.inject('sidebar.panellist', SkillsPanelIcon)` → `slots.inject('main', SkillsPage)`（`locale: NS`）→ `slots.inject('shell.overlay', ToastHost)`。
- `createAppRuntime()` 每 apply 建一套三切片 store 与控制器（无模块级单例），`dispose()` 收订阅、定时器与代际令牌；跨切片联动只走 `app/coordinator.ts`。`domains` 不互引对方 `store.*`、不直连 primitives，`host-shell` 不 import domains。
- 页签与 `market` 子状态在 runtime store，不落 `localStorage`，离开页面不销毁；切回保留选中项、侧栏 `query`/`expandedGroups`/`scrollTop` 与 `detailPaneScrollTop`；版本答案会话内 5 分钟 TTL 复用。
- `inject` 声明 `['slots', 'locale', 'uiWorkspace']` 覆盖读到的 `ctx.*`（`uiWorkspace` 读前声明，`ctx.effect` 不进 inject）；客户端 API 路径文档相对，不直连上游。

## 读侧状态流

- **打开与刷新**：挂载 → `actions.loading()` 上屏骨架 → `GET api/dsh-skill-panel/list` → `guard()` → 并行 `scanUserSkills`/`readLedger`/`snapshotRegistry` → `mergeCatalog` → `actions.ready(payload)`；首次失败无缓存 `actions.failed(err)`，刷新失败有缓存 `actions.refreshFailed(err)` 保留 payload + toast。
- **开关**：点开关 → `actions.pending(identityKey)` → `POST toggle` → loopback + `mutating` Origin → `withWriteLock('local:<name>')` → 锁内重扫校验 → 原子写盘 → 成功 `actions.commit`，失败 `actions.fail` 回弹 + `.skc_reason`。内置行走 `POST provider-toggle`；软链行前端不发请求。
- **市场浏览**：`market/bootstrap?source=<scope>` 取分类表与计数（10 分钟缓存）→ `market/list` 走 `parseQuery` 白名单 → 适配器 → 唯一出口 `lib/market/upstream.js` → `normalize.js`；筛选变化清游标与 items。

## 页面、页头与刷新

- 页头无可见状态句，结论只落 `.skc_updateDot` 与详情版本区块。按钮只放短计数 `page.refreshCount`，长句 `page.refreshChecking` 只进视觉隐藏的 `.skc_progressAnnouncement[role=status]`。
- 刷新是原子轮次：`refreshing` 覆盖「列表重读 → 逐版检查 → 400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，进行中再点 early return；`refreshProgress` 只由本轮写。
- `checkVersions(identity)` 是唯一入口：同身份在飞 Promise 去重、更新在飞跳过；`ensureVersions` 受会话内 5 分钟 TTL（`VERSION_TTL_MS`）门控，手动刷新与「重新检查」强制重查；`dropStaleVersions` 丢掉失效结论；失败在 TTL 内也是答案。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁外层 `overflow:hidden`，`.skc_scrollList` 与 `.skc_detailPane` 独立滚动；compact 由 `[data-skc-body]` 滚动。

## 市场页

`market` 子状态与 tab 同存 runtime、离开不销毁；重取保留旧列表、chips 行不叠骨架；筛选键变时 `useLayoutEffect` 写 `.skc_pageBody.scrollTop = 0`。`Menu` 关闭焦点回弹补偿：打开记偏移、关闭后短窗监听 scroll、被拉到 0 写回。`SkillsPage` 只从 store+api props 取数，`PageHeader` 纯 props。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`（仅 `'list'|'grid'`，读写 try/catch，非法回 list）；两视图共用 `domains/market/model.ts`、筛选、分页、详情与 `MarketCard`/`InstallAction`，只切 `data-view` 与行布局。工具栏顺序：来源菜单 → 搜索 → 排序 → 列表/网格视图切换 → 刷新；视图切换为 32px 等高 2 段轻槽。打开详情先记 `market.scrollTop`，返回恢复偏移、不重拉；市场详情正文用 `DetailDocument` 三态。

市场卡/详情「已安装」「已是最新」为可点 `ghost/sm`，点击 `openDetailFromMarket(row)` 原子写 `tab='installed'`/`detailOrigin='market'`/`detail` loading/`pluginDetail=null`；返回 `closeDetail()` + `setTab('market')` 清 origin，`keyword`/`filters`/`sort`/`items`/`pages`/`cursors`/`scrollTop` 保留。`detailOrigin` 仅内存；compact 返回在 `mobileBar`，桌面在 `.skc_detailBack`。

### 已安装行的图标与标题解析

`syncIcons`：`iconSeeds` 播种列表 `iconUrl` 到 `market.icons`；`iconBatch` 选缺图市场条目 + 有身份未问过的已安装行（每源 ≤12、总 ≤24）。缓存只在会话内；单条失败 `null`、整批失败记 tried 不重试；切来源/搜索/筛选清空缓存；手工装/无身份 → 首字母瓦片，不从目录名反推、不猜 owner。标题回落 `rowTitleOf` = `names[key]` → `row.displayName` → `row.name`，远程图 `referrerPolicy="no-referrer"`。

### 添加弹窗与卸载确认

- `AddSkillDialog`：`Modal` + 一条 `spec` 输入（本机路径或 GitHub 链接）+ `role="note"` 提示 + 主按钮。`idle → busy → done`：busy 输入 `readOnly`、关闭即放弃追踪，前 800 ms `add.busy`、之后 `add.fetching`；done 显示 `add.done`；失败回 idle、`role="alert"` 显示 `error.E_*` 且保留输入；回车提交带 IME 组字保护。
- chevron 菜单两项（`Menu` children 模式 + `MenuItemButton`）：`add.fromPath` 打开同一弹窗；`add.createWithAgent` 调 `uiWorkspace.startSession(undefined, {clearPreviousDraft:false, agentPreset:'cordis'})`。多候选 `E_ADD_AMBIGUOUS_SKILL` 在 alert 下加 `role="group"` 列表，点一条改写成 `github:<owner>/<repo>#path:<sub>` 并清错、不自动提交。添加成功 `addApplied` + `load('refresh')`。
- 卸载入口只在详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真（`partition !== 'builtin'` ∧ `symlink !== true` ∧ `path !== null` ∧ `readonlyReason === null`）。`DeleteConfirm` 无勾选框，先关弹窗再请求；成功 `closeDetail()` + `load('refresh')` + `marketInstalledStale()`，无 toast；失败留详情 `.skc_reason`，`E_STALE_PATH` 重扫。

## 「我的」详情页

### 布局、Hero 与动作

`.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒 + 22/20 标题 + 14/1.7 描述，调用名可选中 `<code>{row.name}</code>`、**无复制入口**；动作区 `gap:10px`、按钮高 36px（coarse 44px），最多一个 primary，`Update > Enable`。
`EnableControl` 用 `Button size="md" role="switch" aria-checked`，进行中 `StateDot ongoing`、`aria-busy`；软链行只渲染 `.skc_roTag`。更多菜单 36×36 outline + `MenuItemButton danger`，`ArrowDown` 可开；异常态（有 `reason`）才外露 `.skc_detailDanger`；`deletable(row)` 为假时不渲染卸载位。

### 正文、右轨与防闪屏

左列复用 primitives `/client` 的 `DetailDocument`、`detailDocumentState`、`useDetailDocumentLabels`，外层 `MarkdownBoundary` 兜底；内部滚动区摊平（`max-height:none; overflow:visible; border:0; padding:0`）。`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 改 `FailureNotice` + `useRetryNotice`。
右轨 `.skc_detailRail` 普通流不 sticky、宽 260px，≤740 由 `ResizeObserver` 切 `SegmentedTabs`；事实表 `dl.skc_detailFacts` 含版本、来源、代码来源、安装路径、代码仓库；仓库链接仅绝对 `http`/`https`、`target="_blank" rel="noopener noreferrer"`。

- **详情缓存**：`openRow` 调 `store.actions.openDetail(row)` 后，若 `detail` 已命中 `detailCache` 为 `ready`，**跳过 `loadDetail(row)`**，不发第二次请求、不进入 `loading`；手动刷新/更新/卸载/`retryDetail` 清缓存重读。
- **冷开延迟骨架**：`openDetail` 冷开置 `{status:'loading', showSkeleton:false}`；`detailLoading(key)`（150ms 定时器或显式重读触发）置 `showSkeleton:true`；`detailReady`/`detailFailed` 清除该字段。`DETAIL_SKELETON_DELAY_MS = 150`；`detail.tsx` 的 `status === 'loading'` 仅在 `detail?.showSkeleton !== false` 时渲染骨架，静默窗口 `document = null`；定时器由 `detailSeq` 与 `bumpDetailSeq()` 守护。
- **图标已加载集合**：`host-shell/discover-shell.tsx` 的模块级有界 `LOADED_ICONS`（上限 500，FIFO 淘汰），`useIconState.onLoad` 成功时记入；同一 `iconUrl` 的新 `IconTile`/`MarketIcon` 首帧即 `showIcon: true`、`probe: null`，不先回落字母。
- **Markdown 边界**：`InstalledDetail` 的 `MarkdownBoundary` **不挂 `key={body}`**，改由 `componentDidUpdate` 在 `text` 变化时复位 `failed`，切换技能不整树重挂载。

### 内置包详情

与技能详情共用 `.skc_detail` 系列；Hero 画宿主 `PluginArtworkDefault`（36 在 48 盒内，不挂粉彩底）；主列「包含的技能」`sectionHead` + `callRow`（宿主 `Switch` 独立启停）；右轨事实表包名、版本、来源=内置。

### 更新检测、版本区块与更新动作

`detectionTargets(rows)` 按 identity 去重，取 `installed` 中 `upstream !== null`、`symlink !== true`、`version` 非空的行；桌面侧栏自动点亮蓝点按 5 分钟 TTL 与在飞去重，刷新轮串行走全量强制重查，「重新检查」强制单行。

版本区块条件 `row.upstream !== null && row.symlink !== true`；五态：`checking`/无答案、`upToDate`（+ `detail.checkedAt` `HH:MM` + 勾选）、`available`（+ 更新 primary）、`offline`、`failed`，后两态不画更新按钮。**只比相等、不排序**：候选是路由返回的第一条，与 `row.version` 相等即 upToDate；`check.key` 必须等于 `row` 的 identity；`newerVersions` 最多 5 行、超行显示 `detail.moreNewVersions`；`expanded` 是页面局部状态，切行复位。

更新按钮只在 available 且非软链渲染；点击打开 `UpdateConfirm`（`role=dialog aria-modal`），确认发 `POST market/update`，body 只带 `{source, owner, slug, version, name, path}`，**不带身份**。
五个结局：成功写回版本与清单、checks 记新版本、关弹窗、无 toast；`E_ALREADY_UP_TO_DATE` 不画错误行；`E_UPDATE_RESTORED`/`E_UPDATE_LOST`/`E_UPDATE_UNCONFIRMED` 按 `from`/`version` 落对应句子；其它失败 `detail.updateFailed` + `reasonKeyOf(code)`；更新在飞跳过该身份检查、按钮 disabled + `StateDot`。

### 状态机与点击边界

`detail` 为 `null | {key, status:'loading'|'ready'|'error', data, code, showSkeleton?}`，`detailReady`/`detailFailed` 只在 key 仍相等时落地；刷新后选中行或包不存在时清空选中退欢迎态。侧栏 `.skc_entry` 是普通 `<button>`（`aria-current="page"` 选中，行内无开关/`<a>`/`::after`），点击只选中并打开详情；详情内动作全是普通按钮/菜单项，无复制入口；市场条目 `.skc_marketCardOpen::after{inset:0}` + 唯一动作位 `.skc_marketCardEnd{z-index:1}`，不用 JS 拦冒泡。

## 视觉硬不变量

视觉取值以 `host-shell/tokens.css`（由 `host-baseline.json` 生成）、`host-shell/layout.css`、`shared/feature.css` 三份 CSS 与 `test/client/styles.test.mjs` 为唯一真源，本文件不抄 CSS 代码块与像素速查表。

- **令牌单源**：只用 `--dsw-*` 与 `--skc-host-*`（生成物，不手改）；不重定义同名 `--dsw-*`、不 import 宿主 `*.module.css`、不引第二套样式系统或宿主哈希类名；页骨架 `skc_` 前缀，覆盖宿主 primitive 的规则由构建期按 `host-shell/primitives.ts` 白名单双写为 `.skc_x.skc_x`。
- **颜色字面量唯二落点**：三份 CSS 与 `src/client/shared/avatar.ts`（6 组色板），图标 `size` 除外；市场不新增色值，统一复用 `.skc_iconTile`。
- **发现页工具栏**：顺序固定为 来源 → 搜索 → 排序 → 32px 等高分段视图槽 → 刷新；`.skc_marketToolbar` gap 8px、搜索框 32px 高与宿主 `Input` 圆角同源、`.skc_marketSelect` 无字重、来源菜单独享 `font-weight: 500` 与 `margin-left: -8px`；视图切换槽 `height: 32px; box-sizing: border-box`，按钮 `height:100%; min-height:0; padding:0` 与同心小一档圆角（`--dsw-radius-sm`）；网格图标与列表图标同为 14×14、`viewBox="0 0 16 16"`、`stroke-width="1"`。
- **页面骨架**：页头 52px 单行 sticky（`layout.css` 的 `.skc_pageBar`/`.skc_pageHead`），页签 `.skc_pageTabList`，`plugin-page-bar` 容器 <600px 隐藏 `.skc_toolbarLabel` 并退 32px 纯图标；`skc_workspace` 与 `skc_tabPanel` 的外盒、内缩与间距由 `layout.css`/`feature.css` 与 `--skc-host-*` 给出。
- **侧栏、详情与图标瓦片**：侧栏 `.skc_entry`（34px、coarse 44）、更新圆点 6×6 `.skc_updateDot`、只读标记 `.skc_roTag`、异常态 `.skc_detailDanger`；`.skc_iconTile` 48 内容盒（不写 `box-sizing`）、`.5px border-l3`、radius-lg，插件位默认 `PluginArtworkDefault` 36，骨架 `prefers-reduced-motion` 停动画；远程图 `referrerPolicy="no-referrer"`。

## 命名、i18n 与纯逻辑

- 面板内部 id、路由前缀、分区 key（`builtin`/`local`/`installed`）、CSS `skc_` 与 `--skc-*`、钩子 `style[data-plugin-css="dsh-skill-panel/client.css"]`、自有存储 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`、项目 `dsh-skill-panel`（≠ scoped 包名）均不改；技能名文法 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，身份键内存 `${provider}#${name}`、磁盘 `{provider,name}`。
- `NS = 'dsh-skill-panel'`，`locale/{zh,en}.json` 是真源、键集一致；形状**单层扁平点号键**，唯一嵌套是顶层 `meta`（`uiDictionary()` 滤掉）。`lib/**` 与 `src/client/**` 零 CJK；文案一律 `t('key')`，占位符 `{name}`；`panel.label` 与 `meta.title` 独立取值、只改 locale；`markdown.*` 键集须与 `labelsOf()` 双向一致，键数以 `check:i18n` 为准。
- 日志与 `health` 用 ISO UTC；界面只两处时间：详情版本区块 `HH:MM` 与展开列表 `publishedAt` `YYYY-MM-DD`；市场 `updatedAt` 客户端不读；YAML 布尔读侧接受 `true/false/yes/no/on/off/1/0`，写回只用 `true`/`false`；`counts` 缺失按 0。`domains/installed/model.ts` 的 `deletable`/`hasUpdateOf`/`rowViewState`/`detectionTargets` 与 `app/selectors.ts` 为纯逻辑，node 直测。

## 验收

`npm run check`（含 `check:client` 与 `check:types`）与 `npm test`；`test/client/**` 守组件树、状态机、文案键、样式单点、防闪屏与点击边界，`test/contracts/client-css.test.mjs` 守原语类双写与类名白名单；真机几何见 `test:compat`。
