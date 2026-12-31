/**
 * `lib/market/sources/git-cache.js` — the per-source Git cache over a real bare repository.
 *
 * Contract: docs/contracts/data-model.md (the index snapshot, the TTL and the degrade
 * rule, the version grammar) and docs/contracts/backend-api.md (the add chain); case ids
 * K189 (scan, dedupe, caps, version grammar), K190 (TTL, head comparison, degrade on
 * failure), K191 (remove, concurrency), K212 (the Phase 2 DNS re-check before any refresh
 * network call: TTL hit costs no lookup, a private answer is never masked by a cache).
 *
 * The engine runs against a throwaway bare repository through the real `runGit` runner:
 * `ls-remote`, `--filter=blob:none --no-checkout --depth 1`, `sparse-checkout --no-cone`,
 * `ls-tree` and `rev-parse` are exactly the subcommands the engine claims to use, so the
 * only thing the fixture rewrites is the URL (public `https://…` → `file://<bare>`).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { runGit } from '../../lib/local/git.js';
import { SOURCE_TTL_MS, createGitCache, versionOf } from '../../lib/market/sources/git-cache.js';
import { createHostGuard } from '../../lib/market/sources/public-host.js';
import { parseSourceInput, sourceIdOf } from '../../lib/market/sources/git-address.js';
import { fileUrlRunner, gitAvailable, makeBareRepo } from '../helpers/git-fixture.mjs';
import { tempDir } from '../helpers/tree.mjs';

/** The clock every cache test starts at. */
const START = Date.parse('2026-12-01T00:00:00.000Z');

/**
 * Whether git is usable; a skipped file keeps the suite honest on a box without git.
 * @returns {Promise<boolean>} true when `git --version` succeeds.
 */
async function haveGit() {
  return gitAvailable();
}

/**
 * Build one cache handle over a bare repository, with a controllable clock and a call log.
 * @param {{repo: object, input: string, root?: string}} options - the repository, the public
 *   source input, and the cache root when a caller shares one.
 * @returns {{spec: object, id: string, cache: object, handle: object, calls: string[][],
 *   now: () => number, advance: (ms: number) => void, root: string}} the fixture.
 */
function cacheFor({ repo, input, root, assertPublicHost }) {
  const spec = parseSourceInput(input);
  const id = sourceIdOf(spec);
  const { run, calls } = fileUrlRunner(runGit, { [spec.url]: repo.url });
  let clock = START;
  const now = () => clock;
  const cacheRoot = root ?? join(repo.root, 'home', 'dsh-skill-panel', 'git-cache');
  const cache = createGitCache({ root: cacheRoot, run, now, ...(assertPublicHost === undefined ? {} : { assertPublicHost }) });
  return {
    spec,
    id,
    cache,
    calls,
    now,
    root: cacheRoot,
    handle: cache.forSource(id),
    advance: (ms) => { clock += ms; },
  };
}

/**
 * How many calls in the log run one git subcommand.
 * @param {string[][]} calls - the argv log.
 * @param {string} name - e.g. `clone`, `ls-remote`, `checkout`.
 * @returns {number} the count.
 */
function countOf(calls, name) {
  return calls.filter((argv) => argv.includes(name)).length;
}

/** The cache tests need a real git; on a box without one they skip as a whole. */
const gitOk = await haveGit();

