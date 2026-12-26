/**
 * The app runtime: isolated instances, and a `dispose()` that drops late answers and
 * clears the timers a controller owns.
 *
 * Driven through `createAppRuntime()` with injected api / t / now: no React, no DOM.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppRuntime } from '../../src/client/app/runtime.ts';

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
