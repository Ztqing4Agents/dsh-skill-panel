/**
 * The market read/write routes: fences, query fences, envelopes, and the installed map.
 *
 * Contracts: docs/contracts/backend-api.md (route table), (list semantics),
 * (whitelists), (codes and the `data` exception); case ids K35, K36.
 *
 * The routes are mounted against two fake adapters and a temp DSH home, so nothing
 * here reaches the network. What is being tested is the *fence*: which requests are
 * answered at all, and what the answer looks like when the upstream says no.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ROUTES, makeRoutes } from '../../lib/routes.js';
import { createInstaller } from '../../lib/market/install.js';
import { backfillPublisherId } from '../../lib/market/backfill.js';
import { createStore, storeFile } from '../../lib/market/store.js';
import { stableClaimKeyOf } from '../../src/client/domains/market/model.ts';
import { LOOPBACK_HEADERS, callRoute } from '../helpers/http.mjs';
import { ROOT } from '../helpers/ssr.mjs';
import { ledgerOf, metaOf } from '../helpers/meta.mjs';
import { tempDir } from '../helpers/tree.mjs';

/** The clock every route call is pinned to. */
const NOW = () => Date.parse('2026-11-09T06:00:00.000Z');

/** A market item, as an adapter would emit it. */
const ITEM = {
  sourceId: 'skillhub',
  id: 'skillhub:ake:dev-god',
  owner: 'ake',
  slug: 'dev-god',
  displayName: 'Dev God',
  summary: 'A fixture skill.',
  author: 'Ake',
  version: '1.0.0',
  downloads: 12,
  updatedAt: NOW(),
  category: 'dev-tools',
  iconUrl: 'https://cdn.skillhub.cn/skill-icons/ake/dev-god.png',
  packageKind: 'files',
};

/** A tiny SVG document, shaped like a Lucide icon. */
const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

/**
 * Build one fake adapter.
 * @param {{id: string, items?: object[], next?: string|null, total?: number|null,
 *   failList?: string, failDetail?: string, categories?: object[]|null,
 *   categoriesThrows?: boolean, counts?: Record<string, number|null>, countTotal?: number|null,
 *   countsThrows?: boolean, countsOk?: boolean, packageKind?: string}} options - adapter behaviour.
 * @returns {object} the adapter, with a log of the calls it received.
 */
function adapter(options) {
  const calls = [];
  return {
    id: options.id,
    labelKey: `market.source.${options.id}`,
    caps: {
      search: true,
      paged: true,
      categories: Array.isArray(options.categories),
      package: options.packageKind === 'zip' ? 'zip' : 'files',
    },
    calls,
    /**
     * Answer a listing.
     * @returns {Promise<object>} SourcePage.
     */
    async list() {
      calls.push('list');
      if (options.failList !== undefined) throw Object.assign(new Error('upstream down'), { code: options.failList });
      return { items: options.items ?? [ITEM], next: options.next ?? null, total: options.total ?? null };
    },
    /**
     * Answer a search.
     * @returns {Promise<object>} SourcePage.
     */
    async search(query) {
      calls.push(`search:${query.keyword}`);
      if (options.failList !== undefined) throw Object.assign(new Error('upstream down'), { code: options.failList });
      return { items: options.items ?? [ITEM], next: options.next ?? null, total: options.total ?? null };
    },
    /**
     * Answer a detail request.
     * @returns {Promise<object>} MarketDetail.
     */
    async detail(ref) {
      calls.push(`detail:${ref.owner}/${ref.slug}`);
      if (options.failDetail !== undefined) throw Object.assign(new Error('upstream down'), { code: options.failDetail });
      return {
        item: ITEM,
        overview: 'First line.',
        declaredName: ref.slug === 'dev-god' ? 'dev-god' : 'Design',
        nameValid: ref.slug === 'dev-god',
        files: [{ path: 'SKILL.md', size: 42 }],
        filesComplete: true,
      };
    },
    /**
     * Read the category table.
     * @returns {Promise<object>} the table.
     */
    async categories() {
      // The real adapter never throws: it degrades to `{items:[], ok:false}` so a dead
      // category endpoint cannot take the tab down (skillhub.js `categories`).
      if (options.categoriesThrows === true) return { items: [], ok: false, stale: false };
      return { items: options.categories ?? [], ok: true, stale: false };
    },
    /**
     * Read the per-category counts (chips numbers).
     * @returns {Promise<object>} counts, total and the `ok` flag.
     */
    async counts() {
      calls.push('counts');
      if (options.countsThrows === true) return { counts: {}, total: null, ok: false, stale: false };
      return {
        counts: options.counts ?? {},
        total: options.countTotal ?? null,
        ok: options.countsOk !== false,
        stale: false,
      };
    },
    /**
     * Serve one package file.
     * @param {object} plan - manifest.
     * @param {string} path - package path.
     * @returns {Promise<Buffer>} the bytes.
     */
    async fetchFile(plan, path) {
      calls.push(`fetch:${path}`);
      if (options.gate !== undefined) await options.gate;
      if (path !== 'SKILL.md') return Buffer.from('x');
      const name = options.declaredName ?? 'dev-god';
      return Buffer.from(`---\nname: ${name}\ndescription: Fixture.\n---\n`);
    },
    /**
     * Return the package manifest.
     * @returns {Promise<object>} SourcePlan.
     */
    async plan() {
      calls.push('plan');
      const declared = options.declaredName ?? 'dev-god';
      const body = Buffer.from(`---\nname: ${declared}\ndescription: Fixture.\n---\n`);
      return {
        version: options.planVersion ?? '1.0.0',
        // U29：稳定 id 由 `plan()` 给（真实实现从清单响应的 `namespace.displayName` 取）。
        // 不给 ⇒ 空串 = C 态。
        publisherId: options.publisherId ?? '',
        files: [{ path: 'SKILL.md', size: body.length }],
        meta: null,
      };
    },
    /**
     * Answer a version list (route #15).
     * @param {object} ref - item reference.
     * @returns {Promise<object>} MarketVersions.
     */
    async versions(ref) {
      calls.push(`versions:${ref.owner}/${ref.slug}`);
      if (options.failVersions !== undefined) {
        throw Object.assign(new Error('upstream down'), { code: options.failVersions });
      }
      return options.versions ?? {
        namespace: ref.owner,
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
      };
    },
  };
}

/**
 * Mount the market routes under test over a temp DSH home and two fake adapters.
 * @param {{skillhub?: object, clawhub?: object, withLedger?: boolean}} [options] adapters.
 * @returns {Promise<{byPath: Record<string, object>, dshHome: string, skillsRoot: string,
 *   sources: object[], close: () => Promise<void>}>} the mounted routes.
 */
async function mount(options = {}) {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const skillhub = options.skillhub ?? adapter({ id: 'skillhub', categories: [{ key: 'dev-tools', name: '开发工具', nameEn: 'Dev tools' }] });
  const skillhubIconCalls = [];
  if (skillhub.icons === undefined) {
    skillhub.icons = options.skillhubIcons ?? (async (refs) => {
      skillhubIconCalls.push(refs.map((ref) => `${ref.owner}:${ref.slug}`));
      const icons = {};
      const names = {};
      for (const ref of refs) {
        const key = `skillhub:${ref.owner}:${ref.slug}`;
        icons[key] = ref.slug.startsWith('has-icon') ? 'https://cdn.skillhub.example/icon.png' : null;
        // R9：标题与图标同一次 detail 出来，两张图逐键同序
        names[key] = ref.slug.startsWith('has-icon') ? `Skill ${ref.slug}` : null;
      }
      return { icons, names };
    });
  }
  const resets = [];
  const iconCalls = [];
  const clawhub = options.clawhub ?? adapter({ id: 'clawhub', packageKind: 'zip' });
  if (options.iconsResolver !== undefined) clawhub.icons = options.iconsResolver;
  if (clawhub.icons === undefined) {
    clawhub.icons = async (refs) => {
      iconCalls.push(refs);
      const icons = {};
      const names = {};
      for (const ref of refs) {
        const key = `clawhub:${ref.owner}:${ref.slug}`;
        icons[key] = ref.slug.startsWith('has-icon') ? 'https://cdn.example.com/zap.png' : null;
        names[key] = ref.slug.startsWith('has-icon') ? `Claw ${ref.slug}` : null;
      }
      return { icons, names };
    };
  }
  const sources = [skillhub, clawhub];
  const sourceById = (id) => sources.find((source) => source.id === id);
  const store = createStore({ dshHome: dir, skillsRoot, now: NOW });
  const installer = createInstaller({ skillsRoot, io: {}, sourceById, store, now: NOW });
  const routes = makeRoutes({}, {
    dshHome: dir,
    skillsRoot,
    version: '9.9.9-test',
    registry: undefined,
    sessions: undefined,
    logger: { warn: () => {} },
    market: {
      io: {},
      now: NOW,
      sources,
      sourceById,
      store,
      installer,
      skillsRoot,
      resetIconCache: () => resets.push('reset'),
    },
  });
  return {
    byPath: Object.fromEntries(routes.map((route) => [route.path, route])),
    dshHome: dir,
    skillsRoot,
    sources,
    skillhubIconCalls,
    iconCalls,
    resets,
    storeFile: storeFile(dir),
    installer,
    close: cleanup,
  };
}

test('K35 五条市场路由都在表里，且都只认一个方法（GET 四条 + POST install）', async () => {
  const mounted = await mount();
  try {
    const expected = {
      [ROUTES.marketBootstrap]: 'GET',
      [ROUTES.marketList]: 'GET',
      [ROUTES.marketDetail]: 'GET',
      [ROUTES.marketInstalled]: 'GET',
      [ROUTES.marketInstall]: 'POST',
    };
    for (const [path, allowed] of Object.entries(expected)) {
      assert.equal(typeof mounted.byPath[path], 'object', `${path} 已注册`);
      const wrong = allowed === 'GET' ? 'POST' : 'GET';
      const response = await callRoute(mounted.byPath[path], { method: wrong, headers: LOOPBACK_HEADERS });
      assert.equal(response.status, 405, `${path} 用 ${wrong} 应 405`);
      assert.equal(response.json.code, 'E_METHOD', `${path} 的错误码是 E_METHOD`);
    }
  } finally {
    await mounted.close();
  }
});

test('K35 非 loopback 请求一律 403 E_FORBIDDEN，且没有发生上游调用', async () => {
  const mounted = await mount();
  try {
    for (const path of [
      ROUTES.marketBootstrap, ROUTES.marketList, ROUTES.marketDetail,
      ROUTES.marketInstalled, ROUTES.marketInstall,
    ]) {
      const before = mounted.sources.reduce((sum, source) => sum + source.calls.length, 0);
      const response = await callRoute(mounted.byPath[path], {
        method: path === ROUTES.marketInstall ? 'POST' : 'GET',
        headers: LOOPBACK_HEADERS,
        body: JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }),
        remoteAddress: '10.0.0.2',
      });
      assert.equal(response.status, 403, `${path} 对非回环来源返回 403`);
      assert.equal(response.json.code, 'E_FORBIDDEN', `${path} 的错误码是 E_FORBIDDEN`);
      assert.equal(response.json.data, null, '本地路由的失败信封 data 是 null');
      const after = mounted.sources.reduce((sum, source) => sum + source.calls.length, 0);
      assert.equal(after, before, `${path} 被挡下时没有触达上游`);
    }
  } finally {
    await mounted.close();
  }
});

test('K35 bootstrap：七个键，sources 是两个 scope，source 回显算的是哪一档', async () => {
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      categories: [{ key: 'dev-tools', name: '开发编程', nameEn: 'Dev tools' }],
      counts: { 'dev-tools': 137000 },
      countTotal: 2540000,
    }),
  });
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'bootstrap 200');
    assert.equal(response.json.code, 'OK', '信封 code 是 OK');
    assert.deepEqual(Object.keys(response.json.data).sort(),
      ['categories', 'categoriesOk', 'categoriesStale', 'countsOk', 'source', 'sources', 'total'],
      '恰好七个键（U8 加了 source：这三个数字属于哪一档）');
    assert.deepEqual(
      response.json.data.sources.map((source) => source.id),
      ['skillhub', 'clawhub'],
      '范围轴两项（all 已下线），skillhub 排第一',
    );
    assert.deepEqual(response.json.data.sources[0], {
      id: 'skillhub',
      labelKey: 'market.source.skillhub',
      hasCategories: true,
      packageKind: 'files',
    }, 'scope 描述符形状固定（界面按它渲染筛选项，不枚举）');
    assert.deepEqual(
      response.json.data.sources.map((source) => source.hasCategories),
      [true, true],
      'U8 起两个 scope 都有分类表（ClawHub 终于有 chips）',
    );
    assert.equal(response.json.data.source, 'skillhub', '缺省算的是首可见源 skillhub 这一档');
    assert.deepEqual(response.json.data.categories, [{ key: 'dev-tools', name: '开发编程', nameEn: 'Dev tools', count: 137000 }], '分类表透传并带上各自的 count');
    assert.equal(response.json.data.categoriesOk, true, '分类读成功');
    assert.equal(response.json.data.total, 2540000, 'total 是「全部」的数量');
    assert.equal(response.json.data.countsOk, true, '计数齐全');
  } finally {
    await mounted.close();
  }
});

test('K35 bootstrap 的分类失败不报错：categoriesOk=false + 空数组，列表照常可用', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', categoriesThrows: true }) });
  try {
    const boot = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(boot.status, 200, '分类失败不是整页失败');
    assert.equal(boot.json.data.categoriesOk, false, 'categoriesOk 报 false');
    assert.deepEqual(boot.json.data.categories, [], '分类表为空');
    const list = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub`,
    });
    assert.equal(list.status, 200, '列表仍然可用');
  } finally {
    await mounted.close();
  }
});

test('K35 list：200 只含七个键，一个 scope 一次请求，服务端不合并', async () => {
  const mounted = await mount();
  try {
    const skillhub = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub&limit=3`,
    });
    assert.equal(skillhub.status, 200, 'list 200');
    assert.deepEqual(Object.keys(skillhub.json.data).sort(),
      ['category', 'items', 'keyword', 'next', 'sort', 'source', 'total'], '恰好七个键（列表返回形状）');
    assert.equal(skillhub.json.data.source, 'skillhub', '回显的是 scope（范围轴），不是身份 id');
    assert.equal(skillhub.json.data.sort, 'recommended', 'sort 缺省 recommended');
    assert.equal(skillhub.json.data.keyword, '', '没有关键词');
    assert.equal(skillhub.json.data.category, null, '没有分类');
    assert.deepEqual(skillhub.json.data.items, [ITEM], '条目原样下发');
    assert.equal(skillhub.json.data.next, null, '没有下一页');
  } finally {
    await mounted.close();
  }
});

