# 宿主「插件」页（DSH 0.4.0-rc.1）

> 类型：参考
> 读者：要复刻宿主「插件」页 DOM 形状与交互契约的人——改 `src/client/**` 展示壳或市场组件之前对照
> 真源：宿主产物 `app.asar` 内的 `@deepseek-ai/dsh-client-ui-plugin-manager`、`@deepseek-ai/dsh-client-ui-plugin-market`、`@deepseek-ai/dsh-client-ui-primitives`；版本、字节数、导出清单与刻度以 `docs/reference/host-baseline.json` 为机器真源
> 更新触发：宿主升级后整份重采（能用字节级 diff 证明某节形状未变时只重采指针并在正文写明依据）
> 规模上限：600
> 采集日期：2026-12-27
> 来源版本：DeepSeek Harness `0.4.0-rc.1`
> 采集方式：`scripts/asar-read.mjs` 通过 node 直读 asar 源码与 CSS Module 原文件；字节数、sha256 与导出清单查 `docs/reference/host-baseline.json`，复核跑 `npm run check:host-drift`。未另起真机做截屏或像素复量。

只描述**宿主长什么样**。我们的复刻口径在 [visual.md](../contracts/visual.md) 与 [client.md](../contracts/client.md)。

## 1 怎么采集与证据记号

### 1.1 证据记号与 asar 读法

asar 数据区起点是 `8 + headerSize`（`u32@4 = headerSize`、`u32@12 = jsonLen`、JSON 从 byte 16 起、内容区 = `8 + headerSize`），不是 `16 + jsonLen`；目录表 JSON 末尾有 align4 填充，用后者会在 `jsonLength % 4 !== 0` 时错位。用 `readAsarFile(asar, innerPath)` 直接取单个文件，`readAsarJson` 取 package.json。**中文内容一律用 node 读 asar**：`grep -a` 对 UTF-8 中文会静默漏检（历史假阴性的根因），得 0 不能证明页面没有该文案。

证据记号：`EX/` = asar 内 `dsh/node_modules/@deepseek-ai/`；`PM/` = `dsh-client-ui-plugin-manager`；`MK/` = `dsh-client-ui-plugin-market`；`PRIM/` = `dsh-client-ui-primitives`；`SHELL/` = `dsh-web-frontend/dist/assets`。CSS Module 哈希类名随构建变化，不由 npm tarball 或旧版哈希推断；宿主哈希类名不进复刻选择器。

## 2 页面骨架（单行吸顶页头 + 双栏工作区）

- 页面根是 `main` 槽里的整页，没有右侧抽屉；滚动容器 `.pageBody` 同时承载页头与正文，`overflow-y: auto; overflow-x: hidden; position: relative`。
- 页头是单行 **52px** sticky `.pageBar.pageBarWorkspace`（`--plugin-header-compact-height: 52px`）：`position: sticky; top: 0; z-index: 5; background: var(--dsw-alias-bg-base); border-bottom: 0.5px solid var(--dsw-alias-border-l3)`。内部 `.pageHead` 两列 grid `minmax(0, 1fr) auto`、`min-height: var(--plugin-header-compact-height)`、`padding-block: 8px`、`align-items: center`。
- 有多个页签时左侧是页签列表（隐藏 h1 但保留可读标题），右侧是工具条；工具条整行带 `hidden={!onInstalled}`，只服务「已安装」页签。
- 工作区工具条刷新是 `Button variant="outline" size="sm" className={css.addButton}`（高 **32px**、padding `0 12px`、13/20、`radius-md`），带 `aria-label` + `Tooltip`；进行中图标换 `StateDot state="ongoing"`，否则 `IconRefreshOutlineRegular size={13}`。
子节点始终是 `span.toolbarLabel`：checking 显示短计数 `refreshCount {current}/{total}`（`.refreshCount` 仅 `tabular-nums`），其余显示普通「刷新」；容器 `<600px` 隐藏 `.toolbarLabel` 并收成 32px 纯图标。完整播报是视觉隐藏的 `.progressAnnouncement[role=status]`。
- 市场页签内容 `.pageBody > .tabPanel`：`width:100%; max-width:calc(var(--plugin-page-content-max) + 2 * var(--plugin-market-inset))`（即 `960px + 2 * 20px`）；`margin-inline:auto; box-sizing:border-box; padding:20px 20px 48px`。内部 `.section` 竖排 flex、`gap:16px`，直接子块最大宽 960px。
- 「已安装」工作区 `.myWorkspace` 是双栏 Master-Detail：`grid-template-columns: var(--mine-sidebar-width) minmax(0, 1fr); align-items:start; gap:0`。左侧 `.navigationShell` sticky 在页头之下；窄于 768px 时为单列，选中条目后隐藏侧栏、显示详情屏与顶部返回栏。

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

