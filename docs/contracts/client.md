# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典、视觉取值或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`docs/reference/host-baseline.json`、`test/client/**`
> 更新触发：改组件结构、状态机、文案键、i18n 形状、视觉取值或交互动作时同步改本文件
> 规模上限：300

## 范围

Client 边界、状态流、市场、详情、视觉、i18n。宿主见 [host-plugin-page.md](../reference/host-plugin-page.md)，后端见 [backend-api.md](backend-api.md)，类型见 [data-model.md](data-model.md)。

## 客户端分层与运行时

- `ClientPlugin.apply(ctx)`：注册 locale → `injectStyles()` → 四个槽位注入；`inject` 声明 `['slots', 'locale', 'uiWorkspace']`。
- `createAppRuntime()` 每 apply 建三切片 store，`dispose()` 收订阅、定时器与代际令牌；跨切片只走 `app/coordinator.ts`；层间红线见 [architecture.md](architecture.md)。
- 页签与 `market` 子状态存 runtime store，离开不销毁；切回保留选中项、侧栏查询/展开/滚动与 `detailPaneScrollTop`。

## 读侧状态流

- **打开与刷新**：挂载 → `actions.loading()` 上屏骨架 → `GET api/dsh-skill-panel/list` → `actions.ready(payload)`。
- 首次失败无缓存走 `actions.failed(err)`；刷新失败有缓存走 `actions.refreshFailed(err)`，保留 payload + toast。后端细节见 [backend-api.md](backend-api.md)。
- **开关**：点开关 → `actions.pending(identityKey)` → `POST toggle` → 成功 `actions.commit`，失败 `actions.fail` 回弹 + `.skc_reason`；内置行走 `POST provider-toggle`，软链行前端不发请求。
- **市场浏览**：`market/bootstrap` 取分类表与计数；`market/list` 经查询白名单归一化；筛选变化清游标与 items。

## 页面、页头与刷新

- 页头无可见状态句，结论只落 `.skc_updateDot` 与详情版本区块；按钮只放短计数 `page.refreshCount`，长句 `page.refreshChecking` 只进视觉隐藏的 `.skc_progressAnnouncement[role=status]`。
- 刷新是原子轮次：`refreshing` 覆盖「列表重读 → 逐版检查 → 400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，进行中再点 early return；`refreshProgress` 只由本轮写。
- `checkVersions(identity)` 唯一入口，同身份去重、更新在飞跳过；`ensureVersions` 受 5 分钟 TTL 门控；`dropStaleVersions` 丢失效结论，失败在 TTL 内也算答案。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁外层 `overflow:hidden`，`.skc_scrollList` 与 `.skc_detailPane` 独立滚动；compact 由 `[data-skc-body]` 滚动。

## 市场页

重取保留旧列表、chips 行不叠骨架；筛选键变时 `.skc_pageBody.scrollTop = 0`；`Menu` 关闭焦点回弹补偿。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`；两视图共用 `domains/market/model.ts` 与 `MarketCard`/`InstallAction`，只切 `data-view` 与行布局。
工具栏顺序：来源菜单 → 搜索 → 排序 → 列表/网格视图切换 → 刷新；视图切换为 32px 等高 2 段轻槽。打开详情记 `market.scrollTop`，返回恢复偏移、不重拉；详情正文用 `DetailDocument` 三态。

「已安装」「已是最新」为可点 `ghost/sm`；`openDetailFromMarket(row)` 原子切到 `installed` 页签并清 `pluginDetail`，返回保留搜索、筛选、排序、分页与 `scrollTop`。`detailOrigin` 仅内存；compact 返回在 `mobileBar`，桌面在 `.skc_detailBack`。

### 已安装行的图标与标题解析

`syncIcons`：`iconBatch` 选缺图市场条目与未问过的已安装行；单条失败 `null`、整批失败记 tried 不重试；手工装/无身份用首字母瓦片，不从目录名反推、不猜 owner。
标题回落 `rowTitleOf` = `names[key]` → `row.displayName` → `row.name`；远程图 `referrerPolicy="no-referrer"`。

### 添加弹窗与卸载确认

- `AddSkillDialog`：`Modal` + `spec` 输入 + `role="note"` + 主按钮；`idle → busy → done`（busy 时输入 `readOnly`）；失败回 idle、`role="alert"` 显示 `error.E_*` 并保留输入；回车提交带 IME 组字保护。
- chevron 菜单：`add.fromPath` 打开同一弹窗；`add.createWithAgent` 调 `uiWorkspace.startSession(undefined, {clearPreviousDraft:false, agentPreset:'cordis'})`。
  多候选 `E_ADD_AMBIGUOUS_SKILL` 用 `role="group"` 列表改写为 `github:<owner>/<repo>#path:<sub>`，不自动提交；成功 `addApplied` + `load('refresh')`。
