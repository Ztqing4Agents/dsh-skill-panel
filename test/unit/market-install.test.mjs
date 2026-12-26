/**
 * `lib/market/install.js` + `lib/market/store.js` — the install pipeline, end to end.
 *
 * Contract: docs/contracts/market-install.md §3.7.4 (the fourteen stages and the "no half a
 * skill" predicate) and docs/contracts/market.md §7.4 (`_meta.json` shape); case id K34.
 *
 * Every case runs against a throwaway `dshHome` and `skillsRoot` under `os.tmpdir()`.
 * Nothing in this file may touch `~/.dsh/skills`: a test that writes there would
 * corrupt the machine it runs on, and the whole point of the temp roots is that the
 * pipeline cannot tell the difference.
 *
 * The upstream is a fake adapter, not a mock of `fetch`: the adapter contract (§7.1)
 * says a source never touches the network itself, so injecting one is exactly what the
 * production wiring does.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readLedger } from '../../lib/ledger.js';
import { OWN_KEYS, ledgerOf, metaOf } from '../helpers/meta.mjs';
import { MAX_CONCURRENT_INSTALLS, createInstaller, INSTALL_BUDGET_MS } from '../../lib/market/install.js';
import { createStore, deserializeStore, storeFile } from '../../lib/market/store.js';
import { tempDir } from '../helpers/tree.mjs';

/** The source id every fake adapter answers to. */
const SOURCE = 'faketest';

/** A `SKILL.md` declaring the given name. */
function skillText(name, extra = '') {
  return `---\nname: ${name}\ndescription: A fixture package.\n---\n\n# ${name}\n\n${extra}`;
}

/**
 * A deferred promise, for holding one install inside `fetchFile`.
 * @returns {{promise: Promise<void>, resolve: Function}} the handle.
 */
function deferred() {
  let resolve;
  const promise = new Promise((settle) => { resolve = settle; });
  return { promise, resolve };
}

/**
 * Wait until a predicate holds, or fail after a bounded number of turns.
 *
 * The concurrency cases need "both installs are inside the gate" before the third
 * call is meaningful; a fixed sleep is a coin flip under a parallel test runner.
 * @param {() => boolean} predicate - condition to reach.
 * @param {string} hint - what we were waiting for.
 * @returns {Promise<void>} resolves once it holds.
 */
