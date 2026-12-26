/**
 * `lib/scan.js` + `lib/names.js` — which `_meta.json` records earn a row an upstream identity.
 *
 * Contract: docs/contracts/data-model.md §3.2.1 (`isUpstreamIdentity`), routes.md §3.3.1
 * (`Row.upstream` and its three hard rules), market.md §7.5; case id K62 (L2).
 *
 * The point of this gate is "no guessing": an installed row may only be matched to a market
 * entry when *our own installer* wrote the identity down. `ownerId` is not a universal
 * handle - our installer writes the upstream handle (`awspace`), the ClawHub CLI writes an
 * internal Convex id (`kn77z49x…`) that answers 404 when queried as an owner - so a record
 * without `source` describes no fetchable skill, and inventing one from the directory name
 * would light up icons that point at somebody else's skill.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isUpstreamIdentity } from '../../lib/names.js';
import { scanUserSkills } from '../../lib/scan.js';
import { skillFile, tempDir } from '../helpers/tree.mjs';

/** A 64-hex-ish Convex id, the shape the ClawHub CLI writes as `ownerId`. */
const CONVEX = 'kn77z49x4m2q8w3e5r7t9y1u3i5o7p9a';

/**
 * Build one skill directory under a temp root.
 * @param {string} root - the skills root.
 * @param {string} dir - directory name.
 * @param {{name?: string, meta?: object|string|null, skillhubMeta?: object|string|null}} spec - files to write.
 * @returns {Promise<void>} resolves when written.
 */
async function writeSkill(root, dir, spec = {}) {
  const name = spec.name ?? dir;
  const full = join(root, dir);
  await mkdir(full, { recursive: true });
  await writeFile(join(full, 'SKILL.md'), skillFile({ name, description: `${name} fixture.` }));
  if (spec.meta !== undefined && spec.meta !== null) {
    await writeFile(join(full, '_meta.json'), typeof spec.meta === 'string' ? spec.meta : JSON.stringify(spec.meta));
  }
  if (spec.skillhubMeta !== undefined && spec.skillhubMeta !== null) {
    await writeFile(
      join(full, '_skillhub_meta.json'),
      typeof spec.skillhubMeta === 'string' ? spec.skillhubMeta : JSON.stringify(spec.skillhubMeta),
    );
  }
}

test('K62 老 `_meta.json`（A 态，无 ownerHandle）：`publisherId` 装的是 handle ⇒ upstream.publisherId 必须是 null', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    await writeSkill(root, 'ours', {
      meta: { source: 'clawhub', ownerId: 'awspace', slug: 'pdf', version: '1.0.0', name: 'pdf', installedAt: '2026-11-09T00:00:00.000Z' },
    });
    const rows = await scanUserSkills(root);
    assert.equal(rows.length, 1, '一条候选');
    // A 态判据只有一条：`ownerHandle` 不在 ⇒ `ownerId` 槽里装的是 handle，不许冒充 id。
    assert.deepEqual(rows[0].upstream, {
      sourceId: 'clawhub', publisherId: null, ownerHandle: 'awspace', owner: 'awspace', slug: 'pdf',
    }, 'handle 逐字来自老记录的 publisherId 槽；id 位给 null');
    assert.deepEqual(Object.keys(rows[0].upstream), ['sourceId', 'publisherId', 'ownerHandle', 'owner', 'slug'],
      '五个键：`owner` 是浏览器半部沿用的旧名（缓存键由它拼，AC-3 不改）');
    assert.equal(rows[0].metaSource, true, '同一份记录照样点亮 R6 的证据位（判据未变）');
  } finally {
    await cleanup();
  }
});

