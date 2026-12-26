# 页面外壳、页头、工作区与响应式刻度

> 类型：契约
> 读者：改 `src/client/host-shell/layout.css`、`src/client/shared/feature.css`、`host-shell/*.tsx` 展示壳与 `src/client/app/page.tsx`、`src/client/domains/installed/sidebar.tsx`、`src/client/domains/installed/detail.tsx` 的人（行级刻度在 `docs/contracts/visual-row.md`）
> 真源：`src/client/host-shell/layout.css` 与 `src/client/shared/feature.css`（`tokens.css` 由 `sync:host-tokens` 生成）的取值是最终真源，本文件与它们逐条对应；宿主侧的原始取值见 `docs/reference/host-plugin-page.md` 与 0.4.0-alpha.1 asar 源码
> 更新触发：宿主改版（先重采 reference）或改任何 px / 令牌 / 类名时，同时改对应 CSS 文件与本文件；行内元素同步改 `docs/contracts/visual-row.md`
> 规模上限：300

**编号 A.1–A.9 保持原值**，阶段 2 新增 A.10（工作区、侧栏与统一详情）；A.5 / A.6 在 `docs/contracts/visual-row.md`。阶段 3 起市场页签的容器、工具栏、list 默认视图、网格保留视图与详情原语复用见 `docs/contracts/market.md` 附录 F。

> **唯一允许的取值来源**：`--dsw-*` 令牌 + 宿主 primitive 组件。本文件里的 px 是字号/行高/尺寸刻度，不是颜色。规则体逐字来自 0.4.0-alpha.1 宿主源码（`PluginManagerPage.module.css`、`MyPluginsWorkspace.module.css`、`UnifiedPluginDetail.module.css`）或我们的阶段 2 明确适配（下文逐条标注）。**不允许在别处再声明同名 `--dsw-*` 变量。**

## 范围

页面级刻度：外壳（A.1）、滚动容器与 52px sticky 页头条（A.2）、页头结构（A.3）、页签内容（A.4）、欢迎/错误态（A.7）、响应式（A.8）、关键度量（A.9）与阶段 2 工作区 / 侧栏 / 统一详情（A.10）。行级刻度在 `docs/contracts/visual-row.md`，市场刻度在 `docs/contracts/market.md` 附录 F。

## 条款

### A.1 页面外壳

```css
/* [PM-CSS 0.4.0-alpha.1] .page —— 页面根；变量换成 --skc-*，container 名改 skc-page，其余逐字。
   --skc-page-top-inset 只留给安装详情的拖动条，0.4 页头条不再用它作顶部留白；
   页面根保留宿主左右内缩；.skc_pageBody 以负边距铺满容器，使工作区满宽贴合窗口边缘 */
.skc_page{
  --skc-page-inset: clamp(24px, 4vw, 48px);
  --skc-page-top-inset: 28px;
  --skc-progress-size: 14px;
  --skc-toggle-gap: 8px;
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
   本页阶段2起进入工作区形态：align-items:flex-start; gap:0; padding:0；跟随 0.4 不留 scrollbar-gutter。 */
.skc_pageBody{
  --skc-mine-top-offset: calc(52px + 1px);
  min-height: 0; width: calc(100% + 2 * var(--skc-page-inset)); max-width: none;
  margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding: 0;
  display: flex; flex: 1; flex-direction: column; align-items: flex-start; gap: 0;
  position: relative; overflow: hidden auto;
}
.skc_pageBody > *{ flex: none; width: 100%; max-width: none; min-width: 0 }
.skc_pageBody[data-workspace-desktop]{ overflow: hidden }

/* [PM-CSS 0.4.0-alpha.1] 宿主 .pageBody > .pageBar.pageBarWorkspace 的页头条 + 基础 .pageBar 的
   container/display/align-self；padding-inline 为宿主工作区的 20px 16px，保留 .5px 通栏底线，
   配 .skc_pageTabList 的 margin-inline:-6px 0 与 [role='tab'] 的 padding:0 6px。 */
.skc_pageBar{
  container: plugin-page-bar / inline-size;
  position: sticky; top: 0; z-index: 5;
  width: 100%; max-width: none; margin-inline: 0;
  box-sizing: border-box; padding-inline: 20px 16px;
  background: var(--dsw-alias-bg-base);
  border-bottom: .5px solid var(--dsw-alias-border-l3);
  display: flex; flex-direction: column; align-self: flex-start;
}
.skc_pageBar > .skc_pageHead{ align-self: center; width: 100%; max-width: none }
```

