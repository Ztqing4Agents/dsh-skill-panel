/**
 * Phase 2 workspace boundaries: sidebar width storage (exceptions + clamping), literal
 * substring search, collapse windows, resize handle, cross-768 rendering, selected row
 * deletion returning to the welcome pane, and the session TTL version gate.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createStore } from '../../src/client/state.js';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks, mountHooksWithEffects } from '../helpers/hooks.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['page', 'header', 'sidebarList', 'welcomePane', 'installedDetail', 'detailControls', 'workspace']);
  t = await zhTranslator();
});

function row(overrides = {}) {
  return {
    name: 'alpha',
    description: 'First local skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'local',
    rule: 'R9',
    confidence: 'high',
    symlink: false,
    path: '/skills/alpha/SKILL.md',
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
      { key: 'local', skills: [row(), row({ name: 'beta', description: 'Second local skill.' })] },
      { key: 'installed', skills: [row({ name: 'gamma', partition: 'installed', rule: 'R7', upstream: { sourceId: 'clawhub', owner: 'ake', slug: 'gamma' }, version: '1.0.0' })] },
    ],
    counts: { total: 4, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

function elementsOf(node, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) { for (const child of node) elementsOf(child, found); return found; }
  found.push(node);
  if (node.type === modules.header.PageHeader) { elementsOf(modules.header.PageHeader(node.props), found); return found; }
  elementsOf(node.props?.children, found);
  return found;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

test('侧栏宽度：clamp 228–320、四舍五入、非有限数回落默认；存储异常全吞', () => {
  const { clampSidebarWidth, readSidebarWidth, writeSidebarWidth, SIDEBAR_STORAGE_KEY } = modules.workspace;
  assert.equal(SIDEBAR_STORAGE_KEY, 'dsh.skill-panel.sidebar-width', '独立键不与宿主冲突');
  assert.equal(clampSidebarWidth(100), 228);
  assert.equal(clampSidebarWidth(999), 320);
  assert.equal(clampSidebarWidth(240.6), 241);
  assert.equal(clampSidebarWidth('260'), 260);
  assert.equal(clampSidebarWidth(Number.NaN), 228);
  assert.equal(clampSidebarWidth(Infinity), 228);
  assert.equal(clampSidebarWidth(null), 228);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); } };
  assert.equal(readSidebarWidth(storage), 228, '空存储默认 228');
  writeSidebarWidth(storage, 5000);
  assert.equal(mem.get(SIDEBAR_STORAGE_KEY), '320', '写回前夹到 320');
  assert.equal(readSidebarWidth(storage), 320);
  mem.set(SIDEBAR_STORAGE_KEY, '999');
  assert.equal(readSidebarWidth(storage), 320, '读时也夹');
  mem.set(SIDEBAR_STORAGE_KEY, 'not-a-number');
  assert.equal(readSidebarWidth(storage), 228, '坏值回落默认');
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  assert.equal(readSidebarWidth(throwing), 228, 'getItem 抛错不炸面板');
  assert.equal(writeSidebarWidth(throwing, 300), 300, 'setItem 抛错仍返回夹后宽度');
  assert.equal(readSidebarWidth(null), 228);
});

test('搜索：小写归一化子串匹配名称/描述/来源/插件名，用户输入不做正则', () => {
  const { normalizeSearch, entryMatches, filterEntries } = modules.workspace;
  assert.equal(normalizeSearch('  UI-DESIGN  '), 'ui-design');
  const entry = { label: 'UI Design', searchText: 'UI Design  ui-design 漂亮的设计 skillhub owner/slug' };
  assert.equal(entryMatches(entry, 'design'), true);
  assert.equal(entryMatches(entry, '漂亮'), true);
  assert.equal(entryMatches(entry, 'SKILLHUB'), true, '来源不区分大小写');
  assert.equal(entryMatches(entry, 'missing'), false);
  assert.equal(entryMatches(entry, '.*'), false, '正则元字符按字面量处理，不是通配');
  assert.equal(entryMatches(entry, '['), false);
  assert.equal(entryMatches(entry, '   '), true, '空查询全保留');
  assert.deepEqual(filterEntries([entry, { label: 'other', searchText: 'other' }], 'ui').map((e) => e.label), ['UI Design']);
  const source = modules.workspace.entryMatches.toString() + modules.workspace.filterEntries.toString() + modules.workspace.normalizeSearch.toString();
  assert.equal(/new RegExp|RegExp\(/.test(source), false, '搜索路径零正则');
});

test('折叠窗口：>10 默认折叠，选中不在前 10 时占末位槽', () => {
  const { collapsedEntries } = modules.workspace;
  const entries = Array.from({ length: 13 }, (_, i) => ({ id: `e${i}` }));
  const first = collapsedEntries(entries, null, 10);
  assert.deepEqual(first.map((e) => e.id), entries.slice(0, 10).map((e) => e.id), '无选中显示前 10');
  const selected = collapsedEntries(entries, 'e11', 10);
  assert.equal(selected.length, 10);
  assert.deepEqual(selected.map((e) => e.id), [...entries.slice(0, 9).map((e) => e.id), 'e11'], '选中占末位槽');
  assert.equal(collapsedEntries(entries.slice(0, 10), 'e2', 10).length, 10, '不超过 10 不折叠');
});

test('SidebarList：搜索实时过滤、只留命中组并隐藏展开按钮；选中项被过滤也不清父级 selected', () => {
  const groups = modules.sidebarList.buildSidebarGroups({ payload: payload(), visuals: {}, checks: {}, t });
  const selected = 'filesystem#alpha';
  const mounted = mountHooks(modules.sidebarList.SidebarList, {
    t, payload: payload(), visuals: {}, checks: {}, selected, onSelect: () => {}, compact: false, sidebarWidth: 228,
  });
  let tree = mounted.render();
  const input = elementsOf(tree).find((element) => element.props?.role === 'searchbox');
  assert.ok(input !== undefined, '搜索框在');
  input.props.onChange({ target: { value: 'BETA' } });
  tree = mounted.render();
  const filtered = renderToStaticMarkup(tree);
  assert.match(filtered, /value="BETA"/, '输入立即驱动搜索，无防抖');
  assert.ok(filtered.includes('data-skc-sidebar-group="local"'), '保留有命中的本地组');
  assert.equal(filtered.includes('data-skc-sidebar-group="installed"'), false, '无命中的已安装组隐藏');
  assert.equal(filtered.includes('data-skc-sidebar-group="builtin"'), false, '无命中的内置组隐藏');
  assert.ok(filtered.includes('Beta') || filtered.includes('beta'), '命中项出现');
  assert.equal(filtered.includes('First local skill.'), false, '未命中的选中项 alpha 被过滤');
  assert.equal(filtered.includes('skc_expand'), false, '搜索临时展开且不渲染折叠按钮');
  assert.ok(groups.find((g) => g.key === 'installed').entries.length === 1);
  assert.equal(filtered.includes('data-selected="true"'), false, '被过滤掉的选中项不渲染，但不代表父级清空');
  // 直接调用纯函数验证只留命中组：BETA 只命中本地组
  const hits = groups.map((g) => ({ key: g.key, entries: modules.workspace.filterEntries(g.entries, 'beta') })).filter((g) => g.entries.length > 0);
  assert.deepEqual(hits.map((g) => g.key), ['local']);
  assert.deepEqual(hits[0].entries.map((e) => e.label), ['beta']);
  // Escape 清空
  input.props.onKeyDown({ key: 'Escape', preventDefault() {} });
  tree = mounted.render();
  const restored = renderToStaticMarkup(tree);
  assert.match(restored, /value=""/, 'Escape 清空输入');
  assert.ok(restored.includes('data-selected="true"'), '清空后选中项重新可见且父级 selected 未丢');
});

test('拖拽手柄：separator 语义与键盘 Arrow±16 / Home / End，全部夹在 228–320', () => {
  const calls = [];
  const mounted = mountHooks(modules.sidebarList.SidebarResizeHandle, {
    width: 228, label: t('sidebar.resize'), onResize: (next) => calls.push(next),
  });
  let tree = mounted.render();
  const handle = elementsOf(tree).find((element) => element.props?.role === 'separator');
  assert.ok(handle !== undefined);
  assert.equal(handle.props.tabIndex, 0);
  assert.equal(handle.props['aria-orientation'], 'vertical');
  assert.equal(handle.props['aria-valuemin'], 228);
  assert.equal(handle.props['aria-valuemax'], 320);
  assert.equal(handle.props['aria-valuenow'], 228);
  const press = (key) => handle.props.onKeyDown({ key, preventDefault() {} });
  press('ArrowRight'); press('ArrowLeft'); press('End'); press('Home'); press('ArrowUp');
  assert.deepEqual(calls, [244, 212, 320, 228].map((n) => Math.min(320, Math.max(228, n))), '左右 ±16，Home 228 / End 320，其它键忽略');
  // 指针：左键 setPointerCapture + rAF 节流
  let captured = null;
  const frames = [];
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  try {
    handle.props.onPointerDown({ button: 0, pointerId: 7, clientX: 228, preventDefault() {}, currentTarget: { setPointerCapture(id) { captured = id; } } });
    assert.equal(captured, 7, '左键 setPointerCapture');
    handle.props.onPointerMove({ pointerId: 7, clientX: 258 });
    handle.props.onPointerMove({ pointerId: 7, clientX: 278 });
    assert.equal(frames.length, 1, 'rAF 节流只排一帧');
    frames.shift()();
    assert.equal(calls.at(-1), 278, '帧内用最新 clientX');
  } finally {
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  }
});

test('跨 768：未选中窄屏只显侧栏，桌面双栏+欢迎态；已选中窄屏隐藏侧栏+返回栏，拉宽双栏保留详情', () => {
  const renderAt = (compact, select) => {
    const prev = globalThis.window;
    globalThis.window = {
      matchMedia: () => ({ matches: compact, addEventListener() {}, removeEventListener() {} }),
      localStorage: { getItem: () => '260', setItem() {} },
    };
    try {
      const store = createStore();
      store.actions.ready(payload());
      if (select) {
        const target = payload().groups[1].skills[0];
        store.actions.openDetail(target, { body: '正文' });
      }
      return renderToStaticMarkup(createElement(modules.page.SkillsPage, {
        store, api: { list: async () => payload(), toggle: async () => {}, toggleProvider: async () => {}, skillDetail: async () => ({ body: '正文' }) }, t,
      }));
    } finally {
      if (prev === undefined) delete globalThis.window;
      else globalThis.window = prev;
    }
  };
  const narrowList = renderAt(true, false);
  assert.equal(/class="skc_navigationShell"[^>]* hidden=""/.test(narrowList), false, '未选中窄屏侧栏可见');
  assert.match(narrowList, /class="skc_detailPane"[^>]* hidden=""/, '未选中窄屏隐藏详情屏');
  const wideList = renderAt(false, false);
  assert.equal(/class="skc_navigationShell"[^>]* hidden=""/.test(wideList), false, '桌面侧栏可见');
  assert.equal(/class="skc_detailPane"[^>]* hidden=""/.test(wideList), false, '桌面欢迎态可见');
  assert.ok(wideList.includes('data-skc-welcome="select"'));
  assert.match(wideList, /--skc-mine-sidebar-width:260px/, '宽度从 localStorage 读取并夹紧');
  const narrowDetail = renderAt(true, true);
  assert.match(narrowDetail, /class="skc_navigationShell"[^>]* hidden=""/, '选中窄屏隐藏侧栏');
  assert.ok(narrowDetail.includes('class="skc_mobileBar"'), '选中窄屏有返回栏');
  assert.equal(/class="skc_detailPane"[^>]* hidden=""/.test(narrowDetail), false, '选中窄屏详情可见');
  const wideDetail = renderAt(false, true);
  assert.equal(/class="skc_navigationShell"[^>]* hidden=""/.test(wideDetail), false, '拉宽后侧栏回来');
  assert.ok(wideDetail.includes('data-skc-installed-detail="filesystem#alpha"'), '拉宽保留详情');
  assert.equal(wideDetail.includes('class="skc_mobileBar"'), false, '桌面没有返回栏');
});

test('删除当前查看技能：清空选中退欢迎态（窄屏退列表）；删除后立刻同 key 重开，旧 in-flight 响应被 seq 挡下', async () => {
  const prev = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  try {
    const store = createStore();
    store.actions.ready(payload());
    const target = payload().groups[1].skills[0];
    const calls = [];
    const first = deferred();
    const second = deferred();
    let detailCalls = 0;
    const api = {
      list: async () => {
        calls.push('list');
        return payload();
      },
      removeSkill: async (body) => { calls.push(`remove:${body.name}`); return { name: body.name, dir: '/skills/alpha', ledger: 'cleared' }; },
      toggle: async () => {},
      toggleProvider: async () => {},
      skillDetail: () => {
        detailCalls += 1;
        return detailCalls === 1 ? first.promise : second.promise;
      },
    };
    const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
    let tree = mounted.render();
    let sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
    sidebar.props.onSelect({ kind: 'skill', row: target });
    tree = mounted.render();
    assert.equal(detailCalls, 1, '打开 alpha 发起第一个详情请求（仍 in-flight）');
    const detail = elementsOf(tree).find((element) => element.type?.name === 'InstalledDetail');
    assert.ok(detail !== null && detail !== undefined);
    detail.props.onDelete(target);
    await flush();
    await flush();
    assert.deepEqual(calls.slice(0, 1), ['remove:alpha']);
    assert.equal(store.getSnapshot().detail, null, '删除成功清空选中');
    tree = mounted.render();
    sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
    assert.equal(sidebar.props.hidden, false, '窄屏退列表（侧栏可见）');
    let html = renderToStaticMarkup(tree);
    assert.equal(html.includes('data-skc-installed-detail'), false, '详情退场');

    // 旧请求还没回来时立刻同 key 重开：第二个请求也还 in-flight
    sidebar.props.onSelect({ kind: 'skill', row: target });
    tree = mounted.render();
    assert.equal(detailCalls, 2, '同 key 重开发起第二个详情请求');
    assert.equal(store.getSnapshot().detail.status, 'loading');
    first.resolve({ body: 'stale from deleted open' });
    await flush();
    await flush();
    assert.equal(store.getSnapshot().detail.status, 'loading', '旧请求同 key 迟到被 seq 挡下，不能写 ready');
    assert.equal(store.getSnapshot().detail.data, null, '旧正文没有落进新详情');
    second.resolve({ body: 'fresh after reopen' });
    await flush();
    await flush();
    assert.equal(store.getSnapshot().detail.status, 'ready');
    assert.equal(store.getSnapshot().detail.data.body, 'fresh after reopen', '新请求正文落地');

    // 删除失败路径的旧响应同样不得回写（重开前的响应已被上面的 seq 挡住）
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.ok(calls.includes('list'), '删除后重扫列表');
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

test('关闭（返回列表）后同 key 快速重开：旧 in-flight Promise 迟到不覆盖新详情', async () => {
  const prev = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  try {
    const store = createStore();
    store.actions.ready(payload());
    const target = payload().groups[1].skills[0];
    const old = deferred();
    const fresh = deferred();
    let detailCalls = 0;
    const api = {
      list: async () => payload(),
      toggle: async () => {},
      toggleProvider: async () => {},
      removeSkill: async () => ({}),
      skillDetail: () => {
        detailCalls += 1;
        return detailCalls === 1 ? old.promise : fresh.promise;
      },
    };
    const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
    let tree = mounted.render();
    let sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
    sidebar.props.onSelect({ kind: 'skill', row: target });
    tree = mounted.render();
    assert.equal(detailCalls, 1, '首次打开 in-flight');
    const back = elementsOf(tree).find((element) => element.props?.className === 'skc_back');
    assert.ok(back !== undefined, '紧凑返回按钮在');
    back.props.onClick();
    tree = mounted.render();
    assert.equal(store.getSnapshot().detail, null, '返回清空选中');
    assert.equal(elementsOf(tree).find((element) => element.type?.name === 'SidebarList').props.hidden, false, '侧栏回来');
    sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
    sidebar.props.onSelect({ kind: 'skill', row: target });
    tree = mounted.render();
    assert.equal(detailCalls, 2, '同 key 重开第二次请求');
    old.resolve({ body: 'old response' });
    await flush();
    await flush();
    assert.equal(store.getSnapshot().detail.status, 'loading', '旧 Promise 的 ready 被挡');
    assert.equal(store.getSnapshot().detail.data, null);
    fresh.resolve({ body: 'new response' });
    await flush();
    await flush();
    assert.equal(store.getSnapshot().detail.status, 'ready');
    assert.equal(store.getSnapshot().detail.data.body, 'new response');
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

test('旧 in-flight 失败响应也被 seq 挡下：不把重开后的加载态写成 error', async () => {
  const store = createStore();
  store.actions.ready(payload());
  const target = payload().groups[1].skills[0];
  const old = deferred();
  const fresh = deferred();
  let detailCalls = 0;
  const api = {
    list: async () => payload(),
    toggle: async () => {},
    toggleProvider: async () => {},
    removeSkill: async () => ({}),
    skillDetail: () => {
      detailCalls += 1;
      return detailCalls === 1 ? old.promise : fresh.promise;
    },
  };
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  let tree = mounted.render();
  let sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  sidebar.props.onSelect({ kind: 'skill', row: target });
  tree = mounted.render();
  // 通过重新选同一行触发新的 loadDetail（openRow 会清掉旧 token）
  sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  sidebar.props.onSelect({ kind: 'skill', row: target });
  tree = mounted.render();
  assert.equal(detailCalls, 2);
  old.reject(Object.assign(new Error('old failed'), { code: 'E_SOURCE_TIMEOUT' }));
  await flush();
  await flush();
  assert.equal(store.getSnapshot().detail.status, 'loading', '旧请求的 failure 不能覆盖新加载态');
  fresh.resolve({ body: 'fresh' });
  await flush();
  await flush();
  assert.equal(store.getSnapshot().detail.status, 'ready');
  assert.equal(store.getSnapshot().detail.data.body, 'fresh');
});

test('紧凑态滚动归属：进入详情回顶，返回列表恢复保存的外层滚动位置', () => {
  const prev = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
  };
  try {
    const store = createStore();
    store.actions.ready(payload());
    const api = {
      list: async () => payload(),
      toggle: async () => {},
      toggleProvider: async () => {},
      removeSkill: async () => ({}),
      skillDetail: () => new Promise(() => {}),
      marketVersions: async () => ({ versions: [{ version: '2.0.0' }], total: 1 }),
    };
    const mounted = mountHooksWithEffects(modules.page.SkillsPage, { store, api, t });
    let tree = mounted.render();
    const bodyElement = elementsOf(tree).find((element) => element.props?.['data-skc-body'] !== undefined);
    assert.ok(bodyElement?.props?.ref, '页面有外层滚动容器 ref');
    const body = { scrollTop: 180 };
    bodyElement.props.ref.current = body;
    let sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
    sidebar.props.onSelect({ kind: 'skill', row: payload().groups[1].skills[0] });
    tree = mounted.render();
    assert.equal(body.scrollTop, 0, '选中进入窄屏详情后外层滚动回顶');
    const back = elementsOf(tree).find((element) => element.props?.className === 'skc_back');
    assert.ok(back !== undefined, '窄屏详情有返回按钮');
    back.props.onClick();
    tree = mounted.render();
    assert.equal(body.scrollTop, 180, '返回列表后恢复进入前的外层滚动位置');
    assert.equal(elementsOf(tree).find((element) => element.type?.name === 'SidebarList').props.hidden, false);
    mounted.unmount();
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

test('桌面自动 ensureVersions：5 分钟 TTL 内不重发，过期重查，同身份在飞只请求一次', async () => {
  const first = deferred();
  const key = 'clawhub:ake:gamma';
  const installed = payload().groups.find((group) => group.key === 'installed').skills[0];
  const store = createStore();
  store.actions.ready(payload());
  let calls = 0;
  const api = {
    list: async () => payload(),
    toggle: async () => {},
    toggleProvider: async () => {},
    removeSkill: async () => ({}),
    skillDetail: async () => ({ body: '正文' }),
    marketVersions: () => {
      calls += 1;
      return calls === 1
        ? first.promise
        : Promise.resolve({ versions: [{ version: '2.0.0' }], total: 1 });
    },
  };
  const firstMount = mountHooksWithEffects(modules.page.SkillsPage, { store, api, t });
  let tree = firstMount.render();
  assert.equal(calls, 1, '桌面挂载自动为已安装市场技能发起一次检查');
  const sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  sidebar.props.onSelect({ kind: 'skill', row: installed });
  tree = firstMount.render();
  assert.equal(calls, 1, '同身份在飞时打开详情复用 Promise，不重复请求');
  first.resolve({ versions: [{ version: '2.0.0' }], total: 1 });
  await flush();
  await flush();
  assert.equal(store.getSnapshot().checks[key].phase, 'ready');
  firstMount.unmount();

  const secondMount = mountHooksWithEffects(modules.page.SkillsPage, { store, api, t });
  secondMount.render();
  assert.equal(calls, 1, 'TTL 内的旧答案被复用，重新挂载不重发');
  secondMount.unmount();

  const cached = store.getSnapshot().checks[key];
  store.actions.versionsPatch(key, { ...cached, at: Date.now() - modules.workspace.VERSION_TTL_MS - 1 });
  const thirdMount = mountHooksWithEffects(modules.page.SkillsPage, { store, api, t });
  thirdMount.render();
  assert.equal(calls, 2, '超过五分钟会话 TTL 后自动重查一次');
  await flush();
  await flush();
  thirdMount.unmount();
});

test('精修：桌面 openRow 切换选中项时外层滚动容器回顶，侧栏非搜索态也隐藏空分组', () => {
  const body = { scrollTop: 240 };
  const installed = row({ name: 'alpha', upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'alpha' }, version: '1.0.0' });
  const store = createStore();
  store.actions.ready({ groups: [{ key: 'installed', skills: [installed] }], excluded: 0 });
  const api = {
    list: async () => ({ groups: [{ key: 'installed', skills: [installed] }], excluded: 0 }),
    versions: async () => ({ versions: [], total: 0 }),
    skillDetail: async () => ({ body: '正文' }),
  };
  const mounted = mountHooksWithEffects(modules.page.SkillsPage, { store, api, t }, { body });
  const tree = mounted.render();
  const bodyElement = elementsOf(tree).find((element) => element.props?.['data-skc-body'] !== undefined);
  bodyElement.props.ref.current = body;
  const sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  assert.equal((sidebar.props.payload?.groups ?? []).length, 1);
  const rendered = renderToStaticMarkup(createElement(modules.sidebarList.SidebarList, {
    t, payload: { groups: [{ key: 'installed', skills: [installed] }] },
  }));
  assert.equal(rendered.includes('data-skc-sidebar-group="local"'), false, '孤立空分组标题不渲染');
  assert.ok(rendered.includes('data-skc-sidebar-group="installed"'));
  sidebar.props.onSelect({ kind: 'skill', row: installed });
  assert.equal(body.scrollTop, 0, '桌面双栏切换选中项后外层滚动回顶');
  mounted.unmount();
});

test('终版精修：重复点击已读详情不再 loading / 重发请求，仍回顶；切对话再回来原位恢复', async () => {
  const installed = row({ name: 'alpha', upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'alpha' }, version: '1.0.0' });
  const plugin = { key: 'pkg-univer', provider: 'univer', description: '', iconUrl: null, version: null, skills: [] };
  const makePayload = () => ({ groups: [{ key: 'installed', skills: [installed] }, { key: 'builtin', skills: [] }], excluded: 0 });
  const store = createStore();
  store.actions.ready(makePayload());
  let reads = 0;
  const api = {
    list: async () => makePayload(),
    versions: async () => ({ versions: [], total: 0 }),
    skillDetail: async () => { reads += 1; return { body: '正文' }; },
  };
  const body = { scrollTop: 180 };
  const pane = { scrollTop: 0 };
  const list = { scrollTop: 0 };
  const mount = (refValues) => mountHooksWithEffects(modules.page.SkillsPage, { store, api, t }, { refValues });
  const probe = mount();
  const probeTree = probe.render();
  const probeSidebar = mountHooks(modules.sidebarList.SidebarList, elementsOf(probeTree).find((e) => e.type?.name === 'SidebarList').props).render();
  const probePane = elementsOf(probeTree).find((element) => element.props?.className === 'skc_detailPane').props.ref;
  const refs = new Map([
    [elementsOf(probeTree).find((element) => element.props?.['data-skc-body'] !== undefined).props.ref, body],
    [probePane, pane],
    [elementsOf(probeSidebar).find((element) => element.props?.['data-skc-sidebar-scroll'] !== undefined).props.ref, list],
  ]);
  probe.unmount();

  let bound = new Map(refs);
  const mountNext = () => {
    const handle = mount(bound);
    const tree = handle.render();
    const sidebarRef = elementsOf(tree).find((element) => element.type?.name === 'SidebarList').props.sidebarListRef;
    const sidebarTree = mountHooks(modules.sidebarList.SidebarList, elementsOf(tree).find((element) => element.type?.name === 'SidebarList').props).render();
    const listRef = elementsOf(sidebarTree).find((element) => element.props?.['data-skc-sidebar-scroll'] !== undefined).props.ref;
    bound = new Map([
      [elementsOf(tree).find((element) => element.props?.['data-skc-body'] !== undefined).props.ref, body],
      [elementsOf(tree).find((element) => element.props?.className === 'skc_detailPane').props.ref, pane],
      [listRef, list],
    ]);
    return handle;
  };
  const mounted = mountNext();
  const tree = mounted.render();
  const sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  sidebar.props.onSidebarState({ query: 'alpha', expandedGroups: ['installed'], scrollTop: 240 });
  sidebar.props.onSelect({ kind: 'skill', row: installed });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  {
    assert.equal(reads, 1, '首次打开发一次详情请求');
    assert.equal(store.getSnapshot().detail.status, 'ready', '详情正文已落地');
    assert.equal(pane.scrollTop, 0, '首次选中详情区回顶');
    pane.scrollTop = 360;
    list.scrollTop = 240;
    // Simulate a scroll event from the detail pane so the offset is stored.
    const paneElement = elementsOf(mounted.render()).find((element) => element.props?.className === 'skc_detailPane');
    paneElement.props.onScroll({ currentTarget: pane });
    assert.equal(store.getSnapshot().detailPaneScrollTop, 360, '详情滚动偏移进 store');
    const sidebarElement = elementsOf(mounted.render()).find((element) => element.type?.name === 'SidebarList');
    const onSidebarState = sidebarElement.props.onSidebarState;
    onSidebarState({ scrollTop: 240 });
    assert.equal(store.getSnapshot().sidebar.scrollTop, 240, '侧栏滚动偏移进 store');

    // Repeat click on the same ready skill: keep ready, no extra request, still scroll to top.
    pane.scrollTop = 120;
    const sameSidebar = elementsOf(mounted.render()).find((element) => element.type?.name === 'SidebarList');
    for (const [ref, standIn] of bound) ref.current = standIn;
    sameSidebar.props.onSelect({ kind: 'skill', row: installed });
    assert.equal(store.getSnapshot().detail.status, 'ready', '重复点击不回 loading');
    assert.equal(reads, 1, '重复点击不重发详情请求');
    assert.equal(pane.scrollTop, 0, '重复点击仍将详情区滚回顶');

    // Leave the conversation (unmount) and come back (remount): same tab, selection, offsets.
    pane.scrollTop = 360;
    paneElement.props.onScroll({ currentTarget: pane });
    mounted.unmount();
    const resumed = mountNext();
    const resumedTree = resumed.render();
    assert.equal(store.getSnapshot().detail.key, 'filesystem#alpha', '切回来仍选中同一技能');
    assert.equal(store.getSnapshot().tab, 'installed', '切回来仍是同一页签');
    assert.equal(pane.scrollTop, 360, '详情区滚动偏移原位恢复');
    assert.equal(list.scrollTop, 240, '侧栏滚动偏移原位恢复');
    assert.equal(elementsOf(resumedTree).find((element) => element.type?.name === 'SidebarList').props.sidebarState.query, 'alpha', '侧栏搜索词保留');
    assert.equal(store.getSnapshot().detail.status, 'ready', '切回来无骨架屏');
    assert.equal(reads, 1, '切回来不重发详情请求');

    // Switching to a different entry still resets the detail pane to 0.
    pane.scrollTop = 360;
    elementsOf(resumedTree).find((element) => element.props?.className === 'skc_detailPane').props.ref.current = pane;
    for (const [ref, standIn] of bound) ref.current = standIn;
    elementsOf(resumedTree).find((element) => element.type?.name === 'SidebarList').props.onSelect({ kind: 'plugin', block: plugin });
    assert.equal(pane.scrollTop, 0, '切换选中插件时详情区回顶');
    resumed.unmount();
  }
});

test('会话内 TTL：5 分钟内不重复检查，过期后再查，手动刷新不受 TTL 限制', async () => {
  const { needsVersionCheck, VERSION_TTL_MS } = modules.workspace;
  const now = 5_000_000;
  assert.equal(VERSION_TTL_MS, 5 * 60 * 1000);
  assert.equal(needsVersionCheck(undefined, now), true);
  assert.equal(needsVersionCheck({ phase: 'ready', candidate: '2.0.0', at: now - 1000 }, now), false);
  assert.equal(needsVersionCheck({ phase: 'offline', at: now - VERSION_TTL_MS + 1 }, now), false);
  assert.equal(needsVersionCheck({ phase: 'ready', candidate: '2.0.0', at: now - VERSION_TTL_MS }, now), true);
  assert.equal(needsVersionCheck({ phase: 'checking' }, now), true);
  // 页面级：手动刷新会重查同一 identity（checkVersions 不受 TTL 门约束）
  const store = createStore();
  store.actions.ready(payload());
  store.actions.versionsPatch('clawhub:ake:gamma', { key: 'clawhub:ake:gamma', phase: 'ready', candidate: '1.0.0', at: Date.now() });
  const calls = [];
  const api = {
    list: async () => payload(),
    toggle: async () => {}, toggleProvider: async () => {}, skillDetail: async () => ({ body: '正文' }),
    marketVersions: async (arg) => { calls.push(arg.slug); return { versions: [{ version: '2.0.0' }], total: 1 }; },
  };
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  const tree = mounted.render();
  const refresh = elementsOf(tree).find((element) => element.props?.['aria-label'] === t('page.refresh') && typeof element.props?.onClick === 'function');
  refresh.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 480));
  assert.deepEqual(calls, ['gamma'], 'TTL 内的旧答案被手动刷新强制重查一次');
});

test('外链白名单：safeExternalUrl 只放行 http/https', () => {
  const { safeExternalUrl } = modules.workspace;
  assert.equal(safeExternalUrl('https://example.com/x'), 'https://example.com/x');
  assert.equal(safeExternalUrl('http://example.com/x'), 'http://example.com/x');
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,x'), null);
  assert.equal(safeExternalUrl('//example.com'), null);
  assert.equal(safeExternalUrl('/relative'), null);
  assert.equal(safeExternalUrl(''), null);
  assert.equal(safeExternalUrl(null), null);
});
