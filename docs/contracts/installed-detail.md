# 已安装详情页（内嵌：本地事实 + 当场读盘的正文）

> 类型：契约
> 读者：改「已安装」页签的详情页（`src/client/installed-detail.jsx`）、它的第 12 条路由、更新检测 / 覆盖安装的前端口径或它那 37 个文案键的人
> 真源：`src/client/installed-detail.jsx`、`src/client/state.js` 的 `detail`、`lib/routes/skills.js` 的 detail 路由（由 `lib/routes.js` 装配）与 `lib/scan.js` 的 `readSkillContent`
> 更新触发：区块顺序、检测状态机、返回口径、更新动作或这 37 个键时，本文件与 `docs/contracts/routes.md` §3.3.3、`docs/contracts/market-routes.md` §3.7.7、`docs/contracts/market-install.md` §7.11 一起改
> 规模上限：300

`docs/contracts/client.md` §3.9.2 只留指针。点击边界见 `AGENTS.md` 硬约束 9，刻度见 `docs/contracts/visual-row.md` A.5。

## 范围

已安装详情页的整页契约：定位（与市场详情不是同一种东西）、数据来源、页面结构、插件详情分支、状态与返回、更新检测与页头、版本区块五态、更新动作与五个结局、状态机、37 个文案键、点击边界、卸载入口与「不做」清单。

不覆盖：市场面的详情（`docs/contracts/market.md`）、覆盖安装的算法（`docs/contracts/market-install.md` §7.11）。

## 条款

### 定位：与市场详情不是同一个东西

| 项 | 已安装详情（本页） | 市场详情 |
| --- | --- | --- |
| 数据 | `ListPayload.Row`（列表快照）+ 打开时读一次的本地正文 | `market/detail` 的上游事实 |
| 回答 | 我磁盘上这一份是什么、在哪、能不能改 | 这一份值不值得装 |
| 可用性 | 事实同步可渲染，正文一次本地读盘（有三态） | 网络三态 |

`upstream === null` 是常态，所以**不**拿市场数据兜底：同一个技能在两个页签允许不一致。

### 数据：Row 快照 + 第 12 条路由
- 身份与版本（`upstream` / `version` / `name`）来自列表里的 `Row`：打开详情**不重扫列表、不重拉 `list`**。**整页以宿主为准**：分区 Tag、软链 Tag、技能文件/真实位置/提供者/只读原因那张事实表都不渲染（宿主没有这些块）；软链只读只靠头部的「软链·只读」标记说明，`no-file` 行不解释原因——这两条是有意的。
- 正文与文件清单来自第 12 条路由 `GET /api/dsh-skill-panel/detail?name=<kebab>` → `SkillContent{name,path,size,truncated,body,files,filesTruncated}`；围栏见 `docs/contracts/routes.md` §3.3.3。
- `body === null` 是「这条没有可读文件」（内置行）⇒ `detail.noBody` 文案，**不是错误**；`files === null` 时文件段整段不渲染。
- `Row.version` 是展示字段（`_meta.json` 的 `version`，0 次新增磁盘读）：它**只做两件事**——画版本 Tag、与候选版本做**严格相等**比对（§更新检测）；不排序、不比较大小、不参与分区判据。为空时版本 Tag 整块不渲染，不写「未知」，且该行的版本区块落「无法检查更新」。

### 页面结构（自上而下）

**整页替换**：详情打开时**页头整块不渲染**（标题 / 介绍 / 计数 / 刷新 / 添加技能 / 页签全部不可见），详情从面包屑开始，`pageBody` 里只有一个详情容器；容器顶端有一条**仅用于拖窗口的空条**（`.skc_detailDrag`，`data-window-drag` 只挂在这一条上——整块当拖动区会吃掉文字选择与按钮点击；高度 = 页头的顶部内边距，darwin 再叠加安全区，所以进出详情头部不跳）。市场详情不是这样：它仍就地替换网格、页头保留（宿主只对插件详情覆盖整页，我们只对齐已安装详情）。