async function waitFor(predicate, hint) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${hint}`);
}

/**
 * Build a fake source adapter around one package.
 *
 * @param {{files?: Record<string, string>, meta?: object|null, metaBytes?: string,
 *   version?: string, fail?: {at: 'plan'|'fetch', code: string, path?: string},
 *   gate?: Promise<void>}} [options] - package shape and injected failures.
 * @returns {object} the adapter, with a `calls` log of every fetched path.
 */
function fakeSource(options = {}) {
  const files = options.files ?? { 'SKILL.md': skillText('dev-god') };
  const calls = [];
  const meta = options.meta === undefined ? null : options.meta;
  const metaBytes = options.metaBytes === undefined ? undefined : options.metaBytes;
  return {
    id: SOURCE,
    labelKey: `market.source.${SOURCE}`,
    caps: { search: false, paged: false, categories: false, package: 'files' },
    calls,
    /**
     * Return the package manifest.
     * @returns {Promise<object>} SourcePlan.
     */
    async plan() {
      if (options.fail?.at === 'plan') {
        throw Object.assign(new Error('upstream said no'), { code: options.fail.code });
      }
      const plan = {
        version: options.version ?? '1.0.0',
        // U29：稳定 id 只由 `plan()` 给（写路径不读浏览器送的身份）。缺省 ⇒ 空串 = C 态
        // （上游没给 `namespace`），落盘时 `publisherId` 写空串、判等靠 handle。
        publisherId: options.publisherId ?? '',
        files: Object.keys(files).map((path) => ({ path, size: Buffer.byteLength(files[path]) })),
        meta,
      };
      if (metaBytes !== undefined) plan.metaBytes = Buffer.from(metaBytes, 'utf8');
      return plan;
    },
    /**
     * Serve one file of the package, logging the request.
     * @param {object} plan - manifest.
     * @param {string} path - package path.
     * @returns {Promise<Buffer>} the bytes.
     */
    async fetchFile(plan, path) {
      calls.push(path);
      if (options.gate !== undefined) await options.gate;
      if (options.fail?.at === 'fetch' && (options.fail.path === undefined || options.fail.path === path)) {
        throw Object.assign(new Error('connection reset'), { code: options.fail.code });
      }
      if (files[path] === undefined) throw Object.assign(new Error(`no ${path}`), { code: 'E_SOURCE_BAD_RESPONSE' });
      return Buffer.from(files[path], 'utf8');
    },
  };
}

/**
 * Build a temp DSH home, its skills root, the store and an installer.
 * @param {object} source - the fake adapter.
 * @param {{now?: () => number, store?: object}} [options] - clock and ledger overrides.
 * @returns {Promise<{dshHome: string, skillsRoot: string, store: object, install: Function,
 *   cleanup: () => Promise<void>}>} the rig.
 */
async function rig(source, options = {}) {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const now = options.now ?? (() => AT);
  const store = options.store ?? createStore({ dshHome: dir, skillsRoot, now });
  // A holder, not a bound reference: an update test installs 1.0.0 from one package and
  // then hands the same source id a different package (2.0.0), which is exactly what the
  // market does between two versions of one skill.
  const holder = { source };
  const installer = createInstaller({
    skillsRoot,
    io: {},
    sourceById: (id) => (id === SOURCE ? holder.source : undefined),
    store,
    now,
  });
  return {
    dshHome: dir,
    skillsRoot,
    store,
    install: installer.install,
    update: installer.update,
    /** Point the source id at another package (the next version). */
    useSource: (next) => { holder.source = next; },
    cleanup,
  };
}

/** The ref every case installs. */
const REF = { sourceId: SOURCE, owner: 'ake', slug: 'dev-god', version: '1.0.0' };

/**
 * The clock every case injects, in epoch milliseconds - `installedAt` is written as a number
 * now (the same shape as upstream's `publishedAt`), so the expectation is the number itself.
 */
const AT = Date.parse('2026-11-09T06:00:00.000Z');

/**
 * Names under a directory, sorted; missing directories answer `[]`.
 * @param {string} dir - directory.
 * @returns {Promise<string[]>} entry names.
 */
async function entriesOf(dir) {
  try {
    return (await readdir(dir)).sort();
  } catch {
    return [];
  }
}

/**
 * The staging directories an install may leave behind.
 * @param {string} dir - skills root.
 * @returns {Promise<string[]>} leftovers (must always be empty).
 */
async function stagingLeftovers(dir) {
  return (await entriesOf(dir)).filter((entry) => entry.startsWith('.skc-install-'));
}

/**
 * Every dot-prefixed working directory an install or an update may leave behind.
 * @param {string} dir - skills root.
 * @returns {Promise<string[]>} leftovers (must be empty after both success and failure).
 */
async function workLeftovers(dir) {
  return (await entriesOf(dir)).filter((entry) => entry.startsWith('.skc-install-')
    || entry.startsWith('.skc-update-') || entry.startsWith('.skc-backup-'));
}

test('K34 成功路径：SKILL.md + _meta.json（我们的七个键平铺）+ 台账，且台账被 lib/ledger.js 读出', async () => {
  const source = fakeSource({
    files: {
      'SKILL.md': skillText('dev-god'),
      'scripts/run.md': '# run\n',
      'docs/guide.md': '# guide\n',
    },
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    assert.equal(result.name, 'dev-god', '落盘名取包内声明名');
    assert.equal(result.path, join(card.skillsRoot, 'dev-god'), '落点是 skillsRoot/<name>');
    assert.equal(result.version, '1.0.0', '版本回传给调用方');
    assert.equal(result.source, SOURCE, '来源回传');
    assert.equal(result.owner, 'ake', 'owner 回传');
    assert.equal(result.slug, 'dev-god', 'slug 回传');
    assert.equal(result.files, 4, '三个包内文件 + 一个 _meta.json');
    assert.equal(result.bytes, Buffer.byteLength(skillText('dev-god')) + Buffer.byteLength('# run\n') + Buffer.byteLength('# guide\n'),
      'bytes 只算包内文件');

    assert.equal(await readFile(join(result.path, 'SKILL.md'), 'utf8'), skillText('dev-god'), 'SKILL.md 逐字节落盘');
    assert.equal(await readFile(join(result.path, 'scripts', 'run.md'), 'utf8'), '# run\n', '子目录文件也落盘（父目录自动建）');
    assert.equal((await stat(join(result.path, 'scripts'))).isDirectory(), true, '父目录真的是目录');

    // `_meta.json` 只有一层：我们的七个键就写在顶层。这个夹具的包不带 `_meta.json`，
    // 所以顶层键**恰好**是这七个——这是「只写七个键」最硬的读数。
    const meta = await metaOf(result.path);
    assert.deepEqual(Object.keys(meta).sort(), [...OWN_KEYS].sort(), '顶层键恰好是我们那七个（一层平铺）');
    const own = await ledgerOf(result.path);
    assert.equal(own.source, SOURCE, 'source 是来源 id（scan 的 R6）');
    // `ownerHandle` 是装载那一刻的 handle，`publisherId` 是稳定 id（假 plan 没给 ⇒ ''）。
    // 两个键恒写：缺 id 是「未知」，不是「没有发布者」。
    assert.equal(own.ownerHandle, 'ake', 'ownerHandle 记当前 handle（scan 的 R7 靠它过闸）');
    assert.equal(own.publisherId, '', 'publisherId 是空串（C 态：假 plan 没给 namespace）');
    assert.equal(typeof own.publisherId, 'string', 'publisherId 恒是字符串，不写 undefined');
    assert.equal(own.slug, 'dev-god', 'slug 非空');
    assert.equal(own.version, '1.0.0', 'version 是解析出的版本');
    assert.equal(own.name, 'dev-god', 'name 与目录名一致（回读会断言）');
    assert.equal(own.installedAt, AT, 'installedAt 是注入时钟的毫秒数（与上游 publishedAt 同形）');
    assert.equal(typeof own.installedAt, 'number', 'installedAt 是数字，不是 ISO 串');
    assert.deepEqual(Object.keys(own).sort(), [...OWN_KEYS].sort(), '读侧也是同样的七个键（不多不少）');

    const ledger = await card.store.read();
    assert.equal(ledger.readable, true, '台账可读');
    assert.equal(ledger.doc.installs.length, 1, '台账一条记录');
    assert.deepEqual(
      { ...ledger.doc.installs[0], installedAt: undefined },
      {
        source: SOURCE,
        publisherId: '',
        ownerHandle: 'ake',
        slug: 'dev-god',
        name: 'dev-god',
        version: '1.0.0',
        files: 4,
        bytes: result.bytes,
        // U20 的白名单多了两个字段（`lib/local/**` 记录「从哪个本机目录来的」用）；
        // U21 又多了三个 git 字段（`github:o/r#path:` 形态记来源）。市场装没有这些事实，
        // 一律归一成空串而不是缺字段（decisions.md 附录 S-7）。
        dirName: '',
        fromPath: '',
        repo: '',
        ref: '',
        commit: '',
        installedAt: undefined,
      },
      '台账记录形状与 §3.7.4 一致',
    );

    const facts = await readLedger(card.dshHome, card.skillsRoot);
    assert.equal(facts.sources.includes('own-record'), true, `lib/ledger.js 认得这份台账（实际 ${facts.sources.join(',')}）`);
    assert.equal(facts.entries.has('dev-god'), true, 'own-record 读出了技能名（因此 classify 判 R5）');
    assert.deepEqual(facts.diagnostics, [], '台账没有降级诊断');
    assert.deepEqual(await stagingLeftovers(card.skillsRoot), [], '落位成功后没有临时目录');
  } finally {
    await card.cleanup();
  }
});

test('K34 同名已存在：409 E_ALREADY_INSTALLED，带 data.path 与 data.existing', async () => {
  const source = fakeSource();
  const card = await rig(source);
  try {
    await card.install(REF);
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_ALREADY_INSTALLED', '第二次安装报 E_ALREADY_INSTALLED');
      assert.equal(error.detail.path, join(card.skillsRoot, 'dev-god'), 'data.path 指出已装在哪');
      assert.deepEqual(error.detail.existing, { name: 'dev-god', version: '1.0.0' }, 'data.existing 报出版本');
      return true;
    });
    assert.equal(source.calls.filter((path) => path === 'SKILL.md').length, 2, '冲突判定只花了 1 次 SKILL.md 请求（第二次安装一次）');
    assert.equal(source.calls.includes('scripts/run.md'), false, '冲突时不下载其余文件');
  } finally {
    await card.cleanup();
  }
});

test('K34 同名目录若由别的工具写（无 _meta.json）：existing.version 是 null，不是请求里的版本', async () => {
  const source = fakeSource();
  const card = await rig(source);
  try {
    await mkdir(join(card.skillsRoot, 'dev-god'), { recursive: true });
    await writeFile(join(card.skillsRoot, 'dev-god', 'SKILL.md'), skillText('dev-god'));
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_ALREADY_INSTALLED', '目录已存在即拒绝');
      assert.equal(error.detail.existing.version, null, '读不到别人目录的版本就报 null');
      return true;
    });
  } finally {
    await card.cleanup();
  }
});

test('K34 同名目标是文件或软链也拒绝（目录 / 文件 / 软链一视同仁）', async () => {
  const source = fakeSource();
  const card = await rig(source);
  try {
    await writeFile(join(card.skillsRoot, 'dev-god'), 'not a directory');
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_ALREADY_INSTALLED', '同名文件同样算「已存在」');
      return true;
    });
  } finally {
    await card.cleanup();
  }
});

test('K34 非法声明名：422 E_SKILL_NAME_INVALID，只取 1 个文件，skillsRoot 条目集合不变', async () => {
  for (const declared of ['Design', 'Bad_Name', 'a--b', '']) {
    const source = fakeSource({
      files: {
        'SKILL.md': declared === '' ? 'no frontmatter at all\n' : skillText(declared),
        'scripts/run.md': '# run\n',
        'README.md': '# readme\n',
      },
    });
    const card = await rig(source);
    try {
      const before = await entriesOf(card.skillsRoot);
      await assert.rejects(() => card.install(REF), (error) => {
        assert.equal(error.code, 'E_SKILL_NAME_INVALID', `声明名 ${JSON.stringify(declared)} 应 422`);
        assert.equal(error.detail.declaredName, declared, 'data.declaredName 回显原文（不改名）');
        return true;
      });
      assert.deepEqual(source.calls, ['SKILL.md'], '判名阶段只花了 1 次文件请求（不下载整包）');
      assert.deepEqual(await entriesOf(card.skillsRoot), before, 'skillsRoot 条目集合逐条相同');
      assert.deepEqual(await stagingLeftovers(card.skillsRoot), [], '没有留下 .skc-install-*');
      assert.deepEqual(await card.store.read(), { doc: { version: 2, installs: [] }, readable: false }, '台账没有写');
    } finally {
      await card.cleanup();
    }
  }
});

test('K34 上游失败：plan 阶段原样上抛 502/503/504；取文件阶段按 §8.6 归一', async () => {
  // §3.7.4 I2 说 plan 阶段「502/503/504 透传」；§8.6 说「单文件下载阶段把 503/502 归一成
  // E_DOWNLOAD_FAILED」，而超时不在归一之列（120s 预算与 30s 单文件各报各的）。
  const expected = [
    { at: 'plan', code: 'E_SOURCE_UNAVAILABLE', expect: 'E_SOURCE_UNAVAILABLE' },
    { at: 'plan', code: 'E_SOURCE_TIMEOUT', expect: 'E_SOURCE_TIMEOUT' },
    { at: 'plan', code: 'E_SOURCE_BAD_RESPONSE', expect: 'E_SOURCE_BAD_RESPONSE' },
    { at: 'fetch', code: 'E_SOURCE_UNAVAILABLE', expect: 'E_DOWNLOAD_FAILED' },
    { at: 'fetch', code: 'E_SOURCE_BAD_RESPONSE', expect: 'E_DOWNLOAD_FAILED' },
    { at: 'fetch', code: 'E_SOURCE_TIMEOUT', expect: 'E_SOURCE_TIMEOUT' },
  ];
  for (const { at, code, expect } of expected) {
    const source = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'a.md': 'a' }, fail: { at, code } });
    const card = await rig(source);
    try {
      const before = await entriesOf(card.skillsRoot);
      await assert.rejects(() => card.install(REF), (error) => {
        assert.equal(error.code, expect, `${code}@${at} 应报 ${expect}`);
        return true;
      });
      assert.deepEqual(await entriesOf(card.skillsRoot), before, `${code}@${at}：目录集合逐条相同`);
      assert.deepEqual(await stagingLeftovers(card.skillsRoot), [], `${code}@${at}：没有留下 .skc-install-*`);
      assert.equal(existsSync(storeFile(card.dshHome)), false, `${code}@${at}：台账文件不存在（没写）`);
      assert.deepEqual(await card.store.read(), { doc: { version: 2, installs: [] }, readable: false }, '读出来仍是空台账');
    } finally {
      await card.cleanup();
    }
  }
});

test('K34 取单文件时的上游失败归一成 502 E_DOWNLOAD_FAILED（不是 503）', async () => {
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), 'scripts/run.md': '# run\n' },
    fail: { at: 'fetch', code: 'E_SOURCE_UNAVAILABLE', path: 'scripts/run.md' },
  });
  const card = await rig(source);
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_DOWNLOAD_FAILED', '安装中取文件失败是 E_DOWNLOAD_FAILED（§8.6）');
      assert.equal(error.detail.path, 'scripts/run.md', 'data.path 指出是哪个文件');
      return true;
    });
    assert.deepEqual(await stagingLeftovers(card.skillsRoot), [], '临时目录被删掉');
    assert.deepEqual(await entriesOf(card.skillsRoot), [], 'skillsRoot 为空');
  } finally {
    await card.cleanup();
  }
});

test('K34 并发同名：第二次 429 E_INSTALL_BUSY，且只落一份', async () => {
  const gate = deferred();
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), 'scripts/run.md': '# run\n' },
    gate: gate.promise,
  });
  const card = await rig(source);
  try {
    const first = card.install(REF);
    // 等第一个安装走到 fetchFile 并停住（此时锁已经拿到）。
    await waitFor(() => source.calls.includes('SKILL.md'), 'the first install to reach fetchFile');
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_INSTALL_BUSY', '同一目标的第二个安装报 429');
      return true;
    });
    gate.resolve();
    const result = await first;
    assert.equal(result.name, 'dev-god', '第一个安装照常完成');
    assert.deepEqual(await entriesOf(card.skillsRoot), ['dev-god'], '只落了一份目录');
    const ledger = await card.store.read();
    assert.equal(ledger.doc.installs.length, 1, '台账只有一条');
  } finally {
    gate.resolve();
    await card.cleanup();
  }
});

test('K34 全局并发上限 2：第三个不同目标的安装 429', async () => {
  assert.equal(MAX_CONCURRENT_INSTALLS, 2, '全局同时最多两个安装（§3.7.2）');
  const gate = deferred();
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), 'scripts/run.md': '# run\n' },
    gate: gate.promise,
  });
  const card = await rig(source);
  try {
    // 两个后台安装都可能各自失败（第二个会撞同名），所以一创建就挂上 catch，
    // 免得测试跑完时留下未处理的 rejection。
    const first = card.install(REF).catch((error) => error);
    const second = card.install({ ...REF, slug: 'other', version: '1.0.0' }).catch((error) => error);
    // 两个安装都必须在闸里（fetchFile 已调用），第三个才有确定的结果。
    await waitFor(
      () => source.calls.filter((path) => path === 'SKILL.md').length >= 2,
      'both installs to reach fetchFile',
    );
    // 同一个包声明同一个名字，所以第二个会撞同名；这里只关心第三个被并发闸挡下。
    await assert.rejects(
      () => card.install({ ...REF, owner: 'second', slug: 'third' }),
      (error) => {
        assert.equal(error.code, 'E_INSTALL_BUSY', '第三个安装报 429');
        return true;
      },
    );
    gate.resolve();
    await first;
    await second;
  } finally {
    gate.resolve();
    await card.cleanup();
  }
});

test('K34 安装预算 120s：预算耗尽报 504 E_SOURCE_TIMEOUT', async () => {
  assert.equal(INSTALL_BUDGET_MS, 120000, '整包预算 120 秒（§3.7.2）');
  let tick = 0;
  const source = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'a.md': 'a' } });
  const card = await rig(source, { now: () => (tick++ === 0 ? 0 : 200000) });
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_SOURCE_TIMEOUT', '预算耗尽报 E_SOURCE_TIMEOUT');
      return true;
    });
    assert.deepEqual(await entriesOf(card.skillsRoot), [], '预算耗尽后没落盘');
  } finally {
    await card.cleanup();
  }
});

test('K34 包内 _meta.json：上游键一个不改，我们只补自己的七个键，目录里只有清单文件 + 一份 `_meta.json`', async () => {
  // 上游的 `_meta.json`（ClawHub CLI 形状）：数值 `ownerId` 与 `publishedAt` 与我们自己的
  // 语义撞车，所以顶层一律只读、我们的账搬进 `_skc`；也不再另存 `_meta.upstream.json`。
  const upstreamMeta = { ownerId: 820028, publishedAt: 1795886930890, slug: 'dev-god', version: '1.0.0' };
  const source = fakeSource({
    files: {
      'SKILL.md': skillText('dev-god'),
      '_meta.json': `${JSON.stringify(upstreamMeta, null, 2)}\n`,
    },
    meta: upstreamMeta,
    metaBytes: `${JSON.stringify(upstreamMeta, null, 2)}\n`,
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    // ① 上游独有的两个键逐字原值仍在（数值 id 仍是数值、时间戳仍是数字）。
    assert.equal(meta.ownerId, upstreamMeta.ownerId, '上游 `ownerId` 逐字保留（仍是数值 820028）');
    assert.equal(meta.publishedAt, upstreamMeta.publishedAt, '上游 `publishedAt` 逐字保留');
    // ② `slug` / `version` 两层都有：以本机实际装的为准（同一层，我们的键后写）。
    assert.equal(meta.slug, 'dev-god', 'slug 取本机这次装的技能');
    assert.equal(meta.version, '1.0.0', 'version 取本机这次装的版本');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(upstreamMeta), ...OWN_KEYS])].sort(),
      '顶层键 = 包的键 ∪ 我们的七个键（重叠的 slug/version 只占一个位置）');
    const own = await ledgerOf(result.path);
    assert.equal(own.source, SOURCE, 'source 是来源 id');
    assert.equal(own.ownerHandle, 'ake', 'ownerHandle 是当前的 handle');
    assert.equal(own.publisherId, '', 'publisherId 是 C 态空串（假 plan 没给稳定 id）');
    // ③ 目录里只有清单文件 + 一份 `_meta.json`：不再生成 `_meta.upstream.json`。
    const onDisk = (await entriesOf(result.path)).sort();
    assert.deepEqual(onDisk, ['SKILL.md', '_meta.json'], '磁盘上两个路径（清单里的 _meta.json 被就地补齐，不是另存）');
    assert.equal(existsSync(join(result.path, '_meta.upstream.json')), false, '没有 _meta.upstream.json');
    assert.equal(result.files, onDisk.length, 'files = 落盘路径数，与磁盘条目逐条对得上');
    assert.equal(result.files, 2, 'files = 2（SKILL.md + _meta.json）');
    assert.equal(
      result.bytes,
      Buffer.byteLength(skillText('dev-god')) + Buffer.byteLength(`${JSON.stringify(upstreamMeta, null, 2)}\n`),
      'bytes 仍是包内文件字节合计（我们补的七个键不计入包体）',
    );
  } finally {
    await card.cleanup();
  }
});

test('K34 包声明的版本与请求版本不符：422 E_PACKAGE_INVALID', async () => {
  const source = fakeSource({ meta: { version: '9.9.9' }, version: '1.0.0' });
  const card = await rig(source);
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_PACKAGE_INVALID', '版本不符是包不合规');
      return true;
    });
    assert.deepEqual(await entriesOf(card.skillsRoot), [], '没有落盘');
  } finally {
    await card.cleanup();
  }
});

test('K34 清单里出现包外路径：422 E_PACKAGE_INVALID，且不会去请求那个路径', async () => {
  const source = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), '../escape.md': 'x' } });
  const card = await rig(source);
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_PACKAGE_INVALID', '越界路径整包拒绝');
      return true;
    });
    assert.equal(source.calls.includes('../escape.md'), false, '越界路径从未被请求');
    assert.deepEqual(await entriesOf(card.skillsRoot), [], '包外没有写出任何东西');
    assert.equal(existsSync(join(card.dshHome, 'escape.md')), false, '包外目录里也没有多出文件');
  } finally {
    await card.cleanup();
  }
});

test('K34 清单为空或返回非数组：422 E_PACKAGE_INVALID', async () => {
  for (const plan of [{ files: [] }, { files: 'nope' }, {}]) {
    const source = fakeSource();
    source.plan = async () => ({ version: '1.0.0', meta: null, ...plan });
    const card = await rig(source);
    try {
      await assert.rejects(() => card.install(REF), (error) => {
        assert.equal(error.code, 'E_PACKAGE_INVALID', '空清单 / 非数组一律拒绝');
        return true;
      });
      assert.deepEqual(await entriesOf(card.skillsRoot), [], '没有落盘');
    } finally {
      await card.cleanup();
    }
  }
});

test('K34 台账写失败：目录保留（唯一允许「目录在、台账不在」的窗口），报 500 E_INSTALL_IO', async () => {
  const source = fakeSource();
  const failingStore = {
    append: async () => { throw new Error('disk full'); },
    installed: async () => ({ items: {}, readable: false }),
    read: async () => ({ doc: { version: 2, installs: [] }, readable: false }),
  };
  const card = await rig(source, { store: failingStore });
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_INSTALL_IO', '台账写失败报 E_INSTALL_IO');
      assert.equal(error.message.includes('landed'), true, 'message 说明技能已落位');
      assert.equal(error.detail.name, 'dev-god', 'data.name 说明落的是哪一个');
      return true;
    });
    assert.equal(existsSync(join(card.skillsRoot, 'dev-god', 'SKILL.md')), true, '目录按约定保留（不产生坏数据）');
    assert.deepEqual(await stagingLeftovers(card.skillsRoot), [], '临时目录仍被清掉');
  } finally {
    await card.cleanup();
  }
});

test('K34 未知来源：400 E_BAD_QUERY（安装器自己判，不靠路由）', async () => {
  const card = await rig(fakeSource());
  try {
    await assert.rejects(
      () => card.install({ ...REF, sourceId: 'nope' }),
      (error) => {
        assert.equal(error.code, 'E_BAD_QUERY', '未注册的源报 E_BAD_QUERY');
        return true;
      },
    );
  } finally {
    await card.cleanup();
  }
});

test('K34 同一次安装不会把同一路径写两遍（清单去重由写入层兜底）', async () => {
  const source = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'dup.md': 'a' } });
  const originalPlan = source.plan;
  source.plan = async () => {
    const plan = await originalPlan();
    plan.files.push({ path: 'dup.md', size: 1 });
    return plan;
  };
  const card = await rig(source);
  try {
    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_PACKAGE_INVALID', '同一路径出现两次 ⇒ 包不合规');
      return true;
    });
    assert.deepEqual(await entriesOf(card.skillsRoot), [], '失败后目录不残留');
  } finally {
    await card.cleanup();
  }
});

test('K34 _meta.json 的目录权限是 0755、文件 0644（不保留包内可执行位）', async () => {
  const source = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'run.sh': '#!/bin/sh\necho hi\n' } });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const fileMode = (await lstat(join(result.path, 'run.sh'))).mode & 0o777;
    assert.equal(fileMode, 0o644, '文件一律 0644（可执行位不保留）');
    const dirMode = (await lstat(result.path)).mode & 0o777;
    assert.equal(dirMode & 0o111, 0o111, '目录带执行位（0755 语义，受 umask 影响只看 x 位）');
  } finally {
    await card.cleanup();
  }
});

test('K34 安装失败的清理是可重复的：连续失败三次后目录仍然是空的', async () => {
  const source = fakeSource({ fail: { at: 'fetch', code: 'E_SOURCE_TIMEOUT' } });
  const card = await rig(source);
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await assert.rejects(() => card.install(REF));
    }
    assert.deepEqual(await entriesOf(card.skillsRoot), [], 'skillsRoot 仍为空');
    assert.equal(existsSync(storeFile(card.dshHome)), false, '台账仍未创建');
  } finally {
    await card.cleanup();
  }
});

/* ------------------- K123/K124 · 覆盖安装：成功、启用状态往返、四条回滚 ------------------- */

