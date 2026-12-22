# 前端组件、状态与命名约定

> 类型：契约
> 读者：改 `src/client/**`、`locale/*.json` 的人
> 真源：`src/client/**` 与 `locale/{zh,en}.json`；页面刻度的取值在 `docs/contracts/visual.md` 与 `docs/contracts/visual-row.md`
> 更新触发：改组件结构、状态机、文案键、命名约定、i18n 形状或前端纯逻辑（§3.2.5）时，同步改 §3.2.5 / §3.5 / §3.6 / §3.9 / §3.10 / §8.2–§8.5
> 规模上限：300

编号 §3.5 / §3.6 / §8.2–§8.5 保持原值（原件见 `git show a8141eb:docs/system_design.md`）；2026-11-29 收进原 `docs/contracts/client.md` §3.2.5（`model.js` / `header-scroll.js` 的纯函数契约），编号不变。

## 范围

前端半部的组件与状态：座位与页面状态机（§3.5）、视觉契约的边界（§3.6）、市场页状态机与组件树（§3.9）、已安装详情页指针（§3.10）、命名与 i18n（§8.2–§8.5），以及前端纯逻辑 `model.js` / `header-scroll.js`（§3.2.5）；`src/client/selectors.js` 的 `selectSkillsView` 与 `src/client/hooks.js` 的 `useStoreSelector` 让已安装页面只订阅已安装侧字段（`IconSync` 为 headless 子组件），`identityTranslate` 收在 `model.js` 一份。

不覆盖：px 与类名的取值（`docs/contracts/visual.md`、`docs/contracts/visual-row.md`）、市场刻度（`docs/contracts/market.md` 附录 F）、详情页全文（`docs/contracts/installed-detail.md`）。

## 条款

### 3.5 Client 组件与状态契约

```
ClientPlugin.apply(ctx)
  ├─ ctx.effect(() => ctx.locale.register(NS, { zh, en }))          // 字典来自 locale/*.json（构建期内联）
  ├─ injectStyles()                                                // <style data-plugin-css="dsh-skill-panel/client.css">
  ├─ slots.inject('sidebar.panellist', …)  → SkillsPanelIcon
  ├─ slots.inject('main', …)               → SkillsPage（inject: {store, api, uiWorkspace}——用它的 `startSession` 开**创造模式草稿**，见 §3.9.7）
  └─ slots.inject('shell.overlay', …)      → ToastHost（inject: {store}）  // 离开页面仍可见（P0-12）
```

状态机（`PageState.status`）：`idle → loading → ready | error`；**详情的打开也先取正文**：点行后最多等 150 ms，数据到手就带着文本进详情（首帧即终态，避免占位→正文的二次布局），超时才进 `loading` 态；`openRow` 以 `detailSeqRef` 序号守卫（开新行/关闭详情/切页签/打开插件页/刷新/卸载/卸载组件均推进），旧请求迟到不覆盖新详情；`error` 且已有 `payload` ⇒ 保留 `payload` 并把 `notice` 置成刷新失败 toast；`rows` 是 `Map<identityKey, {pending:boolean, reason:string|null}>`，**不做乐观 UI**：`pending` 期间开关 `disabled` + `StateDot ongoing`，成功才写 `payload` 里的 `enabled`，失败写 `reason` 并保持旧值。

`main` 槽注册带 `locale: NS` ⇒ 页面组件从框架拿到 `t`（宿主同款；依据 `EX/dsh-client-ui-plugin-manager/lib/client.js` 的 `function PluginManagerPage(props){ const { t, ensure, renderSlot, resolveText } = props; … }` 与其 `main` 注册里的 `locale: NS`）。

页签状态放**模块级 store**（不是 `localStorage`）：满足 P0-3「离开页面再回来保持所选页签」，且与宿主一致（宿主用 `main` 注册的 `store` 选项保存视图状态，页面卸载后重建仍能恢复）；`market` 子状态同理（见 §3.9.1），它和 `tab` 一样跨页签存活，**离开市场页签不会销毁已加载的页、筛选与滚动位置**。

**滚动偏移的不变式（两种，别当成一回事）**：**进详情再返回**⇒恢复原偏移（打开详情时记 `scrollTop`，返回逐项还原且不重拉，见 §3.9.1 与 §3.9.5）；**切页签不恢复**⇒离开「已安装」页签再回来会复位（列表页、插件页与两个滚动偏移全清，从列表顶重新开始），这是刻意的「一次页签访问＝一次独立读取」。两条都是既有行为，不是待办，也不许为「看起来更连贯」而对齐成一种。

### 3.6 视觉契约

完整、可直接抄进代码的样式表见 **`docs/contracts/visual.md`**：类名↔宿主规则的映射逐条写在它的规则注释里（`[PM-CSS] .page`、`[PM-CSS] .cards / .card / …`、`SHELL` 这几类记号），本文不另存一份副本。
页骨架的 `skc_` 前缀与「不引第二套样式系统」见 `AGENTS.md` 硬约束 4。

`.skc_cardIcon` 的**容器是宿主 `.cardIcon` 原样式**（`.5px` `border-l3` 描边、`radius-lg` 圆角、48 内容盒、不写 `box-sizing`），不随头像需求改动（内置插件块共用这一颗 48 内容盒）；变化都在内容层：宿主画通用技能图标，本面板的**技能位**画首字母、**插件位**（列表块与插件页头）画宿主那张默认插件图形 `PluginArtworkDefault`，**两处同图同尺寸**（框内 36；两处框同为 48 内容盒，渲染 50 / 49 按基线 DPR），刻度见 visual.md A.9（第三态见 §3.9.2 第 7 条）。
颜色不是样式表常量，而是 `avatar.js` 的 6 组色板（对齐 skillhub.cn 的 accent 10% 底 + 实色字，字母对比度约 2–3:1 是刻意取舍）经 `row.jsx` 以 `--skc-avatar-bg` / `--skc-avatar-ink` 行内传入（刻度见 `docs/contracts/visual-row.md` A.5）；`background-clip: padding-box` 保证粉彩底不盖住半透明描边。骨架复用同一个类，由 `.skc_skeletonIcon` 自己再写灰色底，加载态不出现彩色块、也不出现字母。

### 3.9 市场页组件与状态

「技能市场」是同一个全局页的第二个页签：仍是 `main` 槽里的 `SkillsPage`，**不新增座位、不新增 `ctx.*` 服务**（`inject` 见 `AGENTS.md` 硬约束 11）；安装成功的提示复用既有 `shell.overlay`。样式与取值来源见 `docs/contracts/market.md` 附录 F。

#### 3.9.1 状态机

`PageState.market` 与 `tab` 一样放在模块级 store 里，因此**离开市场页签再回来，已加载的页、筛选、排序、详情状态与滚动位置都还在**（页签离开不销毁任何东西）。

