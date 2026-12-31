/**
 * `market/sources` routes and the Git index source end to end: real bare repositories,
 * the real route table, a fake upstream `io` and a fake DNS lookup.
 *
 * Contract: docs/contracts/backend-api.md (the index-source read/write routes, the add
 * and remove chains, the install pipeline) and docs/contracts/data-model.md (the Git
 * skill identity and the version list); case ids K195 (the read/write route surface),
 * K196 (add / list / detail / remove / re-add), K197 (every refusal and the guards),
 * K198 (install, update and the public URL through the Git source), K209 (PATCH hiding a
 * built-in source), K210 (the pathname check and the PATCH body fences), K211 (the JSON
 * index source end to end: POST, list/detail/versions/install/update, digest refusal).
 *
 * The mount helper dispatches the way the host WebServer does: the exact table first by
 * pathname, then the longest prefix, method-agnostic; the single `market/sources` prefix
 * route therefore answers GET, POST and DELETE on the same path.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ROUTES, makeRoutes } from '../../lib/routes.js';
import { runGit } from '../../lib/local/git.js';
import { makeMarketDeps } from '../../lib/market/sources/index.js';
import { parseSourceInput, sourceIdOf } from '../../lib/market/sources/git-address.js';
import { jsonSourceIdOf } from '../../lib/market/sources/json-address.js';
import { sourceFile } from '../../lib/market/sources/store.js';
import { storeFile } from '../../lib/market/store.js';
import { identityKeyOf, slugKeyOf } from '../../lib/market/identity.js';
import { LOOPBACK_HEADERS, callRoute } from '../helpers/http.mjs';
import { fileUrlRunner, gitAvailable, makeBareRepo } from '../helpers/git-fixture.mjs';
import { tempDir } from '../helpers/tree.mjs';

/** The clock every route call is pinned to. */
const NOW = () => Date.parse('2026-12-03T00:00:00.000Z');

/** The public spellings the tests add; each is rewritten to a local bare repository. */
const ACME = 'acme/skills';
const OTHER = 'other-org/skills';

/** Whether git is usable; a skipped file keeps the suite honest on a box without git. */
const gitOk = await gitAvailable();

/**
 * A fake upstream client that records every call and refuses to answer.
 * A Git source must never touch it: the tests assert the call list stays empty.
 * @returns {{calls: string[], getJson: Function, getBytes: Function}} the io fake.
 */
function fakeIo() {
  const calls = [];
  const refuse = (name) => async (target) => {
    calls.push(`${name}:${String(target)}`);
    throw Object.assign(new Error('the upstream is not reachable in this test'), { code: 'E_SOURCE_UNAVAILABLE' });
  };
  return { calls, getJson: refuse('getJson'), getBytes: refuse('getBytes') };
}

/**
 * Hash a directory tree: every regular file's relative path, size and sha256.
 * @param {string} root - the directory.
 * @returns {Promise<Record<string, string>>} `path` → `size:sha256`.
 */
async function snapshotTree(root) {
  const out = {};
  const walk = async (dir, prefix) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((left, right) => (left.name < right.name ? -1 : 1))) {
      const abs = join(dir, entry.name);
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(abs, rel);
        continue;
      }
      if (entry.isSymbolicLink()) {
        out[rel] = 'symlink';
        continue;
      }
      const bytes = await readFile(abs);
      out[rel] = `${bytes.length}:${createHash('sha256').update(bytes).digest('hex')}`;
    }
  };
  await walk(root, '');
  return out;
}

/**
 * The route the host WebServer would pick for one pathname: exact table first, then the
 * longest prefix, method-agnostic.
 * @param {object[]} routes - the registered routes.
 * @param {string} pathname - request path.
 * @returns {object|undefined} the handler route.
 */
function routeFor(routes, pathname) {
  const exact = routes.find((route) => route.kind === 'exact' && route.path === pathname);
  if (exact !== undefined) return exact;
  let best;
  for (const route of routes) {
    if (route.kind !== 'prefix') continue;
    if (pathname !== route.path && !pathname.startsWith(`${route.path}/`)) continue;
    if (best === undefined || route.path.length > best.path.length) best = route;
  }
  return best;
}

/**
 * Mount the market routes over a temp home, a fake io, a fake DNS lookup and a git
 * runner that rewrites. public URLs to local bare repositories.
 * @param {{urls?: Record<string, string>}} [options] - public URL → `file://` bare repository.
 * @returns {Promise<{dshHome: string, skillsRoot: string, routes: object[], market: object,
 *   io: object, lookupCalls: string[], gitCalls: string[][], call: Function,
 *   close: () => Promise<void>}>} the mounted routes.
 */
async function mount(options = {}) {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const io = fakeIo();
  const urlMap = options.urls ?? {};
  const { run, calls } = fileUrlRunner(runGit, urlMap);
  const lookupCalls = [];
  const lookup = options.lookup ?? (async (host) => {
    lookupCalls.push(host);
    return [{ address: '93.184.216.34', family: 4 }];
  });
  const httpCalls = [];
  const http = options.http === undefined ? undefined : { getRaw: recordingRaw(options.http, httpCalls) };
  const market = makeMarketDeps({
    dshHome: dir,
    skillsRoot,
    io,
    git: { run },
    lookup,
    now: NOW,
    ...(http === undefined ? {} : { http }),
  });
  const routes = makeRoutes({}, {
    dshHome: dir,
    skillsRoot,
    version: '9.9.9-test',
    registry: undefined,
    sessions: undefined,
    logger: { warn: () => {} },
    market,
  });
  const call = (method, path, callOptions = {}) => dispatch(routes, method, path, callOptions);
  return {
    dshHome: dir,
    skillsRoot,
    routes,
    market,
    io,
    urlMap,
    lookupCalls,
    httpCalls,
    gitCalls: calls,
    call,
    close: cleanup,
  };
}

/**
 * Wrap a route-table `getRaw` so every call is recorded and an over-limit body throws the
 * way `upstream.getRaw` does.
 * @param {Record<string, any>} routes - URL → response (or function of opts).
 * @param {string[]} calls - call log.
 * @returns {Function} the raw client.
 */
function recordingRaw(routes, calls) {
  return async (url, opts) => {
    calls.push(url);
    const route = routes[url];
    if (route === undefined) {
      throw Object.assign(new Error(`no route for ${url}`), { code: 'E_SOURCE_UNAVAILABLE' });
    }
    const answer = typeof route === 'function' ? await route(opts) : route;
    if (opts?.maxBytes !== undefined && answer.body.length > opts.maxBytes) {
      throw Object.assign(new Error('too large'), { code: 'E_SOURCE_TOO_LARGE' });
    }
    return answer;
  };
}

/**
 * One mock HTTP response.
 * @param {number} status - HTTP status.
 * @param {string|Buffer} body - the body.
 * @param {Record<string, string>} [headers] - response headers.
 * @returns {{status: number, headers: Record<string, string>, body: Buffer}} the response.
 */
