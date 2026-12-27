# 视觉刻度：页面、工作区、市场与行级

> 类型：契约
> 读者：改 `src/client/host-shell/layout.css`、`src/client/shared/feature.css`、展示壳与市场卡的人
> 真源：`src/client/host-shell/layout.css`、`src/client/shared/feature.css`、`src/client/host-shell/tokens.css`（由 `npm run sync:host-tokens` 生成）；宿主原始取值见 `docs/reference/host-baseline.json` 与 [host-plugin-page.md](../reference/host-plugin-page.md)
> 更新触发：宿主升级后先重采 reference，再同步改 CSS 与本文件；改任何 px / 令牌 / 类名时同批改
> 规模上限：300

## 范围

Client 半部的视觉刻度与 CSS 规则摘要。**唯一取值来源**是 `--dsw-*` 令牌与宿主 primitive；本文 px 是尺寸/字号不是颜色。不重定义 `--dsw-*`、不引第二套样式系统、宿主哈希类名不进选择器；页骨架 `skc_` 前缀，覆盖宿主 primitive 的规则由构建期按 `host-shell/primitives.ts` 白名单双写提特异性（不靠加载顺序）。颜色字面量只在三份 CSS 与 `src/client/shared/avatar.ts`（6 组色板），布局刻度经 `--skc-host-*` 取值。

## 页面外壳

### 外壳与滚动容器

```css
.skc_page{
  --skc-page-inset: clamp(24px, 4vw, 48px);
  --skc-page-top-inset: 28px;
  container: skc-page / size;
  box-sizing: border-box; height: 100%; padding: 0 var(--skc-page-inset);
  color: var(--dsw-alias-label-primary);
  display: flex; flex-direction: column; align-items: center;
}
@media (width <= 767px){ .skc_page{ --skc-page-inset: 20px } }
.skc_page > *{ flex: none; width: 100%; max-width: 960px }
.skc_pageBody{
  --skc-mine-top-offset: calc(52px + 1px);
  min-height: 0; width: calc(100% + 2 * var(--skc-page-inset)); max-width: none;
  margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding: 0;
  display: flex; flex: 1; flex-direction: column; align-items: flex-start; gap: 0;
  position: relative; overflow: hidden auto;
}
.skc_pageBody[data-workspace-desktop]{ overflow: hidden }
```

### 页头条与页头结构