```text
market = {
  boot: 'idle'|'loading'|'ready',                 // bootstrap；失败也进 ready，不是 error
  sources / categories / categoriesOk,            // 失败时 sources 回落内置双源、categoriesOk=false
  total / countsOk,                               // 分类 chip 的数量：'全部' 用 total，各分类用 categories[].count
  locale,                                         // 宿主 active locale（`ctx.locale.getLocale().active`）；chips 与分类名的取槽依据，见下第 6 条
  filters: {source, category, sort},              // source 是 **scope**：'all'（默认）|'skillhub'|'clawhub'；sort 四值
  bootScope / categoriesLoading,                  // 这份 categories+counts 属于哪个 scope；切 scope 只补一次 bootstrap（卡片与 chips 都不动，旧数字就地换新）
  keyword / input,                                // 已提交关键词 / 输入框现值（防抖在组件里，store 不持定时器）
  items / pages,                                  // 已合并去重后的列表、已加载页数（返回详情后要恢复）
  cursors / exhausted,                            // 每源自己的不透明游标与「已耗尽」
  page: {status, code, message},                  // idle | loading | more | done | error（尾部）；loading 同时表示「重取第一页」与「追加下一页」，用 pages 区分
  listStatus: 'idle'|'loading'|'ready'|'error',   // 整页态
  snapshots / stale,                              // 按查询键（`marketQueryKeyOf`＝`source|category|sort|keyword`）存的上次结果（LRU ≤8、跨 scope 保留）与陈旧标记 `{code,message}`
  detail: null | {id, item, status, data, code},  // 内嵌详情三态
  installed / claims / installedReady,            // 安装台账 × item.id，外加 Host 判好的认领表 × `${source}:${slug}`（`claimKeyOf`）；只读一次
  installs: {[id]: {state, mode?, reason?, path?, version?, seq?}},   // 确认（`mode` 说画安装还是更新弹窗）/安装中/更新中/已安装/失败
  icons / iconsTried,                             // 图标缓存 {[key]: url} 与「本会话已问过」{[key]: true}；两个消费者共用（市场条目 + 已装行的 upstream）
  names,                                          // 上游标题缓存 {[key]: title}；与 icons 同键空间、同生命周期
  installedDirty,                                 // 已安装页签标脏
  scrollTop,                                      // 进详情前记下，返回时恢复
}
```

转移（触发 → 结果）：

| 触发 | 结果 | 副作用 |
| --- | --- | --- |
| 首次进入市场页签 | `boot=loading`，并发发 `bootstrap` + `installed` + 第一页（默认 scope「所有来源」） | 骨架（分类条也是占位） |
| `bootstrap` 成功 | `boot=ready` | 填 `sources/categories`；`categoriesOk=false` 时分类行换成一句说明 |
| `bootstrap` 失败 | `boot=ready`（**不是 error**） | `sources` 回落内置三 scope，列表照打，分类行换成一句说明 |
| 关键词变化 | 250ms 防抖后提交；**IME 组字期间先攒着，组字结束才提交**（否则中文用户会被半成品过滤） | 请求中**保留旧 items**（`aria-busy`），不换骨架；工具栏不动；尾部也不插占位卡（`pages` 已归零，那是首屏重取不是追加）；**提交那一刻 `scrollTop` 写 0**（见下条落点） |
| ~~页头「刷新」（市场页签）~~ **已删除** | 市场页签不渲染页头工具条（见 §3.5 的组件树），且 `marketReload()` 这个 action 已按用户裁决**一并删除**（零调用方不留，见 `docs/contracts/decisions.md` 附录 S-16）：**市场重取只由面板自身的 effect（切回页签 / 搜索 / 筛选变化）与整页错误态的「重试」驱动**；相邻几行「保留 `items` 与图标、只清分页与详情」的口径与 `clearedPaging`/`pages=0` 语义不变，只是现在挂在这些 driver 上。**市场重取只有四条路**：①切回页签的面板 effect ②搜索落定（`marketCommitKeyword`）③筛选变化（`marketSetFilter`）④整页错误态的「重试」——没有第五条，也没有页头刷新 | —— |
| 回车（非组字）/ 点 × / 清空输入 | 立刻提交，不经防抖（× 与回车都取消在飞的防抖） | × 在**框内**（`.skc_marketSearchField` 里绝对定位），同时清 `input` 与 `keyword` 并把焦点送回输入框；不动 scope 与分类 |
| 切 scope / 分类 / 排序 | 清 `pages/cursors/exhausted`、关详情；**`items` 保留**（旧卡直出，`clearedPaging` 按「有 items 就 ready」给 `listStatus`）；`bootScope !== filters.source` 时补一次 `bootstrap?source=`（带 token 守卫，旧响应不覆盖新数字） | 值没变时不重拉；重取期间不换骨架，答案落地时整表替换（`loadFirst` 不带 `existing`，旧卡不会串进新查询）；切 scope 时 chips 行留着旧数字就地换新，**只有还没有 chips 行时才画 chips 骨架**；落点见下一条 |
| 落点：`source`/`category`/`sort`/`keyword` 任一真的变化 | —— | 面板的 paint effect（`useLayoutEffect`；字符串渲染时降级成 `useEffect`）瞬时把**面板自己那个滚动容器**的 `scrollTop` 写 **0**，不做平滑滚动、不等浏览器夹取：跳变是那一帧的初始状态，不是动画。三条筛选与搜索的落点因此由我们决定、与答案长短无关（真机四条路径都落在 0，且换表那一帧 `scrollTop` 就已经是 0）。刷新**不在**这条里（保留原位置）；翻页、加载态、详情往返也不在（键没变）。落地后首卡在吸顶页头之下 150px，不会被压住 |
| 关掉来源 / 排序菜单 | —— | 选的是**同一个值**时滚动位置不变。宿主的 `Menu` 关闭时把焦点还给锚点，焦点落在吸顶栏上会让 `.skc_pageBody` 滚回 0（实测 300 → 0，关闭后约 12 ms）；`.skc_marketFilters` 在关闭后把这个 0 写回原偏移（见 `decisions.md` 附录 P-3）。选的是**不同的值**时补偿自动解除，落点交给上一条的 paint effect（顶） |
| 一页返回 | `listStatus=ready`，`page` 进 `more` 或 `done` | 列表 = 已有项 + 这一页按序拼接（`mergeBatches` 仍接受多源数组，但市场一次只看一个源，只喂一项）；不跨源重排 |
| 请求失败（本查询没有可回填的快照：从未成功，或上次成功是空列表） | `listStatus=error` | 整页错误态 + 重试；**不出空态**（空 ≠ 失败）。单源没有「部分源失败」这种中间态 |
| 请求失败（本查询有上次的**非空**结果） | `listStatus=ready` + `stale={code,message}` | 上次结果回填（`items`/`pages`/`cursors`/`exhausted`）、尾部回 `idle`；屏上只加一条陈旧行（容器 `.skc_marketFailure` + `data-skc-market-stale`，文案 `page.refreshError` + `market.retry`），表示**下面这份是上次的结果**；**不**出整页错误态、**不**出尾部「加载失败，点此重试」（那条专属追加失败）。点重试＝第一页请求，成功后 `stale=null` |
| 追加返回 | `page` 进 `more` 或 `done` | 当前源 `cursor !== null` 才追加；`items` 追加去重，不重排已有项 |
| 追加失败 | `page=error` | 底部「加载失败，点此重试」，items 不动 |
| 触底（距底 200px）或本页没填满视口 | `page=loading` | 同时最多一次（组件内 `useRef` 闸）；**短页不算结束**，判据只有 `next === null` |
| 打开详情 | `detail={status:'loading'}` | 先记 `scrollTop`；items 与 pages 原地不动 |
| 返回市场 | `detail=null` | 恢复 `scrollTop`，不重拉 |
| 点安装 | `installs[id].state='confirm'` | 只有确认弹窗，不发请求 |
| 确认 / 成功 / 失败 | `installing` → `installed` 或 `failed` | 成功：toast + `installedDirty=true` + `installed[id]`；失败：行内原因 + 「重试」 |
| 点更新（台账命中且版本不等） | `installs[id]={state:'confirm', mode:'update'}` | 只开更新弹窗（`UpdateConfirm`：标题 `detail.updateTitle`、正文 `detail.updateBody`、主按钮 `detail.update`、次按钮 `market.confirmCancel`；事实表给来源 / `{from} → {to}`（未知取 `market.factUnknown`）/ 台账目录），不发请求 |
| 确认更新 / 成功 / 失败 | `updating` → `installed` 或 `failed` | 成功后**先**写回卡上的版本（`marketInstalledVersion`）**再** `updateApplied`（复用 `update-ok` toast 并记 `checks`，不记则已安装页头会短暂报「可更新」）；`E_ALREADY_UP_TO_DATE` 无文案、转「已是最新版本」，**同样落 `checks`**（`checkLanded`，不弹 toast、不动磁盘——这个码本身就是服务端比过 `row.version === version` 的权威确认）；`E_UPDATE_RESTORED`/`E_UPDATE_LOST`/`E_UPDATE_UNCONFIRMED` 各一句结论句；六个码之后补一次 `loadInstalled()` |
| 切到已安装页签且 `installedDirty` | 重拉 `list` 一次并清脏 | 用户不必手按刷新 |

