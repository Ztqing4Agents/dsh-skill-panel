/**
 * The app runtime: isolated instances, and a `dispose()` that drops late answers and
 * clears the timers a controller owns.
 *
 * Driven through `createAppRuntime()` with injected api / t / now: no React, no DOM.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppRuntime } from '../../src/client/app/runtime.ts';
import { DETAIL_SKELETON_DELAY_MS } from '../../src/client/domains/installed/controller.ts';

/** One installed market row. */
function row(overrides = {}) {
  return {
    name: 'alpha',
    provider: 'filesystem',
    partition: 'installed',
    path: '/skills/alpha/SKILL.md',
    writable: true,
    readonlyReason: null,
    enabled: true,
    symlink: false,
    realPath: null,
    version: '1.0.0',
    upstream: {
      sourceId: 'skillhub',
      publisherId: 'user_alpha',
      ownerHandle: 'ake',
      owner: 'ake',
      slug: 'alpha',
    },
    ...overrides,
  };
}

/** A minimal ListPayload around some rows. */
function payload(rows) {
  return {
    groups: [{ key: 'installed', skills: rows }],
    counts: { installed: rows.length },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/** Let pending promise chains run. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** A deferred promise, so a detail request can be resolved at an exact moment. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((settle, fail) => { resolve = settle; reject = fail; });
  return { promise, resolve, reject };
}

/**
 * Count skeleton publications (`detailLoading` writes) on the store.
 *
 * `openDetail` sets `status:'loading'` on a cold open, so the skeleton's publication is
 * measured by a `detail` reference change while `status` is already `'loading'`: only
 * `detailLoading` emits one in that state (ready/error transitions are separate actions).
 */
function traceSkeletonWrites(store) {
  const writes = [];
  let last = store.getSnapshot().detail;
  const record = () => {
    const detail = store.getSnapshot().detail;
    if (detail !== last && detail?.status === 'loading' && last?.status === 'loading') {
      writes.push(detail);
    }
    last = detail;
  };
  store.subscribe(record);
  return writes;
}

/**
 * Collect every `detail` snapshot published while the view is loading.
 * Used to check that the silent cold-open window never carries `showSkeleton: true`.
 */
function traceLoadingDetails(store) {
  const seen = [];
  let last = store.getSnapshot().detail;
  const record = () => {
    const detail = store.getSnapshot().detail;
    if (detail !== last && detail?.status === 'loading') seen.push(detail);
    last = detail;
  };
  store.subscribe(record);
  return seen;
}

/** Wait for a controllable `api.skillDetail` call to be issued. */
const settleCall = () => new Promise((resolve) => { setImmediate(resolve); });

test('createAppRuntime 返回彼此隔离的实例（store / 控制器互不共享）', () => {
  const rtA = createAppRuntime({ api: {}, t: (key) => key });
  const rtB = createAppRuntime({ api: {}, t: (key) => key });
  assert.notEqual(rtA.store, rtB.store, '两个实例各有自己的合并 store');
  assert.notEqual(rtA.market, rtB.market, '两个实例各有自己的市场控制器');
  rtA.store.actions.ready(payload([row()]));
  assert.equal(rtA.store.getSnapshot().status, 'ready');
  assert.equal(rtB.store.getSnapshot().status, 'idle', 'A 的状态不泄漏到 B');
  assert.equal(rtB.store.getSnapshot().payload, null, 'B 还没有 payload');
  rtA.dispose();
  rtB.dispose();
});

test('dispose 幂等，且迟到的详情响应不写 store', async () => {
  let resolveDetail;
  const api = { skillDetail: () => new Promise((resolve) => { resolveDetail = resolve; }) };
  const rt = createAppRuntime({ api, t: (key) => key });
  const alpha = row();
  rt.store.actions.ready(payload([alpha]));
  rt.store.actions.openDetail(alpha);
  const pending = rt.installed.loadDetail(alpha);
  rt.dispose();
  rt.dispose();
  resolveDetail({ text: 'late detail' });
  await pending;
  await flush();
  const snap = rt.store.getSnapshot();
  assert.equal(snap.detail.status, 'loading', '迟到响应不改 detail 状态');
  assert.deepEqual(snap.detailCache, {}, '迟到响应不写 detailCache');
});

test('dispose 清掉添加弹窗的 800ms 慢提示计时器', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveAdd;
  const api = { addSkill: () => new Promise((resolve) => { resolveAdd = resolve; }) };
  const rt = createAppRuntime({ api, t: (key) => key });
  rt.installed.openAdd();
  rt.installed.setAddValue('/tmp/example');
  const pending = rt.installed.runAdd();
  assert.equal(rt.installed.getView().add.status, 'busy');
  rt.dispose();
  t.mock.timers.tick(800);
  assert.equal(rt.installed.getView().add.slow, false, 'dispose 清掉 addSlowTimer，慢提示不亮');
  resolveAdd({ name: 'example', path: '/skills/example' });
  await pending;
  t.mock.timers.reset();
});

test('dispose 后迟到的版本响应不写 store（in-flight 表被清空）', async () => {
  let resolveVersions;
  const api = { marketVersions: () => new Promise((resolve) => { resolveVersions = resolve; }) };
  const rt = createAppRuntime({ api, t: (key) => key });
  const target = {
    key: 'skillhub:ake:alpha',
    source: 'skillhub',
    owner: 'ake',
    publisherId: 'user_alpha',
    slug: 'alpha',
    installed: '1.0.0',
  };
  const pending = rt.updates.checkOne(target);
  rt.dispose();
  resolveVersions({ versions: [{ version: '2.0.0' }], latest: '2.0.0', total: 1, resolvedOwner: 'ake' });
  await pending;
  await flush();
  const check = rt.store.getSnapshot().checks[target.key];
  assert.equal(check.phase, 'checking', '迟到答案不落地，仍停在 checking');
  assert.equal(check.candidate, undefined, '迟到答案的 candidate 不写入');
});

test('热切换回已缓存技能：不发第二次请求，切回后不出现 loading 写入；手动重读仍发请求', async () => {
  const calls = [];
  const pendingBySlug = new Map();
  const api = {
    skillDetail: ({ name }) => {
      calls.push(name);
      const handle = deferred();
      pendingBySlug.set(name, handle);
      return handle.promise;
    },
  };
  const alpha = row({ name: 'alpha', path: '/skills/alpha/SKILL.md' });
  const beta = row({ name: 'beta', path: '/skills/beta/SKILL.md', upstream: { ...alpha.upstream, slug: 'beta' } });
  const rt = createAppRuntime({ api, t: (key) => key });
  rt.store.actions.ready(payload([alpha, beta]));
  const writes = traceSkeletonWrites(rt.store);

  rt.installed.openRow(alpha);
  assert.deepEqual(calls, ['alpha'], '首次打开 alpha 发一次请求');
  pendingBySlug.get('alpha').resolve({ name: 'alpha', body: '# alpha body' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.status, 'ready');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# alpha body');

  rt.installed.openRow(beta);
  assert.deepEqual(calls, ['alpha', 'beta'], '切到 beta 发一次请求');
  pendingBySlug.get('beta').resolve({ name: 'beta', body: '# beta body' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.data.body, '# beta body');

  const writesBefore = writes.length;
  rt.installed.openRow(alpha);
  assert.deepEqual(calls, ['alpha', 'beta'], '切回 alpha 不再发第二次请求');
  const snap = rt.store.getSnapshot();
  assert.equal(snap.detail.key, `${alpha.provider}#${alpha.name}`);
  assert.equal(snap.detail.status, 'ready', 'detail 直接是 ready');
  assert.equal(snap.detail.showSkeleton, undefined, '缓存命中不带 showSkeleton');
  assert.equal(snap.detail.data.body, '# alpha body', '正文仍是 alpha 的正文');
  assert.equal(writes.length, writesBefore, `切回 alpha 不触发 detailLoading 写入：${writes.length}`);

  rt.installed.retryDetail(alpha);
  assert.deepEqual(calls, ['alpha', 'beta', 'alpha'], '手动 retry 仍然重读');
  assert.equal(rt.store.getSnapshot().detail.status, 'loading', '重读进入 loading');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, true, '显式重读立即亮骨架');
  pendingBySlug.get('alpha').resolve({ name: 'alpha', body: '# alpha refreshed' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.status, 'ready');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, undefined, 'ready 清除 showSkeleton');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# alpha refreshed');

  rt.installed.loadDetail(alpha);
  assert.deepEqual(calls, ['alpha', 'beta', 'alpha', 'alpha'], '直接调 loadDetail 仍会发请求');
  assert.equal(rt.store.getSnapshot().detail.status, 'loading');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, true, '直接 loadDetail 立即亮骨架');
  pendingBySlug.get('alpha').resolve({ name: 'alpha', body: '# alpha reloaded' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, undefined, '重读结束清除 showSkeleton');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# alpha reloaded');
  rt.dispose();
});

test('冷切换快响应：骨架延迟窗口内 settle 全程不发布 skeleton', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(DETAIL_SKELETON_DELAY_MS, 150, '骨架延迟常量为 150ms');
  let resolveDetail;
  const api = { skillDetail: () => new Promise((resolve) => { resolveDetail = resolve; }) };
  const rt = createAppRuntime({ api, t: (key) => key });
  const alpha = row();
  rt.store.actions.ready(payload([alpha]));
  const writes = traceSkeletonWrites(rt.store);
  const loading = traceLoadingDetails(rt.store);

  rt.installed.openRow(alpha);
  assert.equal(rt.store.getSnapshot().detail.status, 'loading', '冷开首帧是 openDetail 的既有 loading 态');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, false, '冷开首帧静默等待，不出骨架');
  t.mock.timers.tick(DETAIL_SKELETON_DELAY_MS - 1);
  assert.equal(writes.length, 0, `149ms 内未发布 skeleton：${writes.length} 次`);
  assert.equal(loading.some((detail) => detail.showSkeleton === true), false, '149ms 内 showSkeleton 从未变 true');
  resolveDetail({ name: 'alpha', body: '# fast' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.status, 'ready');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, undefined, 'ready 清除 showSkeleton');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# fast');
  assert.equal(writes.length, 0, `快响应没有 skeleton 写入：${writes.length} 次`);
  t.mock.timers.tick(DETAIL_SKELETON_DELAY_MS);
  assert.equal(writes.length, 0, 'settle 后旧定时器不再发布骨架');
  rt.dispose();
  t.mock.timers.reset();
});

