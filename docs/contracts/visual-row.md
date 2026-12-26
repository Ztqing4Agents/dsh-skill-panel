# 行级刻度：侧栏条目、图标瓦片与详情控件

> 类型：契约
> 读者：改 `src/client/domains/installed/sidebar.tsx`、`src/client/host-shell/discover-shell.tsx`、`src/client/shared/avatar.ts`、`src/client/domains/installed/detail.tsx` 与 `.skc_entry*` / `.skc_iconTile` / `.skc_skeleton*` / `.skc_roTag` 规则的人
> 真源：`src/client/host-shell/layout.css`、`src/client/shared/feature.css` 与 `src/client/host-shell/master-detail.tsx`、`discover-shell.tsx`、`src/client/domains/installed/detail.tsx` 的取值；宿主原始取值见 `docs/reference/host-plugin-page.md` 与 0.4 宿主源码
> 更新触发：改行级类名、尺寸、颜色或控件形态时同步改本文件；页面级刻度在 `docs/contracts/visual.md`
> 规模上限：300

**编号 A.5 / A.6 保持原值**：A.5 行级（现为侧栏条目 + 详情控件），A.6 骨架与欢迎态。阶段 2 起旧的 `.skc_card*` 单栏卡片行整套退役，本文件不再保留其刻度。

## 范围

行级刻度：侧栏条目与详情控件（A.5）、图标瓦片 / 骨架 / 欢迎态（A.6）。页面级刻度与工作区布局在 `docs/contracts/visual.md`。

## 条款

### A.5 侧栏条目与详情控件

```css
/* [PM-CSS 0.4.0-alpha.1] 工作区侧栏条目（host MyPluginsWorkspace .entry），skc_ 前缀 */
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
.skc_entryLetter{
  display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
  border-radius: var(--dsw-radius-sm); background: var(--skc-avatar-bg, transparent);
  color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
  font-size: 11px; font-weight: 700; line-height: 1; text-transform: uppercase;
}
.skc_updateDot{ flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary) }
.skc_expand{ box-sizing: border-box; width: 100%; height: 28px; margin-top: 2px; padding: 0 6px; border: 0;
  border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary);
  font: inherit; font-size: 12px; line-height: 20px; text-align: start; cursor: pointer }
```

- **唯一点击入口**是行按钮 `.skc_entry`（`type="button"`、`aria-current="page"` 选中、`aria-label` 为标题）；行内**没有开关**、没有 `<a>`、没有第二个可点区、没有 `::after` 覆盖层。停用行只靠 `data-enabled=false` 把文字降为 tertiary、图标透明度 `.65`。
- 更新提示是 **6×6** 的 `.skc_updateDot`（`role="img"` + `aria-label`「可更新」），位于标题之后、窄屏右箭头之前，不是绝对定位；只由 `hasUpdateOf(row, checks)` 决定。
- 搜索、分组折叠、拖拽手柄的页面级刻度在 `visual.md` A.10；本地持久化键 `dsh.skill-panel.sidebar-width`（228–320，默认 228）。

**详情控件（`src/client/domains/installed/detail.tsx`）**

- 启用 / 停用是宿主 `Button size="md" role="switch"`：已启用 `IconDisableOutlineRegular` +「停用技能」，未启用 `IconEnableFillMedium` +「启用技能」，进行中 `StateDot ongoing`；`aria-checked` 反映 `row.enabled`，`aria-label` 走 `row.enable` / `row.disable`。它是普通按钮，不是整行点击层。
- 软链行只有 `.skc_roTag`（`span`，含 `IconLinkOutlineRegular` 12 与 `title` 说明真实路径），不渲染开关或卸载菜单。
- 详情动作区按钮高 36（coarse 44）；「更多」锚点是 36×36 outline 按钮（coarse 44），菜单项 `MenuItemButton danger` + `IconTrashOutlineRegular`；只有异常态（有行内失败原因）才直接外露 `.skc_detailDanger` 危险按钮。

### A.6 图标瓦片、骨架与欢迎态

```css
.skc_iconTile{
  border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg);
  width: 48px; height: 48px; flex: none;
  background: var(--skc-avatar-bg, transparent); background-clip: padding-box;
  color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
  font-size: 17px; font-weight: 700; line-height: 1; text-transform: uppercase; user-select: none;
  justify-content: center; align-items: center; display: inline-flex;
}
.skc_marketIconImg{ border-radius: calc(var(--dsw-radius-lg) - .5px); width: 100%; height: 100%; object-fit: cover; display: block }
.skc_pluginIconImg{ width: 100%; height: 100%; object-fit: cover }
.skc_skeletonFill{ background: var(--dsw-alias-bg-skeleton); animation: 2s cubic-bezier(.36, 0, .64, 1) infinite skc-skeleton }
.skc_skeletonIcon{ border-color: #0000; background: var(--dsw-alias-bg-skeleton); background-clip: padding-box }
```

- 图标瓦片 `.skc_iconTile` 是**48 内容盒**、不写 `box-sizing`（宿主原样 content-box）；技能 / 市场卡用首字母 + 6 组行内 `--skc-avatar-bg/ink` 色板（`src/client/shared/avatar.ts`），插件位传 `artwork`（`PluginArtworkDefault`）时回落到透明底、不挂粉彩；图标瓦片内实图 `width/height:100%; object-fit:cover`（`.skc_pluginIconImg` / `.skc_marketIconImg` / `.skc_detailHeroImg`）。
- 远程图片（市场卡、确认弹窗、侧栏条目）一律 `referrerPolicy="no-referrer"`；侧栏 24×24 槽内图 22×22 `object-fit: contain`。
- 市场骨架沿用 `.skc_skeletonFill` / `.skc_skeletonText` / `.skc_skeletonBar` / `.skc_skeletonHeading` / `.skc_skeletonTitle` / `.skc_skeletonDescription` / `.skc_skeletonIcon`；旧已安装列表骨架 `skeleton.jsx` 已删除。
- 欢迎态（`src/client/domains/installed/detail.tsx` 的 `WelcomePane` → `host-shell/master-detail.tsx` 的 `WelcomeSurface`）：`.skc_welcomeArtwork` 96×96 无框浅灰蓝叠层静态 SVG 插画（宿主 token，无 border 与方形底盒）、`.skc_welcomeTitle` 16/24/500、`.skc_welcomeHint` 14/20 tertiary；有技能未选中（`welcome.select*`）与暂无技能（`welcome.empty*`）两态，纯提示区无按钮。

## 验收

- 行级刻度与控件：`test/client/view-row.test.mjs`、`test/client/view-icon-tile.test.mjs`、`test/client/view-skeleton.test.mjs`、`test/client/styles.test.mjs`（A.5 / A.6 / K162）。
- 真机像素几何、暗色与 coarse 指针档仍需人工按 `docs/contracts/visual.md` A.9 复量。
