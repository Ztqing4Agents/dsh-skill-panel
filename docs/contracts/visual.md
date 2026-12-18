# 页面外壳、页头、分区与响应式刻度

> 类型：契约
> 读者：改 `src/client/styles.js`、`page.jsx`、`skeleton.jsx`、`header-scroll.js` 的人（行的刻度在 `docs/contracts/visual-row.md`）
> 真源：`src/client/styles.js` 的取值是最终真源，本文件与它逐条对应；宿主侧的原始取值见 `docs/reference/host-plugin-page.md`
> 更新触发：宿主改版（先重采 reference）或改任何 px / 令牌 / 类名时，同时改 `styles.js` 与本文件；行内元素（图标、标题、开关位、软链标记、骨架条）同步改 `docs/contracts/visual-row.md`
> 规模上限：300

**编号 A.1–A.9 保持原值**——`test/styles.test.mjs`、`test/view-skeleton.test.mjs` 的头注按 `A.x` 锚定本文件。2026-11-29 拆分：A.5（行）与 A.6（开关位、软链只读标记、骨架）迁入 `docs/contracts/visual-row.md`，A.10 空着不用；市场刻度（筛选栏 / 网格 / 卡片 / 详情 / 确认弹窗）在 `docs/contracts/market.md` 附录 F。

> **唯一允许的取值来源**：`--dsw-*` 令牌 + 宿主 primitive 组件。本文件里的 px 是**字号/行高/尺寸刻度**（DSH 没有 typography token，见 `HIDDER/docs/reference/settings-ui.md` §6），不是颜色。
> 所有规则体逐字来自 `[PM-CSS]`（`EX/dsh-client-ui-plugin-manager/lib/client.js` 内 `PluginManagerPage.module.css` 的 `css` 字符串）或 `SHELL/index-B_7bmv2h.css`（0.2.3-alpha.2 起 primitives 的 CSS 已不在 `.css` 文件里：它在 `SHELL/index-B8miqkaN.js` 的 `meta.stylesheets` 表上，由 renderer 在挂载时安装），只把类名前缀换成 `skc_`、把局部变量换成 `--skc-*`。**不允许在别处再声明同名 `--dsw-*` 变量。**

## 范围

页面级刻度：外壳（A.1）、滚动容器与页头条停靠（A.2）、页头（A.3）、分区（A.4）、空态与错误态（A.7）、响应式收拢顺序（A.8）、关键度量速查（A.9）。

不覆盖：行与行内元素（`docs/contracts/visual-row.md` A.5 / A.6）、市场页刻度（`docs/contracts/market.md` 附录 F）。

## 条款

### A.1 页面外壳

```css
/* [PM-CSS] .page —— 页面根；--plugin-page-inset/top-inset 换成 --skc-*，其余逐字 */
.skc_page{
  --skc-page-inset: clamp(24px, 4vw, 48px);
  --skc-page-top-inset: 28px;
  --skc-progress-size: 14px;      /* = 宿主 --bundle-progress-size */
  --skc-toggle-gap: 8px;          /* = 宿主 --bundle-toggle-gap */
  box-sizing: border-box; height: 100%; padding: 0 var(--skc-page-inset);
  color: var(--dsw-alias-label-primary);
  display: flex; flex-direction: column; align-items: center;
}
@media (width <= 767px){ .skc_page{ --skc-page-inset: 20px } }
.skc_page > *{ flex: none; width: 100%; max-width: 960px }
```

### A.2 滚动容器与页头条（含停靠机制）

