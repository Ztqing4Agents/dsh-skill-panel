/**
 * The unified concurrency write lock shared by every write route.
 *
 * A write names its resource with a key. Two writes with one key never overlap, and at
 * most `maxConcurrent` writes run across the process; a second attempt is refused at
 * once with `E_INSTALL_BUSY` (429) instead of queued, because the browser already shows
 * a busy state and a queued write would act on a state the user no longer sees.
 */
/** Writes allowed at once across the process. */
export const MAX_CONCURRENT_WRITES = 2;

/**
 * Build the plain coded error this module throws (no imports: `lib/shared` depends only on
 * node built-ins; the route responder maps the code through its status tables).
 * @param {string} code - `E_BAD_QUERY` or `E_INSTALL_BUSY`.
 * @param {string} message - English developer note.
 * @param {number} status - HTTP status the responder will use.
 * @returns {Error} the coded error.
 */
function lockError(code, message, status) {
  return Object.assign(new Error(message), { code, status, detail: null });
}

/**
 * Build one write-lock table.
 * @param {{maxConcurrent?: number}} [options] - global concurrency cap.
 * @returns {{withWriteLock: (key: string, run: Function) => Promise<unknown>,
 *   isLocked: (key: string) => boolean, running: () => number}} the lock table.
 */
export function createWriteLock({ maxConcurrent = MAX_CONCURRENT_WRITES } = {}) {
  const limit = Number.isInteger(maxConcurrent) && maxConcurrent > 0 ? maxConcurrent : MAX_CONCURRENT_WRITES;
  const state = { locks: new Set(), running: 0 };

  /**
   * Run one write while holding its key lock and a global slot.
   * @param {string} key - non-empty lock identity.
   * @param {Function} run - the work to run while holding the slot.
   * @returns {Promise<unknown>} whatever `run` returns.
   * @throws {Error} `E_BAD_QUERY` (400) for a bad key/run,
   *   `E_INSTALL_BUSY` (429) when the key is already running or the global cap is reached.
   */
  async function withWriteLock(key, run) {
    if (typeof key !== 'string' || key === '') {
      throw lockError('E_BAD_QUERY', 'a write lock needs a non-empty key', 400);
    }
    if (typeof run !== 'function') {
      throw lockError('E_BAD_QUERY', 'a write lock needs something to run', 400);
    }
    if (state.locks.has(key)) {
      throw lockError('E_INSTALL_BUSY', 'this skill is already being installed', 429);
    }
    if (state.running >= limit) {
      throw lockError('E_INSTALL_BUSY', 'too many installs are running', 429);
    }
    state.locks.add(key);
    state.running += 1;
    try {
      return await run();
    } finally {
      state.locks.delete(key);
      state.running -= 1;
    }
  }

  return {
    withWriteLock,
    isLocked: (key) => state.locks.has(key),
    running: () => state.running,
  };
}
