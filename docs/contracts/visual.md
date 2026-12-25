# 页面外壳、页头、分区与响应式刻度

> 类型：契约
> 读者：改 `src/client/styles.js`、`header.jsx`、`page.jsx`、`skeleton.jsx` 的人（行的刻度在 `docs/contracts/visual-row.md`）
> 真源：`src/client/styles.js` 的取值是最终真源，本文件与它逐条对应；宿主侧的原始取值见 `docs/reference/host-plugin-page.md`
> 更新触发：宿主改版（先重采 reference）或改任何 px / 令牌 / 类名时，同时改 `styles.js` 与本文件；行内元素（图标、标题、开关位、软链标记、骨架条）同步改 `docs/contracts/visual-row.md`
> 规模上限：300

**编号 A.1–A.9 保持原值**——`test/styles.test.mjs`、`test/view-skeleton.test.mjs` 的头注按 `A.x` 锚定本文件。2026-11-29 拆分：A.5（行）与 A.6（开关位、软链只读标记、骨架）迁入 `docs/contracts/visual-row.md`，A.10 空着不用；市场刻度（筛选栏 / 网格 / 卡片 / 详情 / 确认弹窗）在 `docs/contracts/market.md` 附录 F。

> **唯一允许的取值来源**：`--dsw-*` 令牌 + 宿主 primitive 组件。本文件里的 px 是**字号/行高/尺寸刻度**（DSH 没有 typography token，见 `HIDDER/docs/reference/settings-ui.md` §6），不是颜色。
> 所有规则体逐字来自 `[PM-CSS]`（`EX/dsh-client-ui-plugin-manager/lib/client.js` 内 `PluginManagerPage.module.css` 的 `css` 字符串）或 `SHELL/index-B_7bmv2h.css`（0.2.3-alpha.2 起 primitives 的 CSS 已不在 `.css` 文件里：它在 `SHELL/index-B8miqkaN.js` 的 `meta.stylesheets` 表上，由 renderer 在挂载时安装），只把类名前缀换成 `skc_`、把局部变量换成 `--skc-*`。**不允许在别处再声明同名 `--dsw-*` 变量。**

## 范围

页面级刻度：外壳（A.1）、滚动容器与 52px sticky 页头条（A.2）、页头单行结构（A.3）、分区（A.4）、空态与错误态（A.7）、响应式收拢顺序（A.8）、关键度量速查（A.9）。

不覆盖：行与行内元素（`docs/contracts/visual-row.md` A.5 / A.6）、市场页刻度（`docs/contracts/market.md` 附录 F）。

## 条款

### A.1 页面外壳

```css
/* [PM-CSS 0.4.0-alpha.1] .page —— 页面根；变量换成 --skc-*，container 名改 skc-page，其余逐字。
   --skc-page-top-inset 只留给安装详情的拖动条，0.4 页头条不再用它作顶部留白 */
.skc_page{
  --skc-page-inset: clamp(24px, 4vw, 48px);
  --skc-page-top-inset: 28px;
  --skc-progress-size: 14px;      /* = 宿主 --bundle-progress-size */
  --skc-toggle-gap: 8px;          /* = 宿主 --bundle-toggle-gap */
  container: skc-page / size;
  box-sizing: border-box; height: 100%; padding: 0 var(--skc-page-inset);
  color: var(--dsw-alias-label-primary);
  display: flex; flex-direction: column; align-items: center;
}
@media (width <= 767px){ .skc_page{ --skc-page-inset: 20px } }
.skc_page > *{ flex: none; width: 100%; max-width: 960px }
```

### A.2 滚动容器与页头条（52px sticky 单行）