```css
/* [PM-CSS] .pageBody —— scrollbar-gutter:stable 预留沟槽：否则有无滚动条时整宽元素右边缘差一个滚动条宽（无头 5px / macOS 常显 15px）；右侧恒留空沟槽是代价，不是 bug */
.skc_pageBody{
  min-height: 0;
  width: calc(100% + 2 * var(--skc-page-inset));
  max-width: none; margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding: 0 var(--skc-page-inset) 48px;
  scroll-padding-top: var(--skc-header-scroll-padding, 0px);
  display: flex; flex: 1; flex-direction: column; align-items: center; gap: 32px;
  position: relative; overflow: hidden auto; scrollbar-gutter: stable;
}
.skc_pageBody > *{ flex: none; width: 100%; max-width: 960px }

/* [PM-CSS] .pageBar —— 页头条：宽度吃掉滚动条宽度，左右外扩到页面边距外 */
.skc_pageBar{
  width: calc(100% + 2 * var(--skc-page-inset) + var(--skc-page-scrollbar-width, 0px));
  max-width: none; margin-inline: calc(-1 * var(--skc-page-inset));
  box-sizing: border-box; padding-inline: var(--skc-page-inset);
  display: flex; flex-direction: column; align-self: flex-start;
  position: relative; container: skc-page-bar / inline-size;
}
.skc_pageBar > .skc_pageHead{ align-self: center; width: 100%; max-width: 960px }

/* 量测副本（隐藏、脱离流） */
.skc_pageBody > .skc_pageBar[data-measuring]{
  visibility: hidden; pointer-events: none; margin: 0; position: absolute; top: 0; left: 0;
}
/* 停靠本体 */
.skc_pageBody > .skc_pageBar[data-natural]{ z-index: 2; pointer-events: none; position: sticky; top: 0 }
.skc_pageBar[data-natural] .skc_pageHead{
  height: var(--skc-header-rest-height);
  clip-path: inset(0 0 max(0px, calc(var(--skc-header-rest-height) - var(--skc-header-paint-height))) 0);
  pointer-events: auto; position: relative;
}
.skc_pageBar[data-natural] .skc_pageHeading{ display: contents }
.skc_pageBar[data-natural] [data-skc-header-part]{
  left: var(--skc-part-x); top: var(--skc-part-y); width: var(--skc-part-width);
  pointer-events: auto; margin: 0; position: absolute;
}
.skc_pageBar[data-natural] .skc_pageTabs{ z-index: 2; pointer-events: none }
.skc_pageBar[data-natural] .skc_pageTabList{ pointer-events: auto }
/* 不透明底：滚过的内容不能透到页头下面 */
.skc_pageBar[data-natural]:before{
  content: ""; height: var(--skc-header-paint-height, var(--skc-header-rest-height));
  background: var(--dsw-alias-bg-base); pointer-events: none; position: absolute; inset: 0 0 auto;
}
/* 紧凑态：横跨整行页面的 .5px 分隔线 */
.skc_pageBar[data-natural][data-compact]:after{
  content: ""; inset-inline: 0; height: var(--skc-header-compact-height);
  box-sizing: border-box; border-bottom: .5px solid var(--dsw-alias-border-l3);
  position: absolute; top: 0;
}
```

### A.3 页头（标题 / 副标题 / ⓘ / 操作组 / 页签）

```css
/* [PM-CSS] .pageHead —— macOS 额外让出框架标题栏安全区 */
.skc_pageHead{
  box-sizing: border-box; padding-top: var(--skc-page-top-inset);
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 16px;
}
[data-platform=darwin] .skc_pageHead{
  padding-top: calc(var(--skc-page-top-inset) + var(--dsh-frame-top-clearance, 0px));
}

.skc_pageHeading{ order: 1; min-width: 0; max-width: 100% }
.skc_pageTitle{ margin: 0; font-size: 20px; font-weight: 500; line-height: 28px }
.skc_pageIntro{
  color: var(--dsw-alias-label-secondary);
  align-items: center; gap: 4px; margin: 4px 0 0; font-size: 13px; line-height: 20px; display: flex;
}
.skc_infoButton{ width: 20px; height: 20px; color: var(--dsw-alias-label-caption); flex: none; padding: 0 }

.skc_toolbar{
  white-space: nowrap; flex-wrap: wrap; flex: 0 auto; order: 2;
  justify-content: flex-end; align-items: center; gap: 8px 16px; min-width: 0; display: flex;
}
.skc_toolbar[hidden]{ display: none }

/* 状态文案：宿主页头用的是 .updatesNote（12/18 tertiary），不是 .status（13/20）——见附录 B-1。
   宿主这一格只有一个元素、一句话（更新提示，没有计数）：.skc_status 逐条等于它（不含 display/flex 之类的盒模型改造） */
.skc_status{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 12px; line-height: 18px }
/* 同一元素的三种颜色：无色态就是上面的 tertiary，只有 info/error 换色。
   info 取 business-primary（宿主那条提示的蓝），error 取 error-primary（与 .skc_detailDanger 同一个令牌）；零新增色值 */
.skc_status[data-tone="info"]{ color: var(--dsw-alias-state-business-primary) }
.skc_status[data-tone="error"]{ color: var(--dsw-alias-state-error-primary) }

/* 按钮尺寸：宿主 .addButton / .addPrimary / .addMore 共用 */
.skc_addButton, .skc_addPrimary, .skc_addMore{ border-radius: var(--dsw-radius-md); height: 32px; padding: 0 12px; font-size: 13px; line-height: 20px }

/* 「＋ 添加技能 ⌄」分裂按钮（P0 禁用态，队长决策 3） */
.skc_addGroup{ flex: none; align-items: stretch; display: inline-flex }
.skc_addPrimary{ border-top-right-radius: 0; border-bottom-right-radius: 0 }
.skc_addMore{ border-left: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 30%, transparent); border-top-left-radius: 0; border-bottom-left-radius: 0; width: 32px; padding: 0 }

/* 添加菜单（逐字取宿主 `.addMenu` / `.addMenu [role=menuitem]` / `.addMenuItem` / `.addMenuDescription`；数值见 A.9） */
.skc_addMenu{ width: 320px; max-width: calc(100vw - 48px) }
.skc_addMenu [role='menuitem']{ height: 72px; box-sizing: border-box; gap: 10px; padding: 6px 12px }
.skc_addMenuItem{ display: flex; flex-direction: column; gap: 2px; white-space: normal }
.skc_addMenuDescription{ display: -webkit-box; max-height: 36px; overflow: hidden; overflow-wrap: anywhere; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); -webkit-box-orient: vertical; -webkit-line-clamp: 2 }

/* 页签容器 */
.skc_pageTabs{ flex: 100%; order: 3; display: flex } .skc_pageTabList{ width: fit-content; min-width: 240px }
```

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

