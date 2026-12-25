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
container: skc-page / size;
box-sizing: border-box; height: 100%; padding: 0 var(--skc-page-inset);
color: var(--dsw-alias-label-primary);
display: flex; flex-direction: column; align-items: center;
}
@media (width <= 767px){ .skc_page{ --skc-page-inset: 20px } }
.skc_page > *{ flex: none; width: 100%; max-width: 960px }
.skc_pageBody{
--skc-mine-top-offset: calc(52px + 1px);
min-height: 0;
width: calc(100% + 2 * var(--skc-page-inset)); max-width: none;
margin-inline: calc(-1 * var(--skc-page-inset));
box-sizing: border-box; padding: 0;
display: flex; flex: 1; flex-direction: column; align-items: flex-start; gap: 0;
position: relative; overflow: hidden auto;
}
.skc_pageBody > *{ flex: none; width: 100%; max-width: none; min-width: 0 }
/* Desktop two-column workspace locks the outer body; the detail pane is its own scroller. */
.skc_pageBody[data-workspace-desktop]{ overflow: hidden }
/* [PM-CSS 0.4.0-alpha.1] host workspace page bar: the single-row sticky bar.
   It shares the window chrome row with the traffic lights and keeps its own 52px height
   in flow, so the list's scroll range never depends on the scroll offset. */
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
.skc_pageTabs{
grid-column: 1; grid-row: 1; order: 1; flex: 0 1 auto;
width: auto; margin: 0; min-width: 0; display: flex;
}
/* SegmentedTabs is a host primitive; every overriding rule below is doubled so it wins
   on specificity instead of on stylesheet order, and every value is the host's own. */
.skc_pageTabList.skc_pageTabList{
position: relative; display: flex; justify-content: flex-start;
width: max-content; max-width: none; min-width: 0; height: 36px;
gap: 22px; padding: 0; margin-inline: -6px 0;
border-radius: 0; background: transparent;
}
.skc_pageTabList > span[aria-hidden='true']{ display: none }
.skc_pageTabList.skc_pageTabList [role='tab']{
position: relative; display: flex; align-items: center; justify-content: center;
height: 36px; flex: none; width: auto; min-width: 44px; white-space: nowrap;
padding: 0 6px; border: 0; border-radius: 0; background: transparent;
color: var(--dsw-alias-label-tertiary); font-size: 15px; font-weight: 400; line-height: 20px;
transition: color 180ms ease;
}
.skc_pageTabList.skc_pageTabList [role='tab']:focus-visible{
outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 2px;
}
.skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']{
color: var(--dsw-alias-label-primary); font-weight: 500;
}
.skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']::after{
content: ''; position: absolute; inset: auto 0 -8px; height: 2px;
background: var(--dsw-alias-label-primary);
}
@media (hover: hover){
.skc_pageTabList.skc_pageTabList [role='tab']:hover{ color: var(--dsw-alias-label-primary) }
}
@media (prefers-reduced-motion: reduce){
.skc_pageTabList.skc_pageTabList [role='tab']{ transition: none }
}
.skc_toolbar{
grid-column: 2; grid-row: 1; order: 3; gap: 12px;
display: flex; flex: 0 1 auto; flex-wrap: wrap; align-items: center; justify-content: flex-end;
min-width: 0; white-space: nowrap;
}
.skc_toolbar[hidden]{ display: none }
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
.skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{
width: 32px; min-width: 32px; padding-inline: 0;
}
.skc_toolbar{ flex-shrink: 0; max-width: 100% }
}