function reply(status, body, headers = {}) {
  return { status, headers, body: Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8') };
}

/** The JSON index URL the JSON-source tests serve. */
const JSON_INDEX = 'https://agentskills.io/.well-known/agent-skills/index.json';

/** One JSON-index skill body (with frontmatter). */
const JSON_ALPHA = '---\nname: alpha\nversion: 1.0.0\ndescription: Alpha skill.\n---\n# Alpha\n\nAlpha body.\n';

/**
 * The route table for one JSON index source listing alpha (a single skill-md entry).
 * @param {{skills?: object[], alphaBody?: string, indexUrl?: string}} [options] - overrides.
 * @returns {Record<string, any>} the routes.
 */
function jsonRoutes(options = {}) {
  const indexUrl = options.indexUrl ?? JSON_INDEX;
  const alphaUrl = 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md';
  const body = options.alphaBody ?? JSON_ALPHA;
  const digest = `sha256:${createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex')}`;
  return {
    [indexUrl]: reply(200, JSON.stringify({
      skills: options.skills ?? [{ name: 'alpha', type: 'skill-md', url: alphaUrl, description: 'Alpha skill.', digest }],
    })),
    [alphaUrl]: reply(200, body),
  };
}

/**
 * Dispatch one request through the host's matching order.
 * @param {object[]} routes - the registered routes.
 * @param {string} method - HTTP method.
 * @param {string} path - URL.
 * @param {{body?: unknown, headers?: object, remoteAddress?: string}} [options] - request shape.
 * @returns {Promise<object>} the recorded response.
 */
async function dispatch(routes, method, path, options = {}) {
  const pathname = new URL(path, 'http://localhost').pathname;
  const route = routeFor(routes, pathname);
  if (route === undefined) return { status: 404, headers: {}, body: '', json: null, frames: [] };
  const headers = { ...LOOPBACK_HEADERS, ...(options.headers ?? {}) };
  let body;
  if (options.body !== undefined) {
    body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  return callRoute(route, {
    method,
    url: path,
    headers,
    body,
    remoteAddress: options.remoteAddress ?? '127.0.0.1',
  });
}

/**
 * Build a query string from a record.
 * @param {string} route - the route path.
 * @param {Record<string, string|number>} [params] - the query parameters.
 * @returns {string} the URL.
 */
function at(route, params) {
  if (params === undefined) return route;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) search.set(key, String(value));
  return `${route}?${search.toString()}`;
}

/**
 * The source id of one public address.
 * @param {string} input - the address.
 * @returns {string} the `src-…` id.
 */
function idOf(input) {
  return sourceIdOf(parseSourceInput(input));
}

/**
 * Add one source through the route and return its row (failing the test when refused).
 * @param {object} mounted - the mount.
 * @param {string} url - the address.
 * @returns {Promise<{response: object, row: object}>} the response and the row.
 */
async function addSource(mounted, url) {
  const response = await mounted.call('POST', ROUTES.marketSources, { body: { url } });
  return { response, row: response.json?.data?.source };
}

/**
 * Install one skill from a source through the market/install route.
 * @param {object} mounted - the mount.
 * @param {{source: string, owner: string, slug: string}} ref - the identity.
 * @returns {Promise<{response: object, version: string}>} the response and the planned version.
 */
async function installSkill(mounted, ref) {
  const detail = await mounted.call('GET', at(ROUTES.marketDetail, {
    source: ref.source,
    owner: ref.owner,
    slug: ref.slug,
  }));
  assert.equal(detail.status, 200, `detail 200 for ${ref.slug}: ${detail.body}`);
  const version = detail.json.data.item.version;
  const response = await mounted.call('POST', ROUTES.marketInstall, {
    body: { source: ref.source, owner: ref.owner, slug: ref.slug, version },
  });
  return { response, version };
}

test('K195 market/sources 只注册一条 prefix 路由（同一 path 分派 GET / POST / DELETE），GET 空表带上限', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    const sources = mounted.routes.filter((route) => route.path === ROUTES.marketSources);
    assert.equal(sources.length, 1, 'market/sources 只有一条注册');
    assert.equal(sources[0].kind, 'prefix', '它是 prefix 路由');
    const others = mounted.routes.filter((route) => route.kind === 'exact');
    assert.equal(others.length, 15, '其余十五条都是 exact（本地面 7 + 市场面 8）');
    assert.equal(routeFor(mounted.routes, ROUTES.marketSources), sources[0], '宿主按 pathname 命中它');

    const response = await mounted.call('GET', ROUTES.marketSources);
    assert.equal(response.status, 200, 'GET 200');
    assert.deepEqual(response.json.data, {
      sources: [],
      builtins: [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }],
      limits: { maxSources: 20, maxUrl: 512 },
    }, '空表、两个内置源（都可见）与上限（20 个源 / 512 字符）');
  } finally {
    await mounted.close();
  }
});

test('K195 有行：POST 成功后 GET market/sources 列出 row（id/url/ref/subdir/owner/label/address）', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'skills/alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const { response, row } = await addSource(mounted, 'https://github.com/acme/skills/tree/main/skills');
    assert.equal(response.status, 200, 'POST 200');
    assert.equal(response.json.code, 'OK', '信封 code OK');
    assert.equal(row.id, idOf('https://github.com/acme/skills/tree/main/skills'), 'row.id 是确定性 id');
    assert.deepEqual(row, {
      id: row.id,
      kind: 'git',
      url: 'https://github.com/acme/skills',
      ref: 'main',
      subdir: 'skills',
      owner: 'acme',
      label: 'acme/skills@main#skills',
      address: 'https://github.com/acme/skills/tree/main/skills',
    }, 'row 八键（含 kind），label / address 现算');

    const list = await mounted.call('GET', ROUTES.marketSources);
    assert.equal(list.status, 200, 'GET 200');
    assert.deepEqual(list.json.data.sources, [row], 'GET 列出同一行（按添加序）');
    assert.deepEqual(list.json.data.limits, { maxSources: 20, maxUrl: 512 }, '上限随 GET 出');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 POST 成功：写 sources.json、建 git-cache/<id>/index.json、bootstrap.sources 含自定义描述符', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const { response, row } = await addSource(mounted, ACME);
    assert.equal(response.status, 200, `POST 200: ${response.body}`);

    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.equal(ledger.schemaVersion, 1, 'sources.json schemaVersion 1');
    assert.equal(ledger.sources.length, 1, 'ledger 一条');
    assert.deepEqual(ledger.sources[0], {
      id: row.id,
      kind: 'git',
      url: 'https://github.com/acme/skills',
      ref: '',
      subdir: '',
      owner: 'acme',
      addedAt: NOW(),
    }, 'ledger 记录七键（含 kind）；显示文本不落盘');
    assert.deepEqual(ledger.hiddenBuiltins, [], 'hiddenBuiltins 缺省是空数组');

    const index = JSON.parse(await readFile(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', row.id, 'index.json'), 'utf8'));
    assert.equal(index.skills.length, 1, '缓存索引里有一个技能');
    assert.equal(index.skills[0].name, 'alpha', '技能名来自 frontmatter');
    assert.equal(await readFile(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', row.id, 'repo', 'alpha', 'SKILL.md'), 'utf8') !== '', true, 'repo/ 落在缓存里');

    const boot = await mounted.call('GET', ROUTES.marketBootstrap);
    assert.equal(boot.status, 200, 'bootstrap 200');
    assert.deepEqual(boot.json.data.sources, [
      { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
      { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      {
        id: row.id,
        label: 'acme/skills',
        url: 'https://github.com/acme/skills',
        custom: true,
        hasCategories: false,
        packageKind: 'files',
      },
    ], 'bootstrap 的两个内置 scope 在前，自定义源在后（描述符带 label/url/custom）');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 bootstrap?source=src-* 返回空分类且零上游 io 调用；list 走自定义源且同样零 io 调用', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha tool.' },
      { dir: 'beta', name: 'beta', version: '1.0.0', description: 'Beta tool.' },
    ],
  });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const before = mounted.io.calls.length;

    const boot = await mounted.call('GET', at(ROUTES.marketBootstrap, { source: id }));
    assert.equal(boot.status, 200, 'bootstrap?source=src-* 200');
    assert.equal(boot.json.data.source, id, 'source 回显');
    assert.deepEqual(boot.json.data.categories, [], '自定义源没有分类：categories 是空数组');
    assert.equal(boot.json.data.categoriesOk, false, '没有分类能力 ⇒ categoriesOk false');
    assert.equal(boot.json.data.total, null, '没有计数能力 ⇒ total null');
    assert.equal(boot.json.data.countsOk, false, 'countsOk false');
    assert.equal(mounted.io.calls.length, before, 'bootstrap 一个上游 io 调用都没有');

    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    assert.equal(list.status, 200, 'list 200');
    assert.deepEqual(list.json.data.items.map((item) => item.slug), ['alpha', 'beta'], 'list 走自定义源（快照顺序）');
    assert.equal(list.json.data.source, id, 'source 回显');
    assert.equal(list.json.data.items[0].sourceId, id, 'item 带 sourceId');
    assert.match(list.json.data.items[0].version, /^[0-9]+\.[0-9]+\.[0-9]+\+[0-9a-f]{8}$/, 'item 带 <v>+<tree8> 版本');
    assert.equal(mounted.io.calls.length, before, 'list 也零 io 调用');

    const search = await mounted.call('GET', at(ROUTES.marketList, { source: id, keyword: 'beta' }));
    assert.equal(search.status, 200, 'search 200');
    assert.deepEqual(search.json.data.items.map((item) => item.slug), ['beta'], 'search 走自定义源的 search');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 detail?source=src-* 返回 SKILL.md 概览与文件清单', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [{
      dir: 'alpha',
      name: 'alpha',
      description: 'Alpha tool.',
      body: '# Alpha\n\nAlpha body paragraph.\n',
      files: { 'notes.md': 'notes' },
    }],
  });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const before = mounted.io.calls.length;
    const detail = await mounted.call('GET', at(ROUTES.marketDetail, { source: id, owner: 'acme', slug: 'alpha' }));
    assert.equal(detail.status, 200, `detail 200: ${detail.body}`);
    const data = detail.json.data;
    assert.equal(data.declaredName, 'alpha', 'declaredName');
    assert.equal(data.nameValid, true, 'nameValid');
    assert.equal(data.installTo, join(mounted.skillsRoot, 'alpha'), 'installTo 是 skillsRoot/<name>');
    assert.match(data.overview, /Alpha body paragraph\./, '概览来自 SKILL.md 正文');
    assert.deepEqual(data.files.map((file) => file.path).sort(), ['SKILL.md', 'notes.md'], '文件清单');
    assert.equal(data.filesComplete, true, 'filesComplete');
    assert.equal(data.item.slug, 'alpha', 'item 是行形状');
    assert.equal(data.iconUrl, null, 'Git 行没有图标');
    assert.equal(mounted.io.calls.length, before, 'detail 零 io 调用');

    const gone = await mounted.call('GET', at(ROUTES.marketDetail, { source: id, owner: 'acme', slug: 'missing' }));
    assert.equal(gone.status, 404, '快照里没有的技能 404');
    assert.equal(gone.json.code, 'E_NOT_FOUND', 'E_NOT_FOUND');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 DELETE 存在：200 + 删 git-cache/<id> + skills/ 快照逐文件一致 + bootstrap 不再含该源', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const { row } = await addSource(mounted, ACME);
    // A user skill that must survive the removal byte for byte.
    await mkdir(join(mounted.skillsRoot, 'user-skill'), { recursive: true });
    await writeFile(join(mounted.skillsRoot, 'user-skill', 'SKILL.md'), '---\nname: user-skill\n---\n# body\n');
    const before = await snapshotTree(mounted.skillsRoot);

    const response = await mounted.call('DELETE', `${ROUTES.marketSources}/${row.id}`);
    assert.equal(response.status, 200, `DELETE 200: ${response.body}`);
    assert.deepEqual(response.json.data, { removed: row.id }, '回 removed id');

    const cacheDir = join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', row.id);
    await assert.rejects(stat(cacheDir), (error) => error?.code === 'ENOENT', 'git-cache/<id> 整棵删掉');
    assert.deepEqual(await snapshotTree(mounted.skillsRoot), before, 'skills/ 逐文件一致（一字节都不动）');

    const list = await mounted.call('GET', ROUTES.marketSources);
    assert.deepEqual(list.json.data.sources, [], 'GET sources 空了');
    const boot = await mounted.call('GET', ROUTES.marketBootstrap);
    assert.equal(boot.json.data.sources.some((source) => source.id === row.id), false, 'bootstrap.sources 不再含该源');
    assert.equal(boot.json.data.sources.length, 2, '只剩两个内置 scope（all 已下线）');

    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.deepEqual(ledger.sources, [], 'sources.json 里也没有了');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 DELETE 不存在 → 404 E_SOURCE_NOT_FOUND；坏 id → 400 E_BAD_QUERY（含空 id / 大写 / 非 src 形态）', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    const missing = await mounted.call('DELETE', `${ROUTES.marketSources}/src-0123456789ab`);
    assert.equal(missing.status, 404, '形状合法但没配过 ⇒ 404');
    assert.equal(missing.json.code, 'E_SOURCE_NOT_FOUND', 'E_SOURCE_NOT_FOUND（不是 E_SOURCE_GONE）');

    for (const bad of ['not-an-id', 'src-123', 'src-XYZ0123456789', 'src-0123456789abc', 'src-0123456789ab-extra']) {
      const response = await mounted.call('DELETE', `${ROUTES.marketSources}/${bad}`);
      assert.equal(response.status, 400, `${bad} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', `${bad} ⇒ E_BAD_QUERY`);
    }
    const empty = await mounted.call('DELETE', `${ROUTES.marketSources}/`);
    assert.equal(empty.status, 400, '空 id ⇒ 400');
    assert.equal(empty.json.code, 'E_BAD_QUERY', '空 id ⇒ E_BAD_QUERY');
  } finally {
    await mounted.close();
  }
});

test('K197 POST 重复 → 409 E_SOURCE_DUPLICATE，且配置与缓存原样', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    await addSource(mounted, ACME);
    const ledgerBefore = await readFile(sourceFile(mounted.dshHome), 'utf8');
    const again = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://github.com/acme/skills/' } });
    assert.equal(again.status, 409, '同一源换个写法再去 ⇒ 409');
    assert.equal(again.json.code, 'E_SOURCE_DUPLICATE', 'E_SOURCE_DUPLICATE');
    assert.equal(await readFile(sourceFile(mounted.dshHome), 'utf8'), ledgerBefore, 'sources.json 逐字节未变');
    const list = await mounted.call('GET', ROUTES.marketSources);
    assert.equal(list.json.data.sources.length, 1, '仍然只有一条');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K197 POST 上限 → 409 E_SOURCE_LIMIT（已配 20 个源时第 21 个被拒，且不跑 git）', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': 'file:///nonexistent' } });
  try {
    // 20 个已配源（地址各不相同，配置由 ledger 直写，避免真克隆 20 次）。
    const records = [];
    for (let index = 0; index < 20; index += 1) {
      const spec = parseSourceInput(`https://github.com/acme/repo-${index}`);
      records.push({ id: sourceIdOf(spec), url: spec.url, ref: '', subdir: '', owner: 'acme', addedAt: index });
    }
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(sourceFile(mounted.dshHome), JSON.stringify({ schemaVersion: 1, sources: records }, null, 2));
    // 缓存 stamp 变了，registry 会重新读 ledger。
    mounted.gitCalls.length = 0;

    const response = await mounted.call('POST', ROUTES.marketSources, { body: { url: ACME } });
    assert.equal(response.status, 409, `第 21 个源 ⇒ 409: ${response.body}`);
    assert.equal(response.json.code, 'E_SOURCE_LIMIT', 'E_SOURCE_LIMIT');
    assert.equal(mounted.gitCalls.length, 0, '上限检查在任何 git 调用之前');
    assert.equal(JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8')).sources.length, 20, '配置仍是 20 条');
  } finally {
    await mounted.close();
  }
});