| # | 区块 | 内容 |
| --- | --- | --- |
| 1 | 面包屑 | `detail.back`（值「技能」/`Skills`，与宿主的 `crumbRoot` 同义），唯一返回入口（`.skc_marketCrumb` 配方） |
| 2 | 头行 | `.skc_detailTop`（`space-between` + `align-items:center`）：左 `IconTile` 加 **`.skc_detailIcon`**（**48 内容盒**，与宿主详情头同尺寸、渲染同为 **50**（基线 DPR 1）/ **49**（基线 DPR 2）；列表行同一颗 48 内容盒）；右侧 `.skc_detailActions`（`gap:16`）= **更新到 {version} + 卸载 + 开关**——顺序固定，与宿主插件详情页的动作组一致（宿主同一个词：`uninstall`）。更新按钮（仅「可更新」态渲染）是 `Button variant="primary" size="sm"` + `IconRefreshOutlineRegular size={13}`，文案 `detail.updateTo`「更新到 {version}」（`updating` 时切 `detail.updating`），**可见文案与 `aria-label` 是同一串**——宿主那枚包级按钮也是这么标的（带目标版本、两个名字一致）。**卸载**（可用，文案键仍是 `detail.uninstall`）= `Button variant="outline" size="sm" className=detailDanger`（该类的声明与宿主 danger 规则逐条对应：描边色 30% + 红字两条，几何一律交给 primitives 的 `sm`；宿主不设 `--dsh-hairline-width` ⇒ 描边是默认 0.5px；hover 红雾 8%）+ `IconTrashOutlineRegular size={13}` + 文案「卸载」/`Uninstall`，两层可见性照抄宿主：外层**条件渲染**（`deletable(row)` 为 true 才渲染），内层 `disabled`（卸载请求在飞 ⇒ 动作组三枚一起禁用）。开关：`switchMode(row)` 非空 → `EnableSwitch`；软链行 → `ReadonlyTag`；其余不渲染 |
| 3 | 标题组 | `.skc_detailIntro`（图标下方纵向，`gap:8`；到图标行 20 = 列 gap 32 − 12）——**三段，顺序固定**：① 标题行 `.skc_marketTitleRow`：标题 `h3.skc_marketDetailTitle`（20/28/500）+ 版本 Tag（复用 `market.metaVersion` = `v{version}`，有值才画）+ **状态标「可更新」**（`Tag tone="info"`，复用 `row.updateAvailable`，与列表行同词；`face === 'available'` 时画，判据与下面的版本区块是同一个 `face`；软链行照样画——状态标说的是上游状态，不是本面板能写什么）；② **调用名行** `.skc_detailAuthor`（作者行那条刻度：**12/18 tertiary mono**，纯文本块）：`<code>{kebab 名}</code>`，**只有文字、没有复制按钮**——所以行高就是 18（不再被 22 高的按钮撑到 22），intro 三段总高 = 28 + 8 + 18 + 8 + 22 = **84**，文字级间距 ≈13/13，正好落到宿主的 13.0/12.5（这是去掉按钮的附带收益）；③ 描述（**`.skc_marketDetailDesc` 14/22 不截断**，空串整块不渲染）。**作者行不再显示**——`upstream` 仍供「代码来源 / 版本检查 / 查看仓库」用，只是不露在人眼前 |
| 4 | 失效原因（可选） | `reason` 非空时一行 `.skc_reason`（`role="alert"`），紧跟在标题组之后 |
| 5 | 正文盒 | **紧跟描述**，**前面没有区块标题**（宿主也是描述下面直接是 README，`market.detailOverview` 只给市场详情用）：`.skc_detailBodyBox`（`max-height:60vh; padding:12px 0; overflow-y:auto`，宿主 1440×920 实测 552px = 60vh；**上下各一条 0.5px 发丝线、左右无、圆角 0**——宿主就是这样，颜色取标签主色 5% 以随主题翻转；不加 `tabindex`、不拦 `wheel`）。**三态与空态都在盒内就地呈现**：`loading` → 一行 `detail.loading`；`error` → 一行 `detail.error` + 「重试」按钮；`ready` 但无正文 → 一行 `detail.noBody`；`ready` 有正文 → `MarkdownBlock`（必须传 `labels`：6 个 `markdown.*`，缺了它宿主渲染代码围栏时抛错、整段回落纯文本）；`truncated === true` 时正文**下方**再加一行 `detail.truncated` |
| 6 | 版本（**条件块：`row.upstream !== null` 且 `symlink !== true`**） | 手工装 / 软链（含 R4 这种「有身份但落在软链上」的行）/ 内置技能**整块不渲染**。块内：`detail.sectionVersion` 标题 + 右侧小按钮（`detail.checkAgain` / `detail.checking`）；下面圆角卡里恒为**一行主文案 + 一条副行**，五态见「版本区块五态与展开列表」；「可更新」态在卡下多一个展开器与 `.skc_detailVersionList` |
| 7 | 来源信息（**1–2 行，恒渲染**） | `detail.sectionSource` 标题 + 复用事实表样式（`.skc_marketFacts`，左 label / 右值、`.5px` 分隔线）。**调用名那一行已移出**（见上一条区块）。**第一行** `detail.factCodeSource`：四种取值（都在客户端由 `Row` 拼，纯字符串）——①`upstream !== null` ⇒ `owner/slug@version`（无 version 就 `owner/slug`）；②`upstream === null` 且 `row.symlink === true` ⇒ `link:` + `realPath` 的目录（`realPath` 是 `<dir>/SKILL.md`，取 dirname，与宿主那条 `link:/Users/…` 同形状）；③`upstream === null` 且非软链、`row.path` 有值 ⇒ `path` 的目录；④`row.path === null`（内置 / provider-store 行）⇒ 文案 `detail.sourceBuiltin`（「内置」/`Built-in`），**不用等宽**。前三种值等宽。**第二行** `detail.factVersion`：`row.version`（等宽），仅 version 非空渲染——本地技能大概率没有 version，**这一行整行不渲染是允许的**（宿主那台有 `0.1.0` 是因为它是 npm 包）。**整块恒渲染**：市场装两行（代码来源 / 当前版本）、本地技能一行（代码来源，`link:` 或目录）、内置行一行（代码来源＝「内置」）；标题仍叫「来源信息」 |
| 8 | 查看仓库 | 仅详情出参带 `repoUrl` 时（= 有 upstream 身份）：右下角 `<a href={data.repoUrl} target="_blank" rel="noopener noreferrer">` + `detail.viewRepo` + 外链图标；13/20 tertiary、hover 变主色。**URL 由宿主拼好**（`https://skillhub.cn/skills/<owner>/<slug>`，见 `docs/contracts/routes.md` §3.3.3）：浏览器半部不造上游 URL、不发请求（硬约束 13）。**详情页内的普通链接**，不属于「整区可点」（硬约束 9），`target=_blank` 只有这一处 |
| 9 | 失效态 | 按 `detail.key` 在 `payload` 里取不到行 ⇒ 只渲染面包屑 + `error.E_NOT_FOUND` 一行，不抛异常 |

