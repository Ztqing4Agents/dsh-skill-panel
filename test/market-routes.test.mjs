/**
 * The six market read/write routes: fences, query fences, envelopes, the installed map,
 * and the local bookmark write.
 *
 * Contracts: docs/contracts/market-routes.md §3.7.1 (route table), §3.7.2 (list semantics),
 * §3.7.3 (whitelists), §3.7.6 (`market/favorite` idempotency and cap), §8.6 (codes and
 * the `data` exception); case ids K35, K36, K76, K77.
 *
 * The routes are mounted against two fake adapters and a temp DSH home, so nothing
 * here reaches the network. What is being tested is the *fence*: which requests are
 * answered at all, and what the answer looks like when the upstream says no.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ROUTES, makeRoutes } from '../lib/routes.js';
import { createFavoritesStore, favoritesFile } from '../lib/market/favorites.js';
import { createInstaller } from '../lib/market/install.js';
import { backfillPublisherId } from '../lib/market/backfill.js';
import { createStore, storeFile } from '../lib/market/store.js';
import { stableClaimKeyOf } from '../src/client/market-model.js';
import { LOOPBACK_HEADERS, callRoute } from './helpers/http.mjs';
import { ROOT } from './helpers/ssr.mjs';
import { ledgerOf, metaOf } from './helpers/meta.mjs';
import { tempDir } from './helpers/tree.mjs';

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
 * Mount the ten routes under test over a temp DSH home and two fake adapters.
 * @param {{skillhub?: object, clawhub?: object, withLedger?: boolean, favorites?: object}} [options]
 *   adapters, and an optional favourites store to stand in for the real file.
 * @returns {Promise<{byPath: Record<string, object>, dshHome: string, skillsRoot: string,
 *   sources: object[], favoritesCalls: string[], favoritesFile: string,
 *   close: () => Promise<void>}>} the mounted routes.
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
  // The bookmark store is a real file under the temp home, wrapped so a test can count
  // calls: "fenced before the store" is a property of the route, not of the file.
  const favoritesCalls = [];
  const realFavorites = options.favorites ?? createFavoritesStore({ dshHome: dir });
  const favorites = options.favorites === undefined
    ? {
      file: realFavorites.file,
      async read() {
        favoritesCalls.push('read');
        return realFavorites.read();
      },
      async toggle(id, favorited) {
        favoritesCalls.push(`toggle:${id}:${favorited}`);
        return realFavorites.toggle(id, favorited);
      },
    }
    : realFavorites;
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
      favorites,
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
    favoritesCalls,
    favoritesFile: favoritesFile(dir),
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

test('K35/K77 bootstrap：九个键，sources 是三个 scope，source 回显算的是哪一档', async () => {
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
      ['categories', 'categoriesOk', 'categoriesStale', 'countsOk', 'favorites', 'favoritesOk', 'source', 'sources', 'total'],
      '恰好九个键（U8 加了 source：这三个数字属于哪一档）');
    assert.deepEqual(
      response.json.data.sources.map((source) => source.id),
      ['all', 'skillhub', 'clawhub'],
      '范围轴三项，all 排第一',
    );
    assert.deepEqual(response.json.data.sources[0], {
      id: 'all',
      labelKey: 'market.source.all',
      hasCategories: true,
      packageKind: 'files',
    }, 'scope 描述符形状固定（界面按它渲染筛选项，不枚举）');
    assert.deepEqual(
      response.json.data.sources.map((source) => source.hasCategories),
      [true, true, true],
      'U8 起三个 scope 都有分类表（ClawHub 终于有 chips）',
    );
    assert.equal(response.json.data.source, 'all', '缺省算的是 all 这一档');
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
      ['category', 'items', 'keyword', 'next', 'sort', 'source', 'total'], '恰好七个键（§3.7.1）');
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

test('K36 list：未知 source 仍是 400；缺 source 与 all 都是「所有来源」', async () => {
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
    // "all" and "no source at all" are the same request, which is what the site does.
    for (const url of [`${ROUTES.marketList}`, `${ROUTES.marketList}?source=all`]) {
      const response = await callRoute(mounted.byPath[ROUTES.marketList], { headers: LOOPBACK_HEADERS, url });
      assert.equal(response.status, 200, `${url} 200`);
      assert.equal(response.json.data.source, 'all', `${url} 回显 scope=all`);
    }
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
    assert.deepEqual(again.json.data.existing, { name: 'dev-god', version: '1.0.0' }, 'data.existing 报出已有版本');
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
    assert.equal(boot.status, 200, '计数失败不是整页失败（§8.6）');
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
  // 第三个源只实现 §7.1 那些函数、没有 counts：bootstrap 仍要 200，只是没有数字。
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

/** A valid bookmark request body: identity plus the target state, nothing else. */
const FAVORITE_BODY = JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: true });

