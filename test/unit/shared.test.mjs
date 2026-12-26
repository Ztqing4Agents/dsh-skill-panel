/**
 * `lib/shared/**` — the zero-dependency primitives both faces build on, plus the
 * dependency-direction gate that keeps `lib/local/**` and `lib/market/**` from importing
 * each other (directly or through a JSDoc `import(...)` type reference).
 *
 * Contract: docs/contracts/file-map.md §2.4 (`lib/shared/` row); AGENTS.md hard constraint 2
 * (no CJK in lib/src) and the layering note in `docs/contracts/architecture.md` §1.
 * This file carries no K number of its own: the shared primitives back existing cases
 * (K15/K16 storage, K113 markdown boundary, the market cache cases), and the direction gate
 * is a structural invariant, not an acceptance case.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBoundedCache } from '../../lib/shared/bounded-cache.js';
import { BACKUP_PREFIX, TEMP_PREFIX, UPDATE_PREFIX } from '../../lib/shared/constants.js';
import { RouteError, SHARED_STATUS, routeError } from '../../lib/shared/errors.js';
import { pathExists, syncDirectory } from '../../lib/shared/fs-utils.js';
import { mapLimit } from '../../lib/shared/map-limit.js';
import { flattenMeta } from '../../lib/shared/meta-flatten.js';
import { LocalError, asLocalError, localError } from '../../lib/local/errors.js';
import { MARKET_STATUS, MarketError, asMarketError, marketError } from '../../lib/market/errors.js';
import { flattenMeta as flattenFromSchema } from '../../lib/market/meta-schema.js';
import { mapLimit as mapLimitFromUpstream } from '../../lib/market/upstream.js';
import { TEMP_PREFIX as installTEMP } from '../../lib/market/install.js';

const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib');

/* -------------------------------------------------------------- mapLimit */

test('mapLimit 返回按输入序排列的结果（不是完成序），并保持并发有界', async () => {
  const items = [30, 5, 20, 1, 10, 2];
  let live = 0;
  let peak = 0;
  const results = await mapLimit(items, 3, async (ms, index) => {
    live += 1;
    peak = Math.max(peak, live);
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    live -= 1;
    return `item-${index}-${ms}`;
  });
  assert.deepEqual(results, ['item-0-30', 'item-1-5', 'item-2-20', 'item-3-1', 'item-4-10', 'item-5-2'], '结果按输入下标放回');
  assert.equal(peak <= 3, true, `并发峰值 ${peak} 不超过上限 3`);
  assert.equal(peak >= 2, true, '确实并行跑过（峰值 > 1）');
});

test('mapLimit 任一任务抛错 → 整体 reject，且是那个错误', async () => {
  await assert.rejects(
    mapLimit([1, 2, 3, 4], 2, async (n) => {
      if (n === 2) throw new Error('boom-2');
      return n * 10;
    }),
    /boom-2/,
    '任务抛错整体 reject',
  );
});

test('mapLimit 空数组直接返回 []；limit 被夹到 [1, n]', async () => {
  assert.deepEqual(await mapLimit([], 5, async () => 1), [], '空入参 → 空结果');
  const seen = [];
  await mapLimit([1, 2], 0, async (n) => { seen.push(n); return n; });
  assert.deepEqual(seen, [1, 2], 'limit 0 被夹成 1，任务仍全部跑完');
});

test('mapLimit 从 upstream.js 迁到 shared：两处导出是同一个函数', () => {
  assert.equal(mapLimitFromUpstream, mapLimit, 'upstream.js 的 re-export 指向 shared 的同一个实现');
});

/* -------------------------------------------------------------- fs-utils */

