/**
 * `lib/market/sources/git-adapter.js` — the MarketSource face of one Git index source.
 *
 * Contract: docs/contracts/data-model.md (the Git skill identity, the index snapshot and
 * the version grammar) and docs/contracts/backend-api.md (the install pipeline and the
 * index-source read semantics); case ids K192 (list / search / detail / publicUrlOf),
 * K193 (plan / fetchFile / the version list), K194 (refresh and the offline degrade).
 *
 * The adapter is driven against a real bare repository through the real cache. What the
 * tests pin is the adapter's own contract: rows from the snapshot, `plan` computed from
 * checked-out files, `fetchFile` serving only manifest paths, and `refresh` comparing
 * HEAD with the remote before cloning.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import { runGit } from '../../lib/local/git.js';
import { createGitSourceAdapter } from '../../lib/market/sources/git-adapter.js';
import { createGitCache, SOURCE_TTL_MS } from '../../lib/market/sources/git-cache.js';
import { labelOf, parseSourceInput, sourceIdOf } from '../../lib/market/sources/git-address.js';
import { decodeCursor } from '../../lib/market/query.js';
import { fileUrlRunner, gitAvailable, makeBareRepo } from '../helpers/git-fixture.mjs';
import { tempDir } from '../helpers/tree.mjs';

/** The clock the adapter tests start at. */
const START = Date.parse('2026-12-02T00:00:00.000Z');

/** The git availability flag: the file's cases skip as a whole without git. */
const gitOk = await gitAvailable();

/**
 * Build one adapter over a bare repository.
 * @param {{repo: object, input: string, root?: string, url?: string}} options - the fixture.
 * @returns {{adapter: object, spec: object, id: string, calls: string[][], root: string,
 *   repoDir: string, advance: (ms: number) => void, now: () => number}} the fixture.
 */
function adapterFor({ repo, input, root, url }) {
  const spec = parseSourceInput(input);
  const id = sourceIdOf(spec);
  const mapped = url ?? repo.url;
  const { run, calls } = fileUrlRunner(runGit, { [spec.url]: mapped });
  let clock = START;
  const now = () => clock;
  const cacheRoot = root ?? join(repo.root, 'home', 'dsh-skill-panel', 'git-cache');
  const cache = createGitCache({ root: cacheRoot, run, now });
  const adapter = createGitSourceAdapter({
    descriptor: { id, ...spec, label: labelOf(spec) },
    cache,
    now,
  });
  return {
    adapter,
    spec,
    id,
    calls,
    root: cacheRoot,
    repoDir: join(cacheRoot, id, 'repo'),
    now,
    advance: (ms) => { clock += ms; },
  };
}

/**
 * Count the calls that ran one subcommand.
 * @param {string[][]} calls - argv log.
 * @param {string} name - subcommand name.
 * @returns {number} the count.
 */
function countOf(calls, name) {
  return calls.filter((argv) => argv.includes(name)).length;
}

test('K192 能力面：Git 适配器不挂 icons / categories / counts，labelKey 是自定义源', async () => {
  const repo = { root: '/nonexistent', url: 'file:///nonexistent' };
  const { adapter } = adapterFor({ repo, input: 'https://github.com/acme/skills' });
  assert.deepEqual(adapter.caps, { search: true, paged: true, categories: false, package: 'files' }, '能力位只开搜索与分页');
  assert.equal(adapter.labelKey, 'market.source.custom', 'labelKey 指向自定义源文案');
  for (const name of ['icons', 'categories', 'counts']) {
    assert.equal(typeof adapter[name], 'undefined', `不挂 ${name}`);
  }
  for (const name of ['list', 'search', 'detail', 'plan', 'fetchFile', 'versions', 'publicUrlOf']) {
    assert.equal(typeof adapter[name], 'function', `有 ${name}`);
  }
});

