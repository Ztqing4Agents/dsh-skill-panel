/**
 * The app runtime: the composed page store (three slice stores behind one snapshot) and
 * the `createAppRuntime()` / `bindAppRuntime()` factories.
 *
 * Nothing here is a module-level singleton: `createAppRuntime()` builds one isolated
 * runtime (stores, API client, three controllers, coordinator) and `dispose()` tears it
 * down in a fixed order. `bindAppRuntime({store, api, t})` caches one runtime per store in
 * a WeakMap, so a component rendered without an explicit `runtime` prop reuses the same
 * controllers instead of rebuilding tokens/timers on every render.
 */
import { SkillCenterApi } from '../shared/api.ts';
import { identityTranslate } from '../shared/translate.ts';
import { createInstalledStore, initialInstalledState } from '../domains/installed/store.ts';
import type { InstalledActions, InstalledState } from '../domains/installed/store.ts';
import { createMarketStore, initialMarket } from '../domains/market/store.ts';
import type { MarketActions, MarketState } from '../domains/market/store.ts';
import { appliedChecks, createUpdatesStore, initialUpdatesState } from '../domains/updates/store.ts';
import type { RefreshProgress, UpdatesActions } from '../domains/updates/store.ts';
import { identityOf } from '../domains/installed/model.ts';
import { createInstalledController } from '../domains/installed/controller.ts';
import { createMarketController } from '../domains/market/controller.ts';
import { createUpdatesController } from '../domains/updates/controller.ts';
import { createCoordinator } from './coordinator.ts';
import type { AppliedUpdate, Check, ListPayload, Notice, SkillContent, Translate } from '../shared/types.ts';

/** The composed page snapshot: installed fields plus the market/checks slices. */
export type AppState = InstalledState & {
  market: MarketState;
  checks: Record<string, Check>;
  refreshProgress: RefreshProgress | null;
};

/** What the installed/market update landing reports. */
export type { AppliedUpdate };

/** The composed action surface: 64 names (26 + 33 + 4 + 1). */
export type AppActions = InstalledActions & Omit<MarketActions, 'marketInstallOk'> & UpdatesActions & {
  marketInstallOk: (id: string, result: { name?: unknown; path?: unknown; version?: unknown } | null | undefined) => void;
  updateApplied: (applied: AppliedUpdate) => void;
};

/** The composed store the page reads and writes. */
export interface AppStore {
  getSnapshot: () => AppState;
  subscribe: (listener: () => void) => () => void;
  actions: AppActions;
}

/** Injectable collaborators for one runtime. */
export interface RuntimeOptions {
  api?: SkillCenterApi;
  t?: Translate;
  now?: () => number;
}

/** One runtime around a store. */
export interface AppRuntime {
  store: AppStore;
  api: SkillCenterApi;
  installed: ReturnType<typeof createInstalledController>;
  market: ReturnType<typeof createMarketController>;
  updates: ReturnType<typeof createUpdatesController>;
  coordinator: ReturnType<typeof createCoordinator>;
  dispose: () => void;
}

/** The argument of `bindAppRuntime`. */
export interface BindRuntimeInput {
  store: AppStore;
  api?: SkillCenterApi;
  t?: Translate;
  now?: () => number;
}

/**
 * Create the composed page store.
 * @returns {AppStore} the store.
 */