### A.8 响应式与收拢顺序（容器查询，逐字）

```css
/* [PM-CSS] 紧凑态（非停靠路径的兜底外观） */
.skc_pageBar[data-compact]:not([data-natural]){ --skc-page-top-inset: 16px; padding-bottom: 16px }
[data-platform=darwin] .skc_pageBar[data-compact]:not([data-natural]) .skc_pageHead{
  padding-top: var(--skc-page-top-inset);
}
[data-platform=darwin] [data-sidebar-collapsed] .skc_pageBar[data-compact]:not([data-natural]) .skc_pageHead{
  --skc-page-top-inset: 8px;
  padding-top: calc(var(--skc-page-top-inset) + var(--dsh-frame-top-clearance, 0px));
}
.skc_pageBar[data-compact]:not([data-natural]):after{
  content: ""; inset-inline: 0; border-bottom: .5px solid var(--dsw-alias-border-l3);
  pointer-events: none; position: absolute; bottom: 0;
}
.skc_pageBar[data-compact]:not([data-natural]) .skc_pageHead{ align-items: center }
.skc_pageBar[data-compact]:not([data-natural]) .skc_pageIntro{ display: none }
.skc_pageBarWithTabs[data-compact]:not([data-natural]) .skc_pageHeading{
  clip: rect(0 0 0 0); white-space: nowrap; width: 1px; height: 1px; position: absolute; overflow: hidden;
}
.skc_pageBarWithTabs[data-compact]:not([data-natural]) .skc_pageTabs{ flex: none; order: 1 }

/* 容器查询：< 600px —— 页签与图标操作共用一行，标签退化，按钮收成 32px 方图标 */
@container skc-page-bar (width < 600px){
  .skc_pageBarWithTabs .skc_pageHead{ align-items: center } .skc_pageBarWithTabs .skc_pageHeading{ flex-basis: 100% }
  .skc_pageBarWithTabs .skc_pageTabs{ flex: none; order: 2 } .skc_pageBarWithTabs .skc_toolbar{ order: 3 }
  .skc_toolbarLabel{ display: none }
  .skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{ width: 32px; min-width: 32px; padding-inline: 0 }
  .skc_toolbar{ flex-shrink: 0; max-width: 100% }
}
@container skc-page-bar (width < 372px){ .skc_pageTabList{ min-width: 0 } }
```

### A.9 关键度量速查（验收：直接量这些）