```css
/* [PM-CSS 0.4.0-alpha.1 实测] 宿主 .pageBody 没有 scrollbar-gutter，滚动轴写作 overflow-x:hidden; overflow-y:auto。
   本页阶段1的列表容器仍保留自己的 padding/gap:32px/align-items:center（阶段2才切 workspace 的 padding/gap 0），
   但跟随 0.4 移除旧版 stable 沟槽：本页也不留 scrollbar-gutter，滚动条按浏览器默认占位。 */
.skc_pageBody{
  min-height: 0; width: calc(100% + 2 * var(--skc-page-inset));
  max-width: none; margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding: 0 var(--skc-page-inset) 48px;
  display: flex; flex: 1; flex-direction: column; align-items: center; gap: 32px;
  position: relative; overflow: hidden auto;
}
.skc_pageBody > *{ flex: none; width: 100%; max-width: 960px }

/* [PM-CSS 0.4.0-alpha.1] 宿主 .pageBody > .pageBar.pageBarWorkspace 的页头条 + 基础 .pageBar 的
   container/display/align-self。margin-inline 是本页阶段1适配：宿主 workspace 的 pageBody padding 为 0，
   那里写 0；本页仍有 --skc-page-inset 内边距，取 -inset 把页头条铺到页面边。 */
.skc_pageBar{
  container: plugin-page-bar / inline-size;
  position: sticky; top: 0; z-index: 5;
  width: calc(100cqw + 2 * var(--skc-page-inset));
  max-width: none; margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding-inline: 20px 16px;
  background: var(--dsw-alias-bg-base);
  border-bottom: .5px solid var(--dsw-alias-border-l3);
  display: flex; flex-direction: column; align-self: flex-start;
}
.skc_pageBar > .skc_pageHead{ align-self: center; width: 100%; max-width: none }
```

0.3 的克隆量测 + `data-natural` / `data-compact` / `data-measuring` 与 `--skc-header-*` / `--skc-part-*` 插值机制整条退役；页头条常驻 52px 流内高度，列表滚动范围与滚动偏移无关。

### A.3 页头结构（标题 / 操作组 / 下划线页签）

```css
/* [PM-CSS 0.4.0-alpha.1] .pageBarWorkspace > .pageHead */
.skc_pageHead{
  box-sizing: border-box; min-height: 52px; padding-block: 8px;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px;
}
[data-platform=darwin] .skc_pageBar > .skc_pageHead{ padding-top: 8px; padding-bottom: 8px }
[data-platform=darwin] [data-sidebar-collapsed] .skc_pageBar{
  padding-inline-start: calc(var(--dsh-frame-leading-clearance, 0px) + 8px);
}
.skc_pageHeading{ grid-column: 1; grid-row: 1; min-width: 0; max-width: 100% }
.skc_pageTitle{
  grid-column: 1; grid-row: 1; margin: 0; min-height: 36px; height: 36px;
  display: flex; align-items: center; font-size: 16px; font-weight: 500; line-height: 24px;
}
/* 有页签时 h1 保留给读屏，只 clip-path 收起 */
.skc_pageBarWithTabs .skc_pageHeading{
  position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}
.skc_pageTabs{ grid-column: 1; grid-row: 1; order: 1; flex: 0 1 auto; width: auto; margin: 0; min-width: 0; display: flex }
/* SegmentedTabs 是宿主 primitive：覆写全部双类，取值逐字照宿主 .pageBarWorkspace .pageTabList
   与基础 .pageTabList button[role='tab']（基础 .tabs/.tab 的 position/transition 等继续生效） */
.skc_pageTabList.skc_pageTabList{
  position: relative; display: flex; justify-content: flex-start;
  width: max-content; max-width: none; min-width: 0; height: 36px;
  gap: 22px; padding: 0; margin-inline: -6px 0; border-radius: 0; background: transparent;
}
.skc_pageTabList > span[aria-hidden='true']{ display: none }
.skc_pageTabList.skc_pageTabList [role='tab']{
  position: relative; display: flex; align-items: center; justify-content: center;
  height: 36px; flex: none; width: auto; min-width: 44px; white-space: nowrap;
  padding: 0 6px; border: 0; border-radius: 0; background: transparent;
  color: var(--dsw-alias-label-tertiary); font-size: 15px; font-weight: 400; line-height: 20px;
  transition: color 180ms ease;
}
.skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']{ color: var(--dsw-alias-label-primary); font-weight: 500 }
.skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']::after{
  content: ''; position: absolute; inset: auto 0 -8px; height: 2px; background: var(--dsw-alias-label-primary);
}
.skc_toolbar{
  grid-column: 2; grid-row: 1; order: 3; gap: 12px;
  display: flex; flex: 0 1 auto; flex-wrap: wrap; align-items: center; justify-content: flex-end;
  min-width: 0; white-space: nowrap;
}
.skc_toolbar[hidden]{ display: none }
```