- 卸载入口只在详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真。`DeleteConfirm` 无勾选框；成功 `closeDetail()` + `load('refresh')` + `marketInstalledStale()`；失败留 `.skc_reason`，`E_STALE_PATH` 重扫。

## 「我的」详情页

### 布局、Hero 与动作

`.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒 + 22/20 标题 + 14/1.7 描述，调用名可选中、**无复制入口**；动作区 `.skc_detailActions` 以 `--skc-action-height` 统一按钮高（36px，coarse 44px）、`gap:10px`，最多一个 primary，`Update > Enable`。
Hero 升级按钮只在 available 且非软链渲染：`Button variant="primary" size="md"` + `IconArrowBigUpOutlineRegular size={13}`，文案与 `aria-label` 为 `detail.upgradeTo {version}`，`updating`/`busy`/`deleting` 时 disabled；标题行只渲染版本 neutral Tag，**可更新态不渲染蓝色「可更新」Tag**，`row.updateAvailable` 只作侧栏圆点 `aria-label`。
`EnableControl` 用 `Button size="md" role="switch" aria-checked`，进行中 `StateDot ongoing`、`aria-busy`；软链行只渲染 `.skc_roTag`；更多菜单 36×36 outline + `MenuItemButton danger`。

### 正文、右轨与防闪屏

左列复用 primitives `/client` 的 `DetailDocument`；内部滚动区摊平（`max-height:none; overflow:visible; border:0; padding:0`）；`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 用 `FailureNotice` + `useRetryNotice`。
右轨 `.skc_detailRail` 普通流不 sticky、宽 260px，≤740 切 `SegmentedTabs`；事实表含版本、来源、代码来源、安装路径、代码仓库；仓库链接仅绝对 `http`/`https`、`target="_blank" rel="noopener noreferrer"`。

- **详情缓存**：`openRow` 后 `detail` 命中 `detailCache` 为 `ready` 时**跳过 `loadDetail(row)`**，不发第二次请求、不进入 `loading`；手动刷新/更新/卸载/`retryDetail` 清缓存重读。
- **冷开延迟骨架**：`openDetail` 冷开置 `{status:'loading', showSkeleton:false}`；`detailLoading(key)` 置 `showSkeleton:true`，`detailReady`/`detailFailed` 清除；`DETAIL_SKELETON_DELAY_MS = 150`；仅 `detail?.showSkeleton !== false` 时渲染骨架。
- **图标已加载集合**：`discover-shell.tsx` 模块级有界 `LOADED_ICONS`，`useIconState.onLoad` 成功时记入；同一 `iconUrl` 的新 `IconTile`/`MarketIcon` 首帧 `showIcon: true`。
- **Markdown 边界**：`InstalledDetail` 的 `MarkdownBoundary` **不挂 `key={body}`**，由 `componentDidUpdate` 在 `text` 变化时复位 `failed`，切换技能不整树重挂载。

### 内置包详情

与技能详情共用 `.skc_detail` 系列；Hero 画 `PluginArtworkDefault`；主列「包含的技能」`sectionHead` + `callRow`（宿主 `Switch` 独立启停）；右轨事实表包名、版本、来源=内置。

### 更新检测、版本区块与更新动作

`detectionTargets` 取 `installed` 中有上游、非软链、有版本的行按 identity 去重；侧栏蓝点按 5 分钟 TTL 与在飞去重，刷新轮全量重查，「重新检查」强制单行。