/* Workspace: two-column master-detail, grouped sidebar, compact mobile layout. */
.skc_workspace{
--skc-mine-top-offset: calc(52px + 1px);
--skc-mine-available-height: max(0px, calc(100cqh - var(--skc-mine-top-offset)));
--skc-mine-start-inset: 10px;
--skc-mine-row-inset: 6px;
--skc-mine-divider: var(--dsw-alias-border-l3);
display: grid; grid-template-columns: var(--skc-mine-sidebar-width, 228px) minmax(0, 1fr);
align-items: start; gap: 0; min-width: 0; width: 100%;
}
.skc_workspace:not([data-compact]){ height: var(--skc-mine-available-height) }
.skc_navigationShell{
--skc-search-edge-inset: 4px;
position: sticky; top: var(--skc-mine-top-offset); height: var(--skc-mine-available-height); box-sizing: border-box;
padding-inline: var(--skc-mine-start-inset); min-width: 0;
border-inline-end: .5px solid var(--skc-mine-divider);
}
.skc_resizeHandle{
position: absolute; top: 0; bottom: 0; inset-inline-end: -4px; width: 8px;
cursor: col-resize; z-index: 2; touch-action: none;
}
.skc_resizeHandle:focus-visible{ outline: none }
.skc_navigation{ position: relative; display: flex; flex-direction: column; height: var(--skc-mine-available-height); min-width: 0 }
.skc_searchHeader{
flex: none; padding-block: 14px;
border-bottom: .5px solid transparent;
}
.skc_searchHeader[data-scrolled]{ border-bottom-color: var(--dsw-alias-border-l3) }
.skc_searchField{
display: flex; align-items: center; flex: none; box-sizing: border-box;
height: 32px; margin-inline: var(--skc-search-edge-inset); width: calc(100% - 2 * var(--skc-search-edge-inset));
padding: 0 4px 0 0; border: .5px solid var(--dsw-alias-border-l4);
border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-caption);
}
.skc_searchLeading{ display: inline-flex; flex: none; align-items: center; justify-content: center; width: 28px; height: 32px }
.skc_searchInput{
flex: 1; width: 0; min-width: 0; margin-inline-start: -2px; border: 0; outline: none;
background: transparent; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary);
}
.skc_searchInput::placeholder{ color: var(--dsw-alias-label-tertiary) }
.skc_searchClear{
display: inline-flex; flex: none; align-items: center; justify-content: center;
width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm);
background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.skc_searchClear:focus-visible{ outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -1px }
@media (hover: hover){ .skc_searchClear:not(:disabled):hover{ background: var(--dsw-alias-interactive-bg-hover) } }
@media (pointer: coarse){ .skc_searchInput{ font-size: 16px; line-height: 24px } }
.skc_searchEmpty, .skc_sidebarLoading{ margin: 0 6px; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px }
.skc_scrollList{
flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scroll-padding-block: 8px;
margin-inline-end: calc(2px - var(--skc-mine-start-inset));
padding-inline-end: calc(var(--skc-mine-start-inset) - 2px);
padding-block: 10px 24px;
}
.skc_group{ min-width: 0; width: 100% }
.skc_group + .skc_group{ margin-block-start: 24px }
.skc_groupHeader{ display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 6px 8px }
.skc_groupTitle{ margin: 0; font-size: 14px; line-height: 20px; font-weight: 400; color: var(--dsw-alias-label-tertiary) }
.skc_entries{ display: flex; flex-direction: column; gap: 2px }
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
.skc_entry:focus-visible{ outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px }
.skc_entryRow:focus-within .skc_entry{ background-color: var(--dsw-alias-interactive-bg-hover) }
@media (hover: hover){ .skc_entryRow:hover .skc_entry{ background-color: var(--dsw-alias-interactive-bg-hover) } }
.skc_entry > svg{ flex: none; color: var(--dsw-alias-label-tertiary) }
.skc_entryTitle{ display: flex; flex: 1; align-items: center; gap: 6px; min-width: 0 }
.skc_entryLabel{ min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.skc_entryIcon{ position: relative; display: flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px }
.skc_entryIconImg{ display: block; width: 22px; height: 22px; object-fit: contain; border-radius: var(--dsw-radius-sm) }
.skc_entryLetter{
display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
border-radius: var(--dsw-radius-sm); background: var(--skc-avatar-bg, transparent);
color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary)); font-size: 11px; font-weight: 700; line-height: 1; text-transform: uppercase;
}
.skc_updateDot{ flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary) }
.skc_expand{
box-sizing: border-box; width: 100%; height: 28px; margin-top: 2px; padding: 0 6px; border: 0;
border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary);
font: inherit; font-size: 12px; line-height: 20px; text-align: start; cursor: pointer;
}
.skc_expand:focus-visible{ outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px }
@media (hover: hover){ .skc_expand:hover{ color: var(--dsw-alias-label-secondary) } }
@media (pointer: coarse){ .skc_entry, .skc_expand{ min-height: 44px } }
.skc_workspace[data-compact]{ grid-template-columns: minmax(0, 1fr); gap: 0 }
.skc_navigationShell[data-mobile]{ position: static; padding-inline: 0; border: 0 }
.skc_navigation[data-mobile]{ height: auto; min-height: var(--skc-mine-available-height); overflow: visible; border: 0; padding-inline: 10px }
.skc_navigation[data-mobile] .skc_scrollList{ flex: none; overflow: visible; margin-inline-end: 0; padding-inline-end: 0 }
.skc_navigation[data-mobile] .skc_searchHeader{ position: sticky; inset-block-start: var(--skc-mine-top-offset); z-index: 1; background: var(--dsw-alias-bg-base) }
.skc_navigationShell[hidden], .skc_navigation[hidden], .skc_detailPane[hidden], .skc_detailMain[hidden], .skc_detailRail[hidden]{ display: none }
.skc_detailPane{ min-width: 0; width: 100% }
.skc_workspace:not([data-compact]) .skc_detailPane{
height: var(--skc-mine-available-height); overflow-y: auto;
scrollbar-gutter: stable; overscroll-behavior: contain;
}
.skc_workspaceContent{ box-sizing: border-box; padding: 44px 40px 40px; display: flex; flex-direction: column; gap: 20px; min-width: 0; width: 100% }
.skc_workspaceContent > *{ width: 100%; max-width: 960px; margin-inline: auto; min-width: 0 }
.skc_workspace[data-compact] .skc_workspaceContent{ padding: 20px 20px 40px }
.skc_workspaceContent[data-empty]{ min-height: var(--skc-mine-available-height); justify-content: center; padding-block: 24px; padding-bottom: calc(24px + 2 * calc(var(--skc-mine-available-height) * .08)) }
.skc_workspaceLoading{ margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; text-align: center }
.skc_mobileBar{
display: flex; align-items: center; position: sticky; top: var(--skc-mine-top-offset); z-index: 2;
padding: 8px 20px; background: var(--dsw-alias-bg-base); border-bottom: .5px solid var(--skc-mine-divider);
}
.skc_back{
display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 8px;
margin-inline-start: -8px; border: 0; border-radius: var(--dsw-radius-md); background: transparent;
color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; cursor: pointer;
}
@media (pointer: coarse){ .skc_back{ min-height: 44px } }
.skc_back:focus-visible{ outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px }
@media (hover: hover){ .skc_back:hover{ background: var(--dsw-alias-interactive-bg-hover) } }
.skc_welcome{ display: flex; flex-direction: column; align-items: center; text-align: center; color: var(--dsw-alias-label-tertiary) }
.skc_welcomeArtwork{
flex: none; width: 96px; height: 96px; margin-bottom: 12px; display: flex;
align-items: center; justify-content: center; color: var(--dsw-alias-label-tertiary);
}
.skc_welcomeArtwork > svg{ display: block; width: 96px; height: 96px }
.skc_welcomeTitle{ margin: 0; color: var(--dsw-alias-label-primary); font-size: 16px; line-height: 24px; font-weight: 500 }
.skc_welcomeHint{ margin: 8px 0 0; font-size: 14px; line-height: 20px; overflow-wrap: anywhere }

