/**
 * Effect-aware hook tests for the shared menu scroll guard (P-3).
 *
 * The shared mountHooks helper runs no effects, so this file builds a small dispatcher
 * with deps-aware useCallback/useEffect and explicit unmount cleanup. The production
 * hook is driven against a fake scroll body and node:test mock timers for the 150ms
 * window. No new K ids are issued here.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { useMenuScrollGuard } from '../../src/client/hooks.js';
import { createStore } from '../../src/client/state.js';
import { dispatcherHolder, mountHooks } from '../helpers/hooks.mjs';
import { loadClientModules } from '../helpers/ssr.mjs';

/** Whether two effect dependency arrays are the same (Object.is per slot). */
function sameDeps(left, right) {
  if (left === undefined || right === undefined) return false;
  if (left.length !== right.length) return false;
  return left.every((value, index) => Object.is(value, right[index]));
}

/**
 * Mount a function component with working useRef / useCallback / useSyncExternalStore
 * and real effect lifecycle: deps compare with Object.is, a changed effect runs the old
 * cleanup before the new effect, and `unmount()` runs every remaining cleanup.
 * @param {Function} component - the component to drive.
 * @param {object} initialProps - props of the first render.
 * @returns {{render: (nextProps?: object) => object, unmount: () => void}} the handle.
 */
function mountEffectHooks(component, initialProps) {
  const holder = dispatcherHolder();
  const previous = holder.current;
  const refs = [];
  const callbacks = [];
  const effects = [];
  const states = [];
  const ids = [];
  let props = initialProps;

  /**
   * Render once with the next props, then commit pending effects.
   * @param {object} [nextProps] - replacement props; omitted keeps the previous object.
   * @returns {object} the component's return value.
   */
  const render = (nextProps) => {
    if (nextProps !== undefined) props = nextProps;
    let refIndex = 0;
    let callbackIndex = 0;
    let stateIndex = 0;
    let idIndex = 0;
    const pending = [];
    holder.current = {
      useState(initial) {
        const at = stateIndex;
        stateIndex += 1;
        if (!(at in states)) states[at] = typeof initial === 'function' ? initial() : initial;
        const set = (next) => {
          states[at] = typeof next === 'function' ? next(states[at]) : next;
        };
        return [states[at], set];
      },
      useId() {
        const at = idIndex;
        idIndex += 1;
        if (!(at in ids)) ids[at] = `:skc-effect-test-${at}:`;
        return ids[at];
      },
      useMemo(factory) {
        return factory();
      },
      useRef(initial) {
        const at = refIndex;
        refIndex += 1;
        if (!(at in refs)) refs[at] = { current: initial };
        return refs[at];
      },
      useCallback(callback, deps) {
        const at = callbackIndex;
        callbackIndex += 1;
        const slot = callbacks[at];
        if (slot !== undefined && sameDeps(slot.deps, deps)) return slot.callback;
        callbacks[at] = { callback, deps };
        return callback;
      },
      useEffect(effect, deps) {
        pending.push({ effect, deps });
      },
      useLayoutEffect(effect, deps) {
        pending.push({ effect, deps });
      },
      useSyncExternalStore(_subscribe, getSnapshot) {
        return getSnapshot();
      },
    };
    let result;
    try {
      result = component(props);
    } finally {
      holder.current = previous;
    }
    for (let at = 0; at < pending.length; at += 1) {
      const entry = pending[at];
      const slot = effects[at];
      if (slot !== undefined && sameDeps(slot.deps, entry.deps)) continue;
      if (slot !== undefined && typeof slot.cleanup === 'function') slot.cleanup();
      const cleanup = entry.effect();
      effects[at] = { cleanup, deps: entry.deps };
    }
    return result;
  };

  /** Run every remaining effect cleanup once, the way a real unmount does. */
  const unmount = () => {
    for (const slot of effects) {
      if (slot !== undefined && typeof slot.cleanup === 'function') slot.cleanup();
      if (slot !== undefined) slot.cleanup = null;
    }
  };
  return { render, unmount };
}

/**
 * A fake scroll container that records listeners and can fire scroll events.
 * @param {number} scrollTop - initial offset.
 * @returns {object} the fake body.
 */
function fakeBody(scrollTop = 0) {
  const listeners = new Set();
  return {
    scrollTop,
    listeners,
    adds: 0,
    removes: 0,
    addEventListener(type, fn) {
      if (type !== 'scroll') return;
      this.adds += 1;
      listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type !== 'scroll') return;
      this.removes += 1;
      listeners.delete(fn);
    },
    fire(type = 'scroll') {
      for (const fn of [...listeners]) fn({ type });
    },
  };
}

/** The component under test: returns the hook's own `{remember, cancel}` handle. */
function GuardProbe({ open, getBody }) {
  return useMenuScrollGuard(open, getBody);
}

