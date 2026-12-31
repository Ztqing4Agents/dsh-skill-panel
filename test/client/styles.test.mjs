/**
 * `src/client/styles.ts` — one class-name helper and one stylesheet string.
 * Contract: AGENTS.md hard rule 4 and docs/contracts/client.md.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { primitiveClassNames, primitiveSelectorDoublingViolations, ruleBlocks, specificityOf, subjectCompounds } from '../helpers/skc-css.mjs';
import { ROOT } from '../helpers/ssr.mjs';
import { cn, injectStyles } from '../../src/client/styles.ts';
import * as styles from '../../src/client/styles.ts';

test('cn 给每个名字加 skc_ 前缀，不泄漏宿主类名', () => {
  assert.equal(cn('page'), 'skc_page');
  assert.equal(cn('card', 'cardHead'), 'skc_card skc_cardHead');
  assert.equal(cn(''), 'skc_');
});

test('styles.ts 只导出 cn 与 injectStyles 两个口子', () => {
  assert.deepEqual(Object.keys(styles).sort(), ['cn', 'injectStyles']);
});

test('没有 DOM 时 injectStyles 静默返回（SSR 可渲染）', () => {
  assert.equal(typeof document, 'undefined');
  assert.equal(injectStyles(), undefined);
});

test('有 DOM 时注入一个带 data-plugin-css 钩子的 style 标签，且不重复注入', () => {
  const appended = [];
  const created = [];
  globalThis.document = {
    querySelector: (selector) => created.find((tag) => selector.includes(tag.dataset.pluginCss)) ?? null,
    createElement: () => { const tag = { dataset: {}, textContent: '' }; created.push(tag); return tag; },
    head: { appendChild: (tag) => appended.push(tag) },
  };
  try {
    injectStyles();
    injectStyles();
    assert.equal(appended.length, 1);
    assert.equal(appended[0].dataset.pluginCss, 'dsh-skill-panel/client.css');
    assert.ok(appended[0].textContent.includes('.skc_page'));
  } finally {
    delete globalThis.document;
  }
});

test('样式表里没有同名 --dsw-* 变量声明，只用宿主令牌', () => {
  const css = capturedCss();
  assert.equal(/--dsw-[a-z-]+\s*:/.test(css), false);
  assert.ok(css.includes('var(--dsw-alias-label-primary)'));
});

test('样式表只用 skc_ 前缀的类名，不出现宿主构建哈希类名，也没有旧 .skc_card*', () => {
  const css = capturedCss();
  const classes = [...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
  const stray = classes.filter((name) => !name.startsWith('skc_'));
  assert.deepEqual([...new Set(stray)], [], '所有选择器类名都是 skc_ 前缀');
  assert.equal(/\.skc_card\b|\.skc_card[A-Z]/.test(css), false, '旧 .skc_card* 类全部清掉');
});

test('样式表覆盖设计里点名的每一个挂点类', () => {
  const css = capturedCss();
  const classes = new Set([...css.matchAll(/\.(skc_[A-Za-z0-9_]+)/g)].map((match) => `.${match[1]}`));
  for (const name of [
    '.skc_page', '.skc_pageBody', '.skc_pageBar', '.skc_pageHead', '.skc_pageTitle', '.skc_pageTabList',
    '.skc_workspace', '.skc_navigationShell', '.skc_navigation', '.skc_scrollList', '.skc_searchHeader',
    '.skc_searchField', '.skc_searchInput', '.skc_searchClear', '.skc_group', '.skc_groupTitle', '.skc_entries',
    '.skc_entryRow', '.skc_entry', '.skc_entryIcon', '.skc_entryIconImg', '.skc_entryLabel', '.skc_updateDot',
    '.skc_expand', '.skc_resizeHandle', '.skc_welcome', '.skc_welcomeArtwork', '.skc_welcomeTitle', '.skc_welcomeHint',
    '.skc_detailPane', '.skc_mobileBar', '.skc_back', '.skc_detail', '.skc_detailHero', '.skc_detailHeroIcon',
    '.skc_detailTitle', '.skc_detailDescription', '.skc_detailActions', '.skc_detailActionButton', '.skc_detailMoreAction',
    '.skc_detailDanger', '.skc_detailSectionNavigation', '.skc_detailTabs', '.skc_detailColumns', '.skc_detailMain',
    '.skc_detailRail', '.skc_detailFacts', '.skc_detailDocument', '.skc_callRow', '.skc_callIcon', '.skc_roTag',
    '.skc_failure', '.skc_skeletonFill', '.skc_iconTile', '.skc_marketIconImg', '.skc_tabPanel',
  ]) {
    assert.ok(classes.has(name), `样式表里有 ${name}`);
  }
});

test('A.5 图标：.skc_iconTile 是 48 内容盒、17/700 大写首字母、颜色只读行内变量', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_iconTile');
  for (const declaration of [
    'border: .5px solid var(--dsw-alias-border-l3)', 'border-radius: var(--dsw-radius-lg)',
    'width: var(--skc-host-card-icon-size)', 'height: var(--skc-host-card-icon-size)', 'background: var(--skc-avatar-bg, transparent)',
    'background-clip: padding-box', 'color: var(--skc-avatar-ink, var(--dsw-alias-label-secondary))',
    'font-size: 17px', 'font-weight: 700', 'text-transform: uppercase', 'display: inline-flex',
  ]) assert.ok(body.includes(declaration), `容器写了 ${declaration}`);
  assert.equal(/box-sizing\s*:/.test(body), false, '宿主原样 content-box，不写 box-sizing');
  assert.equal(/--skc-avatar-(bg|ink)\s*:/.test(css), false, '样式表不自己声明 --skc-avatar-*');
});

test('A.6 骨架图标：.skc_skeletonIcon 覆盖底色并排在 .skc_iconTile 之后，不读头像变量', () => {
  const css = capturedCss();
  assert.ok(css.indexOf('.skc_skeletonIcon{') > css.indexOf('.skc_iconTile{'), '骨架覆盖排在基类之后');
  const body = ruleBody(css, '.skc_skeletonIcon');
  assert.match(body, /border-color:\s*#0000/);
  assert.match(body, /background:\s*var\(--dsw-alias-bg-skeleton\)/);
  assert.equal(body.includes('avatar'), false);
});

test('A.5 详情 Hero 图标：48×48、radius-md、与侧栏一致的头像底色、实图铺满 48 框、内描边 .5px border-l2；标题 22/20、描述 14', () => {
  const css = capturedCss();
  const icon = ruleBody(css, '.skc_detailHeroIcon');
  for (const declaration of ['width: var(--skc-host-card-icon-size)', 'height: var(--skc-host-card-icon-size)', 'border-radius: var(--dsw-radius-md)', 'background: var(--skc-avatar-bg, var(--dsw-alias-bg-layer-2))']) {
    assert.ok(icon.includes(declaration), `Hero 图标写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_detailHeroIcon::after'), /border:\s*\.5px solid var\(--dsw-alias-border-l2\)/);
  assert.match(ruleBody(css, '.skc_detailHeroImg'), /width: 100%; height: 100%; object-fit: cover; border-radius: inherit/);
  const title = ruleBody(css, '.skc_detailTitle');
  assert.match(title, /font-size:\s*22px/);
  assert.match(title, /font-weight:\s*500/);
  assert.match(ruleBody(css, '.skc_detailDescription'), /font-size:\s*14px/);
  const media = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(media, /\.skc_detailTitle\{ font-size: 20px \}/, '≤767 标题降到 20');
});

test('A.5 正文直接显示：没有旧 detailBodyBox 滚动框/发丝线，DetailDocument 内部滚动区被摊平', () => {
  const css = capturedCss();
  assert.equal(css.includes('skc_detailBodyBox'), false);
  assert.equal(css.includes('skc_detailPage'), false);
  assert.equal(css.includes('skc_detailDrag'), false);
  assert.match(css, /\.skc_detailDocument \[data-detail-document\] \[role='region'\]\{[^}]*max-height:\s*none; overflow:\s*visible; border:\s*0; padding:\s*0/);
});

test('K110 滚动容器与 0.4 对齐：.skc_pageBody 不留 scrollbar-gutter，也不用 overflow-y: scroll；桌面独立详情滚动', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_pageBody');
  assert.equal(/scrollbar-gutter\s*:/.test(body), false, '.skc_pageBody 不声明 scrollbar-gutter（0.4 宿主 .pageBody 无此声明）');
  assert.equal(/(\.skc_pageBody|\.skc_workspace|\.skc_navigationShell)\{[^}]*scrollbar-gutter/.test(css), false, '外层与侧栏不留旧 stable 沟槽');
  assert.match(body, /position:\s*relative/);
  assert.match(body, /overflow:\s*hidden auto/);
  assert.match(body, /--skc-mine-top-offset:\s*calc\(var\(--skc-host-header-compact-height\) \+ 1px\)/, '顶栏底线偏移取宿主令牌（52px + 1px）');
  assert.match(body, /align-items:\s*flex-start/, '工作区形态');
  assert.match(body, /gap:\s*0/);
  assert.equal(/overflow(-y)?:\s*[^;]*\bscroll\b/.test(body), false, '外层工作区不得出现 overflow-y: scroll');
  assert.equal(body.includes('overflow-y: scroll'), false);
  const page = ruleBody(css, '.skc_page');
  assert.match(page, /container:\s*skc-page \/ size/);
  assert.match(page, /padding:\s*0 var\(--skc-page-inset\)/, '页面外壳左右内缩对齐宿主 0.4');
  const bar = ruleBody(css, '.skc_pageBar');
  assert.match(bar, /container:\s*plugin-page-bar \/ inline-size/);
  assert.match(bar, /position:\s*sticky; top:\s*0; z-index:\s*5/);
  assert.match(bar, /background:\s*var\(--dsw-alias-bg-base\)/);
  assert.match(bar, /padding-inline:\s*20px 16px/, '顶栏左 20 / 右 16');
  assert.match(bar, /border-bottom:\s*\.5px solid var\(--dsw-alias-border-l3\)/, '顶栏底线与侧栏右竖线形成 T 字交角');
  assert.match(bar, /width:\s*100%; max-width:\s*none; margin-inline:\s*0/);
  assert.match(ruleBody(css, '.skc_pageBody'), /width:\s*calc\(100% \+ 2 \* var\(--skc-page-inset\)\); max-width:\s*none/);
  assert.match(ruleBody(css, '.skc_pageBody'), /margin-inline:\s*calc\(-1 \* var\(--skc-page-inset\)\)/);
  assert.match(ruleBody(css, '.skc_pageBody[data-workspace-desktop]'), /overflow:\s*hidden/);
  assert.match(ruleBody(css, '.skc_toolbar'), /gap:\s*12px/);
  assert.match(ruleBody(css, '.skc_workspace:not([data-compact])'), /height:\s*var\(--skc-mine-available-height\)/);
  const pane = ruleBody(css, '.skc_workspace:not([data-compact]) .skc_detailPane');
  for (const declaration of ['height: var(--skc-mine-available-height)', 'overflow-y: auto', 'scrollbar-gutter: stable', 'overscroll-behavior: contain']) {
    assert.ok(pane.includes(declaration), `独立详情滚动容器写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_navigationShell'), /height:\s*var\(--skc-mine-available-height\)/);
  assert.match(ruleBody(css, '.skc_pageTabList.skc_pageTabList'), /margin-inline:\s*-6px 0/);
  assert.match(ruleBody(css, ".skc_pageTabList.skc_pageTabList [role='tab']"), /padding:\s*0 6px/);
  assert.match(ruleBody(css, '.skc_searchHeader'), /border-bottom:\s*\.5px solid transparent/);
  assert.match(ruleBody(css, '.skc_searchHeader\[data-scrolled\]'), /border-bottom-color:\s*var\(--dsw-alias-border-l3\)/);
  assert.equal(css.includes('skc_searchDivider'), false, '滚动分割线不再动态插删 DOM');
  assert.equal(css.includes('skc_marketSourceSelect'), true, '来源下拉带独立对齐类');
  assert.match(ruleBody(css, '.skc_tabPanel'), /max-width:\s*var\(--skc-host-market-outer-max\); margin:\s*0 auto; box-sizing:\s*border-box; padding:\s*20px 20px 48px/);
  assert.match(ruleBody(css, '.skc_tabPanel > *'), /max-width:\s*var\(--skc-host-page-content-max\)/);
  assert.equal(/margin-left:\s*-8px/.test(ruleBody(css, '.skc_marketSelect')), false, '排序下拉不带负左边距');
  assert.equal(/font-weight:\s*500/.test(ruleBody(css, '.skc_marketSelect')), false, '排序下拉不再自带 font-weight:500');
  assert.match(ruleBody(css, '.skc_marketSourceSelect'), /font-weight:\s*500/, '来源下拉独享 font-weight:500');
  assert.match(ruleBody(css, '.skc_marketSourceSelect'), /margin-left:\s*-8px/);
  assert.match(ruleBody(css, '.skc_marketToolbar'), /gap:\s*8px/, '工具栏控件间距 8px');
  const versionCard = ruleBody(css, '.skc_detailVersionCard');
  assert.match(versionCard, /container-type:\s*inline-size; container-name:\s*skc-version-panel; overflow:\s*hidden/);
  assert.match(versionCard, /border:\s*\.5px solid var\(--dsw-alias-settings-card-stroke\)/);
  assert.match(versionCard, /background:\s*var\(--dsw-alias-settings-card-fill\)/);
  assert.match(versionCard, /border-radius:\s*var\(--dsw-radius-xl\)/);
  assert.match(ruleBody(css, '.skc_detailVersionRow'), /min-height:\s*64px; padding:\s*12px 16px/);
  assert.equal(ruleBody(css, '.skc_detailColumns').includes('border-top'), false, '宿主宽屏详情列不画顶部横线');
  assert.match(ruleBody(css, '.skc_detailVersionHead'), /gap:\s*10px; margin-bottom:\s*12px/);
  assert.match(ruleBody(css, '.skc_detailVersionHead .skc_detailRailTitle'), /margin:\s*0/);
  assert.match(ruleBody(css, '.skc_detailVersionSpacer'), /flex:\s*1/);
  assert.match(ruleBody(css, '.skc_detailRecheck.skc_detailRecheck'), /margin-inline-end:\s*-8px/);
  assert.match(ruleBody(css, 'button.skc_detailVersionRow'), /cursor:\s*pointer/);
  assert.ok(css.includes('@media (hover: hover){\nbutton.skc_detailVersionRow:hover{ background: var(--dsw-alias-interactive-bg-hover) }'), '头部 hover 灰底限定在 hover 设备');
  assert.match(ruleBody(css, ".skc_detailVersionRow[aria-expanded='true']"), /background:\s*var\(--dsw-alias-bg-module-platform\)/, '展开态头部保持灰底');
  assert.match(ruleBody(css, '.skc_detailVersionChevron.skc_detailVersionChevron'), /transition:\s*transform 160ms ease/);
  assert.match(ruleBody(css, ".skc_detailVersionRow[aria-expanded='true'] .skc_detailVersionChevron.skc_detailVersionChevron"), /transform:\s*rotate\(180deg\)/);
  assert.match(ruleBody(css, '.skc_detailCheckedAt'), /font-size:\s*12px; line-height:\s*18px/);
  assert.match(ruleBody(css, '.skc_detailVersionFact'), /display:\s*inline-flex; align-items:\s*center; gap:\s*8px/);
  assert.match(ruleBody(css, '.skc_sectionHead .skc_detailRailTitle'), /margin:\s*0/);
  assert.match(ruleBody(css, '.skc_detailCallEnd'), /gap:\s*12px/);
  assert.match(ruleBody(css, ".skc_pluginState[data-enabled='false']"), /color:\s*var\(--dsw-alias-label-tertiary\)/);
  const repo = ruleBody(css, '.skc_detailRepoLink');
  for (const declaration of ['display: inline', 'color: var(--dsw-alias-label-secondary)', 'font-size: 12px', 'line-height: 20px', 'text-decoration: none', 'overflow-wrap: anywhere']) {
    assert.ok(repo.includes(declaration), `仓库链接写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_detailRepoLink > svg'), /vertical-align:\s*-1\.5px; margin-inline-start:\s*4px/);
  assert.ok(css.includes('@media (hover: hover){\n.skc_detailRepoLink:hover{ color: var(--dsw-alias-label-primary); text-decoration: underline }'));
});

test('K110 侧栏条目可点：.skc_entry 是唯一按钮；hover 只在 hover 设备；选中用 aria-current 背景', () => {
  const css = capturedCss();
  const entry = ruleBody(css, '\n.skc_entry');
  for (const declaration of ['min-height: 34px', 'padding: 5px 6px', 'font-size: 13px', 'line-height: 22px', 'border-radius: var(--dsw-radius-md)', 'cursor: pointer']) {
    assert.ok(entry.includes(declaration), `条目写了 ${declaration}`);
  }
  assert.match(ruleBody(css, ".skc_entry[aria-current='page']"), /background-color:\s*var\(--dsw-alias-interactive-bg-hover\)/);
  const hoverAt = css.indexOf('@media (hover: hover){ .skc_entryRow:hover .skc_entry');
  assert.ok(hoverAt >= 0, 'hover 底色只在 @media (hover: hover) 内');
  assert.equal(/\.skc_entryRow:hover/.test(css.slice(0, hoverAt)), false);
  const coarse = css.slice(css.indexOf('@media (pointer: coarse){ .skc_entry'));
  assert.match(coarse, /min-height:\s*44px/, '触屏条目 44px');
  assert.match(ruleBody(css, '.skc_expand'), /height:\s*28px/);
});

test('K110 插件页组件行：padding 10 0、发丝线分隔、无 hover 底色；插件副行两行裁切', () => {
  const css = capturedCss();
  const call = ruleBody(css, '.skc_callRow');
  assert.match(call, /padding:\s*10px 0/);
  assert.match(ruleBody(css, '.skc_callRow + .skc_callRow'), /border-top:\s*\.5px solid var\(--dsw-alias-border-l2\)/);
  assert.equal(/\.skc_callRow:hover/.test(css), false, '插件技能行没有 hover');
  assert.match(ruleBody(css, '.skc_callDesc'), /-webkit-line-clamp:\s*2/);
  assert.equal(ruleBody(css, '.skc_detailDescription').includes('line-clamp'), false, '技能描述故意不裁');
});

test('A.9 统一 48 框内全幅铺满：.skc_pluginIconImg / .skc_marketIconImg / .skc_marketRowIconImg', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_pluginIconImg');
  assert.deepEqual(body.split(';').map((part) => part.trim()).filter(Boolean), ['width: 100%', 'height: 100%', 'object-fit: cover']);
  assert.ok(css.indexOf('.skc_pluginIconImg{') > css.indexOf('.skc_marketIconImg{'));
  assert.match(ruleBody(css, '.skc_marketIconImg'), /width:\s*100%; height:\s*100%;\s*object-fit:\s*cover/);
  assert.match(ruleBody(css, '.skc_marketRowIconImg'), /width:\s*100%; height:\s*100%; object-fit:\s*cover/);
});

test('K136 类名总数与既有挂点的规则条数（终版精修实测）', async () => {
  const css = capturedCss();
  const classes = [...new Set([...css.matchAll(/\.(skc_[A-Za-z0-9_]+)/g)].map((match) => match[1]))];
  assert.equal(classes.length, 228, `skc_ 类名总数 228（实际 ${classes.length}）`);
  assert.equal(css.includes('--skc-entry-icon-size'), false, '废弃变量 --skc-entry-icon-size 已删');
  const counts = (name) => (css.match(new RegExp(`\\.${name}(?![A-Za-z0-9_])`, 'g')) ?? []).length;
  assert.equal(counts('skc_addGroup'), 1);
  assert.equal(counts('skc_addPrimary'), 6);
  assert.equal(counts('skc_addMore'), 4);
  assert.equal(counts('skc_detailDanger'), 6);
  assert.equal(counts('skc_detailDangerFill'), 4);
  assert.equal(classes.includes('skc_pageTabList'), true);
  assert.equal(classes.includes('skc_card'), false);
  assert.equal(classes.includes('skc_status'), false);
  assert.equal(css.includes('`'), false, '模板字符串里没有反引号');
});

test('K148 添加菜单的四条宿主刻度（逐字取宿主「插件」页那个菜单）', () => {
  const css = capturedCss();
  assert.match(ruleBody(css, '.skc_addMenu.skc_addMenu'), /width:\s*320px; max-width:\s*calc\(100vw - 48px\)/);
  assert.match(ruleBody(css, ".skc_addMenu.skc_addMenu [role='menuitem']"), /height:\s*72px; box-sizing:\s*border-box; gap:\s*10px; padding:\s*6px 12px/);
  const desc = ruleBody(css, '.skc_addMenuDescription');
  assert.match(desc, /font-size:\s*12px; line-height:\s*18px/);
  assert.match(desc, /-webkit-line-clamp:\s*2/);
  assert.match(desc, /-webkit-box-orient:\s*vertical/);
});

test('K154 传给 primitive 的 skc_ 类：构建期把所有原语选择器双写（20 类）', () => {
  const css = capturedCss();
  const primitives = new Set(primitiveClassNames(join(ROOT, 'src', 'client')));
  assert.equal(primitives.size, 20, `原语类恰好 20 个（实际 ${primitives.size}：${[...primitives].sort().join(', ')}）`);
  for (const name of ['skc_pageTabList', 'skc_detailActionButton', 'skc_detailTabs', 'skc_detailVersionChevron', 'skc_addMore', 'skc_addMenu', 'skc_sourcesDialog']) {
    assert.ok(primitives.has(name), `原语类集合点名包含 ${name}`);
  }
  for (const name of ['skc_marketRowIcon', 'skc_marketSearchField']) {
    assert.equal(primitives.has(name), false, `${name} 不是原语类`);
  }
  const violations = primitiveSelectorDoublingViolations(css, primitives);
  assert.deepEqual(violations, [], '所有含原语类的规则都恰好双写');
  for (const name of primitives) {
    assert.ok(new RegExp(`\\.${name}\\.${name}(?![A-Za-z0-9_])`).test(css), `${name} 在样式表里双写`);
    assert.equal(new RegExp(`\\.${name}\\.${name}\\.${name}(?![A-Za-z0-9_])`).test(css), false, `${name} 不三写`);
  }
  assert.match(css, /\.skc_marketRowIcon\{/, '非原语类保持单类');
});

test('K162 更新蓝点：6×6、business-primary、flex none', () => {
  const css = capturedCss();
  const dot = ruleBody(css, '.skc_updateDot');
  assert.match(dot, /flex:\s*none/);
  assert.match(dot, /width:\s*6px/);
  assert.match(dot, /height:\s*6px/);
  assert.match(dot, /border-radius:\s*50%/);
  assert.match(dot, /background:\s*var\(--dsw-alias-state-business-primary\)/);
});

test('K169 .skc_detailDanger 与宿主 danger 等价：两条声明、几何不重复、hover 红雾在 @media 内', () => {
  const css = capturedCss();
  const rule = ruleBody(css, '.skc_detailDanger.skc_detailDanger');
  assert.equal(rule.includes('--dsh-button-outline-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent)'), true);
  assert.equal(rule.includes('color: var(--dsw-alias-state-error-primary)'), true);
  assert.equal(/border\s*:/.test(rule), false);
  assert.equal(/height\s*:|padding\s*:|line-height\s*:|font-size\s*:|border-radius\s*:|gap\s*:/.test(rule), false, '几何交给 Button primitive');
  assert.match(ruleBody(css, '.skc_detailDanger.skc_detailDanger:disabled'), /opacity:\s*\.4/);
  assert.ok(css.includes('@media (hover: hover){ .skc_detailDanger.skc_detailDanger:hover:not(:disabled){ background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent) } }'));
});

test('K136 工作区双栏、侧栏宽度/搜索/行/详情列的阶段2刻度与精修批 2 精细刻度', () => {
  const css = capturedCss();
  const ws = ruleBody(css, '.skc_workspace');
  assert.match(ws, /--skc-host-workspace-grid-columns:\s*var\(--skc-mine-sidebar-width, var\(--skc-host-mine-sidebar-width\)\) minmax\(0, 1fr\)/);
  assert.match(ws, /grid-template-columns:\s*var\(--skc-host-workspace-grid-columns\)/);
  assert.match(ws, /gap:\s*0/);
  assert.match(ws, /--skc-mine-top-offset:\s*calc\(var\(--skc-host-header-compact-height\) \+ 1px\)/);
  assert.match(ruleBody(css, '.skc_searchHeader'), /padding-block:\s*14px/);
  const field = ruleBody(css, '.skc_searchField');
  for (const declaration of ['height: 32px', 'border: .5px solid var(--dsw-alias-border-l4)', 'border-radius: var(--dsw-radius-md)']) assert.ok(field.includes(declaration), declaration);
  assert.match(ruleBody(css, '.skc_searchInput'), /font-size:\s*13px; line-height:\s*18px/);
  assert.match(css.slice(css.indexOf('@media (pointer: coarse){ .skc_searchInput')), /font-size:\s*16px; line-height:\s*24px/);
  assert.match(ruleBody(css, '.skc_searchClear'), /width:\s*24px; height:\s*24px/);
  assert.match(ruleBody(css, '.skc_groupTitle'), /font-size:\s*14px; line-height:\s*20px; font-weight:\s*400/);
  assert.match(ruleBody(css, '.skc_groupHeader'), /margin:\s*0 6px 8px/);
  assert.match(ruleBody(css, '.skc_group + .skc_group'), /margin-block-start:\s*24px/);
  assert.match(ruleBody(css, '.skc_scrollList'), /padding-block:\s*10px 24px/);
  assert.match(ruleBody(css, '.skc_entries'), /gap:\s*2px/);
  assert.match(ruleBody(css, '\n.skc_entryIcon'), /width:\s*24px; height:\s*24px/);
  assert.match(ruleBody(css, '.skc_entryIconImg'), /width:\s*22px; height:\s*22px; object-fit:\s*contain; border-radius:\s*var\(--dsw-radius-sm\)/);
  assert.match(ruleBody(css, '.skc_entryLetter'), /width:\s*22px; height:\s*22px/);
  assert.match(ruleBody(css, '.skc_entryLetter'), /font-size:\s*11px/);
  assert.match(ruleBody(css, '.skc_detailColumns'), /grid-template-columns:\s*var\(--skc-host-detail-columns\)/);
  assert.match(ruleBody(css, '.skc_detailColumns'), /gap:\s*var\(--skc-host-detail-gap\)/);
  assert.match(ruleBody(css, '.skc_detailColumns'), /margin-top:\s*var\(--skc-host-detail-margin-top\)/);
  assert.match(ruleBody(css, '.skc_detailRail'), /position:\s*static/);
  assert.match(ruleBody(css, '.skc_workspaceContent'), /padding:\s*44px 40px 40px/);
  assert.match(ruleBody(css, '.skc_workspace[data-compact] .skc_workspaceContent'), /padding:\s*20px 20px 40px/);
  const mobileBar = ruleBody(css, '.skc_mobileBar');
  for (const declaration of ['position: sticky', 'top: var(--skc-mine-top-offset)', 'z-index: 2', 'padding: 8px 20px', 'background: var(--dsw-alias-bg-base)', 'border-bottom: .5px solid var(--skc-mine-divider)']) {
    assert.ok(mobileBar.includes(declaration), `返回栏写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_back'), /min-height:\s*32px/);
  const facts = ruleBody(css, '.skc_detailFacts');
  assert.equal(/border/.test(facts), false, '事实表无分割线');
  assert.match(facts, /gap:\s*20px/, '事实表区块间距 20px 对齐宿主 .facts');
  assert.match(ruleBody(css, '.skc_detailRail'), /gap:\s*20px/, '右轨区块间距 20px 对齐宿主 .rail');
  assert.match(ruleBody(css, '.skc_detailFacts code'), /font-family:\s*var\(--ds-font-family-code\)/);
});

test('版本卡与更新弹窗刻度：状态圆标三色、版本号等宽、卡片内展开与弹窗宽度', () => {
  const css = capturedCss();
  const mark = ruleBody(css, '.skc_detailVersionMark');
  assert.match(ruleBody(css, '.skc_detailVersionMark'), /border-radius:\s*50%; corner-shape:\s*round;/);
  for (const declaration of ['width: 32px', 'height: 32px', 'background: var(--dsw-alias-bg-module-platform)', 'color: var(--dsw-alias-label-secondary)']) {
    assert.ok(mark.includes(declaration), `版本状态圆标写了 ${declaration}`);
  }
  assert.match(ruleBody(css, ".skc_detailVersionMark[data-tone='info']"), /background:\s*color-mix\(in srgb, var\(--dsw-alias-state-business-primary\) 10%, transparent\);\s*color:\s*var\(--dsw-alias-state-business-primary\)/);
  assert.match(ruleBody(css, ".skc_detailVersionMark[data-tone='success']"), /color:\s*var\(--dsw-alias-state-success-primary\)/);
  assert.match(ruleBody(css, ".skc_detailVersionMark[data-tone='warn']"), /color:\s*var\(--dsw-alias-state-warn-primary\)/);
  assert.match(ruleBody(css, ".skc_detailVersionMark[data-tone='error']"), /color:\s*var\(--dsw-alias-state-error-primary\)/);
  assert.match(ruleBody(css, '.skc_detailVersionNumber'), /font-family:\s*var\(--ds-font-family-code\)/);
  assert.match(ruleBody(css, '.skc_detailVersionNumber'), /font-variant-numeric:\s*tabular-nums/);
  assert.match(ruleBody(css, '.skc_detailVersionBody'), /padding:\s*0 16px; border-top:\s*\.5px solid var\(--dsw-alias-border-l2\)/);
  assert.match(ruleBody(css, '.skc_detailVersionItem'), /grid-template-columns:\s*minmax\(0, 1fr\) max-content 56px/);
  assert.match(ruleBody(css, '.skc_detailVersionItem:last-child'), /border-bottom:\s*0/);
  assert.match(ruleBody(css, '.skc_detailVersionAction'), /min-width:\s*56px/);
  assert.match(ruleBody(css, '.skc_detailVersionMeta'), /padding:\s*12px 0; border-top:\s*\.5px solid var\(--dsw-alias-border-l2\)/);
  assert.match(ruleBody(css, '.skc_detailVersionRow'), /display:\s*grid; grid-template-columns:\s*32px minmax\(0, 1fr\)/);
  assert.match(ruleBody(css, '.skc_detailVersionRow'), /column-gap:\s*12px; row-gap:\s*12px/, '头部 gap 对齐宿主 12px');
  assert.match(ruleBody(css, '.skc_detailVersionRow > .skc_detailVersionEnd'), /grid-column:\s*2; grid-row:\s*2; justify-self:\s*start/, 'N 个新版本/收起对齐右侧文字栏下方');
  assert.match(ruleBody(css, '.skc_detailVersionChevron.skc_detailVersionChevron'), /transition:\s*transform 160ms ease/);
  assert.match(ruleBody(css, ".skc_detailVersionRow[aria-expanded='true'] .skc_detailVersionChevron.skc_detailVersionChevron"), /transform:\s*rotate\(180deg\)/);
  assert.ok(css.includes('@container skc-version-panel (max-width: 460px)'));
  assert.ok(css.includes('@container skc-version-panel (max-width: 320px)'));
  assert.match(ruleBody(css, '.skc_marketInstallDialog'), /width:\s*min\(560px, 100%\); max-height:\s*min\(800px, 100%\)/);
  assert.match(ruleBody(css, '.skc_marketConfirmDialog'), /width:\s*min\(460px, 100%\); max-height:\s*min\(800px, 100%\)/);
  assert.match(ruleBody(css, '.skc_updateContent'), /min-height:\s*0; overflow-y:\s*auto/);
  assert.match(ruleBody(css, '.skc_updateVersionNumber'), /font-family:\s*var\(--ds-font-family-code\)/);
  assert.match(ruleBody(css, '.skc_updateVersionNumber[data-old]'), /color:\s*var\(--dsw-alias-label-tertiary\)/);
  assert.match(ruleBody(css, '.skc_updateSteps'), /list-style:\s*none/);
  assert.match(ruleBody(css, '.skc_updateOutcome'), /display:\s*flex; align-items:\s*center; gap:\s*12px/);
  assert.match(ruleBody(css, '.skc_updateStepDot'), /border-radius:\s*50%; corner-shape:\s*round/);
  assert.match(ruleBody(css, ".skc_updateStep[data-state='done'] .skc_updateStepDot"), /color:\s*var\(--dsw-alias-state-success-primary\)/);
  assert.match(ruleBody(css, ".skc_updateStep[data-state='failed'] .skc_updateStepDot"), /color:\s*var\(--dsw-alias-state-error-primary\)/);
  assert.match(ruleBody(css, ".skc_updateStep[data-state='unknown'] .skc_updateStepDot"), /border:\s*\.5px solid var\(--dsw-alias-border-l3\)/);
  assert.match(ruleBody(css, '.skc_detailActions'), /--skc-action-height:\s*36px/);
  assert.match(css.slice(css.indexOf('@media (pointer: coarse){\n.skc_detailActions')), /--skc-action-height:\s*44px/);
});

test('0.4 Discover 工具栏刻度：8px gap、来源字重、32px Input 圆角、视图切换轻槽与激活 token', () => {
  const css = capturedCss();
  assert.match(ruleBody(css, '.skc_marketToolbar'), /gap:\s*8px/, '工具栏控件间距 8px');
  assert.equal(/font-weight:/.test(ruleBody(css, '.skc_marketSelect')), false, '排序下拉不带字重覆盖（宿主 Button 默认）');
  const source = ruleBody(css, '.skc_marketSourceSelect');
  assert.match(source, /font-weight:\s*500/, '来源下拉加粗');
  assert.match(source, /margin-left:\s*-8px/, '来源下拉负边距与宿主页头对齐');

  // 搜索框 32px 高（宿主 Input primitive 同值）；圆角由宿主 Input.module.css 的
  // var(--dsw-radius-md) 提供，面板规则只管几何，不重复写圆角。
  const search = ruleBody(css, '.skc_marketSearch');
  assert.match(search, /height:\s*32px/, '搜索框高度 32px（宿主 Input 同值）');
  assert.match(search, /box-sizing:\s*border-box/);
  assert.match(search, /padding-right:\s*32px/, '× 的让位不变');
  assert.match(ruleBody(css, '.skc_marketSearch input'), /height:\s*100%/);
  const hostInputCss = readFileSync(join(ROOT, 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives', 'src', 'client', 'Input.module.css'), 'utf8');
  assert.match(hostInputCss, /height:\s*32px/, '宿主 Input 高度 32px');
  assert.match(hostInputCss, /border-radius:\s*var\(--dsw-radius-md\)/, '宿主 Input 圆角取 --dsw-radius-md');

  // 视图切换：2px 内边距、细边框、轻底轨、无 margin-left:auto（刷新回到最右端）。
  const sw = ruleBody(css, '.skc_marketViewSwitch');
  assert.equal(/margin-left:\s*auto/.test(sw), false, '视图切换不再抢占最右端');
  assert.match(sw, /padding:\s*2px/, '2px 内边距');
  assert.match(sw, /height:\s*32px/, '外槽与 32px 搜索框严格等高');
  assert.match(sw, /box-sizing:\s*border-box/, '外槽 border-box 不撑高');
  assert.match(sw, /border:\s*\.5px solid var\(--dsw-alias-border-l2\)/, '细边框 l2');
  assert.match(sw, /border-radius:\s*var\(--dsw-radius-md\)/, '圆角与宿主 Input 一致');
  assert.match(sw, /background:\s*var\(--dsw-alias-interactive-bg-hover\)/, '轨道用 hover 轻底');
  const button = ruleBody(css, '.skc_marketViewButton');
  assert.match(button, /height:\s*100%/, '按钮填满外槽可用高度');
  assert.match(button, /min-height:\s*0/, '按钮不受宿主 sm 28px 下限撑破外槽');
  assert.match(button, /padding:\s*0/, '按钮零内边距，图标居中');
  assert.match(button, /border-radius:\s*var\(--dsw-radius-sm\)/, '内圆角比外槽小一档且同心');
  assert.match(button, /color:\s*var\(--dsw-alias-label-secondary\)/, '非激活项次级标签色');
  const active = ruleBody(css, ".skc_marketViewButton[aria-pressed='true']");
  assert.match(active, /background:\s*var\(--dsw-alias-bg-layer-1\)/, '激活项托起底色');
  assert.match(active, /color:\s*var\(--dsw-alias-label-primary\)/, '激活项主标签色');
  assert.match(active, /box-shadow:\s*var\(--dsw-elevation-soft\)/, '激活项轻托起');
});

test('A.3 窄窗（<600px）：@container plugin-page-bar 隐藏 toolbarLabel（含刷新计数），按钮退成 32px 纯图标', () => {
  const css = capturedCss();
  const block = css.indexOf('@container plugin-page-bar (width < 600px)');
  assert.notEqual(block, -1);
  const inside = css.slice(block);
  assert.ok(inside.includes('.skc_toolbarLabel{ display: none }'));
  assert.ok(inside.includes('.skc_pageHead .skc_addButton.skc_addButton, .skc_pageHead .skc_addPrimary.skc_addPrimary{'));
  assert.match(inside, /width:\s*32px; min-width:\s*32px; padding-inline:\s*0/);
  assert.ok(inside.includes('.skc_toolbar{ flex-shrink: 0; max-width: 100% }'));
  assert.equal(css.includes('@container skc-page-bar'), false);
});

test('0.4 页头：52px sticky 单行、底线 T 字交角、下划线页签、旧滚动停靠规则零残留', () => {
  const css = capturedCss();
  const bar = ruleBody(css, '.skc_pageBar');
  for (const declaration of ['position: sticky', 'top: 0', 'z-index: 5', 'background: var(--dsw-alias-bg-base)', 'border-bottom: .5px solid var(--dsw-alias-border-l3)', 'container: plugin-page-bar / inline-size']) {
    assert.ok(bar.includes(declaration), `页头条写了 ${declaration}`);
  }
  const head = ruleBody(css, '\n.skc_pageHead');
  for (const declaration of ['min-height: var(--skc-host-header-compact-height)', 'padding-block: 8px', 'display: grid', 'grid-template-columns: minmax(0, 1fr) auto', 'align-items: center', 'gap: 12px']) {
    assert.ok(head.includes(declaration), `页头行写了 ${declaration}`);
  }
  const title = ruleBody(css, '.skc_pageTitle');
  for (const declaration of ['min-height: 36px', 'height: 36px', 'font-size: 16px', 'font-weight: 500', 'line-height: 24px']) {
    assert.ok(title.includes(declaration), `标题写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_pageBarWithTabs .skc_pageHeading'), /clip-path:\s*inset\(50%\)/);
  const tabs = ruleBody(css, '.skc_pageTabList.skc_pageTabList');
  for (const declaration of ['height: 36px', 'gap: 22px', 'background: transparent', 'border-radius: 0']) assert.ok(tabs.includes(declaration), declaration);
  assert.match(ruleBody(css, ".skc_pageTabList.skc_pageTabList > span[aria-hidden='true']"), /display:\s*none/);
  assert.match(ruleBody(css, ".skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']::after"), /height:\s*2px/);
  assert.ok(css.includes('@media (width <= 767px){\n.skc_pageHead{ gap: 12px }\n.skc_pageTabList.skc_pageTabList{ gap: 18px }'));
  for (const gone of ['data-natural', 'data-measuring', 'skc_pageBar[data-compact]', '--skc-header-', '--skc-part-', 'skc_pageIntro', 'skc_infoButton', '.skc_status{']) {
    assert.equal(css.includes(gone), false, `${gone} 旧残留已清零`);
  }
});

function ruleBody(css, selector) {
  const start = css.indexOf(`${selector}{`);
  assert.notEqual(start, -1, `样式表里有 ${selector} 的规则`);
  const end = css.indexOf('}', start);
  assert.notEqual(end, -1, `${selector} 的规则体闭合`);
  return css.slice(start + selector.length + 1, end);
}

function capturedCss() {
  let captured = '';
  globalThis.document = {
    querySelector: () => null,
    createElement: () => ({
      dataset: {},
      set textContent(value) { captured = value; },
      get textContent() { return captured; },
    }),
    head: { appendChild: () => {} },
  };
  try { injectStyles(); } finally { delete globalThis.document; }
  return captured.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('K217 隐藏态弱化类 skc_sourceNameMuted：只用宿主二级文字令牌，不是原语类', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_sourceNameMuted');
  assert.match(body, /color:\s*var\(--dsw-alias-label-secondary\)/, '用 --dsw-alias-label-secondary 弱化');
  assert.equal(/font-size|line-height|font-weight/.test(body), false, '只改颜色，不重复声明字号/字重（.skc_sourceName 已定）');
  const primitives = new Set(primitiveClassNames(join(ROOT, 'src', 'client')));
  assert.equal(primitives.has('skc_sourceNameMuted'), false, '不是原语类（宿主 primitive 不收它）');
  assert.equal(new RegExp('\\.skc_sourceNameMuted\\.skc_sourceNameMuted(?![A-Za-z0-9_])').test(css), false, '非原语类不双写');
});
