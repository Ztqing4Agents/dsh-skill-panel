# 「我的」详情页：统一详情、版本轨与动作

> 类型：契约
> 读者：改「我的」页签的详情页（`src/client/installed-detail.jsx`、`src/client/plugin-detail.jsx`、`src/client/detail-controls.jsx`、`src/client/host-shell/detail-shell.tsx`）、更新检测 / 覆盖安装的前端口径或它那 45 个文案键的人
> 真源：`src/client/installed-detail.jsx`、`src/client/plugin-detail.jsx`、`src/client/detail-controls.jsx`、`src/client/host-shell/detail-shell.tsx`、`src/client/host-shell/layout.css`、`src/client/shared/feature.css`、`locale/{zh,en}.json`
> 更新触发：区块顺序、检测状态机、详情布局、更新动作或这 45 个键时，本文件与 `docs/contracts/routes.md` §3.3.3、`docs/contracts/market-routes.md` §3.7.7、`docs/contracts/market-install.md` §7.11 一起改
> 规模上限：300

## 范围

「我的」页签是「左侧技能列表 + 右侧统一详情」工作区（`docs/contracts/visual.md` A.10）。本页规定右侧详情（技能详情 `InstalledDetail` 与内置包详情 `PluginDetail`）：Hero、动作区、正文、右轨元数据 / 版本、窄容器页签、删除与更新口径。左侧列表、搜索、分组折叠、宽度拖拽与欢迎态见 `docs/contracts/visual-row.md` 与 `docs/contracts/client.md` §3.9.2。

不覆盖：「发现」的 list/grid 双视图、工具栏刷新、市场详情的 `DetailDocument` 复用与跨页签返回（见 `docs/contracts/client.md` §3.9 与 `docs/contracts/market.md` 附录 F）；服务端版本路由与写路由（`routes.md` / `market-routes.md`）。

## 条款

### 布局与 Hero

- 内容容器 `.skc_workspaceContent`：padding **44px 40px 40px**，窄屏（≤767）**20px 20px 40px**；直接子元素 `max-width: 960px; margin-inline: auto`。
- Hero（`.skc_detailHero`）：48×48 图标盒 `.skc_detailHeroIcon`（`radius: var(--dsw-radius-md)`、`background: var(--dsw-alias-bg-layer-2)`、`::after` 内描边 `.5px solid var(--dsw-alias-border-l2)`）；标题 `.skc_detailTitle` 22px/500（≤767 降 20px），描述 `.skc_detailDescription` 14px/1.7 secondary；调用名 `.skc_detailCallName` 为可选中 `<code>{row.name}</code>`，**没有复制入口**。
- 动作区 `.skc_detailActions` 横排 `gap:10px`；按钮 `.skc_detailActionButton` 高 **36px**（`@media (pointer: coarse)` 44px），圆角与配色交给宿主 `Button`；启用 / 停用文案为 `detail.enableAction`「启用技能」/ `detail.disableAction`「停用技能」（已启用态为描边按钮，仅未启用且无更新时为黑色主按钮）。
- 整行最多**一个 primary**：可更新时「更新到 {version}」是 primary、启用/停用退 outline；否则启用/停用是 primary。`Update > Enable`。

### 启用 / 停用与删除

- `EnableControl`（`detail-controls.jsx`）：`Button size="md" role="switch" aria-checked aria-label="启用/停用 {name}"`；已启用显示 `IconDisableOutlineRegular` + `detail.disableAction`「停用技能」，未启用显示 `IconEnableFillMedium` + `detail.enableAction`「启用技能」，进行中用 `StateDot ongoing`；禁用态 `aria-busy`。软链行不渲染按钮，只渲染 `.skc_roTag` 只读标记（硬约束 5）。
- 删除 / 卸载默认收进 **36×36 outline** 的 `…` 更多菜单：`Menu` + `MenuItemButton danger` + `IconTrashOutlineRegular`，锚点 `aria-haspopup="menu"` / `aria-expanded`，`ArrowDown` 可打开；按钮 `disabled` 只在删除 / 更新 / 检查进行中。**异常态**（该行有失败原因 `reason`）才在动作区直接外露 `.skc_detailDanger` 危险卸载按钮。
- 卸载确认复用 `DeleteConfirm`（`delete.{title,body,confirm,factDir}`）；确认后先关弹窗再请求；成功后清空选中退欢迎态（窄屏退列表）、`detailSeqRef++` 防旧正文回写、不推成功 toast、台账映射标过期并重扫列表。失败留在详情，`.skc_reason` 行内报因；`E_STALE_PATH` 额外重扫。

