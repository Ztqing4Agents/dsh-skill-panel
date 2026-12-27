# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`test/client/**`
> 更新触发：改组件结构、状态机、文案键、命名、i18n 形状、详情页布局与更新动作时同步改本文件
> 规模上限：300

## 范围

Client 边界、页面与市场状态机、添加/卸载与我的详情页、i18n 与命名。刻度见 [visual.md](visual.md)，宿主形状见 [host-plugin-page.md](../reference/host-plugin-page.md)。

## 客户端分层与运行时

- `ClientPlugin.apply(ctx)` 顺序：`ctx.effect(() => ctx.locale.register(NS, {zh, en}))` → `injectStyles()` → `slots.inject('sidebar.panellist', SkillsPanelIcon)` → `slots.inject('main', SkillsPage)`（`locale: NS`，组件从框架拿 `t`）→ `slots.inject('shell.overlay', ToastHost)`。
- `createAppRuntime()` 每 apply 建一套三切片 store 与控制器（无模块级单例），`dispose()` 收订阅、定时器与代际令牌；跨切片联动只走 `app/coordinator.ts`。`domains` 不互引对方 `store.*`、不直连 primitives（只经 `host-shell/primitives.ts`），`host-shell` 不 import domains。
- 页签与 `market` 子状态在 runtime store，不落 `localStorage`，离开页面不销毁；跨页签与切回时保留选中技能 / 内置插件、侧栏 `query` / `expandedGroups` / `scrollTop` 与 `detailPaneScrollTop`。`detailCache` 缓存已看正文，刷新 / 更新 / 卸载 / 重载变动时清空；版本答案会话内 5 分钟 TTL 复用。
- `PageState.status`：`idle → loading → ready | error`；点行后最多等 150 ms，数据到手带文本进详情（首帧即终态），超时才进 `loading`。`openRow` 用 `detailSeqRef` 守卫（开新行/关闭/切页签/刷新/卸载/卸载组件均推进）。`rows` 是 `Map<identityKey, {pending, reason}>`，不做乐观 UI，`pending` 期间开关 disabled + `StateDot ongoing`，成功写 `payload.enabled`，失败写 `reason`。
- `inject` 声明 `['slots', 'locale', 'uiWorkspace']` 覆盖所有读到的 `ctx.*`（`uiWorkspace` 读前必须声明，`ctx.effect` 不进 inject，否则整页 boot 失败）；`uiWorkspace` 只为 Agent 创建技能调 `startSession`。客户端 API 路径文档相对，不直连上游。

## 页面、页头与刷新

- 页头无可见状态句（无 `.skc_status`），结论只落 `.skc_updateDot` 与详情版本区块。按钮只放短计数 `page.refreshCount`（`{current}/{total}`），长句 `page.refreshChecking` 只进视觉隐藏的 `.skc_progressAnnouncement[role=status]`；同一 span 换 class，`loading`/`checking` 两档结束消失。
- 刷新是原子轮次：`refreshing` 覆盖「列表重读 → 逐版检查 → 400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，进行中再点 early return；`refreshProgress` 只由本轮写（`loading`/`checking`，1-based）。按钮 `disabled = !loaded || refreshing`，添加组 chevron 不随「添加中」禁用。
- `checkVersions(identity)` 是唯一入口：同身份在飞 Promise 去重、更新在飞跳过；缓存 `{phase:'checking'}` → `{phase:'done', list, checkedAt, installed}`；`checkAllVersions` 对已安装分区串行走全量，`report(index + 1, total)` 在每次 await 前上报（1-based）。`ensureVersions` 受会话内 5 分钟 TTL（`VERSION_TTL_MS`）门控；手动刷新与「重新检查」强制重查，无总预算、无 `skipped` 档。`dropStaleVersions` 丢掉行没了 / 不再可查 / `installed` 与当前版本不符的结论；失败在 TTL 内也是答案，一行失败不影响其余行。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁外层 `overflow:hidden`，`.skc_scrollList` 与 `.skc_detailPane` 独立滚动（`scrollbar-gutter:stable; overscroll-behavior:contain`，打开回顶）；compact 由 `[data-skc-body]` 滚动，侧栏隐藏但挂载。

## 市场页

### 状态机与请求