test('冷切换慢响应：到 DELAY_MS 才发布 skeleton，resolve 后恢复 ready', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveDetail;
  const api = { skillDetail: () => new Promise((resolve) => { resolveDetail = resolve; }) };
  const rt = createAppRuntime({ api, t: (key) => key });
  const alpha = row();
  rt.store.actions.ready(payload([alpha]));
  const writes = traceSkeletonWrites(rt.store);

  rt.installed.openRow(alpha);
  assert.equal(rt.store.getSnapshot().detail.status, 'loading', '冷开首帧是既有 loading 态');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, false, '冷开首帧静默等待');
  t.mock.timers.tick(DETAIL_SKELETON_DELAY_MS - 1);
  assert.equal(writes.length, 0, '阈值前一毫秒没有 skeleton 写入');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, false, '149ms 时仍不出骨架');
  t.mock.timers.tick(1);
  assert.equal(writes.length, 1, '到阈值才发布一次 skeleton');
  assert.equal(writes[0].showSkeleton, true, '150ms 时 showSkeleton 为 true');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, true, '150ms 时 detail.showSkeleton === true');
  resolveDetail({ name: 'alpha', body: '# slow' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.status, 'ready');
  assert.equal(rt.store.getSnapshot().detail.showSkeleton, undefined, 'resolve 后清除 showSkeleton');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# slow');
  assert.equal(writes.length, 1, '骨架之后直接 ready，只有一次 skeleton 写入');
  rt.dispose();
  t.mock.timers.reset();
});