### 正文与右轨

- 左列 `.skc_detailMain` **直接显示技能说明正文**，不造空的设置页签；正文复用 primitives `/client` 的 `DetailDocument`、`detailDocumentState`、`useDetailDocumentLabels` 三件套，外层保留 `MarkdownBoundary` 抛错兜底（同文本纯段落）。**删除旧外层 `.skc_detailBodyBox` 滚动框与上下发丝线**；`DetailDocument` 内部滚动区在详情里摊平（`max-height:none; overflow:visible; border:0; padding:0`）。
- `detail` 状态：`loading` 用 `DetailDocument` 骨架（`role="status"`，aria-label=「正在读取技能正文…」）；`ready` 且正文为空显示 `detail.noBody`；`error` 改 `FailureNotice` + `useRetryNotice`（alert + 重试按钮，点它重新发 `skillDetail`）。
- 右轨 `.skc_detailRail` 是**普通流、不 sticky**，宽 **260px**；宽 >740 时 `.skc_detailColumns` 为 `grid-template-columns: minmax(0,1fr) 260px; gap: 32px 64px`。窄容器由 `ResizeObserver` 测得 `width>0 && width<=740`：显示下划线 `SegmentedTabs`（`detail.tabOverview` 概述 / 第二页签在 `showVersion` 时为 `detail.sectionVersion`「版本信息」，否则为 `detail.sectionInfo`「信息」），选第二页签隐藏正文显示右轨，拉宽自动恢复正文与右轨并排；`showVersion = upstream !== null && row.symlink !== true`，为 `false` 时右轨顶部显示无分割线的 `detail.sectionInfo`「信息」标题。
- 右轨含版本检查 / 更新信息（见下节）与**无分割线**的 `dl.skc_detailFacts`：当前版本（`detail.factVersion`）、来源（`detail.factSource`）、代码来源（`detail.factCodeSource`，上游身份时）、安装路径（`detail.factInstallPath`）、代码仓库（`detail.factRepo`，有合法 `repoUrl` 时）。代码用等宽回退 `var(--dsh-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)`。仓库链接 `<a class="skc_detailRepoLink">` 显示完整 `repoUrl` 文本并附 `IconLinkOutlineRegular size={12}`（`aria-hidden`），只在 `repoUrl` 是绝对 `http`/`https` 时渲染（`safeExternalUrl`），`target="_blank" rel="noopener noreferrer"`；其它协议不渲染。
- 版本区块头 `.skc_detailVersionHead` 是 flex 两端对齐（`gap:12px; margin-bottom:12px`，标题 `margin:0`），「重新检查」按钮带 `.skc_detailRecheck`（`margin-inline-end:-8px`），右缘与 `.skc_detailVersionCard` 对齐；空闲态画 `IconRefreshOutlineRegular size={13}`、忙碌态画 `StateDot ongoing`；「上次检查于」独立为 `.skc_detailCheckedAt`（12/18 tertiary），不用版本卡 settings tokens。

### 内置包详情（`PluginDetail`）

- 与技能详情共用 `.skc_detail` / `.skc_detailHero` / `.skc_detailColumns` / `.skc_detailRail` / `.skc_detailFacts`；Hero 画宿主 `PluginArtworkDefault`（36 在 48 盒内，不挂粉彩底）与包名、版本 Tag、包描述。
- 主列是「包含的技能」`sectionHead`（标题 + `plugin.countRunning` 计数）与 `callRow` 行（41px 图标、两行裁切描述、状态点 + 宿主原语 `Switch` 拨动开关，每条技能独立启停）；右轨事实表为包名（`detail.factPackage`）、版本（`detail.factVersion`，有时）、来源=内置。
- 旧 `DetailCrumb` 与旧单栏卡片详情退役；市场详情仍用 `.skc_marketCrumb`。从「发现」的已安装 / 已是最新动作进入的「我的」详情新增 `.skc_detailBack`（桌面详情顶部返回「发现」），≤767 由 `.skc_mobileBar` 的返回按钮承担（文案 `market.detailBack`）；普通进入不显示返回「发现」。
- **跨页签**：市场卡/详情的已安装、已是最新动作调用 `openDetailFromMarket(row)`，原子写入 `tab='installed'`、`detailOrigin='market'`、`detail` loading 与 `pluginDetail=null`；页面进入已安装 effect 遇到 `detailOrigin==='market'` 不执行 `resetPage`。`detailOrigin` 只在内存、不持久化；返回市场 `closeDetail()` + `setTab('market')` 清掉 origin，市场搜索 / 筛选 / 排序 / 已加载页 / `scrollTop` 原样保留。