`market` 子状态与 tab 同存 runtime、离开不销毁；重取保留旧列表、chips 行不叠骨架。`clearedPaging`/`items` 直出；筛选键变时 `useLayoutEffect` 写 `.skc_pageBody.scrollTop = 0`（不变不碰）。`Menu` 关闭焦点回弹补偿：打开记偏移、关闭后短窗监听 scroll、被拉到 0 写回。目录查询见 [market.md](market.md)。

### 组件树与文件

`app/` 组合根（`index.tsx`/`runtime.ts`/`coordinator.ts`/`page.tsx`/`header.tsx`/`selectors.ts`）；`domains/{installed,market,updates}/` 三切片（各含 `store.ts`/`controller.ts` 与视图）；`host-shell/` 展示壳与 `primitives.ts` 唯一出口；`shared/` 含 `api.ts`、`avatar.ts`（6 色板）、`markdown.tsx`、`toast.tsx`、`feature.css`、`hooks.ts`、`types.ts`、`workspace.ts`。
`selectSkillsView`/`useStoreSelector` 只订阅已安装侧字段；`SkillsPage` 只从 store+api props 取数，`PageHeader` 纯 props。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`（仅 `'list'|'grid'`，读写 try/catch，非法回 list）；两视图共用 `domains/market/model.ts`、筛选、分页、详情与 `MarketCard` / `InstallAction`，只切 `data-view` 与行布局。工具栏顺序：来源菜单 → 搜索 → 排序 → 刷新 → list/grid。打开详情先记 `market.scrollTop`，返回 `detail=null` 后恢复偏移、不重拉；市场详情正文用 `DetailDocument` 三态（加载 / ready / error → `FailureNotice`）。

市场卡/详情「已安装」「已是最新」为可点 `ghost/sm`（`market.openInstalled`），点击 `openDetailFromMarket(row)` 原子写 `tab='installed'`/`detailOrigin='market'`/`detail` loading/`pluginDetail=null`，切「我的」定位详情；返回 `closeDetail()` + `setTab('market')` 清 origin，`keyword`/`filters`/`sort`/`items`/`pages`/`cursors`/`scrollTop` 保留。`detailOrigin` 仅内存；compact 返回在 `mobileBar`，桌面在 `.skc_detailBack`。

### 已安装行的图标与标题解析

`syncIcons`（`domains/market/controller.ts`，runtime 绑定期订阅 store）：`iconSeeds` 播种列表 `iconUrl` 到 `market.icons`（不碰 `iconsTried`）；`iconBatch` 选缺图市场条目 + 有身份未问过的已安装行，`owner`/`slug` 非空，每源 ≤12、总 ≤24、按 key 去重。
缓存只在会话内（`market.icons`/`iconsTried`/`market.names`），不落盘；单条失败 `null`、整批失败记 tried 不重试不弹 toast。切来源/搜索/筛选时三张缓存清空；安装成功不动。手工装/无身份 → 首字母瓦片，不从目录名反推、不 join 台账、不猜 owner。
标题回落 `rowTitleOf` = `names[key]` → `row.displayName` → `row.name`（退 tooltip），行内无 `title`；远程图 `referrerPolicy="no-referrer"`。

### 添加弹窗与卸载确认

- `AddSkillDialog`：`Modal` + 一条 `spec` 输入（本机路径或 GitHub 链接，`input` 恰好 1 个）+ `role="note"` 提示 + 主按钮。`idle → busy → done`：busy 输入 `readOnly`、关闭即放弃追踪（请求序号守卫），前 800 ms `add.busy`、之后 `add.fetching`；done 显示 `add.done`，git 形态多一行 `add.doneFrom`（不显示 commit）。失败回 idle、`role="alert"` 显示 `error.E_*` 且保留输入；空串 disabled，回车提交带 IME 组字保护。
- chevron 菜单两项（`Menu` children 模式 + `listClassName`、`MenuItemButton`，不用 `Button` 拼菜单项）：`add.fromPath` 打开同一弹窗；`add.createWithAgent` 调 `uiWorkspace.startSession(undefined, {clearPreviousDraft:false, agentPreset:'cordis'})`。
  - 两层降级：`ready` 假时 disabled、副行切 `add.createWithAgentOff`；`startSession` 抛错吞掉返回 false，不冒泡不转错误态。
  - 多候选 `E_ADD_AMBIGUOUS_SKILL` 在 alert 下加 `role="group"` 列表，点一条改写成 `github:<owner>/<repo>#path:<sub>` 并清错、不自动提交。添加成功 `addApplied` + `load('refresh')`，不切页签或开详情。
