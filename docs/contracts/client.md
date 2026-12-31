# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典、视觉取值或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`docs/reference/host-baseline.json`、`test/client/**`
> 更新触发：改组件结构、状态机、文案键、i18n 形状、视觉取值或交互动作时同步改本文件
> 规模上限：300

## 范围

Client 边界、状态流、市场、详情、视觉、i18n。宿主见 [host-plugin-page.md](../reference/host-plugin-page.md)，后端 [backend-api.md](backend-api.md)，类型 [data-model.md](data-model.md)。

## 客户端分层与运行时

- `ClientPlugin.apply(ctx)`：注册 locale→`injectStyles()`→四槽位注入，`inject` 声明 `['slots','locale','uiWorkspace']`；`createAppRuntime()` 每 apply 建三切片 store，`dispose()` 收订阅/定时器/代际令牌；跨切片只走 `app/coordinator.ts`，页签与 `market` 子状态存 runtime store，切回保留选中与滚动位置。

## 读侧状态流

- **打开与刷新**：挂载→`actions.loading()`→`GET api/dsh-skill-panel/list`→`actions.ready(payload)`；首次失败 `actions.failed(err)`，刷新失败有缓存 `actions.refreshFailed(err)` 留 payload+toast。
- **开关**：`actions.pending(identityKey)`→`POST toggle`→`actions.commit`/`actions.fail` 回弹+`.skc_reason`；内置走 `POST provider-toggle`，软链不发请求。**市场浏览**：`market/bootstrap` 取分类与计数，`market/list` 过查询白名单，筛选变清游标与 items。

## 页面、页头与刷新

- 页头无可见状态句，结论只落 `.skc_updateDot` 与详情版本区块；按钮只放短计数 `page.refreshCount`，长句 `page.refreshChecking` 进视觉隐藏的 `.skc_progressAnnouncement[role=status]`。刷新是原子轮次：`refreshing` 覆盖「列表重读→逐版检查→400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，进行中 early return，`refreshProgress` 本轮写；`checkVersions(identity)` 唯一入口（同身份去重、更新在飞跳过），`ensureVersions` 5 分钟 TTL，`dropStaleVersions` 丢失效结论。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁 `overflow:hidden`，`.skc_scrollList`/`.skc_detailPane` 独立滚动；compact 由 `[data-skc-body]` 滚动。

## 市场页

重取保留旧列表、chips 行不叠骨架；筛选键变时 `.skc_pageBody.scrollTop = 0`；`Menu` 关闭焦点回弹补偿。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`；两视图共用 `domains/market/model.ts` 与 `MarketCard`/`InstallAction`，只切 `data-view` 与行布局；打开详情记 `market.scrollTop`，返回恢复偏移不重拉，正文 `DetailDocument` 三态。「已安装」「已是最新」为可点 `ghost/sm`；`openDetailFromMarket(row)` 原子切 `installed` 页签并清 `pluginDetail`，返回保留搜索/筛选/排序/分页与 `scrollTop`；`detailOrigin` 仅内存，compact 在 `mobileBar`、桌面 `.skc_detailBack`。

### 已安装行的图标与标题解析

`syncIcons`：`iconBatch` 选缺图条目与未问过行；单条失败 `null`、整批失败记 tried 不重试；手工装/无身份用首字母瓦片，不从目录名反推、不猜 owner；标题回落 `rowTitleOf`=`names[key]`→`row.displayName`→`row.name`。

### 添加弹窗与卸载确认

- `AddSkillDialog`：`Modal`+`spec` 输入+`role="note"`+主按钮；`idle→busy→done`（busy 输入 `readOnly`）；失败回 idle、`role="alert"` 显 `error.E_*` 并留输入；回车带 IME 组字保护。
- chevron 菜单：`add.fromPath` 开同一弹窗，`add.createWithAgent` 调 `uiWorkspace.startSession(undefined, {clearPreviousDraft:false, agentPreset:'cordis'})`；`E_ADD_AMBIGUOUS_SKILL` 用 `role="group"` 列表改写 `github:<owner>/<repo>#path:<sub>`，不自动提交；成功 `addApplied`+`load('refresh')`。
- 卸载入口只在详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真。`DeleteConfirm` 无勾选框；成功 `closeDetail()`+`load('refresh')`+`marketInstalledStale()`；失败留 `.skc_reason`，`E_STALE_PATH` 重扫。

### 索引源管理