test('K197 POST 不可达 → 502 E_SOURCE_UNREACHABLE，不写配置不留缓存', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': 'file:///nonexistent-skc-remote/nope.git' } });
  try {
    const id = idOf(ACME);
    const response = await mounted.call('POST', ROUTES.marketSources, { body: { url: ACME } });
    assert.equal(response.status, 502, `不可达 ⇒ 502: ${response.body}`);
    assert.equal(response.json.code, 'E_SOURCE_UNREACHABLE', 'E_SOURCE_UNREACHABLE');
    assert.equal(response.json.data, null, '不可达没有 data');
    await assert.rejects(stat(sourceFile(mounted.dshHome)), (error) => error?.code === 'ENOENT', '没有写 sources.json');
    await assert.rejects(
      stat(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', id)),
      (error) => error?.code === 'ENOENT',
      '没有留下 git-cache/<id>',
    );
    const list = await mounted.call('GET', ROUTES.marketSources);
    assert.deepEqual(list.json.data.sources, [], 'GET sources 仍是空表');
  } finally {
    await mounted.close();
  }
});

test('K197 POST 没有合法技能 → 422 E_SOURCE_EMPTY，不写配置不留缓存', { skip: !gitOk && 'git 不可用' }, async () => {
  // 一个没有 SKILL.md 的仓库，一个只有非法声明名的仓库：都算「无合法技能」。
  const noSkill = await makeBareRepo({ extra: { 'README.md': 'nothing here\n' } });
  const badName = await makeBareRepo({ skills: [{ dir: 'weird', name: 'Not Kebab Case', description: 'Bad name.' }] });
  const mounted = await mount({
    urls: {
      'https://github.com/acme/skills': noSkill.url,
      'https://github.com/other-org/skills': badName.url,
    },
  });
  try {
    for (const url of [ACME, OTHER]) {
      const id = idOf(url);
      const response = await mounted.call('POST', ROUTES.marketSources, { body: { url } });
      assert.equal(response.status, 422, `${url} ⇒ 422: ${response.body}`);
      assert.equal(response.json.code, 'E_SOURCE_EMPTY', `${url} ⇒ E_SOURCE_EMPTY`);
      await assert.rejects(stat(sourceFile(mounted.dshHome)), (error) => error?.code === 'ENOENT', `${url}: 没有写配置`);
      await assert.rejects(
        stat(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', id)),
        (error) => error?.code === 'ENOENT',
        `${url}: 缓存已删`,
      );
      const names = await readdir(mounted.dshHome);
      assert.equal(names.includes('sources.json'), false, `${url}: 根本没有 sources.json`);
    }
  } finally {
    await mounted.close();
    await noSkill.cleanup();
    await badName.cleanup();
  }
});

test('K197 非法地址与私网：400 输入错误 / E_SOURCE_SCHEME_FORBIDDEN / E_SOURCE_PRIVATE_ADDRESS（字面量与 DNS 解析两条路）', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount({
    urls: { 'https://github.com/acme/skills': 'file:///nonexistent-repo' },
  });
  try {
    const invalid = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'not a repo' } });
    assert.equal(invalid.status, 400, '非法地址 400');
    assert.equal(invalid.json.code, 'E_SOURCE_INPUT_INVALID', 'E_SOURCE_INPUT_INVALID');

    const scheme = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'http://github.com/acme/skills' } });
    assert.equal(scheme.status, 400, 'http 400');
    assert.equal(scheme.json.code, 'E_SOURCE_SCHEME_FORBIDDEN', 'E_SOURCE_SCHEME_FORBIDDEN');

    const literal = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://127.0.0.1/tools/repo.git' } });
    assert.equal(literal.status, 400, '回环字面量 400');
    assert.equal(literal.json.code, 'E_SOURCE_PRIVATE_ADDRESS', 'E_SOURCE_PRIVATE_ADDRESS');

    const priv = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://10.1.2.3/tools/repo.git' } });
    assert.equal(priv.json.code, 'E_SOURCE_PRIVATE_ADDRESS', '10/8 段同样拒绝');

    // 域名解析到私网地址：DNS lookup 之后拒绝，且一个 git 调用都没有。
    const resolved = await mountWithLookup(async (host) => {
      assert.equal(host, 'private.example.com', 'lookup 的 host 是规范化过的域名');
      return [{ address: '10.0.0.7', family: 4 }];
    });
    try {
      const response = await resolved.call('POST', ROUTES.marketSources, { body: { url: 'https://private.example.com/tools/repo.git' } });
      assert.equal(response.status, 400, `DNS 解析到私网 ⇒ 400: ${response.body}`);
      assert.equal(response.json.code, 'E_SOURCE_PRIVATE_ADDRESS', 'E_SOURCE_PRIVATE_ADDRESS');
      assert.equal(resolved.gitCalls.length, 0, 'DNS 拒掉后没有跑 git');
      await assert.rejects(stat(sourceFile(resolved.dshHome)), (error) => error?.code === 'ENOENT', '没有写配置');
    } finally {
      await resolved.close();
    }
  } finally {
    await mounted.close();
  }
});

