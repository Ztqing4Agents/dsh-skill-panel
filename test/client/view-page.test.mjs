/**
 * L3 — the page shell and installed workspace orchestration: header/tabs, grouped sidebar,
 * welcome pane, unified detail in the right pane, refresh progress and compact layout.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createStore } from '../../src/client/state.js';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['page', 'header', 'sidebarList', 'welcomePane', 'installedDetail', 'pluginDetail', 'detailControls']);
  t = await zhTranslator();
});

function row(overrides = {}) {
  return {
    name: 'hand-written',
    description: 'A local skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'local',
    rule: 'R9',
    confidence: 'high',
    symlink: false,
    path: '/skills/hand-written/SKILL.md',
    realPath: null,
    enabled: true,
    writable: true,
    readonlyReason: null,
    upstream: null,
    version: null,
    ...overrides,
  };
}

function payload() {
  return {
    groups: [
      { key: 'builtin', skills: [row({ name: 'office', provider: 'runtime', partition: 'builtin', rule: 'R8', path: null, writable: false, readonlyReason: 'provider-store' })] },
      { key: 'local', skills: [row({ name: 'dev-docs-standards', symlink: true, path: null, realPath: '/Users/me/Skills/dev-docs-standards/SKILL.md', writable: false, readonlyReason: 'symlink' }), row({ name: 'hand-written', enabled: false })] },
      { key: 'installed', skills: [row({ name: 'ui-design', partition: 'installed', rule: 'R7', upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' }, version: '1.2.4' })] },
    ],
    counts: { total: 4, disabled: 1, excluded: 2 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

function renderPage(setup = {}) {
  const store = createStore();
  if (setup.status === 'loading') store.actions.loading();
  else if (setup.status === 'error') store.actions.failed({ code: 'E_INTERNAL', message: 'boom' });
  else store.actions.ready(setup.payload ?? payload());
  if (typeof setup.after === 'function') setup.after(store);
  const api = { list: async () => {}, toggle: async () => {}, toggleProvider: async () => {}, skillDetail: async () => ({ body: '正文' }) };
  return renderToStaticMarkup(createElement(modules.page.SkillsPage, { store, api, t }));
}

function elementsOf(node, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) { for (const child of node) elementsOf(child, found); return found; }
  found.push(node);
  if (node.type === modules.header.PageHeader) {
    elementsOf(modules.header.PageHeader(node.props), found);
    return found;
  }
  elementsOf(node.props?.children, found);
  return found;
}

function mountPage(api, store = createStore()) {
  if (store.getSnapshot().status === 'idle' && store.getSnapshot().payload === null) store.actions.ready(payload());
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  return { store, render: mounted.render };
}

const sidebarOf = (tree) => elementsOf(tree).find((element) => element.type?.name === 'SidebarList') ?? null;
const detailOf = (tree) => elementsOf(tree).find((element) => element.type?.name === 'InstalledDetail') ?? null;
const refreshOf = (tree) => elementsOf(tree).find((element) => element.props?.['aria-label'] === t('page.refresh') && typeof element.props?.onClick === 'function') ?? null;

test('K22/K23 首屏是双栏工作区：侧栏按已安装→本地→内置分组，右侧是欢迎态（不自动选中首项）', () => {
  const html = renderPage();
  assert.ok(html.includes('class="skc_pageBody" data-skc-body=""'));
  assert.ok(html.includes('class="skc_workspace"'));
  const installed = html.indexOf('data-skc-sidebar-group="installed"');
  const local = html.indexOf('data-skc-sidebar-group="local"');
  const builtin = html.indexOf('data-skc-sidebar-group="builtin"');
  assert.ok(installed >= 0 && local > installed && builtin > local, '分组顺序 已安装→本地→内置');
  assert.ok(html.includes('class="skc_entry"'));
  assert.ok(html.includes('data-skc-welcome="select"'), '有技能但未选中 ⇒ 欢迎态');
  assert.ok(html.includes(t('welcome.selectTitle')));
  assert.equal(detailOf(mountPage({}).render()), null, '桌面默认不自动选中首项');
  assert.equal(html.includes('skc_card'), false, '旧卡片结构不在');
});

test('K24 loading：工作区显示读取中文案（status），不画旧骨架卡；error：alert + 重试按钮', () => {
  const loading = renderPage({ status: 'loading', payload: null });
  assert.match(loading, /class="skc_workspaceLoading" role="status">正在读取技能…/);
  assert.equal(loading.includes('skc_card'), false);
  const error = renderPage({ status: 'error', payload: null });
  assert.ok(error.includes('class="skc_failure"'));
  assert.ok(error.includes('role="alert"'));
  assert.ok(error.includes('>重试<'));
});

test('K25/K28 页签：两个 tab，默认已安装；切到市场挂载市场面板、工作区退场，工具条 hidden', () => {
  const installed = renderPage();
  assert.equal((installed.match(/role="tab"/g) ?? []).length, 2);
  assert.ok(installed.includes('class="skc_workspace"'));
  const market = renderPage({ after: (store) => store.actions.setTab('market') });
  assert.ok(market.includes('class="skc_marketSection"'));
  assert.equal(market.includes('class="skc_workspace"'), false, '市场页签不渲染工作区');
  assert.match(market, /<div class="skc_toolbar" hidden="">/, '市场页签页头工具条 hidden');
  assert.equal(market.includes('skc_pageIntro'), false);
});

test('K26/K119 页头：没有可见状态位、没有计数、没有副标题/ⓘ；结论只在行内圆点', () => {
  const html = renderPage({ after: (store) => store.actions.versionsPatch('skillhub:ake:ui-design', { key: 'skillhub:ake:ui-design', phase: 'ready', candidate: '2.0.0', installed: '1.2.4', at: Date.now() }) });
  assert.equal(html.includes('class="skc_status"'), false);
  assert.equal(/个技能可更新|部分技能检查更新失败|所有技能均为最新版本/.test(html), false);
  assert.equal(html.includes('共 4 个技能'), false);
  assert.equal(html.includes('skc_pageIntro'), false);
  assert.equal(html.includes('aria-label="关于技能"'), false);
  assert.ok(html.includes('class="skc_updateDot"'), '可更新只在侧栏行上画圆点');
});

test('K111 选中技能：右侧显示统一详情，页头/侧栏保留，无旧 detailPage/detailDrag/面包屑', () => {
  const { render, store } = mountPage({ skillDetail: async () => ({ body: '# 标题\n\n正文' }) });
  let tree = render();
  const sidebar = sidebarOf(tree);
  assert.ok(sidebar !== null, 'SidebarList 在页面树里');
  const groups = modules.sidebarList.buildSidebarGroups({ payload: payload(), visuals: {}, checks: {}, t });
  const target = groups.find((group) => group.key === 'installed').entries[0];
  sidebar.props.onSelect(target);
  tree = render();
  assert.ok(detailOf(tree) !== null, '详情组件出现');
  const html = renderToStaticMarkup(tree);
  assert.ok(html.includes('data-skc-installed-detail="filesystem#ui-design"'));
  assert.ok(html.includes('class="skc_workspace"'));
  assert.ok(html.includes('class="skc_pageBar skc_pageBarWithTabs"'), '页头仍在');
  for (const gone of ['skc_detailPage', 'skc_detailDrag', 'skc_marketCrumb', 'skc_detailBodyBox', 'skc_card']) {
    assert.equal(html.includes(gone), false, `旧结构 ${gone} 不在`);
  }
  assert.equal(store.getSnapshot().detail.key, 'filesystem#ui-design');
});

test('K111 内置插件条目打开统一插件详情；选中插件清掉技能详情', () => {
  const { render, store } = mountPage({});
  let tree = render();
  const groups = modules.sidebarList.buildSidebarGroups({ payload: payload(), visuals: {}, checks: {}, t });
  const plugin = groups.find((group) => group.key === 'builtin').entries[0];
  sidebarOf(tree).props.onSelect(plugin);
  tree = render();
  const html = renderToStaticMarkup(tree);
  assert.ok(html.includes('data-skc-plugin-detail="runtime"'));
  assert.equal(store.getSnapshot().pluginDetail, 'runtime');
});

test('K137 刷新轮只有隐藏播报：checking 长句 / loading 读取句；静止态没有可见状态句', () => {
  const { render, store } = mountPage({});
  let tree = render();
  const annOf = (node) => elementsOf(node).find((element) => typeof element.props?.className === 'string' && element.props.className.split(' ').includes('skc_progressAnnouncement')) ?? null;
  assert.equal(annOf(tree), null, '静止态无播报');
  store.actions.progressSet({ phase: 'checking', current: 1, total: 2 });
  tree = render();
  assert.equal(annOf(tree).props.role, 'status');
  assert.ok(String(annOf(tree).props.children).includes('1/2'));
  store.actions.progressSet({ phase: 'loading' });
  assert.ok(String(annOf(render()).props.children).includes(t('page.loading')));
  store.actions.progressSet(null);
  assert.equal(annOf(render()), null);
  assert.equal(renderToStaticMarkup(render()).includes('skc_status'), false);
});

test('K179/K180 刷新进度：按钮只放短计数 n/N；整轮 disabled+aria-busy，进行中再点无效', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = { list: 0 };
  const api = {
    list: async () => { calls.list += 1; return gate; },
    toggle: async () => {},
    toggleProvider: async () => {},
    marketVersions: async ({ source }) => ({ versions: [{ version: source === 'skillhub' ? '2.0.0' : '1.2.4' }], total: 1 }),
  };
  const { render, store } = mountPage(api);
  let tree = render();
  const btn = refreshOf(tree);
  assert.equal(btn.props.disabled, false);
  btn.props.onClick();
  tree = render();
  const busy = refreshOf(tree);
  assert.equal(busy.props['aria-busy'], true);
  assert.equal(busy.props.disabled, true);
  assert.equal(calls.list, 1, '只发一轮');
  busy.props.onClick();
  assert.equal(calls.list, 1, '进行中再点不排第二轮');
  const labels = elementsOf(tree).filter((element) => typeof element.props?.className === 'string' && element.props.className.includes('skc_toolbarLabel'));
  assert.ok(labels.some((element) => element.props.children === t('page.refresh')), 'loading 档按钮仍显示刷新');
  release(store.getSnapshot().payload);
  await new Promise((resolve) => setTimeout(resolve, 500));
  tree = render();
  assert.equal(refreshOf(tree).props['aria-busy'], false, '整轮结束后恢复');
  assert.equal(refreshOf(tree).props.disabled, false);
});

test('K137 市场页签：工具条整行 hidden 而页面标题仍在', () => {
  const { render, store } = mountPage({});
  store.actions.setTab('market');
  const tree = render();
  const toolbar = elementsOf(tree).find((element) => element.props?.className === 'skc_toolbar');
  assert.equal(toolbar.props.hidden, true);
  assert.ok(elementsOf(tree).some((element) => element.props?.className === 'skc_pageTitle'));
});

test('K134 页头添加组：主按钮打开添加弹窗，chevron 菜单两项；主按钮点击进入 idle 弹窗', () => {
  const { render } = mountPage({});
  const tree = render();
  const add = elementsOf(tree).find((element) => element.props?.['aria-label'] === t('add.label') && typeof element.props?.onClick === 'function');
  assert.ok(add !== undefined);
  add.props.onClick();
  const html = renderToStaticMarkup(render());
  assert.match(html, /role="dialog"/);
  assert.ok(html.includes(t('add.title')));
});

test('K148 添加菜单锚点不在 addBusy 时禁用（否则关闭菜单焦点掉 body）', async () => {
  const source = await import('node:fs/promises').then((fs) => fs.readFile('src/client/header.jsx', 'utf8'));
  const at = source.indexOf("className={cn('addMore')}");
  const block = source.slice(at, source.indexOf('</Button>', at));
  assert.match(block, /disabled=\{!loaded\}/);
  assert.equal(/disabled=\{[^}]*addBusy/.test(block), false);
});

test('紧凑视图：选中时隐藏侧栏显示详情+返回栏；未选中只显侧栏；返回清空选中', () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  try {
    const { render, store } = mountPage({ skillDetail: async () => ({ body: '正文' }) });
    let tree = render();
    let sidebar = sidebarOf(tree);
    assert.equal(sidebar.props.hidden, false, '未选中：侧栏可见');
    const groups = modules.sidebarList.buildSidebarGroups({ payload: payload(), visuals: {}, checks: {}, t });
    const target = groups.find((group) => group.key === 'installed').entries[0];
    sidebar.props.onSelect(target);
    tree = render();
    sidebar = sidebarOf(tree);
    assert.equal(sidebar.props.hidden, true, '选中：侧栏隐藏');
    const html = renderToStaticMarkup(tree);
    assert.ok(html.includes('class="skc_mobileBar"'));
    assert.match(html, /class="skc_mobileBar"[\s\S]*aria-hidden="true"/);
    const back = elementsOf(tree).find((element) => element.props?.className === 'skc_back');
    assert.ok(back !== undefined, '返回栏按钮在');
    back.props.onClick();
    tree = render();
    assert.equal(sidebarOf(tree).props.hidden, false, '返回后侧栏回来');
    assert.equal(store.getSnapshot().detail, null);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
