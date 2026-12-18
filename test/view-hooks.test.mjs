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

import { useMenuScrollGuard } from '../src/client/hooks.js';
import { dispatcherHolder } from './helpers/hooks.mjs';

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
    const pending = [];
    holder.current = {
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