/**
 * A mount whose DNS lookup answers privately, and whose git runner records and refuses.
 * @param {(host: string) => Promise<object[]>} lookup - the lookup.
 * @returns {Promise<object>} the mounted routes.
 */
async function mountWithLookup(lookup) {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const io = fakeIo();
  const gitCalls = [];
  const run = async (argv) => {
    gitCalls.push(argv);
    throw Object.assign(new Error('git must not run for a private host'), { code: 'ENOENT' });
  };
  const market = makeMarketDeps({ dshHome: dir, skillsRoot, io, git: { run }, lookup, now: NOW });
  const routes = makeRoutes({}, {
    dshHome: dir,
    skillsRoot,
    version: '9.9.9-test',
    registry: undefined,
    sessions: undefined,
    logger: { warn: () => {} },
    market,
  });
  return {
    dshHome: dir,
    skillsRoot,
    routes,
    market,
    io,
    gitCalls,
    call: (method, path, callOptions = {}) => dispatch(routes, method, path, callOptions),
    close: cleanup,
  };
}

test('K197 守卫：跨站 Origin ⇒ 403；非 loopback ⇒ 403；方法不对 ⇒ 405；都不产生副作用', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const cross = await mounted.call('POST', ROUTES.marketSources, {
      body: { url: ACME },
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(cross.status, 403, '跨站 Origin ⇒ 403');
    assert.equal(cross.json.code, 'E_FORBIDDEN', 'E_FORBIDDEN');
    await assert.rejects(stat(sourceFile(mounted.dshHome)), (error) => error?.code === 'ENOENT', '跨站写没有落盘');

    const remote = await mounted.call('POST', ROUTES.marketSources, {
      body: { url: ACME },
      remoteAddress: '203.0.113.9',
    });
    assert.equal(remote.status, 403, '非 loopback ⇒ 403');
    assert.equal(remote.json.code, 'E_FORBIDDEN', 'E_FORBIDDEN（loopback 围栏）');
    const remoteGet = await mounted.call('GET', ROUTES.marketSources, { remoteAddress: '203.0.113.9' });
    assert.equal(remoteGet.status, 403, 'GET 也过同一道围栏');

    for (const method of ['PUT', 'HEAD']) {
      const wrong = await mounted.call(method, ROUTES.marketSources, { body: { url: ACME } });
      assert.equal(wrong.status, 405, `${method} ⇒ 405`);
      assert.equal(wrong.json.code, 'E_METHOD', `${method} ⇒ E_METHOD`);
    }
    // Phase 2：PATCH 是允许的方法，但 body 必须是 {id: skillhub|clawhub, hidden: boolean}。
    const wrongPatchBody = await mounted.call('PATCH', ROUTES.marketSources, { body: { url: ACME } });
    assert.equal(wrongPatchBody.status, 400, 'PATCH 坏 body ⇒ 400');
    assert.equal(wrongPatchBody.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    // PATCH 只收精确 pathname：/sources/<id> 落进子路径拒绝。
    const wrongOnId = await mounted.call('PATCH', `${ROUTES.marketSources}/src-0123456789ab`, { body: { id: 'skillhub', hidden: true } });
    assert.equal(wrongOnId.status, 400, 'PATCH /sources/<id> ⇒ 400（PATCH 只收精确路径）');
    assert.equal(wrongOnId.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    assert.equal(mounted.gitCalls.length, 0, '所有被拒的请求都没跑 git');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K197 并发 POST：两个不同的源同时提交，至少一个 429 E_INSTALL_BUSY（写锁 key 是 market-sources）', { skip: !gitOk && 'git 不可用' }, async () => {
  const first = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const second = await makeBareRepo({ skills: [{ dir: 'beta', name: 'beta', description: 'Beta.' }] });
  const mounted = await mount({
    urls: { 'https://github.com/acme/skills': first.url, 'https://github.com/other-org/skills': second.url },
  });
  try {
    const [left, right] = await Promise.all([
      mounted.call('POST', ROUTES.marketSources, { body: { url: ACME } }),
      mounted.call('POST', ROUTES.marketSources, { body: { url: OTHER } }),
    ]);
    const statuses = [left.status, right.status].sort((a, b) => a - b);
    assert.equal(statuses.filter((status) => status === 429).length >= 1, true, `并发两路至少一路 429（实际 ${statuses.join('/')}）`);
    assert.equal(statuses.includes(200), true, `另一路成功（实际 ${statuses.join('/')}）`);
    const busy = left.status === 429 ? left : right;
    assert.equal(busy.json.code, 'E_INSTALL_BUSY', '429 的码是 E_INSTALL_BUSY');
    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.equal(ledger.sources.length, 1, '只落了一路');
  } finally {
    await mounted.close();
    await first.cleanup();
    await second.cleanup();
  }
});

test('K198 安装：_meta.json 八键（schemaVersion 2 / source=src-*）、installed.json 有记录、installed 三表认领', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [{ dir: 'alpha', name: 'alpha', version: '1.4.0', description: 'Alpha.', files: { 'notes.md': 'notes' } }],
  });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const { response, version } = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    assert.equal(response.status, 200, `install 200: ${response.body}`);
    const data = response.json.data;
    assert.equal(data.name, 'alpha', 'install 结果带 name');
    assert.equal(data.source, id, 'install 结果 source 是源 id');
    assert.equal(data.owner, 'acme', 'owner');
    assert.equal(data.slug, 'alpha', 'slug');
    assert.equal(data.version, version, 'version');

    const meta = JSON.parse(await readFile(join(mounted.skillsRoot, 'alpha', '_meta.json'), 'utf8'));
    assert.deepEqual(Object.keys(meta).sort(), [
      'installedAt', 'name', 'ownerHandle', 'publisherId', 'schemaVersion', 'slug', 'source', 'version',
    ], '_meta.json 恰好八键');
    assert.equal(meta.schemaVersion, 2, 'schemaVersion 2');
    assert.equal(meta.source, id, 'source 是 src-* 源 id');
    assert.equal(meta.ownerHandle, 'acme', 'ownerHandle');
    assert.equal(meta.publisherId, '', 'Git 源没有稳定 publisherId，写空串');
    assert.equal(meta.slug, 'alpha', 'slug');
    assert.equal(meta.version, version, 'version 与 plan 一致');
    assert.equal(meta.name, 'alpha', 'name 是声明名');
    assert.equal(meta.installedAt, NOW(), 'installedAt 用注入时钟');
    assert.equal(await readFile(join(mounted.skillsRoot, 'alpha', 'notes.md'), 'utf8'), 'notes', '包内文件落位');

    const ledger = JSON.parse(await readFile(storeFile(mounted.dshHome), 'utf8'));
    assert.equal(ledger.installs.length, 1, 'installed.json 一条记录');
    assert.equal(ledger.installs[0].name, 'alpha', '台账 name');
    assert.equal(ledger.installs[0].source, id, '台账 source=src-*');
    assert.equal(ledger.installs[0].ownerHandle, 'acme', '台账 ownerHandle');
    assert.equal(ledger.installs[0].version, version, '台账 version');

    const installed = await mounted.call('GET', ROUTES.marketInstalled);
    assert.equal(installed.status, 200, 'installed 200');
    const identityKey = identityKeyOf({ source: id, ownerHandle: 'acme', slug: 'alpha' });
    assert.equal(identityKey, `${id}:acme:alpha`, 'identity key 形态');
    assert.equal(installed.json.data.items[identityKey].name, 'alpha', 'items 按 source:owner:slug 认领');
    assert.equal(installed.json.data.claims[slugKeyOf({ source: id, slug: 'alpha' })].name, 'alpha', 'claims 按 source:slug 认领');
    assert.equal(installed.json.data.claims[`${id}:alpha`].ownerHandle, 'acme', 'claims 带 ownerHandle');
    assert.deepEqual(installed.json.data.claimsById, {}, 'publisherId 空的记录不进 claimsById');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K198 跨源同名安装 → 409 E_ALREADY_INSTALLED，data.existing 带 sourceId / ownerHandle', { skip: !gitOk && 'git 不可用' }, async () => {
  const acmeRepo = await makeBareRepo({
    skills: [{ dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'From acme.' }],
  });
  const otherRepo = await makeBareRepo({
    skills: [{ dir: 'alpha', name: 'alpha', version: '2.0.0', description: 'From other.' }],
  });
  const mounted = await mount({
    urls: { 'https://github.com/acme/skills': acmeRepo.url, 'https://github.com/other-org/skills': otherRepo.url },
  });
  try {
    const acmeId = idOf(ACME);
    const otherId = idOf(OTHER);
    await addSource(mounted, ACME);
    const otherRow = await addSource(mounted, OTHER);
    assert.equal(otherRow.response.status, 200, `第二个源也能加: ${otherRow.response.body}`);
    const { response: firstInstall } = await installSkill(mounted, { source: acmeId, owner: 'acme', slug: 'alpha' });
    assert.equal(firstInstall.status, 200, '第一个源安装成功');

    const { response } = await installSkill(mounted, { source: otherId, owner: 'other-org', slug: 'alpha' });
    assert.equal(response.status, 409, `跨源同名 ⇒ 409: ${response.body}`);
    assert.equal(response.json.code, 'E_ALREADY_INSTALLED', 'E_ALREADY_INSTALLED');
    const existing = response.json.data?.existing;
    assert.equal(typeof existing, 'object', 'data.existing 存在');
    assert.equal(existing.name, 'alpha', 'existing.name');
    assert.equal(existing.sourceId, acmeId, 'existing.sourceId 指向占位的源');
    assert.equal(existing.ownerHandle, 'acme', 'existing.ownerHandle 指向占位的 owner');
    assert.notEqual(existing.sourceId, otherId, '不是新请求的那个源');
    assert.match(existing.version, /^1\.0\.0\+[0-9a-f]{8}$/, 'existing.version 是磁盘上的旧版本');
    const names = await readdir(mounted.skillsRoot);
    assert.deepEqual(names, ['alpha'], 'skills/ 里只有原来那一个目录（没被覆盖）');
  } finally {
    await mounted.close();
    await acmeRepo.cleanup();
    await otherRepo.cleanup();
  }
});

