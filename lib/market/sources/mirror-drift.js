// @ts-nocheck
/**
 * Namespace resolution and drift fallback for one mirror adapter instance.
 *
 * A namespace is the name upstream answers to. The strict resolution remembers it for the
 * lifetime of the TTL, and the drift fallback remembers what a renamed namespace resolved
 * to for the same window. Two bounded caches, one per adapter instance: the caller owns the
 * clock and the TTLs, and the adapter injects the configured hooks.
 */
import { marketError } from '../errors.js';
import { textOrNull } from '../normalize.js';
import { createBoundedCache } from '../../shared/bounded-cache.js';

/**
 * Build the drift controller for one adapter instance.
 * @param {{id: string, config: object, cacheLimit?: number, ttlMs?: number,
 *   missTtlMs?: number}} options - adapter identity, hooks, cache sizes and TTLs.
 * @returns {{refKey: Function, ownerOfResolved: Function, rememberedDrift: Function,
 *   withDrift: Function, resolveRef: Function, rememberedNamespace: Function,
 *   resetResolveCaches: Function, clear: Function}} the controller.
 */
export function createMirrorDrift(options) {
  const id = options.id;
  const config = options.config;
  const limit = Number.isInteger(options.cacheLimit) && options.cacheLimit > 0 ? options.cacheLimit : 1000;
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 10 * 60 * 1000;
  const missTtlMs = Number.isFinite(options.missTtlMs) ? options.missTtlMs : 60 * 1000;
  const namespaceCache = createBoundedCache(limit);
  const resolveCache = createBoundedCache(limit);

  /**
   * Build the one error this adapter raises for a malformed upstream answer.
   * @param {string} message - what is missing.
   * @returns {import('../errors.js').MarketError} an E_SOURCE_BAD_RESPONSE error.
   */
  function badResponse(message) {
    return marketError('E_SOURCE_BAD_RESPONSE', message);
  }

  /**
   * The key one reference is remembered under: this source's id plus the request's own two
   * identity fields. One spelling for the namespace cache, the icon cache and the drift
   * cache - a second spelling would let one of them answer for a skill it never saw.
   * @param {{owner?: unknown, slug?: unknown}} ref - item reference.
   * @returns {string} the cache key.
   */
  function refKey(ref) {
    return `${id}:${ref?.owner}:${ref?.slug}`;
  }

  /**
   * The handle a resolution answers for.
   * @param {{owner?: unknown}} ref - the reference the caller sent.
   * @param {{owner?: unknown}} resolved - what the resolution produced.
   * @returns {string} the current handle.
   */
  function ownerOfResolved(ref, resolved) {
    const owner = textOrNull(resolved?.owner);
    if (owner !== null) return owner;
    return typeof ref?.owner === 'string' ? ref.owner : '';
  }

  /**
   * Run one read, and fall back to the drift lookup when the strict attempt fails.
   * @param {{owner?: string, slug?: string}} ref - item reference.
   * @param {object} io - upstream client.
   * @param {(target: {ns: string|null, owner: string}) => Promise<any>} run - the read.
   * @param {{drift?: boolean, resolveFirst?: boolean, timeoutMs?: number,
   *   clock?: () => number}} [options] - options.
   * @returns {Promise<{resolved: {ns: string|null, owner?: string}, value: any}>} the result.
   */
  async function withDrift(ref, io, run, options = {}) {
    const clock = typeof options.clock === 'function' ? options.clock : Date.now;
    const allowDrift = options.drift === true && typeof config.resolveDrifted === 'function';
    const resolveFirst = options.resolveFirst !== false;
    const key = refKey(ref);
    const ownerOf = (resolved) => textOrNull(resolved?.owner) ?? (typeof ref?.owner === 'string' ? ref.owner : '');
    const remembered = allowDrift ? rememberedDrift(key, clock) : null;
    if (remembered !== null && typeof remembered.ns === 'string' && remembered.ns !== '') {
      const resolved = { ns: remembered.ns, owner: remembered.owner ?? undefined };
      namespaceCache.set(key, { ns: resolved.ns, at: clock() });
      return { resolved, value: await run({ ns: resolved.ns, owner: ownerOf(resolved) }) };
    }
    let strictNs = null;
    try {
      if (!resolveFirst) {
        return { resolved: { ns: null }, value: await run({ ns: null, owner: ownerOf(null) }) };
      }
      const strict = await resolveRef(ref, io, clock);
      strictNs = strict.ns;
      return { resolved: strict, value: await run({ ns: strict.ns, owner: ownerOf(strict) }) };
    } catch (error) {
      if (!allowDrift || remembered !== null) throw error;
      const drifted = await config.resolveDrifted(ref, io, options.timeoutMs).catch(() => null);
      if (drifted === null || typeof drifted.ns !== 'string' || drifted.ns === '' || drifted.ns === strictNs) {
        resolveCache.set(key, { at: clock(), ns: null, owner: null });
        throw error;
      }
      namespaceCache.set(key, { ns: drifted.ns, at: clock() });
      if (typeof drifted.owner === 'string' && drifted.owner !== '') {
        namespaceCache.set(`${id}:${drifted.owner}:${ref.slug}`, { ns: drifted.ns, at: clock() });
      }
      resolveCache.set(key, { at: clock(), ns: drifted.ns, owner: drifted.owner ?? null });
      return { resolved: drifted, value: await run({ ns: drifted.ns, owner: ownerOf(drifted) }) };
    }
  }

  /**
   * One remembered drift answer, when it is still inside its window.
   * @param {string} key - `refKey` product.
   * @param {() => number} clock - injected clock.
   * @returns {{ns: string|null, owner: string|null}|null} the entry, or null.
   */
  function rememberedDrift(key, clock) {
    const hit = resolveCache.get(key);
    if (hit === undefined) return null;
    const ttl = hit.ns === null ? missTtlMs : ttlMs;
    if (clock() - hit.at >= ttl) {
      resolveCache.delete(key);
      return null;
    }
    return hit;
  }

  /**
   * Translate our identity into the namespace this upstream uses.
   * @param {{owner: string, slug: string, version: string|null}} ref - item reference.
   * @param {object} io - upstream client.
   * @param {() => number} [clock] - the clock the namespace entry is stamped with.
   * @returns {Promise<{ns: string, score?: number|null}>} the namespace and fetched facts.
   */
  async function resolveRef(ref, io, clock = Date.now) {
    const resolved = await config.resolve(ref, io);
    const ns = typeof resolved?.ns === 'string' && resolved.ns !== ''
      ? resolved.ns
      : (typeof ref.owner === 'string' ? ref.owner : '');
    if (ns === '') throw badResponse(`the ${id} detail request has no namespace`);
    if (typeof ref.owner === 'string' && ref.owner !== '' && typeof ref.slug === 'string' && ref.slug !== '') {
      namespaceCache.set(refKey(ref), { ns, at: clock() });
    }
    return { ...resolved, ns };
  }

  /**
   * The namespace remembered for one reference, when it is still inside its TTL.
   * @param {string} key - `refKey` product.
   * @param {() => number} clock - injected clock.
   * @returns {string|null} the namespace, or null.
   */
  function rememberedNamespace(key, clock) {
    const hit = namespaceCache.get(key);
    if (hit === undefined || hit === null || typeof hit !== 'object') return null;
    if (clock() - hit.at >= ttlMs) {
      namespaceCache.delete(key);
      return null;
    }
    return typeof hit.ns === 'string' && hit.ns !== '' ? hit.ns : null;
  }

  /** Forget every remembered namespace and drift resolution. @returns {void} */
  function resetResolveCaches() {
    namespaceCache.clear();
    resolveCache.clear();
  }

  return {
    refKey,
    ownerOfResolved,
    rememberedDrift,
    withDrift,
    resolveRef,
    rememberedNamespace,
    resetResolveCaches,
    clear: resetResolveCaches,
  };
}