test('K76 market/favorite 的围栏：只认 POST，只认 loopback，被挡下时零 store 调用', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    assert.equal(typeof route, 'object', '收藏路由已注册');

    const wrongMethod = await callRoute(route, { method: 'GET', headers: LOOPBACK_HEADERS });
    assert.equal(wrongMethod.status, 405, 'GET ⇒ 405');
    assert.equal(wrongMethod.json.code, 'E_METHOD', '错误码是 E_METHOD');
    assert.deepEqual(mounted.favoritesCalls, [], '错方法时没有碰收藏文件');

    const fenced = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: FAVORITE_BODY,
      remoteAddress: '10.0.0.2',
    });
    assert.equal(fenced.status, 403, '非回环来源 ⇒ 403');
    assert.equal(fenced.json.code, 'E_FORBIDDEN', '错误码是 E_FORBIDDEN');
    assert.equal(fenced.json.data, null, '本地路由的失败信封 data 是 null');
    assert.deepEqual(mounted.favoritesCalls, [], '被挡下时既没读也没写');
  } finally {
    await mounted.close();
  }
});

test('K76 market/favorite 的 body 形状：非对象 / 空 / favorited 非布尔都是 400 E_BAD_REQUEST', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    const cases = [
      ['[]', 'body 是数组（不是对象）'],
      ['', '空 body'],
      ['{oops', '不是 JSON'],
      [JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }), '没有 favorited'],
      [JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: 'true' }), 'favorited 是字符串'],
    ];
    for (const [body, hint] of cases) {
      const response = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body });
      assert.equal(response.status, 400, `${hint} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_REQUEST', `${hint} ⇒ E_BAD_REQUEST（形状不对，不是参数不对）`);
    }
    assert.deepEqual(mounted.favoritesCalls, [], '形状不对时一次都没碰收藏文件');
  } finally {
    await mounted.close();
  }
});

test('K76 身份白名单：owner 带路径片段或源未注册都是 400 E_BAD_QUERY', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    for (const body of [
      { source: 'skillhub', owner: '../x', slug: 'dev-god', favorited: true },
      { source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: true, source2: 'x' },
      { source: 'nosuch', owner: 'ake', slug: 'dev-god', favorited: true },
    ]) {
      const response = await callRoute(route, {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: JSON.stringify(body),
      });
      // `source2` is an extra field and is simply ignored, so that one succeeds; the other
      // two are rejected. Assert per case below instead of one blanket expectation.
      if (body.source === 'nosuch' || body.owner === '../x') {
        assert.equal(response.status, 400, `${JSON.stringify(body)} ⇒ 400`);
        assert.equal(response.json.code, 'E_BAD_QUERY', `${JSON.stringify(body)} ⇒ E_BAD_QUERY（身份/源不合规）`);
      } else {
        assert.equal(response.status, 200, '多余字段被忽略，不影响合法请求');
      }
    }
  } finally {
    await mounted.close();
  }
});

test('K76 成功与幂等：出参只有 favorites/favorited，重复收藏不写盘，body 里的 id/path 不生效', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    const first = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: FAVORITE_BODY });
    assert.equal(first.status, 200, '收藏成功 200');
    assert.deepEqual(
      Object.keys(first.json.data).sort(),
      ['favorited', 'favorites'],
      '出参恰好两个键（权威全量列表 + 生效状态）',
    );
    assert.deepEqual(first.json.data, { favorites: ['skillhub:ake:dev-god'], favorited: true }, '键由 Host 用三元组重拼');
    const before = await readFile(mounted.favoritesFile, 'utf8');

    const again = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        source: 'skillhub',
        owner: 'ake',
        slug: 'dev-god',
        favorited: true,
        id: 'evil:whatever:key',
        path: '/etc/passwd',
      }),
    });
    assert.equal(again.status, 200, '重复收藏仍是 200（幂等）');
    assert.deepEqual(again.json.data.favorites, ['skillhub:ake:dev-god'], 'id 字段不生效：键仍是重拼的那个');
    assert.equal(await readFile(mounted.favoritesFile, 'utf8'), before, '字节不变（幂等不写盘）');

    const removed = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: false }),
    });
    assert.deepEqual(removed.json.data, { favorites: [], favorited: false }, '取消后列表为空');
  } finally {
    await mounted.close();
  }
});

test('K76 两个失败码：满 500 ⇒ 409 E_FAVORITE_FULL，写盘失败 ⇒ 500 E_FAVORITE_IO（失败信封不带 data）', async () => {
  // The cap is exercised through the *real* store: a file holding 500 bookmarks, then
  // one more POST. The I/O failure needs a store that cannot write, so that one is stubbed.
  const capped = await mount();
  await mkdir(join(capped.dshHome, 'dsh-skill-panel'), { recursive: true });
  await writeFile(
    capped.favoritesFile,
    `${JSON.stringify({
      version: 1,
      favorites: Array.from({ length: 500 }, (_, i) => `skillhub:ake:id-${i}`),
    })}
`,
    'utf8',
  );
  const failing = await mount();
  try {
    const fullResponse = await callRoute(capped.byPath[ROUTES.marketFavorite], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: FAVORITE_BODY,
    });
    assert.equal(fullResponse.status, 409, '满 500 时新增 ⇒ 409');
    assert.equal(fullResponse.json.code, 'E_FAVORITE_FULL', '错误码 E_FAVORITE_FULL');

    // The real store, on a home it cannot create a file under: the fs error must surface
    // as the route's own code, not as a generic 500.
    await chmod(failing.dshHome, 0o555);
    try {
      const ioFailure = await callRoute(failing.byPath[ROUTES.marketFavorite], {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: FAVORITE_BODY,
      });
      assert.equal(ioFailure.status, 500, '写盘失败 ⇒ 500');
      assert.equal(ioFailure.json.code, 'E_FAVORITE_IO', '文件系统失败映射成 E_FAVORITE_IO（不是 E_INTERNAL）');
      assert.equal(ioFailure.json.data, null, '收藏的失败信封不带 data（界面只有一句 toast）');
    } finally {
      await chmod(failing.dshHome, 0o755);
    }
  } finally {
    await capped.close();
    await failing.close();
  }
});

test('K77 bootstrap 下发收藏：正常文件透传（最新在前）+ favoritesOk:true', async () => {
  const mounted = await mount();
  try {
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(
      mounted.favoritesFile,
      `${JSON.stringify({ version: 1, favorites: ['clawhub:ivangdavila:design', 'skillhub:ake:dev-god'] }, null, 2)}\n`,
      'utf8',
    );
    const response = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'bootstrap 200');
    assert.deepEqual(
      response.json.data.favorites,
      ['clawhub:ivangdavila:design', 'skillhub:ake:dev-god'],
      '收藏随 bootstrap 下发，顺序即文件顺序（最新在前）',
    );
    assert.equal(response.json.data.favoritesOk, true, '读成功才 true');
  } finally {
    await mounted.close();
  }
});

test('K77 收藏文件缺失 / 损坏都仍是 200：缺失报 favoritesOk:true，损坏才 false；refresh 不清收藏', async () => {
  const mounted = await mount();
  try {
    // 1. No file at all: a fresh install. Nobody has saved anything, so this is not a
    //    defect - `favoritesOk` must stay true or every first run raises a false alarm.
    const missing = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(missing.status, 200, '没有文件也是 200');
    assert.deepEqual(missing.json.data.favorites, [], '没有文件 ⇒ 空集');
    assert.equal(missing.json.data.favoritesOk, true, '缺失 ≠ 损坏：首启不报「书签可能丢了」');

    // 2. A corrupt file: this is the case the flag exists for.
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.favoritesFile, '{"favorites": 3}\n', 'utf8');

    const broken = await callRoute(mounted.byPath[ROUTES.marketBootstrap], { headers: LOOPBACK_HEADERS });
    assert.equal(broken.status, 200, '损坏降级不是错误：仍然 200');
    assert.deepEqual(broken.json.data.favorites, [], '降级成空集');
    assert.equal(broken.json.data.favoritesOk, false, '损坏才报 false');
    assert.equal(Array.isArray(broken.json.data.sources), true, '其余键照常（市场页不失败）');

    await writeFile(mounted.favoritesFile, `${JSON.stringify({ version: 1, favorites: ['skillhub:ake:dev-god'] })}\n`, 'utf8');
    const refreshed = await callRoute(mounted.byPath[ROUTES.marketBootstrap], {
      headers: LOOPBACK_HEADERS,
      url: `${ROUTES.marketBootstrap}?refresh=1`,
    });
    assert.deepEqual(refreshed.json.data.favorites, ['skillhub:ake:dev-god'], 'refresh=1 只清缓存，不动收藏');
    assert.equal(refreshed.json.data.favoritesOk, true, '刷新后仍读成功');
  } finally {
    await mounted.close();
  }
});

test('K76 favorited 只认布尔：null / 1 / 0 / [] 都是 400 E_BAD_REQUEST，且零 store 调用', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    for (const value of [null, 1, 0, [], {}]) {
      const response = await callRoute(route, {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: JSON.stringify({ source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: value }),
      });
      assert.equal(response.status, 400, `favorited=${JSON.stringify(value)} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_REQUEST', '形状不对（不是参数不合白名单）');
    }
    assert.deepEqual(mounted.favoritesCalls, [], '布尔不对的请求一次都没碰收藏文件');
  } finally {
    await mounted.close();
  }
});