### 更新检测与页头

**检测对象**（`detectionTargets(rows)`，纯函数，按 identity 去重）：`installed` 分区里同时满足三条的行——`upstream !== null`、`symlink !== true`、`version` 非空。手工装 / 软链 / 内置行**一次请求都不发**；`upstream` 有而 `version` 空的行**整块不发请求**、直接落「无法检查更新」。

| 触发 | 查哪些 | 查询门 |
| --- | --- | --- |
| 桌面侧栏自动点亮更新蓝点（阶段 2） | `installed` 分区全部 identity，逐条发起 | **会话内 5 分钟 TTL**（`VERSION_TTL_MS`）内复用，不持久化；同 identity 在飞 Promise 去重 |
| 页头「刷新」 | `installed` 分区**全部** identity，串行走完 | **强制重查**（无视 TTL），进度只由这一轮写 |
| 「重新检查」（版本区块按钮） | 那一行的 identity | **强制重查** |

- **进入页签不查**：切走再切回也不会重跑一轮（列表重载后的桌面自动 ensure 受 TTL 约束）。
- **串行**：刷新轮并发恒 1，按 `installed` 分区行序；`report(index + 1, total)` 在每次 await **之前**上报（**1-based**）。同一 identity 只发一次请求（`versionChecks` Promise Map），多个目录装同一技能共用一份答案（比对在渲染层按各自 `row.version` 算）。
- **失败也是答案**：`offline` / `failed` 在 TTL 内不自动重试；只有 TTL 过期、身份变了（`dropStaleVersions`）或用户再次要求才重查。
- **更新在飞跳过**：该身份的 `update` 正在跑时不查（答案会描述被替换的版本）。
- **失败隔离**：一行失败只影响自己，其余行照常落答案，整轮不中止。

**页头不再有可见状态位（0.4.0-alpha.1 对齐）**：宿主页头移除了可见的 `updatesNote` 四态，我们的 `PageHeader` 同形——静止、checking、完成、失败都不渲染 `.skc_status`，也不上屏 `status.updates*`（三键与 `headerUpdateNote` 一并退役）。结论的落点是左侧行的 `.skc_updateDot`（可更新，`role="img"` + aria-label=「可更新」）与详情版本区块五态（检查中 / 无法检查更新由那一行自己说）。

刷新轮只有**视觉隐藏**的 `.skc_progressAnnouncement[role=status]`：`loading` 档说 `page.loading`、`checking` 档说 `page.refreshChecking{current}/{total}`（1-based），`progressSet(null)` 后消失；按钮只显示短计数 `page.refreshCount`（见 `docs/contracts/client.md` §3.9.8 与 K179 / K180）。

### 版本区块五态与展开列表

渲染条件是 `row.upstream !== null && row.symlink !== true`（软链整块不渲染），位于右轨普通流。版本卡（`.skc_detailVersionCard`）恒定「一行主文案 + 一条副行」：

| 态 | 主文案 | 副行 | 卡内其它 |
| --- | --- | --- | --- |
| checking / 无答案 | `detail.checking`（「正在检查…」） | —— | 「重新检查」按钮 disabled + `StateDot ongoing` |
| upToDate | `detail.upToDate`（「已是最新版本」） | `detail.checkedAt`（`HH:MM`） | 左侧 `IconCheckOutlineRegular` 标记 |
| available | `detail.newerVersion`（「可更新到 {version}」） | `detail.checkedAt` | 动作区更新按钮 primary；可展开新版本列表 |
| offline | `detail.checkOffline` | —— | 不画更新按钮 |
| failed | `detail.checkFailed`（含 `version` 为 null 的本地行） | —— | 不画更新按钮 |

- `detail.checkedAt` 文案为「上次检查于 {time}」，独立为 `.skc_detailCheckedAt`（12/18 tertiary），版本卡主体使用宿主设置卡（settings）样式。
- **只比相等、不排序**：候选 = 路由返回的第一个版本；与 `row.version` 相等即 upToDate，不等即 available；不比较大小、不筛预发布。
- **不串台**：`check.key` 必须等于 `row` 的 identity，否则按无答案（checking）处理；同一答案对不同 `row.version` 可分别得到 upToDate / available。
- **展开列表**：`newerVersions(versions, current, total)` 最多 5 行（`VERSION_ROWS`），`current` 行挂 `market.installed` Tag、候选行给「更新到 {version}」按钮、其余仅展示版本与 `YYYY-MM-DD`；超出显示 `detail.moreNewVersions`。`expanded` 是页面局部状态，切行复位。

### 更新动作与五个结局