```css
.skc_pageBar{
  container: plugin-page-bar / inline-size;
  position: sticky; top: 0; z-index: 5;
  width: 100%; max-width: none; margin-inline: 0;
  box-sizing: border-box; padding-inline: 20px 16px;
  background: var(--dsw-alias-bg-base);
  border-bottom: .5px solid var(--dsw-alias-border-l3);
  display: flex; flex-direction: column; align-self: flex-start;
}
.skc_pageHead{
  box-sizing: border-box; min-height: 52px; padding-block: 8px;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px;
}
.skc_pageBarWithTabs .skc_pageHeading{
  position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}
.skc_pageTabList.skc_pageTabList{
  position: relative; display: flex; justify-content: flex-start;
  width: max-content; max-width: none; min-width: 0; height: 36px;
  gap: 22px; padding: 0; margin-inline: -6px 0; border-radius: 0; background: transparent;
}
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

页头 52px 单行，无副标题、ⓘ 与可见状态句；唯一 live region 是刷新两档的视觉隐藏 `.skc_progressAnnouncement`。

### 页签内容与空错态

`skc_workspace` 用于「我的」；`skc_tabPanel` 用于「发现」，外盒上限 1000px、内边距 20px 20px 48px、gap 16px，直接子元素 `max-width:960px; width:100%`。
欢迎态 `.skc_welcome` 居中竖排、96×96 无框插画、16/24/500 标题、14/20 tertiary 提示（两态只换文案）；页面失败卡 `.skc_failure`（`role=alert` + 重试）；行内原因 `.skc_reason` 12/18 error `pre-wrap`；页脚 `.skc_footer` 13/20 tertiary。

### 响应式与收拢顺序

```css
@media (width <= 767px){
  .skc_pageHead{ gap: 12px }
  .skc_pageTabList.skc_pageTabList{ gap: 18px }
}
@container plugin-page-bar (width < 600px){
  .skc_pageBarWithTabs .skc_pageTabs{ order: 2; flex: 0 0 auto }
  .skc_pageBarWithTabs .skc_toolbar{ order: 3 }
  .skc_toolbarLabel{ display: none }
  .skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{ width: 32px; min-width: 32px; padding-inline: 0 }
}
```

## 工作区与统一详情

### 工作区与滚动

```css
.skc_workspace{
  --skc-mine-top-offset: calc(52px + 1px);
  --skc-mine-available-height: max(0px, calc(100cqh - var(--skc-mine-top-offset)));
  --skc-mine-start-inset: 10px; --skc-mine-row-inset: 6px;
  display: grid; grid-template-columns: var(--skc-mine-sidebar-width, 228px) minmax(0, 1fr);
  align-items: start; gap: 0; min-width: 0; width: 100%;
}
.skc_workspace:not([data-compact]){ height: var(--skc-mine-available-height) }
.skc_navigationShell{ position: sticky; top: var(--skc-mine-top-offset); height: var(--skc-mine-available-height) }
.skc_scrollList{ flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain }
.skc_workspaceContent{ padding: 44px 40px 40px; display: flex; flex-direction: column; gap: 20px; min-width: 0; width: 100% }
.skc_workspaceContent > *{ width: 100%; max-width: 960px; margin-inline: auto }
@media (width <= 767px){ .skc_workspaceContent{ padding: 20px 20px 40px } }
```

侧栏宽 228–320（默认 228，持久化键 `dsh.skill-panel.sidebar-width`），条目 >10 折叠、选中项进末位、左右独立滚动。

### 统一详情与 Hero

`.skc_detailHero` 48 图标盒 + 22/20 标题（≤767 降 20）+ 14/1.7 描述；动作区 `gap:10px`、按钮高 36（coarse 44）；Hero grid `minmax(260px, 0.9fr) minmax(0, 1.6fr)`；右轨 260px 普通流不 sticky，`>740` 为 `minmax(0,1fr) 260px; gap: 32px 64px`，窄容器 `ResizeObserver` 切 `SegmentedTabs`（38 高、gap 28）。
`DetailDocument` 内部滚动区摊平（`max-height:none; overflow:visible; border:0; padding:0`），仓库链接仅绝对 `http`/`https`、`target="_blank" rel="noopener noreferrer"`。

### 侧栏条目与详情控件

```css
/* [PM-CSS 0.4.0-rc.1] 工作区侧栏条目（host MyPluginsWorkspace .entry），skc_ 前缀 */
.skc_entryRow{ position: relative; display: flex; align-items: center }
.skc_entryRow[data-enabled='false'] .skc_entryLabel{ color: var(--dsw-alias-label-tertiary) }
.skc_entryRow[data-enabled='false'] .skc_entryIcon{ opacity: .65 }
.skc_entry{
  width: 100%; min-width: 0; display: flex; align-items: center; gap: 6px;
  appearance: none; box-sizing: border-box; border: 0; border-radius: var(--dsw-radius-md);
  background: transparent; background-clip: padding-box; color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; font-weight: 400; text-align: start; line-height: 22px;
  padding: 5px 6px; min-height: 34px; cursor: pointer;
}
.skc_entry[aria-current='page']{ background-color: var(--dsw-alias-interactive-bg-hover) }
@media (hover: hover){ .skc_entryRow:hover .skc_entry{ background-color: var(--dsw-alias-interactive-bg-hover) } }
@media (pointer: coarse){ .skc_entry, .skc_expand{ min-height: 44px } }
.skc_entryIcon{ position: relative; display: flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px }
.skc_entryIconImg{ display: block; width: 22px; height: 22px; object-fit: contain; border-radius: var(--dsw-radius-sm) }
.skc_updateDot{ flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary) }
.skc_roTag{ display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-tertiary) }
.skc_detailDanger{ color: var(--dsw-alias-state-error-primary) }
```

唯一点击入口是 `.skc_entry`（`type="button"`、`aria-current="page"` 选中），行内无开关、无 `<a>`、无 `::after` 覆盖层；更新提示 6×6 `.skc_updateDot`（`role="img"` + 可更新 aria-label）只由 `hasUpdateOf` 决定。启用/停用是宿主 `Button size="md" role="switch"`，软链行只渲染 `.skc_roTag`；异常态（有行内失败原因）才外露 `.skc_detailDanger`。

### 图标瓦片、骨架与欢迎态

`.skc_iconTile` 是宿主 `.cardIcon` 原样式：48 内容盒（不写 `box-sizing`）、`.5px border-l3`、radius-lg、17/700；6 组色板由 `avatar.ts` 经 `--skc-avatar-bg` / `--skc-avatar-ink` 传入，回落透明，`background-clip: padding-box`。
`.skc_pluginIconImg`/`.skc_marketIconImg`/`.skc_detailHeroImg` 均 `width:100%; height:100%; object-fit:cover; display:block`；插件位默认 `PluginArtworkDefault` 36（不挂粉彩底、不用 `Subagent`）。侧栏 24 槽内图 22×22 `contain`；远程图 `referrerPolicy="no-referrer"`。骨架复用 `.skc_iconTile` 并由 `.skc_skeletonIcon` 写灰底，2s 动画（`prefers-reduced-motion` 停）；欢迎态 96 无框插画、无按钮。

## 市场页刻度

### 列表与网格

默认 `list`（对齐宿主 Discover 行式刻度），可选 `grid`（`repeat(auto-fill, minmax(280px, 1fr))`、gap 12px）。`.skc_marketGrid` flex column gap 2px；`.skc_marketRow` 继承 `.cards` 的 `gap:14px; margin:0 -8px; padding:8px; border-radius:var(--dsw-radius-xl)`、无边框，hover 只在 `@media (hover:hover)` 下出现；图标槽 48 内图 36 `object-fit:contain`。

### 卡片、工具栏与数字段

```css
.skc_marketCard{ padding: 14px; gap: 8px; border-radius: var(--dsw-radius-xl); display: flex; flex-direction: column; align-items: stretch; position: relative; min-width: 0 }
.skc_marketCardOpen::after{ content: ""; position: absolute; inset: 0; border-radius: var(--dsw-radius-xl) }
.skc_marketCardEnd{ z-index: 1; flex: none; position: relative; display: inline-flex; align-items: center; gap: 8px }
.skc_marketTitleRow{ display: flex; align-items: flex-start; gap: 8px; min-width: 0; flex-wrap: nowrap; max-width: 100% }
.skc_marketTitleRow:has(> .skc_skeletonTitle){ align-self: stretch }
.skc_marketDesc{ margin: 0; font-size: 13px; line-height: 20px; -webkit-line-clamp: 3; -webkit-box-orient: vertical; display: -webkit-box; overflow: hidden }
.skc_marketStats{ display: grid; grid-template-columns: repeat(3, minmax(0, 72px)); font-variant-numeric: tabular-nums }
```

工具栏 `flex-wrap:wrap; align-items:center; gap:8px`；`.skc_marketSelect` 字重 500、max-width 240，`.skc_marketSelectTrailing` 的 `margin-left:-8px` **只给排序菜单**。来源位图 16×16 data-uri；三段数字按评分·下载·收藏排列、量化一位小数且 `score <= 0` 不出现评分；缺段占位不出内容、全缺不整行；作者行 `@owner/slug` 回落链。骨架 stat 56×12、tag 48×19、chip 64×26、action 64×24；弹窗宽 `min(560px,100vw-32px)` / `min(460px,100vw-32px)`。

### 市场骨架、弹窗与详情

市场骨架固定 4 行宿主线式骨架、没有网格列；详情正文用 `DetailDocument` 摊平、失败用 `FailureNotice` + `useRetryNotice`；`DeleteConfirm` 危险按钮 `.skc_detailDanger`，添加弹窗一条输入。

## 关键度量速查

| 元素 | 值 | 落点 |
| --- | --- | --- |
| 页面内缩 | `clamp(24px,4vw,48px)`（≤767 为 20px）；`.skc_pageBody` 负边距抵消 | `.skc_page` / `.skc_pageBody` |
| 内容最大宽 | 工作区内容 960px；市场 `.skc_tabPanel` 外盒 1000px、子项 960px | `.skc_workspaceContent>*` / `.skc_tabPanel` |
| 页头条 | 52px 单行、`sticky top:0 z-index:5`、`.5px` 底线、`padding-inline:20px 16px` | `.skc_pageBar` / `.skc_pageHead` |
| 标题 / 页签 | 16/24/500 占 36px；页签总高 36、gap 22（≤767 为 18）、15/20、选中 2px 下划线 | `.skc_pageTitle` / `.skc_pageTabList` |
| 刷新按钮 | 32px 高、13/20；`<600px` 容器隐藏 `.skc_toolbarLabel` 退纯图标 | `.skc_addButton` / `.skc_toolbarLabel` |
| 侧栏条目 / 图标瓦片 | 34px（coarse 44）、13/22、24 槽（内图 22 `contain`）；48 内容盒 `.5px border-l3`、17/700 | `.skc_entry` / `.skc_iconTile` |
| 原语类双写 | 源码单类 `.skc_x`，构建期按 `host-shell/primitives.ts` 白名单展开 `.skc_x.skc_x`（特异性 (0,2,0)） | `test/client/styles.test.mjs` |

## 验收

`npm run check:client`、`npm test`（`test/client/styles.test.mjs` 逐条守 CSS 取值）；像素几何、暗色与滚动停靠由 `npm run test:compat` 真机采集。
