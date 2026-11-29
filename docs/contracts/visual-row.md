# 行：图标、标题、开关位与骨架

> 类型：契约
> 读者：改 `row.jsx`、`icon-tile.jsx`、`avatar.js`、`skeleton.jsx` 与 `.skc_card*` / `.skc_skeleton*` / `.skc_roTag` 规则的人
> 真源：`src/client/styles.js` 与 `src/client/row.jsx` 的取值；宿主原始取值见 `docs/reference/host-plugin-page.md`
> 更新触发：改行内尺寸、头像色板、开关位、软链标记或骨架条时，同时改 `styles.js` 与本文件
> 规模上限：300

2026-11-29 从 `docs/contracts/visual.md` 迁出 A.5 与 A.6，编号保持原值；页面级刻度（A.1–A.4、A.7–A.9）留在 `docs/contracts/visual.md`。

## 范围

行容器的刻度：行骨架、图标盒、标题与描述、标签与统计、头像色板（A.5），以及开关位、软链只读标记、骨架条（A.6）。

不覆盖：页面外壳与页头（`docs/contracts/visual.md`）、市场卡片刻度（`docs/contracts/market.md` 附录 F）、点击边界的口径（`AGENTS.md` 硬约束 9）。

## 条款

### A.5 行

```css
/* [PM-CSS] .cards / .card / .cardHead / .cardIcon / .cardMain / .titleRow / .cardTitle / .cardDesc / .cardEnd */
.skc_cards{ flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; display: flex }
.skc_card{ border-radius: var(--dsw-radius-xl); min-width: 0; margin: 0 -8px; position: relative }
/* 可点的行才给底色：hover 只在真有悬停的设备上，:active 是触屏唯一的可靠证据 */
@media (hover: hover){ .skc_card:hover{ background: var(--dsw-alias-interactive-bg-hover) } }
.skc_card:active{ background: var(--dsw-alias-interactive-bg-active) }
.skc_cardHead{ align-items: center; gap: 14px; padding: 8px; display: flex }
/* .cardIcon —— 容器逐字回归 [PM-CSS]（边框、圆角、尺寸、盒模型都是宿主的）；
   `background` / `background-clip` / `color` / `font-*` 是本插件新增的**内容层**： 底与字色由行内 `--skc-avatar-bg` / `--skc-avatar-ink` 传入（见 A.5 下方注）， 两个 fallback 供骨架态与缺值兜底。`background-clip: padding-box` 不可省： 宿主边框是半透明的（`.5px` `border-l3`），不裁到 padding box 就会被粉彩底盖掉 */
.skc_cardIcon{
  border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg);
  width: 48px; height: 48px; flex: none;
  background: var(--skc-avatar-bg, transparent); background-clip: padding-box;
  color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
  font-size: 26px; font-weight: 500; line-height: 1; text-transform: uppercase; user-select: none;
  justify-content: center; align-items: center; display: inline-flex;
}
.skc_cardMain{ flex-direction: column; flex: 1; gap: 4px; min-width: 0; display: flex }
.skc_titleRow{ flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; display: flex }
/* 行内「可更新」标：四个值取自宿主状态标（18 / 0 7 / 10px / 1），双类是为了按特异性取胜、
   不靠加载顺序（硬约束 4）；flex:none 是唯一新增值，也是行高恒 66 / 65 的唯一保证 */
.skc_statusTag.skc_statusTag{ flex: none; height: 18px; padding: 0 7px; font-size: 10px; line-height: 1 }
.skc_cardTitle{
  text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; font-weight: 500; line-height: 20px; overflow: hidden;
}
.skc_cardDesc{
  color: var(--dsw-alias-label-tertiary); display: -webkit-box;
  -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
  font-size: 13px; line-height: 18px;
}
.skc_cardEnd{ z-index: 1; flex: none; align-items: center; justify-content: flex-end; gap: 8px;
min-width: 58px; height: 28px; display: inline-flex; position: relative }
/* 整行可点 = 标题按钮铺 inset:0 的 ::after + 动作位 z-index:1 浮起；font:inherit 会冲掉字阶，故后三条必需 */
.skc_cardOpen{ flex: 0 1 auto; min-width: 0; max-width: 100%; padding: 0; border: 0; background: 0 0; color: inherit; font: inherit; text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 500; line-height: 20px }
.skc_cardOpen::after{ content: ""; border-radius: var(--dsw-radius-xl); position: absolute; inset: 0 }
.skc_cardOpen:focus-visible{ outline: none }
.skc_cardOpen:focus-visible::after{
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

/* 详情族（.skc_marketDetail / Crumb / DetailHead / DetailTitle / DetailSection / SectionTitle / Facts / Files）的语义是「详情页骨架，两个页签共用」，**不改名**；
   已安装详情只补这些。 以下刻度全部对照宿主「插件详情页」真机读数（1440×920、DPR 1，见 `docs/reference/host-plugin-page.md` §7；宿主升级后按该文件 §1 的采集环境整份重采） */
/* 整页替换时 pageBody 里只有这一个详情容器；空条只承载窗口拖动（页头没了这段不能丢），高度 = 页头预留的同一顶部内边距 + darwin 安全区，进出详情头部不跳；拖动区挂整块会吃掉选择与点击 */
.skc_detailPage{ display: flex; flex-direction: column; min-width: 0 }
.skc_detailDrag{ flex: none; height: var(--skc-page-top-inset) }
[data-platform=darwin] .skc_detailDrag{ height: calc(var(--skc-page-top-inset) + var(--dsh-frame-top-clearance, 0px)) }
/* 详情头图标 = 48 内容盒（渲染 50 / 49，按基线 DPR，与宿主详情头同）；**列表行同一颗 48 内容盒**（66 = 50 + 8×2 是行高来源，基线 DPR 2 下 65 = 49 + 8×2），只加修饰类 */
.skc_detailIcon{ width: 48px; height: 48px }
/* 头行：宿主实测图标贴左沿、动作组贴右沿、两者垂直居中（中心同为 102.5）⇒ space-between + center */
.skc_detailTop{ display: flex; justify-content: space-between; align-items: center }
/* 动作组内 gap 16 = 宿主实测；margin-left:auto 在 space-between 下是冗余保险 */
.skc_detailActions{ margin-left: auto; display: inline-flex; align-items: center; gap: 16px }
/* 图标行 → 标题组 = 20（宿主 detailMain 的 margin-top）：列 gap 32 减 12，一处来源；组内 gap 8 */
.skc_detailIntro{ display: flex; flex-direction: column; gap: 8px; margin-top: -12px }
/* 作者行 = 宿主的包名行：12/18、tertiary、mono（宿主那行用 ui-monospace 一族） */
/* 标题下那行是调用名（原作者行刻度 12/18 mono），行内 flex 贴名字；按钮压到 22 高，否则 intro 比宿主大 9.5px */
.skc_detailAuthor{ margin: 0; color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code); font-size: 12px; line-height: 18px }
/* 卸载按钮 = 红色描边 + 红字，与宿主 danger 规则逐条对应：描边色 30% 由 outline 变量注入（不是 border——border 会让高度多 2px）、红字取 error 令牌；几何（28 高 / 0 10 / 12·18 / gap 4 / 圆角 / inset 0.5px 描边）一律交给 primitives 的 sm，宿主不设 --dsh-hairline-width ⇒ 那圈描边是默认 0.5px（原来写 1px 等于粗一倍）。hover 的红雾用一条 :hover:not(:disabled) 规则以真实 background 落地（color-mix(… 8% …)），不写同名 --dsw-*（硬约束 4 / K154 的机检）——宿主是用变量绑定的，我们用等价属性，观感同值 */
.skc_detailDanger.skc_detailDanger{ --dsh-button-outline-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); color: var(--dsw-alias-state-error-primary) }
.skc_detailDanger.skc_detailDanger:disabled{ opacity: .4 }
@media (hover: hover){ .skc_detailDanger.skc_detailDanger:hover:not(:disabled){ background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent) } }
/* 正文盒只有上下两条 0.5px 发丝线（左右 none、圆角 0），色取标签主色 5% 随主题翻转（l3 约 12% 太重） */
.skc_detailBodyBox{ max-height: 60vh; padding: 12px 0; overflow-y: auto; border-top: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); border-bottom: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent) }
/* 版本区块只在市场装的技能上渲染：标题 14/20/500 + Button sm；卡片 1px 描边 + 16 内边距；✓ 圆底 32 */
.skc_detailVersionHead{ display: flex; align-items: center; justify-content: space-between; gap: 12px }
.skc_detailVersionCard{ border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); padding: 16px; display: flex; align-items: flex-start }
.skc_detailVersionRow{ display: flex; align-items: flex-start; gap: 12px; min-width: 0 }
.skc_detailVersionMark{ width: 32px; height: 32px; border-radius: 999px; flex: none; align-items: center; justify-content: center; display: inline-flex; color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent) }
.skc_detailVersionText{ display: flex; flex-direction: column; gap: 2px; min-width: 0 }
/* 卡内结论 14/22（与描述同阶）；时间那行沿用 .skc_marketScope */
.skc_detailVersionTitle{ margin: 0; font-size: 14px; line-height: 22px }
/* 展开列表：行配方取自 .skc_marketFiles li（.5px 分隔、6px 内边距、13/20）；日期仍用 .skc_marketScope（12/18 tertiary），按钮复用 Button size=sm */
.skc_detailVersionList{ display: flex; flex-direction: column; margin: 8px 0 0; padding: 0; list-style: none }
.skc_detailVersionItem{ display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: .5px solid var(--dsw-alias-border-l2); padding: 6px 0; font-size: 13px; line-height: 20px }
/* 「查看仓库」是页内普通链接（不是点击层）：右下角、13/20 tertiary、hover 变主色 */
.skc_detailRepoLink{ align-self: flex-end; display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; text-decoration: none }
@media (hover: hover){ .skc_detailRepoLink:hover{ color: var(--dsw-alias-label-primary) } }
/* 组件式行（宿主「包含的组件」实测 74 / 41 / 13.5·20·500 / 11.5·16）只给插件页用，技能页那节已删： 插件页 = .skc_detailTop/.skc_detailIcon(48 内容盒，渲染 50 / 49) + .skc_detailIntro（标题 20/28/500 + v Tag；副行 14/22 + .skc_pluginDesc 两行裁切）+ .skc_sectionHead */
.skc_sectionHead{ align-items: baseline; gap: 8px; display: flex }
.skc_pluginCount{ color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px }
/* 两行裁切只给插件页副行（技能页描述故意不裁）：1320 宽看似两行是巧合，700 宽会到三行 */
.skc_pluginDesc{ display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
/* 行高不写死：padding 10 0 = 宿主组件行的拆分（41 图标 + 20 名称 + 2 + 32 描述 + 10×2）；这行是只读信息行，
   没有点击层也没有 hover（硬约束 9：点不了就不给反馈），所以没有 .skc_callRowOpen 那套外扩 */
.skc_callRow{ display: flex; align-items: center; gap: 12px; padding: 10px 0; position: relative }
.skc_callRow + .skc_callRow{ border-top: .5px solid var(--dsw-alias-border-l2) }
.skc_pluginState{
color: var(--dsw-alias-label-secondary); white-space: nowrap; align-items: center; gap: 6px;
font-size: 13px; line-height: 20px; display: inline-flex;
}
.skc_pluginDot{ width: 6px; height: 6px; border-radius: 999px; display: inline-block; background: var(--dsw-alias-state-success-primary) }
.skc_pluginDotOff{ background: var(--dsw-alias-label-tertiary) }
.skc_callIcon{ width: 41px; height: 41px; border-radius: 12px }
.skc_callBody{ display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 }
.skc_callName{ margin: 0; font-size: 13.5px; line-height: 20px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.skc_callDesc{ margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 16px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
.skc_detailBody{ font-size: 13px; line-height: 20px }
```