test('K36 list：未知 source 仍是 400；缺 source 取首可见源 skillhub，显式 all 已下线 ⇒ 400', async () => {
  const mounted = await mount();
  try {
    for (const source of ['nope', 'SkillHub', 'community']) {
      const response = await callRoute(mounted.byPath[ROUTES.marketList], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketList}?source=${encodeURIComponent(source)}`,
      });
      assert.equal(response.status, 400, `source=${source} 应 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', `source=${source} 的错误码是 E_BAD_QUERY`);
    }
    // Phase 2: a request without `source` falls on the first visible source (skillhub);
    // an explicit `all` is no longer a scope and is refused.
    const plain = await callRoute(mounted.byPath[ROUTES.marketList], { headers: LOOPBACK_HEADERS, url: ROUTES.marketList });
    assert.equal(plain.status, 200, '缺 source 200');
    assert.equal(plain.json.data.source, 'skillhub', '缺 source 回显首可见源 skillhub');
    const all = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=all`,
    });
    assert.equal(all.status, 400, 'source=all ⇒ 400');
    assert.equal(all.json.code, 'E_BAD_QUERY', 'source=all 的码是 E_BAD_QUERY');
  } finally {
    await mounted.close();
  }
});

test('K36 list：坏游标是 400 而不是 500，limit 越界被夹取不报错', async () => {
  const mounted = await mount();
  try {
    const badCursor = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub&cursor=not-a-token`,
    });
    assert.equal(badCursor.status, 400, '坏游标 400');
    assert.equal(badCursor.json.code, 'E_BAD_QUERY', '坏游标的错误码是 E_BAD_QUERY');
    for (const limit of ['0', '999']) {
      const response = await callRoute(mounted.byPath[ROUTES.marketList], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketList}?source=skillhub&limit=${limit}`,
      });
      assert.equal(response.status, 200, `limit=${limit} 被夹取而不是报错`);
    }
    const badLimit = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub&limit=abc`,
    });
    assert.equal(badLimit.status, 400, '非数字 limit 是 400');
  } finally {
    await mounted.close();
  }
});

test('K36 list：关键词非空自动走 search，为空走 list', async () => {
  const mounted = await mount();
  try {
    const source = mounted.sources[0];
    source.calls.length = 0;
    await callRoute(mounted.byPath[ROUTES.marketList], { headers: LOOPBACK_HEADERS, url: `${ROUTES.marketList}?source=skillhub` });
    assert.deepEqual(source.calls, ['list'], '没有关键词时调用 list');
    source.calls.length = 0;
    const searched = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub&keyword=ui%20design`,
    });
    assert.deepEqual(source.calls, ['search:ui design'], '有关键词时调用 search');
    assert.equal(searched.json.data.keyword, 'ui design', 'keyword 回显（客户端用它显示「没有搜到」）');
  } finally {
    await mounted.close();
  }
});

test('K36 list：上游失败用 HTTP 状态码表达（502/503/504），不塞进 200 的响应体', async () => {
  for (const [code, status] of [
    ['E_SOURCE_UNAVAILABLE', 503],
    ['E_SOURCE_TIMEOUT', 504],
    ['E_SOURCE_BAD_RESPONSE', 502],
  ]) {
    const mounted = await mount({ skillhub: adapter({ id: 'skillhub', failList: code }) });
    try {
      const response = await callRoute(mounted.byPath[ROUTES.marketList], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketList}?source=skillhub`,
      });
      assert.equal(response.status, status, `${code} 对应 ${status}`);
      assert.equal(response.json.code, code, '错误码原样');
      assert.equal(response.json.data, null, '上游失败没有 detail，data 是 null');
    } finally {
      await mounted.close();
    }
  }
});

test('K36 detail：缺 source/owner/slug 都是 400；成功时补出 installTo', async () => {
  const mounted = await mount();
  try {
    for (const query of ['', '?source=skillhub', '?source=skillhub&owner=ake', '?source=skillhub&slug=dev-god']) {
      const response = await callRoute(mounted.byPath[ROUTES.marketDetail], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketDetail}${query}`,
      });
      assert.equal(response.status, 400, `detail${query || '（无参数）'} 应 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', '缺参的错误码是 E_BAD_QUERY');
    }
    const ok = await callRoute(mounted.byPath[ROUTES.marketDetail], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketDetail}?source=skillhub&owner=ake&slug=dev-god`,
    });
    assert.equal(ok.status, 200, 'detail 200');
    assert.deepEqual(Object.keys(ok.json.data).sort(),
      ['declaredName', 'files', 'filesComplete', 'iconUrl', 'installTo', 'item', 'nameValid', 'overview'],
      'MarketDetail 八个键（iconUrl 是给详情头与确认弹窗的那一份）');
    assert.equal(ok.json.data.nameValid, true, '声明名合规');
    assert.equal(ok.json.data.installTo, join(mounted.skillsRoot, 'dev-god'), 'installTo 由路由补（适配器不碰磁盘）');
    assert.equal(ok.json.data.files.length, 1, '文件清单透传');
    // 两个字段必须恒等：客户端可能读 detail.iconUrl，也可能读 detail.item.iconUrl，不能一个有一个没有。
    assert.equal(ok.json.data.iconUrl, ok.json.data.item.iconUrl, '顶层 iconUrl 与 item.iconUrl 恒等');
    assert.equal(ok.json.data.iconUrl, ITEM.iconUrl, '值就是适配器给的那一个');
  } finally {
    await mounted.close();
  }
});

test('K36 detail：声明名不合规时 installTo 退回 skillsRoot，nameValid=false', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketDetail], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketDetail}?source=skillhub&owner=ake&slug=${encodeURIComponent('Design')}`,
    });
    assert.equal(response.status, 200, 'detail 200（不合规也照常给详情）');
    assert.equal(response.json.data.nameValid, false, 'nameValid=false');
    assert.equal(response.json.data.declaredName, 'Design', '声明名原样给出');
    assert.equal(response.json.data.installTo, mounted.skillsRoot, '不合规时 installTo 退回 skillsRoot');
  } finally {
    await mounted.close();
  }
});

test('K36 installed：没有台账时 readable=false、items 与 claims 都是空对象', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'installed 200（台账缺失不是错误）');
    // `claims` 恒为对象：浏览器直接索引它，缺一个键就等于「这张卡没被认领」，与 `{}` 同义，
    // 所以缺省必须写成 `{}` 而不是省掉（老 Host 那条路由由浏览器 `?? {}` 兜）。
    // U29 加了第三张表 `claimsById`（`publisherId:slug`，跨 source 的强认领）：同样恒为对象。
    assert.deepEqual(response.json.data, { items: {}, claims: {}, claimsById: {}, readable: false },
      'readable=false + 三张空表');
  } finally {
    await mounted.close();
  }
});

test('K36 installed：台账读不出来时也降级成 readable=false，不抛 500', async () => {
  const mounted = await mount();
  try {
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    const { writeFile } = await import('node:fs/promises');
    await writeFile(mounted.storeFile, '{ not json', 'utf8');
    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, '损坏的台账不把整页打挂');
    assert.equal(response.json.data.readable, false, 'readable=false');
    assert.deepEqual(response.json.data.items, {}, 'items 为空');
  } finally {
    await mounted.close();
  }
});

test('K36 installed：每项恰好 {name,version,path,skillFile,exists}——path 是目录，skillFile 是里面的 SKILL.md', async () => {
  const mounted = await mount();
  try {
    // Install once, so the ledger really holds a row and the answer's versions come from it.
    const installed = await callRoute(mounted.byPath[ROUTES.marketInstall], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }),
    });
    assert.equal(installed.status, 200, '先装一个，再读台账');

    const answer = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    const read = answer.json.data;
    assert.equal(read.readable, true, '台账可读');
    assert.deepEqual(Object.keys(read.items), ['skillhub:ake:dev-god'], '键仍是 source:owner:slug');
    const row = read.items['skillhub:ake:dev-god'];
    assert.deepEqual(
      Object.keys(row).sort(),
      ['exists', 'name', 'path', 'skillFile', 'version'],
      '恰好五个字段（多一个就是又给浏览器派了一份它不用的活）',
    );
    assert.equal(row.name, 'dev-god', 'name 仍是目录名');
    assert.equal(row.version, '1.0.0', '版本来自台账');
    assert.equal(row.path, join(mounted.skillsRoot, 'dev-god'), 'path 是目录');
    assert.equal((await stat(row.path)).isDirectory(), true, 'path 真的还是个目录（写入路由要的是里面的文件）');
    assert.equal(row.skillFile, join(row.path, 'SKILL.md'), 'skillFile 就是那个目录里的 SKILL.md');
    assert.notEqual(row.skillFile, row.path, 'skillFile 不是目录本身');
    assert.equal(row.skillFile.endsWith('/'), false, 'skillFile 不以 / 结尾（它指名的是一份文件）');
    assert.equal(row.exists, true, '目录还在');

    // 目录被删掉：exists 变 false，skillFile 照给——客户端不该自己拼这个字符串。
    await rm(row.path, { recursive: true, force: true });
    const after = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    const gone = after.json.data.items['skillhub:ake:dev-god'];
    assert.equal(after.json.data.readable, true, '台账仍可读（目录没了不等于台账坏了）');
    assert.equal(gone.exists, false, 'exists:false');
    assert.equal(gone.path, row.path, 'path 不变（记录还在）');
    assert.equal(
      gone.skillFile,
      join(mounted.skillsRoot, 'dev-god', 'SKILL.md'),
      'skillFile 仍然给出：这一行仍是「装过」的记录，只是文件不在了',
    );
    // 无台账的那一档见上面两条既有用例：items:{} + readable:false，这一轮没有改。
  } finally {
    await mounted.close();
  }
});

test('K184 market/installed 去污：items/claims/claimsById 跳过 local 与 github，两条 local 不互相覆盖，市场记录照旧', async () => {
  const mounted = await mount();
  try {
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.storeFile, JSON.stringify({
      version: 2,
      installs: [
        { source: 'local', name: 'local-one', dirName: 'local-one', fromPath: '/old/one' },
        { source: 'local', name: 'local-two', dirName: 'local-two', fromPath: '/old/two' },
        { source: 'github', ownerHandle: 'anthropics', slug: 'skills', repo: 'github.com/anthropics/skills', name: 'github-one', version: null },
        { source: 'skillhub', publisherId: 'user_a', ownerHandle: 'ake', slug: 'dev-god', name: 'dev-god', version: '1.0.0' },
        { source: 'clawhub', publisherId: 'user_b', ownerHandle: 'guipi888', slug: 'find-skills', name: 'find-skills', version: '1.7.0' },
      ],
    }), 'utf8');

    const answer = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(answer.status, 200, 'installed 200');
    const { items, claims, claimsById, readable } = answer.json.data;
    assert.equal(readable, true, '台账可读性不变');
    assert.deepEqual(Object.keys(items).sort(), ['clawhub:guipi888:find-skills', 'skillhub:ake:dev-god'],
      'items 只剩两条市场键：没有 local::、没有 github:*');
    assert.equal(Object.hasOwn(items, 'local::'), false, '两条 local 不再互相覆盖成一条 local:: 死条目');
    assert.equal(Object.hasOwn(items, 'local:local-one:'), false, 'local 记录的键不出现在 items');
    assert.equal(Object.hasOwn(items, 'github:anthropics:skills'), false, 'github 记录不进 items');
    assert.deepEqual(Object.keys(claims).sort(), ['clawhub:find-skills', 'skillhub:dev-god'],
      'claims 只由市场记录组成');
    assert.equal(Object.hasOwn(claims, 'github:skills'), false, 'github 记录不进 claims');
    assert.deepEqual(Object.keys(claimsById).sort(), ['user_a:dev-god', 'user_b:find-skills'],
      'claimsById 只由市场记录组成');
    assert.equal(claims['skillhub:dev-god'].owner, 'ake', '市场 claims 照旧带 handle');
    assert.equal(claimsById['user_b:find-skills'].owner, 'guipi888', '市场 claimsById 照旧带 publisherId:slug');

    // 同一个过滤也在 store.installed() 本体上成立（路由只是转发）。
    const store = createStore({ dshHome: mounted.dshHome, skillsRoot: mounted.skillsRoot, now: NOW });
    const direct = await store.installed();
    assert.deepEqual(Object.keys(direct.items).sort(), ['clawhub:guipi888:find-skills', 'skillhub:ake:dev-god'],
      '直接调用 store.installed() 同样跳过 local/github');
  } finally {
    await mounted.close();
  }
});

test('K36 install：body 超 64 KiB 是 400 E_BAD_REQUEST，且没有发起安装', async () => {
  const mounted = await mount();
  try {
    const big = JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god', pad: 'x'.repeat(70 * 1024) });
    const response = await callRoute(mounted.byPath[ROUTES.marketInstall], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: big,
    });
    assert.equal(response.status, 400, '超 64 KiB 的 body 返回 400');
    assert.equal(response.json.code, 'E_BAD_REQUEST', '错误码是 E_BAD_REQUEST');
    const calls = mounted.sources.reduce((sum, source) => sum + source.calls.length, 0);
    assert.equal(calls, 0, '被挡下的 body 没有触发任何上游调用');
  } finally {
    await mounted.close();
  }
});

test('K36 install：非对象 body 是 E_BAD_REQUEST，对象但字段不合规是 E_BAD_QUERY（都是 400）', async () => {
  const mounted = await mount();
  try {
    const cases = [
      ['[]', 'E_BAD_REQUEST'],
      ['"text"', 'E_BAD_REQUEST'],
      ['{}', 'E_BAD_QUERY'],
      ['{"source":"skillhub"}', 'E_BAD_QUERY'],
      ['{"source":"all","owner":"a","slug":"b"}', 'E_BAD_QUERY'],
    ];
    for (const [body, code] of cases) {
      const response = await callRoute(mounted.byPath[ROUTES.marketInstall], {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body,
      });
      assert.equal(response.status, 400, `body=${body} 应 400`);
      assert.equal(response.json.code, code, `body=${body} 的错误码是 ${code}`);
    }
  } finally {
    await mounted.close();
  }
});

