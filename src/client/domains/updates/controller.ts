/**
 * The updates controller: the version-check queue, its in-flight map, the 5-minute TTL
 * gate and the atomic refresh round (`loading` → reload → stale drop → `checking` →
 * clear, with the 400 ms indicator floor).
 *
 * Method names avoid the retired identifiers (`checkStart` / `checkFinish` /
 * `versionsReplace` / `refreshStage`): the queue is `beginRound` / `endRound` / `checkOne`
 * / `checkAll` / `refresh`.
 */
import {
  checkPhaseOf,
  detectionTargets,
  identityOf,
  needsVersions,
  sourceKnown,
  targetOf,
  toGroups,
} from '../installed/model.ts';
import type { AppStore } from '../../app/runtime.ts';
import type { SkillCenterApi } from '../../shared/api.ts';
import type { Check, SkillRow } from '../../shared/types.ts';

/** One identity the controller is allowed to ask about. */
interface CheckTarget {
  key: string;
  source: string;
  owner: string;
  publisherId?: string;
  slug: string;
  installed?: string | null;
}

/** Collaborators of the updates controller. */
export interface UpdatesControllerDeps {
  store: AppStore;
  api: SkillCenterApi;
  now?: () => number;
}

/** One refresh round's outcome from the list reload. */
interface ReloadFailure {
  code: string;
  message: string;
}

/** How long the refresh indicator stays up, so a fast round does not flicker. */
export const MIN_INDICATOR_MS = 400;

/**
 * Run the body of one update check for one identity.
 * @param {SkillCenterApi} api - API client.
 * @param {CheckTarget} target - the identity plus the publisher's stable id when recorded.
 * @param {() => number} now - clock.
 * @returns {Promise<Check>} one check entry.
 */
async function askVersions(api: SkillCenterApi, target: CheckTarget, now = Date.now): Promise<Check> {
  try {
    const data = await api.marketVersions({
      source: target.source,
      owner: target.owner,
      // The publisher's stable id, when the record has one: it is what lets the host recognise
      // a renamed namespace on the first tier instead of waiting for a handle to come back.
      publisherId: target.publisherId,
      slug: target.slug,
    });
    const versions = Array.isArray(data?.versions) ? data.versions : [];
    const candidate = versions.length > 0 && typeof versions[0]?.version === 'string' ? versions[0].version : '';
    return {
      key: target.key,
      phase: candidate === '' ? 'failed' : 'ready',
      candidate: candidate === '' ? null : candidate,
      latest: typeof data?.latest === 'string' ? data.latest : null,
      versions,
      total: Number.isInteger(data?.total) ? data.total : versions.length,
      at: now(),
      reason: candidate === '' ? 'E_NO_VERSIONS' : null,
      // The handle this answer actually belongs to.
      resolvedOwner: typeof data?.resolvedOwner === 'string' && data.resolvedOwner !== ''
        ? data.resolvedOwner
        : target.owner,
    };
  } catch (error: unknown) {
    const code = typeof (error as { code?: unknown } | null)?.code === 'string' ? (error as { code: string }).code : '';
    return {
      key: target.key,
      phase: checkPhaseOf(code),
      at: now(),
      reason: code === '' ? 'E_UNKNOWN' : code,
    };
  }
}

/**
 * Create the updates controller.
 * @param {UpdatesControllerDeps} deps - `{store, api, now}`.
 * @returns {UpdatesController} the controller.
 */