副标题、ⓘ 与可见的 `updatesNote` 状态句在 0.4 页头里不再渲染；页头唯一 live region 是刷新两档的视觉隐藏 `.skc_progressAnnouncement`（`loading` 说 `page.loading`、`checking` 说 `page.refreshChecking`）。

### A.4 分区

```css
/* [PM-CSS] .installedPanel / .tabPanel / .group / .groupHead / .groupTitle */
.skc_installedPanel{ flex-direction: column; gap: 32px; display: flex }
.skc_tabPanel{ flex-direction: column; gap: 24px; display: flex }
.skc_group{ flex-direction: column; gap: 8px; display: flex }
.skc_groupHead{ align-items: center; gap: 8px; display: flex }
.skc_groupTitle{ flex: 1; margin: 0; font-size: 14px; font-weight: 500; line-height: 22px }
```

> 「更多 ›」(`.groupMore`) **P0 不实现**：三个分区都没有可展开的更多页（`PRD` 的 3.3.7 节）。

### A.7 空态 / 错误态 / 行内原因 / 页脚

```css
/* [PM-CSS] .empty / .status / .failure* / .statusWithDot / .reason / .updatesNote（0.3.0） */
.skc_empty{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }
/* 失败卡片：宿主 0.3.0 的 .failure / .failureIcon / .failureBody / .failureHead / .failureText / .failureRetry */
.skc_failure{
  display: flex; align-items: flex-start; gap: 8px; box-sizing: border-box; padding: 12px 14px;
  border: .5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent);
  border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-interactive-bg-hover-danger);
}
.skc_failureIcon.skc_failureIcon{ flex: none; margin-block: 6px; color: var(--dsw-alias-state-error-primary) }
.skc_failureBody{ flex: 1; min-width: 0; flex-direction: column; gap: 6px; display: flex }
.skc_failureHead{ flex-wrap: wrap; align-items: flex-start; gap: 4px 12px; display: flex }
.skc_failureText{
  flex: 1 1 240px; min-width: 0; margin: 0; padding-block: 4px;
  font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary);
}
.skc_failureRetry{ flex: none; white-space: nowrap }
.skc_reason{
  color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; white-space: pre-wrap;
  margin: 0; font-size: 12px; line-height: 18px;
}
/* 页脚「另有 N 个…」：取 .empty 的配方，位置在 installedPanel 末尾（PRD §3.3.7 已登记为偏离） */
.skc_footer{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }
```

> **失败卡片已跟到 0.3.0**（2026-12-14 落地，见 `docs/contracts/host-support.md` §12.4 的 Z-18）：宿主那 8 块里转写了 6 块——`.failure` 卡体、`.failureIcon`（16px 图形，`margin-block: 6px` 让它在首行居中）、`.failureBody`、`.failureHead`（重试贴右缘，文字窄于 240px 时换成下一行）、`.failureText`（`13/20` 主色）、`.failureRetry`（`flex: none` + `nowrap`）。**注意 `.skc_failureIcon` 是双类**（`.skc_failureIcon.skc_failureIcon`）：它的 `color` 属 A.9 七个受管属性，而它作为 `className` 交给的是宿主的 `IconWarningOutlineRegular`，所以按 A.9 抬到 (0,2,0)、取值不动——与 `src/client/styles.js` 逐字一致。**`.failureList` / `.failureName` / `.failureMessage` 三块有意不转写**：它们画的是「按包列出的失败行」，我们这一侧没有对应物（一次加载失败只说一句），照抄只会留下三组没人用的规则——下一轮别把它当成漏采。两处应用面：首屏失败（`page.jsx` 的 `failedFirst`，`role="alert"` 在 `.skc_failureText` 上）与市场刷新失败条（`market-panel.jsx` 的 `market.stale`，同一张卡但 `role="status"`——下面还留着上一轮答案，不该抢占播报）。

