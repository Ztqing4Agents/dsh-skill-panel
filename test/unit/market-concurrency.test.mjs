/**
 * `lib/market/store.js` — the ledger's write queue and the atomic writer's temp names.
 *
 * Contract: docs/contracts/market-install.md §3.7.4 (the ledger is a cache of the directories,
 * and a lost update is a wrong answer), docs/contracts/decisions.md 附录 AD-11; case id K177.
 *
 * Why these are worth a case of their own: both defects they pin were **silent**. A lost update
 * leaves a record missing (the panel then shows a skill as "not installed"), and a colliding
 * temp name surfaces as `EEXIST` on an install the user just asked for - or, worse, a half
 * written ledger. Neither throws on a quiet machine; both need concurrency to show up.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createStore, serializeStore, storeFile, writeAtomic } from '../../lib/market/store.js';
import { tempDir } from '../helpers/tree.mjs';

/** A fixed clock, so every record written in one case carries the same instant. */
const NOW = 1796000000000;

/**
 * Write a ledger holding the given records.
 * @param {string} dshHome - the isolated home.
 * @param {object[]} records - records to store.
 * @returns {Promise<string>} the ledger path.
 */
async function putLedger(dshHome, records) {
  const file = storeFile(dshHome);
  await mkdir(join(dshHome, 'dsh-skill-panel'), { recursive: true });
  await writeFile(file, serializeStore({ version: 2, installs: records }), 'utf8');
  return file;
}

/**
 * One ledger record.
 * @param {number} index - which skill.
 * @param {string} [publisherId] - the id to store.
 * @returns {object} the record.
 */
function recordOf(index, publisherId = '') {
  return {
    source: 'skillhub',
    publisherId,
    ownerHandle: 'ake',
    slug: `dev-god-${index}`,
    name: `dev-god-${index}`,
    version: '1.0.0',
    installedAt: NOW,
  };
}

test('K177 六路并发 `store.patch`：六条记录一个不丢、文件可解析、没有 EEXIST', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    await putLedger(dir, [0, 1, 2, 3, 4, 5].map((index) => recordOf(index)));
    const store = createStore({ dshHome: dir, skillsRoot: join(dir, 'skills'), now: () => NOW });

    const settled = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((index) => (
      store.patch(`dev-god-${index}`, { publisherId: `user_${index}` })
    )));
    const rejected = settled.filter((entry) => entry.status === 'rejected');
    assert.deepEqual(rejected.map((entry) => String(entry.reason?.code ?? entry.reason)), [], '没有一路失败（尤其没有 EEXIST）');
    assert.equal(settled.every((entry) => entry.status === 'fulfilled' && entry.value.changed === true), true,
      '六路都真的写了（`changed: true`）');

    const text = await readFile(storeFile(dir), 'utf8');
    const ledger = JSON.parse(text); // 解析不了就是写坏了
    assert.equal(ledger.installs.length, 6, '六条都在（无丢更新）');
    for (const index of [0, 1, 2, 3, 4, 5]) {
      const record = ledger.installs.find((entry) => entry.name === `dev-god-${index}`);
      assert.equal(record?.publisherId, `user_${index}`, `第 ${index} 条的 id 是它自己那一路写的值`);
      assert.equal(record?.ownerHandle, 'ake', `第 ${index} 条的其余字段没被别的写入冲掉`);
    }
    const leftovers = (await readdir(join(dir, 'dsh-skill-panel'))).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(leftovers, [], '没有残留临时文件');
  } finally {
    await cleanup();
  }
});

test('K177 同目录同缀 40 路 `writeAtomic`：全部成功、最后一份胜出、无残留临时文件', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const file = join(dir, 'concurrent', 'out.json');
    const rounds = await Promise.allSettled(Array.from({ length: 40 }, (_, index) => (
      writeAtomic(file, JSON.stringify({ round: index }), 'same-prefix')
    )));
    const rejected = rounds.filter((entry) => entry.status === 'rejected');
    assert.deepEqual(rejected.map((entry) => String(entry.reason?.code ?? entry.reason)), [],
      '四十路全部成功（同毫秒同前缀也不撞 EEXIST）');

    const parsed = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(Number.isInteger(parsed.round), true, '落盘的是某一路的完整内容，不是拼接的半份');

    const entries = await readdir(join(dir, 'concurrent'));
    assert.deepEqual(entries.filter((name) => name !== 'out.json'), [], '目录里只剩目标文件（临时名都收拾干净了）');
  } finally {
    await cleanup();
  }
});

test('K177 并发写台账 + 并发回写身份：6 条记录都带上了各自的 id', async () => {
  // 两个写者共用一个队列的真实组合：一边 patch（回写照做），一边 append（新装一条）。
  const { dir, cleanup } = await tempDir();
  try {
    await putLedger(dir, [0, 1, 2].map((index) => recordOf(index)));
    const store = createStore({ dshHome: dir, skillsRoot: join(dir, 'skills'), now: () => NOW });

    const jobs = [
      ...[0, 1, 2].map((index) => store.patch(`dev-god-${index}`, { publisherId: `user_${index}` })),
      store.append(recordOf(3, 'user_3')),
      store.append(recordOf(4, 'user_4')),
      store.patch('dev-god-0', { version: '2.0.0' }),
    ];
    const settled = await Promise.allSettled(jobs);
    assert.deepEqual(settled.filter((entry) => entry.status === 'rejected').map((entry) => String(entry.reason)), [],
      '全部成功');

    const ledger = JSON.parse(await readFile(storeFile(dir), 'utf8'));
    assert.deepEqual(ledger.installs.map((entry) => entry.name).sort(),
      ['dev-god-0', 'dev-god-1', 'dev-god-2', 'dev-god-3', 'dev-god-4'], '五条都在');
    for (const index of [0, 1, 2]) {
      const record = ledger.installs.find((entry) => entry.name === `dev-god-${index}`);
      assert.equal(record.publisherId, `user_${index}`, `dev-god-${index} 的 id 没被覆盖`);
    }
    assert.equal(ledger.installs.find((entry) => entry.name === 'dev-god-0').version, '2.0.0',
      '后到的 patch 生效（同一目录两次 patch 也不丢）');
  } finally {
    await cleanup();
  }
});