test('K189 扫描：根技能 / 嵌套 / node_modules 与软链跳过 / 同名取最浅路径再取字典序', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: '', name: 'root-skill', description: 'At the repository root.', version: '1.0.0' },
      { dir: 'alpha', name: 'alpha', description: 'Alpha.', files: { 'notes.md': 'notes' } },
      { dir: 'skills/beta', name: 'beta', description: 'Beta.' },
      { dir: 'deep/nested/gamma', name: 'gamma', description: 'Gamma.' },
      { dir: 'dup', name: 'dup', description: 'shallow wins' },
      { dir: 'zeta/dup', name: 'dup', description: 'deeper loses' },
      { dir: 'a/same', name: 'same', description: 'a wins' },
      { dir: 'b/same', name: 'same', description: 'b loses' },
      { dir: 'node_modules/dep', name: 'ignored-dep', description: 'Ignored dep.' },
      { dir: 'skills/node_modules/nested-dep', name: 'ignored-nested', description: 'Ignored nested.' },
    ],
  });
  try {
    // A symlinked SKILL.md and a symlinked skill directory ride in as mode 120000 entries.
    await mkdir(join(repo.workDir, 'linked'), { recursive: true });
    await symlink('../alpha/SKILL.md', join(repo.workDir, 'linked', 'SKILL.md'));
    await symlink('alpha', join(repo.workDir, 'linked-dir'));
    await repo.commitChange({ message: 'symlinks' });

    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const index = await frame.handle.ensureFresh(frame.spec);

    assert.equal(index.schemaVersion, 1, 'index.json schemaVersion 1');
    assert.equal(index.head, await repo.head(), 'head 是远端 HEAD 的提交 id');
    assert.equal(index.ref, '', '没给 ref 时 index.ref 是空串');
    assert.equal(index.fetchedAt, START, 'fetchedAt 用注入的时钟');
    assert.equal(index.truncated, false, '小仓不截断');

    assert.deepEqual(
      index.skills.map((skill) => skill.name),
      ['root-skill', 'alpha', 'dup', 'same', 'beta', 'gamma'],
      '名字去重后按「最浅 → 字典序」扫描：根 → 深度 1 → 深度 2 → 深度 3',
    );
    const byName = Object.fromEntries(index.skills.map((skill) => [skill.name, skill]));
    assert.equal(byName['root-skill'].dir, '', '根技能 dir 是空串');
    assert.equal(byName.alpha.dir, 'alpha', '浅层 alpha');
    assert.equal(byName.beta.dir, 'skills/beta', '嵌套目录保留相对路径');
    assert.equal(byName.gamma.dir, 'deep/nested/gamma', '多层嵌套保留');
    assert.equal(byName.dup.dir, 'dup', '同名取最浅路径');
    assert.equal(byName.dup.description, 'shallow wins', '取的是浅层的 frontmatter');
    assert.equal(byName.same.dir, 'a/same', '同深度按字典序取前者');
    assert.equal(byName.same.description, 'a wins', '取的是 a/same 的 frontmatter');
    assert.equal(byName.alpha.author, 'acme', 'author 取源命名空间');
    assert.equal(byName['root-skill'].description, 'At the repository root.', '描述来自 frontmatter');
    assert.deepEqual(byName.alpha.files, ['SKILL.md', 'notes.md'], '文件清单是相对技能目录、排序后的路径');
    assert.equal(byName.alpha.files.includes('_meta.json'), false, '清单里没有 _meta.json');

    for (const ignored of ['ignored-dep', 'ignored-nested']) {
      assert.equal(index.skills.some((skill) => skill.name === ignored), false, `node_modules 下的 ${ignored} 不入清单`);
    }
    assert.equal(index.skills.some((skill) => skill.dir === 'linked' || skill.dir === 'linked-dir'), false, '软链入的“技能”不入清单');

    // tree8 是技能目录 tree hash 的前 8 位；版本由声明版本与 tree8 拼成。
    assert.match(byName.alpha.tree, /^[0-9a-f]{8}$/, 'tree 是 8 位十六进制');
    assert.equal(byName.alpha.version, `git-${byName.alpha.tree}`, '没声明版本的技能是 git-<8hex>');
    assert.equal(byName['root-skill'].version, `1.0.0+${byName['root-skill'].tree}`, '声明了 SemVer 的根技能是 <v>+<8hex>');
  } finally {
    await repo.cleanup();
  }
});

