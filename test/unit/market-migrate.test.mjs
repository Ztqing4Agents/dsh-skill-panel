/**
 * `lib/market/migrate.js` + `lib/market/meta-schema.js` — the startup migration.
 *
 * Contract: docs/contracts/market-install.md §7.11 (the `_meta.json` schema and the startup
 * migration's boundaries) and docs/contracts/decisions.md 附录 AD; case id K176.
 *
 * The migration runs once at boot, over files written by three earlier rounds. Its whole
 * value is that the *shape* is fixed without becoming the update path: no network, no version
 * change, idempotent, atomic, and one unreadable directory never stops the rest.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { migrateInstalledMeta } from '../../lib/market/migrate.js';
import { META_SCHEMA_VERSION, migrateMetaDocument } from '../../lib/market/meta-schema.js';
import { createStore } from '../../lib/market/store.js';
import { OWN_KEYS, metaOf } from '../helpers/meta.mjs';
import { tempDir } from '../helpers/tree.mjs';

/** An instant used as the migration's clock. */
const NOW = 1796000000000;

/** A legacy ISO timestamp, used by every pre-R11 fixture. */
const ISO = '2026-11-20T00:00:00.000Z';

/**
 * Write a skill directory with the given `_meta.json`.
 * @param {string} root - the skills root.
 * @param {string} name - the directory name.
 * @param {object} meta - the document to write.
 * @returns {Promise<string>} the directory.
 */
