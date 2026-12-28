/**
 * The market controller: bootstrap, installed ledger, first page, append, inline detail,
 * install/update confirmations, the headless icon/title sync loop and manual refresh.
 * No React: the panel only draws what the store holds and calls these methods.
 */
import {
  MARKET_FALLBACK_SOURCES,
  MARKET_PAGE_SIZE,
  claimKeyOf,
  stableClaimKeyOf,
  ledgerRecordFor,
  mergeBatches,
  marketKeyOf,
  marketQueryKeyOf,
  pagedSources,
  reasonKeyOf,
  sourceLabelOf,
  updateFailText,
} from './model.ts';
import { iconBatch, iconSeeds, nameSeeds } from './model.ts';
import type { AppStore } from '../../app/runtime.ts';
import type { Coordinator } from '../../app/coordinator.ts';
import type { SkillCenterApi } from '../../shared/api.ts';
import type {
  MarketItem, MarketListPage, MarketListQuery, Translate, UpdateRunResult, UpdateStep,
} from '../../shared/types.ts';

/** Collaborators of the market controller. */
export interface MarketControllerDeps {
  store: AppStore;
  api: SkillCenterApi;
  t: Translate;
  coordinatorRef: { current: Coordinator | null };
  now?: () => number;
}

/** The error shape the route layer throws. */
interface MarketCodedError {
  code?: string;
  message?: string;
  data?: { from?: string; declaredName?: unknown; name?: unknown; path?: unknown; [key: string]: unknown } | null;
}

/** How close to the bottom the next page starts loading, in pixels. */
export const PREFETCH_PX = 200;

/**
 * The update failures after which the ledger is one answer old.
 */
const UPDATE_RELOAD_CODES = new Set([
  'E_UPDATE_LOST',
  'E_UPDATE_UNCONFIRMED',
  'E_STALE_PATH',
  'E_SYMLINK_READONLY',
  'E_NOT_WRITABLE',
  'E_NOT_FOUND',
]);

/**
 * Create the market controller.
 * @param {MarketControllerDeps} deps - `{store, api, t, coordinatorRef, now}`.
 * @returns {MarketController} the controller.
 */