test('K189 单仓 201 个技能：截到 200 并置 truncated，同名技能先到者胜', { skip: !gitOk && 'git 不可用' }, async () => {
  const skills = [];
  for (let index = 0; index < 200; index += 1) {
    const name = `skill-${String(index).padStart(3, '0')}`;
    skills.push({ dir: name, name, description: `${name} description.` });
  }
  // 第 201 个用已有名字：它不是新候选，但按「200 上限」的判据它出现在重复位之后。
  skills.push({ dir: 'zz-extra', name: 'skill-000', description: 'Duplicate name.' });
  const repo = await makeBareRepo({ skills });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const index = await frame.handle.ensureFresh(frame.spec);
    assert.equal(index.skills.length, 200, '单仓最多 200 个技能');
    assert.equal(index.truncated, false, '第 201 个只是同名重复，不触发截断标志');
    assert.equal(index.skills[0].name, 'skill-000', '同名先到者胜（shallow 的 zz-extra 来晚）');
    assert.equal(index.skills[0].dir, 'skill-000', '保留的是浅层那个');

    // 再加一个真新名字的技能：第 201 个新技能被截，truncated 置真。
    await mkdir(join(repo.workDir, 'zz-new'), { recursive: true });
    await writeFile(join(repo.workDir, 'zz-new', 'SKILL.md'), '---\nname: zz-new\ndescription: One more.\n---\n# body\n');
    await repo.commitChange({ message: 'one more skill' });
    frame.advance(SOURCE_TTL_MS + 1);
    const refreshed = await frame.handle.ensureFresh(frame.spec);
    assert.equal(refreshed.skills.length, 200, '仍然最多 200 个');
    assert.equal(refreshed.truncated, true, '超过 200 个候选即置 truncated');
    assert.equal(refreshed.skills.some((skill) => skill.name === 'zz-new'), false, '第 201 个名字没有入索引');
  } finally {
    await repo.cleanup();
  }
});

test('K189 通用主机没有 ref / subdir：仅 GitHub 地址能限定 subdir，扫描只收该子树', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'skills/pdf', name: 'pdf', description: 'PDF tool.' },
      { dir: 'skills/docx', name: 'docx', description: 'Docx tool.' },
      { dir: 'other/tool', name: 'tool', description: 'Other tool.' },
    ],
  });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills/tree/main/skills' });
    assert.equal(frame.spec.subdir, 'skills', 'spec 带 subdir');
    const index = await frame.handle.ensureFresh(frame.spec);
    assert.deepEqual(index.skills.map((skill) => skill.name), ['docx', 'pdf'], '只收 skills/ 子树');
    assert.deepEqual(index.skills.map((skill) => skill.dir), ['docx', 'pdf'], 'dir 相对 subdir 计算');
    assert.deepEqual(index.skills[1].files, ['SKILL.md'], '文件清单以技能目录为根');
    assert.equal(index.ref, 'main', 'index.ref 是 spec 的 ref');

    // 同一仓库、另一个 subdir：两源就是两个 id，各自缓存互不干扰。
    const other = cacheFor({ repo, input: 'https://github.com/acme/skills/tree/main/other', root: frame.root });
    assert.notEqual(other.id, frame.id, 'subdir 不同即两个源');
    const otherIndex = await other.handle.ensureFresh(other.spec);
    assert.deepEqual(otherIndex.skills.map((skill) => skill.name), ['tool'], '另一个 subdir 只有自己的技能');
  } finally {
    await repo.cleanup();
  }
});