export function createStore(): AppStore {
  const listeners = new Set<() => void>();
  let seq = 0;
  let batchDepth = 0;
  let pendingEmit = false;
  let snapshot: AppState | null = null;

  const nextSeq = () => {
    seq += 1;
    return seq;
  };

  const installed = createInstalledStore({ nextSeq, onChange: () => onSliceChange() });
  const market = createMarketStore({ nextSeq, onChange: () => onSliceChange() });
  const updates = createUpdatesStore({ getPayload: () => installed.getState().payload, onChange: () => onSliceChange() });

  const build = (): AppState => ({
    ...installed.getState(),
    market: market.getState(),
    checks: updates.getState().checks,
    refreshProgress: updates.getState().refreshProgress,
  });

  const flush = () => {
    pendingEmit = false;
    snapshot = build();
    for (const listener of [...listeners]) listener();
  };

  const onSliceChange = () => {
    snapshot = null;
    if (batchDepth > 0) {
      pendingEmit = true;
      return;
    }
    flush();
  };

  const batch = <T>(run: () => T): T => {
    batchDepth += 1;
    try {
      return run();
    } finally {
      batchDepth -= 1;
      if (batchDepth === 0 && pendingEmit) flush();
    }
  };

  const actions: AppActions = {
    ...installed.actions,
    ...updates.actions,
    ...market.actions,
    /**
     * The skill is on disk: one atomic update writes the market seat/ledger/dirty flag and
     * the toast notice. The installed tab re-reads once when it becomes visible.
     * @param {string} id - the item's market key.
     * @param {{name?: unknown, path?: unknown, version?: unknown}|null|undefined} result - route payload.
     * @returns {void}
     */
    marketInstallOk: (id: string, result: { name?: unknown; path?: unknown; version?: unknown } | null | undefined) => {
      const name = typeof result?.name === 'string' ? result.name : '';
      const path = typeof result?.path === 'string' ? result.path : '';
      const noticeSeq = nextSeq();
      batch(() => {
        market.actions.marketInstallOk(id, result);
        installed.set({
          notice: { kind: 'install-ok', name, path, code: '', message: '', seq: noticeSeq },
        });
      });
    },
    /**
     * An update landed: the row's version becomes the version that was installed, and that
     * identity's verdict becomes "this is the latest" without another round trip. Both the
     * card's identity and a renamed namespace's claimed identity are written, in one update
     * with the payload row, the detail cache and the success notice.
     * @param {AppliedUpdate} applied - what the route reported, plus the claimed record's identity.
     * @returns {void}
     */
    updateApplied: (applied: AppliedUpdate) => {
      const identity = typeof applied?.identity === 'string' ? applied.identity : '';
      const name = typeof applied?.name === 'string' ? applied.name : '';
      const version = typeof applied?.version === 'string' && applied.version !== '' ? applied.version : null;
      const fromIdentity = typeof applied?.fromIdentity === 'string' ? applied.fromIdentity : '';
      if (identity === '' || version === null) return;
      const at = Date.now();
      const checks = appliedChecks(updates.getState().checks, applied, at);
      if (checks === null) return;
      const noticeSeq = nextSeq();
      batch(() => {
        updates.set({ checks });
        const patch: Partial<InstalledState> = {
          detailCache: {},
          notice: { kind: 'update-ok', name, path: applied?.path ?? '', version, code: '', message: '', seq: noticeSeq },
        };
        const payload = installed.getState().payload;
        if (payload !== null && payload !== undefined) {
          let changed = false;
          const groups = (Array.isArray(payload.groups) ? payload.groups : []).map((group) => ({
            ...group,
            skills: (Array.isArray(group.skills) ? group.skills : []).map((row) => {
              const rowIdentity = identityOf(row?.upstream);
              if (rowIdentity !== identity && rowIdentity !== fromIdentity) return row;
              if (name !== '' && row.name !== name) return row;
              if (row.version === version) return row;
              changed = true;
              return { ...row, version };
            }),
          }));
          if (changed) patch.payload = { ...payload, groups };
        }
        installed.set(patch);
      });
    },
  };

  return {
    getSnapshot: () => {
      if (snapshot === null) snapshot = build();
      return snapshot;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    actions,
  };
}

/**
 * Build one runtime around an existing store.
 * @param {AppStore} store - the composed store.
 * @param {RuntimeOptions} [options] - injectable collaborators.
 * @returns {AppRuntime} the runtime.
 */
function buildRuntime(store: AppStore, options: RuntimeOptions = {}): AppRuntime {
  const api = options.api ?? new SkillCenterApi();
  const t = options.t ?? identityTranslate;
  const now = options.now ?? Date.now;
  const coordinatorRef: { current: ReturnType<typeof createCoordinator> | null } = { current: null };
  const updates = createUpdatesController({ store, api, now });
  const installed = createInstalledController({ store, api, t, updates, coordinatorRef, now });
  const market = createMarketController({ store, api, t, coordinatorRef, now });
  const coordinator = createCoordinator({ store, installed, market, updates });
  coordinatorRef.current = coordinator;
  coordinator.attach();
  market.attach();
  let disposed = false;
  return {
    store,
    api,
    installed,
    market,
    updates,
    coordinator,
    dispose() {
      if (disposed) return;
      disposed = true;
      coordinator.dispose();
      installed.dispose();
      market.dispose();
      updates.dispose();
    },
  };
}

/**
 * Create one isolated app runtime: three slice stores behind one composed store, an API
 * client, three controllers and the coordinator.
 * @param {RuntimeOptions} [options] - injectable collaborators.
 * @returns {AppRuntime} the runtime.
 */
export function createAppRuntime(options: RuntimeOptions = {}): AppRuntime {
  const store = createStore();
  return buildRuntime(store, options);
}

/** One runtime per store, so a render without an explicit runtime prop keeps its controllers. */
const boundRuntimes = new WeakMap<AppStore, AppRuntime>();

/**
 * Bind (or reuse) the runtime of one store.
 * @param {BindRuntimeInput} input - the store and collaborators.
 * @returns {AppRuntime} the runtime.
 */
export function bindAppRuntime({ store, api, t, now }: BindRuntimeInput): AppRuntime {
  const existing = boundRuntimes.get(store);
  if (existing !== undefined) return existing;
  const runtime = buildRuntime(store, { api, t, now });
  boundRuntimes.set(store, runtime);
  return runtime;
}

export { initialInstalledState, initialMarket, initialUpdatesState };
export type { ListPayload, Notice, SkillContent };