test('K62 缺 `source` / Convex id 无 source / 坏 JSON / 只有 `_skillhub_meta.json` ⇒ `upstream` 为 null', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // 别的工具（ClawHub CLI）写的记录：有 ownerId/slug/version，但没有 source
    await writeSkill(root, 'foreign-cli', { meta: { ownerId: CONVEX, slug: 'ui-design', version: '2.0.1' } });
    // 只有 _skillhub_meta.json：那是别人的形状，只能算「有来源证据」，不产生身份
    await writeSkill(root, 'skillhub-only', { skillhubMeta: { source: 'skillhub', ownerId: 'ake', slug: 'dev-god' } });
    // 坏 JSON：读不动就当没有，不许把整次扫描搞挂
    await writeSkill(root, 'broken-json', { meta: '{ "source": "clawhub", ' });
    // 空对象
    await writeSkill(root, 'empty-meta', { meta: {} });
    // 手写的技能：什么 metadata 都没有
    await writeSkill(root, 'hand-written');

    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.equal(rows.length, 5, '五条都还在（身份只影响图标，不影响是否是一行）');
    for (const dirName of ['foreign-cli', 'skillhub-only', 'broken-json', 'empty-meta', 'hand-written']) {
      assert.equal(byDir.get(dirName).upstream, null, `${dirName} 没有可信身份 ⇒ null`);
    }
    assert.equal(byDir.get('foreign-cli').metaRelease, true, '外来记录仍然点亮 R7 的证据位（判据不变）');
    assert.equal(byDir.get('skillhub-only').metaSource, true, '只有 _skillhub_meta.json 也算「有 source」');
    assert.equal(byDir.get('broken-json').metaSource, false, '坏 JSON 不算有 source');
  } finally {
    await cleanup();
  }
});

test('K62 形状闸：`owner: "../../x"`、非法 source、超长值、非字符串 ⇒ `upstream` 为 null', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    await writeSkill(root, 'dot-dot', { meta: { source: 'clawhub', ownerId: '../../x', slug: 'pdf' } });
    await writeSkill(root, 'dot-dot-slug', { meta: { source: 'clawhub', ownerId: 'awspace', slug: '../etc' } });
    await writeSkill(root, 'inner-dot-dot', { meta: { source: 'clawhub', ownerId: 'a..b', slug: 'pdf' } });
    await writeSkill(root, 'bad-source-char', { meta: { source: 'nope!', ownerId: 'awspace', slug: 'pdf' } });
    await writeSkill(root, 'upper-source', { meta: { source: 'ClawHub', ownerId: 'awspace', slug: 'pdf' } });
    await writeSkill(root, 'numeric-owner', { meta: { source: 'clawhub', ownerId: 42, slug: 'pdf' } });
    await writeSkill(root, 'missing-slug', { meta: { source: 'clawhub', ownerId: 'awspace' } });
    await writeSkill(root, 'long-owner', { meta: { source: 'clawhub', ownerId: 'a'.repeat(65), slug: 'pdf' } });

    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    for (const dirName of [
      'dot-dot', 'dot-dot-slug', 'inner-dot-dot', 'bad-source-char', 'upper-source',
      'numeric-owner', 'missing-slug', 'long-owner',
    ]) {
      assert.equal(byDir.get(dirName)?.upstream ?? null, null, `${dirName} 过不了形状闸 ⇒ null`);
    }
    // 形状闸越严，"有 source" 这条判据就越不受影响：R6 只看有没有 source 字段。
    assert.equal(byDir.get('bad-source-char').metaSource, true, 'R6 的判据仍只看「有 source 字段」');
  } finally {
    await cleanup();
  }
});

test('K62 真实形状放行：带下划线/点/横线的 handle 与 slug 仍然可信', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    await writeSkill(root, 'real-handles', { meta: { source: 'skillhub', ownerId: 'a.b_c-d', slug: 'dev-god' } });
    await writeSkill(root, 'real-clawhub', { meta: { source: 'clawhub', ownerId: 'awspace', slug: 'pdf' } });
    await writeSkill(root, 'underscore', { meta: { source: 'skillhub', ownerId: 'user_741dc82b', slug: 'ai-agent-security-audit-gen' } });
    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    const shape = (sourceId, handle, slug) => ({ sourceId, publisherId: null, ownerHandle: handle, owner: handle, slug });
    assert.deepEqual(byDir.get('real-handles').upstream, shape('skillhub', 'a.b_c-d', 'dev-god'), '点/下划线/横线都合法');
    assert.deepEqual(byDir.get('underscore').upstream, shape('skillhub', 'user_741dc82b', 'ai-agent-security-audit-gen'), '真实 handle 形状');
    assert.deepEqual(byDir.get('real-clawhub').upstream, shape('clawhub', 'awspace', 'pdf'), 'clawhub 同样');
  } finally {
    await cleanup();
  }
});