0.3 的克隆量测 + `data-natural` / `data-compact` / `data-measuring` 与 `--skc-header-*` / `--skc-part-*` 插值机制整条退役；页头条常驻 52px 流内高度，`--skc-mine-top-offset` = 53px 让 sticky 侧栏与返回栏落在底线之下。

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
.skc_pageBarWithTabs .skc_pageHeading{
  position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}
.skc_pageTabs{ grid-column: 1; grid-row: 1; order: 1; flex: 0 1 auto; width: auto; margin: 0; min-width: 0; display: flex }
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

### A.4 页签内容容器

- 「我的」页签渲染 `.skc_workspace`（A.10）；「发现」页签渲染 `.skc_tabPanel`：`width:100%; max-width:1000px; margin:0 auto; box-sizing:border-box; padding:20px 20px 48px; display:flex; flex-direction:column; align-items:center; gap:16px`，直接子元素 `max-width:960px; width:100%`。市场默认 list 对齐 0.4 Discover，grid 保留原网格（A.11，刻度见 `market.md` 附录 F）。

### A.7 欢迎态 / 错误态 / 行内原因 / 页脚

- 欢迎态 `.skc_welcome`：居中竖排；`.skc_welcomeArtwork` 96×96 无框浅灰蓝叠层静态 SVG 插画（仅宿主 token、`margin-bottom:12px`、无边框与方形底盒）；`.skc_welcomeTitle` 16/24/500 primary；`.skc_welcomeHint` 14/20 tertiary、`margin:8px 0 0`。两态（有技能未选中 / 暂无技能）只换文案。`.skc_workspaceContent[data-empty]` 以 `--skc-mine-available-height` 垂直居中。
- 页面级失败卡片 `.skc_failure` 保留 0.3.0 形状（`role=alert` + 重试按钮），只用于整页首次读取失败；详情正文失败改用 primitives `FailureNotice` + `useRetryNotice`（`docs/contracts/installed-detail.md`）。
- 行内失败原因 `.skc_reason` 12/18 error 色 `pre-wrap`；侧栏页脚 `.skc_footer` 13/20 tertiary（`margin:16px 6px 0`）。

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
| 页内边距 | `padding:0 var(--skc-page-inset)`（`--skc-page-inset` 为 `clamp(24px,4vw,48px)`，≤767px 时 20px）；`.skc_pageBody` 以 `width:calc(100% + 2 * var(--skc-page-inset)); margin-inline:calc(-1 * var(--skc-page-inset))` 抵消内缩铺满工作区 | `.skc_page` / `.skc_pageBody` |
| 内容最大宽 | 工作区内容 960px（`.skc_workspaceContent > *`）；市场 `.skc_tabPanel` 外盒上限 1000px，直接子元素 960px | `.skc_workspaceContent>*` / `.skc_tabPanel` |
| 页头条 | 52px 单行；`sticky top:0 z-index:5`、`bg-base`、`border-bottom:.5px solid var(--dsw-alias-border-l3)`、`padding-inline: 20px 16px`、`container: plugin-page-bar / inline-size`；darwin 收起侧栏左内距 `calc(var(--dsh-frame-leading-clearance,0px)+8px)`；页头行 `min-height:52px;padding-block:8px;grid minmax(0,1fr) auto;gap:12px`；工具条 `gap:12px` | `.skc_pageBar` / `.skc_pageHead` / `.skc_toolbar` |
| 标题 | **16px / 24px / 500**，占 36px；有页签时 `clip-path: inset(50%)` 视觉隐藏（h1 仍留给读屏） | `.skc_pageTitle` / `.skc_pageBarWithTabs .skc_pageHeading` |
| 副标题 / ⓘ | 0.4 页头已移除（`.skc_pageIntro` / `.skc_infoButton` 与 `page.intro` / `page.info*` 文案键一并退场） | —— |
| 状态播报 | 静止态**不渲染**任何可见 `updatesNote`（旧 `.skc_status` / `status.updates*` 键退役）；仅刷新两档有视觉隐藏 `.skc_progressAnnouncement`（`role="status"`，`loading` 说 `page.loading`、`checking` 说 `page.refreshChecking`），轮次结束即退出 | `.skc_progressAnnouncement` |
| 刷新按钮 | 高 **32px**、padding 0 12px、13/20、`radius-md`；工具条整行在**市场页签 `hidden={!onInstalled}`**（仍在 DOM）。刷新期间（整轮）图标换 `StateDot ongoing 13`、`aria-busy`/`disabled` 全程为真、再点无效，按钮只放短计数 `{current}/{total}`（`.skc_refreshCount` `tabular-nums`），`loading` 档仍显示「刷新」；`disabled = !loaded \|\| refreshing`。窄窗（`<600px` 容器）`.skc_toolbarLabel{display:none}`（计数一并隐藏），按钮 `width:32px;min-width:32px;padding-inline:0` 纯图标，`aria-label` 与 Tooltip 保留 | `.skc_addButton` / `.skc_refreshCount` / `.skc_toolbarLabel` |
| 添加组菜单 | 宽 **320px**（`max-width: calc(100vw - 48px)`）；菜单项高 **72px**（`box-sizing:border-box`、`gap:10px`、`padding:6px 12px`）；副行 12/18 `label-secondary` 两行截断；chevron 12px；`align="end"`；两项 | `.skc_addMenu` / `.skc_addMenuItem` / `.skc_addMenuDescription` |
| 页签总高 | **36px**；gap **22px**（≤767px gap 18）；宿主滑块隐藏；选中态 2px 下划线 `inset: auto 0 -8px`；文字 15/20（选中 500 primary / 未选 400 tertiary），min-width 44、padding 0 6px、整条 `margin-inline: -6px 0` | `.skc_pageTabList`（构建期双写）与 `[role='tab']` |
| 页签交互 | `focus-visible` 2px outline（offset 2px）与 `prefers-reduced-motion` 关闭颜色过渡 | `.skc_pageTabList.skc_pageTabList [role='tab']` |
| 区标题 | 侧栏组标题 12/18/400 tertiary；详情轨标题 14/20/500（`.skc_detailVersionHead .skc_detailRailTitle` margin 0，配 `margin-bottom:12px`） | `.skc_groupTitle` / `.skc_detailRailTitle` |
| 侧栏条目 | 高 **34px**（coarse 44）、padding 5 6、13/22、`radius-md`；图标槽 24（内图 22×22 `contain`、`radius-sm`、`PluginArtworkDefault size=22`、首字母 `22×22/11px`）、行内 gap 6；更新点 6×6 `state-business-primary` | `.skc_entry` / `.skc_entryIcon` / `.skc_updateDot`（A.5） |
| 图标瓦片 | `.skc_iconTile` 48 内容盒（content-box，无 `box-sizing`）、`.5px border-l3`、radius-lg、17/700；`.skc_marketIconImg` / `.skc_pluginIconImg` 均 100% `cover` | `docs/contracts/visual-row.md` A.6 |
| 软链标记 | 高 18px，padding 0 6px，11/18，`bg-layer-3`，图标 12px | `.skc_roTag` |
| 骨架动画 | 2s `cubic-bezier(.36,0,.64,1)` infinite，1 → .6 → 1 | `@keyframes skc-skeleton` |
| **市场页** | 容器 / 工具栏 / list 行 / grid 保留 / 详情原语化的刻度 | 见 `docs/contracts/market.md` 附录 F（本表不重复维护市场行） |
| **覆盖宿主 primitive 的规则** | 源码写单类 `.skc_x`，构建与测试加载器按 `host-shell/primitives.ts` 的 39 项白名单把选择器里的原语类自动展开为 `.skc_x.skc_x`（特异性 (0,2,0)，取值一字不改，实测 18 个原语类）；非原语类保持单类 | `test/client/styles.test.mjs` K154 |