`.skc_detailVersionCard` 头部 `.skc_detailVersionRow`（gap 12px、padding 12px 16px；右轨与事实表 gap 20px）：可展开为 `button[aria-expanded]`（hover `interactive-bg-hover`、展开灰底 `bg-module-platform`、文字栏下方 `detail.newVersionCount`/`detail.collapse` + chevron 旋转 180°），其余为 `div[role=status]`；`offline`/`failed` 隐藏「重新检查」。
圆标 `.skc_detailVersionMark` 32px：`checking` neutral + `StateDot ongoing 14`；`upToDate` success + `IconCheckOutlineRegular 14` + `detail.checkedAt HH:MM`；`available` info + `IconDownloadOutlineRegular 14` + `detail.publishedAt YYYY-MM-DD`（缺则 `detail.checkedAt`）；`offline`/`failed` error + `IconCloseOutlineRegular 14`、无副标题。
展开区 `.skc_detailVersionBody`：首行挂 neutral `detail.latestTag`（字面 `latest`，有意偏离宿主）与原样 `version.tags`；`newerVersions` 排除当前版本、≤20 行，超行 `detail.moreNewVersions`；行 outline/sm `detail.update`（`aria-label=detail.upgradeTo`）+ `publishedAt`，末行已安装 + neutral `market.installed`。`.skc_detailVersionMeta` 页脚为 `detail.factRegistry`「安装源」与 `detail.factCheckedAt`「检查于」`HH:MM`。≤320px 头部两列、End 第二行；≤460px 行两列。

### 更新弹窗（双入口）

`UpdateConfirm`（别名 `UpdateDialog`）为「我的」与「发现」共用弹窗，`role=dialog aria-modal`、`min(460px,100%)`、`max-height:min(800px,100%)`，按目标 `key` 重挂载，后台刷新不改写步骤标签。状态机 `confirm → running → done | error`：

- `confirm`：居中跃迁横幅 `.skc_updateVersions`（旧号 `data-old`、新号 primary）、来源 `detail.updateSource` → `market.source.{sourceId}`、说明 `detail.updateDescription {from,to}`、命名空间变更 `detail.updateNamespaceChanged {from,to}`；footer `market.confirmCancel` + `detail.update`。
- `running`：footer outline disabled `detail.updateRunning`；body 无结果头与 `unknown` 占位，`ol.skc_updateSteps` 初始 `['checking']` 保证首帧非空，按 `marketUpdateStream` 的 SSE 帧逐行追加，末行 `running`、前行 `done`，右上角 × / Esc / 遮罩由 `running ? noop : onClose` 吞掉。
- `done`：footer primary `detail.updateFinish`；成功行 `detail.updateOk {version}` + `detail.updateDoneDetail`，步骤全 `done`；控制器写回版本/判定并后台刷新、发 `update-ok` toast，弹窗留到点「完成」。
- `error`：error 行与步骤卡片（按错误码补齐隐含步骤）；footer 按 `outcome.retryable`：可重试 → outline `detail.updateClose` + primary `detail.updateRetry`，否则单 primary `detail.updateClose`。

步骤键 `checking`/`removing`/`installing`/`restoring`；标签 `detail.updateStepChecking {to}`「检查并下载」/`detail.updateStepRemoving {from}`「备份并替换」/`detail.updateStepInstalling {to,source}`/`detail.updateStepRestoring {from}`；结果头 `.skc_updateOutcome` `align-items:center`。错误码映射（`updateOutcomeOf`）：

| 错误码 | title + detail | 隐含最后步骤 |
|---|---|---|
| `E_UPDATE_RESTORED` | `detail.updateRolledBack {version: from}` + `detail.updateRestoredDetail {from,to}` | restoring |
| `E_UPDATE_LOST` | `detail.updateLost` + `detail.updateLostDetail {from}` | restoring |
| `E_UPDATE_UNCONFIRMED` | `detail.updateUnknown` + `detail.updateUnconfirmedDetail {to}` | installing |
| `E_ALREADY_UP_TO_DATE` | `detail.alreadyUpToDate` + `detail.alreadyUpToDateDetail {to}` | checking |
| `E_INSTALL_IO` | `detail.updateFailed {version: to}` + `updateFailText` | installing |
| 其它（网络/校验/前置拒绝） | `detail.updateFailed {version: to}` + `updateFailText(code)` | checking |

可重试：`E_UPDATE_RESTORED`、`E_INSTALL_IO`、其它。`E_ALREADY_UP_TO_DATE` 写回版本并置判定最新。双入口一致：`installed/controller.runUpdate` 与 `market/controller.confirmUpdate` 均调 `api.marketUpdateStream` 收集 `UpdateStep[]` 并返回 `UpdateRunResult`，弹窗只消费结果；成功：installed `installedUpdated` 写回版本/判定并刷新；market `marketInstalledVersion(..., 'updated', ...)` + `marketUpdated`，seat 保持 `updated` 直到关闭弹窗。