test('K62 B 态与 C 态：`ownerHandle` 在 ⇒ `publisherId` 可信；id 位空也能成身份', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // B 态：本轮之后写的记录，两键都在。
    await writeSkill(root, 'b-state', {
      meta: { source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.7.0' },
    });
    // C 态：上游没给 `namespace`，id 位是空串 —— handle 照样能成身份，id 是 null。
    await writeSkill(root, 'c-state', {
      meta: { source: 'skillhub', ownerId: '', ownerHandle: 'indiv-guipi', slug: 'find-skills', version: '1.0.0' },
    });
    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.deepEqual(byDir.get('b-state').upstream, {
      sourceId: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', owner: 'guipi888', slug: 'find-skills',
    }, 'B 态：id 与 handle 各就各位');
    assert.equal(byDir.get('b-state').version, '1.7.0', '版本照旧透传');
    assert.deepEqual(byDir.get('c-state').upstream, {
      sourceId: 'skillhub', publisherId: null, ownerHandle: 'indiv-guipi', owner: 'indiv-guipi', slug: 'find-skills',
    }, 'C 态：id 位空 ⇒ null（不是空串冒充「已知」）');
    assert.equal(byDir.get('c-state').metaRelease, false, 'R7 的证据位要求 publisherId 非空 —— C 态不点亮它（来源证据仍是 metaSource）');
    assert.equal(byDir.get('c-state').metaSource, true, '但有 source，R6 的证据位照常');
  } finally {
    await cleanup();
  }
});

test('K62 `isUpstreamIdentity` 本体：全过才为真，`..` 即使过字符类也拒', () => {
  assert.equal(isUpstreamIdentity('skillhub', 'ake', 'dev-god'), true, '三件套齐');
  assert.equal(isUpstreamIdentity('clawhub', 'a.b_c-d', 'x'), true, '字符类允许 . _ -');
  assert.equal(isUpstreamIdentity('ClawHub', 'ake', 'dev-god'), false, 'source 小写');
  assert.equal(isUpstreamIdentity('nope!', 'ake', 'dev-god'), false, 'source 字符类');
  assert.equal(isUpstreamIdentity('clawhub', '../x', 'y'), false, 'owner 带 ..');
  assert.equal(isUpstreamIdentity('clawhub', 'a..b', 'y'), false, 'a..b 过字符类但含 ..（这正是共享判据的理由）');
  assert.equal(isUpstreamIdentity('clawhub', 'ake', '..'), false, 'slug 是 ..');
  assert.equal(isUpstreamIdentity('clawhub', 'ake', 'y/../z'), false, 'slug 带 /');
  assert.equal(isUpstreamIdentity('clawhub', 'ake', ''), false, '空 slug');
  assert.equal(isUpstreamIdentity(undefined, 'ake', 'y'), false, '缺 source');
  assert.equal(isUpstreamIdentity('clawhub', null, 'y'), false, 'owner 非字符串');
  assert.equal(isUpstreamIdentity('clawhub', 'ake', 42), false, 'slug 非字符串');
});