- 卸载入口只在详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真（`partition !== 'builtin'` ∧ `symlink !== true` ∧ `path !== null` ∧ `readonlyReason === null`）。`DeleteConfirm` 用 `delete.title`/`delete.body`/`delete.factDir`（技能目录）、`market.confirmCancel` + `delete.confirm`，无勾选框，先关弹窗再请求。
  - 成功 `closeDetail()` + `load('refresh')` + `marketInstalledStale()`，无 toast，`detailSeqRef++` 退欢迎态；失败留详情 `.skc_reason`，`E_STALE_PATH` 重扫。

## 「我的」详情页

### 布局与 Hero

`.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒 + 22/20 标题 + 14/1.7 描述，调用名可选中 `<code>{row.name}</code>`、**无复制入口**。动作区 `.skc_detailActions` `gap:10px`、按钮高 36px（coarse 44px）；最多一个 primary，`Update > Enable`。

### 启用、停用与卸载

`EnableControl` 用 `Button size="md" role="switch" aria-checked`，进行中 `StateDot ongoing`、`aria-busy`；软链行只渲染 `.skc_roTag`。更多菜单 36×36 outline + `MenuItemButton danger`，`aria-haspopup="menu"` / `aria-expanded`，`ArrowDown` 可开；异常态（有 `reason`）才外露 `.skc_detailDanger`。`deletable(row)` 为假时卸载位不渲染。

### 正文与右轨

左列直接显示正文，复用 primitives `/client` 的 `DetailDocument`、`detailDocumentState`、`useDetailDocumentLabels` 三件套，外层 `MarkdownBoundary` 兜底；内部滚动区摊平（`max-height:none; overflow:visible; border:0; padding:0`）。`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 改 `FailureNotice` + `useRetryNotice`。
右轨 `.skc_detailRail` 普通流不 sticky、宽 260px；>740 为 `minmax(0,1fr) 260px; gap: 32px 64px`，≤740 由 `ResizeObserver` 切 `SegmentedTabs`，`showVersion = upstream !== null && row.symlink !== true`。事实表 `dl.skc_detailFacts` 含版本、来源、代码来源、安装路径、代码仓库；仓库链接仅绝对 `http`/`https` 渲染，带 `target="_blank" rel="noopener noreferrer"`。

### 内置包详情

与技能详情共用 `.skc_detail` / `.skc_detailHero` / `.skc_detailColumns` / `.skc_detailFacts`；Hero 画宿主 `PluginArtworkDefault`（36 在 48 盒内，不挂粉彩底）与包名、版本 Tag、包描述。主列「包含的技能」`sectionHead` + `callRow`（41px 图标、两行描述、宿主 `Switch` 独立启停）；右轨事实表包名、版本、来源=内置。

### 更新检测与版本区块

`detectionTargets(rows)` 按 identity 去重，取 `installed` 中 `upstream !== null`、`symlink !== true`、`version` 非空的行；手工装与软链不发请求。桌面侧栏自动点亮蓝点按 5 分钟 TTL 与在飞去重，刷新轮串行走全量强制重查，「重新检查」强制单行；进入页签不自动查，失败在 TTL 内也是答案。

版本区块条件 `row.upstream !== null && row.symlink !== true`，软链不渲染。版本卡一行主文案 + 一条副行，五态：`checking`/无答案（`detail.checking`、disabled + `StateDot`）、`upToDate`（`detail.upToDate` + `detail.checkedAt` `HH:MM` + 勾选）、`available`（`detail.newerVersion` + `detail.checkedAt` + 更新 primary）、`offline`（`detail.checkOffline`）、`failed`（`detail.checkFailed`），后两态不画更新按钮。
**只比相等、不排序**：候选是路由返回的第一条，与 `row.version` 相等即 upToDate，不等即 available，不比较大小、不筛预发布。`check.key` 必须等于 `row` 的 identity，否则按无答案处理；`newerVersions` 最多 5 行、current 行挂 `market.installed` Tag、超行显示 `detail.moreNewVersions`；`expanded` 是页面局部状态，切行复位。

