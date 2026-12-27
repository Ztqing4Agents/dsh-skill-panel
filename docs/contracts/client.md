# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典、视觉取值或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`docs/reference/host-baseline.json`、`test/client/**`
> 更新触发：改组件结构、状态机、文案键、i18n 形状、视觉取值或交互动作时同步改本文件
> 规模上限：300

## 范围

Client 边界、状态流、市场、详情、视觉硬不变量、i18n 与命名。宿主见 [host-plugin-page.md](../reference/host-plugin-page.md)，后端见 [backend-api.md](backend-api.md)，类型见 [data-model.md](data-model.md)。

## 客户端分层与运行时

- `ClientPlugin.apply(ctx)`：注册 locale → `injectStyles()` → 四个槽位注入；`inject` 声明 `['slots', 'locale', 'uiWorkspace']`。
- `createAppRuntime()` 每 apply 建三切片 store（无模块级单例），`dispose()` 收订阅、定时器与代际令牌；跨切片只走 `app/coordinator.ts`；层间红线见 [architecture.md](architecture.md)。
- 页签与 `market` 子状态存 runtime store（不落 `localStorage`），离开不销毁；切回保留选中项、侧栏查询/展开/滚动与 `detailPaneScrollTop`。

## 读侧状态流

- **打开与刷新**：挂载 → `actions.loading()` 上屏骨架 → `GET api/dsh-skill-panel/list` → `actions.ready(payload)`。
- 首次失败无缓存走 `actions.failed(err)`；刷新失败有缓存走 `actions.refreshFailed(err)`，保留 payload + toast。后端执行细节见 [backend-api.md](backend-api.md)。
- **开关**：点开关 → `actions.pending(identityKey)` → `POST toggle` → 成功 `actions.commit`，失败 `actions.fail` 回弹 + `.skc_reason`；内置行走 `POST provider-toggle`，软链行前端不发请求。
- **市场浏览**：`market/bootstrap` 取分类表与计数（10 分钟缓存）；`market/list` 经查询白名单归一化；筛选变化清游标与 items。

## 页面、页头与刷新

- 页头无可见状态句，结论只落 `.skc_updateDot` 与详情版本区块；按钮只放短计数 `page.refreshCount`，长句 `page.refreshChecking` 只进视觉隐藏的 `.skc_progressAnnouncement[role=status]`。
- 刷新是原子轮次：`refreshing` 覆盖「列表重读 → 逐版检查 → 400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，进行中再点 early return；`refreshProgress` 只由本轮写。
- `checkVersions(identity)` 是唯一入口：同身份在飞去重、更新在飞跳过；`ensureVersions` 受 5 分钟 TTL（`VERSION_TTL_MS`）门控，手动刷新与「重新检查」强制重查；`dropStaleVersions` 丢失效结论；失败在 TTL 内也算答案。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁外层 `overflow:hidden`，`.skc_scrollList` 与 `.skc_detailPane` 独立滚动；compact 由 `[data-skc-body]` 滚动。

## 市场页

重取保留旧列表、chips 行不叠骨架；筛选键变时 `.skc_pageBody.scrollTop = 0`；`Menu` 关闭焦点回弹补偿（打开记偏移、关闭后短窗监听 scroll、被拉到 0 写回）。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`（非法值回 list）；两视图共用 `domains/market/model.ts` 与 `MarketCard`/`InstallAction`，只切 `data-view` 与行布局。
工具栏顺序：来源菜单 → 搜索 → 排序 → 列表/网格视图切换 → 刷新；视图切换为 32px 等高 2 段轻槽。打开详情记 `market.scrollTop`，返回恢复偏移、不重拉；详情正文用 `DetailDocument` 三态。

「已安装」「已是最新」为可点 `ghost/sm`；`openDetailFromMarket(row)` 原子切到 `installed` 页签并清 `pluginDetail`，返回保留搜索、筛选、排序、分页与 `scrollTop`。`detailOrigin` 仅内存；compact 返回在 `mobileBar`，桌面在 `.skc_detailBack`。

### 已安装行的图标与标题解析

`syncIcons`：`iconBatch` 选缺图市场条目与未问过的已安装行（每源 ≤12、总 ≤24）；缓存仅会话内，单条失败 `null`、整批失败记 tried 不重试；切来源/搜索/筛选清缓存；手工装/无身份用首字母瓦片，不从目录名反推、不猜 owner。
标题回落 `rowTitleOf` = `names[key]` → `row.displayName` → `row.name`；远程图 `referrerPolicy="no-referrer"`。

### 添加弹窗与卸载确认

- `AddSkillDialog`：`Modal` + `spec` 输入 + `role="note"` + 主按钮；`idle → busy → done`（busy 时输入 `readOnly`）；失败回 idle、`role="alert"` 显示 `error.E_*` 并保留输入；回车提交带 IME 组字保护。
- chevron 菜单：`add.fromPath` 打开同一弹窗；`add.createWithAgent` 调 `uiWorkspace.startSession(undefined, {clearPreviousDraft:false, agentPreset:'cordis'})`。
  多候选 `E_ADD_AMBIGUOUS_SKILL` 用 `role="group"` 列表改写为 `github:<owner>/<repo>#path:<sub>`，不自动提交；成功 `addApplied` + `load('refresh')`。