> **行内「可更新」标（U27）**：标是 `.skc_titleRow` 的**直接子元素**、与宿主 `CardHead` 同构（`<div class=titleRow><button/>{tags}</div>`）；**不套外层 `<span>`**——标题行是 `align-items:center` 的 flex 容器，标作为 flex 子元素才能与标题对齐，套一层包裹会把它降级成行内内容、按基线对齐，垂直方向就不居中（宿主 `Tag` 不吃 props，所以也挂不上 tooltip；版本信息在详情页）。落在 `.skc_titleRow` 内、标题按钮**之后**，不在 `.skc_cardEnd`（那是 `z-index:1` 的动作浮层，放一枚不可点的标就是「看着能点、点了没反应」的死区）。标不设 `z-index` / `position` / `pointer-events`，也没有 `onClick` / `tabIndex` / hover，于是 `.skc_cardOpen::after` 仍画在它上面——点标的那几个像素照样进详情。`flex:none` 是本插件必须显式写的值：`.skc_titleRow` 是 `flex-wrap`，标默认可被压缩、窄屏还会换行，行高就从 66 / 65 变成 84 / 83；锁住标宽、让标题让宽（`.skc_cardOpen` 已是 `nowrap + ellipsis + min-width:0`）之后标题行仍是 20 高（标 18 < 20）。不预留标位、不加过渡。
> **行可点**：已安装行点标题即进本地详情页，实现只有上一条 `.skc_cardOpen::after` + `.skc_cardEnd{z-index:1}`（见 `AGENTS.md` 硬约束 9 与 `docs/contracts/installed-detail.md`）；不要 `<a href>`、不要第二个可点区域。行高恒 66px（基线 DPR 1；基线 DPR 2 下是 65 = 49 图标框 + 8×2，两种基线都与宿主同值）——50 图标框 = 48 内容盒 + 两侧 `.5px` 边框；内置插件块共用这一颗框。
> **行底色的现取值**：宿主用的是两个**令牌**、不是字面量——`@media (hover: hover)` 下 `.cardLink:hover` 取 `--dsw-alias-interactive-bg-hover`（亮 `rgba(38, 49, 72, .06)` = `#2631480f`，暗 `rgba(255, 255, 255, .08)` = `#ffffff14`），`.cardLink:active` 取 `--dsw-alias-interactive-bg-active`（亮 `rgba(38, 49, 72, .1)` = `#2631481a`，暗 `rgba(255, 255, 255, .14)` = `#ffffff24`）。`.skc_card:hover` 用 hover 令牌（与宿主同一个），`.skc_card:active` 用 **active** 令牌（按下比悬停深一档），与宿主两条规则逐条对应；取舍与采集读数见 `docs/contracts/decisions.md` Q-5。
> 市场卡片**复用** `.skc_cardIcon`（同一条 content-box 48 规则），其声明一字不改——改它会让「已安装」页签 11 行同时回归。来源品牌图标**不是**头像色板的第七组：它是 `src/client/market-marks.jsx` 里两段 `data:image/png;base64` 位图（16×16 显示），只在市场卡片上出现，「已安装」页签不渲染它，也不参与 `avatar.js` 的散列。