test('K198 同源更新：走 updateLocked，Accept text/event-stream 时发 SSE 进度帧与终帧', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [{ dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Version one.' }],
  });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const { response: installed, version: installedVersion } = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    assert.equal(installed.status, 200, '前置：安装成功');

    // Upstream changes only alpha: its tree hash changes, so the version changes.
    await repo.commitChange({
      dir: 'alpha',
      files: { 'SKILL.md': '---\nname: alpha\nversion: 1.0.0\ndescription: Version two.\n---\n# body\n\nNew body.\n' },
      message: 'alpha v2',
    });
    const versions = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'acme', slug: 'alpha' }));
    assert.equal(versions.status, 200, `versions 200: ${versions.body}`);
    const target = versions.json.data.latest;
    assert.notEqual(target, installedVersion, '远端版本变了');

    const updated = await mounted.call('POST', ROUTES.marketUpdate, {
      body: {
        name: 'alpha',
        path: join(mounted.skillsRoot, 'alpha', 'SKILL.md'),
        source: id,
        owner: 'acme',
        slug: 'alpha',
        version: target,
      },
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(updated.status, 200, `update 200: ${updated.body}`);
    assert.match(String(updated.headers['content-type'] ?? ''), /text\/event-stream/, '流响应是 text/event-stream');
    assert.equal(updated.headers['cache-control'], 'no-store', 'cache-control: no-store');
    assert.equal(updated.headers['x-accel-buffering'], 'no', 'x-accel-buffering: no');

    const frames = updated.frames;
    assert.equal(frames.length >= 2, true, '至少一帧进度 + 一帧终帧');
    const progress = frames.filter((frame) => frame.type === 'progress');
    assert.equal(progress.length >= 1, true, '有进度帧');
    assert.equal(progress.every((frame) => typeof frame.step === 'string'), true, '进度帧带 step');
    assert.equal(progress.some((frame) => frame.step === 'removing'), true, `进度帧出现过 removing（实际 ${progress.map((frame) => frame.step).join(',')}）`);
    const final = frames.at(-1);
    assert.equal(final.code, 'OK', '终帧是 OK 信封');
    assert.equal(final.type === 'progress', false, '终帧不是进度帧');
    assert.equal(final.data.version, target, '终帧带新版本');
    assert.equal(final.data.from, installedVersion, '终帧带 from（旧版本）');
    assert.equal(final.data.name, 'alpha', '终帧带 name');

    const meta = JSON.parse(await readFile(join(mounted.skillsRoot, 'alpha', '_meta.json'), 'utf8'));
    assert.equal(meta.version, target, '_meta.json 的 version 更新');
    assert.equal(meta.source, id, '_meta.json 的 source 不变');
    const skillText = await readFile(join(mounted.skillsRoot, 'alpha', 'SKILL.md'), 'utf8');
    assert.match(skillText, /Version two\./, 'SKILL.md 换成新版');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K198 只改单技能：market/versions 只有该技能候选变化，未改技能 latest === installed', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({
    skills: [
      { dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha.' },
      { dir: 'beta', name: 'beta', version: '1.0.0', description: 'Beta.' },
    ],
  });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const alphaInstalled = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    const betaInstalled = await installSkill(mounted, { source: id, owner: 'acme', slug: 'beta' });
    assert.equal(alphaInstalled.response.status, 200, 'alpha 安装成功');
    assert.equal(betaInstalled.response.status, 200, 'beta 安装成功');

    await repo.commitChange({
      dir: 'alpha',
      files: { 'more.md': 'more' },
      message: 'alpha only',
    });

    const alphaNow = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'acme', slug: 'alpha' }));
    const betaNow = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'acme', slug: 'beta' }));
    assert.notEqual(alphaNow.json.data.latest, alphaInstalled.version, '改过的 alpha 有了新候选');
    assert.equal(alphaNow.json.data.latest, alphaNow.json.data.versions[0].version, 'alpha 的候选就是 latest');
    assert.equal(betaNow.json.data.latest, betaInstalled.version, '没改的 beta：latest === installed');
    assert.equal(betaNow.json.data.total, 1, 'beta 只有一个版本');
    assert.equal(betaNow.json.data.versions.length, 1, 'beta 的 versions 一条');

    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    const items = Object.fromEntries(list.json.data.items.map((item) => [item.slug, item.version]));
    assert.equal(items.alpha, alphaNow.json.data.latest, '列表里 alpha 是新版本');
    assert.equal(items.beta, betaInstalled.version, '列表里 beta 还是旧版本');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K198 跨源 update → 409 E_NOT_MARKET_INSTALLED（身份的 source 不是装它的那个源）', { skip: !gitOk && 'git 不可用' }, async () => {
  const acmeRepo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'From acme.' }] });
  const otherRepo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', version: '9.9.9', description: 'From other.' }] });
  const mounted = await mount({
    urls: { 'https://github.com/acme/skills': acmeRepo.url, 'https://github.com/other-org/skills': otherRepo.url },
  });
  try {
    const acmeId = idOf(ACME);
    const otherId = idOf(OTHER);
    await addSource(mounted, ACME);
    await addSource(mounted, OTHER);
    const { response: installed } = await installSkill(mounted, { source: acmeId, owner: 'acme', slug: 'alpha' });
    assert.equal(installed.status, 200, '前置：从 acme 装好');
    const otherDetail = await mounted.call('GET', at(ROUTES.marketDetail, { source: otherId, owner: 'other-org', slug: 'alpha' }));
    const otherVersion = otherDetail.json.data.item.version;

    const response = await mounted.call('POST', ROUTES.marketUpdate, {
      body: {
        name: 'alpha',
        path: join(mounted.skillsRoot, 'alpha', 'SKILL.md'),
        source: otherId,
        owner: 'other-org',
        slug: 'alpha',
        version: otherVersion,
      },
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(response.status, 409, `跨源 update ⇒ 409: ${response.body}`);
    assert.equal(response.json.code, 'E_NOT_MARKET_INSTALLED', 'E_NOT_MARKET_INSTALLED');
    assert.equal(response.json.data, null, '前置拒绝没有 data');
  } finally {
    await mounted.close();
    await acmeRepo.cleanup();
    await otherRepo.cleanup();
  }
});

