/**
 * The updates slice: the per-identity version verdict cache and the refresh round's
 * progress. Its actions are the original store's `versionsPatch` / `dropStaleVersions` /
 * `progressSet` / `checkLanded`; the cross-slice `updateApplied` is assembled by the
 * composed store in `app/runtime.ts` because it also rewrites the installed payload.
 */
import { identityOf } from '../installed/model.ts';
import type { AppliedUpdate, Check, ListPayload, MarketVersion } from '../../shared/types.ts';

/** What the refresh round reports while it runs. */
export interface RefreshProgress {
  phase: 'loading' | 'checking';
  total: number;
  current: number;
  keys: string[];
}

/** The updates slice state. */
export interface UpdatesState {
  checks: Record<string, Check>;
  refreshProgress: RefreshProgress | null;
}

/** Collaborators the updates store takes from the composed store. */
export interface UpdatesDeps {
  getPayload: () => ListPayload | null;
  onChange?: () => void;
}

/** The progress patch accepted by `progressSet`. */
export interface ProgressPatch {
  phase?: string;
  total?: number;
  current?: number;
  keys?: string[];
}

/** A fresh updates-slice state. */
export function initialUpdatesState(): UpdatesState {
  return {
    // The update checks, one entry per upstream identity (`source:owner:slug`).
    checks: {},
    // What the refresh reports while its version round runs.
    refreshProgress: null,
  };
}

/**
 * Build the `checks` map one `updateApplied` lands at, writing both identities when the
 * update came from a card whose namespace had been renamed.
 * @param {Record<string, Check>} checks - the current checks map.
 * @param {AppliedUpdate} applied - `{identity, name, path?, version, fromIdentity?}`.
 * @param {number} at - epoch milliseconds for the landed verdicts.
 * @returns {Record<string, Check> | null} the new checks map, or null when the input is unusable.
 */
export function appliedChecks(checks: Record<string, Check>, applied: AppliedUpdate, at: number): Record<string, Check> | null {
  const identity = typeof applied?.identity === 'string' ? applied.identity : '';
  const version = typeof applied?.version === 'string' && applied.version !== '' ? applied.version : null;
  const fromIdentity = typeof applied?.fromIdentity === 'string' ? applied.fromIdentity : '';
  if (identity === '' || version === null) return null;
  /** The verdict one identity lands at: this version *is* the latest. */
  const landed = (key: string): Check => ({
    key,
    phase: 'ready',
    busy: false,
    candidate: version,
    latest: version,
    // The version this verdict answers for: `dropStaleVersions` keeps it only while the
    // row still carries the same installed version.
    installed: version,
    versions: checks[key]?.versions ?? [],
    total: checks[key]?.total ?? 0,
    at,
    reason: null,
  });
  const next = { ...checks, [identity]: landed(identity) };
  if (fromIdentity !== '' && fromIdentity !== identity) next[fromIdentity] = landed(fromIdentity);
  return next;
}

/**
 * Create one updates-slice store.
 * @param {UpdatesDeps} deps - installed payload reader and change hook.
 * @returns {{getState: () => UpdatesState, set: (patch: Partial<UpdatesState>) => void, actions: UpdatesActions}} the slice store.
 */