test('K192 list / search / detail：行形状、分页、关键词过滤与 SKILL.md 概览', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', description: 'Alpha tool.', version: '1.2.3', body: '# Alpha\n\nFirst paragraph of alpha.\n\nMore.\n' },
      { dir: 'beta', name: 'beta', description: 'Beta tool.', files: { 'docs/guide.md': 'guide' } },
      { dir: 'gamma', name: 'gamma', description: 'Nothing shared.' },
    ],
  });
  try {
    const frame = adapterFor({ repo, input: 'https://github.com/acme/skills' });
    const page = await frame.adapter.list({ limit: 2 }, {});
    assert.equal(page.total, 3, 'total 是全量匹配数');
    assert.equal(page.items.length, 2, 'limit 生效');
    assert.equal(typeof page.next, 'string', '还有下一页时给游标');
    const second = await frame.adapter.list({ limit: 2, cursor: decodeCursor(page.next) }, {});
    assert.equal(second.items.length, 1, '第二页只剩一条');
    assert.equal(second.next, null, '末页 next 为 null');
    assert.deepEqual(
      [...page.items, ...second.items].map((item) => item.slug),
      ['alpha', 'beta', 'gamma'],
      '顺序稳定（快照顺序）',
    );

    const alpha = page.items[0];
    assert.equal(alpha.id, `${frame.id}:acme:alpha`, 'item id 是 sourceId:owner:slug');
    assert.equal(alpha.sourceId, frame.id, 'sourceId 是源 id');
    assert.equal(alpha.owner, 'acme', 'owner 是源命名空间');
    assert.equal(alpha.slug, 'alpha', 'slug 是声明名');
    assert.equal(alpha.displayName, 'alpha', 'displayName 是声明名');
    assert.equal(alpha.summary, 'Alpha tool.', '摘要来自 frontmatter');
    assert.equal(alpha.category, null, 'Git 行没有分类');
    assert.equal(alpha.iconUrl, null, 'Git 行没有图标');
    assert.equal(alpha.publisherId, '', 'publisherId 恒空串');
    assert.equal(alpha.packageKind, 'files', '包形态是 files');
    assert.equal(alpha.author, 'acme', 'author 是源命名空间');
    assert.match(alpha.version, /^1\.2\.3\+[0-9a-f]{8}$/, '版本是 <v>+<tree8>');

    const searched = await frame.adapter.search({ keyword: 'BETA', limit: 10 }, {});
    assert.deepEqual(searched.items.map((item) => item.slug), ['beta'], '关键词过滤命中名称与描述，不分大小写');
    assert.equal(searched.total, 1, 'search 的 total 是过滤后的数');
    await assert.rejects(
      frame.adapter.search({ keyword: '   ' }, {}),
      (error) => error?.code === 'E_BAD_QUERY',
      '没关键词的 search 是 400',
    );
    const byCategory = await frame.adapter.list({ category: 'dev-tools' }, {});
    assert.deepEqual(byCategory.items, [], 'Git 源没有分类：给了 category 就不匹配');
    assert.equal(byCategory.total, 0, 'total 0');

    const detail = await frame.adapter.detail({ owner: 'acme', slug: 'alpha' }, {});
    assert.equal(detail.declaredName, 'alpha', 'declaredName 是声明名');
    assert.equal(detail.nameValid, true, '声明名合法');
    assert.equal(detail.item.slug, 'alpha', 'detail 的 item 与行同形');
    assert.match(detail.overview, /First paragraph of alpha\./, '概览取自 SKILL.md 正文');
    assert.equal(detail.filesComplete, true, '文件清单完整');
    assert.deepEqual(
      detail.files.map((file) => file.path).sort(),
      ['SKILL.md'],
      'alpha 只有一个文件',
    );
    assert.equal(typeof detail.files[0].size, 'number', '文件带真实字节数');

    const beta = await frame.adapter.detail({ owner: 'acme', slug: 'beta' }, {});
    assert.deepEqual(
      beta.files.map((file) => file.path).sort(),
      ['SKILL.md', 'docs/guide.md'],
      'beta 的文件清单含嵌套文件',
    );

    await assert.rejects(
      frame.adapter.detail({ owner: 'someone-else', slug: 'alpha' }, {}),
      (error) => error?.code === 'E_NOT_FOUND',
      'owner 不属于本源 ⇒ E_NOT_FOUND',
    );
    await assert.rejects(
      frame.adapter.detail({ owner: 'acme', slug: 'missing' }, {}),
      (error) => error?.code === 'E_NOT_FOUND',
      '没有该技能 ⇒ E_NOT_FOUND',
    );
  } finally {
    await repo.cleanup();
  }
});