头像的两种颜色**不走样式表常量，走行内自定义属性**：`row.jsx` 渲染 `<span class="skc_cardIcon" style="--skc-avatar-bg:…;--skc-avatar-ink:…">首字母</span>`，本规则用 `var()` 取值——同一套规则因此能画六种颜色，且不新增类名、不动容器样式；色板与「技能名 → 色板下标」的 FNV-1a 散列在 `src/client/avatar.js`。
字母取名字里第一个 `\p{L}` 或 `\p{N}` 并大写（中文取首字），空名回落 `#`；头像纯装饰（`aria-hidden`），读屏只念名字；**色板不随主题变化**，深浅两套主题用的是同六个固定值。

**配色与排印对齐 skillhub.cn**，六组是站点实测值，不是我们选的：底色是该 accent 的 10%（天空那组 12%），字色是该 accent 的实色——

| # | `--skc-avatar-bg` | `--skc-avatar-ink` |
| --- | --- | --- |
| 1 | `rgba(255, 45, 85, .1)` | `#FF2D55` |
| 2 | `rgba(255, 149, 0, .1)` | `#FF9500` |
| 3 | `rgba(90, 200, 250, .12)` | `#32ADE6` |
| 4 | `rgba(175, 82, 222, .1)` | `#AF52DE` |
| 5 | `rgba(52, 199, 89, .1)` | `#34C759` |
| 6 | `rgba(0, 122, 255, .1)` | `#007AFF` |