- 卸载入口只在详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真（非内置、非软链、有路径、无只读原因）。`DeleteConfirm` 无勾选框，先关弹窗再请求；成功 `closeDetail()` + `load('refresh')` + `marketInstalledStale()`，无 toast；失败留 `.skc_reason`，`E_STALE_PATH` 重扫。

## 「我的」详情页

### 布局、Hero 与动作

`.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒 + 22/20 标题 + 14/1.7 描述，调用名可选中、**无复制入口**；动作区 `gap:10px`、按钮高 36px，最多一个 primary，`Update > Enable`。
`EnableControl` 用 `Button size="md" role="switch" aria-checked`，进行中 `StateDot ongoing`、`aria-busy`；软链行只渲染 `.skc_roTag`；更多菜单 36×36 outline + `MenuItemButton danger`。

### 正文、右轨与防闪屏

左列复用 primitives `/client` 的 `DetailDocument`；内部滚动区摊平（`max-height:none; overflow:visible; border:0; padding:0`）；`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 用 `FailureNotice` + `useRetryNotice`。
右轨 `.skc_detailRail` 普通流不 sticky、宽 260px，≤740 切 `SegmentedTabs`；事实表含版本、来源、代码来源、安装路径、代码仓库；仓库链接仅绝对 `http`/`https`、`target="_blank" rel="noopener noreferrer"`。

- **详情缓存**：`openRow` 后 `detail` 命中 `detailCache` 为 `ready` 时**跳过 `loadDetail(row)`**，不发第二次请求、不进入 `loading`；手动刷新/更新/卸载/`retryDetail` 清缓存重读。
- **冷开延迟骨架**：`openDetail` 冷开置 `{status:'loading', showSkeleton:false}`；`detailLoading(key)`（150ms 定时器或显式重读）置 `showSkeleton:true`，`detailReady`/`detailFailed` 清除；`DETAIL_SKELETON_DELAY_MS = 150`；仅 `detail?.showSkeleton !== false` 时渲染骨架，静默窗口 `document = null`；定时器由 `detailSeq` 守护。
- **图标已加载集合**：`discover-shell.tsx` 模块级有界 `LOADED_ICONS`（上限 500，FIFO），`useIconState.onLoad` 成功时记入；同一 `iconUrl` 的新 `IconTile`/`MarketIcon` 首帧 `showIcon: true`、`probe: null`，不先回落字母。
- **Markdown 边界**：`InstalledDetail` 的 `MarkdownBoundary` **不挂 `key={body}`**，由 `componentDidUpdate` 在 `text` 变化时复位 `failed`，切换技能不整树重挂载。

### 内置包详情

与技能详情共用 `.skc_detail` 系列；Hero 画 `PluginArtworkDefault`（36 在 48 盒内）；主列「包含的技能」`sectionHead` + `callRow`（宿主 `Switch` 独立启停）；右轨事实表包名、版本、来源=内置。

### 更新检测、版本区块与更新动作

`detectionTargets(rows)` 按 identity 去重，取 `installed` 中 `upstream !== null`、非软链、有版本的行；桌面侧栏蓝点按 5 分钟 TTL 与在飞去重，刷新轮全量强制重查，「重新检查」强制单行。

版本区块条件 `row.upstream !== null && row.symlink !== true`；五态：`checking`/无答案、`upToDate`（+ `detail.checkedAt` `HH:MM` + 勾选）、`available`（+ 更新 primary）、`offline`、`failed`（后两态无更新按钮）。
**只比相等、不排序**：候选取路由第一条，与 `row.version` 相等即 upToDate；`check.key` 等于 `row` 的 identity；`newerVersions` 最多 5 行、超行显示 `detail.moreNewVersions`；`expanded` 为页面局部状态，切行复位。