test('K173 读侧三种历史拼法：`_skc.publisherId` / `_skc.ownerId`（R9）/ 平铺 `ownerId`（R8）', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // ① 本轮：`_skc.publisherId` —— 两字段齐全 ⇒ id 可信。
    await writeSkill(root, 'newest', {
      meta: { _skc: { source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.7.0', name: 'newest', installedAt: '2026-11-29T00:00:00.000Z' } },
    });
    // ② R9：`_skc.ownerId`（我们的旧拼法，仍在 `_skc` 里）⇒ 同样可信。
    await writeSkill(root, 'skc-old', {
      meta: { _skc: { source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.7.0', name: 'skc-old', installedAt: '2026-11-20T00:00:00.000Z' } },
    });
    // ③ R8：平铺 `ownerId` + `ownerHandle` ⇒ 两个字段都在 ⇒ id 可信。
    await writeSkill(root, 'flat-with-handle', {
      meta: { source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.7.0' },
    });
    // ④ 平铺但**没有** `ownerHandle`（U29 之前的 A 态）⇒ id 槽里是 handle，`publisherId` 必须是 null。
    await writeSkill(root, 'flat-bare', {
      meta: { source: 'clawhub', ownerId: 'guipi888', slug: 'find-skills', version: '1.0.0' },
    });

    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.equal(byDir.get('newest').upstream.publisherId, 'user_2dc8a2f8', '① `_skc.publisherId` 读到值');
    assert.equal(byDir.get('newest').upstream.ownerHandle, 'guipi888', 'handle 一起读到');
    assert.equal(byDir.get('skc-old').upstream.publisherId, 'user_2dc8a2f8', '② `_skc.ownerId` 也读到值（只当别名）');
    assert.equal(byDir.get('flat-with-handle').upstream.publisherId, 'user_2dc8a2f8', '③ 平铺 + handle ⇒ 读到值');
    assert.equal(byDir.get('flat-bare').upstream.publisherId, null, '④ 平铺无 handle ⇒ `publisherId` 是 null');
    assert.equal(byDir.get('flat-bare').upstream.ownerHandle, 'guipi888', '但它仍然是身份（handle 取旧值）');
    for (const name of ['newest', 'skc-old', 'flat-with-handle', 'flat-bare']) {
      assert.deepEqual(Object.keys(byDir.get(name).upstream),
        ['sourceId', 'publisherId', 'ownerHandle', 'owner', 'slug'], `${name} 的 upstream 是五键，键名统一叫 publisherId`);
      assert.equal(byDir.get(name).metaSource, true, `${name} 有来源证据`);
    }
  } finally {
    await cleanup();
  }
});

test('K177 `scan` 不把上游数值 `ownerId` 当身份：v2 文档 + 数值 id + 空 `publisherId` + 有 handle ⇒ `publisherId: null`', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // ① 本轮写盘形状（v2）+ 包自带数值账号 id + 我们还没拿到稳定 id：id 必须是 null。
    await writeSkill(root, 'pkg-numeric', {
      meta: {
        schemaVersion: 2, source: 'clawhub', publisherId: '', ownerHandle: 'guipi888',
        slug: 'find-skills', version: '1.7.0', name: 'pkg-numeric', installedAt: 1796000000000,
        ownerId: 820028,
      },
    });
    // ② v2 但 `ownerId` 里塞的是 handle：仍然不算身份（v2 文档一律只看 `publisherId`）。
    await writeSkill(root, 'v2-legacy-key', {
      meta: {
        schemaVersion: 2, source: 'skillhub', publisherId: '', ownerHandle: 'indiv-ztqing',
        slug: 'dev-docs-standards', version: '1.3.1', name: 'v2-legacy-key', installedAt: 1796000000000,
        ownerId: 'indiv-ztqing',
      },
    });
    // ③ 老平铺形状 + 纯数字 `ownerId`：数值 id 也不是我们的人（那条护栏与 v2 无关）。
    await writeSkill(root, 'flat-numeric', {
      meta: {
        source: 'clawhub', ownerId: 820028, ownerHandle: 'guipi888',
        slug: 'find-skills', version: '1.7.0', name: 'flat-numeric', installedAt: 1796000000000,
      },
    });
    // ④ 对照：v2 + 真正的稳定 id ⇒ 照常读到值（别把护栏当断路器）。
    await writeSkill(root, 'v2-with-id', {
      meta: {
        schemaVersion: 2, source: 'skillhub', publisherId: 'user_7e37093e', ownerHandle: 'indiv-ztqing',
        slug: 'dev-docs-standards', version: '1.3.1', name: 'v2-with-id', installedAt: 1796000000000,
      },
    });

    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.equal(byDir.get('pkg-numeric').upstream.publisherId, null, '① 数值 `ownerId` 不许冒充身份');
    assert.equal(byDir.get('pkg-numeric').upstream.ownerHandle, 'guipi888', 'handle 仍在（读侧靠它拼精确键）');
    assert.equal(byDir.get('v2-legacy-key').upstream.publisherId, null, '② v2 文档的 `ownerId` 一律不算身份');
    assert.equal(byDir.get('v2-legacy-key').upstream.ownerHandle, 'indiv-ztqing', 'handle 仍在');
    assert.equal(byDir.get('flat-numeric').upstream.publisherId, null, '③ 老形状的纯数字 `ownerId` 也不算');
    assert.equal(byDir.get('flat-numeric').upstream.ownerHandle, 'guipi888', 'handle 仍在');
    assert.equal(byDir.get('v2-with-id').upstream.publisherId, 'user_7e37093e', '④ 有真 id 就照读');
  } finally {
    await cleanup();
  }
});