test('K193 plan：清单现算 size 与 sha256、要求 SKILL.md、拒软链、拒缓存里没有的文件', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [{ dir: 'alpha', name: 'alpha', version: '2.0.0', description: 'Alpha.', files: { 'notes.md': 'notes body' } }],
  });
  try {
    const frame = adapterFor({ repo, input: 'https://github.com/acme/skills' });
    const plan = await frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: null }, {});
    assert.equal(plan.sourceId, frame.id, 'plan 带 sourceId');
    assert.equal(plan.owner, 'acme', 'plan 带 owner');
    assert.equal(plan.publisherId, '', 'plan 的 publisherId 恒空');
    assert.equal(plan.slug, 'alpha', 'plan 带 slug');
    assert.equal(plan.packageKind, 'files', '包形态 files');
    assert.equal(plan.meta, null, 'Git 包不自带 _meta.json');
    assert.equal(plan.metaBytes, null, '没有 metaBytes');
    assert.match(plan.version, /^2\.0\.0\+[0-9a-f]{8}$/, 'plan 版本与索引一致');
    assert.deepEqual(plan.files.map((file) => file.path).sort(), ['SKILL.md', 'notes.md'], '清单是全部文件');
    const notes = plan.files.find((file) => file.path === 'notes.md');
    assert.equal(notes.size, 'notes body'.length, 'size 是磁盘真实字节数');
    assert.match(notes.sha256, /^[0-9a-f]{64}$/, 'sha256 是 64 位十六进制');
    const cra = await import('node:crypto');
    assert.equal(notes.sha256, cra.createHash('sha256').update('notes body').digest('hex'), 'sha256 与内容对得上');

    // 请求了另一个版本：install 档（update 未传 / false）忽略请求版本、按缓存最新版打包。
    const relaxed = await frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: '9.9.9' }, {});
    assert.equal(relaxed.version, plan.version, 'install 档忽略请求版本，仍返回缓存最新版');
    const relaxedExplicit = await frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: '9.9.9' }, {}, { update: false });
    assert.equal(relaxedExplicit.version, plan.version, 'update:false 同样忽略请求版本');
    // update 档仍严格：版本与缓存不符 ⇒ E_PACKAGE_INVALID。
    await assert.rejects(
      frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: '9.9.9' }, {}, { update: true }),
      (error) => error?.code === 'E_PACKAGE_INVALID',
      'update:true 时版本与缓存不符 ⇒ E_PACKAGE_INVALID',
    );
    const strictSame = await frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: plan.version }, {}, { update: true });
    assert.equal(strictSame.version, plan.version, 'update:true 且版本一致时放行');

    // fetchFile 只认清单上的路径。
    const bytes = await frame.adapter.fetchFile(plan, 'notes.md', {});
    assert.equal(bytes.toString('utf8'), 'notes body', '清单上的文件按字节读回');
    const skillBytes = await frame.adapter.fetchFile(plan, 'SKILL.md', {});
    assert.match(skillBytes.toString('utf8'), /name: alpha/, 'SKILL.md 就是磁盘上的那份');
    for (const path of ['evil.md', '../alpha/notes.md', 'docs/guide.md', '']) {
      await assert.rejects(
        frame.adapter.fetchFile(plan, path, {}),
        (error) => error?.code === 'E_PACKAGE_INVALID',
        `${JSON.stringify(path)} 不在清单里 ⇒ E_PACKAGE_INVALID`,
      );
    }

    // 缓存工作区里的文件被换成软链：plan 拒绝（绝不跟随软链）。
    await rm(join(frame.repoDir, 'alpha', 'notes.md'), { force: true });
    await symlink('SKILL.md', join(frame.repoDir, 'alpha', 'notes.md'));
    await assert.rejects(
      frame.adapter.plan({ owner: 'acme', slug: 'alpha', version: null }, {}),
      (error) => error?.code === 'E_PACKAGE_INVALID',
      '软链文件让 plan 报 E_PACKAGE_INVALID',
    );
  } finally {
    await repo.cleanup();
  }
});