/** The 2.0.0 package every update test installs over 1.0.0. */
const UPDATE_REF = { sourceId: SOURCE, owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god' };

/**
 * Install 1.0.0 and point the source at 2.0.0, the way the market moves between releases.
 * @param {object} card - the rig.
 * @param {object} next - the 2.0.0 package.
 * @returns {Promise<string>} the installed directory.
 */
async function installThenStage(card, next) {
  await card.install(REF);
  card.useSource(next);
  return join(card.skillsRoot, 'dev-god');
}

test('K123 更新成功：全量文件 + _meta.json version=to + 台账一次 + 无任何点开头残留', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'scripts/old.md': 'old\n' } });
  const v2 = fakeSource({
    version: '2.0.0',
    files: { 'SKILL.md': skillText('dev-god', 'v2 body'), 'scripts/new.md': '# new\n' },
  });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    const result = await card.update(UPDATE_REF, target);
    assert.equal(result.name, 'dev-god', '名字不变（包内声明名逐字相等才允许更新）');
    assert.equal(result.path, target, '落点就是原目录');
    assert.equal(result.version, '2.0.0', '版本是目标版本');
    assert.equal(result.from, '1.0.0', 'from 读出更新前的版本');
    assert.equal(result.files, 3, '两个包内文件 + 一个 _meta.json');
    assert.equal(result.bytes, Buffer.byteLength(skillText('dev-god', 'v2 body')) + Buffer.byteLength('# new\n'),
      'bytes 只算包内文件（口径与 install 逐字相同）');

    const skillAfter = await readFile(join(target, 'SKILL.md'), 'utf8');
    // 新包的字节 + 一行显式的启用状态（U5 把「缺 = 启用」写成 `false`，让状态在文件里可见）。
    assert.equal(
      skillAfter,
      skillText('dev-god', 'v2 body').replace('description: A fixture package.\n', 'description: A fixture package.\ndisable-model-invocation: false\n'),
      'SKILL.md 换成新包的字节（只多一行搬运过来的启用状态）',
    );
    assert.equal(await readFile(join(target, 'scripts', 'new.md'), 'utf8'), '# new\n', '新包的文件都在');
    assert.equal(existsSync(join(target, 'scripts', 'old.md')), false, '旧版本独有的文件不残留（整目录替换，不是覆盖合并）');
    const own = await ledgerOf(target);
    assert.equal(own.version, '2.0.0', '_skc.version 是 to');
    assert.equal(own.source, SOURCE, 'source 不变');
    assert.equal(own.ownerHandle, 'ake', 'ownerHandle 不变');
    assert.equal(own.publisherId, '', 'publisherId 不变（C 态空串）');
    assert.equal(own.slug, 'dev-god', 'slug 不变');
    assert.deepEqual(Object.keys(await metaOf(target)).sort(), [...OWN_KEYS].sort(),
      '顶层仍是我们的七个键（换版本不会多出别的层）');

    const ledger = await card.store.read();
    assert.equal(ledger.doc.installs.length, 1, '台账一条：同名覆盖（append 按 source:owner:slug:name 覆盖，不追加第二条）');
    assert.equal(ledger.doc.installs[0].version, '2.0.0', '覆盖后记的是新版本');
    assert.equal(ledger.doc.installs[0].name, 'dev-god', '记的是被更新的名字');
    assert.equal(ledger.doc.installs[0].ownerHandle, 'ake', 'ownerHandle 不变');
    assert.equal(ledger.doc.installs[0].publisherId, '', 'publisherId 仍是 C 态空串');
    assert.equal(ledger.doc.installs[0].slug, 'dev-god', 'slug 不变');
    assert.deepEqual(await workLeftovers(card.skillsRoot), [], '成功之后既没有 .skc-update-* 也没有 .skc-backup-*');
  } finally {
    await card.cleanup();
  }
});

