/**
 * A bounded least-recently-used cache.
 *
 * The market adapter keeps four in-memory caches (icons, drift resolutions, namespaces
 * and category counts) that today have no ceiling. An unbounded map keyed by
 * `source:owner:slug` is a slow memory leak on a long-lived host: every skill a user
 * ever hovered stays in memory for the life of the process. The ceiling is the
 * adapter's to choose; this module only enforces it.
 */

/** Used when a caller passes no usable ceiling. */
const DEFAULT_MAX_ENTRIES = 1000;

/**
 * Create a bounded LRU cache backed by a `Map`.
 *
 * `get` refreshes an entry's recency; `set` evicts the least recently used entries once
 * the cache would grow past `maxEntries`. `has` peeks without refreshing. The standard
 * `Map` insertion order is the recency order: a hit is re-inserted at the end, and the
 * first key is always the one evicted next.
 * @param {number} [maxEntries] - positive integer ceiling; anything else falls back to
 *   the default (1000).
 * @returns {{get: (key: any) => any, set: (key: any, value: any) => void, has: (key: any) => boolean,
 *   delete: (key: any) => boolean, clear: () => void, size: () => number}} the cache.
 */
export function createBoundedCache(maxEntries = DEFAULT_MAX_ENTRIES) {
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : DEFAULT_MAX_ENTRIES;
  const entries = new Map();
  return {
    /**
     * @param {any} key - entry key.
     * @returns {any} the value, or `undefined` when absent.
     */
    get(key) {
      if (!entries.has(key)) return undefined;
      const value = entries.get(key);
      // Re-insert at the end so the least recently used entry is always first.
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    /**
     * @param {any} key - entry key.
     * @param {any} value - value to store; `undefined` still counts as a stored value.
     * @returns {void}
     */
    set(key, value) {
      if (entries.has(key)) entries.delete(key);
      entries.set(key, value);
      while (entries.size > limit) {
        const oldest = entries.keys().next().value;
        entries.delete(oldest);
      }
    },
    /**
     * @param {any} key - entry key.
     * @returns {boolean} whether the key is present (does not refresh recency).
     */
    has(key) {
      return entries.has(key);
    },
    /**
     * @param {any} key - entry key.
     * @returns {boolean} whether an entry was removed.
     */
    delete(key) {
      return entries.delete(key);
    },
    /**
     * @returns {void}
     */
    clear() {
      entries.clear();
    },
    /**
     * @returns {number} how many entries are currently held.
     */
    size() {
      return entries.size;
    },
  };
}