test('冷切换占线时 dispose / 切到 beta：旧定时器不串台改新 key', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const handles = new Map();
  const api = {
    skillDetail: ({ name }) => {
      const handle = deferred();
      handles.set(name, handle);
      return handle.promise;
    },
  };
  const rt = createAppRuntime({ api, t: (key) => key });
  const alpha = row();
  const beta = row({ name: 'beta', path: '/skills/beta/SKILL.md', upstream: { ...alpha.upstream, slug: 'beta' } });
  rt.store.actions.ready(payload([alpha, beta]));
  const writes = traceSkeletonWrites(rt.store);

  rt.installed.openRow(alpha);
  rt.installed.openRow(beta);
  assert.equal(rt.store.getSnapshot().detail.key, `${beta.provider}#${beta.name}`, '新 key 是 beta');
  t.mock.timers.tick(DETAIL_SKELETON_DELAY_MS);
  // Each cold open publishes its own skeleton once at 150ms; alpha's cancelled timer must
  // not add a second write for beta.
  assert.equal(writes.length, 2, 'alpha 与 beta 各发布一次自己的 skeleton，没有串台写入');
  assert.equal(rt.store.getSnapshot().detail.key, `${beta.provider}#${beta.name}`, '骨架写入仍属于 beta');
  handles.get('beta').resolve({ name: 'beta', body: '# beta' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.status, 'ready');
  assert.equal(rt.store.getSnapshot().detail.data.body, '# beta');
  handles.get('alpha').resolve({ name: 'alpha', body: '# late alpha' });
  await settleCall();
  assert.equal(rt.store.getSnapshot().detail.data.body, '# beta', 'alpha 的迟到响应也不覆盖 beta');
  assert.equal(writes.length, 2, '迟到响应不再发布 skeleton');
  rt.dispose();

  const rt2 = createAppRuntime({ api, t: (key) => key });
  rt2.store.actions.ready(payload([alpha]));
  const writes2 = traceSkeletonWrites(rt2.store);
  rt2.installed.openRow(alpha);
  rt2.dispose();
  t.mock.timers.tick(DETAIL_SKELETON_DELAY_MS);
  assert.equal(writes2.length, 0, 'dispose 后旧定时器没有发布骨架');
  handles.get('alpha').resolve({ name: 'alpha', body: '# after dispose' });
  await settleCall();
  assert.equal(writes2.length, 0, 'dispose 后迟到响应也不写 detail');
  t.mock.timers.reset();
});