/* Shared controls, progress, skeleton and failure pieces still used by the market and page. */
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
.skc_iconTile{
border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg);
width: 48px; height: 48px; flex: none;
background: var(--skc-avatar-bg, transparent); background-clip: padding-box;
color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
font-size: 17px; font-weight: 700; line-height: 1; text-transform: uppercase; user-select: none;
justify-content: center; align-items: center; display: inline-flex;
}
.skc_skeletonIcon{
border-color: #0000;
background: var(--dsw-alias-bg-skeleton); background-clip: padding-box;
}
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
.skc_failureRetry.skc_failureRetry{ flex: none; white-space: nowrap }
.skc_refreshCount{ font-variant-numeric: tabular-nums }
.skc_reason{
color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; white-space: pre-wrap;
margin: 0; font-size: 12px; line-height: 18px;
}
.skc_footer{ color: var(--dsw-alias-label-tertiary); margin: 16px 6px 0; font-size: 13px; line-height: 20px }
.skc_tabPanel{
width: 100%; max-width: 1000px; margin: 0 auto; box-sizing: border-box; padding: 20px 20px 48px;
display: flex; flex-direction: column; align-items: center; gap: 16px;
}
.skc_tabPanel > *{ flex: none; width: 100%; max-width: 960px }

/* market: toolbar and chips */
.skc_marketSection{ flex-direction: column; gap: 16px; display: flex }
.skc_marketToolbar{ flex-wrap: wrap; align-items: center; gap: 8px; display: flex }
.skc_marketSearchField{
min-width: 120px; flex: 1; align-items: center; display: flex; position: relative;
}
.skc_marketSearch.skc_marketSearch{
padding-right: 32px; box-sizing: border-box; width: 100%; min-width: 0; height: 32px;
}
.skc_marketSearch input{ height: 100%; box-sizing: border-box }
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
.skc_marketSourceSelect{ margin-left: -8px }
.skc_marketSelectLabel{ text-overflow: ellipsis; white-space: nowrap; overflow: hidden }
.skc_marketViewSwitch{ display: inline-flex; align-items: center; gap: 2px; margin-left: auto }
.skc_marketViewButton.skc_marketViewButton[aria-pressed='true']{
background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary);
}
.skc_marketChips{ flex-wrap: wrap; align-items: center; gap: 6px; display: flex }
.skc_marketScope{ color: var(--dsw-alias-label-tertiary); margin: 0; font-size: 13px; line-height: 20px }
.skc_marketNotice{
border-radius: var(--dsw-radius-md); background: var(--dsw-alias-state-warn-tertiary);
color: var(--dsw-alias-label-secondary); align-items: flex-start; gap: 8px;
margin: 0; padding: 10px 12px; font-size: 12px; line-height: 18px; display: flex;
}
.skc_marketNotice > svg{ color: var(--dsw-alias-state-warn-primary); flex: none; margin-top: 2px }

