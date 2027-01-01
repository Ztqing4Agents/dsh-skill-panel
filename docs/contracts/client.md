# 前端：组件、状态与约定

> 类型：契约
> 读者：改 `src/client/**` 组件、状态机、i18n 字典、视觉取值或交互契约的人
> 真源：`src/client/**`、`locale/{zh,en}.json`、`docs/reference/host-baseline.json`、
> `test/client/**`、`test/contracts/client-css.test.mjs`
> 更新触发：改组件结构、状态机、文案键或视觉取值时同步改本文件
> 规模上限：300

## 范围

Client 边界、状态流、市场、详情、视觉、i18n。宿主见
[host-plugin-page.md](../reference/host-plugin-page.md)，后端 [backend-api.md](backend-api.md)，
类型 [data-model.md](data-model.md)，索引源 [index-sources.md](index-sources.md)；组件树、类名、文案键与
TS 成员以 `src/client/**` 与 `locale/` 为真源，本文件只写不变量与失效触发器。

## 客户端分层与运行时

`ClientPlugin.apply(ctx)`：注册 locale→`injectStyles()`→四槽位注入，`inject` 声明
`['slots','locale','uiWorkspace']`；`createAppRuntime()` 每 apply 建三切片 store，`dispose()` 收订阅/定时器/
代际令牌；跨切片只走 `app/coordinator.ts`（分层红线见 [architecture.md](architecture.md)）；页签与
`market` 子状态存 runtime store，切回保留选中与滚动位置。

## 读侧状态流

- **打开与刷新**：挂载→`actions.loading()`→`GET api/dsh-skill-panel/list`→`actions.ready(payload)`；
  首次失败 `actions.failed(err)`，刷新失败 `actions.refreshFailed(err)` 留 payload+toast。
- **开关**：`actions.pending(identityKey)`→`POST toggle`→`actions.commit`/`actions.fail` 回弹+`.skc_reason`；
  内置走 `POST provider-toggle`，软链不发请求。**市场浏览**：`bootstrap` 取分类计数，`market/list` 过
  白名单，筛选变清游标与 items。

## 页面、页头与刷新

- 页头无可见状态句，结论只落 `.skc_updateDot` 与详情版本区块；按钮只放短计数 `page.refreshCount`，
  长句 `page.refreshChecking` 进视觉隐藏的 `.skc_progressAnnouncement[role=status]`。
- 刷新是原子轮次：`refreshing` 覆盖「列表重读→逐版检查→400ms 下限」，`disabled`/`aria-busy`/图标跟整轮，
  进行中 early return；`checkVersions(identity)` 唯一入口，`ensureVersions` 5 分钟 TTL，
  `dropStaleVersions` 丢弃失效结论。
- 桌面 `.skc_pageBody[data-workspace-desktop]` 锁 `overflow:hidden`，`.skc_scrollList`/`.skc_detailPane`
  独立滚动，compact 由 `[data-skc-body]` 滚动；重取列表保留旧行、chips 不叠骨架。

## 市场页

筛选键变时 `.skc_pageBody.scrollTop = 0`；`Menu` 关闭焦点回弹补偿。

### 双视图、详情与跨页签返回

默认 `list`、可选 `grid`，偏好键 `dsh.skill-panel.market-view`；工具栏视图切换是单图标按钮，图标与
`aria-label` 指向目标态（`market.viewGrid` / `market.viewList`）；两视图共用 `domains/market/model.ts` 与
`MarketCard`/`InstallAction`，只切 `data-view` 与行布局。打开详情记 `market.scrollTop`，返回恢复偏移
不重拉，正文 `DetailDocument` 三态；「已安装」「已是最新」为可点 `ghost/sm`；`openDetailFromMarket(row)`
原子切 `installed` 页签并清 `pluginDetail`，返回保留搜索/筛选/排序/分页与 `scrollTop`。

### 已安装行的图标与标题解析

`syncIcons`：`iconBatch` 选缺图条目与未问过行；单条失败 `null`、整批失败记 tried 不重试；手工装/无身份
用首字母瓦片，不从目录名反推、不猜 owner；标题回落 `rowTitleOf`=`names[key]`→`row.displayName`→`row.name`。

### 添加弹窗与卸载确认

`AddSkillDialog`：`Modal`+`spec` 输入+`role="note"`，`idle→busy→done`（busy 输入 `readOnly`），失败回
idle、`role="alert"` 显 `error.E_*` 并留输入，回车带 IME 保护。chevron 菜单的 `add.fromPath` 开同一
弹窗、`add.createWithAgent` 调 `uiWorkspace.startSession`；`E_ADD_AMBIGUOUS_SKILL` 用 `role="group"` 列表
改写 `github:<owner>/<repo>#path:<sub>`，不自动提交；成功 `addApplied`+`load('refresh')`。卸载入口只在
详情头 `.skc_detailActions` 第二位且 `deletable(row)` 为真；`DeleteConfirm` 无勾选框，成功 `closeDetail()`
+`load('refresh')`+`marketInstalledStale()`，失败留 `.skc_reason`，`E_STALE_PATH` 重扫。