test('K190 TTL 内零 git 调用；过 TTL 只跑一次 ls-remote，HEAD 未变不克隆并续 TTL', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const first = await frame.handle.ensureFresh(frame.spec);
    assert.equal(countOf(frame.calls, 'clone'), 1, '首次拉取克隆一次');
    assert.equal(countOf(frame.calls, 'ls-remote'), 1, '首次拉取先比对 HEAD');

    const callsAfterFirst = frame.calls.length;
    const cached = await frame.handle.ensureFresh(frame.spec);
    assert.equal(frame.calls.length, callsAfterFirst, 'TTL 内一个 git 调用都没有');
    assert.deepEqual(cached, first, 'TTL 内返回同一份快照内容（重读 index.json，不跑 git）');

    // Past the TTL, the remote is still at the same commit: one ls-remote, no clone.
    frame.advance(SOURCE_TTL_MS);
    const fresh = await frame.handle.ensureFresh(frame.spec);
    assert.equal(countOf(frame.calls, 'clone'), 1, 'HEAD 未变不克隆');
    assert.equal(countOf(frame.calls, 'ls-remote'), 2, '只多一次 ls-remote');
    assert.equal(fresh.head, first.head, 'head 没变');
    assert.equal(fresh.fetchedAt, START + SOURCE_TTL_MS, 'fetchedAt 续到新的时钟');
    const onDisk = await frame.handle.readIndex();
    assert.equal(onDisk.fetchedAt, START + SOURCE_TTL_MS, '续 TTL 落盘');
    assert.deepEqual(onDisk.skills, first.skills, '索引内容不变');

    // 续过 TTL 之后又回到「零调用」窗口。
    const again = frame.calls.length;
    await frame.handle.ensureFresh(frame.spec);
    assert.equal(frame.calls.length, again, '续 TTL 后再读零调用');
  } finally {
    await repo.cleanup();
  }
});

test('K190 远端 HEAD 变了：换位 repo/ 并写新 index，版本随树变、未改的技能版本不变', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha.' },
      { dir: 'beta', name: 'beta', version: '1.0.0', description: 'Beta.' },
    ],
  });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const before = await frame.handle.ensureFresh(frame.spec);
    const alphaBefore = before.skills.find((skill) => skill.name === 'alpha');
    const betaBefore = before.skills.find((skill) => skill.name === 'beta');

    await writeFile(join(repo.workDir, 'alpha', 'extra.md'), 'new file\n');
    const newHead = await repo.commitChange({ message: 'alpha only' });
    frame.advance(SOURCE_TTL_MS + 1);
    const after = await frame.handle.ensureFresh(frame.spec);

    assert.equal(after.head, newHead, '新 index 记的是新 head');
    assert.equal(after.fetchedAt, START + SOURCE_TTL_MS + 1, 'fetchedAt 是刷新时刻');
    const alphaAfter = after.skills.find((skill) => skill.name === 'alpha');
    const betaAfter = after.skills.find((skill) => skill.name === 'beta');
    assert.notEqual(alphaAfter.tree, alphaBefore.tree, '改过的技能 tree 变了');
    assert.notEqual(alphaAfter.version, alphaBefore.version, '改过的技能版本变了');
    assert.equal(betaAfter.tree, betaBefore.tree, '没改的技能 tree 不变');
    assert.equal(betaAfter.version, betaBefore.version, '没改的技能版本不变');
    assert.equal(alphaAfter.version, `1.0.0+${alphaAfter.tree}`, '版本仍是 <v>+<tree8>');

    // 换位之后工作区里是新的那棵树。
    assert.equal(await readFile(join(frame.handle.repoDir, 'alpha', 'extra.md'), 'utf8'), 'new file\n', 'repo/ 换成了新克隆');
    const onDisk = JSON.parse(await readFile(join(frame.handle.dir, 'index.json'), 'utf8'));
    assert.equal(onDisk.head, newHead, 'index.json 也换成新 head');
    const leftovers = (await readdir(frame.handle.dir)).filter((name) => name.startsWith('.skc-'));
    assert.deepEqual(leftovers, [], '换位不留 .skc-* 残留');
  } finally {
    await repo.cleanup();
  }
});