两条闸：`installs[id].state === 'installing'`/`'updating'` 时按钮 `disabled`，且两个 start 共用同一道闸（座位在途 ⇒ 直接返回，不换座位），因此连点只发一次请求、两个动作不会互相改写座位。

**卡面七态（`installViewOf`，纯函数）**：台账命中需三条同时成立——`installed[id]` 存在（`id = source:owner:slug`）或 `claims[claimKeyOf(item)]` 命中（上游改过命名空间时 Host 认领的那条）、`exists !== false`、`skillFile` 非空；缺一即「安装」。命中后按「哪一侧知道版本」分三支：**卡上无版本号 ⇒ `installed`**（disabled + `market.installedTitle` 给台账目录，**不发请求**——`parseUpdateBody` 的 version 白名单不收空串，一条注定 `400 E_BAD_QUERY` 的请求不该接在按钮上，也不猜一个版本顶上去）；两侧皆非空且**逐字相等** ⇒ `latest`（「已是最新版本」disabled，零请求零弹窗）；其余（卡上有版本而台账没有，或两侧皆有且不等）⇒ `update`，台账缺版本时弹窗的 `{from}` 写 `market.factUnknown`。在途两态（`installing`/`updating`）与失败态由运行时座位覆盖。版本只比相等不排序，降级不拦——方向由弹窗的 `{from} → {to}` 呈现，权威仍在服务端 P1/P6。

**落地归属按「发请求那一刻的查询」定，不按落地那一刻的当前查询**：三条落地 action（`marketListFailed`/`marketPageAppended`/`marketPageFailed`）收到的 `key` 是面板发请求时捕获的 `marketQueryKeyOf`，快照就写在它下面；`key` 与当前查询不等 ⇒ **整条丢弃**（不换 `items`、不写快照、不写游标、**不动 `stale`**），因为那是读者已经离开的那份列表。第一页另有一道令牌（`firstToken`，写法同 `boot` 的 `bootToken`）：同键的旧答案迟到时直接丢弃，不覆盖新答案。没有这条，「搜 a → 请求在飞 → 改成 b → a 的答案落地」会把 a 的结果写进 b 的快照，b 随后失败时就变成「打着陈旧标记、显示的却是 a 的结果」。

#### 3.9.2 组件树与文件

```text
SkillsPage (page.jsx：页头 + 两个页签)
├─ toolbar：**整行只在「已安装」页签渲染**（宿主那一行是 `hidden={!onInstalled}`，整行不带条件、不按按钮分叉）＝状态位（宿主 `.updatesNote` 同位，一句更新提示）｜刷新（详情打开时 = 关详情 + 重拉）｜`＋ 添加技能 ⌄`（可用：主按钮直接开弹窗，chevron 开两项菜单「安装第三方技能」/「让 Agent 创建技能」（见 §3.9.7）——**菜单是浮层，不属于「整区可点」**，与刷新/面包屑同级）。「技能市场」页签**没有这一行**：它自己的工具栏是搜索 / 范围 / 排序 / 分类，重取由面板自己的 effect 与整页错误态的「重试」驱动
├─ tabPanel(installed)：**内置分区每个插件包折成一个块**（标题写包名，provider id 只做开关身份；**离开本页签再回来会复位**：详情/插件页/两个滚动偏移全清，页签内部返回仍还原偏移） PluginBlock (row.jsx，`data-skc-plugin=<provider>`，无开关) → 点块进 PluginDetail (plugin-detail.jsx：面包屑 + provider 头 + 包含的技能（每行 SkillRow 带开关）+ 来源=内置)；其余分区仍是 SkillRow；技能详情 InstalledDetail (installed-detail.jsx)：面包屑 + 头 + 标题组 + 正文盒 + 调用名 + 版本 + 来源 + 仓库
└─ tabPanel(market) → MarketPanel (market-panel.jsx)
    ├─ MarketFilters (market-filters.jsx)：Input(250ms 防抖，× 在框内) / Menu(来源 = 所有来源｜SkillHub｜ClawHub) / Menu(排序) —— **工具栏恒三个子元素** / Pill(分类 chips + 数量)
    ├─ 首屏骨架｜整页错误态（当前 scope 失败）｜空态
    ├─ ul.skc_marketGrid → MarketCard (market-card.jsx) × N（**头部 = 48 头像 + 标题行（标题 + 来源图）/ 作者行 + 动作位**；正文 = 描述 3 行 / 标签 chips / 三段 `评分·下载·收藏`；动作位只有一个座位（安装｜更新｜安装中…｜正在更新…｜已安装｜已是最新版本｜失败重试，七态见 §3.9.1）；**追加下一页时**尾部 3 张骨架；头像位是 MarketIcon → tileElement）
    ├─ ul 之后：加载更多一行（`skc_marketLoadMore` = 圆点 + `market.loadingMore`，**视觉件 `aria-hidden`**，只在「已有卡片 + 正在追加」时出现；播报仍由上面那条 sr-only `role="status"` 负责）
    ├─ MarketDetail (market-detail.jsx)：面包屑 + 头（同一个动作位）+ 事实表 + 概览 + 文件
    └─ MarketConfirm (market-confirm.jsx)：Modal（width:min(480px,100vw - 32px)）——安装确认；更新确认复用同文件的 `UpdateConfirm`（已安装详情页那个，零新增组件）
SkillDialogs (skill-dialogs.jsx)：`AddSkillDialog`（已安装页签工具栏打开的输入弹窗，三态见 §3.9.7）/ `DeleteConfirm`（详情页头的卸载确认，一行路径事实 + 取消/卸载）
MarketSkeleton / MarketTailSkeleton (market-skeleton.jsx)
icon-tile.jsx：IconTile / tileElement / useIconState（共用视觉单元）；plugin-detail.jsx：PluginDetail（内置 provider 页，第二级详情）
markdown.jsx：MarkdownBoundary / MarkdownBlock（市场详情与已安装详情共用同一段正文渲染与同一条兜底；换 `text`（切技能/切页签）时边界随 `text` 复位，前一段的失败不传染给后一段）
```

八条结构约束：

