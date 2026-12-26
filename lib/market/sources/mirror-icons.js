/**
 * Icon and upstream-title lookup for one mirror adapter instance.
 *
 * Both facts are cached together under the request key, so a hit never returns a title
 * without its icon. The drift controller is injected: this module never needs to know how
 * a renamed namespace is resolved, only that the lookup goes through the shared wrapper.
 */
import { marketError } from '../errors.js';
import { skillhubIconUrl, textOrNull } from '../normalize.js';
import { mapLimit } from '../upstream.js';
import { createBoundedCache } from '../../shared/bounded-cache.js';

/**
 * Build the icon controller for one adapter instance.
 * @param {{id: string, config: Record<string, any>, drift: Record<string, any>, cacheLimit?: number, ttlMs?: number,
 *   missTtlMs?: number, concurrency?: number, budgetMs?: number, timeoutMs?: number}} options -
 *   identity, hooks, the drift controller and budget settings.
 * @returns {{factsOf: Function, icons: Function, clearIconCache: Function}} the controller.
 */
export function createMirrorIcons(options) {
  const id = options.id;
  const config = options.config;
  const drift = options.drift;
  const limit = Number.isInteger(options.cacheLimit) && options.cacheLimit > 0 ? options.cacheLimit : 1000;
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 10 * 60 * 1000;
  const missTtlMs = Number.isFinite(options.missTtlMs) ? options.missTtlMs : 60 * 1000;
  const concurrency = Number.isInteger(options.concurrency) && options.concurrency > 0 ? options.concurrency : 6;
  const budgetMs = Number.isFinite(options.budgetMs) ? options.budgetMs : 6000;
  const requestTimeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 5000;
  const iconCache = createBoundedCache(limit);

  /**
   * Build the one error this adapter raises for a malformed upstream answer.
   * @param {string} message - what is missing.
   * @returns {import('../errors.js').MarketError} an E_SOURCE_BAD_RESPONSE error.
   */
  function badResponse(message) {
    return marketError('E_SOURCE_BAD_RESPONSE', message);
  }

  /**
   * The icon and the upstream title of one skill, from the cache or from the source's own
   * lookup. Both are cached together, so a hit never returns a title without its icon.
   * @param {{owner: string, slug: string}} ref - skill identity.
   * @param {Record<string, any>} io - upstream client.
   * @param {() => number} clock - injected clock.
   * @param {number} timeoutMs - budget for this one request.
   * @returns {Promise<{iconUrl: string|null, displayName: string|null}>} the facts.
   */
  async function factsOf(ref, io, clock, timeoutMs) {
    const miss = { iconUrl: null, displayName: null };
    if (typeof ref.owner !== 'string' || ref.owner === '' || typeof ref.slug !== 'string' || ref.slug === '') {
      return miss;
    }
    const key = drift.refKey(ref);
    const hit = iconCache.get(key);
    if (hit !== undefined) {
      const ttl = hit.iconUrl === null && hit.displayName === null ? missTtlMs : ttlMs;
      if (clock() - hit.at < ttl) return { iconUrl: hit.iconUrl, displayName: hit.displayName };
    }
    let facts = miss;
    try {
      const answered = await drift.withDrift(ref, io, async (target) => {
        const answer = await config.facts({ ...ref, owner: target.owner }, io, timeoutMs);
        if (answer === null || answer === undefined) {
          throw badResponse(`the ${id} lookup did not find this skill`);
        }
        return answer;
      }, { drift: true, resolveFirst: false, clock, timeoutMs });
      facts = {
        iconUrl: skillhubIconUrl(answered.value?.iconUrl),
        displayName: textOrNull(answered.value?.displayName),
      };
    } catch {
      facts = miss;
    }
    iconCache.set(key, { at: clock(), ...facts });
    return facts;
  }

  /**
   * Resolve icons and upstream titles for one batch of skills.
   * @param {{owner: string, slug: string}[]} refs - skills to resolve, already validated.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number}} [options] - clock, for tests.
   * @returns {Promise<{icons: Record<string, string|null>, names: Record<string, string|null>}>}
   *   the two maps in request order.
   */
  async function icons(refs, io, options = {}) {
    const clock = typeof options.now === 'function' ? options.now : Date.now;
    const deadline = clock() + budgetMs;
    const values = new Map();
    await mapLimit(refs, concurrency, async (ref) => {
      const key = drift.refKey(ref);
      const left = deadline - clock();
      values.set(key, left <= 0
        ? { iconUrl: null, displayName: null }
        : await factsOf(ref, io, clock, Math.max(300, Math.min(requestTimeoutMs, left))));
    });
    const iconsByKey = {};
    const namesByKey = {};
    for (const ref of refs) {
      const key = drift.refKey(ref);
      const facts = values.get(key) ?? { iconUrl: null, displayName: null };
      iconsByKey[key] = facts.iconUrl;
      namesByKey[key] = facts.displayName;
    }
    return { icons: iconsByKey, names: namesByKey };
  }

  /** Forget every remembered icon and title. @returns {void} */
  function clearIconCache() {
    iconCache.clear();
  }

  return { factsOf, icons, clearIconCache };
}