test('K190 远端不可达：非 strict 降级返回旧索引；strict 报 E_SOURCE_UNAVAILABLE；unreachableCode 可换成 E_SOURCE_UNREACHABLE', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const first = await frame.handle.ensureFresh(frame.spec);
    assert.equal(first.skills.length, 1, '前置：先拿到一份好快照');

    // 远端没了。
    await rm(repo.barePath, { recursive: true, force: true });
    frame.advance(SOURCE_TTL_MS + 1);

    const degraded = await frame.handle.ensureFresh(frame.spec);
    assert.equal(degraded.head, first.head, '远端不可达时仍返回旧快照');
    assert.deepEqual(degraded.skills, first.skills, '旧快照的技能清单原样');

    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { strict: true }),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      'strict 模式报 E_SOURCE_UNAVAILABLE',
    );
    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { strict: true, unreachableCode: 'E_SOURCE_UNREACHABLE' }),
      (error) => error?.code === 'E_SOURCE_UNREACHABLE',
      '调用方给 unreachableCode 时报 E_SOURCE_UNREACHABLE',
    );
    // 降级读没把旧快照弄坏。
    assert.deepEqual((await frame.handle.readIndex()).skills, first.skills, '旧 index.json 还在');
  } finally {
    await repo.cleanup();
  }
});

test('K190 缓存目录不可写导致刷新失败：不抛错、退化为旧快照、index.json 原样', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const first = await frame.handle.ensureFresh(frame.spec);
    const indexFile = join(frame.handle.dir, 'index.json');
    const indexBefore = await readFile(indexFile, 'utf8');

    // 远端变了，但缓存目录不可写：本轮刷新失败，旧快照仍回答。
    await writeFile(join(repo.workDir, 'alpha', 'extra.md'), 'x\n');
    await repo.commitChange({ message: 'change' });
    const modeBefore = (await stat(frame.handle.dir)).mode & 0o777;
    const { chmod } = await import('node:fs/promises');
    await chmod(frame.handle.dir, 0o500);
    let degraded;
    let failure;
    try {
      frame.advance(SOURCE_TTL_MS + 1);
      try {
        degraded = await frame.handle.ensureFresh(frame.spec);
      } catch (error) {
        failure = error;
      }
    } finally {
      await chmod(frame.handle.dir, modeBefore);
    }
    assert.equal(failure, undefined, '非 strict 刷新不把本地失败抛给调用方');
    assert.equal(degraded.head, first.head, '退化成旧快照的 head');
    assert.deepEqual(degraded.skills, first.skills, '退化成旧快照的技能清单');
    assert.equal(await readFile(indexFile, 'utf8'), indexBefore, 'index.json 逐字节未变');
    assert.equal(await readFile(join(frame.handle.repoDir, 'alpha', 'SKILL.md'), 'utf8') !== '', true, '旧 repo/ 还在原位');
    const leftovers = (await readdir(frame.handle.dir)).filter((name) => name.startsWith('.skc-'));
    assert.deepEqual(leftovers, [], '失败不留临时目录');

    // 目录恢复可写后，同一刻的刷新会把新 commit 换进来。
    const refreshed = await frame.handle.ensureFresh(frame.spec);
    assert.notEqual(refreshed.head, first.head, '恢复后下一次刷新拿到新 head');
    assert.deepEqual(refreshed.skills.find((skill) => skill.name === 'alpha').files, ['SKILL.md', 'extra.md'], '新文件进了清单');
  } finally {
    await repo.cleanup();
  }
});

test('K191 remove 删掉整棵缓存目录且不碰 skills/ 与别源缓存', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const { dir, cleanup } = await tempDir();
  try {
    // 共享一个 cache root + 一个 skills root：删源只能动自己那一份缓存。
    const cacheRoot = join(dir, 'dsh-skill-panel', 'git-cache');
    const skillsRoot = join(dir, 'skills');
    await mkdir(join(skillsRoot, 'user-skill'), { recursive: true });
    await writeFile(join(skillsRoot, 'user-skill', 'SKILL.md'), '---\nname: user-skill\n---\n# body\n');

    const mine = cacheFor({ repo, input: 'https://github.com/acme/skills', root: cacheRoot });
    const other = cacheFor({ repo, input: 'https://example.com/team/skills.git', root: cacheRoot });
    await mine.handle.ensureFresh(mine.spec);
    await other.handle.ensureFresh(other.spec);
    assert.notEqual(mine.handle.dir, other.handle.dir, '两个源两份缓存');

    await mine.handle.remove();
    await assert.rejects(stat(mine.handle.dir), (error) => error?.code === 'ENOENT', '被删源的整棵缓存目录不见了');
    assert.equal(await readFile(join(other.handle.dir, 'index.json'), 'utf8') !== '', true, '别源缓存还在');
    assert.equal(await readFile(join(skillsRoot, 'user-skill', 'SKILL.md'), 'utf8') !== '', true, 'skills/ 一点没动');
    assert.deepEqual(await readdir(skillsRoot), ['user-skill'], 'skills/ 的目录清单没变');
    // remove 幂等：已经没了再删一次也不抛。
    await mine.handle.remove();
  } finally {
    await cleanup();
    await repo.cleanup();
  }
});