顺序一句话：**面包屑 → 头行（48 内容盒图标 + 卸载占位 + 开关 / 软链只读）→ 标题行（标题+版本）→ 调用名行（kebab，可选中的纯文本）→ 描述 → [reason] → 正文盒 → [版本（仅市场装的技能）] → 来源信息（代码来源 / 当前版本）→ 查看仓库**。正文紧跟描述，其余技术区全在盒下；盒内滚正文，盒外跟页面滚。技能页**不再有「包含的技能」这一节**（调用名已升到标题下那一行）；同一套组件式行样式仍由插件页复用来列它包含的技能。

**本页没有文件清单**：宿主详情页也没有，底部的技术区是「版本 / 来源信息 / 查看仓库」。`market.detailFiles` 与 `detail.filesTruncated` 两个键**留着**——市场详情仍用前者，后者留给以后真需要时；本页不再渲染它们。

区块骨架逐字复用 `.skc_marketDetail*` 族（**详情族，两个页签共用**，不改名）。已安装详情新增刻度共 23 条，规则体只有一处真源：`docs/contracts/visual-row.md` A.5（`.skc_detailPage` / `.skc_detailDrag` / `.skc_detailIcon` / `.skc_detailTop` / `.skc_detailActions` / `.skc_detailIntro` / `.skc_detailAuthor` / `.skc_detailDanger` / `.skc_detailBodyBox` / `.skc_detailVersionHead` / `.skc_detailVersionCard` / `.skc_detailVersionRow` / `.skc_detailVersionMark` / `.skc_detailVersionText` / `.skc_detailVersionTitle` / `.skc_detailRepoLink` / `.skc_detailBody`）＋调用名区块 5 条（`.skc_callRow` / `.skc_callIcon` / `.skc_callBody` / `.skc_callName` / `.skc_callDesc`），实现逐字相同，在 `src/client/styles.js`。

### 插件详情（内置 provider）

「内置」分区在列表里**不单列技能**，而是每个**提供它的插件包**折成一个块（见 `docs/contracts/client.md` §3.9.2）；点块进这一页。只有 `partition === 'builtin'` 的行进块，`local` / `installed` 行照旧是列表行；块按**包名**升序。

**块与插件页头的图标**按宿主的来源顺序取两处：① `package.json` 的 `icon`；② 没有可用 `icon` 时看 `exports["./icon"]` 指向的**图片文件**（值可能是字符串，也可能是 `{default: …}` 条件对象）。两处都过同一套闸：相对包根、`resolve` 后不出包根、`lstat` 普通文件（不跟随软链）、只认 `.svg/.png/.jpg/.jpeg/.webp`、≤ **256 KiB**（与宿主一致）；都拿不到就画**宿主给这个面用的那张默认图形**（`PluginArtworkDefault`，36；列表块与插件页头同为 48 内容盒框（渲染 50 / 49），**两处同图同尺寸**，即宿主卡片 / 详情头那一档），不是首字母——插件位的 subject 是「包」，包没有名字首字母可言（第三态口径见 `docs/contracts/client.md` §3.9.2 第 7 条）。由 Host 半部读成 base64 data URL 随行下发为 `Row.pluginIcon`。

与宿主的**唯一已知差异**：① 宿主会把 `exports["./icon"]` 当模块**加载**（所以 `.js` 形态也能出图），我们**只认图片文件、绝不执行别人的模块**（副作用风险）——指向 `.js/.mjs/.cjs` 的导出就当没有。拿不到图时的 fallback 与宿主卡片 / 详情头一致（`PluginArtworkDefault` 36，两处同一张，见上）。

**分组键与块标题都是包名**，不是 provider id：`dsh-univer-office` 这个包在它自己的注册代码里把 provider 名注册成 `univer`，它的 12 个技能（`office` / `office-docx` / `univer-sheet` …）同属一个包，标题写 `univer` 会让人以为「office 被塞进了 univer」。包名按**三层优先级**取：① `Row.pluginPackage`（Host 读该包 `package.json` 的 `name`，`link:` 安装也覆盖——包不在 `node_modules` 下时从技能目录向上**最多 6 层**找最近的 manifest，不跟随软链）；② `originPath` 里**最后一个 `node_modules/`** 之后的一段，`@scope/name` 取两段；③ 都取不到才退回 provider id。`provider` id 仍留在块数据里——它是开关写存储时的身份（`data-skc-plugin` 仍写 provider，另加 `data-skc-plugin-pkg` 写包名）。

结构与返回（**与技能详情页同一套刻度**，不另立样式族）：