1. **整卡可点只有一个手段**：标题按钮 `.skc_marketCardOpen::after{inset:0}` 铺满整卡，**唯一的动作位**用显式层级浮在上面——安装位 `.skc_marketCardEnd{z-index:1}`（坐在头部右侧）；卡片里只有这一个动作位，其余区域（含**标签行**与三段数字）都落在点击层上、点的都是「进详情」。不做 `<a href>`、不加第二个可点区域、不用 JS 拦冒泡代替层级。**「已安装」的行用同一条手段**：标题按钮 `.skc_cardOpen::after{inset:0}` 铺满整行、开关位 `.skc_cardEnd{z-index:1}` 浮起，软链行的 `roTag` 不浮起、不可点；两处都不许出现「看着能点、点了没反应」。
2. **两种详情替换范围不同，是刻意的**：市场详情就地替换网格（页头保留）；**已安装详情替换整页页头 + 列表**（标题/介绍/计数/刷新/添加技能/页签全部不可见，详情从面包屑开始，顶端只留一条拖窗口的空条），与宿主的插件详情同构。两者返回都不重拉任何东西。
3. 详情正文用宿主 primitives 的 `MarkdownText` 渲染（与对话里的第三方 markdown 同一个渲染器，不自造 sanitizer）；渲染抛错或正文为空时回落纯文本 + `market.detailNoOverview`。
4. 组件只读 props（`store/api/t`）写 `store.actions`，不直接 `fetch`；只有滚动位置恢复与触底预取读 DOM，且都在 `useEffect` 里（字符串渲染不触发）。
5. **一次只问一个 scope**：来源菜单是 `所有来源`（默认）/`SkillHub`/`ClawHub` 三项——`all` 上游就是一次不带 `source` 的请求，所以仍不存在「两源同屏」「部分源失败提示条」，当前 scope 失败即整页错误态（可重试）。分类行三个 scope 都渲染（同一张 12 类表，计数按 scope 各算），menu 选项与计数来自 `bootScope` 那一份；`all` 下不判「这个来源暂时没有技能」。
6. **分类 chip 带数量、名字按语言取槽**：`全部` 用 `bootstrap.total`，各分类用 `categories[].count`；`count` 为 `null` 时数字位整段不渲染（不写 0、不写破折号），`countsOk:false` 时所有数字位都不出现。格式是 `countText(value, locale)` → `Intl.NumberFormat(<locale>, {notation:'compact'})`，`locale` 就是上面那个宿主 active locale（空串/缺省退回运行时默认，`try/catch` 兜底成原数字）：同一份数字中文写 `254万`、英文写 `2.5M`。卡片三段里的两格计数用同一条规则（`statSegments(item, locale)`），**评分格不走 Intl**——`ratingTextOf` 的 `toFixed(1)` 恒给点号（德语/法语会写成 `4,6`，理由写在 `market-model.js` 的注释里）。样式见 §8.5。**名字**走 `categoryLabelOf()`（`market-model.js`，与详情事实表同一函数）：`bootstrap` 的 `categories[]` 两列都下发（`name` / `nameEn`，上游 13 条全带真英文名），`locale` 是 `en`（含 `en-GB` 这类区域写法）时按 `nameEn → name → key` 取，其余语言按 `name → nameEn → key` 取——**英文界面显示英文是本站有意偏离站点**（站点只读 `name`），口径与理由见 `docs/contracts/market.md` §7.4 ⑤。`locale` 由 `apply` 写进 store（`marketLocale`）：挂载时读一次 `ctx.locale.getLocale().active`、再用 `ctx.locale.subscribe` 跟随切换，**不许新增 `inject` 项**（`locale` 早已声明），也不许只在挂载时读一次——面板跨页签存活，那样会一直停在旧语言。
7. **头像三种取值：技能位两态，插件位第三态**（卡片、详情头、确认弹窗共用一个 `MarketIcon`）：**瓦片任何时候都不空**——URL 有值但还没 `onload` 时画字母 + 一张 `display:none` + `loading="eager"` 的探测图（同 `src`/同 `referrerPolicy`），图片只在 `onload` 之后才换成可见的 `<img class="skc_marketIconImg">`；探测图与可见图同一个 URL，浏览器只发一次请求（实测 `display:none` 的 eager 图会加载并触发 `onload`，`loading="lazy"` 的不会）。取值顺序 **`item.iconUrl` → `market.icons[marketKeyOf(item)]` → `null`**（`iconUrlOf()`，纯函数），拿到非空字符串就画图（`<img>` + `skc_marketIconImg`、`alt=""`、`loading="lazy"`、`referrerPolicy="no-referrer"`），否则画首字母；**图片 `onError` 也回落首字母**，任何情况下都不留空白方块。
   **插件位是第三种取值**（只两个地方：已安装列表的内置插件块 `PluginBlock`、内置插件页头 `detailTop`）：这里的 subject 是「包」而不是「技能」，所以 `pluginIcon` 为 `null` **或**图片 `onError` 都画宿主那张默认插件图形（primitives 的 `PluginArtworkDefault`，`size={36}`；两处同图同尺寸，都是宿主卡片 / 详情头那一档）而不是首字母；探测期间仍画字母占位（「瓦片不空」在插件位同样成立），`onload` 后换成图片（列表块与页头都是 48 内容盒框内 36）。行高因此是 50 + 8×2 = **66**（基线 DPR 1；基线 DPR 2 下 65 = 49 + 8×2），与技能行逐字相同（2026-11-28 真机实测 head 66 / 65、padding 8，刻度见 `docs/contracts/visual.md` A.9）。插件位画图或画默认图形时**不挂粉彩底**（`tileElement` 只在画字母那一帧写 `--skc-avatar-*`），因为宿主那张框是透明的；技能行、市场卡、安装确认弹窗、插件页里的技能行（`callIcon`）全部逐字不变。
   ClawHub 的图标是**后到的**：列表先给 `iconUrl:null`，页面渲染完成后由 `market/icons` 批量补齐，所以同一张卡会先字母、后换图。
8. **图标补齐不阻塞渲染**：`market/list` 回来后先画卡片，再由面板 effect 把「ClawHub + 无图标 + 本会话没问过」的条目打包（≤24）调 `market/icons`；**同一 id 只问一次**（`iconsTried` 同时记正负结果），请求失败静默保持字母；切来源 / 搜索 / 页头刷新都**不清**已拿到的图标（缓存按身份键，重问同一个身份不会得到不同答案；清掉只会让卡片先回退成字母再换图，还会多打一轮 `market/icons`）。技能位与市场位的图片是 `.skc_cardIcon` 的 flex 子项、只填满内容盒（插件位按第 7 条跑 36），所以宿主那条 `.5px` 描边始终压在图片之上；头像盒既有声明（48×48 / `border .5px` / `radius-lg` / `background-clip: padding-box` / 粉彩底）一字不改。

#### 3.9.3 store action（`src/client/state.js`）