test('fs-utils：syncDirectory 对真实目录成功、对不存在的目录 best-effort 静默；pathExists 用 lstat 不跟随最终软链', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skc-shared-'));
  try {
    await assert.doesNotReject(syncDirectory(dir), '真实目录 fsync 成功（不支持的平台也吞掉）');
    await assert.doesNotReject(syncDirectory(join(dir, 'missing')), '不存在的目录不抛（best-effort）');
    const file = join(dir, 'file.txt');
    await writeFile(file, 'x', 'utf8');
    assert.equal(await pathExists(file), true, '存在的文件 → true');
    assert.equal(await pathExists(join(dir, 'missing')), false, '不存在 → false');
    await symlink(join(dir, 'nowhere'), join(dir, 'dangling'));
    assert.equal(await pathExists(join(dir, 'dangling')), true, '悬空软链仍算「有东西」：lstat 不跟随最终软链');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ---------------------------------------------------------- meta-flatten */

test('meta-flatten：scan 与 meta-schema 两个入口是同一个函数，嵌套 _skc 折叠成扁平', () => {
  assert.equal(flattenFromSchema, flattenMeta, 'meta-schema 的 flattenMeta 就是 shared 的那一个');
  const nested = {
    _skc: { source: 'skillhub', publisherId: 'user_1', ownerHandle: 'h', slug: 's', version: '1', name: 'n', schemaVersion: 2, installedAt: 1, ownerId: 'legacy' },
    ownerId: 820028,
    extra: true,
  };
  const flat = flattenMeta(nested);
  assert.equal('_skc' in flat, false, '_skc 被删除');
  assert.equal(flat.publisherId, 'user_1', '嵌套 ownerId 落到空着的 publisherId 槽');
  assert.equal(flat.ownerId, 820028, '包自己的数值 ownerId 原样保留');
  assert.equal(flat.extra, true, '未知顶层键保留');
  assert.deepEqual(flattenMeta(null), {}, '非对象 → {}');
  assert.deepEqual(flattenMeta([]), {}, '数组 → {}');
});

/* -------------------------------------------------------------- errors */

test('errors：LocalError / MarketError 都是 RouteError 的子类，code/detail/name 保留', () => {
  const base = routeError('E_BAD_REQUEST', 'bad');
  assert.equal(base instanceof Error, true, 'RouteError 是 Error');
  assert.equal(base instanceof RouteError, true, 'routeError 返回 RouteError');
  assert.equal(base.code, 'E_BAD_REQUEST', 'code');
  assert.equal(base.detail, null, '缺省 detail 为 null');
  const local = localError('E_BAD_REQUEST', 'bad');
  const market = marketError('E_BAD_REQUEST', 'bad');
  assert.equal(local instanceof RouteError, true, 'LocalError extends RouteError');
  assert.equal(market instanceof RouteError, true, 'MarketError extends RouteError');
  assert.equal(local instanceof LocalError, true, 'localError 返回 LocalError');
  assert.equal(market instanceof MarketError, true, 'marketError 返回 MarketError');
  assert.equal(local.name, 'LocalError', 'LocalError 名字保留');
  assert.equal(market.name, 'MarketError', 'MarketError 名字保留');
  assert.equal(local instanceof MarketError, false, '两个面仍可区分');
  assert.equal(market instanceof LocalError, false, '两个面仍可区分');
});

test('errors：RouteError 缺省 status 先查 SHARED_STATUS 再查 WRITE_STATUS，未知码 500', () => {
  assert.equal(routeError('E_SYMLINK_READONLY', 'x').status, 409, '写面码 E_SYMLINK_READONLY 缺省 409');
  assert.equal(routeError('E_STALE_PATH', 'x').status, 409, '写面码 E_STALE_PATH 缺省 409');
  assert.equal(routeError('E_NOT_WRITABLE', 'x').status, 409, '写面码 E_NOT_WRITABLE 缺省 409');
  assert.equal(routeError('E_BAD_REQUEST', 'x').status, 400, '共享码仍走 SHARED_STATUS');
  assert.equal(routeError('E_NOT_FOUND', 'x').status, 500, '不在两张表的码仍回落 500（调用方须显式给 404）');
});

test('errors：SHARED_STATUS 恰好 7 个共享码；MARKET_STATUS 仍 19 键且含全部共享码', () => {
  assert.deepEqual({ ...SHARED_STATUS }, {
    E_BAD_REQUEST: 400,
    E_ALREADY_INSTALLED: 409,
    E_SKILL_NAME_INVALID: 422,
    E_PACKAGE_INVALID: 422,
    E_INSTALL_BUSY: 429,
    E_INSTALL_IO: 500,
    E_INTERNAL: 500,
  }, 'SHARED_STATUS 只放两面共有码');
  assert.equal(Object.keys(MARKET_STATUS).length, 19, 'MARKET_STATUS 仍 19 键');
  for (const [code, status] of Object.entries(SHARED_STATUS)) {
    assert.equal(MARKET_STATUS[code], status, `MARKET_STATUS 继承 ${code} ⇒ ${status}`);
  }
  assert.equal(asMarketError({ code: 'E_PACKAGE_INVALID' }).code, 'E_PACKAGE_INVALID', '市场面认识共享码');
  assert.equal(asLocalError({ code: 'E_PACKAGE_INVALID' }).status, 422, '本地面认识共享码（来自 SHARED_STATUS）');
  assert.equal(asLocalError({ code: 'E_PACKAGE_INVALID' }).code, 'E_PACKAGE_INVALID', '本地面保留共享码');
});

/* ------------------------------------------------------------- constants */

test('constants：三个前缀与 install.js 的兼容导出一致', () => {
  assert.equal(TEMP_PREFIX, '.skc-install-', 'TEMP_PREFIX');
  assert.equal(UPDATE_PREFIX, '.skc-update-', 'UPDATE_PREFIX');
  assert.equal(BACKUP_PREFIX, '.skc-backup-', 'BACKUP_PREFIX');
  assert.equal(installTEMP, TEMP_PREFIX, 'install.js 仍导出同一个 TEMP_PREFIX');
});

/* ---------------------------------------------------------- bounded-cache */

test('createBoundedCache：LRU 淘汰最久未用、get 刷新 recency、clear/size/has/delete 语义', () => {
  const cache = createBoundedCache(3);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);
  assert.equal(cache.size(), 3, '三项装得下');
  assert.equal(cache.get('a'), 1, '命中 a → 刷新 recency');
  assert.equal(cache.has('b'), true, 'has 命中 b，不刷新 recency');
  cache.set('d', 4);
  assert.equal(cache.size(), 3, '超限后仍是 3');
  assert.equal(cache.has('b'), false, '最久未用的 b 被淘汰');
  assert.deepEqual(['a', 'c', 'd'].map((key) => cache.get(key)), [1, 3, 4], 'a/c/d 都还在');
  assert.equal(cache.get('missing'), undefined, '缺失 → undefined');
  assert.equal(cache.delete('a'), true, 'delete 返回 true');
  assert.equal(cache.delete('a'), false, '再 delete 返回 false');
  cache.clear();
  assert.equal(cache.size(), 0, 'clear 之后为空');
  const fallback = createBoundedCache(0);
  fallback.set('x', 1);
  assert.equal(fallback.get('x'), 1, '非法 maxEntries 回退默认，仍可用');
});

/* --------------------------------------------------- dependency direction */

/**
 * Every relative import specifier in one file: static `from '...'`, `import '...'`,
 * `export ... from '...'`, dynamic `import('...')`, and JSDoc `import('...')` type refs.
 * @param {string} text - source text.
 * @returns {string[]} the specifiers.
 */
function specifiersOf(text) {
  const out = new Set();
  const patterns = [
    /(?:from|import)\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    /import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
    /\bexport\s+(?:\*|\{[^}]*\})\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) out.add(match[1]);
  }
  return [...out];
}

