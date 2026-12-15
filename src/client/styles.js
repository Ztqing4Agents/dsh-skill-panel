/**
 * The page stylesheet, in one string.
 *
 * Two sources, and only two: the host's `--dsw-*` tokens, and the rule bodies of
 * the host's own Plugins page, transcribed with a `skc_` prefix. Host class names
 * are build-hashed and cannot be reused; the rule bodies are stable, so they are
 * copied verbatim instead of reinvented. Nothing here declares a `--dsw-*`
 * variable - overriding a host token is `ctx.theme.overrideTokens`'s job, and a
 * second copy would outlive an uninstall.
 *
 * The one transparent literal (`border-color:#0000`) is the host's own.
 *
 * Every rule that overrides a host primitive we hand a class to is written with the
 * class twice (`.skc_x.skc_x`, specificity 0,2,0) and the same values. Since 0.2.3 the
 * primitives' CSS is installed by the renderer while the page mounts, i.e. after this
 * stylesheet, so at equal specificity the host would win and the declaration would be
 * lost silently - a 20px box padded by 10px on each side has no room left for its icon.
 * Raising specificity is the only fix that keeps the values; a single-class rule on such
 * an element is the same bug waiting to happen (docs/contracts/visual.md A.9).
 */
/** Prefix every class of this page carries, so no host class name is reused. */
const PREFIX = 'skc_';

/** The style element identity the host lets a plugin own. */
const STYLE_ID = 'dsh-skill-panel/client.css';

/**
 * Build a class name from one of this stylesheet's own keys.
 * @param {...string} names - camelCase keys declared in the stylesheet.
 * @returns {string} the class attribute value.
 */
export function cn(...names) {
  // Call sites pass optional class names (`cn('cardIcon', className)`), so a missing one
  // must simply be absent - never `skc_undefined` in the DOM. Strings keep their exact
  // old behaviour, empty string included (`cn('')` has always been `skc_`, and
  // `test/styles.test.mjs` pins that).
  return names
    .filter((name) => typeof name === 'string')
    .map((name) => `${PREFIX}${name}`)
    .join(' ');
}