test('K123 启用状态往返：停用 → 更新 → 仍停用；启用 → 更新 → 仍启用', async () => {
  // 停用方向：用户在这一页关掉了开关，覆盖安装必须把那一行搬到新包上。
  const disabledAtSource = skillText('dev-god').replace(
    'description: A fixture package.\n',
    'description: A fixture package.\ndisable-model-invocation: true\n',
  );
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const v2 = fakeSource({ version: '2.0.0', files: { 'SKILL.md': skillText('dev-god', 'v2') } });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    await writeFile(join(target, 'SKILL.md'), disabledAtSource);
    const result = await card.update(UPDATE_REF, target);
    assert.equal(result.from, '1.0.0', 'from 仍从 _meta.json 读（不是从新包猜）');
    const after = await readFile(join(target, 'SKILL.md'), 'utf8');
    assert.ok(after.includes('v2'), '确实是新包的正文');
    assert.ok(after.includes('disable-model-invocation: true'), '停用状态被搬到新包上');
    assert.equal(
      after.split('\n').filter((line) => line.startsWith('disable-model-invocation')).length,
      1,
      '只有一行（不追加第二行）',
    );
  } finally {
    await card.cleanup();
  }

  // 启用方向：旧版本启用，新包自己写着 true（上游带的）⇒ 更新后必须变成 false。
  const v2Disabled = fakeSource({
    version: '2.0.0',
    files: { 'SKILL.md': disabledAtSource.replace('# dev-god\n', '# dev-god\n\nv2\n') },
  });
  const enabledV1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const other = await rig(enabledV1);
  try {
    const target = await installThenStage(other, v2Disabled);
    await other.update(UPDATE_REF, target);
    const after = await readFile(join(target, 'SKILL.md'), 'utf8');
    assert.ok(after.includes('disable-model-invocation: false'), '启用态覆盖新包里的 true（用户状态优先于上游）');
    assert.equal(after.includes('disable-model-invocation: true'), false, '不再有停用那一行');
  } finally {
    await other.cleanup();
  }
});

test('K123 CRLF 夹具：状态搬运只做字节手术，新包自己的行尾与 BOM 原样', async () => {
  const crlf = (name, extraHeader = '') => `---\r\nname: ${name}\r\ndescription: A fixture package.\r\n${extraHeader}---\r\n\r\n# ${name}\r\n`;
  const v1 = fakeSource({ files: { 'SKILL.md': crlf('dev-god') } });
  const v2 = fakeSource({ version: '2.0.0', files: { 'SKILL.md': crlf('dev-god') } });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    await writeFile(join(target, 'SKILL.md'), crlf('dev-god', 'disable-model-invocation: true\r\n'));
    await card.update(UPDATE_REF, target);
    const text = (await readFile(join(target, 'SKILL.md'))).toString('utf8');
    assert.ok(text.includes('disable-model-invocation: true'), '状态搬过来了');
    assert.equal(/[^\r]\n/.test(text), false, '没有一行被洗成裸 LF（硬约束 7 / K73）');
    assert.equal(text.startsWith('\ufeff'), false, '没有凭空多出 BOM');
  } finally {
    await card.cleanup();
  }

  // 反方向：旧文件是 CRLF、新包是 LF ⇒ 新包仍是 LF（旧文件的行尾不属于新文件）。
  const lfV2 = fakeSource({ version: '2.0.0', files: { 'SKILL.md': skillText('dev-god', 'v2') } });
  const crlfV1 = fakeSource({ files: { 'SKILL.md': crlf('dev-god') } });
  const mixed = await rig(crlfV1);
  try {
    const target = await installThenStage(mixed, lfV2);
    await writeFile(join(target, 'SKILL.md'), crlf('dev-god', 'disable-model-invocation: true\r\n'));
    await mixed.update(UPDATE_REF, target);
    const text = (await readFile(join(target, 'SKILL.md'))).toString('utf8');
    assert.ok(text.includes('disable-model-invocation: true'), '状态搬过来了');
    assert.equal(text.includes('\r'), false, '新包自己的 LF 没有被旧文件的 CRLF 污染');
  } finally {
    await mixed.cleanup();
  }
});

test('K166 护栏：新包声明名合规但不属于本机 ⇒ 422 E_SKILL_NAME_MISMATCH，磁盘与台账零改动', async () => {
  // 漂移场景里最常见的形状：市场地址换了持有者，新包本身完全合规，只是不是这一份。
  // 用 `E_SKILL_NAME_INVALID` 说它会让人去查一个没坏的包，所以这一支有自己的码。
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const v2 = fakeSource({ version: '2.0.0', files: { 'SKILL.md': skillText('other-skill', 'v2 body') } });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    const before = await readFile(join(target, 'SKILL.md'), 'utf8');
    const metaBefore = await readFile(join(target, '_meta.json'), 'utf8');
    const ledgerBefore = JSON.stringify((await card.store.read()).doc);

    await assert.rejects(
      () => card.update(UPDATE_REF, target),
      (error) => {
        assert.equal(error.code, 'E_SKILL_NAME_MISMATCH', '合规但不属于本机 ⇒ 新码 422');
        assert.deepEqual(
          error.detail,
          { declaredName: 'other-skill', name: 'dev-god' },
          'detail 两边都给：包声明了什么、本机目录叫什么（界面要能说出这两件事）',
        );
        return true;
      },
      '更新被拒',
    );

    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), before, 'SKILL.md 逐字节不变（不是「先写后报错」）');
    assert.equal(await readFile(join(target, '_meta.json'), 'utf8'), metaBefore, '_meta.json 逐字节不变（版本仍是 1.0.0）');
    assert.equal(JSON.stringify((await card.store.read()).doc), ledgerBefore, '台账一个字段都没动');
    assert.deepEqual(await workLeftovers(card.skillsRoot), [], '暂存与备份目录都清掉了');

    // 反向：名字**不合文法**仍是 E_SKILL_NAME_INVALID —— 两句话各管一件事，不许互相顶替。
    card.useSource(fakeSource({ version: '2.0.0', files: { 'SKILL.md': skillText('Bad Name', 'v2') } }));
    await assert.rejects(
      () => card.update(UPDATE_REF, target),
      (error) => error.code === 'E_SKILL_NAME_INVALID',
      '不合文法的名字仍报「包坏了」',
    );
    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), before, '第二种拒绝同样是字节零改动');
  } finally {
    await card.cleanup();
  }
});