.skc_marketGrid{
display: flex; flex-direction: column; gap: 2px;
margin: 0; padding: 0; list-style: none;
}
.skc_marketGrid[data-view='grid']{
display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px;
}
.skc_marketIconImg{
border-radius: calc(var(--dsw-radius-lg) - .5px); width: 100%; height: 100%;
object-fit: cover; display: block;
}
.skc_pluginIconImg{ width: 100%; height: 100%; object-fit: cover }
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
.skc_marketRow{
flex-direction: row; align-items: center; gap: 14px; margin: 0 -8px; padding: 8px;
border-radius: var(--dsw-radius-xl);
}
.skc_marketRow .skc_marketHead{ flex: 1; gap: 14px }
.skc_marketRowIcon.skc_marketRowIcon{
box-sizing: border-box; width: 48px; height: 48px;
border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg);
}
.skc_marketRowIconImg{ display: block; width: 100%; height: 100%; object-fit: cover }
.skc_marketRowDesc{ font-size: 13px; line-height: 18px; -webkit-line-clamp: 1 }
.skc_marketRowMeta{ margin: 0 }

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
.skc_marketDetailDocument{ min-width: 0 }
.skc_marketDetailDocument [data-detail-document] [role='region']{
max-height: none; overflow: visible; border: 0; padding: 0; scrollbar-gutter: auto;
}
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
.skc_marketCrumbIcon.skc_marketCrumbIcon{ width: 16px; height: 16px }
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