更新按钮只在 available 且非软链渲染；`UpdateConfirm`（`role=dialog aria-modal`）确认后发 `POST market/update`，body 只带 `{source, owner, slug, version, name, path}`，**不带身份**。
五个结局：成功写回并关弹窗、无 toast；`E_ALREADY_UP_TO_DATE` 不画错误行；`E_UPDATE_RESTORED`/`E_UPDATE_LOST`/`E_UPDATE_UNCONFIRMED` 按 `from`/`version` 落对应句子；其它失败 `detail.updateFailed` + `reasonKeyOf(code)`；更新在飞跳过检查、按钮 disabled + `StateDot`。

### 状态机与点击边界

`detail` 为 `null | {key, status, data, code, showSkeleton?}`，`detailReady`/`detailFailed` 只在 key 仍相等时落地；选中行消失则清空退欢迎态。
侧栏 `.skc_entry` 是普通 `<button>`（`aria-current="page"`，行内无开关/`<a>`/`::after`）；市场条目 `.skc_marketCardOpen::after{inset:0}` + 唯一动作位 `.skc_marketCardEnd{z-index:1}`，不用 JS 拦冒泡。

## 视觉硬不变量

视觉取值以 `host-shell/tokens.css`（由 `host-baseline.json` 生成）、`host-shell/layout.css`、`shared/feature.css` 与 `test/client/styles.test.mjs` 为唯一真源。

- **令牌单源**：只用 `--dsw-*` 与 `--skc-host-*`；不重定义同名 `--dsw-*`、不引第二套样式或宿主哈希类名；页骨架 `skc_` 前缀，覆盖宿主 primitive 的规则按 `host-shell/primitives.ts` 白名单双写为 `.skc_x.skc_x`。
- **颜色字面量唯二落点**：三份 CSS 与 `src/client/shared/avatar.ts`（6 组色板），图标 `size` 除外；市场不新增色值，统一复用 `.skc_iconTile`。
- **发现页工具栏**：顺序固定为 来源 → 搜索 → 排序 → 32px 等高分段视图槽 → 刷新；`.skc_marketToolbar` gap 8px、搜索框 32px 高与宿主 `Input` 圆角同源、`.skc_marketSelect` 无字重、来源菜单独享 `font-weight: 500` 与 `margin-left: -8px`；
  视图切换槽 `height: 32px; box-sizing: border-box`，按钮 `height:100%; min-height:0; padding:0` 与 `--dsw-radius-sm` 同心小一档圆角；网格/列表图标同为 14×14。
- **页面骨架**：页头 52px 单行 sticky，页签 `.skc_pageTabList`，`plugin-page-bar` 容器 <600px 隐藏 `.skc_toolbarLabel` 并退 32px 纯图标；`skc_workspace` 与 `skc_tabPanel` 外盒/内缩/间距由 `layout.css`/`feature.css` 与 `--skc-host-*` 给出。
- **侧栏、详情与图标瓦片**：侧栏 `.skc_entry`（34px、coarse 44）、更新圆点 6×6 `.skc_updateDot`、只读标记 `.skc_roTag`、异常态 `.skc_detailDanger`；`.skc_iconTile` 48 内容盒（不写 `box-sizing`）、`.5px border-l3`、radius-lg，插件位默认 `PluginArtworkDefault` 36，骨架 `prefers-reduced-motion` 停动画；远程图 `referrerPolicy="no-referrer"`。

## 命名、i18n 与纯逻辑

- 面板内部 id、路由前缀、分区 key（`builtin`/`local`/`installed`）、CSS `skc_` 与 `--skc-*`、`data-plugin-css` 钩子均不改；技能名文法与身份键见 [data-model.md](data-model.md)。
- `NS = 'dsh-skill-panel'`，`locale/{zh,en}.json` 是真源、键集一致；**单层扁平点号键**，唯一嵌套是顶层 `meta`；`lib/**` 与 `src/client/**` 零 CJK，文案一律 `t('key')`，占位符 `{name}`；`panel.label` 与 `meta.title` 只改 locale；`markdown.*` 键集与 `labelsOf()` 双向一致，键数以 `check:i18n` 为准。
- 日志与 `health` 用 ISO UTC；界面只两处时间：详情版本区块 `HH:MM` 与展开列表 `publishedAt` `YYYY-MM-DD`。`domains/installed/model.ts` 的 `deletable`/`hasUpdateOf`/`rowViewState`/`detectionTargets` 与 `app/selectors.ts` 为纯逻辑，node 直测。

## 验收

`npm run check`（含 `check:client`、`check:types`）与 `npm test`；`test/client/**` 守组件树、状态机、文案键与样式单点，`test/contracts/client-css.test.mjs` 守原语类双写与类名白名单。