test('useMenuScrollGuard remember → 关闭：仅 scrollTop===0 写回原偏移，150ms 后摘除监听', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = fakeBody(320);
  const getBody = () => body;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody });
  let guard = mounted.render();
  assert.equal(body.listeners.size, 0, '从未 remember：关闭态 effect 不注册监听');
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  assert.equal(body.listeners.size, 0, '打开期间不注册监听');
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.listeners.size, 1, '关闭后注册一个 scroll 监听');
  assert.equal(body.adds, 1, '只加了一次监听');

  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 320, '被拉到 0 ⇒ 写回 320');
  body.scrollTop = 100;
  body.fire('scroll');
  assert.equal(body.scrollTop, 100, '非 0 偏移不动（scroll anchoring 的小偏移不碰）');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 320, '仍在 150ms 窗口内，再次归 0 仍写回');

  t.mock.timers.tick(149);
  assert.equal(body.listeners.size, 1, '149ms 时仍监听');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 320, '149ms 时补偿仍有效');
  t.mock.timers.tick(1);
  assert.equal(body.listeners.size, 0, '150ms 到点移除监听');
  assert.equal(body.removes, 1, '移除监听一次');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 0, '超时后不再补偿');
  t.mock.timers.reset();
});

test('useMenuScrollGuard unmount cleanup 清理监听与计时器', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = fakeBody(320);
  const getBody = () => body;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody });
  let guard = mounted.render();
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.listeners.size, 1, '关闭后监听已注册');
  const clearSpy = t.mock.method(globalThis, 'clearTimeout');
  mounted.unmount();
  assert.equal(body.listeners.size, 0, 'unmount 摘除 scroll 监听');
  assert.ok(clearSpy.mock.callCount() >= 1, 'unmount 清掉 150ms 计时器');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 0, 'unmount 后不再补偿');
  t.mock.timers.reset();
});

test('useMenuScrollGuard cancel 后关闭不注册监听，未 cancel 的关闭仍补偿（同值路径）', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = fakeBody(320);
  const getBody = () => body;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody });
  let guard = mounted.render();
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  guard.cancel();
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.listeners.size, 0, 'cancel 后关闭不注册监听');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 0, 'cancel 后不补偿（交给 paint effect 滚顶）');

  body.scrollTop = 240;
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.listeners.size, 1, '未 cancel 的同值关闭仍注册监听（P-3 同值补偿）');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 240, '写回 240');
  t.mock.timers.reset();
});

test('useMenuScrollGuard remember 时偏移为 0 或 body 为 null：关闭不补偿', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const zeroBody = fakeBody(0);
  const getZeroBody = () => zeroBody;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody: getZeroBody });
  let guard = mounted.render();
  guard.remember();
  guard = mounted.render({ open: true, getBody: getZeroBody });
  guard = mounted.render({ open: false, getBody: getZeroBody });
  assert.equal(zeroBody.listeners.size, 0, 'scrollTop 为 0：关闭不注册监听');
  zeroBody.scrollTop = 0;
  zeroBody.fire('scroll');
  assert.equal(zeroBody.scrollTop, 0, '不在顶部之外做补偿');

  const noBody = () => null;
  const nullMounted = mountEffectHooks(GuardProbe, { open: false, getBody: noBody });
  guard = nullMounted.render();
  guard.remember();
  guard = nullMounted.render({ open: true, getBody: noBody });
  guard = nullMounted.render({ open: false, getBody: noBody });
  nullMounted.unmount();
  t.mock.timers.reset();
});

test('useMenuScrollGuard open 保持 true 的切换不清已记偏移、不注册监听', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = fakeBody(320);
  const getBody = () => body;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody });
  let guard = mounted.render();
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  guard = mounted.render({ open: true, getBody });
  guard = mounted.render({ open: true, getBody });
  assert.equal(body.listeners.size, 0, '打开期间（含重渲染）始终没有监听');
  assert.equal(body.adds, 0, '没有提前注册监听');
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.adds, 1, '真正关闭时才注册一次监听');
  assert.equal(body.listeners.size, 1, '关闭后监听已就位');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 320, 'open true→true 没有清掉之前 remember 的偏移');
  t.mock.timers.reset();
});

test('useMenuScrollGuard 在补偿窗口内重新打开：旧监听与计时器随之清理', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = fakeBody(320);
  const getBody = () => body;
  const mounted = mountEffectHooks(GuardProbe, { open: false, getBody });
  let guard = mounted.render();
  guard.remember();
  guard = mounted.render({ open: true, getBody });
  guard = mounted.render({ open: false, getBody });
  assert.equal(body.listeners.size, 1, '关闭后监听已注册');
  const clearSpy = t.mock.method(globalThis, 'clearTimeout');
  guard = mounted.render({ open: true, getBody });
  assert.equal(body.listeners.size, 0, '重新打开：effect cleanup 摘掉旧监听');
  assert.ok(clearSpy.mock.callCount() >= 1, '重新打开：effect cleanup 清掉旧计时器');
  body.scrollTop = 0;
  body.fire('scroll');
  assert.equal(body.scrollTop, 0, '旧监听不再补偿');
  t.mock.timers.tick(150);
  assert.equal(body.listeners.size, 0, '旧计时器到期也不留下监听');
  t.mock.timers.reset();
});