test('K198 skills detail 的 repoUrl：Git 源给出真实仓库里的技能目录，删源后变 null', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    await addSource(mounted, ACME);
    const { response: installed } = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    assert.equal(installed.status, 200, '安装成功');

    const detail = await mounted.call('GET', at(ROUTES.detail, { name: 'alpha' }));
    assert.equal(detail.status, 200, `skills detail 200: ${detail.body}`);
    assert.equal(detail.json.data.repoUrl, 'https://github.com/acme/skills/tree/HEAD/alpha', 'repoUrl 指向真实仓库里的技能目录');

    const removed = await mounted.call('DELETE', `${ROUTES.marketSources}/${id}`);
    assert.equal(removed.status, 200, `删源 200: ${removed.body}`);
    const after = await mounted.call('GET', at(ROUTES.detail, { name: 'alpha' }));
    assert.equal(after.status, 200, '技能还在（删源不删已安装技能）');
    assert.equal(after.json.data.repoUrl, null, '源删了 ⇒ repoUrl null');
    assert.equal(await readFile(join(mounted.skillsRoot, 'alpha', 'SKILL.md'), 'utf8') !== '', true, '技能文件仍在');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K196 删源后重加同源：id 不变，installed / claims 仍认领，缓存重建', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', version: '1.0.0', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    const id = idOf(ACME);
    const { row } = await addSource(mounted, ACME);
    assert.equal(row.id, id, '前置 id');
    const { response: installed } = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    assert.equal(installed.status, 200, '前置：安装成功');

    const removed = await mounted.call('DELETE', `${ROUTES.marketSources}/${id}`);
    assert.equal(removed.status, 200, '删源 200');
    await assert.rejects(stat(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', id)), (error) => error?.code === 'ENOENT', '缓存已删');

    const readded = await addSource(mounted, ACME);
    assert.equal(readded.response.status, 200, `重加 200: ${readded.response.body}`);
    assert.equal(readded.row.id, id, '重加同源得到同一个 id');
    assert.equal(await readFile(join(mounted.dshHome, 'dsh-skill-panel', 'git-cache', id, 'index.json'), 'utf8') !== '', true, '缓存重建');

    const listed = await mounted.call('GET', ROUTES.marketSources);
    assert.equal(listed.json.data.sources.length, 1, 'GET sources 一条');
    assert.equal(listed.json.data.sources[0].id, id, '就是那个 id');
    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    assert.deepEqual(list.json.data.items.map((item) => item.slug), ['alpha'], '列表能查到它');

    const installedView = await mounted.call('GET', ROUTES.marketInstalled);
    assert.equal(installedView.json.data.items[`${id}:acme:alpha`].name, 'alpha', 'installed.items 仍认领');
    assert.equal(installedView.json.data.claims[`${id}:alpha`].name, 'alpha', 'installed.claims 仍认领');
    assert.equal(installedView.json.data.claims[`${id}:alpha`].exists, true, '认领的行 exists');

    // 再装一次同一个技能：目录已存在 ⇒ 仍是冲突，而不是默默覆盖。
    const again = await installSkill(mounted, { source: id, owner: 'acme', slug: 'alpha' });
    assert.equal(again.response.status, 409, '同源同技能重复安装 ⇒ 409');
    assert.equal(again.response.json.code, 'E_ALREADY_INSTALLED', 'E_ALREADY_INSTALLED');
    assert.equal(again.response.json.data.existing.sourceId, id, 'existing.sourceId 是同一个源');
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

/* ------------------------------ v2.1.0 Phase 2 · A3 路径校验 / PATCH 隐藏 / JSON 源 ------------------------------ */

test('K210 A3 路径精确校验：GET/POST/PATCH 只认精确 pathname；DELETE 只认 /<src-12hex>', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    const exact = await mounted.call('GET', ROUTES.marketSources);
    assert.equal(exact.status, 200, 'GET 精确路径 200');
    const trailing = await mounted.call('GET', `${ROUTES.marketSources}/`);
    assert.equal(trailing.status, 400, 'GET /sources/ ⇒ 400');
    assert.equal(trailing.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    const extra = await mounted.call('GET', `${ROUTES.marketSources}/extra`);
    assert.equal(extra.status, 400, 'GET /sources/extra ⇒ 400');
    assert.equal(extra.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');

    const postExtra = await mounted.call('POST', `${ROUTES.marketSources}/extra`, { body: { url: ACME } });
    assert.equal(postExtra.status, 400, 'POST /sources/extra ⇒ 400');
    assert.equal(postExtra.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    const patchExtra = await mounted.call('PATCH', `${ROUTES.marketSources}/extra`, { body: { id: 'skillhub', hidden: true } });
    assert.equal(patchExtra.status, 400, 'PATCH /sources/extra ⇒ 400');
    assert.equal(patchExtra.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');

    const deleteExtra = await mounted.call('DELETE', `${ROUTES.marketSources}/src-0123456789ab/extra`);
    assert.equal(deleteExtra.status, 400, 'DELETE /src-<id>/extra ⇒ 400');
    assert.equal(deleteExtra.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    assert.equal(mounted.gitCalls.length, 0, '被拒的路径都没有跑 git');
  } finally {
    await mounted.close();
  }
});

test('K209 PATCH 隐藏 / 显示内置源：写 hiddenBuiltins、bootstrap 过滤可见源、显式 source 仍 200', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    const hide = await mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'skillhub', hidden: true } });
    assert.equal(hide.status, 200, `PATCH 隐藏 200: ${hide.body}`);
    assert.deepEqual(hide.json.data, {
      id: 'skillhub',
      hidden: true,
      builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: false }],
    }, 'PATCH 回 {id, hidden, builtins}');
    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.deepEqual(ledger.hiddenBuiltins, ['skillhub'], 'hiddenBuiltins 落盘');
    assert.deepEqual(ledger.sources, [], '不碰自定义源');

    const boot = await mounted.call('GET', ROUTES.marketBootstrap);
    assert.equal(boot.status, 200, 'bootstrap 200');
    assert.deepEqual(boot.json.data.sources.map((source) => source.id), ['clawhub'], '隐藏的 skillhub 不在可见源里');
    assert.equal(boot.json.data.source, 'clawhub', '缺省 source 落到首可见源 clawhub');

    const hidden = await mounted.call('GET', at(ROUTES.marketBootstrap, { source: 'skillhub' }));
    assert.equal(hidden.status, 200, '显式问隐藏的源仍是 200（隐藏 ≠ 断联）');
    assert.equal(hidden.json.data.source, 'skillhub', 'source 回显');

    // list on a built-in scope reaches the upstream (the fake io refuses here); what the
    // default resolution does for a *working* source is pinned in the custom-source case.
    const listHidden = await mounted.call('GET', at(ROUTES.marketList, { source: 'skillhub' }));
    assert.equal(listHidden.status, 503, '显式问隐藏的源仍路由到该 adapter（假 io 对上游不答 ⇒ 503，不是 400）');
    // Hiding is a menu/default change only: detail by identity still reaches the adapter.
    const detailHidden = await mounted.call('GET', at(ROUTES.marketDetail, { source: 'skillhub', owner: 'ake', slug: 'x' }));
    assert.equal(detailHidden.status, 503, '隐藏后 detail?source=skillhub 仍路由到 adapter（不是 400/404）');
    assert.equal(detailHidden.json.code, 'E_SOURCE_UNAVAILABLE', '上游不答 ⇒ 原码 503（隐藏 ≠ 断联）');

    const show = await mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'skillhub', hidden: false } });
    assert.equal(show.status, 200, 'PATCH 显示 200');
    assert.deepEqual(show.json.data.builtins, [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }], 'builtins 回到全可见');
    const back = await mounted.call('GET', ROUTES.marketBootstrap);
    assert.equal(back.json.data.source, 'skillhub', '显示后缺省源回到 skillhub');
  } finally {
    await mounted.close();
  }
});

test('K209 PATCH 最后一个可见源 ⇒ 409 E_SOURCE_LAST_VISIBLE；显示恒允许；隐藏后可被自定义源兜底', { skip: !gitOk && 'git 不可用' }, async () => {
  const repo = await makeBareRepo({ skills: [{ dir: 'alpha', name: 'alpha', description: 'Alpha.' }] });
  const mounted = await mount({ urls: { 'https://github.com/acme/skills': repo.url } });
  try {
    await mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'skillhub', hidden: true } });
    const last = await mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'clawhub', hidden: true } });
    assert.equal(last.status, 409, `隐藏最后一个可见源 ⇒ 409: ${last.body}`);
    assert.equal(last.json.code, 'E_SOURCE_LAST_VISIBLE', 'E_SOURCE_LAST_VISIBLE');
    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.deepEqual(ledger.hiddenBuiltins, ['skillhub'], '失败不写配置');

    // With a custom source present, hiding both built-ins is allowed.
    const added = await addSource(mounted, ACME);
    assert.equal(added.response.status, 200, `自定义源添加成功: ${added.response.body}`);
    const hideClawhub = await mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'clawhub', hidden: true } });
    assert.equal(hideClawhub.status, 200, '有自定义源兜底时可以全部隐藏内置源');
    const boot = await mounted.call('GET', ROUTES.marketBootstrap);
    assert.equal(boot.json.data.source, added.row.id, '缺省源落到首个自定义源');
    const listDefault = await mounted.call('GET', ROUTES.marketList);
    assert.equal(listDefault.status, 200, `无 source 的 list 200: ${listDefault.body}`);
    assert.equal(listDefault.json.data.source, added.row.id, '无 source 的 list 也落到首个自定义源');
    assert.deepEqual(listDefault.json.data.items.map((item) => item.slug), ['alpha'], 'list 真读到了自定义源');

    // Showing a hidden built-in is always allowed - even when it is the only visible one.
    const mountedShow = await mount();
    try {
      const show = await mountedShow.call('PATCH', ROUTES.marketSources, { body: { id: 'clawhub', hidden: false } });
      assert.equal(show.status, 200, '显示本来就是可见的源也允许（幂等）');
    } finally {
      await mountedShow.close();
    }
  } finally {
    await mounted.close();
    await repo.cleanup();
  }
});