export function createUpdatesStore({ getPayload, onChange = () => {} }: UpdatesDeps) {
  let state: UpdatesState = initialUpdatesState();

  const set = (patch: Partial<UpdatesState>) => {
    state = { ...state, ...patch };
    onChange();
  };

  const actions = {
    /**
     * Write one identity's cached verdict (the host's `patchVersions`).
     * @param {string} key - the identity.
     * @param {Check | null} check - the verdict, or null to forget it.
     * @returns {void}
     */
    versionsPatch: (key: string, check: Check | null) => {
      if (typeof key !== 'string' || key === '') return;
      const checks = { ...state.checks };
      if (check === null) delete checks[key];
      else checks[key] = check;
      set({ checks });
    },

    /**
     * Forget every verdict of one source (the identity key prefix is `${sourceId}:`).
     * Called after an index source is removed so no stale "update available" survives.
     * @param {string} sourceId - the removed source id.
     * @returns {void}
     */
    checksDropSource: (sourceId: string) => {
      if (typeof sourceId !== 'string' || sourceId === '') return;
      const prefix = `${sourceId}:`;
      const checks: Record<string, Check> = {};
      let dropped = false;
      for (const [key, check] of Object.entries(state.checks ?? {}) as [string, Check][]) {
        if (key.startsWith(prefix)) {
          dropped = true;
          continue;
        }
        checks[key] = check;
      }
      if (dropped) set({ checks });
    },

    /**
     * Forget verdicts that no longer describe a row - the host's `dropStaleVersions`: an
     * identity that left the list, one that stopped being checkable, and one that answered
     * for another installed version.
     * @returns {void}
     */
    dropStaleVersions: () => {
      const checks: Record<string, Check> = state.checks ?? {};
      const payload = getPayload();
      const groups = Array.isArray(payload?.groups) ? payload.groups : [];
      const rows = groups.flatMap((group) => (Array.isArray(group?.skills) ? group.skills : []));
      const versions = new Map<string, string | null>();
      for (const row of rows) {
        const key = identityOf(row?.upstream);
        if (key === '') continue;
        versions.set(key, typeof row.version === 'string' && row.version !== '' ? row.version : null);
      }
      const keep: Record<string, Check> = {};
      let dropped = false;
      for (const [key, check] of Object.entries(checks) as [string, Check][]) {
        const version = versions.get(key);
        const alive = version !== undefined && version !== null;
        // A check still in flight is kept (it will answer for the version on screen), and so
        // is one whose answer never recorded a version: unknown is not stale.
        const stale = check?.phase === 'checking' || check?.installed == null || version == null
          ? false
          : check.installed !== version;
        if (alive && !stale) keep[key] = check;
        else dropped = true;
      }
      if (dropped) set({ checks: keep });
    },

    /**
     * The refresh round's stage - the **only** writer of `refreshProgress`.
     * @param {ProgressPatch|null} progress - the stage, or null to clear it.
     * @returns {void}
     */
    progressSet: (progress: ProgressPatch | null) => {
      if (progress === null || progress === undefined) {
        if (state.refreshProgress === null) return;
        set({ refreshProgress: null });
        return;
      }
      const phase = progress.phase === 'checking' ? 'checking' : 'loading';
      set({
        refreshProgress: {
          phase,
          total: typeof progress.total === 'number' && Number.isInteger(progress.total) ? progress.total : 0,
          current: typeof progress.current === 'number' && Number.isInteger(progress.current) ? progress.current : 0,
          keys: Array.isArray(progress.keys) ? progress.keys : [],
        },
      });
    },
    /**
     * Answers landed. Merged by identity, never by "who is open".
     * @param {Check[]} entries - one entry per identity.
     * @returns {void}
     */
    checkLanded: (entries: Check[]) => {
      const list = Array.isArray(entries) ? entries : [];
      const checks = { ...state.checks };
      let touched = false;
      for (const entry of list) {
        const key = typeof entry?.key === 'string' ? entry.key : '';
        if (key === '') continue;
        const next: Check = {
          key,
          phase: 'failed',
          busy: false,
          candidate: null,
          latest: null,
          total: 0,
          at: checks[key]?.at ?? null,
          reason: null,
        };
        Object.assign(next, entry);
        next.key = key;
        // The readers drop unusable rows themselves, so the cache stores the list as the
        // route reported it.
        next.versions = Array.isArray(next.versions) ? next.versions as MarketVersion[] : [];
        checks[key] = next;
        touched = true;
      }
      if (!touched) return;
      const progress = state.refreshProgress;
      if (progress === null) {
        set({ checks });
        return;
      }
      // Settled means "this round no longer waits for it": a `skipped` row and a failed one
      // count just like an answer.
      const landed = new Set(list.map((entry) => entry?.key).filter((key) => typeof key === 'string'));
      const keys = progress.keys.filter((key) => !landed.has(key));
      set({ checks, refreshProgress: { ...progress, keys, current: progress.total - keys.length } });
    },
  };

  return {
    getState: () => state,
    set,
    actions,
  };
}

/** The updates slice's action surface. */
export type UpdatesActions = ReturnType<typeof createUpdatesStore>['actions'];