test('K124 预取阶段失败：旧版本逐字节不变、无残留、台账不变', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god'), 'scripts/keep.md': 'keep\n' } });
  const v2 = fakeSource({
    version: '2.0.0',
    files: { 'SKILL.md': skillText('dev-god', 'v2') },
    fail: { at: 'fetch', code: 'E_DOWNLOAD_FAILED' },
  });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    const before = {
      skill: await readFile(join(target, 'SKILL.md'), 'utf8'),
      meta: await readFile(join(target, '_meta.json'), 'utf8'),
      keep: await readFile(join(target, 'scripts', 'keep.md'), 'utf8'),
    };
    await assert.rejects(() => card.update(UPDATE_REF, target), (error) => {
      assert.equal(error.code, 'E_DOWNLOAD_FAILED', '取包失败沿用安装阶段的码（动盘之前不报新码）');
      return true;
    });
    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), before.skill, 'SKILL.md 逐字节不变');
    assert.equal(await readFile(join(target, '_meta.json'), 'utf8'), before.meta, '_meta.json 逐字节不变');
    assert.equal(await readFile(join(target, 'scripts', 'keep.md'), 'utf8'), before.keep, '其余文件也都在');
    assert.deepEqual(await workLeftovers(card.skillsRoot), [], '没有 .skc-update-* / .skc-backup-*');
    const ledger = await card.store.read();
    assert.equal(ledger.doc.installs.length, 1, '台账与更新前逐字节相同（还是只有那条 install）');
  } finally {
    await card.cleanup();
  }
});

test('K124 暂存目录已建之后失败：暂存被删、目标仍零改动', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  // SKILL.md 放行、第二个文件失败 ⇒ 此时 .skc-update-* 已经建好了。
  const v2 = fakeSource({
    version: '2.0.0',
    files: { 'SKILL.md': skillText('dev-god', 'v2'), 'scripts/new.md': '# new\n' },
    fail: { at: 'fetch', code: 'E_DOWNLOAD_FAILED', path: 'scripts/new.md' },
  });
  const card = await rig(v1);
  try {
    const target = await installThenStage(card, v2);
    await assert.rejects(() => card.update(UPDATE_REF, target), (error) => error.code === 'E_DOWNLOAD_FAILED');
    assert.deepEqual(await workLeftovers(card.skillsRoot), [], 'finally 删掉了暂存目录，一个字节都没落到目标上');
    assert.equal((await ledgerOf(target)).version, '1.0.0', '目标仍是旧版本');
  } finally {
    await card.cleanup();
  }
});

test('K124 台账失败 ⇒ E_UPDATE_UNCONFIRMED：目录是新版本、备份保留、台账是旧的', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const v2 = fakeSource({ version: '2.0.0', files: { 'SKILL.md': skillText('dev-god', 'v2') } });
  let failAppend = false;
  let realStore = null;
  const store = {
    /**
     * Append to the real ledger unless the test has broken it.
     * @param {object} entry - one ledger record.
     * @returns {Promise<object>} the store's answer.
     */
    append: (entry) => (failAppend ? Promise.reject(new Error('ledger down')) : realStore.append(entry)),
    /** @returns {Promise<object>} the ledger as it is on disk. */
    read: () => realStore.read(),
  };
  const card = await rig(v1, { store });
  realStore = createStore({ dshHome: card.dshHome, skillsRoot: card.skillsRoot, now: () => Date.parse('2026-11-09T06:00:00.000Z') });
  try {
    const target = await installThenStage(card, v2);
    failAppend = true;
    await assert.rejects(() => card.update(UPDATE_REF, target), (error) => {
      assert.equal(error.code, 'E_UPDATE_UNCONFIRMED', '新版本落地了但台账没写：只报未确认');
      assert.equal(error.detail.from, '1.0.0', 'data.from 让客户端说得出「已恢复到哪个版本」');
      assert.equal(error.detail.path, target, 'data.path 指出目录在哪');
      return true;
    });

    const text = await readFile(join(target, 'SKILL.md'), 'utf8');
    assert.ok(text.includes('v2'), '目录是**新版本完整**（不回滚目录，契约 §7.11 R6）');
    assert.equal((await ledgerOf(target)).version, '2.0.0', '_meta.json 里的账也是新版本');

    const leftovers = await workLeftovers(card.skillsRoot);
    assert.equal(leftovers.length, 1, '备份目录保留（它是唯一的一份旧版本）');
    assert.match(leftovers[0], /^\.skc-backup-/, '留下的是 .skc-backup-*');
    assert.equal(existsSync(join(card.skillsRoot, leftovers[0], 'SKILL.md')), true, '备份里就是旧版本');
    assert.equal(await readFile(join(card.skillsRoot, leftovers[0], 'SKILL.md'), 'utf8'), skillText('dev-god'),
      '备份里是更新前的字节');

    const ledger = await (failAppend ? realStore.read() : card.store.read());
    assert.equal(ledger.doc.installs.length, 1, '台账仍是旧的（只有那条 install）');
    assert.equal(ledger.doc.installs[0].version, '1.0.0', '旧版本号还在台账里');
  } finally {
    await card.cleanup();
  }
});

test('K124 E_UPDATE_RESTORED / E_UPDATE_LOST 只做代码级断言（rename 失败注入不了）', async () => {
  // 限制：交换是两次 rename，注入「第二次 rename 失败」需要在两次调用之间改变文件系统
  // 权限/占用，node 没有 hook 点；用 chmod 会把两个 rename 一视同仁地弄挂。所以这三条
  // 只能钉「代码里确实这么接的」，行为由真机抽查（D16）之外的契约文本保证。
  const source = await readFile(new URL('../../lib/market/install-swap.js', import.meta.url), 'utf8');
  assert.match(source, /E_UPDATE_RESTORED/, '交换失败且回滚成功 ⇒ E_UPDATE_RESTORED');
  assert.match(source, /E_UPDATE_LOST/, '回滚也失败 ⇒ E_UPDATE_LOST');
  assert.equal(
    (source.match(/await restoreBackup\(backup, target\)/g) ?? []).length,
    2,
    '两条失败分支（交换失败、落位回读失败）都走 restoreBackup',
  );
  assert.equal(
    (source.match(/keepBackup = !restored/g) ?? []).length,
    2,
    '回滚没成功时保留备份（它是唯一副本）',
  );
  assert.match(source, /E_UPDATE_UNCONFIRMED/, '台账失败 ⇒ E_UPDATE_UNCONFIRMED');
  assert.match(source, /keepBackup = true;[\s\S]{0,200}E_UPDATE_UNCONFIRMED/, '台账失败也保留备份');

  const { MARKET_STATUS } = await import('../../lib/market/errors.js');
  assert.equal(MARKET_STATUS.E_UPDATE_RESTORED, 500, '码表里 E_UPDATE_RESTORED ⇒ 500');
  assert.equal(MARKET_STATUS.E_UPDATE_LOST, 500, '码表里 E_UPDATE_LOST ⇒ 500');
  assert.equal(MARKET_STATUS.E_UPDATE_UNCONFIRMED, 500, '码表里 E_UPDATE_UNCONFIRMED ⇒ 500');
});

test('K34 / K124 落位 rename 失败只回收空 claim 目录（源码级：rmdir 不递归、吞错、仍映射 E_ALREADY_INSTALLED）', async () => {
  // rename 在 mkdir(target) 与它之间没有注入点，rename 分支无法稳定做行为级注入；
  // 同 K124 的代码级断言：钉死 catch 里的清理动作与错误映射没有被改回递归 rm。
  const source = await readFile(new URL('../../lib/market/install-swap.js', import.meta.url), 'utf8');
  assert.match(source, /import \{[^}]*\brmdir\b[^}]*\} from 'node:fs\/promises'/, 'rmdir 已导入');
  const at = source.indexOf('await rename(temp, target);');
  assert.notEqual(at, -1, '找得到 installLocked 的落位 rename');
  const tail = source.slice(at);
  const end = tail.indexOf("if (cause?.code === 'EEXIST'");
  assert.notEqual(end, -1, '找得到 rename 失败后的 EEXIST 分支');
  const block = tail.slice(0, end);
  assert.match(block, /try \{\s*await rmdir\(target\);\s*\} catch \{/, '只尝试 rmdir(target)，并吞掉非空/已消失的错');
  assert.equal(/\brm\(target\b/.test(block), false, 'rename 失败分支不得再出现递归 rm(target, …)');
  assert.match(tail.slice(end, end + 400), /existing: \{ name: declaredName, version: await existingVersion\(target\) \}/,
    'EEXIST/ENOTEMPTY 仍映射到 E_ALREADY_INSTALLED 并带 existingVersion');
  assert.match(tail.slice(end, end + 400), /E_ALREADY_INSTALLED/, '错误码仍是 E_ALREADY_INSTALLED');
});

/* ------------- K171 · 两字段落盘与「一次更新即自愈」 ------------- */