### 索引源管理

- 来源菜单由 `bootstrap.sources` 渲染，footer 末项「管理索引源…」只开弹窗；无「全部来源」：
  `MARKET_DEFAULT_SOURCE='skillhub'`、`MARKET_FALLBACK_SOURCES` 无 `all`、`emptyKindOf` 恒 `'source'`；
  增删链路见 [index-sources.md](index-sources.md)。
- 选中源失效：`boot` 后 `sourceSelectable(filters.source, data.sources)` 为假 ⇒ 切 `data.source` 并重载，
  `E_BAD_QUERY` 只回落一次；删源或隐藏当前源 ⇒ 顺切 `firstVisibleSourceId` 并重载。
- `SourcesDialog` 内置源两行（`builtins` 序，含隐藏行）配眼睛按钮（`aria-pressed={hidden}`、无垃圾桶），
  隐藏态行名走 `.skc_sourceNameMuted`，只剩它可见时按钮 disabled 并挂 `errorLastVisible` Tooltip；
  自定义源行带垃圾桶，表单输入带 `data-modal-autofocus`。
- **全部内置源都隐藏且仅剩一条自定义源时，该行删除按钮置灰（`lastVisibleCustom`）并显示
  `market.sources.errorLastVisible` 的 Tooltip**。
- `busy` 细分为 `'add' | 'remove' | 'toggle' | null`：仅 `'add'` 换 `StateDot` 且禁输入，`'remove'` 与
  `'toggle'` 仍用 `+` 且各自 `aria-busy`；任一在途 early return。
- `sourceError`（`role="alert"`）与 `sourceNotice`（`role="note"` + 警告底色）分职；自定义源
  `hasCategories:false` 藏 chips、只剩 `recommended`、换源清 `category`；`sourceNameOf` 四档
  （descriptor→内置→`ownerHandle`→`custom`），`src-xxxx` 永不上屏，跨源同名走 `market.conflictOccupied`，
  已删源 `face='removed'` 显已移除文案。
- 类名与 `market.sources.*` 键以 `src/client/**` 与 `locale/` 为真源；改结构、键名或形状时同步改
  本段与 `test/client/market-sources-dialog.test.mjs`。

## 「我的」详情页

### 布局、Hero 与动作

- `.skc_workspaceContent` 最大宽 960px；Hero 48 图标盒+22/20 标题+14/1.7 描述，调用名可选中、**无复制
  入口**；动作区 `.skc_detailActions` 以 `--skc-action-height` 统一按钮高（36px，coarse 44px）且最多一个
  primary，`Update > Enable`；软链行只渲染 `.skc_roTag`。
- `EnableControl` 用 `role="switch"`+`aria-checked`，进行中 `StateDot ongoing`+`aria-busy`；Hero 升级按钮
  只在 available 且非软链渲染，`updating`/`busy`/`deleting` 时 disabled；标题行只渲染版本 neutral Tag
  （**可更新态不渲染蓝色「可更新」Tag**），`row.updateAvailable` 只作侧栏圆点。

### 正文、右轨与防闪屏

左列复用 `DetailDocument`；`loading` 骨架 `role="status"`、空 `detail.noBody`、`error` 用
`FailureNotice`+`useRetryNotice`。右轨 `.skc_detailRail` 不 sticky、宽 260px，≤740 切 `SegmentedTabs`；
事实表含版本、来源、代码来源、安装路径与仓库，仓库链接仅绝对 `http`/`https` 带 `noopener noreferrer`。

- **详情缓存**：`openRow` 后 `detailCache` 为 `ready` 时**跳过 `loadDetail(row)`**、不发第二次请求；
  手动刷新/更新/卸载/`retryDetail` 清缓存重读。
- **防闪屏**：冷开置 `showSkeleton:false`，`detailLoading(key)` 置 `true`，`DETAIL_SKELETON_DELAY_MS=150`；
  `LOADED_ICONS` 让同 `iconUrl` 的图标瓦片首帧直出。
- **Markdown 边界**：`MarkdownBoundary` **不挂 `key={body}`**，`componentDidUpdate` 见 `text` 变复位。

### 内置包详情

与技能详情共用 `.skc_detail`，Hero 画 `PluginArtworkDefault`，主列「包含的技能」`callRow`（宿主 `Switch`
独立启停），右轨事实表包名、版本、来源=内置。

### 更新检测、版本区块与更新动作

- `detectionTargets` 取 `installed` 中有上游、非软链、有版本的行按 identity 去重；刷新轮全量重查，
  「重新检查」强制单行；卡片头部可展开项为 `button[aria-expanded]`（未展开时 `div[role=status]`），
  `offline`/`failed` 隐藏「重新检查」，圆标 32px 按五态取色与图标。