/**
 * Walk one directory tree and return `[relativePath, text]` for every `.js` file.
 * @param {string} dir - absolute directory.
 * @param {string} [prefix] - relative prefix.
 * @returns {Promise<[string, string][]>} the files.
 */
async function jsFiles(dir, prefix = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await jsFiles(full, `${prefix}${entry.name}/`));
    else if (entry.name.endsWith('.js')) out.push([`${prefix}${entry.name}`, await readFile(full, 'utf8')]);
  }
  return out;
}

test('依赖方向门禁：lib/local 与 lib/market 互不 import（含 JSDoc），lib/shared 只依赖 node:*', async () => {
  const violations = [];
  for (const face of ['local', 'market']) {
    const other = face === 'local' ? 'market' : 'local';
    for (const [name, text] of await jsFiles(join(LIB, face))) {
      for (const spec of specifiersOf(text)) {
        if (spec.includes(`/${other}/`) || spec === `../${other}` || spec === `../${other}.js`) {
          violations.push(`lib/${face}/${name} → ${spec}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], `local ↔ market 之间不得有横向 import（含 JSDoc）：\n${violations.join('\n')}`);

  const sharedBad = [];
  for (const [name, text] of await jsFiles(join(LIB, 'shared'))) {
    for (const spec of specifiersOf(text)) {
      if (!spec.startsWith('node:')) sharedBad.push(`lib/shared/${name} → ${spec}`);
    }
  }
  assert.deepEqual(sharedBad, [], `lib/shared 只允许 import node:*：\n${sharedBad.join('\n')}`);
});


/**
 * Build the relative-import graph of a closed file set. Only edges whose specifier
 * resolves to another file in `files` are kept; imports outside the set are ignored.
 * @param {Map<string, string>} files - path relative to `lib/` -> source text.
 * @returns {Map<string, string[]>} adjacency list.
 */
function graphOf(files) {
  const graph = new Map();
  for (const [from, text] of files) {
    const edges = [];
    for (const spec of specifiersOf(text)) {
      const target = relative(LIB, resolve(LIB, dirname(from), spec)).split('\\').join('/');
      if (files.has(target) && !edges.includes(target)) edges.push(target);
    }
    graph.set(from, edges);
  }
  return graph;
}

/**
 * Find one directed cycle in a graph, or null when it is acyclic.
 * @param {Map<string, string[]>} graph - adjacency list.
 * @returns {string[]|null} the cycle path with its first node repeated at the end.
 */
function cycleOf(graph) {
  const state = new Map();
  const stack = [];
  const visit = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if ((state.get(next) ?? 0) === 0) {
        const found = visit(next);
        if (found !== null) return found;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };
  for (const node of graph.keys()) {
    if ((state.get(node) ?? 0) === 0) {
      const found = visit(node);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * Read `lib/routes.js` plus every `.js` under `lib/routes/` into one map keyed from `lib/`.
 * A missing entry file or directory throws on purpose (never a silent empty set).
 * @returns {Promise<Map<string, string>>} the route module set.
 */
async function routeFiles() {
  const files = new Map([['routes.js', await readFile(join(LIB, 'routes.js'), 'utf8')]]);
  for (const [name, text] of await jsFiles(join(LIB, 'routes'))) files.set(`routes/${name}`, text);
  return files;
}

test('依赖环门禁：lib/routes.js 与 lib/routes/** 的模块图无环，域模块不回指入口、context/wrapper 不依赖域', async () => {
  const files = await routeFiles();
  for (const name of ['routes.js', 'routes/context.js', 'routes/wrapper.js', 'routes/skills.js', 'routes/local.js', 'routes/market.js']) {
    assert.equal(files.has(name), true, `图里有 ${name}`);
  }
  const graph = graphOf(files);
  const cycle = cycleOf(graph);
  assert.equal(cycle, null, `路由层不得有相对 import 环：${cycle === null ? '' : cycle.join(' → ')}`);

  const domains = ['skills', 'local', 'market'].map((name) => `routes/${name}.js`);
  const bad = [];
  const targetOf = (from, spec) => relative(LIB, resolve(LIB, dirname(from), spec)).split('\\').join('/');
  for (const domain of domains) {
    for (const spec of specifiersOf(files.get(domain))) {
      const target = targetOf(domain, spec);
      if (target === 'routes.js') bad.push(`${domain} → ${spec}（域模块不得回指入口 routes.js）`);
      else if (domains.includes(target) && target !== domain) bad.push(`${domain} → ${spec}（域模块之间不得互相 import）`);
    }
  }
  for (const shared of ['routes/context.js', 'routes/wrapper.js']) {
    for (const spec of specifiersOf(files.get(shared))) {
      const target = targetOf(shared, spec);
      if (domains.includes(target)) bad.push(`${shared} → ${spec}（context/wrapper 不得 import 三个域模块）`);
    }
  }
  assert.deepEqual(bad, [], `路由层依赖约束被破坏：\n${bad.join('\n')}`);
});

test('依赖环门禁：mirror.js 与三个 mirror-* 子模块无环，子模块不回指 mirror.js、互不 import', async () => {
  const names = ['mirror.js', 'mirror-drift.js', 'mirror-icons.js', 'mirror-counts.js'];
  const files = new Map();
  for (const name of names) {
    files.set(`market/sources/${name}`, await readFile(join(LIB, 'market', 'sources', name), 'utf8'));
  }
  const graph = graphOf(files);
  const cycle = cycleOf(graph);
  assert.equal(cycle, null, `镜像层不得有相对 import 环：${cycle === null ? '' : cycle.join(' → ')}`);

  const children = names.filter((name) => name !== 'mirror.js').map((name) => `market/sources/${name}`);
  const bad = [];
  for (const child of children) {
    for (const spec of specifiersOf(files.get(child))) {
      const target = relative(LIB, resolve(LIB, dirname(child), spec)).split('\\').join('/');
      if (target === 'market/sources/mirror.js') bad.push(`${child} → ${spec}（子模块不得回指 mirror.js）`);
      else if (children.includes(target) && target !== child) bad.push(`${child} → ${spec}（mirror-* 子模块之间不得互相 import）`);
    }
  }
  assert.deepEqual(bad, [], `镜像层依赖约束被破坏：\n${bad.join('\n')}`);
});

test('依赖环检测器自测：合成环被检出、无环图通过、图外相对引用不成边', () => {
  const cycleStatic = graphOf(new Map([
    ['a.js', "import { b } from './b.js';"],
    ['b.js', "export * from './c.js';"],
    ['c.js', "import './a.js';"],
  ]));
  const found = cycleOf(cycleStatic);
  assert.notEqual(found, null, '静态 import / export-from 构成的环被检出');
  assert.equal(found.includes('a.js') && found.includes('b.js') && found.includes('c.js'), true,
    `环路径列出三个节点：${found.join(' → ')}`);

  const cycleDynamic = graphOf(new Map([
    ['d.js', "const m = await import('./e.js');"],
    ['e.js', "/** @type {import('./d.js').Thing} */\nexport const x = 1;"],
  ]));
  assert.notEqual(cycleOf(cycleDynamic), null, '动态 import 与 JSDoc import(...) 构成的环也被检出');

  const acyclic = graphOf(new Map([
    ['top.js', "import './mid.js';"],
    ['mid.js', "import '../outside.js';\nimport './leaf.js';"],
    ['leaf.js', 'export const leaf = 1;'],
  ]));
  assert.equal(cycleOf(acyclic), null, '无环图通过（指向图外文件的相对引用不成边）');
});

test('依赖方向门禁的探针：旧式 local→market import 会被检测器判红（防止检测逻辑空转）', () => {
  // The detector must flag a specifier like the old local/errors.js `import { ... } from '../market/errors.js'`
  // whether it is a static import or a JSDoc type reference. This pins the detector itself.
  const oldStatic = "import { MARKET_STATUS } from '../market/errors.js';";
  const oldJSDoc = " * @throws {import('../market/errors.js').MarketError} with `E_INSTALL_IO`";
  const hits = (text) => specifiersOf(text).filter((spec) => spec.includes('/market/'));
  assert.equal(hits(oldStatic).length, 1, '静态 import 被检出');
  assert.equal(hits(oldJSDoc).length, 1, 'JSDoc import(...) 也被检出');
  assert.equal(hits("import { x } from '../shared/errors.js';").length, 0, 'shared import 不被误报');
});