| # | 区块 | 内容 |
| --- | --- | --- |
| 1 | 面包屑 | 复用 `DetailCrumb`（`detail.back`），返回**列表** |
| 2 | 头行 | 复用 `.skc_detailTop` + `.skc_detailIcon`：**48 内容盒**（渲染 **50 / 49**，按基线 DPR，与宿主详情头一致）的 `IconTile`（插件包自己的图标，见上），**右侧留空**——内置没有卸载、也没有属于这个包的开关 |
| 3 | 标题组 | 与技能详情**同一套 intro 刻度**：`.skc_detailIntro` + `.skc_marketTitleRow` 里放包名 `.skc_marketDetailTitle`（**20/28/500**）+ **`v{pluginVersion}` Tag**（复用 `market.metaVersion`，有版本才画）；副行 `.skc_marketDetailDesc` + **`.skc_pluginDesc`**（14/22、margin 0，**2 行裁切**——裁切只加在这个修饰类上，技能页的描述故意不裁）= 插件包 `package.json.description`（`Row.pluginDescription`，≤200 字），**没有描述整行不渲染** |
| 4 | 包含的技能 | `.skc_sectionHead`（`flex; align-items:baseline; gap:8`）：`plugin.skills` 标题（14/20/500）**紧跟**一个 `.skc_pluginCount`（secondary 13/20）「共 {N} 个 · {M} 运行中」（`plugin.countRunning`，M = 该块里 `enabled === true` 的行数）——宿主就是贴着标题放，**不贴右缘**；标题区不再写「N 个技能」。正文是 `.skc_cards` 容器，行间靠 `border-top: .5px`（`--dsw-alias-border-l2` 那一族）分隔，**第一行没有**。每行是**只读信息行**（`.skc_callRow`：`gap:12`、`padding:10px 0`、`align-items:center`；`10` 是宿主组件行的拆分：41 图标 + 20 名称 + 2 + 32 描述 + 10×2）：**不可点、无 hover**——名称是纯文本 `<p class="skc_callName">`（13.5/20/500），没有 `cardOpen` 点击层、没有 `.skc_callRowOpen`、没有外扩负边距；内置技能没有下一级页面，插件页的行不提供详情入口（详情入口只在「已安装」列表里）。行内顺序固定：**名称** + **描述**（`.skc_callDesc`，11.5/16 tertiary、两行裁切、空串不渲染）+ 右侧状态与开关；**行底没有等宽调用名**——宿主那行的模块名对应的是 `.skc_callMeta`，它已整条删掉（那行常与上面的名称重复，如 `office` / `office`；要复制调用名请去技能详情页，那里的 `<code>` 是可选中的纯文本）；**没有包名行**（一块就是一包，属页级信息）。行高三档按盒模型算：**两行描述 74** = 10 + max(41 图标, 20 名称 + 2 + 32 描述) + 10，回到与宿主「包含的组件」逐项相等的 74；**一行描述 61** 与 **空描述 61**——正文只有 38 / 20，都矮于 41 图标的托底，所以两档同为 10 + 41 + 10。右 `.skc_cardEnd`（本体 28 高、垂直居中）里：`.skc_pluginState`（绿点 + `plugin.running` / 灰点 + `plugin.stopped`，13/20 secondary）**+ 开关**（软链行放 `ReadonlyTag`），状态与开关同一水平线、行内垂直居中 |
| 5 | 来源信息 | `detail.sectionSource` 标题 + 复用事实表样式（`.skc_marketFacts`，dd 行盒 22）：`detail.factCodeSource` = **`<pkg>@<version>`**（等宽；**三件套全缺时 fallback 成包名 `<code>{pkg}</code>`**，有 version 才拼 `@` 并多出下面那行）、`detail.factVersion` = `<version>`（等宽；**没有 version 这一行整行不渲染**） |

**没有**正文盒、版本区块与查看仓库：内置技能不检查更新，也没有上游仓库。

**风险注记**：「共 N 个 · M 运行中」的 **M 依赖 `row.enabled === true`**——某个 provider 若把 `enabled` 返回成 `undefined`，那一行会被算成「未运行」；改这个判据时这里要一起改。

**两页唯一允许的纵向差异**：技能页有正文盒（45）+ 盒后间距（32），合计 85px 是结构差；再叠加副行行数差（每行 22px，插件页固定 1 行「N 个技能」、技能页是技能描述可能 1–3 行），所以首个区块通常低 **85 + 22×n**（n≥0，实测典型 99px）。面包屑、头行（48 内容盒图标）、intro 起点、标题 20/28/500、副行 14/22 `margin 0`、区块标题、组件式行（74/41）两页逐项相同（实测 Δ0）。这些差值都是**内容差异不是错位**，别当 bug 再「修」。返回链是**两级**：`列表 → 插件详情 → 技能详情`。**离开技能页签再回来会复位**（列表页、插件页与两个滚动偏移全清，等价于重新进入）；页签**内部**的返回仍还原偏移——两条规则不冲突，只有跨页签才复位。

整页替换口径与技能详情一致：页头整块不渲染，`pageBody` 里只有一个 `.skc_detailPage`（含那条拖窗口的空条）；详情页通常没有滚动条，靠 `.skc_pageBody` 的 `scrollbar-gutter: stable` 与列表页保持**同一内容宽度**（否则整宽元素右边缘会差一个滚动条宽度）。

### 列表重扫的指示时长

列表重扫有 **400 ms 最小指示时长**（短于它时按钮的忙态不闪烁，重置是同一段）。判「状态位换句」的真机判据是**恰好换一次、缺帧不缺、按钮自己恢复**——别拿 `aria-busy` 当代理：它跟的是刷新按钮而不是状态位那句（K137）。

## 状态与返回

```text
store.detail = null | {key, status: 'loading'|'ready'|'error', data, code}
store.detailScrollTop = number      // 打开详情前记下的 .skc_pageBody 偏移
store.checks  = { [identity]: {key, phase, busy, candidate, latest, versions, total, at, reason, resolvedOwner}}
                                     // identity = `${sourceId}:${owner}:${slug}`（marketKeyOf(upstream)）；会话缓存，跨页签/跨详情存活
```

| action | 做什么 |
| --- | --- |
| `openDetail(row)` | `detail = {key: rowKey(row), status:'loading', data:null, code:null}`（不碰列表） |
| `openDetail(row, data)` | 带文本进详情：`data.error` 存在 ⇒ `status:'error'` + `code`；否则 `status:'ready'` + `data`。**首帧即终态** |
| `detailLoading(key)` | 只在 `detail.key === key` 时回到 `loading`（重试用） |
| `detailReady(key, data)` / `detailFailed(key, error)` | 只在 `detail.key === key` 时落地；晚到的旧响应因此被丢弃 |
| `closeDetail()` | `detail = null`（滚动位置由页面的 paint effect 写回） |