### 更新动作与五个结局

更新按钮只在 available 且非软链渲染；点击打开 `UpdateConfirm`（`role=dialog aria-modal`，「将从 {from} 更新到 {to}」、事实行与作者漂移行），确认发 `POST market/update`，body 只带 `{source, owner, slug, version, name, path}`，**不带身份**（服务端 `plan()` 取 `publisherId`）。
五个结局：成功写回版本与清单、checks 记新版本、关弹窗、无 toast；`E_ALREADY_UP_TO_DATE` 不画错误行；`E_UPDATE_RESTORED`/`E_UPDATE_LOST`/`E_UPDATE_UNCONFIRMED` 按 `from`/`version` 落对应句子；其它失败 `detail.updateFailed` + `reasonKeyOf(code)` 关弹窗留详情；更新在飞跳过该身份检查、按钮 disabled + `StateDot`。

### 状态机与点击边界

`detail` 为 `null | {key, status:'loading'|'ready'|'error', data, code}`，`detailReady`/`detailFailed` 只在 key 仍相等时落地；刷新后选中行或包不存在时清空选中退欢迎态。
点击边界：侧栏 `.skc_entry` 普通 `<button>`（`aria-current="page"` 选中，行内无开关/`<a>`/`::after`），点击只选中并打开详情；详情内动作全是普通按钮/菜单项，无第二可点区、无复制入口；市场条目 `.skc_marketCardOpen::after{inset:0}` + 唯一动作位 `.skc_marketCardEnd{z-index:1}`（已安装/已是最新为可点 `ghost/sm`），不用 JS 拦冒泡，hover 只在悬停媒体查询下出现。

## 命名、i18n 与纯逻辑

### 命名约定

面板内部 id、路由前缀、分区 key（`builtin`/`local`/`installed` 机器值）、CSS `skc_` 与 `--skc-*`、钩子 `style[data-plugin-css="dsh-skill-panel/client.css"]`、自有存储 `$DSH_HOME/dsh-skill-panel/provider-toggles.json`、项目 `dsh-skill-panel`（≠ scoped 包名）均不改。技能名文法 `^[a-z0-9]+(?:-[a-z0-9]+)*$`；身份键内存 `${provider}#${name}`，磁盘 `{provider,name}`。

### i18n 键约定

`NS = 'dsh-skill-panel'`，`locale/{zh,en}.json` 是真源、键集一致。形状**单层扁平点号键**（`"panel.label": "技能"`），`ctx.locale` 只做字面量查找；唯一嵌套是顶层 `meta`（宿主插件列表读，`uiDictionary()` 滤掉）。
`lib/**` 与 `src/client/**` 零 CJK；文案一律 `t('key')`，占位符 `{name}`。入口名 `panel.label` 与插件名 `meta.title` 独立取值、都在 locale 改、代码零改动。键族 `market.*`、`error.E_*`、`detail.*`、`delete.*`、`markdown.*`（后两者中 `markdown.*` 为宿主 `MarkdownText` chrome，键集须与 `labelsOf()` 双向一致）；键与值真源是字典，键数以 `check:i18n` 为准，退役键不再回来。

### 时间与布尔

日志与 `health` 用 ISO UTC；界面只两处时间：详情版本区块 `HH:MM` 与展开列表 `publishedAt` `YYYY-MM-DD`。市场 `updatedAt` 客户端不读、排序全在源侧、列表 `total` 不上屏。YAML 布尔读侧接受 `true/false/yes/no/on/off/1/0`，写回只用 `true`/`false`；`counts` 缺失按 0。

### 样式字面量单点与纯逻辑

尺寸与颜色字面量只出现于三份 CSS（`tokens.css`/`layout.css`/`feature.css`）与 `src/client/shared/avatar.ts`（6 组色板），图标 `size` 除外；市场不新增色值，统一复用 `.skc_iconTile`。`domains/installed/model.ts` 的 `deletable`/`hasUpdateOf`/`rowViewState`/`detectionTargets` 与 `app/selectors.ts` 为纯逻辑，node 直测。

## 验收

`npm run check` 与 `npm test`；`test/client/**` 守组件树、状态机、文案键、样式单点与点击边界，真机几何见 `test:compat` 与 [visual.md](visual.md)。