| action | 入参 | 做什么 |
| --- | --- | --- |
| `marketBootLoading()` | —— | `boot='loading'` |
| `marketBootReady({sources,categories,categoriesOk,total,countsOk})` | bootstrap data | 填这几件（`total`/`countsOk` 供 chip 数量位） |
| `marketBootFallback(sources)` | 描述符数组 | `boot='ready'`、`categoriesOk=false`、`countsOk=false`（失败不是错误态） |
| `marketLocale(id)` | locale id | 写 `locale`（chips 与分类名的取槽依据）；值没变就什么都不做 |
| `marketSetInput(text)` | string | 只改 `input` |
| `marketCommitKeyword(text)` | string | `keyword=input=text`，清分页；**保留 items** |
| `marketSetFilter({source?,category?,sort?})` | 部分 filters | 合并 + 清分页 + 关详情；**`items` 保留**（重取期间卡片留在屏上，`clearedPaging` 给出 `listStatus`）；切 scope 时 `categoriesLoading=true`；值没变就什么都不做 |
| `marketListLoading()` / `marketListFailed({key,code,message})` | —— / 错误 + 发请求时的查询键 | 整页态：前者进 `loading`（`stale !== null` 时把 `pages` 归 0——重取的是第一页，尾部不许当追加）；后者**本查询有快照 ⇒ 回填 `items`/`pages`/`cursors`/`exhausted` + `stale` + `listStatus:'ready'`**，无快照才清空进 `error`；`key` 与当前查询不等 ⇒ 丢弃（读者已离开那次查询，新列表没有理由背它的错） |
| `marketInstallStart(id)` / `marketUpdateStart(id)` | id | 座位进 `installing` / `updating`；**两侧同一个闸**：座位已在途（`installing` 或 `updating`）⇒ 直接返回，不 `seq += 1`、不换座位——连点只发一次，且「安装」点不到「正在更新」的座位上（两张卡共用一个动作位，「一次只做一件事」在两侧同语义）。`marketInstallConfirm` 读同一道闸，在途时不开弹窗 |
| `marketUpdateFail(id,reason)` | 本地化原因 | `failed` + `mode:'update'`（重试回到更新弹窗，不再走「安装」） |
| `marketInstalledVersion(id,version,runtime='installed',claimKey='')` | 新版本 + 座位 + 认领键 | 静默把台账 `installed[id].version` 写成新版本并置 `installedDirty`；`runtime='installed'` 时卡面落「已安装」，传 `null` 则不留座位（`E_ALREADY_UP_TO_DATE` 用）；`claimKey` 是记录来自 `claims` 时的键——记录搬到精确键、别名删掉，否则卡片下次还读旧版本 |
| `marketPageStart()` | —— | `page.status='loading'`（追加用，不清 items） |
| `marketPageAppended({pages,merged,key})` | `pages:[{sourceId,page,items}]`、合并结果、发请求时的查询键 | 写该源 cursor/exhausted、`items=merged`、`pages+1`、尾部进 `more` 或 `done`、按 **`key`** 写快照并清 `stale`；`key` 与当前查询不等 ⇒ 整条丢弃（见 §3.9.1 的落地归属） |
| `marketPageFailed({code,message,key})` | 错误 + 发请求时的查询键 | `page.status='error'`，items 不动；`key` 与当前查询不等 ⇒ 丢弃（不给新查询画尾行） |
| `marketInstalledLoaded(map,claims)` | `{[id]:{…}}` 与 `{[slugKey]:{…,owner,identity}}` | 填 `installed` + `claims` + `installedReady=true`（`skillFile` 是 #16 要的那个 `SKILL.md`，见 `market-routes.md` §3.7.1 #8；`claims` 缺省读作空表） |
| `marketDetailOpen(item)` | MarketItem | `detail={id,item,status:'loading'}` |
| `marketDetailReady(data)` / `marketDetailFailed({code,message})` / `marketDetailClose()` | MarketDetail / 错误 / —— | 详情三态与关闭 |
| `marketInstallConfirm(id,mode)` / `marketInstallCancel(id)` | id + `'install'\|'update'` | 确认弹窗开关（**不发请求**）；`mode` 只说画哪个弹窗（安装确认 / 更新确认），两个在途状态都挡住重复点击 |
| `marketInstallOk(id,{name,path,version})` | —— | `installed` + `installed[id]` + `installedDirty` + 推 `notice{kind:'install-ok', name, path, seq}`；这一行台账的 `skillFile` 是 **`null`（未知）**——`SKILL.md` 这一层由 Host 拼、客户端不拼，卡面靠运行时座位说「已安装」，下一次 `market/installed` 才带真值 |
| `marketInstallFail(id, reason)` | 本地化原因 | `state='failed'` + `reason` |
| `marketNamesSeeded(names)` | `{[id]: title}` | 只合并进 `names`（空值忽略、已有键不覆盖），**不写 `iconsTried`**：列表里的 `displayName` 是已知答案 |
| `marketNamesReady(names)` | `{[id]: title\|null}` | 批量端点回填：非空才写（覆盖同名种子），`null` 忽略——名字缺失不影响图标 |
| `marketIconsSeeded(icons)` | `{[id]: url}` | 只合并进 `icons`（已有键不覆盖），**不写 `iconsTried`**：列表内联的图标是已知答案，不是一次上游提问 |
| `marketIconsReady(icons)` | `{[id]: url|null}` | 合并进 `icons`（非空才存），每个 id 记进 `iconsTried`（**null 也记**，负结果同样只问一次） |
| `marketIconsAttempted(ids)` | `string[]` | 批次整体失败：只记 `iconsTried`、不写 `icons`，静默保持字母 |
| `marketSetScroll(top)` / `marketClearInstalledDirty()` | number / —— | 记滚动位置 / 清脏 |
| `marketInstalledStale()` | —— | `installedReady=false`（**不动 `installed` 那份映射**）：下次进市场页签重读 `market/installed`。卸载成功用这一条，而不是 `installedDirty`——后者只触发 `list` 重扫，映射读不到更新 |
| `addApplied({name, path})` | 路由 #17 的出参 | 只推 `notice{kind:'install-ok', name, path, seq}`：添加不写 `market.installs`（那不是市场条目），列表重扫由页面显式做一次 |

`notice` 复用既有字段，`kind` 现有**三种**：`refresh-failed`（刷新失败，带 `code`/`message`）、`install-ok`（副行给安装路径；添加成功**复用它**，不新增 kind）、`update-ok`（更新成功的结局文案，副行给 `{from} → {to}` 与路径）；由 `toast.jsx` 按 `kind` 选文案与图标，5 秒后 `dismissNotice(seq)`；**没有**第四种 `kind`。

`marketPageAppended` 的入参仍是**数组**（设计文档写的是单源形状）：现在是「一源一项」，数组形态保留（同屏多源的余地，不必再改签名）；语义（写游标、合并、翻页计数）不变。

#### 3.9.4 api 方法（`src/client/api.js`）

| 方法 | 路由 | 备注 |
| --- | --- | --- |
| `marketBootstrap()` | `GET market/bootstrap` | 分类失败不报错：`categoriesOk:false` |
| `marketList({source,sort,category,keyword,cursor,limit})` | `GET market/list` | **一源一次请求**；空值不入参（不传 cursor 才是第一页） |
| `marketDetail({source,owner,slug,version})` | `GET market/detail` | —— |
| `marketInstalled()` | `GET market/installed` | 形状 `{items, readable}` |
| `marketInstall({source,owner,slug,version})` | `POST market/install` | body 只有身份，**没有 path/files** |
| `marketIcons({items})` | `POST market/icons` | `items` 是 **`{source,owner,slug}`** 数组（每源 ≤12、合计 **≤24**，一批可混两源）；出参 `{icons:{[key]: url|null}}`；失败静默 |
| `addSkill({spec})` / `removeSkill({name,path})` | `POST add` / `POST remove` | 前者 body **只有 `spec`**（一个字段吃两种形态：本机目录路径或 GitHub 链接，分类在 Host 侧），出参 `{name,path,files,bytes,source,repo,ref,commit}`（非 git 形态后三个是 `null`）；后者 body 是 `{name, path}`（`path` = 这一行的 `SKILL.md`，硬约束 6），出参 `{name,dir,ledger}`。失败按 `E_ADD_*` / `E_DELETE_IO` / 复用的 §8.6 码取文案（`reasonKeyOf`） |
| `marketVersions({source,owner,slug})` / `marketUpdate({source,owner,slug,version,name,path})` | `GET market/versions` / `POST market/update` | 前者出参 `{namespace, resolvedOwner, latest, versions, total}`（新的在前、≤50 条；`resolvedOwner` 是这次答案真正属于的 handle，更新时回送它）；后者 body 带 `path`（硬约束 6 的「先认路径再写」），出参 `from` 是更新前版本。**市场页这一路**：`version` 取**卡上**的、`name` 与 `path` 取台账（`path` 就是 #8 的 `skillFile`）；**成功与「已是最新」两种结局都落 `checks`**（后者走 `checkLanded`，不弹 toast）；失败按 `E_UPDATE_RESTORED`/`E_UPDATE_LOST`/`E_UPDATE_UNCONFIRMED` 三句结论 + `E_ALREADY_UP_TO_DATE`（非错误，转「已是最新版本」）落点，其余一律走 `reasonKeyOf`（字典里有 `error.E_*` 就说那句、没有就落 `error.E_UNKNOWN`）——所以 `E_NOT_MARKET_INSTALLED` 与 `E_BAD_QUERY` 各有自己的句子，而 `E_BAD_REQUEST`/`E_INTERNAL` 只有兜底的 `{reason}`（理由见 `market-routes.md` §8.6 的前端表现栏）；已安装详情页那一路的分档见 `docs/contracts/installed-detail.md` |

全部走既有 `request()`：文档相对 URL + 信封解包 + `ApiError{code, message, data}`（`data` 是信封里的 `data`，安装失败时用来取冲突路径与声明名）。安装永不自动重试。

#### 3.9.5 详情就地替换网格的返回契约