test('K76 出参列表最新在前：第二个收藏排第一个；取消没收藏过的条目仍是 200 且不写盘', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    const post = (body) => callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: JSON.stringify(body) });

    const first = await post({ source: 'skillhub', owner: 'ake', slug: 'dev-god', favorited: true });
    assert.deepEqual(first.json.data.favorites, ['skillhub:ake:dev-god'], '第一条');
    const second = await post({ source: 'clawhub', owner: 'ivangdavila', slug: 'design', favorited: true });
    assert.deepEqual(
      second.json.data.favorites,
      ['clawhub:ivangdavila:design', 'skillhub:ake:dev-god'],
      '两个源各自一条，最新收藏在前（与文件顺序、bootstrap 下发顺序一致）',
    );

    const before = await readFile(mounted.favoritesFile, 'utf8');
    const never = await post({ source: 'skillhub', owner: 'ake', slug: 'never-saved', favorited: false });
    assert.equal(never.status, 200, '取消一个没收藏过的条目仍是 200（幂等）');
    assert.deepEqual(never.json.data, {
      favorites: ['clawhub:ivangdavila:design', 'skillhub:ake:dev-god'],
      favorited: false,
    }, '列表原样回，状态是「它现在确实没被收藏」');
    assert.equal(await readFile(mounted.favoritesFile, 'utf8'), before, '不产生无意义的写盘');
  } finally {
    await mounted.close();
  }
});