/* Unified installed / builtin detail: hero, direct document, normal-flow rail. */
.skc_detail{ width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); font-size: 13px; container: skc-detail / inline-size }
.skc_detailBack{
display: inline-flex; align-self: flex-start; align-items: center; gap: 6px; padding: 0;
border: 0; background: none; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 12.5px;
cursor: pointer; margin-bottom: 16px;
}
@media (hover: hover){ .skc_detailBack:hover{ color: var(--dsw-alias-label-primary) } }
.skc_detailBack:focus-visible{
outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
outline-offset: 2px;
}
.skc_detailHero{ display: flex; flex-direction: column; align-items: flex-start; min-width: 0 }
.skc_detailHeroIcon{
position: relative; display: flex; flex: none; align-items: center; justify-content: center;
width: 48px; height: 48px; margin-bottom: 14px; border-radius: var(--dsw-radius-md);
background: var(--skc-avatar-bg, var(--dsw-alias-bg-layer-2));
color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
font-size: 16px; font-weight: 700; line-height: 1; text-transform: uppercase;
}
.skc_detailHeroIcon::after{
content: ''; position: absolute; inset: 0; border: .5px solid var(--dsw-alias-border-l2);
border-radius: inherit; pointer-events: none;
}
.skc_detailHeroIcon > img, .skc_detailHeroIcon > svg{ display: block }
.skc_detailHeroImg{ width: 100%; height: 100%; object-fit: cover; border-radius: inherit }
.skc_detailIdentity{ min-width: 0; width: 100% }
.skc_detailHeadingRow{ display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 8px }
.skc_detailTitle{
margin: 0; font-size: 22px; font-weight: 500; line-height: 1.35; letter-spacing: -.015em;
overflow-wrap: anywhere;
}
.skc_detailCallName{
margin: 0 0 6px; color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code);
font-size: 12px; line-height: 18px;
}
.skc_detailDescription{
margin: 0 0 16px; font-size: 14px; line-height: 1.7; color: var(--dsw-alias-label-secondary);
overflow-wrap: anywhere;
}
.skc_detailActions{ display: flex; align-items: center; flex-wrap: wrap; gap: 10px }
.skc_detailActionButton.skc_detailActionButton{
box-sizing: border-box; height: 36px; min-height: 36px; padding: 0 12px; font-size: 13px; line-height: 20px;
}
.skc_detailMoreAction.skc_detailMoreAction{ width: 36px; min-width: 36px; padding: 0 }
.skc_detailSecondaryActions{ display: inline-flex; align-items: center; gap: 10px }
@media (pointer: coarse){
.skc_detailActionButton.skc_detailActionButton{ height: 44px; min-height: 44px }
.skc_detailMoreAction.skc_detailMoreAction{ width: 44px; min-width: 44px }
}
.skc_detailDanger.skc_detailDanger{
--dsh-button-outline-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent);
color: var(--dsw-alias-state-error-primary);
}
.skc_detailDanger.skc_detailDanger:disabled{ opacity: .4 }
@media (hover: hover){ .skc_detailDanger.skc_detailDanger:hover:not(:disabled){ background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent) } }
.skc_detailSectionNavigation{ margin-top: 56px; border-bottom: .5px solid var(--dsw-alias-border-l3) }
.skc_detailTabs.skc_detailTabs{
position: relative; display: flex; width: fit-content; max-width: 100%; height: 38px; gap: 28px;
padding: 0; margin: 0; border-radius: 0; background: transparent;
}
.skc_detailTabs.skc_detailTabs > span[aria-hidden='true']{ display: none }
.skc_detailTabs.skc_detailTabs [role='tab']{
flex: none; align-self: stretch; height: 100%; border: 0; border-bottom: 2px solid transparent;
padding: 0 0 10px; border-radius: 0; background: transparent; color: var(--dsw-alias-label-secondary);
font: inherit; font-size: 14px; cursor: pointer; transition: color 180ms ease, border-bottom-color 180ms ease;
}
.skc_detailTabs.skc_detailTabs [role='tab'][aria-selected='true']{ border-bottom-color: var(--dsw-alias-label-primary); color: var(--dsw-alias-label-primary); font-weight: 500 }
.skc_detailTabs.skc_detailTabs [role='tab']:focus-visible{ outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px }
@media (hover: hover){ .skc_detailTabs.skc_detailTabs [role='tab']:hover{ color: var(--dsw-alias-label-primary) } }
@media (prefers-reduced-motion: reduce){ .skc_detailTabs.skc_detailTabs [role='tab']{ transition: none } }
.skc_detailColumns{
display: grid; grid-template-columns: minmax(0, 1fr) 260px; align-items: start;
gap: 32px 64px; margin-top: 32px;
}
.skc_detailColumns[data-compact='true']{ grid-template-columns: minmax(0, 1fr) }
.skc_detailMain{ min-width: 0 }
.skc_detailRail{ position: static; min-width: 0; align-self: start; display: flex; flex-direction: column; gap: 20px }
.skc_detailRailSection{ min-width: 0 }
.skc_detailRailTitle{ margin: 0 0 12px; font-size: 14px; font-weight: 500; line-height: 20px }
.skc_detailDocument{ min-width: 0 }
.skc_detailDocumentLoading{ min-height: 240px }
.skc_detailDocument [data-detail-document] [role='region']{
max-height: none; overflow: visible; border: 0; padding: 0; scrollbar-gutter: auto;
}
.skc_detailNoBody{ margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px }
.skc_detailBody{ font-size: 13px; line-height: 20px }
.skc_detailFacts{ display: flex; flex-direction: column; gap: 20px; margin: 0 }
.skc_detailFacts div{ display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0 }
.skc_detailFacts dt{ font-size: 12px; line-height: 20px; color: var(--dsw-alias-label-secondary) }
.skc_detailFacts dd{ min-width: 0; max-width: 100%; margin: 0; font-size: 12px; line-height: 20px; overflow-wrap: anywhere }
.skc_detailFacts code{
padding: 0; border-radius: 0; background: none;
font-family: var(--dsh-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: inherit;
}
.skc_detailVersionHead{ display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px }
.skc_detailVersionHead .skc_detailRailTitle{ margin: 0 }
.skc_detailRecheck.skc_detailRecheck{ margin-inline-end: -8px }
.skc_detailVersionCard{
border: .5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l3));
background: var(--dsw-alias-settings-card-fill, transparent);
border-radius: var(--dsw-radius-xl); padding: 12px 16px;
display: flex; align-items: flex-start;
}
.skc_detailVersionRow{ display: flex; align-items: flex-start; gap: 12px; min-width: 0 }
.skc_detailVersionMark{ width: 32px; height: 32px; border-radius: 999px; flex: none; align-items: center; justify-content: center; display: inline-flex; color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent) }
.skc_detailVersionText{ display: flex; flex-direction: column; gap: 2px; min-width: 0 }
.skc_detailVersionTitle{ margin: 0; font-size: 14px; line-height: 22px; font-weight: 500 }
.skc_detailCheckedAt{ margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px }
.skc_detailVersionList{ display: flex; flex-direction: column; margin: 8px 0 0; padding: 0; list-style: none }
.skc_detailVersionItem{ display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: .5px solid var(--dsw-alias-border-l2); padding: 6px 0; font-size: 13px; line-height: 20px }
.skc_detailRepoLink{
display: inline; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px;
text-decoration: none; overflow-wrap: anywhere;
}
.skc_detailRepoLink > svg{ vertical-align: -1.5px; margin-inline-start: 4px }
@media (hover: hover){
.skc_detailRepoLink:hover{ color: var(--dsw-alias-label-primary); text-decoration: underline }
}
.skc_sectionHead{ align-items: baseline; gap: 8px; display: flex }
.skc_sectionHead .skc_detailRailTitle{ margin: 0 }
.skc_pluginCount{ color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px }
.skc_callList{ display: flex; flex-direction: column }
.skc_callRow{ display: flex; align-items: center; gap: 12px; padding: 10px 0; position: relative }
.skc_callRow + .skc_callRow{ border-top: .5px solid var(--dsw-alias-border-l2) }
.skc_callIcon{
width: 41px; height: 41px; flex: none; display: inline-flex; align-items: center; justify-content: center;
border: .5px solid var(--dsw-alias-border-l3); border-radius: 12px; overflow: hidden;
background: var(--skc-avatar-bg, transparent); color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary));
font-size: 16px; font-weight: 700; line-height: 1; text-transform: uppercase;
}
.skc_callIconImg{ display: block; width: 100%; height: 100%; object-fit: contain; border-radius: calc(12px - .5px) }
.skc_callBody{ display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 }
.skc_callName{ margin: 0; font-size: 13.5px; line-height: 20px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.skc_callDesc{ margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 16px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
.skc_callCallName{
margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px;
font-family: var(--ds-font-family-code);
}
.skc_detailCallEnd{ display: inline-flex; align-items: center; gap: 12px; flex: none }
.skc_pluginState{
color: var(--dsw-alias-label-secondary); white-space: nowrap; align-items: center; gap: 6px;
font-size: 13px; line-height: 20px; display: inline-flex;
}
.skc_pluginState[data-enabled='false']{ color: var(--dsw-alias-label-tertiary) }
.skc_pluginDot{ width: 6px; height: 6px; border-radius: 999px; display: inline-block; background: var(--dsw-alias-state-success-primary) }
.skc_pluginDotOff{ background: var(--dsw-alias-label-tertiary) }
@media (max-width: 767px){
.skc_detailTitle{ font-size: 20px }
}
.skc_workspace[data-compact] .skc_detailColumns{ grid-template-columns: minmax(0, 1fr); gap: 24px }

.skc_marketInstallDialog.skc_marketInstallDialog{ width: min(560px, 100vw - 32px) }
.skc_marketConfirmDialog.skc_marketConfirmDialog{ width: min(460px, 100vw - 32px) }
.skc_detailDangerFill.skc_detailDangerFill{
background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 74%, var(--dsw-alias-label-primary));
color: var(--dsw-alias-label-primary-foreground);
}
@media (hover: hover){ .skc_detailDangerFill.skc_detailDangerFill:hover:not(:disabled){ background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 86%, var(--dsw-alias-label-primary)) } }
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