「返回市场」必须逐项恢复，且**不重拉**：`items` 与 `pages` 不动、`filters` 与 `keyword` 不动、`scrollTop` 写回滚动容器、`detail` 置 `null`。列表顺序同样不动——顺序就是各源各自的分页顺序，客户端不二次排序（见 §8.4）。这是结构保证（状态在 store 里），不是补丁：面板卸载/重挂都不影响。

市场用例（K28–K51）与 PRD 的 A1–A17 对照见 `docs/contracts/acceptance-cases.md` 的附录 D.5（由 QA 落地）。

#### 3.9.6 已安装行的图标解析

已安装行与市场卡片共用 `market.icons`（键都是 `source:owner:slug`）。切到已安装页签时**分两种情况**，别写成笼统的「立刻」：

| 情况 | 表现 | 为什么 |
| --- | --- | --- |
| `market.icons[key]` **已有值** | **零请求**换成市场那张图 | ClawHub 条目本来就先进这个缓存；SkillHub 条目的内联 `iconUrl` 由 `iconSeeds()` 在列表到达时**播种**进来（不写 `iconsTried`，因为那是「问过上游」的账，种子是已知答案）。所以「从市场装 `dev-god` → 切已安装」是 0 次请求 |
| `market.icons[key]` **没有值** | 先字母瓦片，**一个批次后**换图 | 该行属于「有身份但本会话没问过」，由 `iconBatch` 收进下一批；混源批次可能被较慢的源拖到数秒（实测首个图标 7.5s，见下） |

| 事项 | 口径 |
| --- | --- |
| 循环在哪 | `page.jsx`（面板打开期间恒挂载），**不在** `market-panel.jsx`：两个 tabpanel 互斥挂载且已安装是默认页签，循环留在市场面板里就跑不到已安装 |
| 先播种 | `iconSeeds(market)`：列表里 `iconUrl` 非空、且 `icons` 还没有该键的条目 → `marketIconsSeeded()`（**不碰 `iconsTried`**）。effect 里播种后直接 `return`，写缓存会再触发一轮 effect，那一轮才走网络——幂等，不会死循环；effect 依赖含 `sync.market.items`，切页签/搜索/切分类/翻页/追加页带来新 items 时必重跑（播种与入批同时覆盖新卡片） |
| 选谁 | `iconBatch(payload, market)`：市场半边 = `iconCandidates()`（ClawHub / 无图 / 没问过）；已安装半边 = `row.upstream !== null` + `icons` 为空 + `iconsTried` 未命中 + `sourceId ∈ MARKET_SOURCE_IDS`；**`owner`/`slug` 必须是非空字符串（坏三元组跳过，不让整批 400）**；每源 ≤12、总 ≤24、按 key 去重（市场条目先） |
| 身份 | `Row.upstream = {sourceId, owner, slug} \| null`（Host 从 `_meta.json` 带出）；`null` ⇒ 该行永远是字母瓦片，不按名字猜 |
| 视觉单元 | `icon-tile.jsx`：`tileElement()`（无 hook，返回瓦片元素）+ `useIconState()`（按 URL 记 loaded/failed，未 loaded 时返回探测图 URL）；`IconTile` 是组件形态，`MarketIcon` 解析 URL 后调同一对函数。`.skc_cardIcon` 与 `.skc_marketIconImg` 声明零改动 |
| 失败 | 单条 → `null`；整批失败 → `marketIconsAttempted` 记 tried，不重试、不弹 toast、不写行内原因 |
| 标题优先级 | `rowTitleOf(row, market)`：`names[marketKeyOf(row.upstream)]` → `row.displayName`（本地 `metadata.displayName`）→ `row.name`。**行内不给任何悬浮提示**（与宿主同）：行内没有 `title` 属性，标题按钮只带 `aria-describedby` 指向描述；kebab 名只在详情页的调用名一处可见 |
| 失效 | 切页签不动 · 已安装页签刷新不动 · 切来源 / 搜索 / 筛选（`marketSetFilter` / `marketCommitKeyword`）清空（`icons`/`iconsTried`/`names` 一起，一次性、下一批自愈）· 安装成功后不动（新技能与市场条目同键）· 新会话清空（不落盘） |

本页只负责「画对不对」：卡片上的「收藏 N」是上游 `saves`（`docs/contracts/market.md` §7.4）；本地收藏已全链路退役（`docs/contracts/market.md` §7.7 只留标题锚点）。

#### 3.9.7 添加技能弹窗与卸载确认

- **添加入口**：`＋ 添加技能` 主按钮与 chevron 的菜单项都打开 `AddSkillDialog`；`state.payload === null`（还没读到列表）时两枚都禁用，添加请求在飞时两枚都禁用、主按钮文案转 `add.busy`。宿主同位是 `addGroup`（主按钮 + chevron），菜单项**不带描述副行**（宿主那条描述是为了区分 npm/Git/本地三种形态，我们只有一种）。
- **添加弹窗**：`Modal` + **一条输入**（`spec`，一个字段吃两种形态：本机目录路径或 GitHub 链接；`input` 元素**恰好 1 个**）+ `role="note"` 的安全提示 + 一枚主按钮。三态：`idle`（可编辑 + `add.run`）→ `busy`（输入 `readOnly`、按钮 `StateDot` + **前 800 ms `add.busy`、之后仍在飞则切 `add.fetching`**「正在从 GitHub 取仓库…」；不可取消但**关闭即放弃追踪**，请求继续跑完；回调有请求序号守卫：关闭/重开后旧请求不再改写新弹窗的 state（成功仍记 toast 并刷新列表，失败静默）；800 ms 慢速定时器按请求持有、只清自己的句柄，卸载时清理）→ `done`（结局块 `add.done` + **git 形态多一行 `add.doneFrom`「来自 github.com/o/r@main」**（path 形态不渲染；**不显示 commit**）+ 副行 `market.installOkHint` + `add.close`）。失败回 `idle`，字段下一行 `role="alert"` 显示 `error.E_*`，**输入内容保留**；空串时主按钮 disabled（形状校验交给路由，客户端只判空）；回车提交并做 IME 组字保护。
- **chevron 菜单：两项**（靠齐宿主 `AddPluginMenu`）：`Menu` 走 **children 模式 + `listClassName`**（不是 `items` 数组），`align="end" portal autoFocus`，chevron 就是它的 anchor（`aria-haspopup="menu"` + `aria-expanded`，`ArrowDown` 也开，图标 **12px**）；条目只用 primitives 的 **`MenuItemButton`**（`icon` + `onSelect` + 可选 `disabled`），**不许拿 `Button` 自己拼菜单项**。① `IconDownloadOutlineRegular size={14}` + `add.fromPath`「安装第三方技能」/ 副行 `add.fromPathHint`「支持本机目录和 GitHub 仓库」⇒ 关菜单 + 开现有 `AddSkillDialog`；② `IconAgentPresetOutlineRegular size={14}` + `add.createWithAgent`「让 Agent 创建技能」/ 副行 `add.createWithAgentHint`「进入创造模式，用 Agent 制作」⇒ 关菜单 + **`uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: 'cordis' })`**（与宿主同一个**创造模式草稿**，理由见 `docs/contracts/decisions.md` 附录 U-1）。
- **第二项的降级（两层，都在菜单打开前判一次）**：`ready = typeof uiWorkspace?.startSession === 'function'`，`ready` 为假 ⇒ 该行 `disabled`，副行切成 **`add.createWithAgentOff`「当前部署没有创造模式」**（而不再是 `add.createWithAgentHint`）；① 读 `ctx.uiWorkspace` 本身抛错 ⇒ 当作没有（`ready=false`）；② 点击时 `startSession` 抛错 ⇒ **吞掉并返回 false**，不冒泡、不转错误态、第一项照常可用——**菜单行永远不许把整页带下来**。宿主那套 4 态副行（`createPluginChecking` / `Unavailable` / `Missing`）不做，登记为有意简化（附录 U-2）。
- **多候选（`E_ADD_AMBIGUOUS_SKILL`）**：那一句 `role="alert"` 之下追加一个 `role="group"` 纵向列表，每条一枚 `Button variant="ghost" size="sm"`（`aria-label` = `add.chooseCandidate`{path}，文字是该子目录的等宽路径），超 10 条补一行 `add.moreCandidates`{count}；**点一条 = 把输入改写成 `github:<owner>/<repo>#path:<sub>` 并清掉错误，不自动提交**（提交权在用户手上）。零新增样式类。
- **添加成功**：`store.actions.addApplied({name, path})`（→ `notice{kind:'install-ok'}`）+ 一次 `load('refresh')`；不自动切页签、不自动开详情。
- **卸载入口与可见性**：只有详情页头 `.skc_detailActions` 的第 2 位（更新 → 卸载 → 开关）；`deletable(row)`（`src/client/model.js`，纯函数）= `partition !== 'builtin'` ∧ `symlink !== true` ∧ `path !== null` ∧ `readonlyReason === null`，为 false 时**整枚不渲染**（软链行该位仍是 `ReadonlyTag`；内置行本来没有开关也没有卸载位）。
- **卸载确认**：`Modal`（`DeleteConfirm`）：标题 `delete.title`（「卸载「{name}」？」）、正文 `delete.body`（「卸载后这个技能的文件会被永久移除，本机不再加载它。」）、一行路径事实（`delete.factDir`「目录」 + 该技能的**目录**，等于来源信息里 `codeSource` 的同一次 `dirname` 推导；**不复用** `market.factInstallTo`——卸载语境里「安装到」是错的）、`market.confirmCancel` + `delete.confirm`（危险红，`.skc_detailDanger` 同族）。**没有勾选框、没有信任提示**；点卸载时**先关弹窗再发请求**（对齐宿主 `confirm()`），取消零请求。
- **卸载进行中与结局**：详情页留在原地（不转骨架、不跳页），动作组三枚一起 disabled、文案不变、不加 spinner（`deleting` 是页面局部 `useState`，与 `updatingKey` 同级，**不进 store**）。成功 ⇒ `closeDetail()` + `load('refresh')` + `marketInstalledStale()`，**没有成功 toast**（宿主成功静默）；被拒 / 失败 ⇒ 留在详情 + `.skc_reason` 一行（`store.actions.fail(key, reasonKeyOf(code))`），`E_NOT_FOUND` / `E_STALE_PATH` 同时触发一次重扫。

