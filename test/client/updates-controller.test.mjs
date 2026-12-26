/**
 * The updates controller: in-flight dedupe, the atomic refresh round with its 400ms
 * indicator floor, and the guarantee that single-row checks never write refreshProgress.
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

/** One check target for the alpha identity. */
function target() {
  return {
    key: 'skillhub:ake:alpha',
    source: 'skillhub',
    owner: 'ake',
    publisherId: 'user_alpha',
    slug: 'alpha',
    installed: '1.0.0',
  };
}

test('checkOne 对同一 identity 的并发调用复用在飞的 promise（只发一次请求）', async () => {
  let resolveVersions;
  const calls = [];
  const api = {
    marketVersions: (ref) => {
      calls.push(ref);
      return new Promise((resolve) => { resolveVersions = resolve; });
    },
  };
  const rt = createAppRuntime({ api, t: (key) => key });
  const check = target();
  const first = rt.updates.checkOne(check);
  const second = rt.updates.checkOne(check);
  assert.equal(first, second, '第二次调用返回同一个 promise');
  assert.equal(calls.length, 1, '只发一条 marketVersions');
  assert.equal(rt.store.getSnapshot().checks[check.key].phase, 'checking', '先写 checking');
  assert.equal(rt.store.getSnapshot().refreshProgress, null, '单条检查不写 refreshProgress');
  resolveVersions({ versions: [{ version: '2.0.0' }], latest: '2.0.0', total: 1, resolvedOwner: 'ake' });
  await first;
  const landed = rt.store.getSnapshot().checks[check.key];
  assert.equal(landed.phase, 'ready', '答案落地');
  assert.equal(landed.candidate, '2.0.0');
  assert.equal(landed.installed, '1.0.0', '记下它回答的安装版本');
  assert.equal(rt.store.getSnapshot().refreshProgress, null, '单条检查全程不写 refreshProgress');
  rt.dispose();
});

test('refresh 是一个原子轮次：loading → checking → null，且带 400ms 下限', async () => {
  const api = {
    marketVersions: async () => ({ versions: [{ version: '2.0.0' }], latest: '2.0.0', total: 1, resolvedOwner: 'ake' }),
  };
  const rt = createAppRuntime({ api, t: (key) => key });
  rt.store.actions.ready(payload([row()]));
  const seen = [];
  const off = rt.store.subscribe(() => {
    const progress = rt.store.getSnapshot().refreshProgress;
    seen.push(progress === null ? null : { phase: progress.phase, current: progress.current, total: progress.total });
  });
  const startedAt = Date.now();
  await rt.updates.refresh({ reload: async () => null });
  const elapsed = Date.now() - startedAt;
  off();
  assert.ok(seen.some((entry) => entry !== null && entry.phase === 'loading'), '先报 loading');
  assert.ok(
    seen.some((entry) => entry !== null && entry.phase === 'checking' && entry.current === 1 && entry.total === 1),
    '批量检查时逐行报 checking 计数',
  );
  assert.equal(rt.store.getSnapshot().refreshProgress, null, '轮次结束清空 progress');
  assert.equal(rt.store.getSnapshot().checks['skillhub:ake:alpha'].candidate, '2.0.0', '答案落进 checks');
  assert.ok(elapsed >= 380, `整轮至少 400ms（实测 ${elapsed}ms）`);
  rt.dispose();
});