字号与字重按站点 14/40 的比例投到 48px 盒：**17px / 700**（舍入自 16.8）；站点瓦片本身是 40×40、圆角 8px，**我们只保留自己的 48×48 与 `radius-lg`（16px）**——用户明确「除了圆角外，其他都对齐」。
⚠️ **对比度判据已主动放弃**：这六组的字母对底色约 2–3:1，低于原「≥4.5:1」，这是对齐站点换来的（登记在 `docs/contracts/decisions.md` 附录 H），不要再按 4.5:1 去「修」它。

### A.6 开关位、软链只读标记、骨架

```css
/* [PM-CSS] .bundleToggle / .toggleProgress / .progressAnnouncement —— 开关左侧 22px 预留 */
.skc_bundleToggle{ align-items: center; gap: var(--skc-toggle-gap); display: inline-flex }
.skc_toggleProgress{ width: var(--skc-progress-size); height: var(--skc-progress-size); display: inline-flex }
.skc_toggleProgress > svg{ width: 100%; height: 100% }
.skc_progressAnnouncement{
  clip-path: inset(50%); white-space: nowrap; width: 1px; height: 1px; position: absolute; overflow: hidden;
}

/* 软链只读标记（队长决策 2）：配方抄宿主 .attemptBadge，位置在 .skc_cardEnd（原开关座位） */
.skc_roTag{
  border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-3);
  color: var(--dsw-alias-label-secondary); height: 18px; padding: 0 6px;
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 11px; line-height: 18px; white-space: nowrap;
}
.skc_roTag > svg{ width: 12px; height: 12px; flex: none }

/* [PM-CSS] .skeleton* —— 加载骨架 */
.skc_skeletonFill{
  background: var(--dsw-alias-bg-skeleton);
  animation: 2s cubic-bezier(.36, 0, .64, 1) infinite skc-skeleton;
}
@keyframes skc-skeleton{ 0%{opacity:1} 40%{opacity:.6} 80%,100%{opacity:1} }
@media (prefers-reduced-motion: reduce){ .skc_skeletonFill{ animation: none } }
.skc_skeletonText{ align-items: center; height: 1lh; display: flex }
.skc_skeletonBar{ border-radius: var(--dsw-radius-xs); width: 100%; height: 12px }
.skc_skeletonHeading{ width: 48px }
.skc_skeletonTitle{ width: min(144px, 60%) }
.skc_skeletonDescription{ width: min(280px, 85%) }
/* 骨架图标：`border-color: #0000` 是宿主原文（唯一保留的透明字面量）。 `background` / `background-clip` 是本面板补的（[PM-CSS] 里没有）：`.skc_cardIcon` 现在画 `--skc-avatar-bg` 的粉彩色块，骨架态必须保持灰色、且灰底与头像一样裁到 padding box（宿主边框半透明）；这两条排在 `.skc_skeletonFill` 之后，规则顺序被改动 也漏不出彩色块 */
.skc_skeletonIcon{ border-color: #0000; background: var(--dsw-alias-bg-skeleton); background-clip: padding-box }
.skc_skeletonActions{ width: calc(36px + var(--skc-toggle-gap) + var(--skc-progress-size)); height: 20px }
```

**骨架条的宽必须有确定的父宽**：`.skc_skeletonTitle` / `Description` 是百分比宽，父级若收缩包裹（column 里 `align-self: flex-start`，宽度由内容 max-content 决定）百分比没有可参照的量，条宽解析为 0。市场卡因此只把骨架那一行拉回撑满——`.skc_marketTitleRow:has(> .skc_skeletonTitle){ align-self: stretch }`（`src/client/styles.js` 的市场块）：选择器命中骨架行，真卡那行的 `flex-start` 一字不动，取值见 `docs/contracts/market.md` 附录 F。

### 图标素材（`assets/icon.svg` / `assets/icon-180.png`）

插件图标是**平涂的「面板三行」**：墨蓝底 `#0F172A`、两行白、末行琥珀 `#F59E0B`；琥珀行右侧留白处放一枚 30% 白的 `plugin-pinwheel-outline` 水印（只描边、等比缩放、不压三行）。`viewBox` 收紧到图形自身，不靠留白凑比例。判据在 `test/icon-asset.test.mjs`（配色与三条圆角横条的指纹、自着色、无渐变、体积在宿主 256 KiB 闸内）。

`assets/icon-180.png` 是 `icon.svg` 的无头 Chrome 栅格化产物：正中心落在**第二白行**（rgb 242,243,244）而不是底板色，按「中心 = `#0F172A`」去校验会误判。

## 验收

- K22（行图标）与 K62–K74（行图标与标题）：`test/view-row.test.mjs`、`test/avatar.test.mjs`、`test/view-skeleton.test.mjs`。
- 图标盒与插件位图形：`test/plugin-icon.test.mjs`、`test/icon-asset.test.mjs`；类名总数与出处见 `docs/contracts/client.md` §3.9.2 与 `docs/contracts/visual.md` A.9。