async function putMeta(root, name, meta) {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Fixture.\n---\n\n# ${name}\n`);
  await writeFile(join(dir, '_meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  return dir;
}

/**
 * Run the migration over a fresh temp root holding the given documents.
 * @param {Record<string, object>} documents - directory name to `_meta.json`.
 * @param {object} [options] - `store`, `logger`, `now`.
 * @returns {Promise<{root: string, summary: object, cleanup: Function, warnings: object[]}>} the run.
 */
async function runMigration(documents, options = {}) {
  const { dir, cleanup } = await tempDir();
  const root = join(dir, 'skills');
  await mkdir(root, { recursive: true });
  for (const [name, meta] of Object.entries(documents)) await putMeta(root, name, meta);
  const warnings = [];
  const summary = await migrateInstalledMeta({
    skillsRoot: root,
    store: options.store,
    logger: { warn: (entry) => warnings.push(entry) },
    now: options.now ?? (() => NOW),
  });
  return { root, summary, cleanup, warnings };
}

/* ------------- ① 三种历史形状各归各位 ------------- */

test('K176 R8 A 态（`ownerId` 装 handle、无 `ownerHandle`）⇒ handle 落到 `ownerHandle`、`publisherId` 留空、`ownerId` 消失', async () => {
  const legacy = {
    source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'dev-docs-standards',
    version: '1.2.0', name: 'dev-docs-standards', installedAt: ISO,
  };
  const { document, changed } = migrateMetaDocument(legacy, NOW);
  assert.equal(changed, true, '要改');
  assert.equal(document.ownerHandle, 'indiv-ztqing', 'id 槽里那个值是 handle ⇒ 搬到 `ownerHandle`');
  assert.equal(document.publisherId, '', '`publisherId` 留空串（身份未知，不拿 handle 冒充）');
  assert.equal(Object.hasOwn(document, 'ownerId'), false, '`ownerId` 消失');
  assert.equal(document.schemaVersion, META_SCHEMA_VERSION, '打上 `schemaVersion: 2`');
  assert.equal(document.installedAt, Date.parse(ISO), 'ISO 时间戳转成毫秒');
  assert.equal(document.version, '1.2.0', '版本一个字节不动');
  assert.deepEqual(Object.keys(document), [...OWN_KEYS], '恰好我们八个键');
});

test('K176 R8 B 态（`ownerHandle` 在场、`ownerId` 是稳定 id）⇒ 搬进 `publisherId`', async () => {
  const legacy = {
    source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills',
    version: '1.0.0', name: 'find-skills', installedAt: ISO,
  };
  const { document } = migrateMetaDocument(legacy, NOW);
  assert.equal(document.publisherId, 'user_2dc8a2f8', 'id 槽里的稳定 id 搬到 `publisherId`');
  assert.equal(document.ownerHandle, 'guipi888', 'handle 保持原值（不被 id 顶掉）');
  assert.equal(Object.hasOwn(document, 'ownerId'), false, '旧拼法不再出现');
  assert.equal(document.installedAt, Date.parse(ISO), '时间戳同轮转毫秒');
});

test('K176 R9 嵌套文档 ⇒ 拍平：`_skc` 消失，上游数值 `ownerId` 原值仍在', async () => {
  const nested = {
    ownerId: 820028,
    publishedAt: 1795886930890,
    _skc: {
      source: 'skillhub', publisherId: 'user_7e37093e', ownerHandle: 'indiv-ztqing',
      slug: 'dev-docs-standards', version: '1.3.1', name: 'dev-docs-standards', installedAt: 1795774822000,
    },
  };
  const { document, changed } = migrateMetaDocument(nested, NOW);
  assert.equal(changed, true, '要改');
  assert.equal(Object.hasOwn(document, '_skc'), false, '`_skc` 消失');
  assert.equal(document.ownerId, 820028, '上游数值 `ownerId` 原值仍在（两个 id 空间不混）');
  assert.equal(document.publishedAt, 1795886930890, '上游 `publishedAt` 原值仍在');
  assert.equal(document.publisherId, 'user_7e37093e', '我们的 id 在 `publisherId`');
  assert.equal(document.installedAt, 1795774822000, '已经是毫秒的原样');
  assert.deepEqual(Object.keys(document).sort(),
    [...new Set(['ownerId', 'publishedAt', ...OWN_KEYS])].sort(), '上游键 ∪ 我们八个键');
});

/* ------------- ② 不碰不该碰的 ------------- */

test('K176 纯上游文档一个字节都不动（`changed === false`），目录级也不写', async () => {
  const upstream = { ownerId: 'indiv-ztqing', publishedAt: 1795886930890, slug: 'dev-god', version: '1.0.0' };
  assert.equal(migrateMetaDocument(upstream, NOW).changed, false, '纯上游文档：不改');
  assert.deepEqual(migrateMetaDocument(upstream, NOW).document, upstream, '连键都不多一个');

  const { root, summary, cleanup } = await runMigration({ 'dev-god': upstream });
  try {
    assert.equal(summary.written, 0, '一个都没写');
    assert.equal(summary.scanned, 1, '但看过一眼');
    const text = await readFile(join(root, 'dev-god', '_meta.json'), 'utf8');
    assert.equal(text, `${JSON.stringify(upstream, null, 2)}\n`, '文件逐字未变');
  } finally {
    await cleanup();
  }
});

test('K176 红线：`version`/`slug`/`name`/`ownerHandle` 一律不改写', async () => {
  const legacy = {
    source: 'clawhub', ownerId: 'guipi888', ownerHandle: 'guipi888', slug: 'find-skills',
    version: '1.0.0', name: 'find-skills', installedAt: ISO,
  };
  const { document } = migrateMetaDocument(legacy, NOW);
  assert.deepEqual(
    { version: document.version, slug: document.slug, name: document.name, ownerHandle: document.ownerHandle },
    { version: '1.0.0', slug: 'find-skills', name: 'find-skills', ownerHandle: 'guipi888' },
    '四个字段原值（迁移不是更新，绝不动版本）',
  );
  // ③ 与更新解耦：迁移后 `version` 与迁移前逐字相等，连上游新版都没去问。
  const before = JSON.parse(JSON.stringify(legacy));
  const after = migrateMetaDocument(legacy, NOW).document;
  assert.equal(after.version, before.version, 'version 不变');
  assert.equal(after.slug, before.slug, 'slug 不变');
});

/* ------------- ③ 幂等 ------------- */

test('K176 幂等：连跑两，第二次 `written === 0` 且文件逐字不变', async () => {
  const { root, summary, cleanup } = await runMigration({
    a: { source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'dev-docs-standards', version: '1.2.0', name: 'a', installedAt: ISO },
    b: { source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', version: '1.0.0', name: 'b', installedAt: ISO },
  });
  try {
    assert.equal(summary.written, 2, '第一次两份都写');
    const first = await readFile(join(root, 'a', '_meta.json'), 'utf8');
    const firstB = await readFile(join(root, 'b', '_meta.json'), 'utf8');

    const second = await migrateInstalledMeta({ skillsRoot: root, logger: { warn: () => {} }, now: () => NOW });
    assert.equal(second.written, 0, '第二次一个都不写');
    assert.equal(second.skipped, 2, '两份都判成「没事可做」');
    assert.equal(await readFile(join(root, 'a', '_meta.json'), 'utf8'), first, 'a 逐字不变');
    assert.equal(await readFile(join(root, 'b', '_meta.json'), 'utf8'), firstB, 'b 逐字不变');
  } finally {
    await cleanup();
  }
});

/* ------------- ④ 一条失败不影响其余 ------------- */

test('K176 只读目录：计一次跳过、其余照常迁移、日志里只有跳过码没有路径', async () => {
  const { root, summary, cleanup, warnings } = await runMigration({
    locked: { source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'locked', version: '1.0.0', name: 'locked', installedAt: ISO },
    free: { source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'free', version: '1.0.0', name: 'free', installedAt: ISO },
  });
  const lockedDir = join(root, 'locked');
  try {
    // 先让 locked 真的不可写，再跑一次新迁移（改回旧形状，好让这次仍有活干）。
    await chmod(lockedDir, 0o500);
    const rerun = await migrateInstalledMeta({ skillsRoot: root, logger: { warn: (entry) => warnings.push(entry) }, now: () => NOW });
    assert.equal(rerun.failed, 0, '不可写不算失败（是「跳过」）');
    assert.equal(typeof rerun.skips, 'object', '跳过原因有账');
    // 上面那次两份都已是新形状，所以今回 skipped；重新造一份旧形状来单独验只读分支：
    await chmod(lockedDir, 0o700);
    await writeFile(join(lockedDir, '_meta.json'), `${JSON.stringify({
      source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'locked', version: '1.0.0', name: 'locked', installedAt: ISO,
    }, null, 2)}\n`);
    await chmod(lockedDir, 0o500);
    const third = await migrateInstalledMeta({ skillsRoot: root, logger: { warn: (entry) => warnings.push(entry) }, now: () => NOW });
    assert.equal(third.written, 0, '只读那份写不了');
    assert.equal(third.skipped >= 1, true, '至少被跳过一次');
    const text = await readFile(join(lockedDir, '_meta.json'), 'utf8');
    assert.equal(JSON.parse(text).schemaVersion, undefined, '只读文件仍是旧形状（没被硬写）');
    for (const entry of warnings) {
      assert.equal(entry.route, 'migrate', '日志带 route');
      assert.equal(typeof entry.code, 'string', '日志里是跳过码');
      assert.equal(JSON.stringify(entry).includes('/'), false, `日志里不带路径：${JSON.stringify(entry)}`);
    }
  } finally {
    await chmod(lockedDir, 0o700);
    await cleanup();
  }
});

test('K176 台账有记录但目录不存在 ⇒ 静默跳过，且不改台账', async () => {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const store = createStore({ dshHome: dir, skillsRoot, now: () => NOW });
  await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
  const ledgerBefore = JSON.stringify({
    version: 1,
    installs: [{
      source: 'skillhub', publisherId: 'user_7e37093e', ownerHandle: 'indiv-ztqing', slug: 'gone',
      name: 'gone', version: '1.0.0', installedAt: 1795774822000,
    }],
  });
  await writeFile(join(dir, 'dsh-skill-panel', 'installed.json'), ledgerBefore, 'utf8');
  const warnings = [];
  try {
    const summary = await migrateInstalledMeta({
      skillsRoot, store, logger: { warn: (entry) => warnings.push(entry) }, now: () => NOW,
    });
    assert.equal(summary.scanned, 1, '看过那条记录');
    assert.equal(summary.written, 0, '没写任何东西');
    assert.equal(summary.failed, 0, '缺失目录不算失败');
    assert.deepEqual(warnings.filter((entry) => entry.code === 'E_MIGRATE_SKIP'), [], '缺失目录连跳过日志都不打（安静）');
    const after = JSON.parse(await readFile(join(dir, 'dsh-skill-panel', 'installed.json'), 'utf8'));
    assert.equal(after.installs.length, 1, '台账那条记录仍在（删记录是 delete 路由的事）');
    assert.equal(after.installs[0].name, 'gone', '一个字节没动');
    assert.equal(after.version, 2, '只有台账自身的 version 抬到 2');
  } finally {
    await cleanup();
  }
});

test('K176 台账 version 抬到 2：只抬标记、不动记录内容', async () => {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(join(skillsRoot, 'dev-god'), { recursive: true });
  await writeFile(join(skillsRoot, 'dev-god', 'SKILL.md'), '---\nname: dev-god\ndescription: F.\n---\n');
  const storeDir = join(dir, 'dsh-skill-panel');
  await mkdir(storeDir, { recursive: true });
  const record = {
    source: 'faketest', publisherId: '', ownerHandle: 'ake', slug: 'dev-god',
    name: 'dev-god', version: '1.0.0', installedAt: 1795774822000, files: 2, bytes: 40,
  };
  await writeFile(join(storeDir, 'installed.json'), JSON.stringify({ version: 1, installs: [record] }), 'utf8');
  const store = createStore({ dshHome: dir, skillsRoot, now: () => NOW });
  try {
    await migrateInstalledMeta({ skillsRoot, store, logger: { warn: () => {} }, now: () => NOW });
    const after = JSON.parse(await readFile(join(storeDir, 'installed.json'), 'utf8'));
    assert.equal(after.version, 2, '台账 version 抬到 2');
    // 记录的事实一个不变（多出来的只有 `deserializeStore` 规范化时补的空串字段，
    // 那是读侧一直有的行为，不是这次迁移写的）。
    for (const [key, value] of Object.entries(record)) {
      assert.deepEqual(after.installs[0][key], value, `记录字段 ${key} 原值`);
    }
    const extra = Object.keys(after.installs[0]).filter((key) => !Object.hasOwn(record, key));
    assert.deepEqual(extra.sort(), ['commit', 'dirName', 'fromPath', 'ref', 'repo'], '只多了规范化补的空串字段');
    for (const key of extra) assert.equal(after.installs[0][key], '', `补的 ${key} 是空串`);
    // 再跑一次：应当毫无动静（连 mtime 都不碰的那一半由「写法是原子写且提前返回」保证）
    const summary = await migrateInstalledMeta({ skillsRoot, store, logger: { warn: () => {} }, now: () => NOW });
    assert.equal(summary.written, 0, '第二轮无写入');
  } finally {
    await cleanup();
  }
});

test('K176 迁移顺手把文件里的 handle 同步进台账（只填空，不反向覆盖）', async () => {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  // 文件是 A 态：handle 还在 `ownerId` 槽里；台账记录两个字段都空（R7 写的）。
  await putMeta(skillsRoot, 'dev-docs-standards', {
    source: 'skillhub', ownerId: 'indiv-ztqing', slug: 'dev-docs-standards',
    version: '1.2.0', name: 'dev-docs-standards', installedAt: ISO,
  });
  const storeDir = join(dir, 'dsh-skill-panel');
  await mkdir(storeDir, { recursive: true });
  await writeFile(join(storeDir, 'installed.json'), JSON.stringify({
    version: 1,
    installs: [
      { source: '', slug: 'dev-docs-standards', name: 'dev-docs-standards', version: '1.2.0', installedAt: ISO },
      { source: 'skillhub', publisherId: 'user_keep', ownerHandle: 'keep-me', slug: 'other', name: 'other', version: '1.0.0', installedAt: 1795774822000 },
    ],
  }, null, 2), 'utf8');
  const store = createStore({ dshHome: dir, skillsRoot, now: () => NOW });
  try {
    await migrateInstalledMeta({ skillsRoot, store, logger: { warn: () => {} }, now: () => NOW });
    const ledger = JSON.parse(await readFile(join(storeDir, 'installed.json'), 'utf8'));
    const synced = ledger.installs.find((entry) => entry.name === 'dev-docs-standards');
    assert.equal(synced.ownerHandle, 'indiv-ztqing', 'handle 从文件补进台账（回写靠它认目标）');
    assert.equal(synced.publisherId, '', '文件里 id 还空着 ⇒ 台账也留空（迁移不补身份）');
    assert.equal(synced.source, 'skillhub', '空 source 也一并补上');
    const untouched = ledger.installs.find((entry) => entry.name === 'other');
    assert.equal(untouched.publisherId, 'user_keep', '已有的值不被覆盖');
    assert.equal(untouched.ownerHandle, 'keep-me', '已有的 handle 不被覆盖');
  } finally {
    await cleanup();
  }
});