- 来源菜单由 `bootstrap.sources` 渲染，footer 末项「管理索引源…」（`market.sources.manage`，`IconSlidersTwoOutlineRegular` 14）只开弹窗；无「全部来源」：`MARKET_DEFAULT_SOURCE='skillhub'`、`MARKET_FALLBACK_SOURCES` 无 `all`、`emptyKindOf` 恒 `'source'`。
- 选中源失效：`boot` 后若 `sourceSelectable(filters.source, data.sources)` 为假 ⇒ 切 `data.source` 并重载，`E_BAD_QUERY` 只回落一次；删源或隐藏当前源 ⇒ 顺切 `firstVisibleSourceId` 并 `boot`+`loadFirst(true)`。
- `SourcesDialog`：`Modal` 宽 `min(480px, calc(100vw - 32px))`、body `gap:12px`；顶部内置源两行（`builtins` 序，含隐藏行）配眼睛按钮 `IconEyeOutlineRegular`（可见）/`IconEyeOffOutlineRegular`（隐藏）13，`aria-label` hideNamed/showNamed、`aria-pressed={hidden}`、`aria-busy={busy==='toggle'}`，无垃圾桶，隐藏态行名 `.skc_sourceNameMuted`（`--dsw-alias-label-secondary`），只剩它可见时 disabled+`Tooltip` `errorLastVisible`。
- 下方自定义源 `rows`：`sourcesList`（`sourceRow` padding 8px 0、`border-bottom:.5px solid var(--dsw-alias-border-l2)`，`sourceMain` 列 `sourceName`+`sourceUrl`）+ 垃圾桶；表单 `sourceForm`/`sourceField`/`sourceActions`（`Input` 带 `data-modal-autofocus`、IME 组字回车不提交、`disabled={busy==='add'}`；提交 `busy==='add'` 换 `StateDot`+`aria-busy`，`remove`/`toggle` 仍 `+`）。
- `busy: 'add'|'remove'|'toggle'|null`（`marketSourcesBusy` 只收四值）：`'add'` 输入与提交禁用并换 `StateDot`，`'remove'` 垃圾桶 `aria-busy`，`'toggle'` 眼睛 `aria-busy`，余禁用；任一在途 early return。`sourcesUi` 持 `builtins`（初值 `MARKET_DEFAULT_BUILTINS`）；`addSource` 成功 `boot(row.id)`；`toggleBuiltin` 成功 `marketSourcesToggled(id,hidden,builtins,sources)`。
- `sourceError`（`role="alert"`）；`sourceNotice`（`role="note"`、`IconWarningOutlineRegular` 14、padding 10px 12px、radius `--dsw-radius-md`、底 `--dsw-alias-state-warn-tertiary`）；自定义源 `hasCategories:false` 藏 chips、只剩 `recommended`、换源清 `category`。
- `sourceNameOf` 四档（descriptor→内置→`ownerHandle`→`custom`），`src-xxxx` 永不上屏，跨源同名走 `market.conflictOccupied {source}`；已删源 `sourceKnown` 依 `sourcesLoaded`，`face='removed'` 显 `detail.sourceRemoved`。
- 类名 `skc_sourcesDialog`/`skc_sourcesDialogBody`/`skc_sourcesList` 与 `skc_source{Row,Main,Name,NameMuted,Url,Form,Field,Actions,Error,Notice}`。
- 键 `market.sources.*` 增 `hide`/`show`/`hideNamed`/`showNamed`/`builtinsLabel`/`builtinHint`/`errorLastVisible`/`errorJson{Index,Archive,Sha,TooLarge,Redirect,Timeout}`（键数见 K115）；`MarketSourceEntry.kind?`、`MarketBuiltinEntry`、`MarketSourcesData.builtins`、`MarketSourcePatchData`、`api.marketSourcePatch({id,hidden})`（`PATCH market/sources`）。

## 「我的」详情页

### 布局、Hero 与动作

`.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒+22/20 标题+14/1.7 描述，调用名可选中、**无复制入口**；动作区 `.skc_detailActions` 以 `--skc-action-height` 统一按钮高（36px，coarse 44px）、`gap:10px`，最多一个 primary，`Update > Enable`。`EnableControl` 为 `Button size="md" role="switch" aria-checked`，进行中 `StateDot ongoing`+`aria-busy`；软链行只渲染 `.skc_roTag`；更多菜单 36×36 outline+`MenuItemButton danger`。

Hero 升级按钮只在 available 且非软链渲染：`Button variant="primary" size="md"`+`IconArrowBigUpOutlineRegular size={13}`，文案与 `aria-label` 为 `detail.upgradeTo {version}`，`updating`/`busy`/`deleting` 时 disabled；标题行只渲染版本 neutral Tag（**可更新态不渲染蓝色「可更新」Tag**），`row.updateAvailable` 只作侧栏圆点 `aria-label`。

### 正文、右轨与防闪屏

左列复用 `DetailDocument`（内部滚动区摊平）；`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 用 `FailureNotice`+`useRetryNotice`。右轨 `.skc_detailRail` 不 sticky、宽 260px，≤740 切 `SegmentedTabs`；事实表含版本、来源、代码来源、安装路径、代码仓库；仓库链接仅绝对 `http`/`https`、`target="_blank" rel="noopener noreferrer"`。

