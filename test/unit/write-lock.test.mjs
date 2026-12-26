/**
 * `lib/shared/write-lock.js` — the unified write lock every write route shares.
 *
 * Contract: docs/contracts/market-install.md (the write lock section) and
 * docs/contracts/routes.md §3.3.3 (toggle / provider-toggle locks).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_CONCURRENT_WRITES, createWriteLock } from '../../lib/shared/write-lock.js';

/** A promise plus its resolver, for holding one write inside the lock. */
function deferred() {
  let resolve;
  const promise = new Promise((settle) => { resolve = settle; });
  return { promise, resolve };
}

/** Let a pending microtask run so a held write is visible in the lock table. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('写锁：同 key 第二路立即 429 E_INSTALL_BUSY；释放后可以再写', async () => {
  const lock = createWriteLock();
  const gate = deferred();
  const held = lock.withWriteLock('local:alpha', () => gate.promise);
  await tick();
  assert.equal(lock.isLocked('local:alpha'), true, '持有期间 isLocked 为 true');
  assert.equal(lock.running(), 1, 'running 计数为 1');
  await assert.rejects(
    () => lock.withWriteLock('local:alpha', async () => 'second'),
    (error) => error.code === 'E_INSTALL_BUSY' && error.status === 429,
    '同 key 第二路 429 E_INSTALL_BUSY',
  );
  gate.resolve('first');
  assert.equal(await held, 'first', '第一路返回 run 的结果');
  assert.equal(lock.isLocked('local:alpha'), false, '释放后 key 已摘掉');
  assert.equal(lock.running(), 0, '释放后 running 归零');
  assert.equal(await lock.withWriteLock('local:alpha', async () => 'again'), 'again', '释放后同 key 可再写');
});

test('写锁：全局最多 2 路，第三路不同 key 也 429', async () => {
  assert.equal(MAX_CONCURRENT_WRITES, 2, '默认并发上限 2');
  const lock = createWriteLock();
  const a = deferred();
  const b = deferred();
  const first = lock.withWriteLock('k1', () => a.promise);
  const second = lock.withWriteLock('k2', () => b.promise);
  await tick();
  assert.equal(lock.running(), 2, '两路在跑');
  await assert.rejects(
    () => lock.withWriteLock('k3', async () => 'third'),
    (error) => error.code === 'E_INSTALL_BUSY' && error.status === 429,
    '第三个不同 key 也撞全局上限',
  );
  a.resolve('one');
  await first;
  assert.equal(lock.running(), 1, '放掉一路后 running 为 1');
  assert.equal(await lock.withWriteLock('k3', async () => 'third'), 'third', '有空位后第三路可进');
  b.resolve('two');
  await second;
  assert.equal(lock.running(), 0, '全部结束归零');
});

test('写锁：run 抛错也释放 key 与计数', async () => {
  const lock = createWriteLock();
  await assert.rejects(
    () => lock.withWriteLock('fail', async () => { throw new Error('boom'); }),
    /boom/,
    'run 的错误原样传出',
  );
  assert.equal(lock.isLocked('fail'), false, '失败后 key 已释放');
  assert.equal(lock.running(), 0, '失败后 running 归零');
  assert.equal(await lock.withWriteLock('fail', async () => 'ok'), 'ok', '失败不影响下一次写');
});

test('写锁：空 key / 非字符串 key / 非函数 run 一律 400 E_BAD_QUERY，不占槽', async () => {
  const lock = createWriteLock();
  for (const key of ['', null, undefined, 42]) {
    await assert.rejects(
      () => lock.withWriteLock(key, async () => 'x'),
      (error) => error.code === 'E_BAD_QUERY' && error.status === 400,
      `key=${String(key)} ⇒ E_BAD_QUERY 400`,
    );
  }
  for (const run of [null, undefined, 'x', 42]) {
    await assert.rejects(
      () => lock.withWriteLock('k', run),
      (error) => error.code === 'E_BAD_QUERY' && error.status === 400,
      `run=${String(run)} ⇒ E_BAD_QUERY 400`,
    );
  }
  assert.equal(lock.running(), 0, '坏参数不占并发槽');
  assert.equal(lock.isLocked('k'), false, '坏参数不占 key');
});

test('写锁：可注入自定义并发上限', async () => {
  const lock = createWriteLock({ maxConcurrent: 1 });
  const gate = deferred();
  const held = lock.withWriteLock('one', () => gate.promise);
  await tick();
  await assert.rejects(
    () => lock.withWriteLock('two', async () => 'x'),
    (error) => error.code === 'E_INSTALL_BUSY',
    'maxConcurrent=1 时第二个不同 key 被拒',
  );
  gate.resolve();
  await held;
});