export function createMarketController({ store, api, t, coordinatorRef, now = Date.now }: MarketControllerDeps) {
  let disposed = false;
  /** Which `bootstrap` answer is still wanted; an older one is dropped. */
  let bootToken = 0;
  /** Which page-one request owns the list; an answer from an older one is dropped. */
  let firstToken = 0;
  /** Whether an append request is in flight. */
  let appending = false;
  /** Whether a manual refresh is in flight. */
  let refreshInFlight = false;
  /** Whether an icon batch is in flight. */
  let iconsInFlight = false;
  let unsubscribe: (() => void) | null = null;

  /**
   * Read the scope list and one scope's category table, falling back to the built-in scopes.
   * @param {string} scope - the scope whose counts to read.
   * @returns {Promise<void>}
   */
  async function boot(scope?: string): Promise<void> {
    if (disposed) return;
    bootToken += 1;
    const token = bootToken;
    store.actions.marketBootLoading();
    try {
      const data = await api.marketBootstrap(scope);
      if (disposed || token !== bootToken) return;
      store.actions.marketBootReady(data);
    } catch {
      if (!disposed && token === bootToken) store.actions.marketBootFallback(MARKET_FALLBACK_SOURCES);
    }
  }

  /**
   * Read which market items are already installed here.
   * @returns {Promise<void>}
   */
  async function loadInstalled() {
    if (disposed) return;
    try {
      const data = await api.marketInstalled();
      if (disposed) return;
      store.actions.marketInstalledLoaded(data?.items ?? {}, data?.claims ?? {}, data?.claimsById ?? {});
    } catch {
      if (!disposed) store.actions.marketInstalledLoaded({}, {}, {});
    }
  }

  /**
   * Ask the selected source for one page.
   * @param {MarketListQuery} query - the query with the cursor.
   * @returns {Promise<MarketListPage>} the route's page.
   */
  async function fetchPage(query: MarketListQuery): Promise<MarketListPage> {
    const page = await api.marketList({
      source: query.source,
      sort: query.sort,
      category: query.category,
      keyword: query.keyword,
      cursor: query.cursor,
      limit: MARKET_PAGE_SIZE,
    });
    return page !== null && typeof page === 'object' ? page : { items: [], next: null };
  }

  /**
   * Fetch page one for the current query, replacing whatever is on screen.
   * @param {boolean} [reset] - true when the list is being replaced rather than refreshed.
   * @returns {Promise<void>}
   */
  async function loadFirst(reset = false) {
    if (disposed) return;
    firstToken += 1;
    const token = firstToken;
    const current = store.getSnapshot().market;
    const key = marketQueryKeyOf(current);
    store.actions.marketListLoading(reset === true);
    try {
      const page = await fetchPage({
        source: current.filters.source,
        sort: current.filters.sort,
        category: current.filters.category,
        keyword: current.keyword,
        cursor: undefined,
      });
      if (disposed || token !== firstToken) return;
      const items = Array.isArray(page.items) ? page.items : [];
      store.actions.marketPageAppended({
        key,
        pages: [{ sourceId: current.filters.source, page, items }],
        merged: mergeBatches([{ sourceId: current.filters.source, items }]),
      });
    } catch (error: unknown) {
      if (disposed || token !== firstToken) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketListFailed({ key, code: err.code ?? 'E_UNKNOWN', message: err.message ?? '' });
    }
  }

  /** Fetch the next page of the source that still has one. @returns {Promise<void>} */
  async function loadMore() {
    if (disposed) return;
    const current = store.getSnapshot().market;
    if (current.listStatus !== 'ready' || current.page.status === 'loading' || appending) return;
    const [source] = pagedSources(current);
    if (source === undefined) return;
    const key = marketQueryKeyOf(current);
    appending = true;
    store.actions.marketPageStart();
    try {
      const page = await fetchPage({
        source,
        sort: current.filters.sort,
        category: current.filters.category,
        keyword: current.keyword,
        cursor: current.cursors[source] ?? undefined,
      });
      if (disposed) return;
      const items = Array.isArray(page.items) ? page.items : [];
      store.actions.marketPageAppended({
        key,
        pages: [{ sourceId: source, page, items }],
        merged: mergeBatches([{ sourceId: source, items }], { existing: current.items }),
      });
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketPageFailed({ key, code: err.code ?? 'E_UNKNOWN', message: err.message ?? '' });
    } finally {
      appending = false;
    }
  }

  /**
   * Load one item's detail into the store.
   * @param {MarketItem} item - the market item.
   * @returns {Promise<void>}
   */
  async function loadDetail(item: MarketItem): Promise<void> {
    if (disposed) return;
    try {
      const data = await api.marketDetail({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: typeof item.version === 'string' ? item.version : undefined,
      });
      if (disposed) return;
      store.actions.marketDetailReady(data ?? null);
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketDetailFailed({ code: err.code ?? 'E_UNKNOWN', message: err.message ?? '' });
    }
  }

  /** Manual refresh: re-read the current first page and installed ledger. @returns {Promise<void>} */
  async function refresh() {
    if (disposed || refreshInFlight) return;
    refreshInFlight = true;
    try {
      await Promise.all([loadFirst(true), loadInstalled()]);
    } finally {
      refreshInFlight = false;
    }
  }

  /**
   * Ask before installing.
   * @param {MarketItem} item - the market item.
   * @returns {void}
   */
  function askInstall(item: MarketItem) {
    store.actions.marketInstallConfirm(marketKeyOf(item));
  }

  /**
   * Ask before overwriting.
   * @param {MarketItem} item - the market item.
   * @returns {void}
   */
  function askUpdate(item: MarketItem) {
    store.actions.marketInstallConfirm(marketKeyOf(item), 'update');
  }

  /**
   * Send the install request and fold the three outcomes back into the store.
   * @param {MarketItem} item - the market item.
   * @returns {Promise<void>}
   */
  async function confirmInstall(item: MarketItem): Promise<void> {
    const id = marketKeyOf(item);
    store.actions.marketInstallStart(id);
    try {
      const result = await api.marketInstall({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: typeof item.version === 'string' ? item.version : null,
      });
      if (disposed) return;
      store.actions.marketInstallOk(id, result ?? {});
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      const data = err.data ?? {};
      store.actions.marketInstallFail(id, t(reasonKeyOf(err.code), {
        source: sourceLabelOf(item.sourceId, t),
        name: typeof data.declaredName === 'string'
          ? data.declaredName
          : (typeof data.name === 'string' ? data.name : ''),
        path: typeof data.path === 'string' ? data.path : '',
        reason: err.message ?? '',
      }));
    }
  }

  /**
   * Overwrite the installed copy with the card's version, and fold the outcome back.
   * @param {MarketItem} item - the market item.
   * @param {(step: UpdateStep) => void} [onStep] - receives each real progress step.
   * @returns {Promise<UpdateRunResult>} the structured outcome the dialog renders.
   */
  async function confirmUpdate(item: MarketItem, onStep?: (step: UpdateStep) => void): Promise<UpdateRunResult> {
    const id = marketKeyOf(item);
    const target = typeof item.version === 'string' ? item.version : '';
    if (store.getSnapshot().market.installs[id]?.state === 'updating') {
      return { ok: false, code: 'E_INSTALL_BUSY', message: '', data: null, from: '', to: target };
    }
    const record = ledgerRecordFor(store.getSnapshot().market, item);
    const isClaimed = typeof record?.identity === 'string' && record.identity !== '';
    const claimKey = isClaimed ? claimKeyOf(item) : '';
    const stableClaimKey = isClaimed ? stableClaimKeyOf(item) : '';
    const fromIdentity = claimKey === '' ? '' : (record?.identity ?? '');
    const name = typeof record?.name === 'string' ? record.name : '';
    const dir = typeof record?.path === 'string' ? record.path : '';
    const skillFile = typeof record?.skillFile === 'string' ? record.skillFile : '';
    const from = typeof record?.version === 'string' ? record.version : '';
    store.actions.marketUpdateStart(id);
    const steps: UpdateStep[] = [];
    try {
      const result = await api.marketUpdateStream({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: target,
        name,
        path: skillFile,
      }, (step) => { steps.push(step); onStep?.(step); });
      if (disposed) {
        return { ok: true, version: target, from, to: target, name, path: dir, data: result ?? null, steps };
      }
      const applied = typeof result?.version === 'string' && result.version !== '' ? result.version : target;
      const appliedFrom = typeof result?.from === 'string' && result.from !== '' ? result.from : from;
      const outcome: UpdateRunResult = {
        ok: true,
        version: applied,
        from: appliedFrom,
        to: target,
        name,
        path: dir,
        data: result ?? null,
        steps,
      };
      // Order matters: the ledger write must land before `updateApplied`.
      store.actions.marketInstalledVersion(id, applied, 'updated', claimKey, stableClaimKey, outcome);
      coordinatorRef.current?.marketUpdated({ identity: id, name, path: dir, version: applied, fromIdentity });
      return outcome;
    } catch (error: unknown) {
      if (disposed) {
        return { ok: false, code: 'E_UNKNOWN', message: '', data: null, from, to: target, steps };
      }
      const err = (error ?? {}) as MarketCodedError;
      const code = typeof err.code === 'string' ? err.code : 'E_UNKNOWN';
      const failedFrom = typeof err.data?.from === 'string' && err.data.from !== '' ? err.data.from : from;
      const failure: UpdateRunResult = {
        ok: false,
        code,
        message: err.message ?? '',
        data: err.data ?? null,
        from: failedFrom,
        to: target,
        steps,
      };
      if (code === 'E_ALREADY_UP_TO_DATE') {
        const known = store.getSnapshot().checks?.[id] ?? null;
        store.actions.marketInstalledVersion(id, target, 'failed', claimKey, stableClaimKey, failure);
        store.actions.checkLanded([{
          key: id,
          phase: 'ready',
          candidate: target,
          latest: target,
          versions: known?.versions ?? [],
          total: known?.total ?? 0,
          at: now(),
          reason: null,
        }]);
        return failure;
      }
      const reason = updateFailText(code, t, {
        version: failedFrom,
        from: failedFrom,
        to: target,
        source: sourceLabelOf(item.sourceId, t),
        name,
        path: dir,
        reason: err.message ?? '',
      });
      store.actions.marketUpdateFail(id, reason, failure);
      if (UPDATE_RELOAD_CODES.has(code)) void loadInstalled();
      return failure;
    }
  }

  /**
   * One pass of the headless icon/title loop: seed inline answers first, otherwise ask for
   * one batch of missing icons. Silent by design.
   * @returns {Promise<void>}
   */
  async function syncIcons() {
    if (disposed || iconsInFlight) return;
    const snapshot = store.getSnapshot();
    const market = snapshot.market;
    const payload = snapshot.payload;
    const seeds = iconSeeds(market);
    const titles = nameSeeds(market);
    if (seeds !== null || titles !== null) {
      if (seeds !== null) store.actions.marketIconsSeeded(seeds);
      if (titles !== null) store.actions.marketNamesSeeded(titles);
      return;
    }
    const batch = iconBatch(payload, market);
    if (batch.length === 0) return;
    iconsInFlight = true;
    try {
      const data = await api.marketIcons({
        items: batch.map((entry) => ({
          source: entry.sourceId,
          owner: entry.owner,
          publisherId: entry.publisherId,
          slug: entry.slug,
        })),
      });
      if (disposed) return;
      const icons: Record<string, string | null> = {};
      for (const entry of batch) {
        const url = data?.icons?.[entry.key];
        icons[entry.key] = typeof url === 'string' && url !== '' ? url : null;
      }
      store.actions.marketIconsReady(icons);
      // One response, two maps: a missing title leaves the row on its own name.
      store.actions.marketNamesReady(data?.names ?? null);
    } catch {
      if (!disposed) store.actions.marketIconsAttempted(batch.map((entry) => entry.key));
    } finally {
      iconsInFlight = false;
    }
  }

  /** Subscribe the icon sync loop to store changes (the old headless IconSync component). @returns {void} */
  function attach() {
    if (unsubscribe !== null) return;
    unsubscribe = store.subscribe(() => { void syncIcons(); });
    void syncIcons();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    bootToken += 1;
    firstToken += 1;
    appending = false;
    refreshInFlight = false;
    iconsInFlight = false;
    if (unsubscribe !== null) {
      unsubscribe();
      unsubscribe = null;
    }
  }

  return {
    boot,
    loadInstalled,
    loadFirst,
    loadMore,
    loadDetail,
    refresh,
    askInstall,
    askUpdate,
    confirmInstall,
    confirmUpdate,
    syncIcons,
    attach,
    dispose,
  };
}

/** The market controller's surface. */
export type MarketController = ReturnType<typeof createMarketController>;