### A.10 工作区、侧栏与统一详情（阶段 2，0.4.0-alpha.1 宿主实测）

`layout.css` 的布局刻度经 `--skc-host-*` 取值（`tokens.css` 由 `docs/reference/host-baseline.json` 生成），本节的 px 数是其计算值。

```css
.skc_workspace{
  --skc-mine-top-offset: calc(52px + 1px);
  --skc-mine-available-height: max(0px, calc(100cqh - var(--skc-mine-top-offset)));
  --skc-mine-start-inset: 10px; --skc-mine-row-inset: 6px; --skc-mine-divider: var(--dsw-alias-border-l3);
  display: grid; grid-template-columns: var(--skc-mine-sidebar-width, 228px) minmax(0, 1fr);
  align-items: start; gap: 0; min-width: 0; width: 100%;
}
.skc_workspace:not([data-compact]){ height: var(--skc-mine-available-height) }
.skc_navigationShell{ position: sticky; top: var(--skc-mine-top-offset); height: var(--skc-mine-available-height); box-sizing: border-box;
  padding-inline: var(--skc-mine-start-inset); min-width: 0; border-inline-end: .5px solid var(--skc-mine-divider) }
.skc_resizeHandle{ position: absolute; top: 0; bottom: 0; inset-inline-end: -4px; width: 8px; cursor: col-resize; z-index: 2; touch-action: none }
.skc_navigation{ position: relative; display: flex; flex-direction: column; height: var(--skc-mine-available-height); min-width: 0 }
.skc_searchHeader{ flex: none; padding-block: 14px }
.skc_searchField{ display: flex; align-items: center; flex: none; box-sizing: border-box; height: 32px;
  margin-inline: 4px; width: calc(100% - 8px); padding: 0 4px 0 0;
  border: .5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-caption) }
.skc_searchLeading{ display: inline-flex; flex: none; align-items: center; justify-content: center; width: 28px; height: 32px }
.skc_searchInput{ flex: 1; width: 0; min-width: 0; margin-inline-start: -2px; border: 0; outline: none; background: transparent;
  font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary) }
@media (pointer: coarse){ .skc_searchInput{ font-size: 16px; line-height: 24px } }
.skc_searchClear{ display: inline-flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0;
  border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer }
.skc_scrollList{ flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scroll-padding-block: 8px;
  margin-inline-end: calc(2px - var(--skc-mine-start-inset)); padding-inline-end: calc(var(--skc-mine-start-inset) - 2px); padding-block: 10px 24px }
.skc_group + .skc_group{ margin-block-start: 24px }
.skc_groupHeader{ display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 6px 8px }
.skc_groupTitle{ margin: 0; font-size: 14px; line-height: 20px; font-weight: 400; color: var(--dsw-alias-label-tertiary) }
.skc_entries{ display: flex; flex-direction: column; gap: 2px }
.skc_mobileBar{ display: flex; align-items: center; position: sticky; top: var(--skc-mine-top-offset); z-index: 2; padding: 8px 20px;
  background: var(--dsw-alias-bg-base); border-bottom: .5px solid var(--skc-mine-divider) }
.skc_back{ display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 8px; margin-inline-start: -8px; border: 0;
  border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; cursor: pointer }
@media (pointer: coarse){ .skc_back{ min-height: 44px } }
.skc_workspaceContent{ box-sizing: border-box; padding: 44px 40px 40px; display: flex; flex-direction: column; gap: 20px; min-width: 0; width: 100% }
.skc_workspaceContent > *{ width: 100%; max-width: 960px; margin-inline: auto; min-width: 0 }
.skc_workspace[data-compact] .skc_workspaceContent{ padding: 20px 20px 40px }
.skc_workspace:not([data-compact]) .skc_detailPane{
  height: var(--skc-mine-available-height); overflow-y: auto;
  scrollbar-gutter: stable; overscroll-behavior: contain;
}
```