test('K193 versions：强制比对 HEAD 后回一个候选；只改 A 提交后 B 的版本不变', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha.' },
      { dir: 'beta', name: 'beta', version: '1.0.0', description: 'Beta.' },
    ],
  });
  try {
    const frame = adapterFor({ repo, input: 'https://github.com/acme/skills' });
    const beforeAlpha = await frame.adapter.versions({ owner: 'acme', slug: 'alpha' }, {});
    const beforeBeta = await frame.adapter.versions({ owner: 'acme', slug: 'beta' }, {});
    assert.equal(beforeAlpha.namespace, 'acme', 'namespace 是 owner');
    assert.equal(beforeAlpha.resolvedOwner, 'acme', 'resolvedOwner 是 owner');
    assert.equal(beforeAlpha.total, 1, '只有一个候选');
    assert.equal(beforeAlpha.latest, beforeAlpha.versions[0].version, 'latest 取唯一那条');
    assert.equal(beforeAlpha.versions[0].publishedAt, null, 'Git 源没有发布时间');
    assert.equal(beforeAlpha.publisherId, '', 'publisherId 恒空');
    assert.match(beforeAlpha.latest, /^1\.0\.0\+[0-9a-f]{8}$/, '版本带上 tree8');
    assert.equal(countOf(frame.calls, 'ls-remote') >= 2, true, '每次 versions 都跑 ls-remote');

    await mkdir(join(repo.workDir, 'alpha', 'more'), { recursive: true });
    await (await import('node:fs/promises')).writeFile(join(repo.workDir, 'alpha', 'more', 'note.md'), 'x');
    await repo.commitChange({ message: 'alpha only' });

    const afterAlpha = await frame.adapter.versions({ owner: 'acme', slug: 'alpha' }, {});
    const afterBeta = await frame.adapter.versions({ owner: 'acme', slug: 'beta' }, {});
    assert.notEqual(afterAlpha.latest, beforeAlpha.latest, '改过的 A 版本变了');
    assert.equal(afterBeta.latest, beforeBeta.latest, '没改的 B 版本不变');
    assert.equal(afterBeta.versions[0].version, beforeBeta.latest, 'B 的候选仍只有旧版本');
  } finally {
    await repo.cleanup();
  }
});

test('K194 list 的 refresh=1 走 ls-remote；TTL 内普通 list 零 git 调用', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  try {
    const frame = adapterFor({ repo, input: 'https://github.com/acme/skills' });
    await frame.adapter.list({ limit: 10 }, {});
    assert.equal(countOf(frame.calls, 'ls-remote'), 1, '首次 list 比对一次 HEAD');
    assert.equal(countOf(frame.calls, 'clone'), 1, '首次 list 克隆一次');

    const quiet = frame.calls.length;
    await frame.adapter.list({ limit: 10 }, {});
    assert.equal(frame.calls.length, quiet, 'TTL 内的普通 list 零 git 调用');

    const refreshed = await frame.adapter.list({ limit: 10, refresh: true }, {});
    assert.equal(refreshed.items.length, 1, 'refresh=1 仍给出清单');
    assert.equal(countOf(frame.calls, 'ls-remote'), 2, 'refresh=1 走 ls-remote');
    assert.equal(countOf(frame.calls, 'clone'), 1, 'HEAD 未变不重克隆');

    // options.refresh 与 query.refresh 同效（路由把它作为选项传）。
    frame.advance(SOURCE_TTL_MS + 1);
    await frame.adapter.list({ limit: 10 }, { refresh: true });
    assert.equal(countOf(frame.calls, 'ls-remote'), 3, 'options.refresh=1 也走 ls-remote');
    assert.equal(countOf(frame.calls, 'clone'), 1, 'HEAD 未变仍不克隆');
  } finally {
    await repo.cleanup();
  }
});