test('K171 writeMeta 恒写两键：`publisherId` 来自 plan（可为空串），`ownerHandle` 是这一次的 handle', async () => {
  // B 态：plan 给了稳定 id。
  const bSource = fakeSource({ publisherId: 'user_org' });
  const bCard = await rig(bSource);
  try {
    const result = await bCard.install(REF);
    const meta = await metaOf(result.path);
    assert.deepEqual(meta, {
      schemaVersion: 2,
      source: SOURCE,
      publisherId: 'user_org',
      ownerHandle: 'ake',
      slug: 'dev-god',
      version: '1.0.0',
      name: 'dev-god',
      installedAt: AT,
    }, '_meta.json 恰好这八个键、平铺一层（`schemaVersion` 领头，id 来自 plan，时间戳是毫秒数）');
    const record = (await bCard.store.read()).doc.installs[0];
    assert.deepEqual({ publisherId: record.publisherId, ownerHandle: record.ownerHandle }, { publisherId: 'user_org', ownerHandle: 'ake' },
      '台账同名字段一致（回读靠的就是这两个键）');
  } finally {
    await bCard.cleanup();
  }

  // C 态：plan 没给 id ⇒ 空串也必须**写成键**（缺键会被读成「老记录」，语义完全不同）。
  const cSource = fakeSource();
  const cCard = await rig(cSource);
  try {
    const result = await cCard.install(REF);
    const meta = await metaOf(result.path);
    assert.equal(Object.hasOwn(meta, 'publisherId'), true, '`publisherId` 键必须在（哪怕值是空串）');
    assert.equal(meta.publisherId, '', 'C 态：未知 id 写空串，不写 undefined、不拿 handle 顶');
    assert.equal(meta.ownerHandle, 'ake', 'handle 照写');
    // 回读闸（verifyStaged）比较的就是这两个字段的精确相等，所以空串必须两边一致：
    // 落盘之后再更新一次照样能过 —— 这里用第二次安装的 409 证明文件可读且身份完整。
    await assert.rejects(() => cCard.install(REF), (error) => error.code === 'E_ALREADY_INSTALLED', '同一份再装一次是 409（文件可读、身份能认出）');
  } finally {
    await cCard.cleanup();
  }
});

test('K171 自愈：A 态记录（`publisherId` 装的是 handle、无 `ownerHandle`）更新成功后变成 B 态', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const card = await rig(v1);
  try {
    const installed = await card.install(REF);
    const metaPath = join(installed.path, '_meta.json');
    // 把刚落盘的记录改回本轮之前的形状（老 _meta.json：只有 ownerId，装的是 handle）。
    await writeFile(metaPath, JSON.stringify({
      source: SOURCE, ownerId: 'ake', slug: 'dev-god', version: '1.0.0', name: 'dev-god',
      installedAt: '2026-11-01T00:00:00.000Z',
    }), 'utf8');
    assert.equal(Object.hasOwn(await metaOf(metaPath), 'ownerHandle'), false, '夹具确实是 A 态（平铺、无 ownerHandle）');

    // 更新：plan 这次给出了稳定 id（真实实现从清单响应的 namespace 取）。
    card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2 body') } }));
    const result = await card.update(UPDATE_REF, installed.path);
    assert.equal(result.version, '2.0.0', '更新成功');

    const own = await ledgerOf(metaPath);
    assert.deepEqual({ publisherId: own.publisherId, ownerHandle: own.ownerHandle }, { publisherId: 'user_org', ownerHandle: 'ake' },
      '一次成功的更新就把账写成 B 态（id 变成真 id、handle 补上）');
    assert.equal(own.publisherId === 'ake', false, '不再把 handle 放在 id 位');

    const record = (await card.store.read()).doc.installs[0];
    assert.deepEqual({ publisherId: record.publisherId, ownerHandle: record.ownerHandle, version: record.version },
      { publisherId: 'user_org', ownerHandle: 'ake', version: '2.0.0' },
      '台账同名字段一起换成 B 态（否则下一次检查又只剩 alias 档）');
  } finally {
    await card.cleanup();
  }
});

/* ------------- K172 · `_meta.json` 的「只补不改」：顶层是包的，`_skc` 是我们的 ------------- */

test('K172 顶层上游键只读：包自带的键逐字保留，我们补的七个键平铺在旁边，id 仍是 plan 给的稳定 id', async () => {
  // ClawHub CLI 形状：数值 `ownerId`、毫秒 `publishedAt`，两个都和我们自己的字段撞名字。
  const upstreamMeta = { ownerId: '820028', publishedAt: 1795886930890, slug: 'dev-god', version: '1.3.1' };
  const source = fakeSource({
    files: {
      'SKILL.md': skillText('dev-god'),
      '_meta.json': `${JSON.stringify(upstreamMeta, null, 2)}\n`,
    },
    publisherId: 'user_7e37093e',
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    // 上游独有的两个键逐字原值；`slug`/`version` 两层重叠，以本机实际装的为准。
    assert.equal(meta.ownerId, upstreamMeta.ownerId, '上游 `ownerId` 逐字原值（两套 id 空间并存）');
    assert.equal(meta.publishedAt, upstreamMeta.publishedAt, '上游 `publishedAt` 逐字原值');
    assert.equal(meta.slug, 'dev-god', '`slug` 取本机的');
    assert.equal(meta.version, '1.0.0', '`version` 取本机实际装的 1.0.0，不是包自称的 1.3.1');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(upstreamMeta), ...OWN_KEYS])].sort(),
      '顶层键 = 包的键 ∪ 我们的七个键（一个不多一个不少）');
    const own = await ledgerOf(result.path);
    assert.equal(own.publisherId, 'user_7e37093e', 'publisherId 是 plan 给的稳定 id（不是那个数值 820028）');
  } finally {
    await card.cleanup();
  }
});

test('K172 R8 的旧平铺记录被更新后：仍是平铺七个键，旧拼法一个不剩、值全部换新', async () => {
  const v1 = fakeSource({ files: { 'SKILL.md': skillText('dev-god') } });
  const card = await rig(v1);
  try {
    const installed = await card.install(REF);
    // U30 之前我们写的是平铺七键（source / ownerId / ownerHandle / slug / version / name / installedAt）。
    await writeFile(join(installed.path, '_meta.json'), `${JSON.stringify({
      source: SOURCE, ownerId: 'ake', ownerHandle: 'ake', slug: 'dev-god',
      version: '1.0.0', name: 'dev-god', installedAt: '2026-11-01T00:00:00.000Z',
    }, null, 2)}\n`, 'utf8');
    card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2 body') } }));
    await card.update(UPDATE_REF, installed.path);

    const meta = await metaOf(installed.path);
    // R8 那轮把 handle 写在 `ownerId` 里；这条窄规则说：文档是**我们写的**（有 `source` +
    // `installedAt`）而 `ownerId` 不是纯数字 ⇒ 那是我们的旧 handle，丢掉——留着就和
    // `publisherId` 并列出两个 id 形状的键。纯数字（上游账号 id）才照留，见下一条用例。
    assert.deepEqual(Object.keys(meta).sort(), [...OWN_KEYS].sort(),
      '顶层恰好是我们七个键（陈旧 `ownerId` 被丢掉）');
    assert.equal(Object.hasOwn(meta, 'ownerId'), false, '格局里不再有陈旧 `ownerId`');
    assert.equal(meta.publisherId, 'user_org', '身份只认 `publisherId`');
    const own = await ledgerOf(installed.path);
    assert.deepEqual(
      { source: own.source, publisherId: own.publisherId, ownerHandle: own.ownerHandle, slug: own.slug, version: own.version, name: own.name },
      { source: SOURCE, publisherId: 'user_org', ownerHandle: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god' },
      '六个事实一个不少（都在同一层）',
    );
  } finally {
    await card.cleanup();
  }
});

test('K172 existingVersion 拍平后读 `version`：R9 的 `_skc` 旧形状也能报出已装版本', async () => {
  const card = await rig(fakeSource());
  const dir = join(card.skillsRoot, 'dev-god');
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'SKILL.md'), skillText('dev-god'), 'utf8');
    // 我们自己的目录，形状是 R9 的嵌套（读侧要拍平才读得到 `version`）：顶部只有上游键。
    await writeFile(join(dir, '_meta.json'), `${JSON.stringify({
      _skc: { source: SOURCE, publisherId: 'user_org', ownerHandle: 'ake', slug: 'dev-god', version: '1.2.3', name: 'dev-god', installedAt: '2026-11-01T00:00:00.000Z' },
    }, null, 2)}\n`, 'utf8');

    await assert.rejects(() => card.install(REF), (error) => {
      assert.equal(error.code, 'E_ALREADY_INSTALLED', '同名目录已存在');
      assert.deepEqual(error.detail.existing, { name: 'dev-god', version: '1.2.3' },
        '已装版本取自拍平后的 `version`（不是 null、也不是请求里的 1.0.0）');
      return true;
    });

    // 对照：谁都没写版本 ⇒ 仍然是 null（不猜、不回显请求版本）。
    await writeFile(join(dir, '_meta.json'), `${JSON.stringify({ slug: 'dev-god' })}\n`, 'utf8');
    await assert.rejects(() => card.install(REF), (error) => {
      assert.deepEqual(error.detail.existing, { name: 'dev-god', version: null }, '两处都没有 version ⇒ null');
      return true;
    });
  } finally {
    await card.cleanup();
  }
});