test('K191 并发 ensureFresh 只克隆一次，两路拿到同一份索引', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills' });
    const [left, right] = await Promise.all([
      frame.handle.ensureFresh(frame.spec),
      frame.handle.ensureFresh(frame.spec),
    ]);
    assert.equal(countOf(frame.calls, 'clone'), 1, '并发两路只克隆一次');
    assert.equal(left.head, right.head, '两路拿到同一个 head');
    assert.deepEqual(left.skills, right.skills, '两路拿到同一份索引');
    assert.equal(left.fetchedAt, right.fetchedAt, '两路同一时刻的快照');
    const leftovers = (await readdir(frame.handle.dir)).filter((name) => name.startsWith('.skc-'));
    assert.deepEqual(leftovers, [], '并发后没有临时目录残留');
  } finally {
    await repo.cleanup();
  }
});

test('K189 versionOf：严格 SemVer 拼 +tree8，否则 git-<tree8>，结果都过 VERSION 语法', () => {
  const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
  const cases = [
    ['1.0.0', '1.0.0+abcdef12'],
    ['0.1.0', '0.1.0+abcdef12'],
    ['12.34.56', '12.34.56+abcdef12'],
    ['1.0.0-rc.1', '1.0.0-rc.1+abcdef12'],
    ['1.0', 'git-abcdef12'],
    ['v1.0.0', 'git-abcdef12'],
    ['1.0.0+build', 'git-abcdef12'],
    ['01.0.0', 'git-abcdef12'],
    ['1.0.0 ', '1.0.0+abcdef12'],
    ['', 'git-abcdef12'],
    [null, 'git-abcdef12'],
    [undefined, 'git-abcdef12'],
    ['1.0.0-', 'git-abcdef12'],
    ['1.2.3-0123.4.5', '1.2.3-0123.4.5+abcdef12'],
  ];
  for (const [declared, expected] of cases) {
    const version = versionOf(declared, 'abcdef12');
    assert.equal(version, expected, `${JSON.stringify(declared)} ⇒ ${expected}`);
    assert.match(version, VERSION, `${version} 过 VERSION 语法`);
  }
  // 超长版本号不进 <v>+tree（加上 +8hex 会破 32 字符上限）。
  assert.equal(versionOf(`${'1'.repeat(23)}.0.0`, 'abcdef12'), 'git-abcdef12', '超长 SemVer 退成 git-<8hex>');
});

/* ------------------------------------------------ v2.1.0 Phase 2 · A1 DNS 复检（K212） */

/**
 * A lookup recording every host it was asked about and answering from a switchable value.
 * @param {{address?: string}} [initial] - the first answer.
 * @returns {{lookup: Function, calls: string[], set: (answer: string) => void}} the fake DNS.
 */
function lookupsFor(initial = {}) {
  const calls = [];
  let answer = initial.address ?? '93.184.216.34';
  return {
    calls,
    lookup: async (host) => {
      calls.push(host);
      if (answer === 'FAIL') throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
      return [{ address: answer, family: 4 }];
    },
    set: (next) => { answer = next; },
  };
}

