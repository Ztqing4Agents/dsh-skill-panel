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

/** A numeric ClawHub CLI account id that must never become our identity. */
const CONVEX = 820028;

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

test('K62 只有 `_skillhub_meta.json` 或坏 JSON ⇒ `upstream` 为 null', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // 只有 _skillhub_meta.json：那是别人的形状，只能算「有来源证据」，不产生身份
    await writeSkill(root, 'skillhub-only', { skillhubMeta: { source: 'skillhub', publisherId: 'ake', slug: 'dev-god' } });
    // 坏 JSON：读不动就当没有，不许把整次扫描搞挂
    await writeSkill(root, 'broken-json', { meta: '{ "source": "clawhub", ' });
    // 空对象
    await writeSkill(root, 'empty-meta', { meta: {} });
    // 手写的技能：什么 metadata 都没有
    await writeSkill(root, 'hand-written');

    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.equal(rows.length, 4, '四条都还在（身份只影响图标，不影响是否是一行）');
    for (const dirName of ['skillhub-only', 'broken-json', 'empty-meta', 'hand-written']) {
      assert.equal(byDir.get(dirName).upstream, null, `${dirName} 没有可信身份 ⇒ null`);
    }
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
    await writeSkill(root, 'dot-dot', { meta: { source: 'clawhub', publisherId: '../../x', ownerHandle: '../../x', slug: 'pdf' } });
    await writeSkill(root, 'dot-dot-slug', { meta: { source: 'clawhub', publisherId: 'awspace', ownerHandle: 'awspace', slug: '../etc' } });
    await writeSkill(root, 'inner-dot-dot', { meta: { source: 'clawhub', publisherId: 'a..b', ownerHandle: 'a..b', slug: 'pdf' } });
    await writeSkill(root, 'bad-source-char', { meta: { source: 'nope!', publisherId: 'awspace', ownerHandle: 'awspace', slug: 'pdf' } });
    await writeSkill(root, 'upper-source', { meta: { source: 'ClawHub', publisherId: 'awspace', ownerHandle: 'awspace', slug: 'pdf' } });
    await writeSkill(root, 'numeric-owner', { meta: { source: 'clawhub', publisherId: 42, ownerHandle: 42, slug: 'pdf' } });
    await writeSkill(root, 'missing-slug', { meta: { source: 'clawhub', publisherId: 'awspace', ownerHandle: 'awspace' } });
    await writeSkill(root, 'long-owner', { meta: { source: 'clawhub', publisherId: 'a'.repeat(65), ownerHandle: 'a'.repeat(65), slug: 'pdf' } });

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
    await writeSkill(root, 'real-handles', { meta: { schemaVersion: 2, source: 'skillhub', publisherId: 'user_1', ownerHandle: 'a.b_c-d', slug: 'dev-god', installedAt: 1796000000000 } });
    await writeSkill(root, 'real-clawhub', { meta: { schemaVersion: 2, source: 'clawhub', publisherId: 'user_2', ownerHandle: 'awspace', slug: 'pdf', installedAt: 1796000000000 } });
    await writeSkill(root, 'underscore', { meta: { schemaVersion: 2, source: 'skillhub', publisherId: 'user_741dc82b', ownerHandle: 'user_741dc82b', slug: 'ai-agent-security-audit-gen', installedAt: 1796000000000 } });
    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    const shape = (sourceId, publisherId, handle, slug) => ({ sourceId, publisherId, ownerHandle: handle, owner: handle, slug });
    assert.deepEqual(byDir.get('real-handles').upstream, shape('skillhub', 'user_1', 'a.b_c-d', 'dev-god'), '点/下划线/横线都合法');
    assert.deepEqual(byDir.get('underscore').upstream, shape('skillhub', 'user_741dc82b', 'user_741dc82b', 'ai-agent-security-audit-gen'), '真实 handle 形状');
    assert.deepEqual(byDir.get('real-clawhub').upstream, shape('clawhub', 'user_2', 'awspace', 'pdf'), 'clawhub 同样');
  } finally {
    await cleanup();
  }
});

test('K62 v2 两态：`publisherId` 与 `ownerHandle` 都在时 id 可信；id 位空也能成身份', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    // 两键都在。
    await writeSkill(root, 'b-state', {
      meta: { schemaVersion: 2, source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.7.0', installedAt: 1796000000000 },
    });
    // 上游没给 `namespace`，id 位是空串 —— handle 照样能成身份，id 是 null。
    await writeSkill(root, 'c-state', {
      meta: { schemaVersion: 2, source: 'skillhub', publisherId: '', ownerHandle: 'indiv-guipi', slug: 'find-skills', version: '1.0.0', installedAt: 1796000000000 },
    });
    const rows = await scanUserSkills(root);
    const byDir = new Map(rows.map((row) => [row.dirName, row]));
    assert.deepEqual(byDir.get('b-state').upstream, {
      sourceId: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', owner: 'guipi888', slug: 'find-skills',
    }, '两键都在：id 与 handle 各就各位');
    assert.equal(byDir.get('b-state').version, '1.7.0', '版本照旧透传');
    assert.deepEqual(byDir.get('c-state').upstream, {
      sourceId: 'skillhub', publisherId: null, ownerHandle: 'indiv-guipi', owner: 'indiv-guipi', slug: 'find-skills',
    }, 'id 位空 ⇒ null（不是空串冒充「已知」）');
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
    // ③ 对照：v2 + 真正的稳定 id ⇒ 照常读到值（别把护栏当断路器）。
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
    assert.equal(byDir.get('v2-with-id').upstream.publisherId, 'user_7e37093e', '③ 有真 id 就照读');
  } finally {
    await cleanup();
  }
});