test('K172 目录里不再出现 `_meta.upstream.json`：装与更新都只有清单文件 + 一份 `_meta.json`', async () => {
  const v1 = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), '_meta.json': '{"ownerId":"820028","publishedAt":1795886930890}\n' },
  });
  const card = await rig(v1);
  try {
    const installed = await card.install(REF);
    assert.deepEqual((await entriesOf(installed.path)).sort(), ['SKILL.md', '_meta.json'],
      '装完只有 SKILL.md 与一份 _meta.json');

    // 旧版本残留的那份副本（U30 之前我们写的）：更新是**整目录替换**（K123），
    // 它跟着旧目录一起被换掉 —— 不会留成一份过期的第二事实。
    await writeFile(join(installed.path, '_meta.upstream.json'), '{"ownerId":"820028"}\n', 'utf8');
    card.useSource(fakeSource({
      version: '2.0.0',
      // 新包也带自己的 `_meta.json`：顶层保留的永远是**这一版包的**键。
      files: { 'SKILL.md': skillText('dev-god', 'v2'), '_meta.json': '{"ownerId":"820028","publishedAt":1795886930890}\n' },
    }));
    await card.update(UPDATE_REF, installed.path);
    const after = (await entriesOf(installed.path)).sort();
    assert.deepEqual(after, ['SKILL.md', '_meta.json'], '更新后仍然只有这两件');
    assert.equal(existsSync(join(installed.path, '_meta.upstream.json')), false,
      '旧的 _meta.upstream.json 随整目录替换消失（没有任何「另存」新副本）');
    // 顶层是包自己的键，我们的账在 _skc。
    const meta = await metaOf(installed.path);
    assert.equal(meta.ownerId, '820028', '顶层还是包写的那份');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(JSON.parse('{"ownerId":"820028","publishedAt":1795886930890}')), ...OWN_KEYS])].sort(),
      '顶层 = 的两个键 ∪ 我们的七个键（都在一层）');
  } finally {
    await card.cleanup();
  }
});

test('K172 保留键的回读闸是 writeMeta 的自检：值要逐字相等，且负向分支注入不到（说明，不是假绿）', async () => {
  // `verifyStaged` 拿 `writeMeta` 返回的 `upstream` 去逐个比 `JSON.stringify(value)`，
  // 两份事实出自同一次调用，所以**从包的数据出发构造不出「声称保留、实写丢了」**——
  // 能触发它的只有 writeMeta 自身的 bug。这条用例因此只钉两件可观测的事：
  //   ① 回读闸真的在跑（它一旦不满足就抛 E_INSTALL_IO，见下面第二种失败）；
  //   ② 保留的每个键在盘上是**逐字**的（含嵌套对象与浮点，不是「键在就算过」）。
  const upstreamMeta = {
    ownerId: 820028,
    publishedAt: 1795886930890,
    nested: { a: [1, 2, { b: null }], c: 'x' },
    ratio: 0.1 + 0.2,
    empty: '',
  };
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), '_meta.json': `${JSON.stringify(upstreamMeta)}\n` },
    publisherId: 'user_org',
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    for (const [key, value] of Object.entries(upstreamMeta)) {
      assert.equal(JSON.stringify(meta[key]), JSON.stringify(value), `保留键 ${key} 逐字相等（JSON 同构）`);
    }
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(upstreamMeta), ...OWN_KEYS])].sort(),
      '顶层 = 包的五个键 ∪ 我们的七个键（一层）');

    // ② 回读闸的存在与形状：代码级断言（负向分支注入不到，见上）。这跟本文件里
    // `K124 E_UPDATE_RESTORED / E_UPDATE_LOST 只做代码级断言（rename 失败注入不了）` 同一体例。
    const sourceText = await readFile(new URL('../../lib/market/install-stage.js', import.meta.url), 'utf8');
    const guard = sourceText.slice(sourceText.indexOf('async function verifyStaged'));
    const body = guard.slice(0, guard.indexOf('async function stagePackage'));
    assert.equal(body.includes('flattenMeta'), true, '读侧先拍平（`_skc` 只作兼容、不写回）');
    for (const field of ['source', 'publisherId', 'ownerHandle', 'slug', 'version', 'name']) {
      assert.equal(body.includes(`flat.${field} ===`), true, `逐字比 flat.${field}（平铺后读）`);
    }
    assert.equal(body.includes('typeof flat.installedAt === \'number\''), true, '`installedAt` 只查形状（它由 writeMeta 现盖）');
    assert.equal(body.includes('Object.entries(kept)'), true, '逐个遍历声称保留的键');
    assert.equal(body.includes('JSON.stringify(flat[key]) !== JSON.stringify(value)'), true,
      '按值逐字比（不是「键在就算过」）');
    assert.equal(body.includes('lost the package key'), true, '丢了包键时报错');
    assert.equal(body.includes('still carries the retired nested ledger'), true, '嵌套残留直接算失败');
    assert.equal((body.match(/E_INSTALL_IO/g) ?? []).length >= 4, true, '这个闸的每条失败都是 E_INSTALL_IO（目录零改动的那一类）');
  } finally {
    await card.cleanup();
  }
});

/* ------------- K173 · 两种 id 空间不许混：我们的叫 `publisherId`，上游顶层那个 `ownerId` 只读 ------------- */

test('K173 两套 id 空间并存：上游 `ownerId: 820028` 原样留着，我们的 `publisherId` 平铺在旁边，互不覆盖', async () => {
  const upstreamMeta = { ownerId: 820028, publishedAt: 1795886930890, slug: 'dev-god', version: '1.3.1' };
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), '_meta.json': `${JSON.stringify(upstreamMeta, null, 2)}\n` },
    publisherId: 'user_7e37093e',
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    assert.equal(meta.ownerId, 820028, '顶层 ownerId 仍是上游那个数值账号 id（一个字节没动）');
    assert.equal(typeof meta.ownerId, 'number', '连类型都没变成字符串');
    assert.equal(meta.publisherId, 'user_7e37093e', '我们的稳定 id 在自己的 `publisherId` 里');
    assert.notEqual(meta.ownerId, meta.publisherId, '两个值不相等（`820028` ≠ `user_7e37093e`）');
    assert.equal(Object.hasOwn(meta, '_skc'), false, '不再嵌套（一层平铺）');
    assert.equal(meta.ownerHandle, 'ake', 'handle 另有一格');
  } finally {
    await card.cleanup();
  }
});

test('K173 写盘永不产生 `ownerId`：装与更新后 `_skc` 只有 `publisherId`，台账同', async () => {
  const v1 = fakeSource({ publisherId: 'user_org' });
  const card = await rig(v1);
  try {
    const installed = await card.install(REF);
    const afterInstall = await ledgerOf(installed.path);
    assert.equal(Object.hasOwn(afterInstall, 'ownerId'), false, '装完 `_skc` 里没有 ownerId');
    assert.equal(afterInstall.publisherId, 'user_org', '有 publisherId');
    assert.equal(Object.hasOwn((await card.store.read()).doc.installs[0], 'ownerId'), false, '台账记录里也没有 ownerId');

    card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2') } }));
    await card.update(UPDATE_REF, installed.path);
    const afterUpdate = await ledgerOf(installed.path);
    assert.deepEqual(Object.keys(afterUpdate).sort(), [...OWN_KEYS].sort(),
      '更新后恰好我们八个键，`publisherId` 在、`ownerId` 不在');
    const record = (await card.store.read()).doc.installs[0];
    assert.deepEqual(Object.keys(record).sort(), [
      'bytes', 'commit', 'dirName', 'files', 'fromPath', 'installedAt', 'name',
      'ownerHandle', 'publisherId', 'ref', 'repo', 'slug', 'source', 'version',
    ].sort(), '台账记录同样是 `publisherId` + `ownerHandle`，没有 `ownerId`');
  } finally {
    await card.cleanup();
  }
});

/* ------------- K174 · `installedAt` 的形状：写侧只出一种（毫秒数），读侧三态容忍 ------------- */

test('K174 写侧只出一种形状：`_skc.installedAt` 与台账 `installs[].installedAt` 都是注入时钟的毫秒数', async () => {
  const card = await rig(fakeSource({ publisherId: 'user_org' }));
  try {
    const installed = await card.install(REF);
    const own = await ledgerOf(installed.path);
    assert.equal(typeof own.installedAt, 'number', '`_skc.installedAt` 是数字');
    assert.equal(own.installedAt, AT, '值就是注入的时钟（不多不少）');
    const record = (await card.store.read()).doc.installs[0];
    assert.equal(typeof record.installedAt, 'number', '台账也是数字');
    assert.equal(record.installedAt, AT, '两边同一个瞬间');
    // 与上游 `publishedAt` 同形：都是 epoch 毫秒，读的时候不用来回转字符串。
    assert.equal(typeof new Date(own.installedAt).toISOString(), 'string', '仍然是有效的时刻');
  } finally {
    await card.cleanup();
  }
});

test('K174 读侧三态：数字原样 / 旧 ISO 解析成毫秒 / 缺失或非法落 now()', async () => {
  const FALLBACK = 1_700_000_123_456;
  const raw = JSON.stringify({
    version: 1,
    installs: [
      { name: 'number', installedAt: 1_760_000_000_000 },
      { name: 'iso', installedAt: '2026-11-09T06:00:00.000Z' },
      { name: 'zero', installedAt: 0 },
      { name: 'missing' },
      { name: 'garbage', installedAt: 'sometime last week' },
      { name: 'empty-string', installedAt: '' },
      { name: 'nan', installedAt: 'NaN' },
    ],
  });
  const { doc, readable } = deserializeStore(raw, () => FALLBACK);
  assert.equal(readable, true, '文档读');
  const at = (name) => doc.installs.find((entry) => entry.name === name).installedAt;
  assert.equal(at('number'), 1_760_000_000_000, '① 数字原样');
  assert.equal(at('iso'), Date.parse('2026-11-09T06:00:00.000Z'), '② 旧 ISO 解析成毫秒');
  assert.equal(at('zero'), 0, '0 是合法的数字时刻（不当成「没有」）');
  assert.equal(at('missing'), FALLBACK, '③ 缺失 ⇒ now()');
  assert.equal(at('garbage'), FALLBACK, '③ 非法字符串 ⇒ now()（不当成 1970）');
  assert.equal(at('empty-string'), FALLBACK, '③ 空串 ⇒ now()');
  assert.equal(at('nan'), FALLBACK, '③ 解析不出的 ISO ⇒ now()');
  for (const name of ['number', 'iso', 'zero', 'missing', 'garbage', 'empty-string', 'nan']) {
    assert.equal(typeof at(name), 'number', `${name} 读出来一定是数字`);
  }
});

