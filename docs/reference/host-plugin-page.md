# 宿主「插件」页（DSH 0.4.0-alpha.1）

> 类型：参考
> 读者：要复刻宿主页面形状的人——改 `src/client/styles.js`、`src/client/app/page.tsx` 或 `src/client/domains/market/card.tsx` 等市场组件之前对照本节读数
> 真源：宿主产物本身（`app.asar` 内的 `@deepseek-ai/dsh-client-ui-plugin-manager`、`@deepseek-ai/dsh-client-ui-plugin-market` 与 `@deepseek-ai/dsh-client-ui-primitives`）；本文只是 0.4.0-alpha.1 的采集副本
> 更新触发：宿主升级后**默认整份重采**，不在旧表上打补丁；能用字节级 diff 证明某节形状未变时，只重采指针与读数并写明依据
> 规模上限：600
> 采集日期：2026-12-25
> 来源版本：DeepSeek Harness `0.4.0-alpha.1`（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`，整包 **248 513 279 B**；`dsh/package.json` 的 `version` 与 `dsh-client-ui-plugin-manager` / `dsh-client-ui-plugin-market` 两包版本同为 `0.4.0-alpha.1`）
> 采集方式：本轮用 `scripts/asar-read.mjs` 通过 node 直读 asar 目录与源码（`src/client/**`、CSS Module 原文件）并逐项计算字节数与 sha256 前 12 位；**读数全部是 0.4.0-alpha.1 源码声明值 / 产物字节数**，未另起真机做截屏或像素复量。0.3 的旧读数不沿用，整份替换。

只描述**宿主长什么样**。我们的复刻口径在 `docs/contracts/visual.md`、`docs/contracts/visual-row.md` 与 `docs/contracts/market.md` 附录 F。

## 1 怎么采集与证据记号

### 1.1 证据记号与 asar 读法

asar 数据区起点是 `8 + headerSize`（`u32@4 = headerSize`、`u32@12 = jsonLen`、JSON 从 byte 16 起、内容区 = `8 + headerSize`），不是 `16 + jsonLen`；目录表 JSON 末尾有 align4 填充，用后者会在 `jsonLength % 4 !== 0` 时错位。
asar 是「头部 JSON + 拼接内容」的容器，不是目录；用 `readAsarFile(asar, innerPath)` 可直接取单个文件，用 `readAsarJson(asar, innerPath)` 取 package.json。**中文内容一律用 node 读 asar**：`grep -a` 对 UTF-8 中文会静默漏检（历史假阴性的根因），得 0 不能证明页面没有该文案。

本轮产物读数（均为 asar 内实际字节）：

| 证据 | 路径 | 字节数 | sha256 前 12 位 |
| --- | --- | --- | --- |
| 插件页源码 | `EX/dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx` | 112 776 B | `d2bb3f6be065` |
| 插件页样式 | `EX/dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css` | 57 918 B / 2 642 行 | `4ffaac8edeac` |
| 侧栏样式 | `EX/dsh-client-ui-plugin-manager/src/client/MyPluginsWorkspace.module.css` | 12 835 B / 621 行 | `0503fd4ae2f5` |
| 统一详情样式 | `EX/dsh-client-ui-plugin-manager/src/client/UnifiedPluginDetail.module.css` | 8 449 B / 487 行 | `a17a70dc5276` |
| 插件页产物 | `EX/dsh-client-ui-plugin-manager/lib/client.js` | 500 032 B | `663c69e5c6b6` |
| 插件页状态机 | `EX/dsh-client-ui-plugin-manager/src/client/manager-store.ts` | 82 525 B / 1 668 行 | `edcf30e297fb` |
| 市场 Discover 源码 | `EX/dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx` | 39 221 B / 816 行 | `e18abcd16770` |
| 市场 Discover 样式 | `EX/dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css` | 7 402 B / 461 行 | `953ab908b5a0` |
| 市场详情区 | `EX/dsh-client-ui-plugin-market/src/client/PluginDetailSection.tsx` | 2 970 B | `b483b8084df8` |
| 市场产物 | `EX/dsh-client-ui-plugin-market/lib/client.js` | 98 000 B | `7f1523f7db53` |
| primitives 产物 | `EX/dsh-client-ui-primitives/lib/client.js` | 1 665 986 B | `39202d5cf6a7` |
| 前端 shell JS | `EX/dsh-web-frontend/dist/assets/index-DhkunP1Z.js` | 459 874 B | `01a0a5ac1cb0` |
| primitives 与 react 桥 | `EX/dsh-client-ui-react/lib/client.js` | 766 B | `e1b2914bddcc` |

证据记号：`EX/` = asar 内 `dsh/node_modules/@deepseek-ai/`；`PM/` = `dsh-client-ui-plugin-manager`；`MK/` = `dsh-client-ui-plugin-market`；`PRIM/` = `dsh-client-ui-primitives`；`SHELL/` = `dsh-web-frontend/dist/assets`。CSS Module 的哈希类名前缀随构建而变，**不由 npm tarball 或旧版哈希推断**。

ASCII 探针（`grep -ac` 于整包 asar，仅作「组件仍在」的存在性检查，不等于页面未改形）：`AddPluginMenu` = 4、`InstallDialog` = 6、`--bundle-progress-size` = 4、`data-plugin-item` = 8、`data-plugin-bar` = 2；旧 `updatesNote` = **0**（0.4 页头不再有可见状态句，见 §5）。

## 2 页面骨架（0.4 单行吸顶页头 + 双栏工作区）

- 页面根是 `main` 槽里的整页，没有右侧抽屉；滚动容器 `.pageBody` 同时承载页头与正文，`overflow-y: auto; overflow-x: hidden; position: relative`。
- 页头是**单行 52px 高的 sticky `.pageBar.pageBarWorkspace`**：`position: sticky; top: 0; z-index: 5; background: var(--dsw-alias-bg-base); border-bottom: 0.5px solid var(--dsw-alias-border-l3)`。内部 `.pageHead` 是两列 grid：`minmax(0, 1fr) auto`，`min-height: var(--plugin-header-compact-height)`（52px）、`padding-block: 8px`、`align-items: center`。
- 有多个页签时左侧是页签列表（隐藏 h1 但保留可读标题），右侧是工具条；工具条是 `display:flex; flex-wrap:wrap; align-items:center; gap: 8px 16px`。`.toolbar` 整行带 `hidden={!onInstalled}`：工具条只服务「已安装」页签，市场页签不渲染它（市场自己的筛选工具栏在面板内，见 §4）。
- 工作区工具条的刷新是 `Button variant="outline" size="sm" className={css.addButton}`（`.addButton` 覆盖为高 **32px**、padding `0 12px`、字号 13/20、`radius-md`），带 `aria-label` + `Tooltip`；进行中图标换 `StateDot state="ongoing"`，否则 `IconRefreshOutlineRegular size={13}`。子节点始终是 `span.toolbarLabel`：checking 阶段显示短计数 `refreshCount {current}/{total}`（`.refreshCount` 仅 `font-variant-numeric: tabular-nums`），其余显示普通「刷新」；只有容器 `<600px` 才隐藏 `.toolbarLabel` 并把按钮收成 32px 纯图标。完整播报是视觉隐藏的 `.progressAnnouncement[role=status]`（`position:absolute; width:1px; height:1px; clip-path:inset(50%)`）。
- 页面正文 `.pageBody` 默认 `align-items:center; gap:24px; padding:0 var(--plugin-page-inset) 48px`；当子节点是 `.myWorkspace`、`.tabPanel` 或 `.tabPage` 时改为 `align-items:flex-start; gap:0; padding:0`，且 `--plugin-header-compact-height: 52px`。
- 市场页签内容 `.pageBody > .tabPanel`：`width:100%; max-width:calc(960px + 2 * 20px); margin-inline:auto; box-sizing:border-box; padding:20px 20px 48px`。内部 `.section` 是竖排 flex、`gap:16px`，直接子块最大宽 960px。
- 「已安装」工作区 `.myWorkspace` 是双栏 Master-Detail：`grid-template-columns: var(--mine-sidebar-width) minmax(0, 1fr); align-items:start; gap:0`。左侧 `.navigationShell` sticky 在页头之下，右侧 `.detailPane` 随外层 `.pageBody` 滚动。窄于 768px 时为单列，选中条目后隐藏侧栏、显示详情屏与顶部返回栏。

## 3 稳定钩子与源码位置

| 钩子 / 入口 | 落点 |
| --- | --- |
| `data-plugin-panel` | 页面根（渲染在 `main` 槽） |
| `data-plugin-body` | 滚动容器 |
| `data-plugin-bar` | 吸顶页头容器 |
| `data-plugin-header-part="title\|toolbar\|tabs"` | 现役页头三段（0.4 TSX 无 `intro`） |
| `data-plugin-highlight` / `data-plugin-status` | 已安装侧栏条目高亮与状态（`MyPluginsWorkspace` 的 `.entryRow`） |
| `data-plugin-item` / `data-plugin-item-detail` | 侧栏基础条目 id / 外置条目详情根 |
| `data-plugin-detail` / `data-plugin-row-detail` | 包详情与组件行详情 |
| `data-plugin-versions` / `data-plugin-name` | 版本区 / 包名 |
| `data-plugin-preview` / `data-plugin-preview-skeleton` | 统一详情 16:9 预览位与占位 |
| `data-detail-document` | primitives `DetailDocument` 根 |
| `data-discover-toolbar` | 市场「发现」页工具条（`MK/DiscoverSection.tsx`） |
| `data-market-entry` / `data-market-detail` / `data-market-version` | 市场条目卡、详情、版本行 |

源码权威文件：页面与页头 `PM/PluginManagerPage.tsx`；侧栏 `PM/MyPluginsWorkspace.tsx`（样式 `MyPluginsWorkspace.module.css`）；统一详情壳 `PM/PluginDetailShell.tsx` 与 `UnifiedPluginDetail.module.css`；市场发现页 `MK/DiscoverSection.tsx` 与 `DiscoverSection.module.css`；详情正文 `PRIM/src/client/DetailDocument.tsx` 与 `FailureNotice.tsx`。

## 4 度量刻度（0.4.0-alpha.1 源码声明值）

| 项 | 值 |
| --- | --- |
| 页面左右内缩 | `clamp(24px, 4vw, 48px)`；`max-width:767px` 固定 `20px` |
| 内容列最大宽 | `--plugin-page-content-max: 960px`；市场页签外盒 `960px + 2 * 20px = 1000px` |
| 页头单行高 | 工作区形态 `--plugin-header-compact-height: 52px`；`.pageHead` `min-height:52px; padding-block:8px` |
| 吸顶页头 | `position:sticky; top:0; z-index:5`；底色 `var(--dsw-alias-bg-base)`；底边 `.5px solid var(--dsw-alias-border-l3)` |
| 工作区侧栏宽 | `MINE_SIDEBAR_MIN = 228`、`MINE_SIDEBAR_MAX = 320`（`navigation-store.ts`）；CSS 默认计算 `calc(212px + 6px + 10px) = 228px`；拖拽手柄 8px 命中带 |
| 侧栏条目（紧凑） | 图标槽 24×24，内图 22×22 `object-fit:contain`；条目 `min-height:34px`、`padding:5px 6px`、`font-size:13px; line-height:22px`、圆角 `radius-md`；触屏 `min-height:44px`；大于 10 项折叠，选中项占末位槽 |
| 已安装工作区（0.4 现役） | `.myWorkspace` 双栏 grid（`--mine-sidebar-width` + `minmax(0,1fr)`），左 `.navigationShell` 内 `.entryRow` 普通按钮条目，右 `.detailPane` 统一详情。PM CSS 里仍保留 `.cards/.card/.cardHead/.cardBody/.cardEnd` 等旧规则，但 `PluginManagerPage.tsx` 对它们零引用，不能当作 0.4 已安装布局；`.cardIcon` 仍被 `DetailTop` 引用 |
| 图标盒 | `--card-icon-size:48px`；`.cardIcon` 宽高 48px content-box、`.5px solid border-l3`、圆角 `radius-lg`；宿主 `CARD_ARTWORK_SIZE=36` 表示图内容尺寸 36×36（现役引用在 `DetailTop`） |
| 统一详情 Hero | `.hero{display:grid;grid-template-columns:minmax(260px,0.9fr) minmax(0,1.6fr);align-items:start;gap:32px 64px}`；`.icon{width:48px;height:48px;margin-bottom:14px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}`，`::after` 为 `.5px solid var(--dsw-alias-border-l2)`；标题 22px/1.35/500、描述 14px/1.7 secondary |
| 统一详情动作与页签 | 动作高 36px、gap 10px（`pointer:coarse` 改 44px）；窄页签下划线 38px 高、gap 28、选中 2px 底线；信息轨宽 260px、普通流、间距 32px 64px、上边距 32px |
| 失败提示（primitives） | `FailureNotice` `.notice`：`display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 12px; border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-module-platform); font-size:12px; line-height:18px` |
| 详情正文（primitives） | `DetailDocument` `.document`：`max-height:min(560px,60vh); overflow-y:auto; border-block:0.5px solid var(--dsw-alias-border-l1); scrollbar-gutter:stable; padding:12px 0`；骨架 3 条 12px 高条、`gap:10px`；`long` `min(480px,90%)`、`short` `min(240px,50%)` |
| 市场列表 / 网格容器 | `MK/DiscoverSection.module.css` `.cards{display:flex;flex-direction:column;gap:2px}`；`.card{position:relative;display:flex;align-items:center;gap:14px;margin:0 -8px;padding:8px;border-radius:var(--dsw-radius-xl)}`；无描边 |
| 市场列表图标与正文 | `.icon{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg)}`；`<img>` 内容 36×36、`object-fit:contain`（宿主实测；我方图标 48 框内全幅 `cover`）；`.main{display:flex;flex:1;flex-direction:column;gap:2px;min-width:0}` |
| 市场列表三段 | 标题 14px/20px/500 单行省略；描述 13px/18px tertiary、`-webkit-line-clamp:1`；元数据 12px/18px tertiary；`.cardEnd{position:relative;z-index:1;display:inline-flex;flex:none;align-items:center;gap:8px}` |
| 市场工具条 | `.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}`；搜索 `.search{flex:1;min-width:120px}`（`Input` 高 32px）；来源/排序/刷新都是 `ghost/sm` 图标或菜单按钮；分类 `.categories{display:flex;flex-wrap:wrap;align-items:center;gap:6px}` |
| 市场详情 / 事实表 | `.detail{display:flex;flex-direction:column;gap:16px}`；面包屑 12.5px tertiary；头 `display:flex;align-items:center;gap:14px`；标题 20px/28px/500；描述 14px/22px secondary；区块 `gap:12px; margin-top:16px`；事实表行 `min-height:44px; padding:8px 2px; border-bottom:.5px solid border-l2` |
| 市场骨架 | 单列 `.cards` 中固定 **4 行** `.card`，没有网格列；骨架条高 12px、margin `4px 0`、圆角 `radius-xs`、底色 `bg-skeleton`；标题条宽 `min(144px,60%)`、描述条 `min(280px,85%)`；动画 2s、`prefers-reduced-motion` 停；每行 `.icon.skeletonFill` 48 槽 + `.main` 内两条 `.skeletonBar`。我方 grid 视图的 6 卡骨架是本地保留，不是宿主形状 |
| 弹窗 | 市场确认弹窗 `width:min(480px, calc(100vw - 32px))`；`radius-xl`；内边距由 Modal primitive 给出 |

## 5 交互与状态形状

- **市场整卡点击层级**：宿主 Discover 的市场条目是 `li`（自身不是按钮、没有 `onClick`）；标题按钮 `.cardOpen` 的 `::after{content:'';position:absolute;inset:0;border-radius:var(--dsw-radius-xl)}` 铺满整卡，唯一的动作位 `.cardEnd{position:relative;z-index:1}` 浮在点击层上。CSS 里没有第二个 `z-index` 层；标签、数字、描述都在点击层下面。0.4 已安装页的 `MyPluginsWorkspace` 条目则是普通 `button.entry`（选中 `aria-current='page'`），没有整卡 `::after` 层或行内开关。
- **页头无可见状态句**：0.4.0-alpha.1 的 `PluginManagerPage.module.css` 中 `updatesNote` 不存在（asar 探针 0），页头只有工具栏与视觉隐藏的 `.progressAnnouncement`；`refreshProgress.phase` 为 `loading` 时播报列表读取，`checking` 时播报当前/总数。
- **市场工具条与刷新**：Discover 工具条顺序是「市场/来源菜单 → 搜索框 → 排序菜单 → 刷新按钮」；刷新按钮 `ghost/sm`、`aria-label`、`Tooltip`，`disabled` 跟列表 `loading`，进行中 `StateDot ongoing`。分类 chips 是 `Pill`；点击固定调用筛选动作。
- **市场列表视图（0.4 Discover 默认）**：左侧 48px 图标槽（内图 36×36 `contain`）；中间三行（标题 14/20/500、单行描述 13/18、单行元数据 12/18）；右侧动作按钮 `Button size="sm"` 高 28px、垂直居中。行悬停只在 `@media (hover: hover)` 给 `interactive-bg-hover` 底色。
- **已安装动作的跨页签**：宿主 Discover 的 `EntryAction` 对 `status !== 'not-installed'` 且无更新目标的状态渲染可点的 `ghost/sm` 按钮（`aria-label` 为 `openInstalled`「在已安装中查看 {name}」/ `View {name} in Installed`），点击后回到「已安装」页签并定位到同一插件/条目详情；它不再是禁用的死按钮。若存在更新目标，仍优先给 `outline/sm` 的「更新」按钮。
- **统一详情正文**：宿主 `PluginDetailHero` 是身份列 + 可选 16:9 预览列的 grid；详情页正文由 `DetailDocument` 渲染，加载为三条骨架、失败为 `FailureNotice` + 重试、无内容返回 `null`。宿主自己的 `DetailDocument` `.document` 带 `max-height:min(560px,60vh)` 内滚动；复刻时按我们的视觉契约选择摊平（见 `docs/contracts/installed-detail.md`）。
- **刷新与安装状态**：宿主包卡片状态标签 `.statusTag{height:18px;padding:0 7px;font-size:10px;line-height:1}`；失败卡片 `.failure{display:flex;align-items:flex-start;gap:8px;padding:12px 14px;border:.5px solid color-mix(error 18%, transparent);border-radius:var(--dsw-radius-lg);background:interactive-bg-hover-danger}`；图标 16px、文字在首行垂直居中。

## 6 控件来源与模块表

0.3.0 起浏览器 seed 固定 3 项：`@deepseek-ai/cordis`、`zod`、`@deepseek-ai/dsh-client-store`（`SHELL/index-DhkunP1Z.js` 的 `staticModules`）。React 相关 5 项由 `@deepseek-ai/dsh-client-ui-react` 通过 `provides` 提供：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@tanstack/react-virtual`；其 client.js 产物为 766 B。React 19.3.1 与 `@deepseek-ai/dsh-client-ui-primitives` 的 1 665 986 B 产物是独立注册的 client 模块，primitives 的 CSS 内嵌在自己的 client.js 产物中随模块装载。应用插件必须保持 `inject` 声明完整（读未声明的服务会让整页 web boot 失败）。

## 7 市场 Discover 详情与安装弹窗（0.4.0-alpha.1 源码）

### 7.1 页面与动作

- 页面内标题为当前来源索引名，下面是筛选栏、分类 chips、条目列表；详情替换列表时为面包屑 `backToList`、头行（48 图标 + 标题/版本 + 动作）、可选描述与兼容性提示、`PluginDetailSection`（`DetailDocument` 正文）、版本列表、来源事实表。
- 条目动作：存在更新目标（`version.update` 且兼容或豁免）→ `outline/sm`「更新」；否则 `status !== 'not-installed'` → `ghost/sm`「已安装 / 有新版本 / 随 DSH 提供」，`aria-label=openInstalled`，点击回已安装；否则可安装 → `outline/sm`「安装」；不兼容且未豁免 → `outline/sm` 加 `.blocked`、`aria-disabled` 与 `Tooltip(noCompatibleVersion)`。安装/更新前打开确认弹窗（`Modal`），弹窗内给出来源/版本/目录事实。
- 版本行给出版本号、默认/预发布/已安装/不兼容标签；可用更新动作在右侧；`pluginMarket` 的字典含刷新、搜索、来源、排序、分类、详情标题与失败文案等。

### 7.3 图标与来源图

- 宿主市场条目的图标槽是 48×48、`.5px solid border-l3`、`radius-lg`；内层图片内容宽高 36（`Icon = 36`），`object-fit: contain`，远程图 `loading="lazy"` 且 `referrerPolicy="no-referrer"`；无图时画 `PluginArtworkDefault`。
- 插件页 `PackageArtwork` 的卡片与详情图标内容同为 `CARD_ARTWORK_SIZE = 36`（行内组件 `ROW_ARTWORK_SIZE = 30`），图片失败保留默认图形且不撑破 48px 框。
- 市场详情的事实表与版本列表关系：`PluginDetailSection` 只消费 Host 读取的 Markdown 文档，图标不参与正文管道。

## 8 采集边界（本轮未做）

- 未对 0.4.0-alpha.1 起隔离实例做真机像素测量、暗色截屏或 coarse 指针专项；本轮所有像素读数来自源码 CSS 声明，不是 `getBoundingClientRect` 实测。下一次升级仍需按旧法以 `--force-device-scale-factor=2` 复核 DPR 2 档的半像素描边与真实行高。
- 未复量宿主 Linux / Windows 渠道；只针对本机 macOS 安装包的 `app.asar`。
- 宿主 hash 类名、React 产物内部标识符随构建变化，本文不记录它们；复刻选择器只允许使用 `skc_` 前缀与本节稳定 `data-*` 钩子。

## 验收

- `test/contracts/market-gates.test.mjs` 的 K115 检查采集来源版本、文件字节 / 哈希、0.4 单行 52px 页头、市场 Discover 刻度与本文结构；`test/client/styles.test.mjs` 检查 `styles.js` 与 `docs/contracts/visual.md` 与 `docs/contracts/visual-row.md` 的取值对应。