源码权威文件：页面与页头 `PM/PluginManagerPage.tsx`；侧栏 `PM/MyPluginsWorkspace.tsx`（样式 `MyPluginsWorkspace.module.css`）；统一详情壳 `PM/PluginDetailShell.tsx` 与 `UnifiedPluginDetail.module.css`；市场发现页 `MK/DiscoverSection.tsx` 与 `DiscoverSection.module.css`；详情正文 `PRIM/src/client/DetailDocument.tsx` 与 `FailureNotice.tsx`；宿主字典键 `crumbRoot` / `versionTag` / `uninstallLabel` 在 `PM/PluginManagerPage.tsx` 中确有使用。

## 4 度量刻度（rc.1 源码声明值）

| 项 | 值 |
| --- | --- |
| 页面左右内缩 | `clamp(24px, 4vw, 48px)`；`max-width:767px` 固定 `20px` |
| 内容列最大宽 | `--plugin-page-content-max: 960px`；市场页签外盒 `960px + 2 * 20px` |
| 页头单行高 | `--plugin-header-compact-height: 52px`；`.pageHead` `min-height:52px; padding-block:8px` |
| 吸顶页头 | `position:sticky; top:0; z-index:5`；底色 `var(--dsw-alias-bg-base)`；底边 `.5px solid var(--dsw-alias-border-l3)` |
| 工作区侧栏宽 | `MINE_SIDEBAR_MIN = 228`、`MINE_SIDEBAR_MAX = 320`；双栏 grid `var(--mine-sidebar-width) minmax(0, 1fr)` |
| 侧栏条目（紧凑） | 图标槽 24×24，内图 22×22 `object-fit:contain`；条目 `min-height:34px`、`padding:5px 6px`、`font-size:13px; line-height:22px`；触屏 `min-height:44px`；>10 项折叠、选中项占末位槽 |
| 图标盒 | `--card-icon-size:48px`；`.cardIcon` 48 content-box、`.5px solid border-l3`、`radius-lg`；`CARD_ARTWORK_SIZE = 36` |
| 统一详情 Hero | `.hero{display:grid;grid-template-columns:minmax(260px,0.9fr) minmax(0,1.6fr);align-items:start;gap:32px 64px}`；`.icon` 48×48 `radius-md` `bg-layer-2` + `::after` `.5px border-l2`；标题 22px/1.35/500、描述 14px/1.7 secondary |
| 统一详情动作与轨 | 动作高 36px、gap 10px（coarse 44）；窄页签 38px 高、gap 28、选中 2px 底线；信息轨 260px 普通流、间距 32px 64px |
| 详情正文（primitives） | `DetailDocument` `.document` `max-height:min(560px,60vh); overflow-y:auto`；骨架 3 条 12px 高条、gap 10px；失败 `FailureNotice` `.notice` 12/18、gap 8px |
| 市场列表 / 网格容器 | `.cards{display:flex;flex-direction:column;gap:2px}`；`.card{position:relative;display:flex;align-items:center;gap:14px;margin:0 -8px;padding:8px;border-radius:var(--dsw-radius-xl)}`；无描边 |
| 市场列表图标与正文 | `.icon` 48×48、`.5px border-l3`、`radius-lg`；`<img>` 36×36 `object-fit:contain`；`.main{display:flex;flex:1;flex-direction:column;gap:2px;min-width:0}` |
| 市场列表三段 | 标题 14/20/500 单行省略；描述 13/18 tertiary、`-webkit-line-clamp:1`；元数据 12/18 tertiary；`.cardEnd{position:relative;z-index:1;display:inline-flex;flex:none;align-items:center;gap:8px}` |
| 市场工具条 | `.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}`；搜索 `.search{flex:1;min-width:120px}`；分类 `.categories{gap:6px}` |
| 市场骨架 | 单列 `.cards` 中固定 **4 行** `.card`，没有网格列；骨架条 12px 高、2s 动画、`prefers-reduced-motion` 停 |
| 弹窗 | 市场确认弹窗 `width:min(480px, calc(100vw - 32px))`；`radius-xl` |

## 5 交互与状态形状