test('K194 离线：有缓存 list / detail 退化为旧快照，无缓存报 E_SOURCE_UNAVAILABLE', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha tool.' }] });
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'git-cache');
    const frame = adapterFor({ repo, input: 'https://github.com/acme/skills', root });
    const warm = await frame.adapter.list({ limit: 10 }, {});
    assert.equal(warm.items.length, 1, '前置：缓存里有清单');

    // 远端没了，TTL 也过了：list 与 detail 仍从旧快照回答。
    await rm(repo.barePath, { recursive: true, force: true });
    frame.advance(SOURCE_TTL_MS + 1);
    const offline = await frame.adapter.list({ limit: 10 }, {});
    assert.deepEqual(offline.items.map((item) => item.slug), ['alpha'], '离线 list 用旧快照');
    const offlineDetail = await frame.adapter.detail({ owner: 'acme', slug: 'alpha' }, {});
    assert.equal(offlineDetail.declaredName, 'alpha', '离线 detail 用旧快照');
    // versions 是 strict：离线有缓存也要报错，绝不拿旧缓存冒充线上版本。
    await assert.rejects(
      frame.adapter.versions({ owner: 'acme', slug: 'alpha' }, {}),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      'versions 的 strict 比对失败 ⇒ E_SOURCE_UNAVAILABLE',
    );

    // 一个从没缓存过的源，远端也不可达：list 直接 E_SOURCE_UNAVAILABLE。
    const coldRepo = { root: dir, url: 'file:///nonexistent-skc-repo/nope.git' };
    const cold = adapterFor({ repo: coldRepo, input: 'https://github.com/acme/never', root });
    await assert.rejects(
      cold.adapter.list({ limit: 10 }, {}),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      '无缓存的离线 list ⇒ E_SOURCE_UNAVAILABLE',
    );
  } finally {
    await cleanup();
    await repo.cleanup();
  }
});

test('K192 publicUrlOf：GitHub 源指向仓库里的技能目录，缺少技能 / owner 不符 / 没缓存都给 null', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', description: 'Alpha.' },
      { dir: 'skills/pdf', name: 'pdf', description: 'PDF.' },
    ],
  });
  try {
    const plain = adapterFor({ repo, input: 'https://github.com/acme/skills' });
    await plain.adapter.list({ limit: 10 }, {});
    assert.equal(
      await plain.adapter.publicUrlOf({ slug: 'alpha', ownerHandle: 'acme' }),
      'https://github.com/acme/skills/tree/HEAD/alpha',
      '默认 ref 用 HEAD，路径拼技能目录',
    );
    assert.equal(
      await plain.adapter.publicUrlOf({ slug: 'alpha', owner: 'acme' }),
      'https://github.com/acme/skills/tree/HEAD/alpha',
      'ownerHandle 缺失时用 owner',
    );
    assert.equal(await plain.adapter.publicUrlOf({ slug: 'missing', ownerHandle: 'acme' }), null, '技能不在快照 ⇒ null');
    assert.equal(await plain.adapter.publicUrlOf({ slug: 'alpha', ownerHandle: 'other' }), null, 'owner 不符 ⇒ null');
    assert.equal(await plain.adapter.publicUrlOf({ ownerHandle: 'acme' }), null, '没有 slug ⇒ null');

    const pinned = adapterFor({ repo, input: 'https://github.com/acme/skills/tree/main/skills', root: plain.root });
    await pinned.adapter.list({ limit: 10 }, {});
    const spec = pinned.spec;
    assert.equal(spec.subdir, 'skills', '前置：这源带 subdir');
    assert.equal(
      await pinned.adapter.publicUrlOf({ slug: 'pdf', ownerHandle: 'acme' }),
      'https://github.com/acme/skills/tree/main/skills/pdf',
      '带 ref 与 subdir 的源 URL 逐段拼出',
    );

    // 通用主机：publicUrlOf 给仓库地址本身（没有 tree 概念）。
    const generic = adapterFor({ repo, input: 'https://example.com/team/skills.git', root: plain.root });
    await generic.adapter.list({ limit: 10 }, {});
    assert.equal(
      await generic.adapter.publicUrlOf({ slug: 'alpha', ownerHandle: 'team' }),
      'https://example.com/team/skills',
      '通用主机给仓库 URL',
    );

    // 冷缓存（没有 index.json）：null，而不是抛错。
    const cold = adapterFor({ repo, input: 'https://github.com/acme/skills/tree/dev', root: join(plain.root, 'nope') });
    assert.equal(await cold.adapter.publicUrlOf({ slug: 'alpha', ownerHandle: 'acme' }), null, '没快照 ⇒ null');
  } finally {
    await repo.cleanup();
  }
});