test('K36 install：成功时回八个字段，且技能真的落进临时 skillsRoot', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketInstall], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }),
    });
    assert.equal(response.status, 200, 'install 200');
    assert.deepEqual(Object.keys(response.json.data).sort(),
      ['bytes', 'files', 'name', 'owner', 'path', 'slug', 'source', 'version'], '恰好八个键');
    assert.equal(response.json.data.path, join(mounted.skillsRoot, 'dev-god'), '落点是临时 skillsRoot，绝不是 ~/.dsh/skills');
    const installed = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(installed.json.data.readable, true, '装完之后台账可读');
    assert.equal(Object.keys(installed.json.data.items).length, 1, '台账里有一条');
  } finally {
    await mounted.close();
  }
});

test('K36 install：路径在 body 里不会生效（只认 source/owner/slug/version）', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketInstall], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        source: 'skillhub',
        owner: 'ake',
        slug: 'dev-god',
        path: '/tmp/elsewhere',
        files: ['../evil.sh'],
        name: 'hijacked',
      }),
    });
    assert.equal(response.status, 200, '多余字段被忽略，安装照常');
    assert.equal(response.json.data.name, 'dev-god', '落盘名来自包内声明，不是 body');
    assert.equal(response.json.data.path, join(mounted.skillsRoot, 'dev-god'), '落点由 Host 决定');
  } finally {
    await mounted.close();
  }
});

test('K36 市场路由的失败信封是唯一允许带 data 的：已装与坏名各带自己的小对象', async () => {
  const mounted = await mount();
  try {
    const body = JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    await callRoute(mounted.byPath[ROUTES.marketInstall], { method: 'POST', headers: LOOPBACK_HEADERS, body });
    const again = await callRoute(mounted.byPath[ROUTES.marketInstall], { method: 'POST', headers: LOOPBACK_HEADERS, body });
    assert.equal(again.status, 409, '第二次安装 409');
    assert.equal(again.json.code, 'E_ALREADY_INSTALLED', '错误码 E_ALREADY_INSTALLED');
    assert.equal(again.json.data.path, join(mounted.skillsRoot, 'dev-god'), 'data.path 指出已装在哪');
    assert.deepEqual(
      again.json.data.existing,
      { name: 'dev-god', version: '1.0.0', sourceId: 'skillhub', ownerHandle: 'ake' },
      'data.existing 报出已有版本、来源 id 与所有者 handle（客户端据此区分「同源已装」与「跨源占用」）',
    );
  } finally {
    await mounted.close();
  }
});

test('K36 市场路由不参与磁盘扫描：skillsRoot 不存在也能列表', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const skillhub = adapter({ id: 'skillhub' });
    const sourceById = (id) => (id === 'skillhub' ? skillhub : undefined);
    const store = createStore({ dshHome: dir, skillsRoot: join(dir, 'absent'), now: NOW });
    const routes = makeRoutes({}, {
      dshHome: dir,
      skillsRoot: join(dir, 'absent'),
      version: '9.9.9-test',
      registry: undefined,
      sessions: undefined,
      logger: { warn: () => {} },
      market: {
        io: {},
        now: NOW,
        sources: [skillhub],
        sourceById,
        store,
        installer: createInstaller({ skillsRoot: join(dir, 'absent'), io: {}, sourceById, store, now: NOW }),
        skillsRoot: join(dir, 'absent'),
      },
    });
    const list = routes.find((route) => route.path === ROUTES.marketList);
    const response = await callRoute(list, { headers: LOOPBACK_HEADERS, url: `${ROUTES.marketList}?source=skillhub` });
    assert.equal(response.status, 200, '市场列表不需要 skillsRoot 存在（与已安装页签的磁盘面分离）');
  } finally {
    await cleanup();
  }
});

test('K53 bootstrap 的计数降级：计数失败不报错，count 全 null + countsOk:false，列表照常', async () => {
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      categories: [
        { key: 'dev-tools', name: '开发编程', nameEn: 'Dev tools' },
        { key: 'office', name: '办公效率', nameEn: 'Office' },
      ],
      countsThrows: true,
    }),
  });
  try {
    const boot = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(boot.status, 200, '计数失败不是整页失败（市场错误码）');
    assert.equal(boot.json.data.countsOk, false, 'countsOk 报 false');
    assert.equal(boot.json.data.total, null, 'total 也是 null');
    assert.deepEqual(
      boot.json.data.categories.map((entry) => entry.count),
      [null, null],
      '每个分类的 count 都是 null —— 界面据此整段不渲染数字',
    );
    assert.deepEqual(
      boot.json.data.categories.map((entry) => entry.key),
      ['dev-tools', 'office'],
      '分类本身照常下发（chips 还能点）',
    );
    assert.equal(boot.json.data.categoriesOk, true, '分类表本身没问题');
    const list = await callRoute(mounted.byPath[ROUTES.marketList], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketList}?source=skillhub`,
    });
    assert.equal(list.status, 200, '列表仍然可用');
  } finally {
    await mounted.close();
  }
});

test('K53 bootstrap 对「没有 counts 能力的源」与脏数字的处理', async () => {
 // 第三个源只实现 那些函数、没有 counts：bootstrap 仍要 200，只是没有数字。
  const bare = adapter({ id: 'skillhub', categories: [{ key: 'dev-tools', name: '开发编程', nameEn: 'Dev tools' }] });
  delete bare.counts;
  const mounted = await mount({ skillhub: bare });
  try {
    const boot = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(boot.status, 200, '没有 counts 不是错误');
    assert.equal(boot.json.data.countsOk, false, '没有实现 ⇒ countsOk:false');
    assert.equal(boot.json.data.total, null, 'total 为 null');
    assert.deepEqual(boot.json.data.categories.map((entry) => entry.count), [null], '分类项 count 为 null');
  } finally {
    await mounted.close();
  }

  // 上游脏数据（小数 / 字符串）在路由层被 `Number.isInteger` 挡掉，界面不会显示 "1.5"。
  const dirty = adapter({
    id: 'skillhub',
    categories: [
      { key: 'dev-tools', name: '开发编程', nameEn: 'Dev tools' },
      { key: 'office', name: '办公效率', nameEn: 'Office' },
    ],
  });
  dirty.counts = async () => ({ counts: { 'dev-tools': 1.5, office: '9' }, total: 2.5, ok: true });
  const dirtyMounted = await mount({ skillhub: dirty });
  try {
    const boot = await callRoute(dirtyMounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.deepEqual(
      boot.json.data.categories.map((entry) => entry.count),
      [null, null],
      '小数与字符串都当成「没数」',
    );
    assert.equal(boot.json.data.total, null, 'total 的小数同样被挡');
  } finally {
    await dirtyMounted.close();
  }
});

test('bootstrap 的 ?refresh=1 仍会清图标缓存（U7 之后两条代理路由已删，这条只守 refresh）', async () => {
  const mounted = await mount();
  try {
    assert.deepEqual(mounted.resets, [], '还没有清过缓存');
    await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS, url: `${ROUTES.marketBootstrap}?refresh=1` });
    assert.deepEqual(mounted.resets, ['reset'], '?refresh=1 清一次图标缓存（调试用）');
    await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(mounted.resets.length, 1, '不带 refresh 不清');
  } finally {
    await mounted.close();
  }
});

test('K57 POST market/icons：批量语义（≤24、去重、按请求顺序、单条 null 不影响整批）', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketIcons];
    const body = JSON.stringify({
      source: 'clawhub',
      items: [
        { owner: 'o', slug: 'has-icon-one' },
        { owner: 'o', slug: 'plain' },
        { owner: 'o', slug: 'has-icon-one' },
      ],
    });
    const good = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body });
    assert.equal(good.status, 200, '200');
    assert.deepEqual(Object.keys(good.json), ['code', 'data', 'message'], '信封还是 code/data/message');
    assert.equal(good.json.code, 'OK', '成功信封 code OK');
    // R9：图标与标题一起回，两张图逐键同序
    assert.deepEqual(Object.keys(good.json.data), ['icons', 'names'], 'data 是 icons + names');
    assert.deepEqual(Object.keys(good.json.data.names), Object.keys(good.json.data.icons), '两张图逐键同序');
    assert.deepEqual(
      Object.keys(good.json.data.icons),
      ['clawhub:o:has-icon-one', 'clawhub:o:plain'],
      '键按请求顺序排列，重复项已去重',
    );
    assert.equal(good.json.data.icons['clawhub:o:has-icon-one'], 'https://cdn.example.com/zap.png', '有图标的那条');
    assert.equal(good.json.data.icons['clawhub:o:plain'], null, '没有图标的那条是 null，不是缺键');
    assert.equal(good.json.data.names['clawhub:o:has-icon-one'], 'Claw has-icon-one', '标题也回来了');
    assert.equal(good.json.data.names['clawhub:o:plain'], null, '没有标题的那条是 null（键在）');
    assert.deepEqual(mounted.iconCalls[0], [{ owner: 'o', slug: 'has-icon-one' }, { owner: 'o', slug: 'plain' }], '去重后才交给适配器');

    const tooMany = JSON.stringify({ source: 'clawhub', items: Array.from({ length: 25 }, (_, i) => ({ owner: 'o', slug: `s-${i}` })) });
    const capped = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: tooMany });
    assert.equal(capped.status, 400, '25 条 ⇒ 400');
    assert.equal(capped.json.code, 'E_BAD_REQUEST', '条数越界是 E_BAD_REQUEST');

    const cases = [
      [{ source: 'nope', items: [{ owner: 'o', slug: 's' }] }, 'E_BAD_QUERY', '未注册的源'],
      [{ source: 'clawhub', items: [] }, 'E_BAD_REQUEST', '空数组'],
      [{ source: 'clawhub' }, 'E_BAD_REQUEST', '没有 items'],
      [{ source: 'clawhub', items: [{ owner: 'o' }] }, 'E_BAD_QUERY', '缺 slug'],
      [{ source: 'clawhub', items: [{ owner: '../x', slug: 's' }] }, 'E_BAD_QUERY', 'owner 带路径'],
      [{ source: 'clawhub', items: ['nope'] }, 'E_BAD_REQUEST', '元素不是对象'],
    ];
    for (const [payload, code, why] of cases) {
      const bad = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: JSON.stringify(payload) });
      assert.equal(bad.status, 400, `${why} ⇒ 400`);
      assert.equal(bad.json.code, code, `${why} ⇒ ${code}`);
    }
    // R7：SkillHub 现在是合法源（已安装行也要图），混合批次见 K64。
    const skillhubBatch = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ source: 'skillhub', items: [{ owner: 'ake', slug: 'has-icon-skill' }] }),
    });
    assert.equal(skillhubBatch.status, 200, 'SkillHub 批次 ⇒ 200（不再被当成未注册源）');
    assert.deepEqual(Object.keys(skillhubBatch.json.data.icons), ['skillhub:ake:has-icon-skill'], '键带源前缀');
    assert.deepEqual(Object.keys(skillhubBatch.json.data.names), ['skillhub:ake:has-icon-skill'], '标题图同键');

    const notJson = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: 'not json' });
    assert.equal(notJson.status, 400, '非 JSON ⇒ 400');
    assert.equal(notJson.json.code, 'E_BAD_REQUEST', '非 JSON 是 E_BAD_REQUEST');

    const wrongMethod = await callRoute(route, { method: 'GET', headers: LOOPBACK_HEADERS });
    assert.equal(wrongMethod.status, 405, '只认 POST');
    const foreign = await callRoute(route, {
      method: 'POST',
      headers: { host: 'evil.example.com' },
      remoteAddress: '203.0.113.9',
      body,
    });
    assert.equal(foreign.status, 403, '非本机 403');
    assert.equal(mounted.iconCalls.length, 1, '被拒的请求一次都没到适配器');
  } finally {
    await mounted.close();
  }
});

test('K64 POST market/icons 收 per-item source：混合批次两源都在、按请求顺序、顶层 source 作缺省', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketIcons];
    const mixed = JSON.stringify({
      items: [
        { source: 'skillhub', owner: 'ake', slug: 'has-icon-hub' },
        { source: 'clawhub', owner: 'awspace', slug: 'has-icon-one' },
        { source: 'skillhub', owner: 'ake', slug: 'plain-hub' },
        { source: 'clawhub', owner: 'awspace', slug: 'plain' },
        { source: 'skillhub', owner: 'ake', slug: 'has-icon-hub' },
      ],
    });
    const response = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: mixed });
    assert.equal(response.status, 200, '混合批次 200');
    assert.deepEqual(
      Object.keys(response.json.data.icons),
      ['skillhub:ake:has-icon-hub', 'clawhub:awspace:has-icon-one', 'skillhub:ake:plain-hub', 'clawhub:awspace:plain'],
      '两源的键都在，按请求顺序，完整键去重（重复的 skillhub 条目只出现一次）',
    );
    assert.deepEqual(Object.keys(response.json.data), ['icons', 'names'], 'K64 的 data 也是两张图');
    assert.equal(response.json.data.icons['skillhub:ake:has-icon-hub'], 'https://cdn.skillhub.example/icon.png', 'SkillHub 那条取到图');
    assert.equal(response.json.data.icons['clawhub:awspace:has-icon-one'], 'https://cdn.example.com/zap.png', 'ClawHub 那条照旧');
    assert.equal(response.json.data.icons['skillhub:ake:plain-hub'], null, 'SkillHub 没图 ⇒ null');
    assert.deepEqual(mounted.skillhubIconCalls[0], ['ake:has-icon-hub', 'ake:plain-hub'], '每个源只看到自己那几条（重复项已去掉）');
    assert.deepEqual(mounted.iconCalls[0], [{ owner: 'awspace', slug: 'has-icon-one' }, { owner: 'awspace', slug: 'plain' }], 'ClawHub 同样');

    // 顶层 source 作为缺省值：条目不带 source 时用它
    const fallback = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ source: 'skillhub', items: [{ owner: 'ake', slug: 'has-icon-hub' }] }),
    });
    assert.equal(fallback.status, 200, '顶层 source 生效');
    assert.equal(fallback.json.data.icons['skillhub:ake:has-icon-hub'], 'https://cdn.skillhub.example/icon.png', '缺省值走 skillhub');

    // item 覆盖顶层：同一批里两种来源都能各按自己的来
    const override = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        source: 'clawhub',
        items: [{ owner: 'ake', slug: 'has-icon-hub', source: 'skillhub' }, { owner: 'awspace', slug: 'has-icon-one' }],
      }),
    });
    assert.equal(override.status, 200, 'item 覆盖顶层 200');
    assert.deepEqual(
      Object.keys(override.json.data.icons),
      ['skillhub:ake:has-icon-hub', 'clawhub:awspace:has-icon-one'],
      'item 的 source 赢，缺省值补另一条',
    );

    // 未注册源 ⇒ 400 E_BAD_QUERY（不管在顶层还是在条目上）
    for (const payload of [
      { source: 'nope', items: [{ owner: 'a', slug: 'b' }] },
      { items: [{ source: 'nope', owner: 'a', slug: 'b' }] },
      { source: 'clawhub', items: [{ source: 'nope', owner: 'a', slug: 'b' }] },
    ]) {
      const bad = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: JSON.stringify(payload) });
      assert.equal(bad.status, 400, `${JSON.stringify(payload).slice(0, 40)} ⇒ 400`);
      assert.equal(bad.json.code, 'E_BAD_QUERY', '未注册源是 E_BAD_QUERY（不是形状错误）');
    }

    // KI-R7-1 的现场：只要有一条 owner/slug 不合规，整批 400 ⇒ 客户端 catch 后把**整批**记成
    // tried（这一批里的好条目也一起失去图标）。Host 的 isUpstreamIdentity 目前保证不会发出这种
    // 请求（K62 钉住），所以这是纵深防御缺口，不是线上故障；已报 Engineer。
    const poisoned = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        items: [
          { source: 'skillhub', owner: 'ake', slug: 'has-icon-hub' },
          { source: 'skillhub', owner: '', slug: 'x' },
        ],
      }),
    });
    assert.equal(poisoned.status, 400, '一条坏条目 ⇒ 整批 400（好条目也拿不到图）');
    assert.equal(poisoned.json.code, 'E_BAD_QUERY', '坏条目是 E_BAD_QUERY');

    // > 24 条是形状问题 ⇒ E_BAD_REQUEST（合计口径，不分源）
    const tooMany = JSON.stringify({
      items: Array.from({ length: 25 }, (_, index) => ({ source: index % 2 === 0 ? 'skillhub' : 'clawhub', owner: 'o', slug: `s-${index}` })),
    });
    const capped = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: tooMany });
    assert.equal(capped.status, 400, '25 条（两源混合）⇒ 400');
    assert.equal(capped.json.code, 'E_BAD_REQUEST', '合计 24 的上限是形状问题');
  } finally {
    await mounted.close();
  }
});

test('K66 单源失败不连坐：SkillHub 整体抛错 ⇒ 200、skillhub 键全 null、clawhub 键照常有值', async () => {
  const mounted = await mount({
    skillhubIcons: async () => {
      throw new Error('skillhub is down');
    },
  });
  try {
    const route = mounted.byPath[ROUTES.marketIcons];
    const response = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        items: [
          { source: 'skillhub', owner: 'ake', slug: 'has-icon-hub' },
          { source: 'clawhub', owner: 'awspace', slug: 'has-icon-one' },
          { source: 'skillhub', owner: 'ake', slug: 'plain-hub' },
        ],
      }),
    });
    assert.equal(response.status, 200, '一个源挂了仍然 200（图标是装饰，不升级成路由错误）');
    assert.deepEqual(
      response.json.data.icons,
      {
        'skillhub:ake:has-icon-hub': null,
        'clawhub:awspace:has-icon-one': 'https://cdn.example.com/zap.png',
        'skillhub:ake:plain-hub': null,
      },
      '失败的源全 null，另一个照常',
    );
    // R9：标题跟着图标一起走 —— 单源失败时它那一侧的 names 也必须是 null，
    // 不能出现「图标是 null、标题却还在」的错位（同一个 values 条目同时喂两张图）。
    assert.deepEqual(
      response.json.data.names,
      {
        'skillhub:ake:has-icon-hub': null,
        'clawhub:awspace:has-icon-one': 'Claw has-icon-one',
        'skillhub:ake:plain-hub': null,
      },
      '失败源的标题也一起 null，另一源标题照常',
    );
    assert.deepEqual(Object.keys(response.json.data.names), Object.keys(response.json.data.icons), '两张图同键同序');
    assert.equal(response.json.code, 'OK', '信封仍是 OK');
  } finally {
    await mounted.close();
  }
});

test('K94 bootstrap 的范围轴：缺省回显首可见源，各档把各自的 sourceParam 交给计数，未知档 400', async () => {
  const recorded = [];
  /** Wrap one adapter so the scope it was counted for is visible. */
  const withRecorder = (target) => ({
    ...target,
    async counts(io, options) {
      recorded.push('sourceParam' in (options ?? {}) ? (options.sourceParam ?? null) : 'MISSING');
      return target.counts(io, options);
    },
  });
  const skillhub = withRecorder(adapter({
    id: 'skillhub',
    categories: [{ key: 'dev-tools', name: '开发工具', nameEn: 'Dev tools' }],
  }));
  // Both scopes are served by their own adapter, so both have to record.
  const clawhub = withRecorder(adapter({ id: 'clawhub' }));
  const mounted = await mount({ skillhub, clawhub });
  const boot = (scope) => callRoute(mounted.byPath[ROUTES.marketBootstrap], {
    headers: LOOPBACK_HEADERS,
    url: scope === undefined ? ROUTES.marketBootstrap : `${ROUTES.marketBootstrap}?source=${scope}`,
  });
  try {
    const plain = await boot();
    assert.equal(plain.status, 200, '不带 source 仍是 200');
    assert.equal(plain.json.data.source, 'skillhub', '缺省回显首可见源 skillhub（客户端据此知道这份数字属于哪一档）');
    assert.deepEqual(
      plain.json.data.sources.map((entry) => entry.id),
      ['skillhub', 'clawhub'],
      'sources[] 是两个 scope（all 已下线；注册表仍是两个身份）',
    );

    await boot('skillhub');
    await boot('clawhub');
    assert.deepEqual(recorded, ['community', 'community', 'clawhub'], '计数拿到的是 scope 映射后的 sourceParam（缺省 = skillhub = community）');

    const all = await boot('all');
    assert.equal(all.status, 400, 'source=all ⇒ 400（all 不再是 scope）');
    assert.equal(all.json.code, 'E_BAD_QUERY', 'E_BAD_QUERY');
    const empty = await boot('');
    assert.equal(empty.json.data.source, 'skillhub', '空串等同不传（取首可见源）');

    for (const bad of ['unknown', 'community', 'ALL']) {
      const response = await boot(bad);
      assert.equal(response.status, 400, `source=${bad} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', '不在白名单里就是参数错误');
    }
  } finally {
    await mounted.close();
  }
});