**打开详情先取正文、最多等 150 ms**：点行（或插件页里的行）后页面先发 `skillDetail`，用 `Promise.race` 与 150 ms 计时器比速度——数据先到就 `openDetail(row, data)`，详情**首帧就是终态**；超时才 `openDetail(row)` 走上面那条 `loading` 路径，并把同一笔在飞的请求交给 `loadDetail(row, inFlight)` 复用（不发第二遍）。取数失败同样立刻带着 `error` 进详情，不让用户白等。理由是去抖：`loading` 占位（一行 `detail.loading`）与实体正文高度不同，先画占位再换正文会把正文盒下面的**包含的技能 / 版本 / 来源信息**整体下推（QA 实测 50px、`LayoutShift` 0.0074–0.0122）。**不给行加 `onPointerDown` 之类的旁路**：每行仍只有一个 `onClick`（硬约束 9）。

| `rememberDetailScroll(top)` | 只记 `detailScrollTop`（打开前调一次，此时行还在屏幕上） |
| `versionsPatch(key, check)` | 写一个 identity 的缓存：`check === null` 删掉该键，否则 `checks[key] = check`；单条在飞先写 `{phase:'checking', busy:true, installed}`，答案落地时页面再写回结果。**不碰 `refreshProgress`** |
| `checkLanded(entries)` | 按 identity 合并 `{phase, candidate, latest, versions, total, at, reason}` 并置 `busy:false`；`refreshProgress` 非空时还把已落地键从 `keys` 移除并更新 `current = total - keys.length`；**不校验当前详情是谁**——晚到的答案属于它的 identity |
| `progressSet(progress)` | 刷新轮唯一的 `refreshProgress` 写入点：`{phase:'loading'}` → `{phase:'checking', current, total}`（`current` 1-based，每次 await 前上报）→ `null` 清空；打开详情 / 重新检查这类单条检查一律不写进度 |
| `updateApplied({identity, name, path, version, fromIdentity})` | 把 `rows`/`payload` 里该 identity（或 `fromIdentity`，即被认领记录的精确键）的行的 `version` 换成 `{to}`，这两条 identity 的 verdict 各置 `{phase:'ready', candidate: version, at: now, busy:false}`；只写一个键时卡片与已装行会立刻自相矛盾；**不置 `installedDirty`**——后台重扫由页面在成功后**显式触发一次**（`load('refresh')`），避免「dirty effect + 显式重扫」各扫一遍 |

- **打开时把滚动归零**：`detailKey !== null` 的 paint effect 写 `scrollTop = 0`——页头一撤，沿用列表那个偏移会让详情从中间开始。
- 返回：`closeDetail()` + 同一个 paint effect 把 `detailScrollTop` 写回 `.skc_pageBody`，**不重拉 `list`**。
- **详情打开时页签不可见**，所以不存在「切页签」这条路径（`detail` 仍留在 store 里，返回后回到列表与页签，数据不丢）。
- **详情打开时刷新按钮不可见**，所以「页头刷新 = 关详情 + 重扫」这条路径**不可达**；返回列表后再刷新即可（`load('refresh')` 仍只在列表态执行）。
- **更新检测**（自动，见下节）：结论记在 `store.checks`（按 `source:owner:slug`），**不再**有按 `detail.key` 归属的单槽——同一技能可以被装进多个目录，结论是「按目录算」的，缓存是「按身份存」的。
- **不支持 Esc**（与市场详情一致：加全局 keydown 会让两个详情页行为分叉）。
- 开关：详情头里就是行内那一个 `EnableSwitch`，读同一份 `state.rows`；失败原因 `.skc_reason` 照旧显示在头下。

### 更新检测与页头

**检测对象**（`detectionTargets(rows)`，纯函数，按 identity 去重）：`installed` 分区里同时满足三条的行——`upstream !== null`、`symlink !== true`、`version` 非空。手工装 / 软链 / 内置行**一次请求都不发**；`upstream` 有而 `version` 空的行**整块不发请求**、直接落「无法检查更新」。

| 触发 | 查哪些 | 查询门 |
| --- | --- | --- |
| 打开详情（版本区挂载） | 那一行的 identity | **`checks[key] === undefined` 才查**（宿主 `ensureVersions`） |
| 页头「刷新」 | `installed` 分区**全部** identity，串行走完 | 无视门（强制重查） |
| 「重新检查」（版本区块按钮） | 那一行的 identity | 无视门（强制重查） |

- **进入页签不查**：宿主 `checkAllVersions` 的唯一调用点是手动刷新，我们同（2026-12-14 起）。切走再切回**也不会**重跑一轮。
- **串行**：整轮并发恒 1，按 `installed` 分区行序；`report(index + 1, total)` 在每次 await **之前**上报（**1-based**）。同一 identity 只发一次请求（`versionChecks` 的 Promise Map），多个目录装同一技能共用一份答案（**比对在渲染层按各自的 `row.version` 算**）。
- **没有预算、没有 TTL、没有 `skipped`**：宿主两者皆无；失败也是答案，不自动重试，只有「身份变了（`dropStaleVersions`）」或用户再次要求才重查。
- **更新在飞跳过**：该身份的 `update` 正在跑时不查（答案会描述被替换的版本）。
- **失败隔离**：一行失败只影响自己（`offline` / `failed`），其余行照常落答案，整轮不中止。