- **详情缓存**：`openRow` 后 `detailCache` 为 `ready` 时**跳过 `loadDetail(row)`**（不发第二次请求、不进 `loading`）；手动刷新/更新/卸载/`retryDetail` 清缓存重读。**防闪屏**：冷开置 `showSkeleton:false`，`detailLoading(key)` 置 `true`，`DETAIL_SKELETON_DELAY_MS=150`；`LOADED_ICONS` 让同 `iconUrl` 的 `IconTile`/`MarketIcon` 首帧 `showIcon:true`。**Markdown 边界**：`MarkdownBoundary` **不挂 `key={body}`**，`componentDidUpdate` 见 `text` 变化复位 `failed`。

### 内置包详情

与技能详情共用 `.skc_detail`；Hero 画 `PluginArtworkDefault`；主列「包含的技能」`callRow`（宿主 `Switch` 独立启停）；右轨事实表包名、版本、来源=内置。

### 更新检测、版本区块与更新动作

`detectionTargets` 取 `installed` 中有上游、非软链、有版本的行按 identity 去重；刷新轮全量重查，「重新检查」强制单行。

`.skc_detailVersionCard` 头部 `.skc_detailVersionRow`：可展开为 `button[aria-expanded]`（hover `interactive-bg-hover`、展开 `bg-module-platform`、`detail.newVersionCount`/`detail.collapse`+chevron 180°），其余 `div[role=status]`；`offline`/`failed` 隐藏「重新检查」。

圆标 `.skc_detailVersionMark` 32px：`checking` neutral+`StateDot ongoing 14`；`upToDate` success+`IconCheckOutlineRegular 14`+`detail.checkedAt HH:MM`；`available` info+`IconDownloadOutlineRegular 14`+`detail.publishedAt YYYY-MM-DD`（缺则 `detail.checkedAt`）；`offline`/`failed` error+`IconCloseOutlineRegular 14`。

展开区 `.skc_detailVersionBody`：首行 neutral `detail.latestTag`（字面 `latest`，有意偏离宿主）与原样 `version.tags`；`newerVersions` 排除当前版本、≤20 行，超行 `detail.moreNewVersions`；行 outline/sm `detail.update`（`aria-label=detail.upgradeTo`）+`publishedAt`，末行已安装+`market.installed`；`.skc_detailVersionMeta` 页脚 `detail.factRegistry`「安装源」与 `detail.factCheckedAt`「检查于」`HH:MM`；≤320px 头部两列、End 第二行，≤460px 行两列。

### 更新弹窗（双入口）

`UpdateConfirm`（别名 `UpdateDialog`）为「我的」与「发现」共用，`role=dialog aria-modal`、`min(460px,100%)`、`max-height:min(800px,100%)`，按目标 `key` 重挂载，状态机 `confirm→running→done|error`：

- `confirm`：跃迁横幅 `.skc_updateVersions`（旧号 `data-old`、新号 primary）、`detail.updateSource`、`detail.updateDescription {from,to}`、`detail.updateNamespaceChanged {from,to}`，footer `market.confirmCancel`+`detail.update`；`running`：footer outline disabled `detail.updateRunning`；`ol.skc_updateSteps` 自 `['checking']` 按 SSE 帧追加（末行 `running`、前行 `done`），×/Esc/遮罩由 `running?noop:onClose` 吞掉。
- `done`：footer primary `detail.updateFinish`，成功行 `detail.updateOk {version}`+`detail.updateDoneDetail`，步骤全 `done`，控制器写回并刷新。`error`：error 行+步骤卡（补隐含步骤），footer 按 `outcome.retryable`：可重试→outline `detail.updateClose`+primary `detail.updateRetry`，否则单 primary `detail.updateClose`。

结果头 `.skc_updateOutcome` `align-items:center`；步骤键 `checking`/`removing`/`installing`/`restoring`，标签 `detail.updateStep{Checking,Removing,Installing,Restoring}`（`{to}`/`{from}`/`{to,source}`/`{from}`）。