export function createUpdatesController({ store, api, now = Date.now }: UpdatesControllerDeps) {
  /** Every identity's in-flight version request, keyed by identity. */
  const inFlight = new Map<string, Promise<void>>();
  /** The identity whose update is running, or null: a check for it is skipped. */
  let updatingKey: string | null = null;
  /** Generation token; bumped by dispose so a late answer is dropped. */
  let generation = 0;
  let disposed = false;

  /**
   * Ask one identity for its versions. Three guards: an in-flight request for this identity
   * is returned rather than repeated; an identity whose update is running is not asked; and
   * the verdict is written twice - `checking` before the request, the answer after it.
   * @param {CheckTarget} target - the identity, plus the version on screen.
   * @returns {Promise<void>} resolves when the answer landed.
   */
  function checkOne(target: CheckTarget): Promise<void> {
    if (disposed) return Promise.resolve();
    // A removed index source is never queried: the block shows "source removed" instead
    // of a red network error, and a manual "check again" lands the same verdict.
    const market = store.getSnapshot().market;
    if (!sourceKnown(target.source, market.sources, market.sourcesLoaded)) {
      store.actions.versionsPatch(target.key, {
        key: target.key,
        phase: 'removed',
        busy: false,
        at: now(),
        reason: 'E_SOURCE_GONE',
      });
      return Promise.resolve();
    }
    const running = inFlight.get(target.key);
    if (running !== undefined) return running;
    if (updatingKey !== null && updatingKey === target.key) return Promise.resolve();
    const installed = typeof target.installed === 'string' ? target.installed : null;
    const token = generation;
    store.actions.versionsPatch(target.key, { key: target.key, phase: 'checking', busy: true, installed });
    const check = askVersions(api, target, now)
      .then((entry) => {
        if (disposed || token !== generation) return;
        store.actions.versionsPatch(target.key, { ...entry, installed });
      })
      .finally(() => {
        if (inFlight.get(target.key) === check) inFlight.delete(target.key);
      });
    inFlight.set(target.key, check);
    return check;
  }

  /**
   * Check every checkable identity, one at a time, reporting the 1-based position before
   * each check.
   * @param {(current: number, total: number) => void} [report] - position and count.
   * @returns {Promise<void>} resolves when the last answer landed.
   */
  async function checkAll(report?: (current: number, total: number) => void): Promise<void> {
    if (disposed) return;
    const rows = toGroups(store.getSnapshot().payload).find((group) => group.key === 'installed')?.skills ?? [];
    const market = store.getSnapshot().market;
    const targets = detectionTargets(rows, {
      sources: market.sources,
      sourcesLoaded: market.sourcesLoaded,
    }).map((target) => {
      const row = rows.find((item: SkillRow) => identityOf(item?.upstream) === target.key);
      return { ...target, installed: typeof row?.version === 'string' ? row.version : null };
    });
    for (const [index, target] of targets.entries()) {
      if (disposed) return;
      report?.(index + 1, targets.length);
      await checkOne(target);
    }
  }

  /**
   * Ask about one row's identity when this session has no fresh answer.
   * @param {SkillRow} row - the row being opened or auto-checked.
   * @returns {void}
   */
  function ensure(row: SkillRow) {
    if (disposed) return;
    const upstream = row?.upstream ?? null;
    if (upstream === null || row?.symlink === true) return;
    if (typeof row?.version !== 'string' || row.version === '') return;
    const market = store.getSnapshot().market;
    if (!sourceKnown(upstream.sourceId, market.sources, market.sourcesLoaded)) return;
    const key = identityOf(upstream);
    if (!needsVersions(store.getSnapshot().checks[key], now())) return;
    void checkOne({ ...targetOf(upstream), installed: row.version });
  }

  /**
   * "Check again" on one row's version block: this identity only, bypassing the TTL gate.
   * @param {SkillRow} row - the row whose versions to re-ask.
   * @returns {void}
   */
  function recheck(row: SkillRow) {
    if (disposed) return;
    const upstream = row?.upstream ?? null;
    if (upstream === null) return;
    if (typeof row?.version !== 'string' || row.version === '') return;
    void checkOne({ ...targetOf(upstream), installed: row.version });
  }

  /**
   * Mark which identity has an update running, or clear it.
   * @param {string|null} identity - the identity, or null.
   * @returns {void}
   */
  function setUpdating(identity: string | null) {
    updatingKey = typeof identity === 'string' && identity !== '' ? identity : null;
  }

  /**
   * The refresh round's opening stage.
   * @returns {void}
   */
  function beginRound() {
    store.actions.progressSet({ phase: 'loading' });
  }

  /**
   * The refresh round's closing stage.
   * @returns {void}
   */
  function endRound() {
    store.actions.progressSet(null);
  }

  /**
   * One atomic refresh round: loading progress → reload → stale drop → checking walk →
   * clear progress → 400 ms floor. Single-row checks never write `refreshProgress`.
   * @param {{reload: () => Promise<{code: string, message: string}|null>}} options - the list reload.
   * @returns {Promise<void>} resolves when the whole round is over.
   */
  async function refresh({ reload }: { reload: () => Promise<ReloadFailure | null> }): Promise<void> {
    if (disposed) return;
    const token = generation;
    const startedAt = now();
    try {
      beginRound();
      const failed = await reload();
      if (disposed || token !== generation) return;
      // The list is the authority on which identities exist.
      if (failed === null) store.actions.dropStaleVersions();
      if (failed === null) {
        await checkAll((current, total) => {
          if (disposed || token !== generation) return;
          store.actions.progressSet({ phase: 'checking', current, total });
        });
      }
    } finally {
      if (!disposed && token === generation) {
        endRound();
        const elapsed = now() - startedAt;
        if (elapsed < MIN_INDICATOR_MS) {
          await new Promise((resolve) => setTimeout(resolve, MIN_INDICATOR_MS - elapsed));
        }
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    generation += 1;
    inFlight.clear();
    updatingKey = null;
  }

  return {
    ensure,
    recheck,
    checkOne,
    checkAll,
    setUpdating,
    beginRound,
    endRound,
    refresh,
    dispose,
  };
}

/** The updates controller's surface. */
export type UpdatesController = ReturnType<typeof createUpdatesController>;