#### 3.9.8 页头状态位：首轮 vs 后续轮

`.skc_status` 那一句的规则只有下面几条，**不许出现「进行中闪成空白」这种额外状态**：

- **首轮**（还没跑完任何一轮）：不渲染——没有结论就什么都不说。
- **后续轮进行中**（已有上一轮 `done` 的结论）：**沿用上一轮那句文案与 `data-tone`**，一轮结束就地替换成新结论；新结论确实为空（无检测对象）时按「无对象」消失。刷新与「重新检查」都走这条。
- **版本检查按宿主 1:1 移植（2026-12-14，K118/K178/K179）**：`checkVersions(identity)` 是唯一入口——同一身份的**在飞**请求装在 `versionChecks: Map` 里，重复调用返回同一个 Promise；该身份**正在更新**时直接返回（答案会描述被替换的版本）；每次检查把 `{ phase: 'checking' }` 写进缓存、拿到答案后换成 `{ phase: 'done', list, checkedAt, installed }`。`checkAllVersions(report)` 对已安装分区**串行**走一遍，`report(index + 1, total)` 在**每次 await 之前**上报（**1-based**）。`ensureVersions(row)` 只在 `checks[key] === undefined` 时查（宿主 `versions[name] === undefined` 门）——**没有 TTL、没有总预算、没有 `skipped` 档**；「重新检查」绕过该门直调 `checkVersions`。`dropStaleVersions()` 丢掉「行没了 / 不再可查 / `installed` 与当前版本不符」的结论（`checking` 与未记版本的保留）。**自动检查只发生在打开某行详情时**（`ensureVersions`），进入页签不查、切回页签不重跑。每个目标都带 `publisherId`（`detectionTargets` 从记录取）随 `market/versions` / `market/icons` 发送、空串不发送；`checks` 与图标缓存键仍是 `source:owner:slug`。
- **刷新按钮的 `aria-busy` 跟整轮（0.3.0 对齐）**：`refreshing` 从点击一直覆盖「列表重读 → 逐版检查 → 补足 400ms 下限」，`disabled` / `aria-busy` / 图标 / tooltip 都跟整轮，进行中再点直接返回（不排第二轮）。`refreshProgress` **只由这一轮写**（`progressSet`）：`loading` 是列表重读、`checking` 是版本轮询（`{ phase: 'checking', current, total }`，1-based）。`load(mode)` 遇 `busy` 不再丢弃：并入 `pendingReload`（refresh 优先，waiters 等补拉完成），本轮 `finally` 在 `busy=false` 后 drain 补拉一次 `readList`（`refreshAll` 在整轮含版本检查与 400ms 下限后才 drain；其入口忙时早退不排 pending，保 K180）；`dropStaleVersions` 从 `payload.groups[].skills` 扁平收集行（旧 `payload.rows` 无效）。**文案分两把键**：按钮里只放短计数 `page.refreshCount`（`{current}/{total}`，`.skc_refreshCount` 的 `tabular-nums`），长句 `page.refreshChecking` 只进状态位的隐藏播报。**状态位是一个 span 换 class**：`role="status"` 恒在它身上，静止时是可见的 `.skc_status`（`data-tone` 只在这一档），`loading` / `checking` 换成 `.skc_progressAnnouncement` 并让可见那句消失；没查完的轮次**整句不渲染**（宿主 `updatesNote` 的 `undefined`），不沿用上一轮。按钮 `disabled = state.payload === null || refreshing`；添加组的 chevron **不随「添加中」禁用**。行标题按钮带可访问名 `row.open`（「打开 {name}」）+ `aria-describedby`。判据见 `docs/contracts/acceptance-cases.md` 的 K118 / K179 / K180。
- `src/client/model.js` 的 `headerUpdateNote` 是宿主 `updatesNote()` 的移植：`progress` 的两档给 `{ hidden: true }` 的播报，其余情况在**每个可检测身份都有答案**之后才给出可更新 / 部分失败 / 全部最新三档，缺一个就整句不渲染。四态表见 `docs/contracts/installed-detail.md` 的「页头四态」。

### 3.10 已安装详情页
组件树、`detail` 三态、返回与失败口径、五个更新结局与 37 个文案键见 `docs/contracts/installed-detail.md`（本节只留指针）。「已安装」页签的**版本检查**（宿主 1:1：`ensureVersions` 只在没有答案时查、`checkVersions` 按身份在飞去重、手动刷新串行走全量并 1-based 上报、更新在飞跳过该身份、无 TTL/无预算、失败只影响那一行）与**页头更新提示四态**（可更新 `info` / 部分失败 `error` / 全部最新无色 / 检查中与无检测对象不渲染；宿主同位只有这一句、没有计数，所以 `.skc_status` 里就是一个 `<span>`、`data-tone` 只做 info/error 换色）的规范句同在 `docs/contracts/installed-detail.md` §「更新检测与页头」；键数口径见 §8.3。

### 8.2 命名约定