/* ---------------------------------- K117 · market/versions（#15） ---------------------------------- */

test('K117 market/versions：正常 200，出参恰好九个键（白名单），source 是身份', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.marketVersions], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketVersions}?source=skillhub&owner=ake&slug=dev-god`,
    });
    assert.equal(response.status, 200, '正常行 200');
    assert.equal(response.json.code, 'OK', '信封的 code');
    const data = response.json.data;
    assert.deepEqual(Object.keys(data).sort(), [
      'latest', 'namespace', 'owner', 'publisherId', 'resolvedOwner', 'slug', 'source', 'total', 'versions',
    ], '出参就是 MarketVersions 的九个字段（上游多给的一律不进信封）');
    assert.equal(data.publisherId, '', '这条的假适配器没给稳定 id ⇒ 空串（不是 undefined，也不是 handle）');
    assert.equal(data.source, 'skillhub', 'source 回显请求里的身份');
    assert.equal(data.namespace, 'ake', 'namespace 是解析结果');
    // 严格解析成功时两个 handle 相等：漂移才不等，反向断言在 K165。
    assert.equal(data.resolvedOwner, 'ake', 'resolvedOwner 缺省回显请求里的 owner（适配器没给时由路由补）');
    assert.deepEqual(data.versions, [{ version: '2.0.0', publishedAt: 1762396800000 }], '版本行只有 version + publishedAt');
    assert.equal(data.total, 1, 'total 是上游条数');
    assert.deepEqual(mounted.sources[0].calls, ['versions:ake/dev-god'], '只调一次适配器（没有额外 detail/plan）');
  } finally {
    await mounted.close();
  }
});

test('K117 参数白名单：source 必填、all ⇒ 400、坏 owner/slug ⇒ 400，且一次上游都没触达', async () => {
  const mounted = await mount();
  try {
    const bad = [
      ['?owner=ake&slug=dev-god', 'E_BAD_QUERY', 'source 必填'],
      ['?source=all&owner=ake&slug=dev-god', 'E_BAD_QUERY', 'all 是 scope，不是身份'],
      ['?source=nope&owner=ake&slug=dev-god', 'E_BAD_QUERY', '未注册的源'],
      ['?source=skillhub&owner=..&slug=dev-god', 'E_BAD_QUERY', 'owner 里有 ..'],
      ['?source=skillhub&owner=ake&slug=..', 'E_BAD_QUERY', 'slug 里有 ..'],
      ['?source=skillhub&owner=ake', 'E_BAD_QUERY', 'slug 必填'],
    ];
    for (const [query, code, why] of bad) {
      const response = await callRoute(mounted.byPath[ROUTES.marketVersions], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketVersions}${query}`,
      });
      assert.equal(response.status, 400, `${why} ⇒ 400`);
      assert.equal(response.json.code, code, `${why} ⇒ ${code}`);
      assert.equal(response.json.data, null, '失败信封 data 是 null');
    }
    assert.deepEqual(mounted.sources.flatMap((source) => source.calls), [], '坏参数一次上游都没打');
  } finally {
    await mounted.close();
  }
});

test('K117 上游失败透传 502/503/504；非 loopback 403、POST 405', async () => {
  for (const [code, status] of [['E_SOURCE_BAD_RESPONSE', 502], ['E_SOURCE_UNAVAILABLE', 503], ['E_SOURCE_TIMEOUT', 504]]) {
    const mounted = await mount({ skillhub: adapter({ id: 'skillhub', failVersions: code }) });
    try {
      const response = await callRoute(mounted.byPath[ROUTES.marketVersions], {
        headers: LOOPBACK_HEADERS,
        url: `${ROUTES.marketVersions}?source=skillhub&owner=ake&slug=dev-god`,
      });
      assert.equal(response.status, status, `${code} ⇒ ${status}`);
      assert.equal(response.json.code, code, '码原样透传（客户端按码分辨离线与形状不符）');
    } finally {
      await mounted.close();
    }
  }

  const mounted = await mount();
  try {
    const fenced = await callRoute(mounted.byPath[ROUTES.marketVersions], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketVersions}?source=skillhub&owner=ake&slug=dev-god`,
      remoteAddress: '10.0.0.2',
    });
    assert.equal(fenced.status, 403, '非回环来源 403');
    assert.equal(fenced.json.code, 'E_FORBIDDEN', '围栏先于一切');

    const wrongMethod = await callRoute(mounted.byPath[ROUTES.marketVersions], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: '{}',
    });
    assert.equal(wrongMethod.status, 405, 'POST 405');
    assert.equal(wrongMethod.json.code, 'E_METHOD', '方法不对的码');
  } finally {
    await mounted.close();
  }
});

/* ------------------------ K124 · market/update（#16）的前置校验 P0–P7 ------------------------ */

/**
 * Write one market-installed skill directory under the mounted skills root.
 * @param {object} mounted - the mount() result.
 * @param {{name?: string, source?: string, owner?: string, slug?: string, version?: string,
 *   disabled?: boolean}} [over] - metadata overrides.
 * @returns {Promise<string>} the absolute `SKILL.md` path (what the panel sends as `path`).
 */
async function writeInstalledSkill(mounted, over = {}) {
  const name = over.name ?? 'dev-god';
  const dir = join(mounted.skillsRoot, name);
  await mkdir(dir, { recursive: true });
  const flag = over.disabled === true ? 'disable-model-invocation: true\n' : '';
  const skillPath = join(dir, 'SKILL.md');
  await writeFile(skillPath, `---\nname: ${name}\ndescription: Installed fixture.\n${flag}---\n\n# ${name}\n`);
  await writeFile(join(dir, '_meta.json'), JSON.stringify({
    schemaVersion: 2,
    source: over.source ?? 'skillhub',
    publisherId: over.publisherId ?? 'user_ake',
    ownerHandle: over.owner ?? 'ake',
    slug: over.slug ?? 'dev-god',
    version: over.version ?? '1.0.0',
    name,
    installedAt: NOW(),
  }));
  return skillPath;
}

/**
 * POST one `market/update` request.
 * @param {object} mounted - the mount() result.
 * @param {object} body - request body.
 * @param {object} [headers] - extra request headers.
 * @returns {Promise<{status: number, json: any, headers: object, body: string, frames: object[], writes: string[]}>}
 *   the response.
 */
async function updateRoute(mounted, body, headers = {}) {
  return callRoute(mounted.byPath[ROUTES.marketUpdate], {
    method: 'POST',
    headers: { ...LOOPBACK_HEADERS, ...headers },
    body: JSON.stringify(body),
  });
}

/** NDJSON negotiation header the browser sends for `market/update`. */
const STREAM_HEADERS = { accept: 'application/x-ndjson' };

/** A valid `market/update` body for the installed skill written by `writeInstalledSkill`. */
const UPDATE_BODY = {
  source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god',
};

/**
 * The progress frames in one NDJSON response, in order.
 * @param {{frames: object[]}} response - the response from `updateRoute`.
 * @returns {string[]} the reported step names.
 */
const progressSteps = (response) => response.frames
  .filter((frame) => frame.type === 'progress')
  .map((frame) => frame.step);

/**
 * The last frame of one NDJSON response.
 * @param {{frames: object[]}} response - the response from `updateRoute`.
 * @returns {object} the terminal envelope.
 */
const terminalFrame = (response) => response.frames.at(-1);

test('market/update 普通 JSON 100% 向后兼容（含守卫错误 JSON），不写任何 NDJSON 帧', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const body = { ...UPDATE_BODY, path: skillPath };
    const good = await updateRoute(mounted, body, { accept: 'application/json' });
    assert.equal(good.status, 200, '普通 JSON 成功 200');
    assert.equal(good.headers['content-type'], 'application/json; charset=utf-8', '仍是 application/json');
    assert.equal(good.json.code, 'OK', '仍是单信封');
    assert.deepEqual(good.json.data, {
      name: 'dev-god', path: join(mounted.skillsRoot, 'dev-god'), version: '2.0.0',
      from: '1.0.0', source: 'skillhub', owner: 'ake', slug: 'dev-god', files: 2, bytes: 44,
    }, '普通 JSON 回包与旧版逐字一致（44 B 是 adapter 的 SKILL.md，_meta.json 另计）');
    assert.deepEqual(good.frames, [], '没有任何 NDJSON 进度帧');

    // 守卫错误即使带 NDJSON Accept 也必须回普通 JSON（守卫在流式协商之前）。
    const guarded = [
      [{ ...body, owner: '../etc' }, 400, 'E_BAD_QUERY'],
      [{ ...body, path: '/tmp/not-here/SKILL.md' }, 409, 'E_STALE_PATH'],
    ];
    for (const [payload, status, code] of guarded) {
      const response = await updateRoute(mounted, payload, STREAM_HEADERS);
      assert.equal(response.status, status, `${code} ⇒ ${status}`);
      assert.equal(response.headers['content-type'], 'application/json; charset=utf-8', `${code} 是普通 JSON`);
      assert.equal(response.json.code, code, `${code} 信封不变`);
      assert.deepEqual(response.frames, [], `${code} 不写 progress 帧`);
    }
    const notJson = await callRoute(mounted.byPath[ROUTES.marketUpdate], {
      method: 'POST', headers: { ...LOOPBACK_HEADERS, ...STREAM_HEADERS }, body: 'not json',
    });
    assert.equal(notJson.status, 400, '坏 JSON 仍是 400');
    assert.equal(notJson.json.code, 'E_BAD_REQUEST', '坏 JSON 仍是 E_BAD_REQUEST');
    assert.equal(notJson.headers['content-type'], 'application/json; charset=utf-8', '坏 JSON 不进流式');
    assert.deepEqual(notJson.frames, [], '坏 JSON 不写 progress 帧');
  } finally {
    await mounted.close();
  }
});