### 状态机与点击边界

`detail` 为 `null | {key, status, data, code, showSkeleton?}`，`detailReady`/`detailFailed` 只在 key 仍相等时落地；选中行消失则清空退欢迎态。
侧栏 `.skc_entry` 是普通 `<button>`；市场条目 `.skc_marketCardOpen::after{inset:0}` + 唯一动作位 `.skc_marketCardEnd{z-index:1}`，不用 JS 拦冒泡。

## 视觉硬不变量

视觉取值以 `host-shell/tokens.css`（`host-baseline.json` 生成）、`layout.css`、`feature.css` 与 `styles.test.mjs` 为唯一真源。

- **令牌单源**：只用 `--dsw-*` 与 `--skc-host-*`，不重定义同名 `--dsw-*`、不引宿主哈希类；`skc_` 前缀，覆盖 primitive 按 `primitives.ts` 白名单双写；等宽字体 `--ds-font-family-code`。
- **正圆机制**：满圆（32px 圆标、20px 步骤点、6px 状态点）在 `border-radius:50%/999px` 旁成对声明 `corner-shape: round`，防宿主全局 `superellipse(1.5)` 压成 squircle。
- **颜色字面量唯二落点**：三份 CSS 与 `src/client/shared/avatar.ts`，图标 `size` 除外；市场不新增色值，统一复用 `.skc_iconTile`。
- **发现页工具栏**：来源 → 搜索 → 排序 → 32px 分段视图槽 → 刷新；`.skc_marketToolbar` gap 8px、搜索 32px、`.skc_marketSelect` 无字重；视图槽 `box-sizing:border-box`，按钮 `height:100%; min-height:0; padding:0` + `--dsw-radius-sm`，图标 14×14。
- **页面骨架**：页头 52px sticky，页签 `.skc_pageTabList`，<600px 隐藏 `.skc_toolbarLabel` 退 32px 图标；外盒与间距由 `layout.css`/`feature.css` 与 `--skc-host-*` 给出。
- **侧栏与图标**：`.skc_entry`、更新圆点 `.skc_updateDot`、`.skc_roTag`、`.skc_detailDanger`；`.skc_iconTile` 48 盒 + `.5px border-l3` + radius-lg，插件位 `PluginArtworkDefault` 36；远程图 `referrerPolicy="no-referrer"`。

## 命名、i18n 与纯逻辑

- 面板内部 id、路由前缀、分区 key、CSS `skc_` 与 `--skc-*`、`data-plugin-css` 钩子均不改；技能名文法与身份键见 [data-model.md](data-model.md)。
- `NS='dsh-skill-panel'`，`locale/{zh,en}.json` 键集一致、**单层扁平点号键**（唯一嵌套 `meta`）；`lib/**` 与 `src/client/**` 零 CJK，文案走 `t('key')`；`markdown.*` 与 `labelsOf()` 双向一致。
- 日志与 `health` 用 ISO UTC；界面时间：详情版本区块 `HH:MM`（upToDate 副标题）与 `publishedAt` `YYYY-MM-DD`（available 副标题与展开行日期）。
- 更新链路键：`detail.upgradeTo`、`detail.newVersionCountOne`、`detail.latestTag`、`detail.factRegistry`/`factCheckedAt`、`detail.updateStepChecking`/`Removing`/`Installing`/`Restoring`、`detail.updateDoneDetail`/`RestoredDetail`/`LostDetail`/`UnconfirmedDetail`、`detail.alreadyUpToDate`/`Detail`；
  弹窗键：`detail.updateFinish`/`Retry`/`Close`/`Running`/`Source`/`Description`/`NamespaceChanged`；删除 `detail.updateStepCheck`/`Replace`/`Ledger`、`detail.updateTo`/`detail.updateBody`；`detail.updating` 只供市场卡片忙碌态。
- 纯逻辑直测：`installed/model.ts` 的 `deletable`/`hasUpdateOf`/`rowViewState`/`detectionTargets`/`newerVersions`，`market/model.ts` 的 `updateOutcomeOf`，`app/selectors.ts`。

## 验收

`npm run check` 与 `npm test`；`test/client/**` 守组件树、状态机与文案键，`client-css.test.mjs` 守原语双写与类名白名单。