- 展开区：首行 `detail.latestTag`（字面 `latest`，有意偏离宿主）与原样 `version.tags`；`newerVersions`
  排除当前版本、≤20 行且超行给提示；行带 `publishedAt`，末行标已安装；页脚「安装源」与「检查于」`HH:MM`；
  ≤320px 与 ≤460px 两档各自折列。

### 更新弹窗（双入口）

`UpdateConfirm`（别名 `UpdateDialog`）为「我的」与「发现」共用，`role=dialog aria-modal`，按目标 `key`
重挂载，状态机 `confirm→running→done|error`。

- `confirm`：跃迁横幅 `.skc_updateVersions`（旧号 `data-old`、新号 primary）与来源/描述/命名空间三行，
  footer 取消+确认。`running`：footer outline disabled，`ol.skc_updateSteps` 自 `['checking']` 按 SSE 帧
  追加（末行 `running`、前行 `done`），×/Esc/遮罩由 `running?noop:onClose` 吞掉。
- `done`：footer primary 收尾，成功行显版本与说明，步骤全 `done`，控制器写回并刷新。`error`：error 行
  +步骤卡（补隐含步骤），footer 按 `outcome.retryable` 给「关闭」或「关闭+重试」。
- 步骤键 `checking`/`removing`/`installing`/`restoring`；错误码到文案键与补步骤的映射以
  `domains/market/model.ts` 的 `updateOutcomeOf` 为真源（`E_ALREADY_UP_TO_DATE` 不画错误行），可重试
  集合是 `E_UPDATE_RESTORED`、`E_INSTALL_IO` 与未知码。
- 双入口一致：`installed/controller.runUpdate` 与 `market/controller.confirmUpdate` 都调
  `api.marketUpdateStream` 收 `UpdateStep[]` 回 `UpdateRunResult`，成功各自写回并刷新。

### 状态机与点击边界

`detail` 为 `null | {key, status, data, code, showSkeleton?}`，`detailReady`/`detailFailed` 只在 key 相等时
落地，选中行消失则清空退欢迎态。侧栏 `.skc_entry` 为普通 `<button>`；市场条目
`.skc_marketCardOpen::after{inset:0}`+唯一动作位 `.skc_marketCardEnd{z-index:1}`，不用 JS 拦冒泡。

## 视觉硬不变量

视觉取值以 `host-shell/tokens.css`（`host-baseline.json` 生成）、`layout.css`、`feature.css` 与
`styles.test.mjs` 为唯一真源；改取值时同上四处同步。

- **令牌单源**：只用 `--dsw-*` 与 `--skc-host-*`，不重定义同名 `--dsw-*`、不引宿主哈希类；`skc_` 前缀，
  primitive 覆盖按 `primitives.ts` 白名单双写。
- **正圆机制**：满圆（32px 圆标、20px 步骤点、6px 状态点）在 `border-radius:50%/999px` 旁成对声明
  `corner-shape: round`，防宿主 `superellipse(1.5)` 压成 squircle；**颜色字面量唯二落点**：三份 CSS 与
  `avatar.ts`，市场不新增色值。
- **发现页工具栏**：来源 → 搜索 → 排序 → 视图切换 → 刷新；`.skc_marketToolbar` gap 8px、搜索 32px、
  `.skc_marketSelect` 无字重；视图切换复用宿主 `Button ghost/sm` 单图标目标态切换，无自定义槽样式。
- **侧栏与图标**：`.skc_entry`、`.skc_updateDot`（6×6）、`.skc_roTag`、`.skc_detailDanger`；`.skc_iconTile`
  48 盒 + `.5px border-l3` + radius-lg，插件位 `PluginArtworkDefault` 36；`.skc_sourceNameMuted` 用
  `--dsw-alias-label-secondary`；首帧复用见 `LOADED_ICONS`。

## 命名、i18n 与纯逻辑

- 面板内部 id、路由前缀、分区 key、CSS `skc_` 与 `--skc-*`、`data-plugin-css` 钩子均不改；文法与身份键见
  [data-model.md](data-model.md)。
- `NS='dsh-skill-panel'`，`locale/{zh,en}.json` 键集一致、**单层扁平点号键**（唯一嵌套 `meta`）；
  `lib/**` 与 `src/client/**` 零 CJK，文案走 `t('key')`；`markdown.*` 与 `labelsOf()` 双向一致；日志与
  `health` 用 ISO UTC；界面时间 `HH:MM` 与 `YYYY-MM-DD`。
- 纯逻辑直测与成员清单都以导出为真源（`installed/model.ts`、`market/model.ts`、`app/selectors.ts`）；
  增删导出、改键或改 `skc_` 类名时同步改本契约与 `test/client/**`。

## 验收

`npm run check` 与 `npm test`；`test/client/**` 守组件树、状态机与文案键，`client-css.test.mjs` 守原语
双写与类名白名单。