**页头状态位（宿主的 `updatesNote` 四态 + 刷新轮两档）**：`.skc_status` 里**只有一个 `<span>`**（宿主 `.updatesNote` 同位只有这一句，**页头不渲染任何计数**；`data-tone` 只在 info/error 时出现）。

| 态 | 条件 | 文案键 | tone |
| --- | --- | --- | --- |
| 可更新 | 本轮 `done` ∧ 至少一行「可更新」 | `status.updatesAvailable` | `info` |
| 部分失败 | `done` ∧ 无「可更新」∧ 至少一行 `offline`/`failed` | `status.updatesPartial` | `error` |
| 全部最新 | `done` ∧ 无「可更新」∧ 无 `offline`/`failed` ∧ 至少一条有答案 | `status.updatesNone` | 无 |
| 检查中（**首轮**：还没跑完任何一轮） | 本轮未 `done` ∧ 上一轮没有结论 | **不渲染** | —— |
| 检查中（**后续轮**：已有上一轮 `done` 的结论） | 本轮未 `done` ∧ 上一轮有结论 | **沿用上一轮那句文案**（不回退成空白，一轮结束就地替换） | 沿用上一轮 |
| 无对象 | 没有任何检测对象（本轮与上一轮都没有结论） | **不渲染** | —— |

优先级 **可更新 > 部分失败 > 全部最新**；任一身份还没有答案时整句不渲染（宿主 `updatesNote` 的门），由那一行的区块自己说「检查中 / 无法检查更新」。

### 版本区块五态与展开列表

渲染条件是 `row.upstream !== null && row.symlink !== true`（软链整块不渲染）。卡内恒定「一行主文案 + 一条副行」：

| 态 | 主文案 | 副行 | 卡内其它 |
| --- | --- | --- | --- |
| `checking`（无答案且 `busy`） | `detail.checking` | 无 | 按钮禁用 + 灰点 |
| 一致（候选 === `row.version`） | `detail.upToDate` | `detail.checkedAt`（`at` 格式化 `HH:MM`） | `.skc_detailVersionMark` ✓ 圆底 |
| 不一致 | `detail.newerVersion`（`可更新到 {candidate}`） | 同上 | 展开器 + 列表 |
| 上游不可达（`offline`） | `detail.checkOffline` | 无 | 无 |
| 形状不符 / 无本地版本 / 上游失败（`failed`） | `detail.checkFailed` | 无 | 无 |
| 有上次答案且 `busy`（重查中 / 更新中） | **保留上次主文案**（不闪空） | 保留上次 `at` | 按钮转 `detail.checking` / `detail.updating`，禁用 |

**候选判据**：`candidate = versions[0].version`；`candidate === row.version ⇒ 一致`，否则「可更新到 {candidate}」。命名空间被上游改名时这份答案来自读侧兜底（`market/versions` 的 `resolvedOwner`），`candidate` 仍是 `versions[0]`、五态表不变——行内标与这一块因此不会对同一行给出两个结论。**只比相等，不排序、不过滤预发布**（预发布、日期式版本号都会骗人）；代价登记在 `docs/contracts/decisions.md` 附录 R-2。

**展开列表**（只在「不一致」态出现，`.skc_detailVersionList` + `.skc_detailVersionItem`）：展开器收起态 `detail.newVersionCount`（`{count} 个新版本`）、展开态 `detail.collapse`；每行 `v{version}` + `detail.publishedAt`（`publishedAt` 格式化成 `YYYY-MM-DD`），当前版本那一行右侧挂 `market.installed` Tag；**只有第一条（候选）有 `detail.updateTo` 按钮**，其余行纯文本（中间版本能不能装判不了，给按钮就是替上游承诺）。`count` = `versions` 里排在当前 `row.version` 之前的条数，当前版本不在列表里时 `count = total`。最多列 **5 行**，超出显示尾行 `detail.moreNewVersions`。**不显示 changelog**（实测全是 `New version` 这类占位）。

### 更新动作、确认弹窗与五个结局

- **按钮**：`.skc_detailActions` 里顺序固定「更新 → 卸载 → 开关」；更新按钮**只在「不一致」态渲染**（其它态不出现，不是 disabled），`variant="outline" size="sm"` + `IconRefreshOutlineRegular size={13}`；进行中文案 `detail.updating` + `StateDot`，与开关同时禁用。
- **确认弹窗**：复用 `market-confirm.jsx` 的座位（`Modal`，`role="dialog"` + `aria-modal`）：标题 `detail.updateTitle`（`更新 {name}`）、正文 `detail.updateBody`、事实区三行（`market.factSource` / `market.factVersion` = `{from} → {to}` / `market.factInstallTo`），**外加可选第四行**「作者 A → B」（`market.factAuthor`，复用既有键）：两侧 handle 都已知且不相等时才出现，相等或缺值时不占位、不写「未知 → 未知」——上游改过命名空间的更新，这是读者唯一能看见的那一眼、按钮 `market.confirmCancel` + `detail.update`（**不默认聚焦**：焦点交给 `Modal` 的默认规则，回车不会直接替换目录）。**没有第三方信任提示、没有勾选框**；取消零请求，弹窗开合是组件局部 `useState`（**不新增 store 字段**：确认只是「不一致」态上的一个可见子态）。**写盘期间弹窗不关**（宿主 `closeDialog` 守卫）：`onConfirm` 先 await 更新请求，`updating` 时 `Modal` 的 `onClose` 被吞掉、footer 只剩一枚禁用的 `detail.updating`。
- **请求**：`api.marketUpdate({source, owner, slug, version, name, path})`——`path` 就是这一行的 `row.path`（硬约束 6 的「先认路径再写」）。