test('market/update 流式成功：checking / removing / installing 三步 + 终帧 OK envelope', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
    assert.equal(response.status, 200, '流式成功 200');
    assert.equal(response.headers['content-type'], 'application/x-ndjson; charset=utf-8', 'NDJSON content-type');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(progressSteps(response), ['checking', 'removing', 'installing'], '三步真实事件序列');
    assert.equal(response.frames.length, 4, '三步 + 一个终帧');
    assert.deepEqual(response.frames.slice(0, 3), [
      { type: 'progress', step: 'checking' },
      { type: 'progress', step: 'removing' },
      { type: 'progress', step: 'installing' },
    ], '逐帧形状是 {type: progress, step}');
    const terminal = terminalFrame(response);
    assert.equal(terminal.code, 'OK', '终帧是 OK 信封');
    assert.equal(terminal.data.version, '2.0.0');
    assert.equal(terminal.data.from, '1.0.0');
    assert.equal(terminal.data.path, join(mounted.skillsRoot, 'dev-god'));
    assert.equal((await ledgerOf(join(mounted.skillsRoot, 'dev-god'))).version, '2.0.0', '落盘已是新版本');
    assert.equal(response.writes.length, 4, '四个帧各一次 write，最后一个 end 不再写');
  } finally {
    await mounted.close();
  }
});

test('market/update SSE 成功：text/event-stream 绕过宿主 gzip 缓冲，x-accel-buffering=no 且 flushHeaders', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, { accept: 'text/event-stream' });
    assert.equal(response.status, 200, '流式成功 200');
    assert.equal(response.headers['content-type'], 'text/event-stream; charset=utf-8', 'SSE content-type');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['x-accel-buffering'], 'no', '禁止代理缓冲');
    assert.equal(response.flushed, true, '首帧前 flushHeaders');
    assert.deepEqual(progressSteps(response), ['checking', 'removing', 'installing'], 'SSE 三步真实事件序列');
    assert.equal(terminalFrame(response).code, 'OK', 'SSE 终帧是 OK 信封');
    assert.equal(terminalFrame(response).data.version, '2.0.0');
  } finally {
    await mounted.close();
  }
});

test('market/update 流式失败：stagePackage 失败只在 checking 后写失败终帧', async () => {
  const mounted = await mount({
    skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0', declaredName: 'other-skill' }),
  });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
    assert.equal(response.status, 200, '流式把错误写进 NDJSON 终帧，HTTP 状态仍 200');
    assert.equal(response.headers['content-type'], 'application/x-ndjson; charset=utf-8');
    assert.deepEqual(progressSteps(response), ['checking'], 'stagePackage 在 checking 步内失败');
    assert.equal(response.frames.length, 2, '一步进度帧 + 失败终帧');
    assert.equal(terminalFrame(response).code, 'E_SKILL_NAME_MISMATCH');
    assert.deepEqual(terminalFrame(response).data, { declaredName: 'other-skill', name: 'dev-god' }, '带路由的 data');
    assert.equal((await ledgerOf(join(mounted.skillsRoot, 'dev-god'))).version, '1.0.0', '目标未被触碰');
  } finally {
    await mounted.close();
  }
});

/**
 * Mount the market routes with a controllable ledger `append`, for update failure tests.
 * @param {object} [options] - `append` override, adapter options, etc.
 * @returns {Promise<{mounted: object, appendCalls: object[]}>} the mount and recorded appends.
 */
async function mountWithStore(options = {}) {
  const { dir, cleanup } = await tempDir();
  const skillsRoot = join(dir, 'skills');
  await mkdir(skillsRoot, { recursive: true });
  const skillhub = options.skillhub ?? adapter({ id: 'skillhub', planVersion: '2.0.0' });
  const clawhub = options.clawhub ?? adapter({ id: 'clawhub', packageKind: 'zip' });
  const sources = [skillhub, clawhub];
  const sourceById = (id) => sources.find((source) => source.id === id);
  const appendCalls = [];
  const realStore = createStore({ dshHome: dir, skillsRoot, now: NOW });
  const store = {
    file: realStore.file,
    read: () => realStore.read(),
    installed: () => realStore.installed(),
    append: async (entry) => {
      appendCalls.push(entry);
      if (typeof options.failAppend === 'function') await options.failAppend(entry, appendCalls.length);
      return realStore.append(entry);
    },
  };
  const installer = createInstaller({ skillsRoot, io: {}, sourceById, store, now: NOW });
  const routes = makeRoutes({}, {
    dshHome: dir,
    skillsRoot,
    version: '9.9.9-test',
    registry: undefined,
    sessions: undefined,
    logger: { warn: () => {} },
    market: {
      io: {},
      now: NOW,
      sources,
      sourceById,
      store,
      installer,
      skillsRoot,
      resetIconCache: () => {},
    },
  });
  return {
    mounted: {
      byPath: Object.fromEntries(routes.map((route) => [route.path, route])),
      dshHome: dir,
      skillsRoot,
      sources,
      storeFile: store.file,
      installer,
      close: cleanup,
    },
    appendCalls,
  };
}

/**
 * List the dot-prefixed working entries left in the skills root.
 * @param {string} skillsRoot - skills directory.
 * @returns {Promise<string[]>} sorted entry names.
 */
async function dotEntries(skillsRoot) {
  return (await readdir(skillsRoot)).filter((entry) => entry.startsWith('.skc-')).sort();
}

test('market/update 流式失败：E_UPDATE_UNCONFIRMED 的真实事件序列 checking / removing / installing', async () => {
  const { mounted } = await mountWithStore({
    failAppend: () => { throw new Error('ledger down'); },
  });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.storeFile, JSON.stringify({
      version: 2,
      installs: [{ source: 'skillhub', publisherId: 'user_ake', ownerHandle: 'ake', slug: 'dev-god', name: 'dev-god', version: '1.0.0', installedAt: NOW(), files: 2, bytes: 87 }],
    }), 'utf8');
    const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
    assert.equal(response.status, 200, '流式把未确认写进终帧，HTTP 仍 200');
    assert.equal(response.headers['content-type'], 'application/x-ndjson; charset=utf-8');
    assert.deepEqual(progressSteps(response), ['checking', 'removing', 'installing'], '台账未写之前三步都已报出');
    assert.equal(response.frames.length, 4, '三步 + 一个终帧');
    const terminal = terminalFrame(response);
    assert.equal(terminal.code, 'E_UPDATE_UNCONFIRMED');
    assert.deepEqual(terminal.data, { name: 'dev-god', path: join(mounted.skillsRoot, 'dev-god'), from: '1.0.0' });
    assert.equal((await ledgerOf(join(mounted.skillsRoot, 'dev-god'))).version, '2.0.0', '新版本已落地');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs.length, 1, '台账没被改写');
    assert.equal(ledger.installs[0].version, '1.0.0', '台账仍是旧版本');
    const leftovers = await dotEntries(mounted.skillsRoot);
    assert.equal(leftovers.length, 1, '备份保留（唯一一份旧版本）');
    assert.match(leftovers[0], /^\.skc-backup-/, '留下的是 .skc-backup-*');
    assert.equal(await readFile(join(mounted.skillsRoot, leftovers[0], 'SKILL.md'), 'utf8'),
      await readFile(skillPath, 'utf8').then(() => '---\nname: dev-god\ndescription: Installed fixture.\n---\n\n# dev-god\n'),
      '备份里是更新前的字节');
  } finally {
    await mounted.close();
  }
});

test('market/update 流式失败：E_ALREADY_UP_TO_DATE 是守卫 JSON，不写任何 NDJSON 帧', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted, { version: '2.0.0' });
    const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
    assert.equal(response.status, 409, 'P6 守卫仍是 409');
    assert.equal(response.headers['content-type'], 'application/json; charset=utf-8', '不协商流式');
    assert.equal(response.json.code, 'E_ALREADY_UP_TO_DATE');
    assert.deepEqual(response.frames, [], '一个进度帧都没有');
  } finally {
    await mounted.close();
  }
});

test('market/update 流式失败：落位回读失败 ⇒ E_UPDATE_RESTORED 与旧版完整回退', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const skillDir = join(mounted.skillsRoot, 'dev-god');
    const originalSkill = await readFile(skillPath, 'utf8');
    const originalMeta = await readFile(join(skillDir, '_meta.json'), 'utf8');
    // The loader's test hook makes `verifyLanded` fail once on the landed directory,
    // exercising the real `restoring` rollback and `E_UPDATE_RESTORED` in `updateLocked`.
    globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = (target) => {
      globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = null;
      throw Object.assign(new Error('landed read-back failed'), { code: 'E_INSTALL_IO' });
    };
    try {
      const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
      assert.equal(response.status, 200, '流式终帧承载失败码');
      assert.equal(response.headers['content-type'], 'application/x-ndjson; charset=utf-8');
      assert.deepEqual(progressSteps(response), ['checking', 'removing', 'installing', 'restoring'], '落位后回读失败 ⇒ installing 失败并进入 restoring');
      assert.equal(response.frames.length, 5, '四步 + 一个终帧');
      const terminal = terminalFrame(response);
      assert.equal(terminal.code, 'E_UPDATE_RESTORED');
      assert.deepEqual(terminal.data, { name: 'dev-god', path: skillDir, from: '1.0.0' });
      assert.equal(await readFile(skillPath, 'utf8'), originalSkill, '旧版 SKILL.md 逐字回退');
      assert.equal(await readFile(join(skillDir, '_meta.json'), 'utf8'), originalMeta, '旧版 _meta.json 逐字回退');
      assert.deepEqual(await dotEntries(mounted.skillsRoot), [], '备份与暂存全部清理');
    } finally {
      globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = null;
    }
  } finally {
    await mounted.close();
  }
});

test('market/update 流式失败：E_UPDATE_LOST 的事件序列与 data.backup', async () => {
  const { mounted, appendCalls } = await mountWithStore();
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const skillDir = join(mounted.skillsRoot, 'dev-god');
    // The loader's test hook makes `verifyLanded` fail once (the real path that produces
    // `E_UPDATE_LOST` when `restoreBackup` cannot put the old version back), exercising
    // the `restoring` rollback branch with the old version parked in `.skc-backup-*`.
    globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = () => {
      globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = null;
      throw Object.assign(new Error('landed read-back failed'), { code: 'E_INSTALL_IO' });
    };
    globalThis.__SKC_TEST_HOOKS__.failRestoreBackup = () => false;
    try {
      const response = await updateRoute(mounted, { ...UPDATE_BODY, path: skillPath }, STREAM_HEADERS);
      assert.equal(response.status, 200, '流式终帧承载失败码');
      assert.deepEqual(progressSteps(response), ['checking', 'removing', 'installing', 'restoring'], '回读失败回退：checking / removing / installing / restoring');
      const terminal = terminalFrame(response);
      assert.equal(terminal.code, 'E_UPDATE_LOST');
      assert.equal(terminal.data.name, 'dev-god');
      assert.equal(terminal.data.path, skillDir);
      assert.equal(terminal.data.from, '1.0.0');
      assert.match(terminal.data.backup, /\.skc-backup-/);
      assert.equal(appendCalls.length, 0, '台账一次未写');
      const leftovers = await dotEntries(mounted.skillsRoot);
      assert.equal(leftovers.length, 1, '备份保留（唯一一份旧版本）');
      assert.match(leftovers[0], /^\.skc-backup-/, '留下的是 .skc-backup-*');
      assert.equal(await readFile(join(mounted.skillsRoot, leftovers[0], 'SKILL.md'), 'utf8'),
        '---\nname: dev-god\ndescription: Installed fixture.\n---\n\n# dev-god\n', '备份里是更新前的字节');
    } finally {
      globalThis.__SKC_TEST_HOOKS__.failRestoreBackup = null;
      globalThis.__SKC_TEST_HOOKS__.failVerifyLanded = null;
    }
  } finally {
    await mounted.close();
  }
});