test('K77 契约文本与实现同形：market-routes.md 的 bootstrap 行必须列出 favorites / favoritesOk', async () => {
  // K77 says the response has exactly eight keys; the route table is where a reader
  // learns that shape, so the two cannot disagree. (K30 does the same for the codes.)
  const text = await readFile(join(ROOT, 'docs', 'contracts', 'market-routes.md'), 'utf8');
  const row = text.split('\n').find((line) => line.includes('`GET /api/dsh-skill-panel/market/bootstrap`'));
  assert.ok(row !== undefined, 'market-routes.md §3.7.1 里找得到 bootstrap 一行');
  assert.match(row, /\bfavorites\b/, '出参 data 里写着 favorites（收藏随 bootstrap 下发）');
  assert.match(row, /\bfavoritesOk\b/, '出参 data 里写着 favoritesOk（读成功才是 true）');
});

test('K76 body 里的 version 也不生效：收藏键只有三元组，列表里不会长出带版本的条目', async () => {
  const mounted = await mount();
  try {
    const route = mounted.byPath[ROUTES.marketFavorite];
    const response = await callRoute(route, {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({
        source: 'skillhub',
        owner: 'ake',
        slug: 'dev-god',
        version: '9.9.9',
        favorited: true,
      }),
    });
    assert.equal(response.status, 200, '多余字段被忽略，不影响合法请求');
    assert.deepEqual(response.json.data.favorites, ['skillhub:ake:dev-god'], '键里没有版本段（与图标缓存、台账同一个键）');
    const file = JSON.parse(await readFile(mounted.favoritesFile, 'utf8'));
    assert.deepEqual(file, { version: 1, favorites: ['skillhub:ake:dev-god'] }, '文件里的 version 是文档版本，不是技能版本');
  } finally {
    await mounted.close();
  }
});