- **市场整卡点击层级**：宿主 Discover 市场条目是 `li`（自身不是按钮、没有 `onClick`）；标题按钮 `.cardOpen` 的 `::after{content:'';position:absolute;inset:0;border-radius:var(--dsw-radius-xl)}` 铺满整卡，唯一动作位 `.cardEnd{position:relative;z-index:1}` 浮在点击层上。0.4 已安装页 `MyPluginsWorkspace` 条目则是普通 `button.entry`（`aria-current='page'` 选中），没有整卡 `::after` 层或行内开关。
- **页头无可见状态句**：0.4 的 `PluginManagerPage.module.css` 无 `updatesNote`，只有工具栏与视觉隐藏的 `.progressAnnouncement`；`refreshProgress.phase` 为 `loading` 播报列表读取、`checking` 播报当前/总数。
- **市场工具条与刷新**：Discover 顺序「市场/来源菜单 → 搜索框 → 排序菜单 → 刷新按钮」；刷新 `ghost/sm`、`aria-label`、`Tooltip`，`disabled` 跟列表 `loading`，进行中 `StateDot ongoing`。分类 chips 用 `Pill`。
- **已安装动作的跨页签**：Discover `EntryAction` 对 `status !== 'not-installed'` 且无更新目标渲染可点 `ghost/sm`（`aria-label=openInstalled`「在已安装中查看 {name}」），点击回「已安装」并定位；存在更新目标时优先 `outline/sm`「更新」。
- **统一详情正文**：`PluginDetailHero` 是身份列 + 可选 16:9 预览列的 grid；正文由 `DetailDocument` 渲染，加载三条骨架、失败 `FailureNotice` + 重试、无内容返回 `null`。宿主 `.document` 带 `max-height:min(560px,60vh)` 内滚动；复刻按我方视觉契约摊平（见 [visual.md](../contracts/visual.md)）。
- **状态与失败卡**：包卡片状态标签 `.statusTag{height:18px;padding:0 7px;font-size:10px;line-height:1}`；失败卡 `.failure` 12px 14px 内边距、`.5px` 错误色描边、`radius-lg`。

## 6 控件来源与模块映射

模块三档（seed 3 项：`@deepseek-ai/cordis`、`zod`、`@deepseek-ai/dsh-client-store`；provides 5 项：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@tanstack/react-virtual`，由 `@deepseek-ai/dsh-client-ui-react` 转发；其余为已注册 client 模块）与导出清单以 `docs/reference/host-baseline.json` 为唯一真源。primitives（`PRIM`）的 CSS 内嵌在 client.js 产物中随模块装载，应用插件必须保持 `inject` 声明完整（读未声明服务会让整页 web boot 失败）。

组件映射（宿主控件 → 我方复刻落点）：`SegmentedTabs` → 页签；`Switch` → 内置包行独立启停；`Button` → 刷新/重试/添加；`Tooltip` → 按钮提示；`Toast` → 完成通知；`StateDot` → 进行中与错误指示；`DetailDocument` + `FailureNotice` → 详情正文与失败；`PluginArtworkDefault` → 插件位无图默认图形（36 在 48 盒内）；`Modal` + `MenuItemButton` → 添加/卸载弹窗与菜单。

## 7 市场 Discover 详情与安装弹窗

### 7.1 页面与动作

页面内标题为当前来源索引名，下面是筛选栏、分类 chips、条目列表；详情替换列表时为面包屑 `backToList`、头行（48 图标 + 标题/版本 + 动作）、可选描述与兼容性提示、`PluginDetailSection`（`DetailDocument` 正文）、版本列表、来源事实表。
条目动作：存在更新目标 → `outline/sm`「更新」；否则 `status !== 'not-installed'` → `ghost/sm`「已安装 / 有新版本 / 随 DSH 提供」（`aria-label=openInstalled`，点击回已安装）；否则可安装 → `outline/sm`「安装」；不兼容且未豁免 → `outline/sm` 加 `.blocked` / `aria-disabled` + `Tooltip(noCompatibleVersion)`。安装/更新前打开确认弹窗（`Modal`），给出来源/版本/目录事实。

### 7.3 图标与来源图

宿主市场条目图标槽 48×48、`.5px solid border-l3`、`radius-lg`；内层图片宽高 36（`Icon = 36`）、`object-fit:contain`，远程图 `loading="lazy"`、`referrerPolicy="no-referrer"`；无图时画 `PluginArtworkDefault`。`PackageArtwork` 的卡片与详情图标内容同为 `CARD_ARTWORK_SIZE = 36`（行内 `ROW_ARTWORK_SIZE = 30`），图片失败保留默认图形且不撑破 48px 框。`PluginDetailSection` 只消费 Host 读取的 Markdown 文档，图标不参与正文管道。

## 8 采集边界

未对 rc.1 起隔离实例做真机像素测量、暗色截屏或 coarse 指针专项；所有像素读数来自源码 CSS 声明，不是 `getBoundingClientRect` 实测。宿主详情页 px 与 hover 色值未逐值真机采集（待真机取色），下一次升级仍需按旧法以 `--force-device-scale-factor=2` 复核 DPR 2 档的半像素描边与真实行高。仅针对本机 macOS 安装包 `app.asar`，未复量 Linux / Windows 渠道；宿主哈希类名与 React 产物内部标识符随构建变化，本文不记录。

## 验收

`npm run check:host-drift` 复核基线；`test/contracts/market-gates.test.mjs` 的 K115 检查采集来源版本与 DOM/交互/刻度结构；`test/client/styles.test.mjs` 检查样式取值对应。
