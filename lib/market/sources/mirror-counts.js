/**
 * Category table and per-scope counts for one mirror adapter instance.
 *
 * The origin and the scope's source parameter arrive as arguments; this module never
 * knows a host name of its own. The category table is one slot per instance, the counts
 * are keyed by the scope parameter, and only a fully answered counts pass is cached.
 */
import { buildUrl } from '../query.js';
import { isObject } from '../normalize.js';
import { marketError } from '../errors.js';
import { mapLimit } from '../upstream.js';
import { createBoundedCache } from '../../shared/bounded-cache.js';

/** Category keys that are commercial tiers, not content categories. */
const HIDDEN_CATEGORIES = new Set(['pay-skill']);

/**
 * Build the category and count controller for one adapter instance.
 * @param {{id: string, sourceParam: string|null, cacheLimit?: number, origin: string,
 *   categoryTtlMs?: number, countTtlMs?: number, categoryTimeoutMs?: number,
 *   countTimeoutMs?: number, countsBudgetMs?: number, countConcurrency?: number}} options -
 *   identity, origin, scope parameter, cache sizes, TTLs and budgets.
 * @returns {{categories: Function, readTotal: Function, counts: Function,
 *   resetCategoryCache: Function, resetCountCache: Function}} the controller.
 */
export function createMirrorCounts(options) {
  const id = options.id;
  const sourceParam = options.sourceParam;
  const origin = options.origin;
  const limit = Number.isInteger(options.cacheLimit) && options.cacheLimit > 0 ? options.cacheLimit : 1000;
  const categoryTtlMs = Number.isFinite(options.categoryTtlMs) ? options.categoryTtlMs : 10 * 60 * 1000;
  const countTtlMs = Number.isFinite(options.countTtlMs) ? options.countTtlMs : 10 * 60 * 1000;
  const categoryTimeoutMs = Number.isFinite(options.categoryTimeoutMs) ? options.categoryTimeoutMs : 6000;
  const countTimeoutMs = Number.isFinite(options.countTimeoutMs) ? options.countTimeoutMs : 6000;
  const countsBudgetMs = Number.isFinite(options.countsBudgetMs) ? options.countsBudgetMs : 10000;
  const countConcurrency = Number.isInteger(options.countConcurrency) && options.countConcurrency > 0
    ? options.countConcurrency
    : 6;
  let categoryCache = null;
  const countCache = createBoundedCache(limit);

  /**
   * Build the one error this adapter raises for a malformed upstream answer.
   * @param {string} message - what is missing.
   * @returns {import('../errors.js').MarketError} an E_SOURCE_BAD_RESPONSE error.
   */
  function badResponse(message) {
    return marketError('E_SOURCE_BAD_RESPONSE', message);
  }

  /**
   * The category table, minus commercial tiers, cached for the configured window.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number, refresh?: boolean}} [options] - clock and cache control.
   * @returns {Promise<{items: Record<string, any>[], ok: boolean, stale: boolean, cached: boolean}>} the table.
   */
  async function categories(io, options = {}) {
    const now = typeof options.now === 'function' ? options.now() : Date.now();
    const fresh = categoryCache !== null && now - categoryCache.at < categoryTtlMs;
    if (options.refresh !== true && fresh) {
      return { items: categoryCache.items, ok: true, stale: false, cached: true };
    }
    try {
      const body = await io.getJson(buildUrl(origin, '/api/v1/categories', {}), { timeoutMs: categoryTimeoutMs });
      if (!Array.isArray(body.items)) throw badResponse(`the ${id} category payload carries no items array`);
      const items = body.items
        .filter((entry) => isObject(entry) && typeof entry.key === 'string' && !HIDDEN_CATEGORIES.has(entry.key))
        .map((entry) => ({
          key: entry.key,
          name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.key,
          nameEn: typeof entry.nameEn === 'string' ? entry.nameEn : '',
        }));
      categoryCache = { at: now, items };
      return { items, ok: true, stale: false, cached: false };
    } catch {
      if (categoryCache !== null) {
        return { items: categoryCache.items, ok: true, stale: true, cached: true };
      }
      return { items: [], ok: false, stale: false, cached: false };
    }
  }

  /**
   * Read the total an upstream reports for one filter.
   * @param {Record<string, string|number>} params - filter, e.g. `{category}`.
   * @param {Record<string, any>} io - upstream client.
   * @param {number} timeoutMs - budget for this one request.
   * @param {string|null} scopeParam - the `source` parameter of the scope being counted.
   * @returns {Promise<number>} the total.
   */
  async function readTotal(params, io, timeoutMs, scopeParam) {
    const body = await io.getJson(
      buildUrl(origin, '/api/skills', {
        page: 1, pageSize: 1, ...(scopeParam === null ? {} : { source: scopeParam }), ...params,
      }),
      { timeoutMs },
    );
    const total = body?.data?.total;
    if (typeof total !== 'number' || !Number.isFinite(total)) {
      throw badResponse(`the ${id} count payload carries no data.total`);
    }
    return Math.trunc(total);
  }

  /**
   * The numbers on the category chips: one count per category plus the grand total.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number, refresh?: boolean, sourceParam?: string|null}} [options] -
   *   clock, cache control and the scope being counted.
   * @returns {Promise<{counts: Record<string, number|null>, total: number|null, ok: boolean,
   *   stale: boolean, cached: boolean}>} the counts.
   */
  async function counts(io, options = {}) {
    const clock = typeof options.now === 'function' ? options.now : Date.now;
    const scopeParam = 'sourceParam' in options ? options.sourceParam : sourceParam;
    const cacheKey = scopeParam === null || scopeParam === undefined ? '' : scopeParam;
    const at = clock();
    const cachedCount = countCache.get(cacheKey) ?? null;
    const fresh = cachedCount !== null && at - cachedCount.at < countTtlMs;
    if (options.refresh !== true && fresh) {
      return {
        counts: cachedCount.counts, total: cachedCount.total, ok: true, stale: false, cached: true,
      };
    }
    const table = await categories(io, options);
    const keys = table.items.map((entry) => entry.key);
    const deadline = at + countsBudgetMs;
    const result = { counts: {}, total: null, ok: true };
    await mapLimit([null, ...keys], countConcurrency, async (key) => {
      const left = deadline - clock();
      if (left <= 0) {
        result.ok = false;
        if (key !== null) result.counts[key] = null;
        return;
      }
      try {
        const total = await readTotal(
          key === null ? {} : { category: key },
          io,
          Math.max(250, Math.min(countTimeoutMs, left)),
          scopeParam,
        );
        if (key === null) result.total = total;
        else result.counts[key] = total;
      } catch {
        result.ok = false;
        if (key !== null) result.counts[key] = null;
      }
    });
    if (result.ok) countCache.set(cacheKey, { at: clock(), counts: result.counts, total: result.total });
    return { ...result, stale: false, cached: false };
  }

  /** Forget the cached category table. @returns {void} */
  function resetCategoryCache() {
    categoryCache = null;
  }

  /** Forget the cached category counts. @returns {void} */
  function resetCountCache() {
    countCache.clear();
  }

  return {
    categories,
    readTotal,
    counts,
    resetCategoryCache,
    resetCountCache,
  };
}