| 结局 | 服务端 | 落点 |
| --- | --- | --- |
| 成功 | `200` | 版本 Tag → `{to}`、卡面 →「已是最新版本」、展开器收起、`notice` toast（`detail.updateOk`）、正文重拉一次、列表后台重扫一次（两件事失败不报错） |
| 无法更新到 | `422` / `502` / `503` / `504` | 卡面回「不一致」+ `.skc_reason` 行（`detail.updateFailed` + `reasonKeyOf(code)`） |
| 无法移除旧版 | `500 E_INSTALL_IO` | 卡面回「不一致」+ `.skc_reason` 行（宿主的 `updateRemoveFailed` + `updateKeptDetail`：`无法移除 {from}` + `{from} 未被移除，仍在使用。`）；旧版仍在盘上，可再点更新 |
| 已恢复到 | `500 E_UPDATE_RESTORED` | 卡面回「不一致」+ `.skc_reason` 行（`detail.updateRolledBack`，带 `from`）；可再点更新（幂等） |
| 技能未安装 | `500 E_UPDATE_LOST` | `detailFailed(key, {code:'E_NOT_FOUND'})`（现有 action）+ `detail.updateLost` 行 + 触发重扫 |
| 无法确认 | `500 E_UPDATE_UNCONFIRMED` | 该 identity 的 verdict → `phase:'failed'`（卡面「无法检查更新」）+ `detail.updateUnknown` 行 + 触发重扫 |

成功**不关详情**（宿主也不关）：先就地刷 Tag，再后台重扫 + 重拉正文。这与「页头刷新 = 先关详情」不冲突——刷新是列表态的动作，更新成功是详情态的动作。

### 状态机

| 态 | 进入 | 出去 |
| --- | --- | --- |
| 无条目（= 未查过） | 目标行还没被查过 | 一轮检测 / 详情 `ensure` ⇒ `running` |
| `checking` | 请求在飞 | 成功 ⇒ 一致 / 不一致；`E_SOURCE_*` ⇒ `offline`；形状不符或上游无版本 ⇒ `failed` |
| 一致 / 不一致 | 拿到 `candidate` | 「重新检查」/ 刷新 ⇒ `running`（保留上次答案）；「不一致」可开弹窗 |
| `offline` / `failed` | 见上 | 「重新检查」/ 刷新 ⇒ `checking`（失败也是答案，不会自动重试；身份变了才由 `dropStaleVersions` 丢掉） |
| 更新中 | 弹窗确认 | 五个结局（上表）；成功后再查仍可能回到「不一致」（上游又发了新版） |

弹窗**不是**状态：它只是「不一致」上的可见子态，取消即回「不一致」——store 里不许出现两个能互相覆盖的结论字段。

### 文案（`locale/*.json`，单层扁平点号键，本页 37 个）

本页另有 4 个 `delete.{title,body,confirm,factDir}`（卸载确认弹窗用的键族，不计入上面那 37 个 `detail.*`）。**用户可见词汇统一是「卸载」**（宿主详情头那枚按钮就是 `uninstall`，用户真机对照后要求同词；键名不改——`delete.*` 是内部标识）：`delete.title`「卸载「{name}」？」/ `delete.body`「卸载后这个技能的文件会被永久移除，本机不再加载它。」/ `delete.confirm`「卸载」/ `delete.factDir`「目录」。`delete.factDir` 只给那一行路径事实当标签，**不复用** `market.factInstallTo`——本页要显示的是**将被删掉的那个目录**，「安装到」在卸载语境里是错的。`detail.{back,loading,error,retry,noBody,truncated,filesTruncated,uninstall}`（`detail.uninstallSoon` 已退役：卸载可用，按钮不再需要 title 说明；`detail.uninstall` 的值改成「卸载」/`Uninstall`，**键不动**）、版本与底部键组 `detail.{sectionVersion,checkAgain,checking,upToDate,checkedAt,newerVersion,checkOffline,checkFailed,factCodeSource,factVersion,viewRepo}`、`detail.{sectionSource,sourceBuiltin}`（`detail.back` = 「技能」/`Skills`，头部的面包屑根）、更新（11 个）`detail.{update,updating,updateTitle,updateBody,updateOk,updateFailed,updateRolledBack,updateLost,updateUnknown,updateRemoveFailed,updateKeptDetail}`（后两个 2026-12-15 按宿主 `updateRemoveFailed` / `updateKeptDetail` 抄入：旧目录搬不走时说「无法移除 {version}」+「{from} 未被移除，仍在使用。」）、版本列表（6 个）`detail.{newVersionCount,collapse,moreNewVersions,updateTo,publishedAt}`。**退役 2 个**：`detail.checkIdle`（自动检测后「尚未检查」不再是可见态）与 `detail.checkUnavailable`（语义被 `detail.checkFailed` 吸收，`upstream` 有而 `version` 空的行现在也落它）。**改文案不改键 2 个**：`detail.newerVersion` → 「可更新到 {version}」、`detail.checkFailed` → 「无法检查更新」。**漂移不新增本页文案**：弹窗那行作者变化复用 `market.factAuthor`，行内标那枚「可更新」属列表（`row.updateAvailable`），本页仍是 37 个 `detail.*`。