更新按钮只在 available 且非软链渲染（「更新到 {version}」/ 更新中「正在更新…」+ StateDot）；点击打开 `UpdateConfirm`（`role=dialog aria-modal`、标题「更新 {name}」、正文「将从 {from} 更新到 {to}」、事实行与作者漂移行）。确认发 `POST market/update`，body 只带 `{source, owner, slug, version, name, path}` 与可选的 `publisherId`（浏览器不送身份，服务端 `plan()` 取）。五个结局：

1. 成功：先写回版本/清单，checks 就地记成新版本，更新弹窗关闭，卡面转「已是最新版本」或「已安装」；不推成功 toast。
2. `E_ALREADY_UP_TO_DATE`：不画错误行，checks 落最新。
3. `E_UPDATE_ROLLED_BACK` / `E_UPDATE_LOST` / `E_UPDATE_UNCONFIRMED`：按服务端回的 `from` / `version` 落对应句子，失败只影响该行。
4. 其它失败：`detail.updateFailed` + `reasonKeyOf(code)` 的解释，更新弹窗关闭并保留详情。
5. 更新在飞时该身份的版本检查跳过；按钮 disabled + `StateDot`。

### 状态机

`detail` 为 `null | {key, status:'loading'|'ready'|'error', data, code}`；`openDetail(row)` 只写 key+loading，`detailReady(key,data)` / `detailFailed(key,error)` 只在 key 仍相等时落地（旧请求晚到不覆盖新选中）。`openPlugin(provider)` 写 `pluginDetail`；选中另一技能或插件时先清掉另一层。刷新列表后若选中行 / 包不存在，effect 清空选中退欢迎态。

### 文案（`locale/*.json`，单层扁平点号键，本页 45 个）

本页 `detail.*` 共 **45** 个键（`checkAgain`、`checking`、`upToDate`、`checkedAt`、`newerVersion`、`checkFailed`、`checkOffline`、`sectionVersion`、`sectionInfo`、`factVersion`、`factSource`、`factCodeSource`、`factInstallPath`、`factPackage`、`factRepo`、`sourceBuiltin`、`sourceLocal`、`retry`、`error`、`loading`、`noBody`、`truncated`、`uninstall`、`update`、`updating`、`updateTitle`、`updateBody`、`updateOk`、`updateFailed`、`updateRolledBack`、`updateLost`、`updateUnknown`、`updateRemoveFailed`、`updateKeptDetail`、`updateTo`、`publishedAt`、`newVersionCount`、`collapse`、`moreNewVersions`、`enableAction`、`disableAction`、`moreActions`、`documentTitle`、`tabsLabel`、`tabOverview`）。另有 4 个 `delete.{title,body,confirm,factDir}` 与 `markdown.*` 六个 chrome 键（见 `client.md` §8.3），不计入这 45 个。全字典键数以 `check:i18n` 输出为准（217 键；精修批 2 新增 `detail.factRepo`，终版精修退役 `detail.viewRepo`）。退役键：`detail.viewRepo`、`detail.back`、`detail.sectionSource`、`detail.filesTruncated`、`detail.checkUnavailable`、`detail.checkIdle`、`detail.uninstallSoon`、`status.count`、`status.offSuffix`、`status.updates*`、`page.intro`、`page.info*`——都不会再回来。

### 点击边界

- 侧栏行是普通 `<button class="skc_entry">`（`aria-current="page"` 选中），行内没有开关、没有 `<a>`、没有 `::after` 点击层；点行只负责选中并打开右侧详情。
- 详情页内部的面包屑已删除；启用/停用、更新、重新检查、重试、更多菜单、卸载都是普通按钮 / 菜单项。`EnableControl` 是 `role="switch"` 的按钮，不是整区可点。
- 市场列表行 / 网格卡与市场卡详情同样使用 `.skc_marketCardOpen::after{inset:0}` + `.skc_marketCardEnd{z-index:1}` 的唯一点击层与唯一动作位；已安装 / 已是最新按钮为可点 `ghost/sm`（跨页签），不再是禁用死按钮；两页都没有复制入口。

## 验收

- 结构 / 状态 / 文案：`test/client/view-installed-detail.test.mjs`、`test/client/view-plugin-detail.test.mjs`、`test/client/view-row.test.mjs`、`test/client/view-skill-dialogs.test.mjs`、`test/client/view-page.test.mjs`（K110–K115、K120–K122、K133、K168、K179 / K180 等）。
- 视觉刻度：`test/client/styles.test.mjs` 逐条守 CSS 文件的 Hero / 动作 / 事实表 / 窄页签取值；真机像素仍需人工复量。
