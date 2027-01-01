/**
 * Phase 3 market contract: list default / grid option, independent persisted view key,
 * manual refresh, primitives-backed market detail, installed action cross-tab navigation
 * with return context preserved, and the matching style ticks.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createStore } from '../../src/client/app/runtime.ts';
import { loadClientModules, zhTranslator, ROOT } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';
import { collectElements } from '../helpers/dom-tree.mjs';
import { flattenDoubling, readClientCss } from '../helpers/skc-css.mjs';

let modules;
let t;
let card;
let filters;

before(async () => {
  modules = await loadClientModules(['page', 'panel', 'filters', 'card', 'detail', 'workspace']);
  card = modules.card;
  filters = modules.filters;
  t = await zhTranslator();
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function row(overrides = {}) {
  return {
    name: 'gamma',
    description: 'Installed gamma skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'installed',
    rule: 'R7',
    confidence: 'high',
    symlink: false,
    path: '/skills/gamma/SKILL.md',
    realPath: null,
    enabled: true,
    writable: true,
    readonlyReason: null,
    upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'gamma' },
    version: '1.0.0',
    ...overrides,
  };
}

function payload() {
  return {
    groups: [
      { key: 'builtin', skills: [] },
      { key: 'local', skills: [] },
      { key: 'installed', skills: [row()] },
    ],
    counts: { total: 1, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

function item(overrides = {}) {
  return {
    id: 'skillhub:ake:gamma',
    sourceId: 'skillhub',
    owner: 'ake',
    slug: 'gamma',
    publisherId: 'user_tin',
    displayName: 'Gamma Skill',
    summary: 'A compact summary for the list row.',
    description: 'Installed gamma skill.',
    version: '1.0.0',
    iconUrl: 'https://example.test/icon.png',
    downloads: 12000,
    saves: 34,
    score: 55385,
    author: 'Ake',
    tags: ['tool'],
    ...overrides,
  };
}

function marketStore({ grid = false, ...seed } = {}) {
  const store = createStore();
  store.actions.ready(payload());
  store.actions.setTab('market');
  store.actions.marketInstalledLoaded({
    'skillhub:ake:gamma': {
      name: 'gamma', version: '1.0.0', path: '/skills/gamma',
      skillFile: '/skills/gamma/SKILL.md', exists: true,
    },
  }, {}, {});
  if (typeof seed.item === 'function') seed.item(store);
  return store;
}

function seededStore() {
  const store = createStore();
  store.actions.ready(payload());
  store.actions.setTab('market');
  store.actions.marketBootReady({
    sources: [{ id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' }],
    categories: [{ key: 'dev-tools', name: '开发工具', nameEn: 'Developer tools', count: 4 }],
    categoriesOk: true,
  });
  store.actions.marketInstalledLoaded({
    'skillhub:ake:gamma': {
      name: 'gamma', version: '1.0.0', path: '/skills/gamma',
      skillFile: '/skills/gamma/SKILL.md', exists: true,
    },
  }, {}, {});
  store.actions.marketCommitKeyword('gamma');
  store.actions.marketSetFilter({ source: 'skillhub', category: 'dev-tools', sort: 'downloads' });
  store.actions.marketPageAppended({
    key: store.getSnapshot().market ? undefined : undefined,
    pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
    merged: [item()],
  });
  store.actions.marketSetScroll(640);
  store.actions.marketLocale('zh');
  return store;
}

function elementsOf(node) {
  return collectElements(node);
}

function renderWithStorage(store, value, fn) {
  const previous = globalThis.window;
  globalThis.window = {
    ...(previous ?? {}),
    localStorage: {
      getItem: (key) => (key === 'dsh.skill-panel.market-view' ? value : null),
      setItem: (key, next) => { globalThis.__storedView = [key, next]; },
    },
  };
  globalThis.__storedView = null;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

const API = {
  list: async () => payload(),
  toggle: async () => {},
  toggleProvider: async () => {},
  skillDetail: async () => ({ body: 'Gamma body' }),
  marketBootstrap: async () => ({ sources: [], categories: [] }),
  marketList: async () => ({ items: [item()], next: null }),
  marketDetail: async () => ({ item: item(), overview: 'x', files: [] }),
  marketInstalled: async () => ({ items: {}, claims: {}, claimsById: {} }),
  marketVersions: async () => ({ versions: [{ version: '1.0.0' }], latest: '1.0.0', total: 1 }),
};

test('view preference: list default, grid persisted under the independent key, invalid/errors fall back', () => {
  const ws = modules.workspace;
  assert.equal(ws.MARKET_VIEW_STORAGE_KEY, 'dsh.skill-panel.market-view');
  assert.equal(ws.normalizeMarketView('grid'), 'grid');
  assert.equal(ws.normalizeMarketView('list'), 'list');
  for (const bad of ['cards', '', null, undefined, {}, 3]) {
    assert.equal(ws.normalizeMarketView(bad), 'list', 'unknown view falls back to list');
  }
  let value = null;
  const mem = { getItem: () => value, setItem: (_k, v) => { value = v; } };
  assert.equal(ws.readMarketView(mem), 'list', 'empty storage defaults to list');
  value = 'garbage';
  assert.equal(ws.readMarketView(mem), 'list', 'invalid stored value falls back to list');
  value = 'grid';
  assert.equal(ws.readMarketView(mem), 'grid', 'stored grid is honored');
  assert.equal(ws.writeMarketView(mem, 'bogus'), 'list', 'writes only the normalized list value');
  assert.equal(value, 'list');
  assert.equal(ws.writeMarketView({ setItem() { throw new Error('quota'); } }, 'grid'), 'grid', 'write errors are swallowed');
  assert.equal(ws.readMarketView({ getItem() { throw new Error('denied'); } }), 'list', 'read errors fall back to list');
});

test('default view is list; stored grid switches layout; toolbar toggles and persists without reload', () => {
  const store = seededStore();
  const listHtml = renderWithStorage(store, null, () => renderToStaticMarkup(createElement(modules.panel.MarketPanel, {
    store, api: API, t,
  })));
  assert.match(listHtml, /<ul class="skc_marketGrid" data-view="list"/, 'no preference: list');
  assert.match(listHtml, /<li class="skc_marketCard skc_marketRow"/, 'list row uses marketRow');
  assert.equal(listHtml.includes('class="skc_marketBody"'), false, 'list row omits grid body');
  assert.match(listHtml, /class="[^"]*skc_marketRowIcon[^"]*"/, 'list icon slot is marked');
  assert.match(listHtml, /<img[^>]+referrerPolicy="no-referrer"/, 'list icon keeps the no-referrer probe image');
  assert.match(listHtml, /class="skc_marketDesc skc_marketRowDesc"/, 'one-line description in row');
  assert.match(listHtml, /class="skc_marketMeta skc_marketRowMeta"[^>]*>v1\.0\.0 · SkillHub · 评分 4\.6 · 下载 1\.2万 · 收藏 34</, 'metadata line has version / source / compact stats');
  assert.ok(listHtml.includes('aria-label="切换为网格视图"'), 'list 态只渲染一颗目标态按钮（指向网格视图）');
  assert.equal(listHtml.includes('aria-label="切换为列表视图"'), false, 'list 态没有列表视图按钮（不再是双按钮分段槽）');
  assert.ok(listHtml.includes('aria-label="刷新"'), 'refresh button is in the market toolbar');
  // 0.4 Discover order: sort → view switch → refresh (refresh is the rightmost control).
  const toolbarAt = listHtml.indexOf('class="skc_marketToolbar"');
  const toolbar = listHtml.slice(toolbarAt, listHtml.indexOf('</div>', toolbarAt) + 6);
  const sortAt = toolbar.indexOf('aria-label="排序"');
  const switchAt = toolbar.indexOf('aria-label="切换为网格视图"');
  const refreshAt = toolbar.indexOf('aria-label="刷新"');
  assert.ok(sortAt < switchAt && switchAt < refreshAt, '工具栏顺序：排序 → 切换为网格视图 → 刷新（刷新在末位）');
  assert.equal((toolbar.match(/aria-label="切换为(网格|列表)视图"/g) ?? []).length, 1, '视图切换只有一颗按钮');
  assert.equal(toolbar.includes('aria-pressed'), false, '视图切换不带 aria-pressed 分段态');
  assert.equal(toolbar.includes('skc_marketViewButton'), false, '视图切换不带自定义 class（复用宿主 Button ghost/sm）');
  // GRID_ICON matches the host's flat-list-outline: 14×14 rendered, 16×16 viewBox,
  // stroke-width 1 (ICON_REGULAR_STROKE), round caps/joins, grid cells at 2.5/9.5.
  const gridTag = toolbar.slice(toolbar.lastIndexOf('<button', switchAt), toolbar.indexOf('</button>', switchAt) + 9);
  const gridSvg = gridTag.slice(gridTag.indexOf('<svg'), gridTag.indexOf('</svg>') + 6);
  assert.match(gridSvg, /width="14" height="14"/, '网格图标与列表图标同为 14×14');
  assert.match(gridSvg, /viewBox="0 0 16 16"/, '网格图标 viewBox 与宿主 flat-list-outline 同为 16×16');
  assert.match(gridSvg, /stroke-width="1"/, '网格图标 stroke-width=1（ICON_REGULAR_STROKE）');
  assert.match(gridSvg, /stroke-linecap="round" stroke-linejoin="round"/, '圆头圆角');
  assert.equal((gridSvg.match(/x="2\.5" y="(2\.5|9\.5)"/g) ?? []).length, 2, '格位 2.5');
  assert.equal((gridSvg.match(/x="9\.5" y="(2\.5|9\.5)"/g) ?? []).length, 2, '格位 9.5');

  const gridHtml = renderWithStorage(store, 'grid', () => renderToStaticMarkup(createElement(modules.panel.MarketPanel, {
    store, api: API, t,
  })));
  assert.match(gridHtml, /<ul class="skc_marketGrid" data-view="grid"/, 'stored grid selects grid');
  assert.match(gridHtml, /<li class="skc_marketCard"/, 'grid card has no row modifier');
  assert.ok(gridHtml.includes('class="skc_marketBody"'), 'grid keeps description/tags/stats body');
  assert.ok(gridHtml.includes('class="skc_marketSourceMark"'), 'grid keeps source mark in title row');
  assert.ok(gridHtml.includes('aria-label="切换为列表视图"'), 'grid 态只渲染一颗目标态按钮（指向列表视图）');
  assert.equal(gridHtml.includes('aria-label="切换为网格视图"'), false, 'grid 态没有网格视图按钮');
  const gridToolbarAt = gridHtml.indexOf('class="skc_marketToolbar"');
  const gridToolbar = gridHtml.slice(gridToolbarAt, gridHtml.indexOf('</div>', gridToolbarAt) + 6);
  const listSwitchAt = gridToolbar.indexOf('aria-label="切换为列表视图"');
  const listTag = gridToolbar.slice(gridToolbar.lastIndexOf('<button', listSwitchAt), gridToolbar.indexOf('</button>', listSwitchAt) + 9);
  const listSvg = listTag.slice(listTag.indexOf('<svg'), listTag.indexOf('</svg>') + 6);
  assert.match(listSvg, /width="14" height="14"/, '列表图标同为 14×14 宿主原语');

  const view = mountHooks(modules.panel.MarketPanel, { store, api: API, t });
  const before = globalThis.window;
  globalThis.window = { localStorage: { getItem: () => 'list', setItem: (k, v) => { globalThis.__storedView = [k, v]; } } };
  globalThis.__storedView = null;
  try {
    let tree = view.render();
    const toolbar = elementsOf(tree).find((el) => el.type?.name === 'MarketFilters');
    assert.ok(toolbar !== undefined, 'toolbar rendered');
    assert.equal(toolbar.props.view, 'list');
    toolbar.props.onView('grid');
    tree = view.render();
    assert.equal(elementsOf(tree).find((el) => el.type?.name === 'MarketFilters').props.view, 'grid', 'clicking grid state updates without reload');
    assert.deepEqual(globalThis.__storedView, ['dsh.skill-panel.market-view', 'grid'], 'toggle persists to the independent key');
    // Throwing storage must not crash the toggle.
    globalThis.window = { localStorage: { getItem: () => null, setItem() { throw new Error('denied'); } } };
    const throwing = mountHooks(modules.panel.MarketPanel, { store, api: API, t });
    const tToolbar = elementsOf(throwing.render()).find((el) => el.type?.name === 'MarketFilters');
    tToolbar.props.onView('grid');
    assert.equal(elementsOf(throwing.render()).find((el) => el.type?.name === 'MarketFilters').props.view, 'grid', 'in-memory view still changes when storage throws');
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
    delete globalThis.__storedView;
  }
});

test('view switch is one host ghost/sm icon button whose click calls onView with the target view', () => {
  const store = seededStore();
  const seen = [];
  const base = {
    market: store.getSnapshot().market,
    t,
    onInput() {},
    onCommit() {},
    onFilter() {},
    onView: (next) => seen.push(next),
  };
  const mounted = mountHooks(filters.MarketFilters, { ...base, view: 'list' });
  const viewButtonOf = (tree) => elementsOf(tree)
    .filter((el) => el.type?.name === 'Button')
    .find((el) => typeof el.props['aria-label'] === 'string' && el.props['aria-label'].startsWith('切换为'));

  const toGrid = viewButtonOf(mounted.render());
  assert.ok(toGrid !== undefined, 'list 态渲染视图切换按钮');
  assert.equal(toGrid.props['aria-label'], '切换为网格视图', 'list 态按钮的标签指向目标态（网格）');
  assert.equal(toGrid.props.className, undefined, '不传自定义 className（与刷新按钮同构复用宿主 ghost/sm）');
  assert.equal(toGrid.props['aria-pressed'], undefined, '不带 aria-pressed（单图标目标态，不是分段槽）');
  toGrid.props.onClick();
  assert.deepEqual(seen, ['grid'], 'list 态点击调用 onView("grid")');

  const toList = viewButtonOf(mounted.render({ ...base, view: 'grid' }));
  assert.ok(toList !== undefined, 'grid 态渲染视图切换按钮');
  assert.equal(toList.props['aria-label'], '切换为列表视图', 'grid 态按钮的标签指向目标态（列表）');
  toList.props.onClick();
  assert.deepEqual(seen, ['grid', 'list'], 'grid 态点击调用 onView("list")');
});

test('manual refresh re-reads first page + installed ledger, keeps query, and disables the refresh button while busy', async () => {
  const store = seededStore();
  const calls = [];
  const refreshed = item({ displayName: 'Gamma Refreshed' });
  const api = {
    ...API,
    marketList: async (query) => { calls.push(['list', query]); return { items: [refreshed], next: null }; },
    marketInstalled: async () => { calls.push(['installed']); return { items: {}, claims: {}, claimsById: {} }; },
  };
  const view = mountHooks(modules.panel.MarketPanel, { store, api, t });
  let tree = view.render();
  let toolbar = elementsOf(tree).find((el) => el.type?.name === 'MarketFilters');
  assert.equal(toolbar.props.refreshing, false);
  await toolbar.props.onRefresh();
  assert.equal(calls.filter((entry) => entry[0] === 'list').length, 1, 'refresh issues one first-page request');
  assert.equal(calls.filter((entry) => entry[0] === 'installed').length, 1, 'refresh re-reads installed ledger');
  const query = calls.find((entry) => entry[0] === 'list')[1];
  assert.equal(query.keyword, 'gamma');
  assert.equal(query.source, 'skillhub');
  assert.equal(query.category, 'dev-tools');
  assert.equal(query.sort, 'downloads');
  assert.equal(query.cursor, undefined, 'refresh restarts at page one');
  const market = store.getSnapshot().market;
  assert.equal(market.items[0].displayName, 'Gamma Refreshed', 'new page replaced the list');
  assert.equal(market.items.length, 1);
  assert.equal(market.pages, 1, 'refresh keeps the loaded page count at one');
  assert.equal(market.listStatus, 'ready');
  assert.equal(market.keyword, 'gamma', 'manual refresh does not clear the query');
  assert.deepEqual(market.filters, { source: 'skillhub', category: 'dev-tools', sort: 'downloads' }, 'filters survive refresh');
  tree = view.render();
  toolbar = elementsOf(tree).find((el) => el.type?.name === 'MarketFilters');
  assert.equal(toolbar.props.refreshing, false, 'indicator clears when the round settles');

  const busyHtml = renderToStaticMarkup(createElement(filters.MarketFilters, {
    market: market, t, view: 'list', refreshing: true,
  }));
  assert.match(busyHtml, /aria-label="刷新"[^>]*disabled=""/, 'refresh button disabled while refreshing');
  assert.match(busyHtml, /data-state="ongoing"/, 'ongoing dot in refresh button');
});

test('market detail uses DetailDocument for loading/ready and FailureNotice for failure', () => {
  const store = createStore();
  const target = item();
  store.actions.marketDetailOpen(target);
  const loading = renderWithStorage(store, null, () => renderToStaticMarkup(createElement(modules.detail.MarketDetail, {
    detail: store.getSnapshot().market.detail, market: store.getSnapshot().market, t,
    onBack() {}, onRetry() {}, onInstall() {}, onUpdate() {},
  })));
  assert.ok(loading.includes('data-detail-document'), 'loading state renders DetailDocument');
  assert.match(loading, /role="status"[^>]*aria-label="正在读取详情…"/, 'loading skeleton uses localized document label');

  store.actions.marketDetailFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' });
  const failed = renderWithStorage(store, null, () => renderToStaticMarkup(createElement(modules.detail.MarketDetail, {
    detail: store.getSnapshot().market.detail, market: store.getSnapshot().market, t,
    onBack() {}, onRetry() {}, onInstall() {}, onUpdate() {},
  })));
  assert.ok(failed.includes('data-stub-failure-notice'), 'failure renders primitives FailureNotice');
  assert.ok(failed.includes('读不到这个技能的详情'), 'failure shows market.detailError');
  assert.match(failed, /role="alert"/, 'failure announces via alert');
  assert.equal(failed.includes('skc_marketFailure'), false, 'old local failure container retired');

  store.actions.marketDetailOpen(target);
  store.actions.marketDetailReady({ item: target, overview: '## Overview\n\nBody text.', files: [{ path: 'SKILL.md', size: 10 }] });
  const ready = renderWithStorage(store, null, () => renderToStaticMarkup(createElement(modules.detail.MarketDetail, {
    detail: store.getSnapshot().market.detail, market: store.getSnapshot().market, t,
    onBack() {}, onRetry() {}, onInstall() {}, onUpdate() {},
  })));
  assert.ok(ready.includes('class="stub_detailDocument" role="region" aria-label="概览"'), 'ready state renders DetailDocument region');
  assert.ok(ready.includes('Body text.'), 'markdown body flows through the shared document pipeline');
  assert.ok(ready.includes('class="skc_marketDetailDocument"'), 'document wrapper exists');
  assert.ok(ready.includes('class="skc_marketFiles"'), 'files remain below the document');
});

test('installed action opens the installed detail from market and returning restores market context and scroll', async () => {
  const store = seededStore();
  store.actions.marketDetailOpen(item());
  store.actions.marketDetailReady({ item: item(), overview: 'x', files: [] });
  const view = mountHooks(modules.page.SkillsPage, { store, api: API, t });
  let tree = view.render();
  let panel = elementsOf(tree).find((el) => el.type?.name === 'MarketPanel');
  assert.ok(typeof panel.props.onOpenInstalled === 'function', 'page wires the cross-tab handler');
  panel.props.onOpenInstalled(item(), {
    name: 'gamma', version: '1.0.0', path: '/skills/gamma', skillFile: '/skills/gamma/SKILL.md', exists: true,
  });
  await flush();
  let snap = store.getSnapshot();
  assert.equal(snap.tab, 'installed', 'switch to installed tab');
  assert.equal(snap.detailOrigin, 'market', 'detail remembers market origin');
  assert.equal(snap.detail.key, 'filesystem#gamma', 'right detail selects the installed skill');
  assert.equal(snap.market.detail, null, 'market detail closes when leaving');
  assert.equal(snap.market.scrollTop, 640, 'market list scroll is retained');
  tree = view.render();
  const installed = elementsOf(tree).find((el) => el.type?.name === 'InstalledDetail');
  assert.ok(installed !== undefined, 'installed detail rendered');
  assert.equal(installed.props.origin, 'market', 'desktop detail shows market back affordance');
  assert.equal(installed.props.row.name, 'gamma');
  installed.props.onBackToMarket();
  snap = store.getSnapshot();
  assert.equal(snap.tab, 'market', 'return switches back to market tab');
  assert.equal(snap.detail, null);
  assert.equal(snap.detailOrigin, null);
  assert.equal(snap.market.keyword, 'gamma', 'keyword preserved');
  assert.equal(snap.market.filters.source, 'skillhub');
  assert.equal(snap.market.filters.category, 'dev-tools');
  assert.equal(snap.market.filters.sort, 'downloads');
  assert.equal(snap.market.scrollTop, 640, 'scroll restored from the retained offset');
  assert.equal(snap.market.items.length, 1, 'loaded market page kept without refetch');
  tree = view.render();
  const html = renderWithStorage(store, 'grid', () => renderToStaticMarkup(tree));
  assert.ok(html.includes('data-skc-market-detail=') === false, 'return lands on the market list, not market detail');
  assert.ok(html.includes('data-skc-market-id="skillhub:ake:gamma"'), 'market item is still on screen');
});

test('compact cross-tab opens the detail screen; mobile back returns to market', async () => {
  const store = seededStore();
  const previous = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  try {
    const view = mountHooks(modules.page.SkillsPage, { store, api: API, t });
    let tree = view.render();
    const panel = elementsOf(tree).find((el) => el.type?.name === 'MarketPanel');
    panel.props.onOpenInstalled(item(), {
      name: 'gamma', version: '1.0.0', path: '/skills/gamma', skillFile: '/skills/gamma/SKILL.md', exists: true,
    });
    await flush();
    tree = view.render();
    const installed = elementsOf(tree).find((el) => el.type?.name === 'InstalledDetail');
    assert.ok(installed !== undefined, 'compact opens installed detail screen');
    assert.equal(installed.props.origin, null, 'compact uses the sticky mobile bar instead of an in-detail breadcrumb');
    const back = elementsOf(tree).find((el) => el.type === 'button' && String(el.props?.className).includes('skc_back'));
    assert.ok(back !== undefined, 'compact mobile back bar rendered');
    assert.ok(JSON.stringify(back.props.children).includes('发现'), 'compact back label uses Discover');
    back.props.onClick();
    await flush();
    assert.equal(store.getSnapshot().tab, 'market', 'compact back returns to market');
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('installed / latest button is enabled ghost/sm with aria-label and invokes the cross-tab callback', () => {
  const store = createStore();
  store.actions.marketInstalledLoaded({
    'skillhub:ake:gamma': {
      name: 'gamma', version: '1.0.0', path: '/skills/gamma',
      skillFile: '/skills/gamma/SKILL.md', exists: true,
    },
  }, {}, {});
  let opened = 0;
  const action = card.InstallAction({
    item: item(),
    market: store.getSnapshot().market,
    t,
    onOpenInstalled: () => { opened += 1; },
  });
  assert.equal(action.props.variant, 'ghost');
  assert.equal(action.props.size, 'sm');
  assert.equal(action.props.disabled, undefined);
  assert.equal(action.props['aria-label'], '在我的技能中查看 Gamma Skill');
  action.props.onClick();
  assert.equal(opened, 1, 'click triggers installed-tab navigation');
});

test('list 首屏骨架为 4 行横向行（48 图标 + 两条 bar），grid 保留 6 卡骨架', () => {
  const store = createStore();
  store.actions.ready(payload());
  store.actions.setTab('market');
  store.actions.marketBootReady({ sources: [], categories: [], categoriesOk: true });
  store.actions.marketInstalledLoaded({}, {}, {});
  store.actions.marketListLoading();
  const listHtml = renderWithStorage(store, null, () => renderToStaticMarkup(createElement(modules.panel.MarketPanel, {
    store, api: API, t,
  })));
  assert.match(listHtml, /<ul class="skc_marketGrid" data-view="list"[^>]*role="status"/, 'list skeleton is status');
  assert.equal((listHtml.match(/class="skc_marketCard skc_marketRow"/g) ?? []).length, 4, 'list skeleton has four rows');
  assert.equal((listHtml.match(/skc_marketRowIcon[^"]*skc_skeletonIcon|skc_skeletonIcon[^"]*skc_marketRowIcon/g) ?? []).length, 4, 'each row has a 48 icon placeholder');
  assert.equal((listHtml.match(/skc_skeletonBar/g) ?? []).length, 8, 'each row has two text bars');
  const gridHtml = renderWithStorage(store, 'grid', () => renderToStaticMarkup(createElement(modules.panel.MarketPanel, {
    store, api: API, t,
  })));
  assert.equal((gridHtml.match(/class="skc_marketCard"/g) ?? []).length, 6, 'grid skeleton keeps six cards');
});

test('market phase 3 style ticks: 1000px tab panel, list/grid rules, 48 icon + 36 image, click layer, detail back', async () => {
  const css = flattenDoubling(readClientCss(ROOT));
  const ruleOf = (selector) => {
    const at = css.indexOf(`${selector}{`);
    return at === -1 ? '' : css.slice(at, css.indexOf('}', at) + 1);
  };
  const panel = ruleOf('.skc_tabPanel');
  assert.match(panel, /max-width: var\(--skc-host-market-outer-max\)/, 'tab panel max width 取宿主令牌（1000px）');
  assert.match(panel, /padding: 20px 20px 48px/, 'tab panel padding 20 20 48');
  assert.match(panel, /gap: 16px/, 'tab panel gap 16');
  assert.match(panel, /margin: 0 auto/, 'tab panel centered');
  const list = ruleOf('.skc_marketGrid');
  assert.match(list, /flex-direction: column/, 'list container column');
  assert.match(list, /gap: 2px/, 'list gap 2px');
  const grid = ruleOf(".skc_marketGrid[data-view='grid']");
  assert.match(grid, /repeat\(auto-fill, minmax\(280px, 1fr\)\)/, 'grid retains auto-fill 280');
  assert.match(grid, /gap: 12px/, 'grid gap 12');
  const row = ruleOf('.skc_marketRow');
  for (const decl of ['flex-direction: row', 'align-items: center', 'gap: var(--skc-host-market-card-gap)', 'margin: var(--skc-host-market-card-margin)', 'padding: var(--skc-host-market-card-padding)', 'border-radius: var(--dsw-radius-xl)']) {
    assert.ok(row.includes(decl), `list row declares ${decl}`);
  }
  assert.equal(/border:/.test(row), false, 'list row borderless');
  const icon = ruleOf('.skc_marketRowIcon');
  assert.match(icon, /width: var\(--skc-host-card-icon-size\); height: var\(--skc-host-card-icon-size\)/, 'list icon slot 取宿主令牌（48x48）');
  assert.match(icon, /border: \.5px solid var\(--dsw-alias-border-l3\)/, 'list icon slot hairline l3');
  assert.match(icon, /border-radius: var\(--dsw-radius-lg\)/, 'list icon slot radius16');
  const img = ruleOf('.skc_marketRowIconImg');
  assert.match(img, /width: 100%; height: 100%/, 'list image fills the 48px slot');
  assert.match(img, /object-fit: cover/, 'list image cover');
  const desc = ruleOf('.skc_marketRowDesc');
  assert.match(desc, /font-size: 13px; line-height: 18px/, 'list description 13/18');
  assert.match(desc, /-webkit-line-clamp: 1/, 'list description one line');
  assert.match(ruleOf('.skc_marketCardOpen::after'), /inset: 0/, 'click layer fills row');
  assert.match(ruleOf('.skc_marketCardOpen::after'), /border-radius: var\(--dsw-radius-xl\)/, 'click layer radius 20');
  assert.match(ruleOf('.skc_marketCardEnd'), /z-index: 1/, 'action remains above click layer');
  assert.equal(css.includes('.skc_marketViewSwitch'), false, '自造视图切换槽规则已删（复用宿主 Button ghost/sm）');
  assert.equal(css.includes('.skc_marketViewButton'), false, '自造视图切换按钮规则已删');
  assert.match(ruleOf('.skc_marketDetailDocument') + ruleOf(".skc_marketDetailDocument [data-detail-document] [role='region']"), /overflow: visible/, 'market detail flattens inner document scroll');
  const back = ruleOf('.skc_detailBack');
  assert.match(back, /font-size: 12\.5px/, 'detail back affordance tick');
  assert.match(back, /color: var\(--dsw-alias-label-tertiary\)/, 'detail back uses tertiary token');
});