复用而不造同义词：`row.{enable,disable,applying,symlinkReadonly,symlinkTitle}`、`market.{detailOverview,detailFiles,factSource}` + `market.source.*`、`error.E_NOT_FOUND`。另加 6 个 `markdown.*`（`codeCopy`/`codeCopied`/`codePlain`/`codeWrap`/`codeUnwrap`/`footnotes`）：它们不是本页文案，而是宿主 `MarkdownText` 的**代码围栏与脚注 chrome**，`labels` 缺了它宿主读 `labels.code.copyLabel` 直接抛错、整篇正文回落成纯文本，所以两个详情页共用这一段。全字典键数以 `check:i18n` 输出为准（口径 = 扁平键 + `meta` 两项；形状与键族约定见 `docs/contracts/client.md` §8.3）。本页与页头相关的退役键：`detail.checkUnavailable`、`detail.checkIdle`、`status.count`、`status.offSuffix`——都不会再回来。`detail.filesTruncated` 与 `market.detailFiles` 不再上屏（文件清单已删），键留着。版本 Tag 不新增键：复用 `market.metaVersion`（`v{version}`）；作者行已不显示，`market.metaAuthor` 不再被本页读取。

### 点击边界

- 行可点只用 `AGENTS.md` 硬约束 9 的那一个手段：标题 `<button class="skc_cardTitle skc_cardOpen">` 的 `::after{inset:0}` 铺满整行 + `.skc_cardEnd{z-index:1}` 浮起；`<li>` 上不加 `onClick` / `role` / `tabIndex`，也不加 `<a>` 与第二可点区域。
- 可点的行才给 hover / active 底色（hover 只在 `@media (hover:hover)`，`:active` 是触屏唯一可靠证据），键盘走 `:focus-visible::after`；**不加 chevron、不加「点开详情」文案**。
- 详情页内部的面包屑、开关、重新检查、**更新**、**卸载**（含它的确认弹窗两枚按钮）与展开列表里那一枚「更新到 {version}」都是普通按钮，不开第二套点击层（复制入口已全部去掉）；展开列表的其它行是纯文本，**没有**点击层、没有 hover——不可点就不给反馈（硬约束 9）。
- 本页与插件页都**没有**复制入口：调用名与等宽名是可选中的纯文本，复制靠系统选区——不写 clipboard、不放按钮、不留播报位。

### 卸载技能

入口只有详情页头动作组第 2 位（`deletable(row)` 为 false 的行走不到这里：软链行该位是 `ReadonlyTag`，内置行没有动作位，`path === null` 与 `readonlyReason !== null` 同理）。点它开 `DeleteConfirm`（`skill-dialogs.jsx`，规范见 `docs/contracts/client.md` §3.9.7）：标题 `delete.title`「卸载「{name}」？」、正文 `delete.body`「卸载后这个技能的文件会被永久移除，本机不再加载它。」、**一行路径事实**（`delete.factDir`「目录」 + 要删的**目录**，与「来源信息 → 代码来源」同一次 `dirname` 推导；不复用 `market.factInstallTo`，理由见「文案」一节）、`market.confirmCancel` + `delete.confirm`（`.skc_detailDanger` 同族红）。**没有勾选框、没有信任提示**；点卸载**先关弹窗再发请求**（宿主 `confirm()` 同序），取消零请求。

| 结局 | 服务端 | 落点 |
| --- | --- | --- |
| 成功 | `200`（含 `data.ledger:'kept'`） | `closeDetail()` 回列表 + 一次 `load('refresh')` + `marketInstalledStale()`；**没有成功 toast**（宿主成功静默，靠「行消失 + 详情退回」表达），`data.ledger:'kept'` 用户不可见 |
| 被拒 | `4xx`（`E_SYMLINK_READONLY` / `E_NOT_WRITABLE` / `E_STALE_PATH` / `E_NOT_FOUND`） | 留在详情 + `.skc_reason` 一行（`reasonKeyOf(code)`）；`E_NOT_FOUND` 与 `E_STALE_PATH` 同时触发一次重扫 |
| 删目录失败 | `500 E_DELETE_IO`（文案「卸载技能目录失败：{reason}」） | 留在详情 + `.skc_reason`（带 `{reason}`）+ 建议刷新 |

进行中详情页不转骨架、不跳页，动作组三枚一起 `disabled`，按钮文案不变、不加 spinner（宿主同）。写路由的 D0–D9 与不变式见 `docs/contracts/routes.md` §3.3.4。

### 不做

版本回退仍是看板 M6 的活口：卸载可用，回退没有入口。覆盖安装走后端的更新链路（本页只给「更新」按钮），所以「重装」不是这里的事；`查看仓库 ↗`（`_meta.json` 里没有仓库地址）、编辑正文 / 重命名 / 移动（写侧只改一行 frontmatter，见 `docs/contracts/routes.md` §3.4）都没有入口；本地收藏已按 L-5 全链路退役，不是待接入口。版本列表只给候选行按钮，历史行纯文本——**不做回退**。

## 验收

- `npm run check:client` 逐字节通过；`npm run check:i18n` 的键集一致（键数以它自报为准）、`lib/**` 与 `src/client/**` 无 CJK；产物 ≤ **210000** B（上限由用户预授权：2026-11-27 的 D21 从 180000 抬到 190000，2026-11-29 抬到 195000，2026-11-30 抬到 200000，2026-12-15 抬到 210000；当前值只在 `test/bundle-contract.test.mjs` 写一次，K115 行与本文件同值）。
- K110–K115（`docs/contracts/acceptance-cases.md` 附录 D.5）、K116–K125（附录 D.7）与 K126–K136（附录 D.8）逐条绿。
- 真机三项：面包屑返回落点与打开前一致、40 KB 正文可滚且 Markdown 正常、触屏 `:active` 有底色。