/* ------------------------------- IconSync effect: market.items must wake the icon loop */

/** Depth-first search for the first element accepted by `match`. */
function findElement(node, match) {
  if (node === null || node === undefined || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (match(node)) return node;
  return findElement(node?.props?.children, match);
}

/** A ready ListPayload with no installed rows. */
function emptyPayload() {
  return { groups: [
    { key: 'builtin', skills: [] },
    { key: 'local', skills: [] },
    { key: 'installed', skills: [] },
  ], counts: { total: 0, disabled: 0, excluded: 0 }, complete: true, diagnostics: [], cwd: '/work' };
}

/** Mount the real IconSync out of the real SkillsPage tree with effects enabled. */
async function mountIconSync(store, api) {
  const modules = await loadClientModules(['page']);
  const pageMounted = mountHooks(modules.page.SkillsPage, { store, api });
  const tree = pageMounted.render();
  const iconSync = findElement(tree, (element) => typeof element.type === 'function' && element.type.name === 'IconSync');
  assert.ok(iconSync !== null, 'SkillsPage 的树里有真实的 IconSync 组件');
  return mountEffectHooks(iconSync.type, iconSync.props);
}

test('IconSync 行为级：初始 market.items 为空，随后 items 带 iconUrl/displayName 到达 ⇒ 触发图标与标题播种', async () => {
  const modules = await loadClientModules(['page']);
  assert.ok(modules.page.SkillsPage !== undefined, 'page 模块可装载');
  const calls = [];
  const store = createStore();
  store.actions.ready(emptyPayload());
  const api = { marketIcons: async (body) => { calls.push(body); return { icons: {}, names: {} }; } };
  const mounted = await mountIconSync(store, api);

  mounted.render();
  assert.deepEqual(store.getSnapshot().market.items, [], '初始没有任何市场条目');
  assert.deepEqual(store.getSnapshot().market.icons, {}, '初始没有缓存图标');
  assert.equal(calls.length, 0, '没有条目时不发 marketIcons');

  // 列表到达：这一条带内联 iconUrl 与 displayName（SkillHub 形状），不需要网络。
  store.actions.marketPageAppended({
    pages: [],
    merged: [{
      sourceId: 'skillhub', owner: 'ake', slug: 'dev-god',
      iconUrl: 'https://cdn.example/dev-god.png', displayName: 'Dev God',
    }],
  });
  mounted.render();
  const seeded = store.getSnapshot().market;
  assert.deepEqual(seeded.icons, { 'skillhub:ake:dev-god': 'https://cdn.example/dev-god.png' },
    '新的 items 触发 iconSeeds ⇒ marketIconsSeeded');
  assert.deepEqual(seeded.names, { 'skillhub:ake:dev-god': 'Dev God' },
    '新的 items 触发 nameSeeds ⇒ marketNamesSeeded');
  assert.equal(calls.length, 0, '内联图标与标题是已知答案，不发 marketIcons');
  mounted.unmount();
});

test('IconSync 行为级：items 从空变到 ClawHub 无图条目 ⇒ 依赖变化后触发 api.marketIcons 拉取并落缓存', async () => {
  const calls = [];
  const store = createStore();
  store.actions.ready(emptyPayload());
  const api = {
    marketIcons: async (body) => {
      calls.push(body);
      return {
        icons: { 'clawhub:guipi888:find-skills': 'https://cdn.example/find-skills.png' },
        names: { 'clawhub:guipi888:find-skills': 'Find Skills' },
      };
    },
  };
  const mounted = await mountIconSync(store, api);

  mounted.render();
  assert.equal(calls.length, 0, '空列表不拉图标');

  // ClawHub 行列表不带图标：没有 iconUrl/displayName，播种为空；只有 iconBatch 能发现它。
  store.actions.marketPageAppended({
    pages: [],
    merged: [{
      sourceId: 'clawhub', owner: 'guipi888', slug: 'find-skills',
      iconUrl: null, displayName: '',
    }],
  });
  mounted.render();
  assert.equal(calls.length, 1, 'market.items 变化使 effect 重跑 ⇒ 发出一次 marketIcons（缺 items 依赖时这里不会发生）');
  assert.deepEqual(calls[0].items, [{ source: 'clawhub', owner: 'guipi888', publisherId: '', slug: 'find-skills' }],
    '批次带正确的来源三元组');

  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const after = store.getSnapshot().market;
  assert.equal(after.icons['clawhub:guipi888:find-skills'], 'https://cdn.example/find-skills.png', '图标落到缓存');
  assert.equal(after.names['clawhub:guipi888:find-skills'], 'Find Skills', '标题落到缓存');
  assert.equal(after.iconsTried['clawhub:guipi888:find-skills'], true, '问过⇒记账');
  mounted.unmount();
});