- **双栏**：桌面 `>=768` 网格 `var(--skc-mine-sidebar-width, 228px) minmax(0,1fr)`，gap 0；默认 228，范围 228–320（`src/client/shared/workspace.ts` 的 `clampSidebarWidth`、`readSidebarWidth` / `writeSidebarWidth`，键 `dsh.skill-panel.sidebar-width`，全 try/catch、`Number.isFinite → Math.round → clamp`）。拖拽手柄 `role=separator tabIndex=0 aria-orientation=vertical aria-valuemin=228 aria-valuemax=320 aria-valuenow`，左键 `setPointerCapture` + `requestAnimationFrame` 节流；键盘 Arrow±16 / Home 228 / End 320；只在桌面非 compact 渲染。**精修批 2 起桌面 `.skc_pageBody[data-workspace-desktop]` 锁外层 `overflow:hidden`，`.skc_workspace:not([data-compact])` 与 `.skc_navigationShell` 定高 `--skc-mine-available-height`，左 `.skc_scrollList` 与右 `.skc_detailPane` 各自独立滚动**（右轨 `scrollbar-gutter:stable; overscroll-behavior:contain`；`detailPaneRef` 在 `openRow`/`openPlugin`/跨 Tab 进入时回顶）；compact 态仍由外层 `[data-skc-body]` 滚动并走 `bodyRef` 逻辑。
- **侧栏搜索**：`padding-block:14px`、高 32、`radius-md`、`.5px border-l4`、`IconSearchOutlineRegular 11`、13/18（coarse 16/24）、实时无防抖、Escape 清空、有值显示 24×24 清除按钮（`onMouseDown preventDefault` 保持焦点）；小写归一化子串匹配名称 / 描述 / 来源 / 插件名，**零 `new RegExp`**；搜索头固定 `.5px solid transparent` 底线，滚动 >0 时切 `data-scrolled` 将 `border-bottom-color` 换成 `var(--dsw-alias-border-l3)`，不插删分割线 DOM。
- **分组**：已安装 → 本地 → 内置；组距 24、组标题 14/20、头下边距 8、条目 gap 2；单组 >10 默认折叠（选中不在前 10 则占末位槽），展开按钮高 28（coarse 44）带 `aria-expanded`；搜索临时展开全部命中、隐藏展开按钮、仅留有命中的组（非搜索态也过滤 0 项空分组）；**搜索过滤掉当前选中项时右侧详情保持**。默认不自动选中首项，未选中显示欢迎态（`.skc_welcome`）。
- **紧凑 ≤767**：单列；未选中只显侧栏；选中隐藏侧栏 + 详情屏 + `.skc_mobileBar`（sticky top 53 z2、padding 8 20、底线 `.5px border-l3`、返回按钮高 32 / coarse 44 + `IconChevronLeftOutlineMedium 18`）。返回恢复列表滚动；跨 768 缩窄/拉宽按选中态切列，已选中保留详情。
- **统一详情**：`.skc_detailHeroIcon` 48×48 `radius-md` `bg-layer-2` 内描边 `.5px border-l2`；标题 22/500（≤767 20）、描述 14/1.7；动作区 gap 10、按钮高 36（coarse 44）；`.skc_detailColumns` 宽 >740 为 `minmax(0,1fr) 260px` gap `32px 64px`、`margin-top:32px`、无顶部横线（与宿主 0.4 宽屏 `.columns` 一致），右轨普通流不 sticky；≤740 由 `ResizeObserver` 切「概述 / 版本信息」下划线页签（高 38、gap 28、2px 选中下划线），选版本信息隐藏正文显示右轨。`dl.skc_detailFacts` 无分割线，代码等宽回退 `var(--dsh-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)`。详见 `docs/contracts/installed-detail.md`。