test('K94 bootstrap 的范围轴：缺省回显 all，三档把各自的 sourceParam 交给计数，未知档 400', async () => {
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
    assert.equal(plain.json.data.source, 'all', '缺省回显 all（客户端据此知道这份数字属于哪一档）');
    assert.deepEqual(
      plain.json.data.sources.map((entry) => entry.id),
      ['all', 'skillhub', 'clawhub'],
      'sources[] 是三个 scope，all 排第一（注册表仍是两个身份）',
    );

    await boot('skillhub');
    await boot('clawhub');
    await boot('all');
    assert.deepEqual(recorded, [null, 'community', 'clawhub', null], '计数拿到的是 scope 映射后的 sourceParam（all = 不带）');

    for (const bad of ['unknown', 'community', 'ALL', '']) {
      const response = await boot(bad);
      if (bad === '') {
        assert.equal(response.json.data.source, 'all', '空串等同不传（站点语义）');
        continue;
      }
      assert.equal(response.status, 400, `source=${bad} ⇒ 400`);
      assert.equal(response.json.code, 'E_BAD_QUERY', '不在三值白名单里就是参数错误');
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
    source: over.source ?? 'skillhub',
    ownerId: over.owner ?? 'ake',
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
 * @returns {Promise<{status: number, json: any}>} the response.
 */
async function updateRoute(mounted, body) {
  return callRoute(mounted.byPath[ROUTES.marketUpdate], {
    method: 'POST',
    headers: LOOPBACK_HEADERS,
    body: JSON.stringify(body),
  });
}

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
      source: 'skillhub', ownerId: 'ake', slug: 'dev-god', version: '1.0.0', name: 'linked-skill',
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
      assert.equal(response.json.data, null, '这一支不带 data（§8.1 的信封例外只给已装与坏名）');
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
    assert.equal(own.ownerHandle, 'indiv-new', '_skc.ownerHandle 记新 handle');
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
    const { createStore: makeStore } = await import('../lib/market/store.js');
    const store = makeStore({ dshHome: mounted.dshHome, skillsRoot: mounted.skillsRoot, now: NOW });
    await store.append({ source: 'skillhub', owner: 'indiv-a', slug: 'dev-god', name: 'dev-god', version: '1.0.0' });
    await store.append({ source: 'skillhub', owner: 'indiv-b', slug: 'dev-god', name: 'dev-god-copy', version: '1.2.0' });
    // 另一条不同 slug 的记录照常认领，证明「不收」是按 slug 判的，不是整张表失效。
    await store.append({ source: 'skillhub', owner: 'indiv-c', slug: 'solo', name: 'solo', version: '3.0.0' });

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
    const { createStore: makeStore } = await import('../lib/market/store.js');
    const store = makeStore({ dshHome: mounted.dshHome, skillsRoot: mounted.skillsRoot, now: NOW });
    await store.append({ source: 'skillhub', owner: 'ake', slug: 'dev-god', name: 'dev-god', version: '1.0.0' });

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

test('K124 P7：同一身份正在写盘时 429 E_INSTALL_BUSY（update 与 install 共用一张锁表）', async () => {
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  // 占住锁的 install 声明另一个名字：ident 相同（source:owner:slug）就够了，不会撞 E_ALREADY_INSTALLED。
  const mounted = await mount({ skillhub: adapter({ id: 'skillhub', gate, declaredName: 'other-skill', planVersion: '2.0.0' }) });
  try {
    const skillPath = await writeInstalledSkill(mounted);
    const busy = mounted.installer.install({ sourceId: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0' });
    // 等到 install 真的进了 fetchFile（锁已拿到），再打 update。
    for (let attempt = 0; attempt < 200 && !mounted.sources[0].calls.includes('fetch:SKILL.md'); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(mounted.sources[0].calls.includes('fetch:SKILL.md'), true, 'install 正卡在写盘阶段（锁在手上）');

    const response = await updateRoute(mounted, {
      source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: skillPath,
    });
    assert.equal(response.status, 429, '同 identity 的第二个写操作 ⇒ 429');
    assert.equal(response.json.code, 'E_INSTALL_BUSY', '429 E_INSTALL_BUSY');

    release();
    await busy.catch(() => {});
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
    assert.equal(own.ownerHandle, 'guipi888', '_skc.ownerHandle 是原生 handle');
    assert.equal(own.publisherId, 'user_2dc8a2f8', '_skc.publisherId 是稳定 id（不再是 handle）');
    assert.equal(own.version, '1.7.0', '_skc.version 是 1.7.0');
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
    // 手写台账：三条记录 —— 两条同 slug 不同命名空间（B 态）+ 一条 C 态（id 位空）。
    const ledger = {
      version: 1,
      installs: [
        { source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', name: 'find-skills', version: '1.7.0', installedAt: '2026-11-29T00:00:00.000Z' },
        { source: 'clawhub', publisherId: 'user_other', ownerHandle: 'indiv-other', slug: 'find-skills', name: 'find-skills-other', version: '2.0.0', installedAt: '2026-11-29T00:00:00.000Z' },
        { source: 'skillhub', publisherId: '', ownerHandle: 'indiv-guipi', slug: 'dev-god', name: 'dev-god', version: '1.0.0', installedAt: '2026-11-29T00:00:00.000Z' },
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

test('K173 claimsById 键 = `publisherId:slug`（与浏览器 stableClaimKeyOf 同形），带旧拼法的台账记录仍被认领', async () => {
  const mounted = await mount();
  try {
    // 台账里两条：一条是 R9 的旧拼法（`ownerId`），一条是 R8 的平铺（`ownerId` + `ownerHandle`）。
    // `normalizeRecord` 把两者都折成 `publisherId`，所以下表键名统一、认领照旧。
    await mkdir(join(mounted.dshHome, 'dsh-skill-panel'), { recursive: true });
    await writeFile(mounted.storeFile, JSON.stringify({
      version: 1,
      installs: [
        { source: 'clawhub', ownerId: 'user_2dc8a2f8', ownerHandle: 'guipi888', slug: 'find-skills', name: 'find-skills', version: '1.7.0', installedAt: '2026-11-29T00:00:00.000Z' },
        { source: 'skillhub', ownerId: 'user_7e37093e', ownerHandle: 'indiv-ztqing', slug: 'dev-docs-standards', name: 'dev-docs-standards', version: '1.3.1', installedAt: '2026-11-20T00:00:00.000Z' },
      ],
    }), 'utf8');

    const response = await callRoute(mounted.byPath[ROUTES.marketInstalled], { headers: LOOPBACK_HEADERS });
    const { claimsById, items } = response.json.data;
    assert.deepEqual(Object.keys(claimsById).sort(), ['user_2dc8a2f8:find-skills', 'user_7e37093e:dev-docs-standards'],
      '旧拼法的记录也出版了 `publisherId:slug` 键');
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
    await writeInstalledSkill(mounted);
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: 'ake', slug: 'dev-god',
      name: 'dev-god', version: '1.0.0', installedAt: NOW(),
    }]);
    const before = await metaIn(mounted, 'dev-god');
    assert.equal(before.publisherId, undefined, '前提：盘上的记录还没有 `publisherId`（R8 A 态）');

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

test('K176 回写认得「台账两字段都空、handle 只在磁盘上」：这正是真实旧记录的形状', async () => {
  // 用户机器上的旧记录就是这样：台账是 R7 写的（`publisherId` / `ownerHandle` 两个字段都没有），
  // handle 只写在 `_meta.json` 里。判据必须从盘上取，否则永远认不到目标 —— 这条钉的就是它。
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
    // 文件是**启动迁移之后**的形状：handle 已经在 `ownerHandle` 里（A 态那个 id 槽是迁移搬的），
    // 缺的只有 `publisherId`；台账则两字段都空（R7 写的记录连 handle 都没留）。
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
    await writeInstalledSkill(mounted, { owner: 'ake' });
    await putLedgerRecords(mounted, [{
      source: 'skillhub', publisherId: '', ownerHandle: '', slug: 'dev-god',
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
    assert.equal(ledger.installs[0].ownerHandle, '', '连 handle 都不补');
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
    await writeInstalledSkill(mounted);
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
    await writeInstalledSkill(mounted);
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
  const source = await readFile(new URL('../lib/routes.js', import.meta.url), 'utf8');
  const versionsStart = source.indexOf("path: ROUTES.marketVersions,");
  assert.notEqual(versionsStart, -1, '找得到 versions 路由');
  const body = source.slice(versionsStart, source.indexOf("path: ROUTES.marketUpdate,"));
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