/** The stylesheet text. */
const CSS = `
.skc_page{
--skc-page-inset: clamp(24px, 4vw, 48px);
--skc-page-top-inset: 28px;
--skc-progress-size: 14px;
--skc-toggle-gap: 8px;
box-sizing: border-box; height: 100%; padding: 0 var(--skc-page-inset);
color: var(--dsw-alias-label-primary);
display: flex; flex-direction: column; align-items: center;
}
@media (width <= 767px){ .skc_page{ --skc-page-inset: 20px } }
.skc_page > *{ flex: none; width: 100%; max-width: 960px }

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
.skc_pageBar{
width: calc(100% + 2 * var(--skc-page-inset) + var(--skc-page-scrollbar-width, 0px));
max-width: none; margin-inline: calc(-1 * var(--skc-page-inset));
box-sizing: border-box; padding-inline: var(--skc-page-inset);
display: flex; flex-direction: column; align-self: flex-start;
position: relative; container: skc-page-bar / inline-size;
}
.skc_pageBar > .skc_pageHead{ align-self: center; width: 100%; max-width: 960px }
.skc_pageBody > .skc_pageBar[data-measuring]{
visibility: hidden; pointer-events: none; margin: 0; position: absolute; top: 0; left: 0;
}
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
.skc_pageBar[data-natural]:before{
content: ""; height: var(--skc-header-paint-height, var(--skc-header-rest-height));
background: var(--dsw-alias-bg-base); pointer-events: none; position: absolute; inset: 0 0 auto;
}
.skc_pageBar[data-natural][data-compact]:after{
content: ""; inset-inline: 0; height: var(--skc-header-compact-height);
box-sizing: border-box; border-bottom: .5px solid var(--dsw-alias-border-l3);
position: absolute; top: 0;
}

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
.skc_infoButton.skc_infoButton{ width: 20px; height: 20px; color: var(--dsw-alias-label-caption); flex: none; padding: 0 }
.skc_toolbar{
white-space: nowrap; flex-wrap: wrap; flex: 0 auto; order: 2;
justify-content: flex-end; align-items: center; gap: 8px 16px; min-width: 0; display: flex;
}
.skc_toolbar[hidden]{ display: none }
/* Two spans on one line: count first, update note second, gap 8, no separator. */
.skc_status{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 12px; line-height: 18px }
.skc_status[data-tone="info"]{ color: var(--dsw-alias-state-business-primary) }
.skc_status[data-tone="error"]{ color: var(--dsw-alias-state-error-primary) }
.skc_addButton.skc_addButton, .skc_addPrimary.skc_addPrimary, .skc_addMore.skc_addMore{
border-radius: var(--dsw-radius-md); height: 32px; padding: 0 12px; font-size: 13px; line-height: 20px;
}
.skc_addGroup{ flex: none; align-items: stretch; display: inline-flex }
.skc_addPrimary.skc_addPrimary{ border-top-right-radius: 0; border-bottom-right-radius: 0 }
.skc_addMore.skc_addMore{
border-left: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 30%, transparent);
border-top-left-radius: 0; border-bottom-left-radius: 0; width: 32px; padding: 0;
}
.skc_addMenu.skc_addMenu{ width: 320px; max-width: calc(100vw - 48px) }
.skc_addMenu.skc_addMenu [role='menuitem']{ height: 72px; box-sizing: border-box; gap: 10px; padding: 6px 12px }
.skc_addMenuItem{ display: flex; flex-direction: column; gap: 2px; white-space: normal }
.skc_addMenuDescription{
display: -webkit-box; max-height: 36px; overflow: hidden; overflow-wrap: anywhere;
font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
-webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.skc_pageTabs{ flex: 100%; order: 3; display: flex }
.skc_pageTabList{ width: fit-content; min-width: 240px }

.skc_installedPanel{ flex-direction: column; gap: 32px; display: flex }
.skc_tabPanel{ flex-direction: column; gap: 24px; display: flex }
.skc_group{ flex-direction: column; gap: 8px; display: flex }
.skc_groupHead{ align-items: center; gap: 8px; display: flex }
.skc_groupTitle{ flex: 1; margin: 0; font-size: 14px; font-weight: 500; line-height: 22px }

.skc_cards{ flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; display: flex }
.skc_card{ border-radius: var(--dsw-radius-xl); min-width: 0; margin: 0 -8px; position: relative }
@media (hover: hover){ .skc_card:hover{ background: var(--dsw-alias-interactive-bg-hover) } }
.skc_card:active{ background: var(--dsw-alias-interactive-bg-active) }
.skc_cardHead{ align-items: center; gap: 14px; padding: 8px; display: flex }
.skc_cardIcon{
border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg);
width: 48px; height: 48px; flex: none;
background: var(--skc-avatar-bg, transparent); background-clip: padding-box;
color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
font-size: 17px; font-weight: 700; line-height: 1; text-transform: uppercase; user-select: none;
justify-content: center; align-items: center; display: inline-flex;
}
.skc_cardMain{ flex-direction: column; flex: 1; gap: 4px; min-width: 0; display: flex }
.skc_titleRow{ flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; display: flex }
/* The list row's "update available" badge. The four readings are the host status tag's own
   (18 / 0 7 / 10px / 1; the host plugin page reference records them) and they are
   restated here, not overridden in place; the rule is doubled so it wins on specificity
   instead of on stylesheet order (hard constraint 4). flex:none is the one value this panel
   adds, and it is the only thing keeping the row height at 66 / 65: .skc_titleRow is
   flex-wrap, so a badge with the default flex:0 1 auto would be squeezed with the title and
   could wrap onto a second line in a narrow panel, which pushes the row to 84 / 83. Locking
   the badge and letting the title give width (.skc_cardOpen is nowrap + ellipsis +
   min-width:0) keeps the title row at 20 high, because the badge is 18. No reserved slot,
   no transition. The badge is a direct child of .skc_titleRow, the same shape the host
   uses; do not wrap it in a span to carry a title - that turns a flex child into inline
   content, which aligns on the baseline instead of the centre and costs the vertical
   centring this rule exists to keep. */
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
.skc_cardEnd{
z-index: 1; flex: none; align-items: center; justify-content: flex-end; gap: 8px;
min-width: 58px; height: 28px; display: inline-flex; position: relative;
}
.skc_cardOpen{
flex: 0 1 auto; min-width: 0; max-width: 100%; padding: 0; border: 0; background: 0 0;
color: inherit; font: inherit; text-align: left; cursor: pointer; text-overflow: ellipsis; white-space: nowrap;
overflow: hidden; font-size: 14px; font-weight: 500; line-height: 20px;
}
.skc_cardOpen::after{ content: ""; border-radius: var(--dsw-radius-xl); position: absolute; inset: 0 }
.skc_cardOpen:focus-visible{ outline: none }
.skc_cardOpen:focus-visible::after{
outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 2px;
}

.skc_bundleToggle{ align-items: center; gap: var(--skc-toggle-gap); display: inline-flex }
.skc_toggleProgress{ width: var(--skc-progress-size); height: var(--skc-progress-size); display: inline-flex }
.skc_toggleProgress > svg{ width: 100%; height: 100% }
.skc_progressAnnouncement{
clip-path: inset(50%); white-space: nowrap; width: 1px; height: 1px; position: absolute; overflow: hidden;
}
.skc_roTag{
border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-3);
color: var(--dsw-alias-label-secondary); height: 18px; padding: 0 6px;
display: inline-flex; align-items: center; gap: 4px;
font-size: 11px; line-height: 18px; white-space: nowrap;
}
.skc_roTag > svg{ width: 12px; height: 12px; flex: none }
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
.skc_skeletonIcon{
border-color: #0000;
background: var(--dsw-alias-bg-skeleton); background-clip: padding-box;
}
.skc_skeletonActions{ width: calc(36px + var(--skc-toggle-gap) + var(--skc-progress-size)); height: 20px }

.skc_empty{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }
/* [PM-CSS] the host 0.3.0 failure card: failure / failureIcon / failureBody / failureHead /
   failureText / failureRetry (its failureList / failureName / failureMessage blocks list
   per-package failures, which has no counterpart on this side - A.7 records why they are not
   transcribed instead of copying them for symmetry) */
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
.skc_refreshCount{ font-variant-numeric: tabular-nums }
.skc_reason{
color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; white-space: pre-wrap;
margin: 0; font-size: 12px; line-height: 18px;
}
.skc_footer{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }

.skc_pageBar[data-compact]:not([data-natural]){ --skc-page-top-inset: 16px; padding-bottom: 16px }[data-platform=darwin] .skc_pageBar[data-compact]:not([data-natural]) .skc_pageHead{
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

@container skc-page-bar (width < 600px){
.skc_pageBarWithTabs .skc_pageHead{ align-items: center }
.skc_pageBarWithTabs .skc_pageHeading{ flex-basis: 100% }
.skc_pageBarWithTabs .skc_pageTabs{ flex: none; order: 2 }
.skc_pageBarWithTabs .skc_toolbar{ order: 3 }
.skc_toolbarLabel{ display: none }
/* The host's 8th rule in this block: the status sentence wraps onto its own row instead of
   squeezing the buttons. Scoped to the toolbar's visible sentence - the hidden copy and the
   row switches keep their own layout. */
.skc_toolbar .skc_status{ order: 3; flex-basis: 100%; min-width: 0; white-space: normal }
.skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{
width: 32px; min-width: 32px; padding-inline: 0;
}
.skc_toolbar{ flex-shrink: 0; max-width: 100% }
}
@container skc-page-bar (width < 372px){ .skc_pageTabList{ min-width: 0 } }

/* market: toolbar and chips */
.skc_marketSection{ flex-direction: column; gap: 16px; display: flex }
.skc_marketToolbar{ flex-wrap: wrap; align-items: center; gap: 8px; display: flex }
.skc_marketSearchField{
min-width: 120px; flex: 1; align-items: center; display: flex; position: relative;
}
.skc_marketSearch.skc_marketSearch{
padding-right: 32px; box-sizing: border-box; width: 100%; min-width: 0;
}
.skc_marketSearch input::-webkit-search-cancel-button{ -webkit-appearance: none; appearance: none; display: none }
.skc_marketClear{
display: flex; position: absolute; top: 50%; right: 5px; transform: translateY(-50%);
align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0;
border: 0; border-radius: var(--dsw-radius-sm); background: 0 0; cursor: pointer;
color: var(--dsw-alias-label-secondary); font: inherit;
}
@media (hover: hover){
.skc_marketClear:hover{
color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover);
}
}
.skc_marketClear:focus-visible{
outline: var(--dsw-focus-ring-width) solid
var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 1px;
}
.skc_marketSelect{ max-width: 240px; font-weight: 500 }
.skc_marketSelectTrailing{ margin-left: -8px }
.skc_marketSelectLabel{ text-overflow: ellipsis; white-space: nowrap; overflow: hidden }
.skc_marketChips{ flex-wrap: wrap; align-items: center; gap: 6px; display: flex }
.skc_marketScope{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }
.skc_marketNotice{
border-radius: var(--dsw-radius-md); background: var(--dsw-alias-state-warn-tertiary);
color: var(--dsw-alias-label-secondary); align-items: flex-start; gap: 8px;
margin: 0; padding: 10px 12px; font-size: 12px; line-height: 18px; display: flex;
}
.skc_marketNotice > svg{ color: var(--dsw-alias-state-warn-primary); flex: none; margin-top: 2px }

.skc_marketGrid{
grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px;
margin: 0; padding: 0; list-style: none; display: grid;
}
.skc_marketIconImg{
border-radius: calc(var(--dsw-radius-lg) - .5px); width: 100%; height: 100%;
object-fit: contain; display: block;
}
.skc_pluginIconImg{ width: 36px; height: 36px }
.skc_marketChipCount{
margin-left: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
}
.skc_marketCard{
border-radius: var(--dsw-radius-xl); align-items: stretch; gap: 8px; min-width: 0;
padding: 14px; flex-direction: column; display: flex; position: relative;
}
@media (hover: hover){ .skc_marketCard:hover{ background: var(--dsw-alias-interactive-bg-hover) } }
.skc_marketHead{ align-items: center; gap: 12px; min-width: 0; display: flex }
.skc_marketBody{ flex-direction: column; gap: 8px; min-width: 0; display: flex }
.skc_marketMain{ flex-direction: column; flex: 1; gap: 2px; min-width: 0; display: flex }
.skc_marketTitleRow{
flex-wrap: nowrap; align-items: center; gap: 8px; min-width: 0;
align-self: flex-start; max-width: 100%; display: flex;
}
/* A skeleton bar is a percentage width, so its parent needs a definite width: a row sized by
   content leaves min(144px, 60%) nothing to resolve against and the bar reads 0. Keyed on the
   skeleton title, so the real card's row keeps its align-self: flex-start. */
.skc_marketTitleRow:has(> .skc_skeletonTitle){ align-self: stretch }
.skc_marketCardOpen{
max-width: 100%; color: inherit; font: inherit; text-align: left; cursor: pointer;
text-overflow: ellipsis; white-space: nowrap; background: 0 0; border: 0; padding: 0;
flex: 0 1 auto; min-width: 0; font-size: 14px; font-weight: 500; line-height: 20px; overflow: hidden;
}
.skc_marketCardOpen::after{ content: ""; border-radius: var(--dsw-radius-xl); position: absolute; inset: 0 }
.skc_marketCardOpen:focus-visible{ outline: none }
.skc_marketCardOpen:focus-visible::after{
outline: var(--dsw-focus-ring-width) solid
var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 2px;
}
.skc_marketDesc{
margin: 0; color: var(--dsw-alias-label-tertiary); -webkit-line-clamp: 3;
-webkit-box-orient: vertical; font-size: 13px; line-height: 20px;
display: -webkit-box; overflow: hidden;
}
.skc_marketMeta{
color: var(--dsw-alias-label-tertiary); margin: 0; text-overflow: ellipsis;
white-space: nowrap; overflow: hidden; font-size: 12px; line-height: 18px;
}
.skc_marketStats{
grid-template-columns: repeat(3, minmax(0, 72px)); gap: 8px; justify-content: start;
margin: 0; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums;
font-size: 12px; line-height: 18px; display: grid;
}
.skc_marketStat{
align-items: center; gap: 3px; min-width: 0; white-space: nowrap;
text-overflow: ellipsis; overflow: hidden; display: inline-flex;
}
.skc_marketStat > svg{ width: 13px; height: 13px; flex: none; opacity: .75 }
.skc_marketStatValue{ min-width: 0; overflow: hidden; text-overflow: ellipsis }
.skc_marketSourceMark{ border-radius: var(--dsw-radius-sm); width: 16px; height: 16px; flex: none; display: block }
.skc_marketTags{ flex-wrap: wrap; gap: 6px; min-width: 0; margin: 0; padding: 0; display: flex; list-style: none }
.skc_marketTag{
border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
color: var(--dsw-alias-label-tertiary); max-width: 100%; padding: 1px 6px;
font-size: 11px; line-height: 16px; white-space: nowrap;
text-overflow: ellipsis; overflow: hidden;
}
.skc_marketCardEnd{
z-index: 1; flex: none; align-items: center; gap: 8px;
display: inline-flex; position: relative;
}

.skc_marketEmpty{
text-align: center; flex-direction: column; align-items: center; gap: 8px;
padding: 64px 0; display: flex;
}
.skc_marketEmptyTitle{ margin: 8px 0 0; font-size: 14px; font-weight: 500; line-height: 20px }
.skc_marketEmpty > button{ margin-top: 8px }
.skc_marketError{
color: var(--dsw-alias-state-error-primary); align-items: center; gap: 6px;
margin: 0; font-size: 13px; line-height: 20px; display: inline-flex;
}
.skc_marketFailure{ align-items: center; gap: 10px; display: flex }
.skc_marketMore{ align-self: center }
.skc_marketLoadMore{
align-items: center; justify-content: center; gap: 6px; padding-top: 8px; display: flex;
color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px;
}

.skc_marketDetail{ flex-direction: column; gap: 32px; display: flex }
.skc_marketCrumb{
color: var(--dsw-alias-label-tertiary); font: inherit; cursor: pointer; background: 0 0; border: 0;
align-self: flex-start; align-items: center; gap: 6px; padding: 0; font-size: 12.5px; display: inline-flex;
}
@media (hover: hover){ .skc_marketCrumb:hover{ color: var(--dsw-alias-label-primary) } }
.skc_marketCrumb:focus-visible{
outline: var(--dsw-focus-ring-width) solid
var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 2px;
}
.skc_marketCrumbIcon{ transform: rotate(90deg) }
.skc_marketDetailHead{ align-items: center; gap: 14px; display: flex }
.skc_marketDetailTitle{ margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: 20px; font-weight: 500; line-height: 28px }
.skc_marketDetailDesc{
color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; margin: 0;
font-size: 14px; line-height: 22px;
}
.skc_marketDetailSection{ flex-direction: column; gap: 12px; display: flex }
.skc_marketSectionTitle{ margin: 0; font-size: 14px; font-weight: 500; line-height: 20px }
.skc_marketFacts{ margin: 0 }
.skc_marketFacts div{
border-bottom: .5px solid var(--dsw-alias-border-l2); justify-content: space-between;
align-items: center; gap: 16px; padding: 8px 2px; display: flex;
}
.skc_marketFacts dt{ color: var(--dsw-alias-label-secondary); flex: none; font-size: 13px; line-height: 20px }
.skc_marketFacts dd{
text-align: end; overflow-wrap: anywhere; min-width: 0; margin: 0; font-size: 13px; line-height: 22px;
}
.skc_marketFacts code{
background: var(--dsw-alias-bg-module-platform); box-decoration-break: clone;
font-family: var(--ds-font-family-code); border-radius: 4px; padding: 2px 6px; font-size: 12px;
line-height: 18px;
}
.skc_marketFiles{ margin: 0; padding: 0; list-style: none }
.skc_marketFiles li{
border-bottom: .5px solid var(--dsw-alias-border-l2); justify-content: space-between;
align-items: center; gap: 16px; min-height: 32px; padding: 6px 2px;
font-size: 13px; line-height: 20px; display: flex;
}
.skc_marketFileName{
overflow-wrap: anywhere; min-width: 0; font-family: var(--ds-font-family-code);
font-size: 12px; line-height: 18px;
}
.skc_marketFileSize{ color: var(--dsw-alias-label-tertiary); flex: none; font-size: 12px; line-height: 18px }

.skc_detailPage{ display: flex; flex-direction: column; min-width: 0 }
.skc_detailDrag{ flex: none; height: var(--skc-page-top-inset) }
[data-platform=darwin] .skc_detailDrag{ height: calc(var(--skc-page-top-inset) + var(--dsh-frame-top-clearance, 0px)) }
.skc_detailIcon{ width: 48px; height: 48px }
.skc_detailTop{ display: flex; justify-content: space-between; align-items: center }
.skc_detailActions{ margin-left: auto; display: inline-flex; align-items: center; gap: 16px }
.skc_detailIntro{ display: flex; flex-direction: column; gap: 8px; margin-top: -12px }
.skc_detailAuthor{
margin: 0; color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code);
font-size: 12px; line-height: 18px;
}
/* The uninstall button is the host's danger button: two declarations, the two the host's own
   rule carries (ring at 30%, red text). Every measurement belongs to the primitive's sm -
   restating them stops tracking it, and the hairline override this rule used to carry made the
   ring twice as thick (the host never sets --dsh-hairline-width). The host binds its hover haze
   by scoping --dsw-alias-interactive-bg-hover; this repo never declares a --dsw-* variable, so
   the same 8% colour is applied as a real background instead. */
.skc_detailDanger.skc_detailDanger{
--dsh-button-outline-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);
color: var(--dsw-alias-state-error-primary);
}
.skc_detailDanger.skc_detailDanger:disabled{ opacity: .4 }
@media (hover: hover){ .skc_detailDanger.skc_detailDanger:hover:not(:disabled){ background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent) } }
.skc_detailBodyBox{
max-height: 60vh; padding: 12px 0; overflow-y: auto;
border-top: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
border-bottom: .5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
}
.skc_detailVersionHead{ display: flex; align-items: center; justify-content: space-between; gap: 12px }
.skc_detailVersionCard{ border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); padding: 16px; display: flex; align-items: flex-start }
.skc_detailVersionRow{ display: flex; align-items: flex-start; gap: 12px; min-width: 0 }
.skc_detailVersionMark{ width: 32px; height: 32px; border-radius: 999px; flex: none; align-items: center; justify-content: center; display: inline-flex; color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent) }
.skc_detailVersionText{ display: flex; flex-direction: column; gap: 2px; min-width: 0 }
.skc_detailVersionTitle{ margin: 0; font-size: 14px; line-height: 22px }
.skc_detailVersionList{ display: flex; flex-direction: column; margin: 8px 0 0; padding: 0; list-style: none }
.skc_detailVersionItem{ display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: .5px solid var(--dsw-alias-border-l2); padding: 6px 0; font-size: 13px; line-height: 20px }
.skc_detailRepoLink{ align-self: flex-end; display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; text-decoration: none }
@media (hover: hover){ .skc_detailRepoLink:hover{ color: var(--dsw-alias-label-primary) } }
.skc_sectionHead{ align-items: baseline; gap: 8px; display: flex }
.skc_pluginCount{ color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px }
.skc_pluginDesc{ display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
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

.skc_marketDialog.skc_marketDialog{ width: min(480px, 100vw - 32px) }
.skc_marketConfirmBody{ flex-direction: column; gap: 12px; display: flex }
.skc_marketConfirmHead{ align-items: center; gap: 14px; display: flex }
.skc_marketSkeletonChip{ border-radius: var(--dsw-radius-lg); width: 64px; height: 26px }
.skc_marketSkeletonAction{ border-radius: var(--dsw-radius-md); width: 64px; height: 24px }
.skc_marketSkeletonStat{ border-radius: var(--dsw-radius-xs); width: 56px; height: 12px }
.skc_marketSkeletonTag{ border-radius: var(--dsw-radius-sm); width: 48px; height: 19px }
.skc_marketToastHint{
color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere;
margin-top: 2px; font-size: 12px; line-height: 18px; display: block;
}
`;

/**
 * Install the stylesheet once per document, keyed by the plugin's own hook.
 * @returns {void}
 */
export function injectStyles() {
  if (typeof document === 'undefined') return;
  const selector = `style[data-plugin-css=${JSON.stringify(STYLE_ID)}]`;
  if (document.querySelector(selector) !== null) return;
  const tag = document.createElement('style');
  tag.dataset.pluginCss = STYLE_ID;
  tag.textContent = CSS;
  document.head.appendChild(tag);
}