test('K124 P0：body 白名单（source/owner/slug/version/name/path 逐条校验）⇒ 400 E_BAD_QUERY', async () => {
  const mounted = await mount();
  try {
    const good = { source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: '/tmp/x/SKILL.md' };
    const cases = [
      [{ ...good, source: 'all' }, 'source 是 all（scope 不是身份）'],
      [{ ...good, source: undefined }, 'source 缺失'],
      [{ ...good, owner: '../etc' }, 'owner 带 ..'],
      [{ ...good, slug: 'a..b' }, 'slug 带 ..'],
      [{ ...good, version: '' }, 'version 空'],
      [{ ...good, name: 'Bad Name' }, 'name 不合 isSkillName'],
      [{ ...good, path: 'skills/dev-god/SKILL.md' }, 'path 不是绝对路径'],
      [{ ...good, path: '/tmp/x/README.md' }, 'path 不以 SKILL.md 结尾'],
      [{ ...good, path: undefined }, 'path 缺失'],
    ];
    for (const [body, why] of cases) {
      const response = await updateRoute(mounted, body);
      assert.equal(response.status, 400, `${why} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', `${why} ⇒ E_BAD_QUERY`);
    }
    const notObject = await callRoute(mounted.byPath[ROUTES.marketUpdate], {
      method: 'POST', headers: LOOPBACK_HEADERS, body: '"a string"',
    });
    assert.equal(notObject.status, 400, '非对象 body ⇒ 400');
    assert.equal(notObject.json.code, 'E_BAD_REQUEST', '形状不对是 E_BAD_REQUEST');
  } finally {
    await mounted.close();
  }
});

test('K124 P1/P3/P4：不在盘上 404、路径对不上 409 E_STALE_PATH，两者都不动磁盘', async () => {
  const mounted = await mount();
  try {
    const missing = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'ghost', path: join(mounted.skillsRoot, 'ghost', 'SKILL.md'),
    });
    assert.equal(missing.status, 404, 'P1 先重新扫描：磁盘上没有这个名字');
    assert.equal(missing.json.code, 'E_NOT_FOUND', '404 E_NOT_FOUND');

    const realPath = await writeInstalledSkill(mounted);
    const moved = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: join(mounted.skillsRoot, 'moved-skill', 'SKILL.md'),
    });
    assert.equal(moved.status, 409, 'P3 路径不一致');
    assert.equal(moved.json.code, 'E_STALE_PATH', '409 E_STALE_PATH（硬约束 6）');
    assert.equal(await readFile(realPath, 'utf8'), '---\nname: dev-god\ndescription: Installed fixture.\n---\n\n# dev-god\n', '一个字节都没动');
  } finally {
    await mounted.close();
  }
});

test('K124 P2：软链行 409 E_SYMLINK_READONLY（三层拦截的第二层在路由上）', async () => {
  const mounted = await mount();
  try {
    const outside = join(mounted.dshHome, 'linked-target');
    await mkdir(outside, { recursive: true });
    const body = '---\nname: linked-skill\ndescription: Linked.\n---\n\n# linked\n';
    await writeFile(join(outside, 'SKILL.md'), body);
    await writeFile(join(outside, '_meta.json'), JSON.stringify({
      schemaVersion: 2, source: 'skillhub', publisherId: 'user_ake', ownerHandle: 'ake', slug: 'dev-god', version: '1.0.0', name: 'linked-skill', installedAt: NOW(),
    }));
    await symlink(outside, join(mounted.skillsRoot, 'linked-skill'));

    const response = await updateRoute(mounted, {
      source: 'skillhub',
      owner: 'ake',
      slug: 'dev-god',
      version: '2.0.0',
      name: 'linked-skill',
      path: join(mounted.skillsRoot, 'linked-skill', 'SKILL.md'),
    });
    assert.equal(response.status, 409, '软链一律只读');
    assert.equal(response.json.code, 'E_SYMLINK_READONLY', '409 E_SYMLINK_READONLY');
    assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), body, '链接目标一个字节都没动');
  } finally {
    await mounted.close();
  }
});

test('K124 P5：source / slug 任一不符仍是 409 E_NOT_MARKET_INSTALLED，字节零改动', async () => {
  const mounted = await mount();
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const before = await readFile(skillPath, 'utf8');
    // `owner` 有意不在这条里：上游改名后 handle 会变，判据只看 source + slug（见下一条）。
    for (const mismatch of [
      { source: 'clawhub' },
      { slug: 'other-skill' },
    ]) {
      const response = await updateRoute(mounted, {
        source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
        ...mismatch,
      });
      assert.equal(response.status, 409, `身份不符（${JSON.stringify(mismatch)}）⇒ 409`);
      assert.equal(response.json.code, 'E_NOT_MARKET_INSTALLED', 'P5 只比 source + slug，逐字相等才放行');
      assert.equal(await readFile(skillPath, 'utf8'), before, `${JSON.stringify(mismatch)} 是字节零改动`);
      assert.equal(response.json.data, null, '这一支不带 data（信封例外只给已装与坏名）');
    }

    const same = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '1.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(same.status, 409, '同版本没有可做的事');
    assert.equal(same.json.code, 'E_ALREADY_UP_TO_DATE', 'P6 只比相等、不排序');
    assert.equal(await readFile(skillPath, 'utf8'), before, '三种拒绝都是字节零改动');
  } finally {
    await mounted.close();
  }
});

test('K124 P5 漂移放行：owner 不等 ⇒ 200，_meta.json 与台账都改写为新 handle', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted); // 台账与 _meta 里都是 ake
    const response = await updateRoute(mounted, {
      // 请求带的是上游当前 handle —— 卡片上的那个 / 详情页 `resolvedOwner` 的那个。
      source: 'skillhub', owner: 'indiv-new', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(response.status, 200, 'owner 漂移不是拒绝理由（本机这份仍是这个技能）');
    assert.equal(response.json.data.owner, 'indiv-new', '回包记的是请求里的新 handle');

    const own = await ledgerOf(join(mounted.skillsRoot, 'dev-god'));
    assert.equal(own.ownerHandle, 'indiv-new', '落盘的 handle 就是新 handle（更新即迁移，不做留痕）');
    assert.equal(own.publisherId, '', 'publisherId 是 C 态空串（这个假适配器的 plan 不给 id）');
    assert.equal(own.source, 'skillhub', 'source 不变');
    assert.equal(own.slug, 'dev-god', 'slug 不变');

    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs.length, 1, '台账仍是一条');
    assert.equal(ledger.installs[0].ownerHandle, 'indiv-new', '台账里的 handle 跟着换（否则下一条请求又拿旧 handle）');
    assert.equal(ledger.installs[0].version, '2.0.0', '版本记新值');
  } finally {
    await mounted.close();
  }
});

test('K163 漂移端到端（Host 半部）：versions 给 resolvedOwner → 用新 handle 更新 → _meta 与台账都换名 → claims 能认领', async () => {
  // The resolution itself (strict 404 → fallback) is K165's job; this is the chain a reader
  // walks once it has that answer: the version check hands the browser a *new* handle, the
  // update is addressed to it, and the box ends up recording the new name.
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      planVersion: '2.0.0',
      // 真实的 `plan()` 从清单响应里取 `namespace.displayName`；假适配器直接给同一个事实。
      publisherId: 'user_org',
      versions: {
        namespace: 'indiv-new',
        owner: 'ake',
        resolvedOwner: 'indiv-new',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
      },
    }),
  });
  try {
    const skillPath = await writeInstalledSkill(mounted); // _meta 与请求里都还是旧 handle 'ake'

    // ① 检查更新：owner 仍是请求回显，resolvedOwner 是答案真正属于的 handle。
    const check = await callRoute(mounted.byPath[ROUTES.marketVersions], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketVersions}?source=skillhub&owner=ake&slug=dev-god`,
    });
    assert.equal(check.status, 200, '检查更新 200');
    assert.equal(check.json.data.owner, 'ake', 'owner 是请求回显');
    assert.equal(check.json.data.resolvedOwner, 'indiv-new', 'resolvedOwner 是当前的 handle');
    assert.notEqual(check.json.data.owner, check.json.data.resolvedOwner, '两者不等 = 漂移');

    // ② 更新请求带的是 resolvedOwner：P5 放行（source+slug 相等），plan 严格要求的那一步
    //    因此也拿到了能解析的 handle —— 写路径不长出第二次解析。
    const updated = await updateRoute(mounted, {
      source: 'skillhub',
      owner: check.json.data.resolvedOwner,
      slug: 'dev-god',
      version: '2.0.0',
      name: 'dev-god',
      path: skillPath,
    });
    assert.equal(updated.status, 200, '漂移不挡更新');

    // ③ 落盘即迁移：_meta.json 与台账都记新 handle，没有第三个「旧名」字段要维护。
    const own = await ledgerOf(join(mounted.skillsRoot, 'dev-god'));
    assert.equal(own.ownerHandle, 'indiv-new', '`_meta.json` 的 `ownerHandle` 记新 handle');
    assert.equal(own.publisherId, 'user_org', 'publisherId 记稳定 id（plan 给的），不再是 handle');
    assert.equal(own.version, '2.0.0', '版本也换了');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.deepEqual(
      ledger.installs.map((record) => ({ name: record.name, ownerHandle: record.ownerHandle, publisherId: record.publisherId, version: record.version })),
      [{ name: 'dev-god', ownerHandle: 'indiv-new', publisherId: 'user_org', version: '2.0.0' }],
      '台账一条、记新 handle（否则下一次检查又拿旧名去问）',
    );

    // ④ 已装面：精确键与新 `claims` 键都有这一条，卡片下次进页签只查表、零请求。
    const installed = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(installed.status, 200, 'installed 200');
    assert.deepEqual(Object.keys(installed.json.data.items), ['skillhub:indiv-new:dev-god'], '精确键跟着换名');
    assert.deepEqual(
      Object.keys(installed.json.data.claims),
      ['skillhub:dev-god'],
      'claims 的键是 source+slug（改名后卡片唯一还能自己拼出来的那串）',
    );
    assert.equal(installed.json.data.claims['skillhub:dev-god'].owner, 'indiv-new', 'claims 值带 owner（弹窗「作者 A → B」用它）');
    assert.equal(installed.json.data.claims['skillhub:dev-god'].identity, 'skillhub:indiv-new:dev-god', 'claims 值带精确 identity（updateApplied 用它写第二个 checks 键）');
    assert.equal(installed.json.data.claims['skillhub:dev-god'].skillFile, join(mounted.skillsRoot, 'dev-god', 'SKILL.md'), 'skillFile 仍由 Host 拼');
  } finally {
    await mounted.close();
  }
});

test('K163 claims 的保守档：同一 source 下同 slug 有两条记录 ⇒ 该键不出现（卡片留在「安装」）', async () => {
  // 「恰好一条」是这张表唯一的强度证据。两条同 slug 时挑一条就是猜，猜错会让卡片把别人的
  // 记录当成自己的（点更新会去替换另一个目录）。所以宁可不认领，行为与这轮之前逐字相同。
  const mounted = await mount();
  try {
    const { createStore: makeStore } = await import('../../lib/market/store.js');
    const store = makeStore({ dshHome: mounted.dshHome, skillsRoot: mounted.skillsRoot, now: NOW });
    await store.append({ source: 'skillhub', ownerHandle: 'indiv-a', slug: 'dev-god', name: 'dev-god', version: '1.0.0' });
    await store.append({ source: 'skillhub', ownerHandle: 'indiv-b', slug: 'dev-god', name: 'dev-god-copy', version: '1.2.0' });
    // 另一条不同 slug 的记录照常认领，证明「不收」是按 slug 判的，不是整张表失效。
    await store.append({ source: 'skillhub', ownerHandle: 'indiv-c', slug: 'solo', name: 'solo', version: '3.0.0' });

    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'installed 200');
    const claims = response.json.data.claims;
    assert.equal(Object.hasOwn(claims, 'skillhub:dev-god'), false, '两条同 slug ⇒ 不认领');
    assert.deepEqual(Object.keys(claims), ['skillhub:solo'], '唯一的那条照常认领');
    assert.equal(Object.keys(response.json.data.items).length, 3, 'items 仍是三条精确键（这张表不受影响）');
  } finally {
    await mounted.close();
  }
});

test('K164 判据反向：slug / source 不等时磁盘一格都不动（含台账与临时目录）', async () => {
  // 与 K124 P5 的分工：那条钉的是状态与错误码，这条钉的是「拒绝之后什么也没发生」——
  // 目录字节、`_meta.json`、台账文件，以及一个 .skc-* 工作目录都没留下。
  const mounted = await mount();
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const { createStore: makeStore } = await import('../../lib/market/store.js');
    const store = makeStore({ dshHome: mounted.dshHome, skillsRoot: mounted.skillsRoot, now: NOW });
    await store.append({ source: 'skillhub', ownerHandle: 'ake', slug: 'dev-god', name: 'dev-god', version: '1.0.0' });

    const readdir = (await import('node:fs/promises')).readdir;
    const snapshot = async () => ({
      skill: await readFile(skillPath, 'utf8'),
      meta: await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8'),
      ledger: await readFile(mounted.storeFile, 'utf8'),
      entries: (await readdir(mounted.skillsRoot)).sort(),
    });
    const before = await snapshot();

    for (const [label, body] of [
      ['同一个 slug、别的 source（ClawHub 也有这个 slug）', { source: 'clawhub' }],
      ['同一个 source、别的 slug（同作者的另一件作品）', { slug: 'other-skill' }],
      ['两者都换', { source: 'clawhub', slug: 'other-skill' }],
    ]) {
      const response = await updateRoute(mounted, {
        source: 'skillhub', owner: 'indiv-new', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
        ...body,
      });
      assert.equal(response.status, 409, `${label} ⇒ 409`);
      assert.equal(response.json.code, 'E_NOT_MARKET_INSTALLED', `${label} 是「不是这个技能」，不是名字问题`);
      const now = await snapshot();
      assert.deepEqual(now, before, `${label}：拒绝之后目录、_meta.json、台账、目录项全部逐字相同`);
    }

    // 反向断言：这条路径上一个工作目录都没开（不是「开了又删得干净」）。
    assert.deepEqual(
      before.entries.filter((entry) => entry.startsWith('.skc-')),
      [],
      '拒绝发生在暂存之前：没有 .skc-update-* / .skc-backup-* / .skc-install-* 出现过',
    );
  } finally {
    await mounted.close();
  }
});