| 元素 | 值 | 来源 |
| --- | --- | --- |
| 页内边距 | `clamp(24px,4vw,48px)`；≤767px 时 20px | `.skc_page` |
| 内容最大宽 | 960px（`page` 与 `pageBody` 的直接子元素） | `.skc_page>*` |
| 页头顶部留白 | 28px；darwin 加 `--dsh-frame-top-clearance`（=48px） | `.skc_pageHead` |
| 大标题 | 20px / 28px / 500 | `.skc_pageTitle` |
| 副标题 | 13px / 20px / `label-secondary` | `.skc_pageIntro` |
| ⓘ | 20×20 盒，图标 11px，与副标题 gap 4px | `.skc_infoButton` |
| 状态文案 | 静止态：**12px / 18px** / `label-tertiary`；有更新 `business-primary`、失败 `error-primary`；窄窗（`<600px` 容器）里它整行下沉：`.skc_toolbar .skc_status{order:3;flex-basis:100%;min-width:0;white-space:normal}`（宿主 `@container plugin-page-bar` 第 8 条；只作用于工具条内，别给全局 `.skc_status` 加）。**刷新期间那个 span 换成视觉隐藏的播报**（`loading` 说 `page.loading`、`checking` 说 `page.refreshChecking`），可见那句消失——宿主是**一个 span 换 class**，`role="status"` 恒在它身上（0.2.3 没有、0.3.0 才有），`data-tone` 只在可见那一档 | `.skc_status[data-tone]` / `.skc_progressAnnouncement`（= 宿主 `.updatesNote` / `.progressAnnouncement`；页头只有这一句） |
| 刷新按钮 | 高 32px，padding 0 12px，13px/20px，`radius-md`；**只在「已安装」页签出现**（页头工具条整行 `hidden={!onInstalled}`，市场页签没有这一行）。刷新期间（**整轮**：列表 + 逐版检查 + 400ms 下限）图标换 `StateDot ongoing 13`、`aria-busy` 与 `disabled` 全程为真、进行中再点无效，**文案只放短计数 `{current}/{total}`**（`.skc_refreshCount` 的 `tabular-nums`；长句只进状态位的隐藏播报），`loading` 档仍显示「刷新」；`disabled` 在列表未到手或重扫中时成立 | `.skc_addButton` / `.skc_refreshCount` |
| 添加组菜单 | 宽 **320px**（`max-width: calc(100vw - 48px)`）；菜单项**高 72px**（`box-sizing:border-box`、`gap:10px`、`padding:6px 12px`）；项内文字块竖排 `gap:2px`、副行 **12/18** `label-secondary`、**两行截断**（`max-height:36px` + `-webkit-line-clamp:2` + `overflow-wrap:anywhere`）；chevron 图标 **12px**；`align="end"` ⇒ 菜单右缘 = `.skc_addGroup` 右缘（实测**差 0px**，判据 \|差\| ≤ 1px）、**向左生长**（左缘比添加组左缘多出 **16px**）、菜单 `top` − 添加组 `bottom` = **+4px**；菜单项恰好**两项** | `.skc_addMenu` / `.skc_addMenu [role='menuitem']` / `.skc_addMenuItem` / `.skc_addMenuDescription`——**逐字取宿主**的 `.addMenu` / `.addMenuItem` / `.addMenuDescription`（`PluginManagerPage.module.css`）；`align="end"` 那组数真机量于 2026-11-12（K136），菜单两项与几何形态见 K148 |
| 页签总高 | **34px** = 30px tab + 2px×2（`SegmentedTabs size="sm"`） | primitives 包内的 `SegmentedTabs.module.css` 的 `.fH4eSq_tabs[data-size=sm] .fH4eSq_tab{height:30px}` + `[data-size=sm]{--segmented-tabs-inset:2px}`（0.3.0-rc.1 读数；0.2.3 的 `j-N4uq_*` 与更早的 `_tabs_1lga9_1` 都已失效） |
| 页签文字 | 14px / 20px，选中 500（sm 档） | `.fH4eSq_tab`（0.3.0-rc.1；`padding: 0 12px`、`height: 34px`，sm 档覆盖成 30px） |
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

- `test/styles.test.mjs` 逐条守本表与 `styles.js` 的取值对应；`test/view-page.test.mjs`、`test/view-skeleton.test.mjs`、`test/header-scroll.test.mjs` 守 A.2 / A.4 / A.7 的结构面。
- A.9 是真机复量的入口：宿主升级后先重采 `docs/reference/host-plugin-page.md`，再改本表与 `styles.js`，读数与 DPR 的配对口径见 A.9 表注。