test('K174 `isLegacyOwnDocument`：旧平铺文档无论 `installedAt` 是数字还是 ISO，都仍是我们自己的（会被剥成只剩 `_skc`）', async () => {
  for (const [label, stamp] of [['数字', AT], ['ISO 串', '2026-11-01T00:00:00.000Z']]) {
    const card = await rig(fakeSource({ files: { 'SKILL.md': skillText('dev-god') } }));
    try {
      const installed = await card.install(REF);
      // 平铺七键（U30 之前我们写的形状），只换 `installedAt` 的类型。
      await writeFile(join(installed.path, '_meta.json'), `${JSON.stringify({
        source: SOURCE, publisherId: 'user_old', ownerHandle: 'ake', slug: 'dev-god',
        version: '1.0.0', name: 'dev-god', installedAt: stamp,
      }, null, 2)}\n`, 'utf8');
      card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2') } }));
      await card.update(UPDATE_REF, installed.path);
      const meta = await metaOf(installed.path);
      assert.deepEqual(Object.keys(meta).sort(), [...OWN_KEYS].sort(), `旧平铺（${label} installedAt）⇒ 顶层仍是我们七个键`);
      assert.equal(typeof meta.installedAt, 'number', `${label} 更新后写回数字`);
      assert.equal(meta.installedAt, AT, '更新那一刻的时钟');
    } finally {
      await card.cleanup();
    }
  }
});

test('K174 上游顶层四键不受牵连：`installedAt` 改类型，包的 `ownerId`/`publishedAt`/`slug`/`version` 仍逐字原样', async () => {
  const upstreamMeta = { ownerId: 820028, publishedAt: 1795886930890, slug: 'dev-god', version: '1.3.1' };
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), '_meta.json': `${JSON.stringify(upstreamMeta, null, 2)}\n` },
    publisherId: 'user_7e37093e',
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    assert.equal(JSON.stringify(meta.ownerId), '820028', '上游 `ownerId` 仍是数值 820028');
    assert.equal(meta.publishedAt, 1795886930890, '上游 `publishedAt` 仍是数字（与我们的毫秒同形，但不混）');
    assert.equal(meta.slug, 'dev-god', '`slug` 取本机的（与上游重叠时以本机为准）');
    assert.equal(meta.version, '1.0.0', '`version` 取本机实际装的，不是包自称的 1.3.1');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(upstreamMeta), ...OWN_KEYS])].sort(), '顶层 = 包的键 ∪ 我们的七个键');
    assert.equal(typeof meta.installedAt, 'number', '我们的时间戳也在顶层，是个数字');
    assert.notEqual(meta.installedAt, meta.publishedAt, '两个数字是两件事（安装时刻 ≠ 发布日期）');
  } finally {
    await card.cleanup();
  }
});

/* ------------- K175 · 平铺回退的两个真空：`_skc` 迁移、无 meta 包的键继承 ------------- */

test('K175 R9 的 `_skc` 文档更新一次 ⇒ 平铺：`_skc` 消失，上游键与值原样，`version`/`installedAt` 是本机的', async () => {
  const card = await rig(fakeSource({ files: { 'SKILL.md': skillText('dev-god') } }));
  try {
    const installed = await card.install(REF);
    // 造一份 2026-11-29（R9）的嵌套文档：顶层是上游的两个键，我们的账在 `_skc` 里，版本还停在旧值。
    await writeFile(join(installed.path, '_meta.json'), `${JSON.stringify({
      ownerId: 820028,
      publishedAt: 1795886930890,
      _skc: {
        source: SOURCE, publisherId: 'user_org', ownerHandle: 'ake', slug: 'dev-god',
        version: '1.0.0', name: 'dev-god', installedAt: 1762000000000,
      },
    }, null, 2)}\n`, 'utf8');
    assert.equal(typeof (await metaOf(installed.path))._skc, 'object', '夹具确实是 R9 的嵌套文档');

    card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2') } }));
    await card.update(UPDATE_REF, installed.path);

    const meta = await metaOf(installed.path);
    assert.equal(Object.hasOwn(meta, '_skc'), false, '`_skc` 消失了（不再写回嵌套）');
    assert.equal(meta.ownerId, 820028, '上游 `ownerId` 原值仍在（数值 820028）');
    assert.equal(meta.publishedAt, 1795886930890, '上游 `publishedAt` 原值仍在');
    assert.equal(meta.version, '2.0.0', '`version` 是这次实际装的 2.0.0');
    assert.equal(typeof meta.installedAt, 'number', '`installedAt` 是数字');
    assert.equal(meta.installedAt, AT, '就是这次更新的时钟');
    assert.equal(meta.publisherId, 'user_org', '`publisherId` 在顶层');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set(['ownerId', 'publishedAt', ...OWN_KEYS])].sort(),
      '顶层 = 上游两个键 ∪ 我们的七个键（一层，没有 `_skc`）');
  } finally {
    await card.cleanup();
  }
});

test('K175 包不自带 `_meta.json` 更新：目标目录里已有的上游键会被继承（整目录替换不吃掉它们）', async () => {
  const card = await rig(fakeSource({ files: { 'SKILL.md': skillText('dev-god') } }));
  try {
    const installed = await card.install(REF);
    // 目标目录里已经有上游的两个键（上一版包留下的），但**没有**我们那份自有键之外的东西。
    await writeFile(join(installed.path, '_meta.json'), `${JSON.stringify({
      ownerId: 820028,
      publishedAt: 1795886930890,
    }, null, 2)}\n`, 'utf8');

    // 新包**不带** `_meta.json`：若不继承，整目录替换会把上面两个键吃掉。
    card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2') } }));
    const result = await card.update(UPDATE_REF, installed.path);
    assert.equal(result.version, '2.0.0', '更新成功');

    const meta = await metaOf(installed.path);
    assert.equal(meta.ownerId, 820028, '上游 `ownerId` 仍在（从目标目录继承来的）');
    assert.equal(meta.publishedAt, 1795886930890, '上游 `publishedAt` 仍在');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set(['ownerId', 'publishedAt', ...OWN_KEYS])].sort(),
      '顶层 = 继承来的两个上游键 ∪ 我们刚写的七个键');
    assert.equal(meta.version, '2.0.0', '我们自己的 version 是新装的版本');
  } finally {
    await card.cleanup();
  }
});

test('K172 窄规则的边界：纯数字照留（数字与数字串两种）、纯上游文档不参与', async () => {
  // ① / ② 我们自己的文档 + 纯数字 `ownerId`：那是上游账号 id，照留（两种写法都认）。
  for (const [label, value] of [['数字', 820028], ['纯数字字符串', '820028']]) {
    const card = await rig(fakeSource({ files: { 'SKILL.md': skillText('dev-god') } }));
    try {
      const installed = await card.install(REF);
      await writeFile(join(installed.path, '_meta.json'), `${JSON.stringify({
        source: SOURCE, publisherId: 'user_org', ownerHandle: 'ake', slug: 'dev-god',
        version: '1.0.0', name: 'dev-god', installedAt: AT, ownerId: value,
      }, null, 2)}\n`, 'utf8');
      card.useSource(fakeSource({ version: '2.0.0', publisherId: 'user_org', files: { 'SKILL.md': skillText('dev-god', 'v2') } }));
      await card.update(UPDATE_REF, installed.path);

      const meta = await metaOf(installed.path);
      assert.equal(Object.hasOwn(meta, 'ownerId'), true, `${label}：\`ownerId\` 保留（不是我们的 handle）`);
      assert.equal(meta.ownerId, value, `${label}：值逐字保留`);
      assert.equal(meta.publisherId, 'user_org', `${label}：我们的 id 另有一格`);
    } finally {
      await card.cleanup();
    }
  }

  // ③ 纯上游文档（没有 `source` / `installedAt`）⇒ 规则不参与：`ownerId` 里就算是 handle 形状也照留。
  const upstreamMeta = { ownerId: 'indiv-ztqing', slug: 'dev-god', version: '1.0.0' };
  const source = fakeSource({
    files: { 'SKILL.md': skillText('dev-god'), '_meta.json': `${JSON.stringify(upstreamMeta, null, 2)}\n` },
    publisherId: 'user_7e37093e',
  });
  const card = await rig(source);
  try {
    const result = await card.install(REF);
    const meta = await metaOf(result.path);
    assert.equal(meta.ownerId, 'indiv-ztqing', '纯上游文档的 `ownerId` 原样保留（哪怕长得像 handle）');
    assert.deepEqual(Object.keys(meta).sort(),
      [...new Set([...Object.keys(upstreamMeta), ...OWN_KEYS])].sort(), '顶层 = 包的键 ∪ 我们的七个键');
    assert.equal(meta.publisherId, 'user_7e37093e', '我们的 id 在 `publisherId` 里，和那个 handle 不混');
  } finally {
    await card.cleanup();
  }
});