test('K212 TTL 命中零 lookup、零 git；过 TTL 先 lookup 再 ls-remote', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const dns = lookupsFor();
    const guard = createHostGuard({ lookup: dns.lookup });
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills', assertPublicHost: guard });
    const first = await frame.handle.ensureFresh(frame.spec);
    assert.equal(dns.calls.length, 1, '首次拉取做一次 lookup');
    assert.equal(first.skills.length, 1, '前置：拿到快照');

    const gitAfterFirst = frame.calls.length;
    const cached = await frame.handle.ensureFresh(frame.spec);
    assert.equal(dns.calls.length, 1, 'TTL 命中零 lookup');
    assert.equal(frame.calls.length, gitAfterFirst, 'TTL 命中零 git');
    assert.deepEqual(cached.skills, first.skills, '返回同一份快照');

    frame.advance(SOURCE_TTL_MS + 1);
    await frame.handle.ensureFresh(frame.spec);
    assert.equal(dns.calls.length, 2, '过 TTL 复检一次 lookup');
    assert.equal(countOf(frame.calls, 'ls-remote'), 2, '复检后照常比对 HEAD');
  } finally {
    await repo.cleanup();
  }
});

test('K212 DNS 改私网：有缓存也抛 E_SOURCE_PRIVATE_ADDRESS（不降级、不跑 git）', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const dns = lookupsFor();
    const guard = createHostGuard({ lookup: dns.lookup });
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills', assertPublicHost: guard });
    await frame.handle.ensureFresh(frame.spec);

    dns.set('10.0.0.5');
    frame.advance(SOURCE_TTL_MS + 1);
    const gitBefore = frame.calls.length;
    for (const options of [{}, { strict: true }]) {
      await assert.rejects(
        frame.handle.ensureFresh(frame.spec, options),
        (error) => error?.code === 'E_SOURCE_PRIVATE_ADDRESS',
        `DNS 改私网 ⇒ 有缓存也抛私网码（${JSON.stringify(options)}）`,
      );
    }
    assert.equal(frame.calls.length, gitBefore, '被拒后一个 git 调用都没有');

    // force does not bypass the re-check either.
    dns.set('127.0.0.1');
    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { force: true }),
      (error) => error?.code === 'E_SOURCE_PRIVATE_ADDRESS',
      'force 也不绕过复检',
    );
  } finally {
    await repo.cleanup();
  }
});

test('K212 DNS 解析失败：有缓存且非 strict 降级旧快照；strict 抛 unreachableCode', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const dns = lookupsFor();
    const guard = createHostGuard({ lookup: dns.lookup });
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills', assertPublicHost: guard });
    const first = await frame.handle.ensureFresh(frame.spec);

    dns.set('FAIL');
    frame.advance(SOURCE_TTL_MS + 1);
    const degraded = await frame.handle.ensureFresh(frame.spec);
    assert.deepEqual(degraded.skills, first.skills, '非 strict 降级旧快照');
    assert.equal(degraded.head, first.head, '降级时 head 不变');

    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { strict: true }),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      'strict 抛 E_SOURCE_UNAVAILABLE',
    );
    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { strict: true, unreachableCode: 'E_SOURCE_UNREACHABLE' }),
      (error) => error?.code === 'E_SOURCE_UNREACHABLE',
      '调用方给 unreachableCode 时抛 E_SOURCE_UNREACHABLE',
    );
  } finally {
    await repo.cleanup();
  }
});

test('K212 无缓存时 DNS 解析失败：非 strict 也抛 unreachableCode（没有旧快照可用）', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const dns = lookupsFor();
    dns.set('FAIL');
    const guard = createHostGuard({ lookup: dns.lookup });
    const frame = cacheFor({ repo, input: 'https://github.com/acme/skills', assertPublicHost: guard });
    await assert.rejects(
      frame.handle.ensureFresh(frame.spec, { unreachableCode: 'E_SOURCE_UNREACHABLE' }),
      (error) => error?.code === 'E_SOURCE_UNREACHABLE',
      '没有缓存 ⇒ 上抛 E_SOURCE_UNREACHABLE',
    );
    assert.equal(frame.calls.length, 0, 'DNS 失败时一个 git 调用都没有');
  } finally {
    await repo.cleanup();
  }
});