### A.11 市场页签：默认 list、可选 grid 与详情原语（阶段 3）

- `.skc_tabPanel`：`max-width:1000px; margin:0 auto; padding:20px 20px 48px; gap:16px`（内层最大宽 960px）。
- `.skc_marketToolbar`：`display:flex; flex-wrap:wrap; align-items:center; gap:8px`；来源 / 排序 / 刷新为 `ghost/sm`，搜索容器 `flex:1; min-width:120px`、输入高 32px；`.skc_marketViewSwitch{margin-left:auto}`，激活视图按钮 `aria-pressed='true'` 用 `interactive-bg-hover`。
- `.skc_marketGrid` 默认 `display:flex; flex-direction:column; gap:2px`；`[data-view='grid']` 保留 `repeat(auto-fill,minmax(280px,1fr)); gap:12px`。list 行 `.skc_marketRow`：`flex-direction:row; align-items:center; gap:14px; margin:0 -8px; padding:8px; border-radius:var(--dsw-radius-xl)`、无边框；中间标题 14/20/500 单行、描述 13/18 单行、元数据 12/18 单行；右侧动作 `z-index:1` 垂直居中（Button sm 28px）。
- list 图标槽 `.skc_marketRowIcon`：48×48 `box-sizing:border-box`、`.5px solid border-l3`、`radius-lg`；内图 `.skc_marketRowIconImg` 100% `object-fit:cover`。grid 保留原 `.skc_iconTile` + `.skc_marketIconImg`。
- 市场详情：`.skc_marketDetailDocument` 内 `DetailDocument` 区域摊平（`max-height:none; overflow:visible; border:0; padding:0`）；加载为 `DetailDocument` 骨架、失败为 `FailureNotice` + `useRetryNotice`，无旧 `.skc_marketFailure` 容器。已安装详情从市场进入的返回条 `.skc_detailBack` 为 12.5px tertiary 文本按钮。

## 验收

- `test/client/styles.test.mjs` 逐条守本表与三份 CSS 文件的取值对应；`test/client/view-page.test.mjs`、`test/client/view-skeleton.test.mjs`、`test/client/view-row.test.mjs`、`test/client/view-installed-detail.test.mjs` 守 A.2 / A.3 / A.7 / A.10 的结构面。
- A.9 / A.10 是真机复量的入口：宿主升级后先重采 `docs/reference/host-plugin-page.md`（已按 0.4.0-alpha.1 重采），再改本表与对应 CSS 文件。市场 list/grid 与详情原语化的刻度在 `market.md` 附录 F 与 `test/client/market-phase3.test.mjs` 对照。