test('K124 P7：update 占 local:<name> 目录槽——同槽占用 ⇒ 429，释放后 200；同身份 install 槽不再挡 update', async () => {
  // ① 目录槽被占（remove / backfill 或另一个 update 持 local:dev-god）⇒ update 429。
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const held = mounted.installer.withWriteLock('local:dev-god', () => gate);
    await new Promise((resolve) => setImmediate(resolve));

    const blocked = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(blocked.status, 429, '同目录槽的第二个写操作 ⇒ 429');
    assert.equal(blocked.json.code, 'E_INSTALL_BUSY', '429 E_INSTALL_BUSY');
    assert.equal((await readFile(skillPath, 'utf8')).includes('disable-model-invocation'), false, '被挡的 update 没动目录');

    release();
    await held;
    const retry = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(retry.status, 200, '释放后同一请求成功');
    assert.equal(retry.json.data.version, '2.0.0', '目录已换到 2.0.0');
  } finally {
    release();
    await mounted.close();
  }

  // ② 市场身份槽（install 持 source:owner:slug）与 update 的 local:<name> 是两把键：
  //    占住身份槽不会挡 update（新语义；二者仍共用同一张锁表与全局上限 2）。
  let releaseIdent = () => {};
  const identGate = new Promise((resolve) => { releaseIdent = resolve; });
  const other = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(other);
    const held = other.installer.withWriteLock('skillhub:ake:dev-god', () => identGate);
    await new Promise((resolve) => setImmediate(resolve));
    const response = await updateRoute(other, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(response.status, 200, '身份槽被占不再挡 update（update 持目录槽）');
    releaseIdent();
    await held;
  } finally {
    releaseIdent();
    await other.close();
  }
});

test('K124 P7b：update 持 local:dev-god 在飞时，同名 remove ⇒ 429 且目录未删；update 结束后 remove 成功', async () => {
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', gate, planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const updating = updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    // 等 update 真进了 fetchFile（local:dev-god 已拿到）。
    for (let attempt = 0; attempt < 200 && !mounted.sources[0].calls.includes('fetch:SKILL.md'); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(mounted.sources[0].calls.includes('fetch:SKILL.md'), true, 'update 正卡在暂存阶段（锁在手上）');

    const blocked = await callRoute(mounted.byPath[ROUTES.remove], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'dev-god', path: skillPath }),
    });
    assert.equal(blocked.status, 429, 'update 在飞时 remove ⇒ 429');
    assert.equal(blocked.json.code, 'E_INSTALL_BUSY', '429 E_INSTALL_BUSY');
    assert.equal((await stat(skillPath)).isFile(), true, '被挡的 remove 没删目录');

    release();
    const updated = await updating;
    assert.equal(updated.status, 200, 'update 完成后 200');
    assert.equal(updated.json.data.version, '2.0.0', '已换到新版本');

    const removed = await callRoute(mounted.byPath[ROUTES.remove], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'dev-god', path: skillPath }),
    });
    assert.equal(removed.status, 200, 'update 释放目录槽后 remove 成功');
    assert.equal(removed.json.data.ledger, 'cleared', '台账清空（清掉的是 update 写的市场记录）');
  } finally {
    release();
    await mounted.close();
  }
});

test('K124 成功：200 + 九个字段，from 是更新前版本，目录已换新', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const response = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(response.status, 200, '成功 200');
    const data = response.json.data;
    assert.deepEqual(Object.keys(data).sort(), [
      'bytes', 'files', 'from', 'name', 'owner', 'path', 'slug', 'source', 'version',
    ], '出参是九个字段');
    assert.equal(data.from, '1.0.0', 'from 是更新前的版本（读旧 _meta.json）');
    assert.equal(data.version, '2.0.0', 'version 是装上的版本');
    assert.equal((await ledgerOf(join(mounted.skillsRoot, 'dev-god'))).version, '2.0.0', '落盘后的 _meta.json 里已是新版本');
  } finally {
    await mounted.close();
  }
});