### A.8 响应式与收拢顺序（媒体查询 + 容器查询，逐字）

```css
@media (width <= 767px){
  .skc_pageHead{ gap: 12px }
  .skc_pageTabList.skc_pageTabList{ gap: 18px }
}
@container plugin-page-bar (width < 600px){
  .skc_pageBarWithTabs .skc_pageHead{ align-items: center }
  .skc_pageBarWithTabs .skc_pageHeading{ flex-basis: 100% }
  .skc_pageBarWithTabs .skc_pageTabs{ order: 2; flex: 0 0 auto }
  .skc_pageBarWithTabs .skc_toolbar{ order: 3 }
  .skc_toolbarLabel{ display: none }
  .skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{ width: 32px; min-width: 32px; padding-inline: 0 }
  .skc_toolbar{ flex-shrink: 0; max-width: 100% }
}
```

### A.9 关键度量速查（验收：直接量这些）

| 元素 | 值 | 来源 |
| --- | --- | --- |
| 页内边距 | `clamp(24px,4vw,48px)`；≤767px 时 20px | `.skc_page` |
| 内容最大宽 | 960px（`.skc_page > *` 与 `.skc_pageBody > *`；`.skc_pageBar` 是满宽页头条，自己的 `max-width:none` 优先） | `.skc_page>*` / `.skc_pageBody>*` |
| 页头条 | 52px 单行；`sticky top:0 z-index:5`、`background: var(--dsw-alias-bg-base)`、底线 `.5px solid border-l3`、`padding-inline: 20px 16px`、`container: plugin-page-bar / inline-size`；darwin 收起侧栏时左内距 `calc(var(--dsh-frame-leading-clearance,0px)+8px)`；页头行 `min-height:52px;padding-block:8px;grid minmax(0,1fr) auto;gap:12px` | `.skc_pageBar` / `.skc_pageHead` |
| 标题 | **16px / 24px / 500**，占 36px；有页签时 `clip-path: inset(50%)` 视觉隐藏（h1 仍留给读屏） | `.skc_pageTitle` / `.skc_pageBarWithTabs .skc_pageHeading` |
| 副标题 / ⓘ | 0.4 页头已移除（`.skc_pageIntro` / `.skc_infoButton` 与 `page.intro` / `page.info*` 文案键一并退场） | —— |
| 状态播报 | 静止态**不渲染**任何可见 `updatesNote`（旧 `.skc_status` / `status.updates*` 键退役）；仅刷新两档有视觉隐藏 `.skc_progressAnnouncement`（`role="status"`，`loading` 说 `page.loading`、`checking` 说 `page.refreshChecking`），轮次结束即退出 | `.skc_progressAnnouncement` |
| 刷新按钮 | 高 **32px**、padding 0 12px、13/20、`radius-md`；工具条整行在**市场页签 `hidden={!onInstalled}`**（仍在 DOM，只是不可见）。刷新期间（**整轮**）图标换 `StateDot ongoing 13`、`aria-busy` 与 `disabled` 全程为真、再点无效，**按钮只放短计数 `{current}/{total}`**（`.skc_refreshCount` 的 `tabular-nums`），`loading` 档仍显示「刷新」；`disabled = !loaded \|\| refreshing`。窄窗（`<600px` 容器）`.skc_toolbarLabel{display:none}`（计数一并隐藏），按钮 `width:32px;min-width:32px;padding-inline:0` 纯图标，`aria-label` 与 Tooltip 保留 | `.skc_addButton` / `.skc_refreshCount` / `.skc_toolbarLabel` |
| 添加组菜单 | 宽 **320px**（`max-width: calc(100vw - 48px)`）；菜单项**高 72px**（`box-sizing:border-box`、`gap:10px`、`padding:6px 12px`）；项内文字块竖排 `gap:2px`、副行 **12/18** `label-secondary`、**两行截断**（`max-height:36px` + `-webkit-line-clamp:2` + `overflow-wrap:anywhere`）；chevron 图标 **12px**；`align="end"` ⇒ 菜单右缘 = `.skc_addGroup` 右缘（实测**差 0px**，判据 \|差\| ≤ 1px）、**向左生长**（左缘比添加组左缘多出 **16px**）、菜单 `top` − 添加组 `bottom` = **+4px**；菜单项恰好**两项** | `.skc_addMenu` / `.skc_addMenu [role='menuitem']` / `.skc_addMenuItem` / `.skc_addMenuDescription`——**逐字取宿主**的 `.addMenu` / `.addMenuItem` / `.addMenuDescription`（`PluginManagerPage.module.css`）；`align="end"` 那组数真机量于 2026-11-12（K136），菜单两项与几何形态见 K148 |
| 页签总高 | **36px**；gap **22px**（≤767px `@media` 里 gap 18）；宿主滑块 `> span[aria-hidden=true]` 隐藏；选中态 2px 下划线 `inset: auto 0 -8px`、`background: label-primary`；文字 15/20（选中 500，`label-primary`；未选 400 `label-tertiary`），min-width 44、padding 0 6px、整条 `margin-inline: -6px 0` | `.skc_pageTabList`（双类）与 `[role='tab']` 覆写；宿主 0.4.0-alpha.1 的 `.pageBarWorkspace .pageTabList`（默认 md，不用 `size="sm"`） |
| 页签交互 | 宿主 workspace 页签省略下划线滑块，保留 `focus-visible` 2px outline（offset 2px）与 `prefers-reduced-motion` 关闭颜色过渡 | `.skc_pageTabList.skc_pageTabList [role='tab']` |
| 区标题 | 14px / 22px / 500 | `.skc_groupTitle` |
| 列表 gap / 行外扩 | 2px / `margin:0 -8px` | `.skc_cards` / `.skc_card` |
| 行内 gap / padding | 14px / 8px → 行高 **66px（基线 DPR 1）/ 65px（基线 DPR 2）**（图标框 50 / 49 + 8×2；内置插件块共用同一颗框，实测 head 66 / padding 8，与技能行逐字相同） | `.skc_cardHead` |
| 图标 | 外框 **50×50（基线 DPR 1）/ 49×49（基线 DPR 2）**（content-box 48 + 两侧 `.5px` 边框按基线取整，2026-11-28 真机 `getBoundingClientRect` 两档都量，与宿主 `.cardIcon` 逐像素相同）、底色 **48×48**（`background-clip: padding-box` + padding 0 ⇒ 底色 = 内容盒），`.5px` `border-l3`，`radius-lg`（16px）；**17px / 700** 大写首字母居中；**6 组** accent 10%（天空 12%）底 + accent 实色字按技能名散列，对齐 skillhub.cn，**字母对比度约 2–3:1（刻意放弃原 ≥4.5:1）** | `.skc_cardIcon`（色板与散列见 `src/client/avatar.js`，理由见 A.5 与 `decisions.md` 附录 H） |
| **插件位**（列表块 `PluginBlock` / 页头 `detailTop`） | **两处同图同尺寸**：无图标或解码失败画 `PluginArtworkDefault`（`size={36}`），框内 **36×36** 居中（宿主卡片与详情头就是这张；宿主列表行那张 `PluginArtworkSubagent` 30 不采用）。框两处同一刻度：**48 内容盒**（`radius-lg` 16 / `.5px` `border-l3`，加边框渲染 **50 / 49**（按基线 DPR），与宿主列表卡 / 详情头逐像素对齐，2026-11-28 真机两档读数）；两处都不挂粉彩底（粉彩只在画字母那一帧写） | `.skc_pluginIconImg`（与 `.skc_marketIconImg` 同挂，靠声明顺序把 100% 覆盖成 36）；**`.skc_marketIconImg` 的全局值仍是 100% 填满**，技能行与市场卡不变 |
| 名称 / 描述 | 14/20/500 · 13/18 tertiary 单行（**已安装行**；市场卡描述三行，刻度在 `docs/contracts/market.md` 附录 F） | `.skc_cardTitle` / `.skc_cardDesc` |
| 开关 | 36×20（`Switch`），左侧预留 14px + 8px | `.skc_bundleToggle` |
| 软链标记 | 高 18px，padding 0 6px，11/18，`bg-layer-3`，图标 12px | `.skc_roTag` |
| 骨架条 | 高 12px，`radius-xs`；`48px` / `min(144px,60%)` / `min(280px,85%)` / `58px×20px` | `.skc_skeleton*` |
| 骨架动画 | 2s `cubic-bezier(.36,0,.64,1)` infinite，1 → .6 → 1 | `@keyframes skc-skeleton` |
| 错误行 | `StateDot state="error"` + 13/20 tertiary 文字 + `role="alert"` + outline 重试按钮 | `.skc_failure`（0.2.3 宿主结构；0.3.0 宿主已重写成卡片，本面板未跟，见 A.7 注与 Z-18） |
| 行内失败原因 | 12px / 18px / error 色 / `pre-wrap` | `.skc_reason` |
| **市场页** | 筛选栏 / 网格 / 卡片 / 详情 / 确认弹窗的刻度 | 见 `docs/contracts/market.md` 附录 F（本表不重复维护市场行） |
| **覆盖宿主 primitive 的规则** | **一律双类选择器**（`.skc_x.skc_x`，特异性 (0,2,0)），取值一字不改；单类 `.skc_x` 只用于我们自画、不与 primitive 共用同一元素的容器 | 判据：「这条声明会不会和宿主 primitive 的类撞同一属性」（`padding` / `height` / `width` / `border-radius` / `font-size` / `color` / `background`）——会 ⇒ 必须双类，**不许靠加载顺序取胜**（`0.2.3` 起 primitives 的 CSS 由 renderer 在应用挂载时插入，可能落在我们的 `<style>` 之后，同特异性下宿主胜）。两条边界：① 双类只在**这两个类都是我们自己加在该元素上**时成立（如传给 `Button` 的 `className`），否则选择器永远匹配不上；② **不许拿宿主哈希类凑特异性**（`[class*="sm"]` / `.fH4eSq_tab` 之类）——那同时违反 `AGENTS.md` 硬约束 4 |

