/**
 * The market controller: bootstrap, installed ledger, first page, append, inline detail,
 * install/update confirmations, the headless icon/title sync loop and manual refresh.
 * No React: the panel only draws what the store holds and calls these methods.
 */
import {
  MARKET_FALLBACK_SOURCES,
  MARKET_PAGE_SIZE,
  canHideBuiltin,
  claimKeyOf,
  conflictSourceNameOf,
  firstVisibleSourceId,
  stableClaimKeyOf,
  ledgerRecordFor,
  mergeBatches,
  marketKeyOf,
  marketQueryKeyOf,
  pagedSources,
  reasonKeyOf,
  sourceSelectable,
  sourceNameOf,
  updateFailText,
  visibleDescriptorsOf,
} from './model.ts';
import { iconBatch, iconSeeds, nameSeeds } from './model.ts';
import type { AppStore } from '../../app/runtime.ts';
import type { Coordinator } from '../../app/coordinator.ts';
import type { SkillCenterApi } from '../../shared/api.ts';
import type {
  MarketItem, MarketListPage, MarketListQuery, MarketSourceDescriptor,
  Translate, UpdateRunResult, UpdateStep,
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
  /** Whether the dynamic source list is being read. */
  let sourcesInFlight = false;
  let unsubscribe: (() => void) | null = null;

  /**
   * Read the scope list and one scope's category table, falling back to the built-in scopes.
   *
   * A `bootstrap` answer can name a source the menu no longer offers (a hidden built-in or
   * a removed custom source): once it lands, the selection moves to the first visible
   * source; the panel's own scope effect then boots that scope and reloads page one.
   * @param {string} [scope] - the scope whose counts to read.
   * @param {boolean} [redirected] - true on the one follow-up call the redirect makes.
   * @returns {Promise<void>}
   */
  async function boot(scope?: string, redirected = false): Promise<void> {
    if (disposed) return;
    bootToken += 1;
    const token = bootToken;
    store.actions.marketBootLoading();
    try {
      const data = await api.marketBootstrap(scope);
      if (disposed || token !== bootToken) return;
      const current = store.getSnapshot().market;
      const visible = Array.isArray(data?.sources) ? data.sources : [];
      store.actions.marketBootReady(data);
      if (!sourceSelectable(current.filters.source, visible)) {
        const wanted = typeof data?.source === 'string' ? data.source : '';
        const target = sourceSelectable(wanted, visible)
          ? wanted
          : firstVisibleSourceId(visible, firstVisibleSourceId(MARKET_FALLBACK_SOURCES));
        if (target !== current.filters.source) {
          store.actions.marketSetFilter({ source: target });
        }
      }
    } catch (error: unknown) {
      if (disposed || token !== bootToken) return;
      const code = (error as MarketCodedError | null)?.code ?? '';
      const current = store.getSnapshot().market;
      // A scope that no longer exists (a removed custom source) falls back to the first
      // visible source once; a second failure keeps the built-in fallback descriptors.
      if (code === 'E_BAD_QUERY' && !redirected) {
        const others = current.sources.filter((source) => source?.id !== current.filters.source);
        const target = firstVisibleSourceId(others, firstVisibleSourceId(MARKET_FALLBACK_SOURCES));
        if (current.filters.source !== target) {
          store.actions.marketSetFilter({ source: target });
          await boot(target, true);
          return;
        }
      }
      store.actions.marketBootFallback(MARKET_FALLBACK_SOURCES);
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
  async function fetchPage(query: MarketListQuery, options: { refresh?: boolean } = {}): Promise<MarketListPage> {
    const page = await api.marketList({
      source: query.source,
      sort: query.sort,
      category: query.category,
      keyword: query.keyword,
      cursor: query.cursor,
      limit: MARKET_PAGE_SIZE,
      refresh: options?.refresh === true,
    });
    return page !== null && typeof page === 'object' ? page : { items: [], next: null };
  }

  /**
   * Fetch page one for the current query, replacing whatever is on screen.
   * @param {boolean} [reset] - true when the list is being replaced rather than refreshed.
   * @returns {Promise<void>}
   */
  async function loadFirst(reset = false, options: { refresh?: boolean } = {}) {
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
      }, options);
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
      await Promise.all([loadFirst(true, { refresh: true }), loadInstalled()]);
    } finally {
      refreshInFlight = false;
    }
  }

  /**
   * Read the dynamic source list: the built-in three plus every custom source.
   * Failure leaves `sourcesLoaded` false (fail-open), so a missing list never makes a
   * registered source look removed.
   * @returns {Promise<void>}
   */
  async function loadSources(): Promise<void> {
    if (disposed || sourcesInFlight) return;
    if (store.getSnapshot().market.sourcesLoaded === true) return;
    sourcesInFlight = true;
    try {
      const data = await api.marketSources();
      if (disposed) return;
      const rows = Array.isArray(data?.sources) ? data.sources : [];
      const custom: MarketSourceDescriptor[] = rows.map((row) => ({
        id: row.id,
        label: row.label,
        url: row.url,
        custom: true,
        hasCategories: false,
        packageKind: 'files',
      }));
      // The descriptor list stays the built-in fallback plus the custom rows; only
      // `bootstrap` knows the authoritative visible list (hidden built-ins drop out there).
      store.actions.marketSourcesLoaded([...MARKET_FALLBACK_SOURCES, ...custom], data?.limits ?? null);
      store.actions.marketSourcesRows(rows, data?.limits ?? null, Array.isArray(data?.builtins) ? data.builtins : undefined);
    } catch {
      // Fail-open: the built-in scopes stay usable and no custom source is judged removed.
    } finally {
      sourcesInFlight = false;
    }
  }

  /** Open the index-source dialog and refresh its rows. @returns {Promise<void>} */
  async function openSources(): Promise<void> {
    if (disposed) return;
    store.actions.marketSourcesOpen();
    try {
      const data = await api.marketSources();
      if (disposed) return;
      store.actions.marketSourcesRows(
        Array.isArray(data?.sources) ? data.sources : [],
        data?.limits ?? null,
        Array.isArray(data?.builtins) ? data.builtins : undefined,
      );
    } catch {
      // Keep the rows the dialog already had.
    }
  }

  /** Close the index-source dialog (an in-flight request still lands). @returns {void} */
  function closeSources(): void {
    if (disposed) return;
    store.actions.marketSourcesClose();
  }

  /**
   * Edit the dialog draft (typing clears the inline failure).
   * @param {string} text - the input value.
   * @returns {void}
   */
  function editSourceDraft(text: string): void {
    if (disposed) return;
    store.actions.marketSourcesDraft(text);
  }

  /** Submit the draft: validate, add, and switch the market to the new source. @returns {Promise<void>} */
  async function addSource(): Promise<void> {
    if (disposed) return;
    const current = store.getSnapshot().market;
    if (current.sourcesUi.busy !== null) return;
    const draft = current.sourcesUi.draft.trim();
    if (draft === '') return;
    store.actions.marketSourcesBusy('add');
    try {
      const data = await api.marketSourceAdd({ url: draft });
      if (disposed) return;
      const row = data?.source;
      if (row === undefined || typeof row.id !== 'string') {
        store.actions.marketSourcesFail({ code: 'E_SOURCE_SAVE_FAILED' });
        return;
      }
      store.actions.marketSourcesAdded(row);
      await boot(row.id);
      await loadFirst(true);
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketSourcesFail({
        code: typeof err.code === 'string' ? err.code : 'E_SOURCE_SAVE_FAILED',
        params: { max: String(store.getSnapshot().market.limits.maxSources) },
      });
    } finally {
      if (!disposed) store.actions.marketSourcesBusy(null);
    }
  }

  /**
   * Remove one custom index source; if it was the current source, fall back to the first
   * remaining visible source and reload the discovery page.
   * @param {string} id - the source id.
   * @returns {Promise<void>}
   */
  async function removeSource(id: string): Promise<void> {
    if (disposed || typeof id !== 'string' || id === '') return;
    const current = store.getSnapshot().market;
    if (current.sourcesUi.busy !== null) return;
    const wasCurrent = current.filters.source === id;
    store.actions.marketSourcesBusy('remove');
    try {
      await api.marketSourceRemove(id);
      if (disposed) return;
      store.actions.marketSourcesRemoved(id);
      store.actions.checksDropSource(id);
      if (wasCurrent) {
        const next = firstVisibleSourceId(store.getSnapshot().market.sources);
        await boot(next);
        await loadFirst(true);
      }
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketSourcesFail({
        code: typeof err.code === 'string' ? err.code : 'E_SOURCE_SAVE_FAILED',
      });
    } finally {
      if (!disposed) store.actions.marketSourcesBusy(null);
    }
  }

  /**
   * Hide or show one built-in index source. Hiding the source currently being browsed
   * switches to the first remaining visible source and reloads the list; any other toggle
   * leaves the list alone. Closing the dialog does not cancel the request.
   * @param {string} id - the built-in source id (`skillhub` or `clawhub`).
   * @returns {Promise<void>}
   */
  async function toggleBuiltin(id: string): Promise<void> {
    if (disposed || typeof id !== 'string' || id === '') return;
    const current = store.getSnapshot().market;
    if (current.sourcesUi.busy !== null) return;
    const entry = current.sourcesUi.builtins.find((item) => item?.id === id);
    const hidden = entry?.hidden === true;
    if (!hidden && !canHideBuiltin(current.sourcesUi.builtins, current.sourcesUi.rows.length, id)) return;
    const wasCurrent = current.filters.source === id;
    store.actions.marketSourcesBusy('toggle');
    try {
      const data = await api.marketSourcePatch({ id, hidden: !hidden });
      if (disposed) return;
      const nextHidden = data?.hidden === true;
      const before = store.getSnapshot().market;
      const builtins = Array.isArray(data?.builtins)
        ? data.builtins
        : before.sourcesUi.builtins.map((item) => (item?.id === id ? { ...item, hidden: nextHidden } : item));
      const sources = visibleDescriptorsOf(before.sources, builtins);
      store.actions.marketSourcesToggled(id, nextHidden, builtins, sources);
      if (wasCurrent && nextHidden) {
        await boot(firstVisibleSourceId(sources));
        await loadFirst(true);
      }
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as MarketCodedError;
      store.actions.marketSourcesFail({
        code: typeof err.code === 'string' ? err.code : 'E_SOURCE_SAVE_FAILED',
      });
    } finally {
      if (!disposed) store.actions.marketSourcesBusy(null);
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
      const market = store.getSnapshot().market;
      const existing = (data.existing ?? null) as { sourceId?: unknown; ownerHandle?: unknown } | null;
      const occupied = err.code === 'E_ALREADY_INSTALLED'
        && existing !== null
        && (typeof existing.sourceId !== 'string' || existing.sourceId !== item.sourceId);
      const digestMismatch = err.code === 'E_PACKAGE_INVALID' && data.digestMismatch === true;
      const reason = occupied
        ? t('market.conflictOccupied', {
          source: conflictSourceNameOf(market.sources, existing, t),
        })
        : digestMismatch
          ? t('market.sources.errorJsonSha')
          : t(reasonKeyOf(err.code), {
            source: sourceNameOf(item.sourceId, market.sources, item.owner, t),
            name: typeof data.declaredName === 'string'
              ? data.declaredName
              : (typeof data.name === 'string' ? data.name : ''),
            path: typeof data.path === 'string' ? data.path : '',
            reason: err.message ?? '',
          });
      store.actions.marketInstallFail(id, reason);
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
        source: sourceNameOf(item.sourceId, store.getSnapshot().market.sources, item.owner, t),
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
    sourcesInFlight = false;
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
    loadSources,
    openSources,
    closeSources,
    editSourceDraft,
    addSource,
    removeSource,
    toggleBuiltin,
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
