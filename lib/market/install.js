/**
 * The install pipeline: resolve, check, write, verify, land, record - and the same pipeline
 * for an update, which differs only in how it lands.
 *
 * The stages live in three modules so each half has one job and one dependency direction:
 *   - `install-fetch.js`  - read / describe / fetch / verify one package file;
 *   - `install-stage.js`  - working paths, metadata, enabled state, staging and read-back;
 *   - `install-swap.js`   - the landing rename/exchange, rollback and ledger append.
 * This module keeps the installer object, the shared write lock and the outer update check.
 */
import { isWithin } from '../names.js';
import { marketError } from './errors.js';
import { writeLockKeyOf } from './skill-dir.js';
import { createWriteLock, MAX_CONCURRENT_WRITES } from '../shared/write-lock.js';
import { installLocked, updateLocked } from './install-swap.js';

export { INSTALL_BUDGET_MS, FIRST_FILE } from './install-fetch.js';

/** The working-prefix constants live in `lib/shared/constants.js`; re-exported here for
 * callers that already import them from this module. */
export { TEMP_PREFIX, UPDATE_PREFIX, BACKUP_PREFIX } from '../shared/constants.js';

/** Installs allowed at once across the process. */
export const MAX_CONCURRENT_INSTALLS = MAX_CONCURRENT_WRITES;

/**
 * Build the installer for one skills root.
 *
 * Every write shares one lock table and one concurrency cap. An install holds the market
 * identity (`source:owner:slug`); an update holds the directory key (`local:<name>`,
 * `writeLockKeyOf`), the same slot a remove and an identity backfill take for that directory.
 * Two updates of one directory therefore queue instead of racing,
 * and the installed tab's add/remove writes join the same table through `withWriteLock`.
 * @param {{skillsRoot: string, io: object, sourceById: (id: string) => object|undefined,
 *   store: object, now?: () => number}} options - dependencies.
 * @returns {{install: Function, update: Function, withWriteLock: Function}} the installer.
 */
export function createInstaller(options) {
  const skillsRoot = typeof options.skillsRoot === 'string' ? options.skillsRoot : '';
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const lock = createWriteLock({ maxConcurrent: MAX_CONCURRENT_INSTALLS });
  const withWriteLock = lock.withWriteLock.bind(lock);

  /**
   * Run one market write while holding the identity derived from the item reference.
   * @param {{sourceId: string, owner: string, slug: string}} ref - item reference.
   * @param {Function} run - receives the resolved adapter.
   * @param {string} [key] - lock key; defaults to the market identity.
   * @returns {Promise<object>} whatever `run` returns.
   */
  async function withLock(ref, run, key = `${ref.sourceId}:${ref.owner}:${ref.slug}`) {
    const source = options.sourceById(ref.sourceId);
    if (source === undefined) {
      throw marketError('E_BAD_QUERY', `unknown source: ${ref.sourceId}`);
    }
    return withWriteLock(key, () => run(source));
  }

  return {
    /**
     * Take a write slot under a caller-chosen key.
     *
     * The local face names its writes `local:<name>`: that key cannot collide with a
     * market key (`<source>:<owner>:<slug>`), so an add and an install of the same
     * skill name are two slots on one table rather than two tables.
     * @param {string} key - non-empty lock identity.
     * @param {Function} run - the work to run while holding the slot.
     * @returns {Promise<unknown>} whatever `run` returns.
     * @throws {import('./errors.js').RouteError} `E_BAD_QUERY` for an empty key,
     *   `E_INSTALL_BUSY` when the key is already running or the global cap is reached.
     */
    withWriteLock,
    /**
     * Install one market item.
     * @param {{sourceId: string, owner: string, slug: string, version: string|null}} ref - item reference.
     * @returns {Promise<object>} the install result.
     * @throws {import('./errors.js').MarketError} on every failure path.
     */
    async install(ref) {
      return withLock(ref, (source) => installLocked({
        skillsRoot,
        io: options.io,
        store: options.store,
        now,
      }, { ...ref, source }));
    },
    /**
     * Overwrite-install one market item over the directory it already occupies.
     * @param {{sourceId: string, owner: string, slug: string, version: string, name: string}} ref -
     *   identity, target version and the existing directory name.
     * @param {string} target - the skill directory to replace; the route resolved it from
     *   a fresh scan, so a target outside the skills root is a programming error.
     * @param {{onProgress?: (step: string) => void}} [updateOptions] - optional stream callback.
     * @returns {Promise<object>} the update result, including `from`.
     * @throws {import('./errors.js').MarketError} on every failure path.
     */
    async update(ref, target, updateOptions = {}) {
      if (!isWithin(skillsRoot, target)) {
        throw marketError('E_NOT_MARKET_INSTALLED', 'the update target is not a skill directory this panel owns');
      }
      // The directory is the resource an update replaces, so it queues on the same
      // `local:<name>` key as remove / backfill rather than on the market identity.
      return withLock(ref, (source) => updateLocked({
        skillsRoot,
        io: options.io,
        store: options.store,
        now,
      }, { ...ref, source }, target, updateOptions?.onProgress), writeLockKeyOf(ref.name));
    },
  };
}