test('K210 PATCH 非法输入：id 非法 / hidden 非 boolean / body 非对象 ⇒ 400 E_BAD_QUERY；跨站与远地址 ⇒ 403', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    for (const body of [
      { id: 'nope', hidden: true },
      { id: 'src-0123456789ab', hidden: true },
      { id: 'skillhub', hidden: 'yes' },
      { id: 'skillhub' },
      { url: ACME },
      [],
      { id: null, hidden: true },
    ]) {
      const response = await mounted.call('PATCH', ROUTES.marketSources, { body });
      assert.equal(response.status, 400, `${JSON.stringify(body)} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', `${JSON.stringify(body)} ⇒ E_BAD_QUERY`);

    }
    await assert.rejects(stat(sourceFile(mounted.dshHome)), (error) => error?.code === 'ENOENT', '非法请求没有落盘');

    const cross = await mounted.call('PATCH', ROUTES.marketSources, {
      body: { id: 'skillhub', hidden: true },
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(cross.status, 403, '跨站 Origin ⇒ 403');
    assert.equal(cross.json.code, 'E_FORBIDDEN', 'E_FORBIDDEN');
    const remote = await mounted.call('PATCH', ROUTES.marketSources, {
      body: { id: 'skillhub', hidden: true },
      remoteAddress: '203.0.113.9',
    });
    assert.equal(remote.status, 403, '非 loopback ⇒ 403');
    await assert.rejects(stat(sourceFile(mounted.dshHome)), (error) => error?.code === 'ENOENT', '被守卫拒的 PATCH 没有落盘');
  } finally {
    await mounted.close();
  }
});

test('K209 PATCH 并发：同时隐藏两个内置源 ⇒ 至少一路 429（写锁 market-sources）', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount();
  try {
    const [left, right] = await Promise.all([
      mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'skillhub', hidden: true } }),
      mounted.call('PATCH', ROUTES.marketSources, { body: { id: 'clawhub', hidden: true } }),
    ]);
    const busy = [left, right].filter((response) => response.status === 429);
    assert.equal(busy.length >= 1, true, `并发两路至少一路 429（实际 ${left.status}/${right.status}）`);
    assert.equal(busy[0].json.code, 'E_INSTALL_BUSY', '429 码是 E_INSTALL_BUSY');
    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.equal(ledger.hiddenBuiltins.length <= 1, true, '至多一路落盘');
  } finally {
    await mounted.close();
  }
});

test('K211 POST JSON 源：写 sources.json kind=json + json-cache/<id>/index.json；重复 409；bootstrap 含自定义描述符', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount({ http: jsonRoutes() });
  try {
    const response = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(response.status, 200, `POST JSON 源 200: ${response.body}`);
    const row = response.json.data.source;
    const id = jsonSourceIdOf(JSON_INDEX);
    assert.equal(row.id, id, 'id 是最终索引 URL 的确定性哈希');
    assert.equal(row.kind, 'json', 'row.kind 是 json');
    assert.equal(row.url, JSON_INDEX, 'url 是探测出的最终索引 URL');
    assert.equal(row.ref, '', 'json 源 ref 恒空');
    assert.equal(row.subdir, '', 'json 源 subdir 恒空');
    assert.equal(row.owner, 'agentskills.io', 'owner 是域名 ownerHandle');
    assert.equal(row.label, 'agentskills.io', 'label 是 ownerHandle');
    assert.equal(row.address, JSON_INDEX, 'address 是索引 URL');

    const ledger = JSON.parse(await readFile(sourceFile(mounted.dshHome), 'utf8'));
    assert.deepEqual(ledger.sources[0], {
      id,
      kind: 'json',
      url: JSON_INDEX,
      ref: '',
      subdir: '',
      owner: 'agentskills.io',
      addedAt: NOW(),
    }, 'sources.json 记录七键（kind=json）');
    const cache = JSON.parse(await readFile(join(mounted.dshHome, 'dsh-skill-panel', 'json-cache', id, 'index.json'), 'utf8'));
    assert.equal(cache.schemaVersion, 1, 'json-cache schemaVersion 1');
    assert.equal(cache.indexUrl, JSON_INDEX, 'indexUrl 落盘');
    assert.deepEqual(cache.skills.map((skill) => skill.name), ['alpha'], '技能快照');
    assert.equal(mounted.gitCalls.length, 0, 'JSON 路径一个 git 调用都没有');
    assert.equal(mounted.httpCalls.includes(JSON_INDEX), true, '走了 getRaw 拉索引');

    const boot = await mounted.call('GET', ROUTES.marketBootstrap);
    const custom = boot.json.data.sources.find((source) => source.id === id);
    assert.deepEqual(custom, {
      id,
      label: 'agentskills.io',
      url: JSON_INDEX,
      custom: true,
      hasCategories: false,
      packageKind: 'files',
    }, 'bootstrap 自定义描述符带 label/url/custom');

    const again = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io/.well-known/agent-skills/index.json' } });
    assert.equal(again.status, 409, '同一索引换个写法再加 ⇒ 409');
    assert.equal(again.json.code, 'E_SOURCE_DUPLICATE', 'E_SOURCE_DUPLICATE');
  } finally {
    await mounted.close();
  }
});

test('K211 POST JSON 源：探测两址都无索引 ⇒ 502 E_SOURCE_INDEX_INVALID；全 archive ⇒ 422 E_SOURCE_INDEX_EMPTY；不写配置', { skip: !gitOk && 'git 不可用' }, async () => {
  const emptyRoutes = {
    'https://agentskills.io/.well-known/agent-skills/index.json': reply(404, 'nope'),
    'https://agentskills.io/.well-known/skills/index.json': reply(404, 'nope'),
  };
  const indexInvalid = await mount({ http: emptyRoutes });
  try {
    const response = await indexInvalid.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(response.status, 502, `两址 404 ⇒ 502: ${response.body}`);
    assert.equal(response.json.code, 'E_SOURCE_INDEX_INVALID', 'E_SOURCE_INDEX_INVALID');
    await assert.rejects(stat(sourceFile(indexInvalid.dshHome)), (error) => error?.code === 'ENOENT', '没有写 sources.json');
    const cacheRoot = join(indexInvalid.dshHome, 'dsh-skill-panel', 'json-cache');
    await assert.rejects(stat(cacheRoot), (error) => error?.code === 'ENOENT', '没有留 json-cache');
  } finally {
    await indexInvalid.close();
  }

  const archiveOnly = {
    [JSON_INDEX]: reply(200, JSON.stringify({
      skills: [{ name: 'alpha', type: 'archive', url: 'https://agentskills.io/alpha.zip' }],
    })),
  };
  const indexEmpty = await mount({ http: archiveOnly });
  try {
    const response = await indexEmpty.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io/.well-known/agent-skills/index.json' } });
    assert.equal(response.status, 422, `全 archive ⇒ 422: ${response.body}`);
    assert.equal(response.json.code, 'E_SOURCE_INDEX_EMPTY', 'E_SOURCE_INDEX_EMPTY');
    await assert.rejects(stat(sourceFile(indexEmpty.dshHome)), (error) => error?.code === 'ENOENT', '没有写 sources.json');
  } finally {
    await indexEmpty.close();
  }
});

test('K211 JSON 源 list / detail / versions / install / update：_meta.json 八键、版本变化 SSE、只改一技能不误报', { skip: !gitOk && 'git 不可用' }, async () => {
  const routes = jsonRoutes();
  const mounted = await mount({ http: routes });
  try {
    const added = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(added.status, 200, `前置：JSON 源添加成功 ${added.body}`);
    const id = added.json.data.source.id;

    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    assert.equal(list.status, 200, `list 200: ${list.body}`);
    assert.deepEqual(list.json.data.items.map((item) => item.slug), ['alpha'], 'list 走 JSON 适配器');
    const version = list.json.data.items[0].version;
    assert.match(version, /^1\.0\.0\+[0-9a-f]{8}$/, 'item 带 <v>+<8hex> 版本');

    const detail = await mounted.call('GET', at(ROUTES.marketDetail, { source: id, owner: 'agentskills.io', slug: 'alpha' }));
    assert.equal(detail.status, 200, `detail 200: ${detail.body}`);
    assert.equal(detail.json.data.item.slug, 'alpha', 'detail.item 是行形状');
    assert.equal(detail.json.data.declaredName, 'alpha', 'declaredName');
    assert.match(detail.json.data.overview, /Alpha/, 'overview 来自 SKILL.md');

    const versions = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'agentskills.io', slug: 'alpha' }));
    assert.equal(versions.status, 200, `versions 200: ${versions.body}`);
    assert.equal(versions.json.data.latest, version, 'versions 回单版本');
    assert.equal(versions.json.data.total, 1, 'JSON 源只有一个版本');

    const installed = await mounted.call('POST', ROUTES.marketInstall, {
      body: { source: id, owner: 'agentskills.io', slug: 'alpha', version },
    });
    assert.equal(installed.status, 200, `install 200: ${installed.body}`);
    const meta = JSON.parse(await readFile(join(mounted.skillsRoot, 'alpha', '_meta.json'), 'utf8'));
    assert.deepEqual(Object.keys(meta).sort(), [
      'installedAt', 'name', 'ownerHandle', 'publisherId', 'schemaVersion', 'slug', 'source', 'version',
    ], '_meta.json 恰好八键');
    assert.equal(meta.schemaVersion, 2, 'schemaVersion 2');
    assert.equal(meta.source, id, 'source 是 src-* 源 id');
    assert.equal(meta.ownerHandle, 'agentskills.io', 'ownerHandle 是域名');
    assert.equal(meta.publisherId, '', 'JSON 源 publisherId 空串');
    assert.equal(meta.version, version, 'version 与 plan 一致');
    const skillText = await readFile(join(mounted.skillsRoot, 'alpha', 'SKILL.md'), 'utf8');
    assert.equal(skillText, JSON_ALPHA, 'SKILL.md 已落地');

    // Upstream changes alpha's content: the version changes (digest changes).
    const changedBody = JSON_ALPHA.replace('1.0.0', '1.1.0');
    const changedDigest = `sha256:${createHash('sha256').update(Buffer.from(changedBody, 'utf8')).digest('hex')}`;
    routes[JSON_INDEX] = reply(200, JSON.stringify({
      skills: [{ name: 'alpha', type: 'skill-md', url: 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md', description: 'Alpha skill.', digest: changedDigest }],
    }));
    routes['https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md'] = reply(200, changedBody);

    const versionsAfter = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'agentskills.io', slug: 'alpha' }));
    assert.equal(versionsAfter.status, 200, '更新后 versions 200');
    const target = versionsAfter.json.data.latest;
    assert.notEqual(target, version, '远端版本变了');

    const updated = await mounted.call('POST', ROUTES.marketUpdate, {
      body: {
        name: 'alpha',
        path: join(mounted.skillsRoot, 'alpha', 'SKILL.md'),
        source: id,
        owner: 'agentskills.io',
        slug: 'alpha',
        version: target,
      },
      headers: { accept: 'text/event-stream' },
    });
    assert.equal(updated.status, 200, `update 200: ${updated.body}`);
    assert.match(String(updated.headers['content-type'] ?? ''), /text\/event-stream/, 'SSE 响应');
    const final = updated.frames.at(-1);
    assert.equal(final.code, 'OK', '终帧 OK');
    assert.equal(final.data.version, target, '终帧带新版本');
    assert.equal(final.data.from, version, '终帧带旧版本');
    const metaAfter = JSON.parse(await readFile(join(mounted.skillsRoot, 'alpha', '_meta.json'), 'utf8'));
    assert.equal(metaAfter.version, target, '_meta.json version 更新');
    const landed = await readFile(join(mounted.skillsRoot, 'alpha', 'SKILL.md'), 'utf8');
    assert.equal(landed.includes('version: 1.1.0'), true, 'SKILL.md 换成新版（版本号 1.1.0）');
    assert.equal(landed.includes('Alpha body.'), true, '正文来自新版字节');
  } finally {
    await mounted.close();
  }
});

test('K211 JSON 源 digest 篡改：install 被拒 422 E_PACKAGE_INVALID {digestMismatch:true}，不落 _meta.json', { skip: !gitOk && 'git 不可用' }, async () => {
  const good = jsonRoutes();
  const mounted = await mount({ http: good });
  try {
    const added = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(added.status, 200, '前置：JSON 源添加成功');
    const id = added.json.data.source.id;
    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    const version = list.json.data.items[0].version;

    // Tamper with the served bytes after the snapshot was taken.
    const tampered = JSON_ALPHA.replace('Alpha body.', 'Tampered body.');
    good['https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md'] = reply(200, tampered);

    const installed = await mounted.call('POST', ROUTES.marketInstall, {
      body: { source: id, owner: 'agentskills.io', slug: 'alpha', version },
    });
    assert.equal(installed.status, 422, `篡改后 install ⇒ 422: ${installed.body}`);
    assert.equal(installed.json.code, 'E_PACKAGE_INVALID', 'E_PACKAGE_INVALID');
    assert.deepEqual(installed.json.data, { path: 'SKILL.md', digestMismatch: true }, 'data 带 path 与 digestMismatch');
    await assert.rejects(
      stat(join(mounted.skillsRoot, 'alpha', '_meta.json')),
      (error) => error?.code === 'ENOENT',
      '没有落 _meta.json（安装点没落地）',
    );
  } finally {
    await mounted.close();
  }
});

test('K211 JSON 源只改一技能：versions 只该技能变，未改技能 latest === installed', { skip: !gitOk && 'git 不可用' }, async () => {
  const betaBody = '---\nname: beta\nversion: 2.0.0\ndescription: Beta skill.\n---\n# Beta\n\nBeta body.\n';
  const digestOf = (body) => `sha256:${createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex')}`;
  const routes = {
    [JSON_INDEX]: reply(200, JSON.stringify({
      skills: [
        { name: 'alpha', type: 'skill-md', url: 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md', description: 'Alpha skill.', digest: digestOf(JSON_ALPHA) },
        { name: 'beta', type: 'skill-md', url: 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md', description: 'Beta skill.', digest: digestOf(betaBody) },
      ],
    })),
    'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md': reply(200, JSON_ALPHA),
    'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md': reply(200, betaBody),
  };
  const mounted = await mount({ http: routes });
  try {
    const added = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(added.status, 200, `前置：JSON 源添加成功 ${added.body}`);
    const id = added.json.data.source.id;
    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    const versions = Object.fromEntries(list.json.data.items.map((item) => [item.slug, item.version]));
    const alphaInstalled = await mounted.call('POST', ROUTES.marketInstall, {
      body: { source: id, owner: 'agentskills.io', slug: 'alpha', version: versions.alpha },
    });
    const betaInstalled = await mounted.call('POST', ROUTES.marketInstall, {
      body: { source: id, owner: 'agentskills.io', slug: 'beta', version: versions.beta },
    });
    assert.equal(alphaInstalled.status, 200, 'alpha 安装成功');
    assert.equal(betaInstalled.status, 200, 'beta 安装成功');

    // Only alpha's content changes.
    const nextAlpha = JSON_ALPHA.replace('1.0.0', '1.0.1');
    routes[JSON_INDEX] = reply(200, JSON.stringify({
      skills: [
        { name: 'alpha', type: 'skill-md', url: 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md', description: 'Alpha skill.', digest: digestOf(nextAlpha) },
        { name: 'beta', type: 'skill-md', url: 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md', description: 'Beta skill.', digest: digestOf(betaBody) },
      ],
    }));
    routes['https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md'] = reply(200, nextAlpha);

    const alphaNow = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'agentskills.io', slug: 'alpha' }));
    const betaNow = await mounted.call('GET', at(ROUTES.marketVersions, { source: id, owner: 'agentskills.io', slug: 'beta' }));
    assert.notEqual(alphaNow.json.data.latest, versions.alpha, '改过的 alpha 有了新版本');
    assert.equal(betaNow.json.data.latest, versions.beta, '没改的 beta：latest === installed（不误报）');
  } finally {
    await mounted.close();
  }
});

test('K211 JSON 源删除：DELETE 200 同时删 json-cache/<id>、不碰 skills/；DELETE 拒绝删除最后一个可见源', { skip: !gitOk && 'git 不可用' }, async () => {
  const mounted = await mount({ http: jsonRoutes() });
  try {
    const added = await mounted.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
    assert.equal(added.status, 200, `前置：JSON 源添加成功 ${added.body}`);
    const id = added.json.data.source.id;
    const list = await mounted.call('GET', at(ROUTES.marketList, { source: id }));
    const version = list.json.data.items[0].version;
    const installed = await mounted.call('POST', ROUTES.marketInstall, {
      body: { source: id, owner: 'agentskills.io', slug: 'alpha', version },
    });
    assert.equal(installed.status, 200, '前置：安装成功');
    const before = await snapshotTree(mounted.skillsRoot);

    const removed = await mounted.call('DELETE', `${ROUTES.marketSources}/${id}`);
    assert.equal(removed.status, 200, `DELETE 200: ${removed.body}`);
    assert.deepEqual(removed.json.data, { removed: id }, '回 removed id');
    await assert.rejects(
      stat(join(mounted.dshHome, 'dsh-skill-panel', 'json-cache', id)),
      (error) => error?.code === 'ENOENT',
      'json-cache/<id> 整棵删掉',
    );
    assert.deepEqual(await snapshotTree(mounted.skillsRoot), before, 'skills/ 逐文件一致（删源不删已安装技能）');
    const listed = await mounted.call('GET', ROUTES.marketSources);
    assert.deepEqual(listed.json.data.sources, [], 'GET sources 空了');

    const missing = await mounted.call('DELETE', `${ROUTES.marketSources}/src-0123456789ab`);
    assert.equal(missing.status, 404, '不存在的源 ⇒ 404');
    assert.equal(missing.json.code, 'E_SOURCE_NOT_FOUND', 'E_SOURCE_NOT_FOUND');

    // Both built-ins hidden + this custom source: deleting it would leave zero visible sources.
    const mountedLast = await mount({ http: jsonRoutes() });
    try {
      const addedLast = await mountedLast.call('POST', ROUTES.marketSources, { body: { url: 'https://agentskills.io' } });
      assert.equal(addedLast.status, 200, `前置：再挂一个 JSON 源 ${addedLast.body}`);
      const lastId = addedLast.json.data.source.id;
      for (const builtin of ['skillhub', 'clawhub']) {
        const hidden = await mountedLast.call('PATCH', ROUTES.marketSources, { body: { id: builtin, hidden: true } });
        assert.equal(hidden.status, 200, `前置：隐藏 ${builtin} 成功（自定义源兜底）`);
      }
      const refused = await mountedLast.call('DELETE', `${ROUTES.marketSources}/${lastId}`);
      assert.equal(refused.status, 409, `删除最后一个可见源 ⇒ 409: ${refused.body}`);
      assert.equal(refused.json.code, 'E_SOURCE_LAST_VISIBLE', 'E_SOURCE_LAST_VISIBLE');
      const ledger = JSON.parse(await readFile(sourceFile(mountedLast.dshHome), 'utf8'));
      assert.equal(ledger.sources.length, 1, '被拒的删除没有改动配置');
    } finally {
      await mountedLast.close();
    }
  } finally {
    await mounted.close();
  }
});