错误码（`updateOutcomeOf`，省 `detail.` 前缀，缺口补步骤）：`E_UPDATE_RESTORED`⇒`updateRolledBack`+`updateRestoredDetail`（restoring）；`E_UPDATE_LOST`⇒`updateLost`+`updateLostDetail`（restoring）；`E_UPDATE_UNCONFIRMED`⇒`updateUnknown`+`updateUnconfirmedDetail`（installing）；`E_ALREADY_UP_TO_DATE`⇒`alreadyUpToDate`+`alreadyUpToDateDetail`（checking）。
- `E_INSTALL_IO`⇒`updateFailed`+`updateFailText`（installing）；其它⇒同前（checking）。
- 可重试：`E_UPDATE_RESTORED`、`E_INSTALL_IO`、其它。

双入口一致：`installed/controller.runUpdate` 与 `market/controller.confirmUpdate` 都调 `api.marketUpdateStream` 收 `UpdateStep[]` 回 `UpdateRunResult`；成功时 installed `installedUpdated`、market `marketInstalledVersion(...,'updated',...)`+`marketUpdated`，seat 保持 `updated`。

### 状态机与点击边界

`detail` 为 `null | {key, status, data, code, showSkeleton?}`，`detailReady`/`detailFailed` 只在 key 相等时落地；选中行消失则清空退欢迎态。侧栏 `.skc_entry` 为普通 `<button>`；市场条目 `.skc_marketCardOpen::after{inset:0}`+唯一动作位 `.skc_marketCardEnd{z-index:1}`，不用 JS 拦冒泡。

## 视觉硬不变量

视觉取值以 `host-shell/tokens.css`（`host-baseline.json` 生成）、`layout.css`、`feature.css` 与 `styles.test.mjs` 为唯一真源。

- **令牌单源**：只用 `--dsw-*` 与 `--skc-host-*`，不重定义同名 `--dsw-*`、不引宿主哈希类；`skc_` 前缀，primitive 覆盖按 `primitives.ts` 白名单双写；等宽 `--ds-font-family-code`。
- **正圆机制**：满圆（32px 圆标、20px 步骤点、6px 状态点）在 `border-radius:50%/999px` 旁成对声明 `corner-shape: round`，防宿主 `superellipse(1.5)` 压成 squircle；**颜色字面量唯二落点**：三份 CSS 与 `avatar.ts`，市场不新增色值、统一复用 `.skc_iconTile`。
- **发现页工具栏**：来源 → 搜索 → 排序 → 32px 分段视图槽 → 刷新；`.skc_marketToolbar` gap 8px、搜索 32px、`.skc_marketSelect` 无字重；视图槽 `box-sizing:border-box`，按钮 `height:100%; min-height:0; padding:0` + `--dsw-radius-sm`，图标 14×14。
- **侧栏与图标**：`.skc_entry`、`.skc_updateDot`、`.skc_roTag`、`.skc_detailDanger`；`.skc_iconTile` 48 盒 + `.5px border-l3` + radius-lg，插件位 `PluginArtworkDefault` 36；`.skc_sourceNameMuted` 用 `--dsw-alias-label-secondary`。

## 命名、i18n 与纯逻辑

- 面板内部 id、路由前缀、分区 key、CSS `skc_` 与 `--skc-*`、`data-plugin-css` 钩子均不改；文法与身份键见 [data-model.md](data-model.md)。
- `NS='dsh-skill-panel'`，`locale/{zh,en}.json` 键集一致、**单层扁平点号键**（唯一嵌套 `meta`）；`lib/**` 与 `src/client/**` 零 CJK，文案走 `t('key')`；`markdown.*` 与 `labelsOf()` 双向一致；日志与 `health` 用 ISO UTC。界面时间：`HH:MM`（upToDate）与 `YYYY-MM-DD`（available 与展开行）。
- 纯逻辑直测:`installed/model.ts` 的 `deletable`/`hasUpdateOf`/`rowViewState`/`detectionTargets`/`newerVersions`/`sourceKnown`，`market/model.ts` 的 `updateOutcomeOf`/`sourceNameOf`/`sortOptionsOf`/`sourcesErrorKeyOf`/`firstVisibleSourceId`/`canHideBuiltin`，`app/selectors.ts`。

## 验收

`npm run check` 与 `npm test`；`test/client/**` 守组件树、状态机与文案键，`client-css.test.mjs` 守原语双写与类名白名单。