| 对象 | 规则 | 例 |
| --- | --- | --- |
| 面板 id | 内部短 id（与路由前缀、状态目录、patch 的 `insert[].id` 同源），不等于 scoped 包名 | `dsh-skill-panel` |
| 路由前缀 | `/api/dsh-skill-panel/*`（服务端带前导 `/`；客户端用**文档相对** `api/dsh-skill-panel/*`） | —— |
| 分区 key | `builtin` / `local` / `installed`（**机器值**，永不本地化） | `group.local` |
| CSS 类 | `skc_` 前缀 + camelCase；局部自定义属性 `--skc-*` | `skc_cardHead`、`--skc-page-inset` |
| 样式注入钩子 | `style[data-plugin-css="dsh-skill-panel/client.css"]` | —— |
| 自有存储 | `$DSH_HOME/dsh-skill-panel/provider-toggles.json` | —— |
| 市场路由前缀 | `/api/dsh-skill-panel/market/*`（服务端）；客户端 `api/dsh-skill-panel/market/*` | `market/list` |
| 市场 CSS 类 | `skc_market*` 前缀，取值见 `docs/contracts/market.md` 附录 F | `skc_marketCard` |
| 技能名文法 | `^[a-z0-9]+(?:-[a-z0-9]+)*$`（宿主同文法） | `dev-docs-standards` |
| 身份键 | `${provider}#${name}`（内存）；磁盘用 `{provider,name}` 数组 | `filesystem#ui-design` |

### 8.3 i18n 键约定

- 命名空间 `NS = 'dsh-skill-panel'`；`locale/zh.json` / `locale/en.json` 是**唯一文案真源**，键集必须一致。
- **文件形状：单层扁平点号键**（`"panel.label": "技能"`），**不是**嵌套对象（`{"panel":{"label":…}}`）。依据是宿主实现：`ctx.locale` 的 `lookup(ns,key)` 是 `locales.get(locale)?.[key]` ——**字面量属性查找**，找不到就 `?? key` 回落成键名；它不做点号路径遍历。嵌套字典在真机上的表现是**整页显示原始键名**（`page.title` / `group.builtin` / `status.updatesAvailable`…）。
- **唯一允许的嵌套是顶层 `meta` 块**（`{"meta":{"title":…,"description":…}}`）：它不进运行时字典，只给宿主的插件列表读（`dsh-app-boot` 的 `readPluginMeta` → `dictionariesOf` 读 `parsed.meta.title`）。`src/client/index.jsx` 注册前用 `uiDictionary()` 滤掉 `meta`，因此运行时字典里**只有字符串**；反过来把 `meta` 也拍平会让插件列表里的名字掉回包名。`check:i18n` 校验这个形状，`test/i18n.test.mjs` 校验「每个 `t('…')` 字面量键在两侧字典里都存在」。
- `client/src/**` 与 `lib/**` **不得出现 CJK 字面量**（`check:i18n` 强制）；界面文案一律 `t('key')`。
- 占位符用 `{name}`（宿主同款：`t('partToggle', { name: title })`）。
- 入口名与插件名是两个键，**职责不同、可各自独立取值**：`panel.label` = 侧栏行标题（`label: () => t('panel.label')`），`meta.title` = 宿主插件列表里的插件名（`PROF/*/locale/zh.json` 四家都是 `{meta:{title,description}}`）。自 2026-11-17 起二者取值不同：侧栏 `技能` / `Skills`，插件名 `技能面板` / `Skill Panel`；两者都必须在 `locale/*.json` 里存在（`check:i18n` 校验）、都随 DSH 显示语言自适应，改文案只改 `locale/*.json`，代码零改动。
- 市场面沿用两族键：`market.*` 与 `error.E_*`（码表见 `docs/contracts/routes.md` §8.1 与 `docs/contracts/market-routes.md` §8.6）；已安装详情页另有 37 个 `detail.*`（键表见 `docs/contracts/installed-detail.md` 的「文案」一节，K115 逐处核这个数），外加 6 个 `markdown.*`（宿主 `MarkdownText` 的代码围栏与脚注 chrome，缺了它就整段回落成纯文本）。
- **键与值不在本文件维护**：真源是 `locale/{zh,en}.json`（`zh` 值逐字来自 `PRD` 的 3.3.5 节 与本设计），全字典键数以 `check:i18n` 输出为准（口径 = 扁平键 + `meta` 两项），新增键必须 zh/en 同轮加、由 `test/i18n.test.mjs` 的按名断言兜住。
- 已退役的键不会再回来：`add.comingSoon`、`detail.uninstallSoon`、`detail.checkUnavailable`、`detail.checkIdle`、`detail.copy`、`detail.copied`、`plugin.copyCommand`、`status.count`、`status.offSuffix`、`market.placeholder`（缘由散见 `docs/contracts/decisions.md` 各附录）。

### 8.4 时间与其他

- 日志与 `health` 里的时间一律 **ISO 8601 UTC**（`new Date().toISOString()`）；**界面上不显示任何时间**，只有两个例外：已安装详情的版本区块的「上次检查于 `HH:MM`」与展开列表的「发布于 `YYYY-MM-DD`」（`docs/contracts/installed-detail.md`，登记在 `docs/contracts/decisions.md` 附录 R-1）。
- 市场条目的 `updatedAt` **客户端不读**：三种排序都由路由按 `sort` 在各源内完成，浏览器侧不二次排序；卡片与详情都不显示任何时间（不写「3 天前」、不写日期）；市场列表的 `total` 也不上屏。
- 布尔：YAML 侧接受 `true/false/yes/no/on/off/1/0`（大小写不敏感，宿主同文法，`EX/dsh-skill-filesystem/README.md`「Skill format」）；**写回只用 `true`/`false`**。
- 数字：`counts` 全部是整数，缺失按 0（不做 `undefined` 透出）。日志：`logFailure` 结构化记录 `{route, code}`，**不把路径之外的敏感内容打进日志**。

### 8.5 样式字面量单点

尺寸与颜色字面量只允许出现在 `src/client/styles.js`（样式）与 `src/client/avatar.js`（6 组头像色板，含 `rgba()` 半透明底与实色字；全仓库仅此两处色值）；其它组件文件不得写颜色/尺寸（`size={11|13}` 这类图标尺寸除外）。市场样式同样只进 `styles.js`（类名 `skc_market*`，取值逐条来自 `docs/contracts/market.md` 附录 F）；**市场不新增任何颜色字面量**，也不改 `.skc_cardIcon` 的任何一条声明。上游图标用的 `.skc_marketIconImg` 只有四条声明（`width/height:100%`、`object-fit:contain`、`display:block`、`border-radius:calc(var(--dsw-radius-lg) - .5px)` 同心内圆角），不含色值；`contain` 是因为上游图标尺寸从 256×64 的横版 logo 到 1024×1024 都有，`cover` 会把横版裁成怪形状。分类 chip 的数量位用 `.skc_marketChipCount`（`margin-left:4px`、12px/18px、`var(--dsw-alias-label-secondary)`），**不改 chip 的高度与点击面积**，也不新增色值。锚点：`test/styles.test.mjs`；把刻度搬进组件时那条用例先红。

### 3.2.5 `src/client/model.js` / `header-scroll.js`

```js
rowViewState(row: Row, rows: Map<string,RowRuntime>): 'idle'|'pending'|'failed'
groupEmptyKey(key: 'builtin'|'local'|'installed'): string             // 'group.builtinEmpty' 等
interpolateParts(parts: PartGeometry[], offset: number): Frame[]      // 纯几何插值，无 DOM
hasUpdateOf(row: Row, checks): boolean                                 // 行内「可更新」标的唯一判据：同一个 checks 条目、同一个 verdictOf、同一条 row.version；软链行恒 false
```

## 验收

K22–K27：`test/view-row.test.mjs`、`test/view-page.test.mjs`、`test/view-skeleton.test.mjs`、`test/view-toast.test.mjs`、`test/state.test.mjs`、`test/header-scroll.test.mjs`、`test/i18n.test.mjs`；`npm run check:i18n` 兜住「代码里不许有中文」。K26（计数文案取自同一份 payload）在 `test/model.test.mjs`。K28–K51（市场）：见 `docs/contracts/acceptance-cases.md` 的附录 D.5。