test('K170 端到端：resolvedOwner 送进 update ⇒ ownerHandle 换成新 handle、publisherId 记稳定 id、台账同形', async () => {
  // 用户样本走完整条链路：记录写着旧自动 id（`user_2dc8a2f8`），上游答案属于原生 handle
  // （`guipi888`）。稳定 id 档把它认出来（K170 的纯函数半边 + K165/K170 的适配器半边），
  // 这里验的是最后一段：拿 `resolvedOwner` 更新之后，盘上两个地方都换名，没有第三个旧名。
  const mounted = await mount({
    clawhub: adapter({
      id: 'clawhub',
      packageKind: 'zip',
      declaredName: 'find-skills',
      planVersion: '1.7.0',
      // 真实链路里这个值来自清单响应的 `namespace.displayName`（认领前的自动 id）。
      publisherId: 'user_2dc8a2f8',
      versions: {
        namespace: 'indiv-guipi',
        owner: 'user_2dc8a2f8',
        resolvedOwner: 'guipi888',
        latest: '1.7.0',
        versions: [{ version: '1.7.0', publishedAt: 1762396800000 }],
        total: 1,
      },
    }),
  });
  try {
    const skillPath = await writeInstalledSkill(mounted, {
      name: 'find-skills',
      source: 'clawhub',
      owner: 'user_2dc8a2f8',
      slug: 'find-skills',
      version: '1.0.0',
    });

    // ① 检查更新：请求里的 owner 原样回显，答案属于 resolvedOwner。
    const check = await callRoute(mounted.byPath[ROUTES.marketVersions], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketVersions}?source=clawhub&owner=user_2dc8a2f8&slug=find-skills`,
    });
    assert.equal(check.status, 200, '检查更新 200');
    assert.equal(check.json.data.owner, 'user_2dc8a2f8', 'owner 是请求回显（记录里的旧 id）');
    assert.equal(check.json.data.resolvedOwner, 'guipi888', 'resolvedOwner 是原生 handle');
    assert.equal(check.json.data.latest, '1.7.0', '最新版是上游那条');

    // ② 用 resolvedOwner 更新：P5 只看 source+slug，漂移不挡。
    const updated = await updateRoute(mounted, {
      source: 'clawhub',
      owner: check.json.data.resolvedOwner,
      slug: 'find-skills',
      version: '1.7.0',
      name: 'find-skills',
      path: skillPath,
    });
    assert.equal(updated.status, 200, '漂移不挡更新');

    // ③ 落盘：_meta.json 与台账都记新 handle + 新版本。
    const own = await ledgerOf(join(mounted.skillsRoot, 'find-skills'));
    assert.equal(own.ownerHandle, 'guipi888', '`_meta.json` 的 `ownerHandle` 是原生 handle');
    assert.equal(own.publisherId, 'user_2dc8a2f8', '`_meta.json` 的 `publisherId` 是稳定 id（不再是 handle）');
    assert.equal(own.version, '1.7.0', '`_meta.json` 的 `version` 是 1.7.0');
    assert.equal(own.source, 'clawhub', 'source 不变（换的只是 handle）');
    assert.equal(own.slug, 'find-skills', 'slug 不变');
    assert.equal(own.name, 'find-skills', '目录名不变');

    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.deepEqual(
      ledger.installs.map((record) => ({ name: record.name, ownerHandle: record.ownerHandle, publisherId: record.publisherId, version: record.version, source: record.source })),
      [{ name: 'find-skills', ownerHandle: 'guipi888', publisherId: 'user_2dc8a2f8', version: '1.7.0', source: 'clawhub' }],
      '台账一条、记新 handle（否则下一次检查又拿旧名去问）',
    );

    // ④ 已装面：精确键跟着换名，claims 用 source+slug 仍能认领。
    const installed = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.deepEqual(Object.keys(installed.json.data.items), ['clawhub:guipi888:find-skills'], '精确键换到新 handle');
    assert.equal(installed.json.data.claims['clawhub:find-skills'].owner, 'guipi888', 'claims 值也带新 handle');
    assert.equal(installed.json.data.claimsById['user_2dc8a2f8:find-skills'].owner, 'guipi888', 'claimsById 按 id:slug 认出这一条');
  } finally {
    await mounted.close();
  }
});

test('K171 claimsById：同 slug 不同命名空间各有各的键，同源同 slug 两条仍不发布，id 空的记录不进表', async () => {
  const mounted = await mount();
  try {
    // 手写台账：三条记录 —— 两条同 slug 不同命名空间 + 一条 id 位空。
    const ledger = {
      version: 2,
      installs: [
        { source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', name: 'find-skills', version: '1.7.0', installedAt: 1796000000000 },
        { source: 'clawhub', publisherId: 'user_other', ownerHandle: 'indiv-other', slug: 'find-skills', name: 'find-skills-other', version: '2.0.0', installedAt: 1796000000000 },
        { source: 'skillhub', publisherId: '', ownerHandle: 'indiv-guipi', slug: 'dev-god', name: 'dev-god', version: '1.0.0', installedAt: 1796000000000 },
      ],
    };
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.storeFile, JSON.stringify(ledger), 'utf8');

    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'installed 200');
    const { items, claims, claimsById } = response.json.data;

    // ① 精确键各按自己的 handle 拼（键公式没变），三条都在。
    assert.deepEqual(Object.keys(items).sort(), [
      'clawhub:guipi888:find-skills', 'clawhub:indiv-other:find-skills', 'skillhub:indiv-guipi:dev-god',
    ], 'items 三条、键按 ownerHandle 拼');
    // ② 同源同 slug 两条 ⇒ `claims` 不发布（宁可「没认领」，不挑一条）。
    assert.equal(Object.hasOwn(claims, 'clawhub:find-skills'), false, '同源同 slug 两条 ⇒ claims 键不出现');
    // ③ `claimsById` 两条各一个键、各带自己的 handle —— 这是本轮修掉的误认。
    assert.deepEqual(Object.keys(claimsById).sort(), ['user_2dc8a2f8:find-skills', 'user_other:find-skills'],
      'claimsById 按 id:slug 给出两条，互不覆盖');
    assert.equal(claimsById['user_2dc8a2f8:find-skills'].owner, 'guipi888', '各自带自己的 handle');
    assert.equal(claimsById['user_other:find-skills'].owner, 'indiv-other', '另一条不被前一条抢走');
    // ④ C 态（id 位空）不进 claimsById（否则会造成 `:slug` 这种能被任何卡片认领的键），
    //    但它在 items 里、也在按 source 的 claims 里。
    assert.equal(Object.hasOwn(claimsById, ':dev-god'), false, 'id 空的记录不进 claimsById');
    assert.equal(Object.hasOwn(claimsById, 'indiv-guipi:dev-god'), false, '也不拿 handle 顶 id');
    assert.equal(claims['skillhub:dev-god'].owner, 'indiv-guipi', '按 source 的 claims 仍然认它');
  } finally {
    await mounted.close();
  }
});

test('K173 claimsById 键 = `publisherId:slug`（与浏览器 stableClaimKeyOf 同形），v2 台账记录全被认领', async () => {
  const mounted = await mount();
  try {
    // 台账里两条都是 v2 形状（publisherId / ownerHandle / 数字 installedAt）。
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.storeFile, JSON.stringify({
      version: 2,
      installs: [
        { source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', name: 'find-skills', version: '1.7.0', installedAt: 1796000000000 },
        { source: 'skillhub', publisherId: 'user_7e37093e', ownerHandle: 'indiv-ztqing', slug: 'dev-docs-standards', name: 'dev-docs-standards', version: '1.3.1', installedAt: 1796000000000 },
      ],
    }), 'utf8');

    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    const { claimsById, items } = response.json.data;
    assert.deepEqual(Object.keys(claimsById).sort(), ['user_2dc8a2f8:find-skills', 'user_7e37093e:dev-docs-standards'],
      'v2 台账出版 `publisherId:slug` 键');
    assert.equal(claimsById['user_2dc8a2f8:find-skills'].publisherId, 'user_2dc8a2f8', '值是 `publisherId`（不再是 ownerId）');
    assert.equal(Object.hasOwn(claimsById['user_2dc8a2f8:find-skills'], 'ownerId'), false, '值对象里没有 ownerId');
    assert.equal(claimsById['user_2dc8a2f8:find-skills'].owner, 'guipi888', 'handle 仍在（拼精确键用）');
    // 逐字同形：键就是浏览器按 MarketItem 算出来的那一个。
    for (const key of Object.keys(claimsById)) {
      const [publisherId, ...rest] = key.split(':');
      assert.equal(key, stableClaimKeyOf({ publisherId, slug: rest.join(':') }), `键 ${key} 与 stableClaimKeyOf 同形`);
    }
    assert.equal(Object.keys(items).includes('clawhub:guipi888:find-skills'), true, '精确键仍按 handle 拼（键公式没动）');
  } finally {
    await mounted.close();
  }
});

/* ------------- K176 · 检查更新时顺手补空身份（只填空、不覆盖、不影响响应） ------------- */

/**
 * Write a ledger record (and nothing else) so the backfill has something to match.
 * @param {object} mounted - the mount() result.
 * @param {object[]} records - the records to store.
 * @returns {Promise<void>} when the file is written.
 */
async function putLedgerRecords(mounted, records) {
  await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
  await writeFile(mounted.storeFile, JSON.stringify({ version: 2, installs: records }, null, 2), 'utf8');
}

/**
 * Read one skill directory's `_meta.json`.
 * @param {string} mounted - the mount() result.
 * @param {string} name - directory name.
 * @returns {Promise<object|null>} the document.
 */
async function metaIn(mounted, name) {
  try {
    return JSON.parse(await readFile(join(mounted.skillsRoot, name, '_meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Call `market/versions` for one skill.
 * @param {object} mounted - the mount() result.
 * @param {{source: string, owner: string, slug: string}} ref - the identity to ask about.
 * @returns {Promise<object>} the recorded response.
 */
async function checkVersions(mounted, ref) {
  return callRoute(mounted.byPath[ROUTES.marketVersions], {
    headers: LOOPBACK_HEADERS,
    url: `${ROUTES.marketVersions}?source=${ref.source}&owner=${ref.owner}&slug=${ref.slug}`,
  });
}

// 断言方式说明：`market/versions` 在 `writeJson` 之后 **await** 了回写，而 `callRoute` 等的是
// `route.handler` 的 promise ⇒ 它返回时目录与台账都已经写好。所以下面不再轮询文件，
// 一次 `callRoute` 返回就是「写完了」的证据；反过来「不该写」的用例也不需要 sleep 去等。
// （2026-11-30 前这里用的是 300ms sleep / 轮询，那是 fire-and-forget 时代的权宜。）

test('K176 回写：`market/versions` 解析到稳定 id ⇒ 空 `publisherId` 被补上（盘与台账同值），响应逐字不变', async () => {
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      versions: {
        namespace: 'indiv-ztqing',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
        publisherId: 'user_7e37093e',
      },
    }),
  });
  try {
    await writeInstalledSkill(mounted, { publisherId: '' });
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: 'ake', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const before = await metaIn(mounted, 'dev-god');
    assert.equal(before.publisherId, '', '前提：盘上的 v2 记录 `publisherId` 为空');

    const first = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.equal(first.status, 200, '检查更新 200');
    assert.equal(first.json.data.publisherId, 'user_7e37093e', '响应里带着解析出的稳定 id');

    const meta = await metaIn(mounted, 'dev-god');
    assert.equal(meta.publisherId, 'user_7e37093e', '盘上的 `publisherId` 被补上（handler 返回即已写完）');
    assert.equal(meta.ownerHandle, 'ake', 'handle 不变');
    assert.equal(meta.version, '1.0.0', '版本不变（回写不是更新）');
    assert.equal(meta.schemaVersion, 2, '顺带带到当前 schema');
    assert.equal(meta.installedAt, NOW(), '时间戳不动');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, 'user_7e37093e', '台账同一个值');

    const second = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.deepEqual(second.json.data, first.json.data, '回写前后两次响应逐字相同（读路由不因写而变）');
  } finally {
    await mounted.close();
  }
});

test('K176 回写认得「台账两字段都空、handle 只在磁盘上」：v2 磁盘与空台账字段的组合', async () => {
  // 台账里 `publisherId` / `ownerHandle` 都是空串，handle 写在 `_meta.json` 里。
  // 判据必须从盘上取，否则永远认不到目标 —— 这条钉的就是它。
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      versions: {
        namespace: 'indiv-ztqing',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
        publisherId: 'user_7e37093e',
      },
    }),
  });
  try {
    // v2 磁盘形状：`ownerHandle` 在磁盘上，`publisherId` 是空串；台账两字段都空。
    await writeInstalledSkill(mounted);
    await writeFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), JSON.stringify({
      schemaVersion: 2, source: 'skillhub', publisherId: '', ownerHandle: 'ake',
      slug: 'dev-god', version: '1.0.0', name: 'dev-god', installedAt: NOW(),
    }, null, 2), 'utf8');
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: '', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);

    const response = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.equal(response.status, 200, '200');

    const meta = await metaIn(mounted, 'dev-god');
    assert.equal(meta.publisherId, 'user_7e37093e', '盘上补上了（handle 是从文件里取的）');
    assert.equal(meta.ownerHandle, 'ake', 'handle 同时落成正式字段');
    assert.equal(meta.schemaVersion, 2, '顺带带到当前 schema');
    assert.equal(meta.version, '1.0.0', '版本不变');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, 'user_7e37093e', '台账也补上同一个值');
    // 回写只补 id，不动别的字段（包括台账里空着的 `ownerHandle`）—— 那条链的后果
    // （旧记录的精确键退化成 `source::slug`）不在本用例里断言，已单独报给队长。
    assert.equal(ledger.installs[0].ownerHandle, '', '台账其余的字段一个不动（回写只填空 id）');
  } finally {
    await mounted.close();
  }
});

test('K176 回写反向：磁盘 handle 与请求的 `owner`/`resolvedOwner` 都不等 ⇒ 一个字节都不写', async () => {
  // 同源同名不同发布者（`dev-expert` 那种同 slug 四条）不能靠 slug 单独认领：
  // 盘上的 handle 与这次解析的 handle 对不上，就必须什么都不做。
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      versions: {
        namespace: 'someone-else',
        resolvedOwner: 'someone-else',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
        publisherId: 'user_other',
      },
    }),
  });
  try {
    await writeInstalledSkill(mounted, { owner: 'other-handle', publisherId: '' });
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: 'other-handle', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const beforeText = await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8');

    const response = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.equal(response.status, 200, '200');
    assert.equal(response.json.data.publisherId, 'user_other', '响应照样带着解析出的 id');

    assert.equal(await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8'), beforeText,
      '盘上一个字节没变（handle 对不上 ⇒ 不认领）');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, '', '台账也没变');
    assert.equal(ledger.installs[0].ownerHandle, 'other-handle', '台账其余字段一个不动');
  } finally {
    await mounted.close();
  }
});

test('K176 回写只填空：已有 `publisherId` ⇒ 不覆盖（上游给出另一个值时也一样）', async () => {
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      versions: {
        namespace: 'indiv-ztqing',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
        publisherId: 'user_should_not_land',
      },
    }),
  });
  try {
    await writeInstalledSkill(mounted);
    await writeFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), JSON.stringify({
      schemaVersion: 2, source: 'skillhub', publisherId: 'user_keep_me', ownerHandle: 'ake',
      slug: 'dev-god', version: '1.0.0', name: 'dev-god', installedAt: NOW(),
    }, null, 2), 'utf8');
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: 'user_keep_me', ownerHandle: 'ake', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const response = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.equal(response.status, 200, '200');
    const meta = await metaIn(mounted, 'dev-god');
    assert.equal(meta.publisherId, 'user_keep_me', '已有值不被覆盖');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, 'user_keep_me', '台账也不动');
  } finally {
    await mounted.close();
  }
});

test('K176 回写：解析不到稳定 id ⇒ 一个字节都不写（空串照旧）', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub' }) });
  try {
    await writeInstalledSkill(mounted, { publisherId: '' });
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: 'ake', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const before = await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8');
    const response = await checkVersions(mounted, { source: 'skillhub', owner: 'ake', slug: 'dev-god' });
    assert.equal(response.status, 200, '200');
    assert.equal(response.json.data.publisherId, '', '响应里是空串');
    assert.equal(await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8'), before, '盘上一个字节没变');
    const ledger = JSON.parse(await readFile(mounted.storeFile, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, '', '台账也没变');
  } finally {
    await mounted.close();
  }
});

test('K176 回写只挂在 `market/versions` 上：`market/icons` 读了同样的解析结果也不写盘', async () => {
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub' }) });
  try {
    mounted.sources[0].icons = async (refs) => {
      const icons = {};
      const names = {};
      for (const ref of refs) {
        icons[`skillhub:${ref.owner}:${ref.slug}`] = null;
        names[`skillhub:${ref.owner}:${ref.slug}`] = null;
      }
      return { icons, names };
    };
    await writeInstalledSkill(mounted, { publisherId: '' });
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: 'ake', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const before = await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8');
    const response = await callRoute(mounted.byPath[ROUTES.marketIcons], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      url: ROUTES.marketIcons,
      body: JSON.stringify({ source: 'skillhub', items: [{ owner: 'ake', slug: 'dev-god' }] }),
    });
    assert.equal(response.status, 200, 'icons 200');
    assert.equal(await readFile(join(mounted.skillsRoot, 'dev-god', '_meta.json'), 'utf8'), before, 'icons 不回写');
  } finally {
    await mounted.close();
  }
});

test('K176 回写是「响应先落盘、写盘再完成」：`market/versions` 里 `await backfillPublisherId` 必须在 `writeJson` 之后', async () => {
  // 本文件里 K176 的反向用例（不覆盖 / 不写 / icons 不写）都在 `callRoute` 返回后立刻断言，
  // 依据是「handler 返回即写完」。这条把那个依据钉在源码上：一旦回写改回 fire-and-forget，
  // 那几条会安静地变成假绿，这里先红。
  const source = await readFile(new URL('../../lib/routes/market.js', import.meta.url), 'utf8');
  const versionsStart = source.indexOf("path: ROUTES.marketVersions,");
  assert.notEqual(versionsStart, -1, '找得到 versions 路由');
  const versionsEnd = source.indexOf("path: ROUTES.marketUpdate,");
  assert.notEqual(versionsEnd, -1, '找得到 update 路由（切片终点）');
  assert.equal(versionsEnd > versionsStart, true, 'versions 在 update 之前');
  const body = source.slice(versionsStart, versionsEnd);
  assert.notEqual(body.length, 0, '切片非空（versions 与 update 之间的路由体）');
  const writeAt = body.indexOf('writeJson(response, 200, ok({');
  const awaitAt = body.indexOf('await backfillPublisherId({');
  assert.notEqual(writeAt, -1, '先写出响应');
  assert.notEqual(awaitAt, -1, '`await` 了回写（不是 `void backfillPublisherId(`）');
  assert.equal(awaitAt > writeAt, true, '顺序：writeJson 在前、await 回写在后');
  assert.equal(body.includes('void backfillPublisherId('), false, '没有 fire-and-forget 的残留');
  assert.equal(body.includes('}).catch((error) => logger.warn({ route: \'market/versions\''), false,
    '没有把 promise 丢给 catch 的老写法');
});

/* ------------- K177 · 回写的软链第三层与 `publisherId` 提示的边界 ------------- */

test('K177 软链技能目录：回写跳过、外部 `_meta.json` 逐字节不变、台账不写、日志只有跳过码', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const skillsRoot = join(dir, 'skills');
    const outside = join(dir, 'outside', 'find-skills');
    await mkdir(skillsRoot, { recursive: true });
    await mkdir(outside, { recursive: true });
    // 技能实体在 skills 之外，目录里是一个指过去的软链（硬约束 5：只读，三层同时拦）。
    const metaText = `${JSON.stringify({
      schemaVersion: 2, source: 'clawhub', publisherId: '', ownerHandle: 'guipi888',
      slug: 'find-skills', version: '1.0.0', name: 'find-skills', installedAt: NOW(),
    }, null, 2)}\n`;
    await writeFile(join(outside, '_meta.json'), metaText, 'utf8');
    await symlink(outside, join(skillsRoot, 'find-skills'), 'dir');

    const storeDir = join(dir, 'dsh-skill-panel');
    await mkdir(storeDir, { recursive: true });
    const ledgerPath = join(storeDir, 'installed.json');
    await writeFile(ledgerPath, JSON.stringify({
      version: 2,
      installs: [{
        source: 'clawhub', publisherId: '', ownerHandle: 'guipi888', slug: 'find-skills',
        name: 'find-skills', version: '1.0.0', installedAt: NOW(),
      }],
    }, null, 2), 'utf8');
    const store = createStore({ dshHome: dir, skillsRoot, now: () => NOW });
    const warnings = [];
    const written = await backfillPublisherId({
      sourceId: 'clawhub', owner: 'guipi888', resolvedOwner: 'guipi888', slug: 'find-skills',
      publisherId: 'guipi888', skillsRoot, store, logger: { warn: (entry) => warnings.push(entry) },
    });

    assert.equal(written, 0, '一条都没写');
    assert.equal(await readFile(join(outside, '_meta.json'), 'utf8'), metaText, '外部 `_meta.json` 逐字节不变');
    const ledger = JSON.parse(await readFile(ledgerPath, 'utf8'));
    assert.equal(ledger.installs[0].publisherId, '', '台账也没写');
    assert.deepEqual(warnings.map((entry) => entry.code), ['E_BACKFILL_SKIP'], '只记一条跳过');
    assert.equal(warnings[0].reason, 'symlink', '原因是软链');
    assert.equal(JSON.stringify(warnings[0]).includes(dir), false, '日志里不带路径');
    assert.equal(JSON.stringify(warnings[0]).includes('outside'), false, '连外部目录名都不带');
  } finally {
    await cleanup();
  }
});

test('K177 `publisherId` 提示的边界：128 通过、129 退化、含空白退化，而 `owner` 的白名单没放宽', async () => {
  const seen = [];
  const mounted = await mount({
    skillhub: adapter({
      id: 'skillhub',
      versions: {
        namespace: 'ake',
        latest: '2.0.0',
        versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
        total: 1,
      },
    }),
  });
  try {
    const source = mounted.sources[0];
    const original = source.versions;
    source.versions = async (ref, io) => {
      seen.push(ref.publisherId);
      return original(ref, io);
    };

    const ask = async (query) => callRoute(mounted.byPath[ROUTES.marketVersions], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketVersions}?source=skillhub&slug=dev-god&${query}`,
    });

    const long128 = 'a'.repeat(128);
    const ok128 = await ask(`owner=ake&publisherId=${long128}`);
    assert.equal(ok128.status, 200, '128 字符：通过');
    assert.equal(seen.at(-1), long128, '128 字符原样交给适配器');

    const ok129 = await ask(`owner=ake&publisherId=${'a'.repeat(129)}`);
    assert.equal(ok129.status, 200, '129 字符：不报错（退化成「无提示」）');
    assert.equal(seen.at(-1), '', '129 字符被丢掉，适配器收到空串');

    const spaced = await ask('owner=ake&publisherId=user%207e37093e');
    assert.equal(spaced.status, 200, '含空白：不报错');
    assert.equal(seen.at(-1), '', '含空白同样退化成空串');

    const control = await ask('owner=ake&publisherId=user%01id');
    assert.equal(control.status, 200, '含控制字符：不报错');
    assert.equal(seen.at(-1), '', '含控制字符也退化成空串');

    // `owner` 那边没有被一起放宽：它要进 URL 路径，仍走 `OWNER` 白名单。
    const badOwner = await ask('owner=ake%20bad&publisherId=user_ok');
    assert.equal(badOwner.status, 400, '`owner` 含空白 ⇒ 400');
    assert.equal(badOwner.json.code, 'E_BAD_QUERY', '错误码仍是 E_BAD_QUERY');
    const traversal = await ask('owner=..%2Fetc&publisherId=user_ok');
    assert.equal(traversal.status, 400, '`owner` 路径穿越 ⇒ 400（白名单没有跟着放宽）');
  } finally {
    await mounted.close();
  }
});