> 查法（那条规则的判据不是人眼过的）：`grep -nE 'className: *"skc_' src/client/*.jsx` 取「传给 primitive 的 className」集合，再在 `styles.js` 里逐个确认它们以 `.skc_x.skc_x` 形态出现；单类形态出现在该集合里即返工。
> **尺寸盒按宿主原样，不写 `box-sizing`**（宿主那套 CSS 是逐条声明的，没有全局 reset，`.cardIcon` 就是 content-box）。2026-11-09 量到的「50×50 / 行高 66px」曾被当成「盒子被撑大」，2026-11-28 真机重采（宿主 0.2.3-alpha.2、1440×920，基线 DPR 1 与 2 各跑一次，`getBoundingClientRect` + `getComputedStyle`）确认**那就是宿主原样**：content-box 48 + `.5px` 边框 ⇒ 外框 50、卡片头行高 66（基线 DPR 1，边框取整成 1px），基线 DPR 2 下则是 49 / 65（取整成 0.5px），宿主与我们两档逐像素相同；反倒是我们写了 `box-sizing: border-box`，把外框压回 48、行高压到 64，比宿主小一圈，2026-11-28 起随宿主去掉。
> 现取值：`.skc_cardIcon` 与宿主 `.cardIcon` 声明逐字一致（无 `box-sizing`），`.skc_detailIcon` 只把宽高给到 48 内容盒（渲染 50 / 49，按基线 DPR，与宿主详情头同尺寸）；改这两条前先对照 `docs/reference/host-plugin-page.md` §4 与 §7.3 的读数，回归见 `test/styles.test.mjs`。

## 验收

- `test/styles.test.mjs` 逐条守本表与 `styles.js` 的取值对应；`test/view-page.test.mjs`、`test/view-skeleton.test.mjs` 守 A.2 / A.3 / A.4 / A.7 的结构面。
- A.9 是真机复量的入口：宿主升级后先重采 `docs/reference/host-plugin-page.md`，再改本表与 `styles.js`，读数与 DPR 的配对口径见 A.9 表注。
