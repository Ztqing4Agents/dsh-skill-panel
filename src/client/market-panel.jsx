/**
 * The market tab: filters, grid, tail, inline detail and the install confirmation.
 *
 * The panel reads the market sub-state from the store and writes it back through the
 * store's actions; it owns no list state of its own, so leaving the tab and coming back
 * restores the same filters, the same loaded pages and the same scroll offset (design
 * §6.1). Only two things need the DOM, and both live in effects: the scroll-offset
 * restore and the bottom prefetch listener.
 *
 * The market shows one source at a time (the source menu has no "all"), so a page is a
 * single request: no fan-out, no per-source settlement. A failed page is the whole page's
 * failure and gets the error state with a retry - while an empty list is not a failure,
 * it is an empty state.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, StateDot, IconWarningOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { cn } from './styles.js';
import {
  MARKET_FALLBACK_SOURCES,
  MARKET_PAGE_SIZE,
  claimKeyOf,
  stableClaimKeyOf,
  emptyKindOf,
  ledgerRecordFor,
  mergeBatches,
  visibleCategories,
  marketKeyOf,
  marketQueryKeyOf,
  pagedSources,
  reasonKeyOf,
  sourceLabelOf,
  updateFailKeyOf,
  updateFailText,
} from './market-model.js';
import { MarketCard } from './market-card.jsx';
import { MarketConfirm, UpdateConfirm } from './market-confirm.jsx';
import { MarketDetail } from './market-detail.jsx';
import { MarketFilters } from './market-filters.jsx';
import { MarketChipsSkeleton, MarketSkeleton, MarketTailSkeleton } from './market-skeleton.jsx';
import { readMarketView, writeMarketView } from './workspace.js';

/** How close to the bottom the next page starts loading, in pixels. */
const PREFETCH_PX = 200;

/** The scroll container the page owns; the panel only reads and writes its offset. */
const SCROLL_BODY = '[data-skc-body]';

/** Writes land before the frame paints; a string render has no DOM to write to. */
const usePaintEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The update failures after which the ledger is one answer old: three of them describe a
 * directory that no longer matches its record, and the other three are the routes saying "this
 * row moved". Reading the map again is cheaper than explaining a wrong "installed" badge.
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
 * Render the market tab.
 * @param {{store: object, api: object, t: Function, onOpenInstalled?: Function}} props -
 *   page store, API client, translate and the cross-tab installed-detail handler.
 * @returns {import('react').ReactElement} the panel.
 */
export function MarketPanel({ store, api, t, onOpenInstalled }) {
  const getSnapshot = useCallback(() => store.getSnapshot().market, [store]);
  const market = useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
  const rootRef = useRef(null);
  const appending = useRef(false);
  /** The last scroll offset the list itself showed; valid even after the DOM is swapped. */
  const lastScroll = useRef(0);
  const detailOpen = market.detail !== null;
  const [view, setView] = useState(() => {
    try {
      return readMarketView(typeof window === 'undefined' ? null : window.localStorage);
    } catch {
      return 'list';
    }
  });
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlight = useRef(false);

  /**
   * The scroll container of the page, found from the panel's own box.
   * @returns {HTMLElement|null} the scrolling element, or null outside a browser.
   */
  const scrollBody = () => (rootRef.current === null ? null : rootRef.current.closest(SCROLL_BODY));

  /** Which `bootstrap` answer is still wanted; an older one is dropped, not applied. */
  const bootToken = useRef(0);

  /** Which page-one request owns the list; an answer from an older one is dropped, not applied. */
  const firstToken = useRef(0);

  /**
   * Read the scope list and one scope's category table, falling back to the built-in
   * scopes. `bootScope` guards the race: a slow answer for the scope the user just left
   * must not overwrite the numbers of the scope they are looking at.
   * @param {string} scope - the scope whose counts to read.
   * @returns {Promise<void>}
   */
  const boot = useCallback(async (scope) => {
    bootToken.current += 1;
    const token = bootToken.current;
    store.actions.marketBootLoading();
    try {
      const data = await api.marketBootstrap(scope);
      if (token !== bootToken.current) return;
      store.actions.marketBootReady(data);
    } catch {
      // A failed bootstrap falls back to the static sources list so the chips row can
      // still draw.
      if (token === bootToken.current) store.actions.marketBootFallback(MARKET_FALLBACK_SOURCES);
    }
  }, [api, store]);

  /**
   * Read which market items are already installed here.
   *
   * All three tables travel together: `items` is the exact identity map, `claims` the host's
   * answer for cards whose namespace was renamed upstream, `claimsById` the same answer keyed
   * by the publisher's stable id (which survives the rename, and crosses sources). A failure
   * clears all three - a stale claim would offer an update whose record no longer matches.
   * @returns {Promise<void>}
   */
  const loadInstalled = useCallback(async () => {
    try {
      const data = await api.marketInstalled();
      store.actions.marketInstalledLoaded(data?.items ?? {}, data?.claims ?? {}, data?.claimsById ?? {});
    } catch {
      store.actions.marketInstalledLoaded({}, {}, {});
    }
  }, [api, store]);

  useEffect(() => {
    const current = store.getSnapshot().market;
    if (current.boot === 'idle') void boot(current.filters.source);
    // A scope change needs that scope's own numbers: the chips row is the only thing that
    // waits for them, and the previous scope's figures are already off screen.
    else if (current.boot === 'ready' && current.bootScope !== current.filters.source) void boot(current.filters.source);
    if (current.installedReady !== true) void loadInstalled();
  }, [boot, loadInstalled, store, market.boot, market.bootScope, market.filters.source]);

  /**
   * Ask the selected source for one page. The market shows one source at a time, so this
   * is a plain request: no fan-out, no per-source settlement, and a failure is the whole
   * page's failure rather than one strip among several.
   * @param {{sort: string, category: string|null, keyword: string, cursor: string|undefined}} query
   *   the query, with the cursor that source handed out last time.
   * @returns {Promise<object>} the route's page: `{items, next, total}`.
   */
  const fetchPage = useCallback(async (query) => {
    const page = await api.marketList({
      source: query.source,
      sort: query.sort,
      category: query.category,
      keyword: query.keyword,
      cursor: query.cursor,
      limit: MARKET_PAGE_SIZE,
    });
    return page !== null && typeof page === 'object' ? page : { items: [], next: null };
  }, [api]);

  /**
   * Fetch page one for the current query, replacing whatever is on screen.
   *
   * Two guards, because a first-page answer that arrives late is not this list's answer:
   *   - `firstToken` drops it when a newer page-one request has since been issued (a retry, or
   *     the same query asked twice);
   *   - `key` is the query the request went out for, captured here rather than read when the
   *     answer lands. The store refuses a landing whose key is no longer the current one, which
   *     is what keeps one search's results from being filed under the next search's snapshot
   *     (and from clearing its stale notice).
   * @returns {Promise<void>}
   */
  const loadFirst = useCallback(async (reset = false) => {
    firstToken.current += 1;
    const token = firstToken.current;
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
      if (token !== firstToken.current) return;
      const items = Array.isArray(page.items) ? page.items : [];
      store.actions.marketPageAppended({
        key,
        pages: [{ sourceId: current.filters.source, page, items }],
        merged: mergeBatches([{ sourceId: current.filters.source, items }]),
      });
    } catch (error) {
      if (token !== firstToken.current) return;
      store.actions.marketListFailed({ key, code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' });
    }
  }, [fetchPage, store]);

  /** Fetch the next page of every source that still has one. @returns {Promise<void>} */
  const loadMore = useCallback(async () => {
    const current = store.getSnapshot().market;
    if (current.listStatus !== 'ready' || current.page.status === 'loading' || appending.current) return;
    const [source] = pagedSources(current);
    if (source === undefined) return;
    const key = marketQueryKeyOf(current);
    appending.current = true;
    store.actions.marketPageStart();
    try {
      const page = await fetchPage({
        source,
        sort: current.filters.sort,
        category: current.filters.category,
        keyword: current.keyword,
        cursor: current.cursors[source] ?? undefined,
      });
      const items = Array.isArray(page.items) ? page.items : [];
      store.actions.marketPageAppended({
        key,
        pages: [{ sourceId: source, page, items }],
        merged: mergeBatches([{ sourceId: source, items }], { existing: current.items }),
      });
    } catch (error) {
      store.actions.marketPageFailed({ key, code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' });
    } finally {
      appending.current = false;
    }
  }, [fetchPage, store]);

  useEffect(() => {
    const current = store.getSnapshot().market;
    if (current.pages > 0) return;
    if (current.listStatus === 'loading' || current.listStatus === 'error') return;
    void loadFirst();
  }, [market.pages, market.listStatus, loadFirst, store]);

  useEffect(() => {
    if (detailOpen) return;
    const saved = store.getSnapshot().market.scrollTop;
    lastScroll.current = saved;
    const body = scrollBody();
    if (body === null || saved <= 0) return;
    body.scrollTop = saved;
  }, [detailOpen, store]);

  // Upstreams answer short pages (ClawHub returns fewer items than asked while its cursor
  // still advances), so "the page did not fill the viewport" must not stop paging: keep
  // asking while the cursor says there is more and there is nothing to scroll yet.
  useEffect(() => {
    if (detailOpen || market.page.status !== 'more') return;
    const body = scrollBody();
    if (body === null) return;
    if (body.scrollHeight - body.clientHeight > PREFETCH_PX) return;
    void loadMore();
  }, [detailOpen, market.page.status, market.pages, loadMore, store]);

  useEffect(() => {
    if (detailOpen) return undefined;
    const root = rootRef.current;
    const body = scrollBody();
    if (body === null) return undefined;
    const onScroll = () => {
      lastScroll.current = body.scrollTop;
      const remaining = body.scrollHeight - body.scrollTop - body.clientHeight;
      if (remaining > PREFETCH_PX) return;
      void loadMore();
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      body.removeEventListener('scroll', onScroll);
      // Writing the offset is the *unmount* case only (leaving the tab). While the panel
      // is still in the document this cleanup was caused by the detail view opening, and
      // the offset to keep is the one `openDetail` just read with the list still on
      // screen - re-reading `body.scrollTop` here would hand back 0, because the browser
      // has already clamped the replaced document's offset.
      if (root !== null && body.contains(root)) return;
      store.actions.marketSetScroll(lastScroll.current);
    };
  }, [detailOpen, loadMore, store]);

  /** Load one item's detail into the store. @param {object} item - the market item. @returns {Promise<void>} */
  const loadDetail = useCallback(async (item) => {
    try {
      const data = await api.marketDetail({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: typeof item.version === 'string' ? item.version : undefined,
      });
      store.actions.marketDetailReady(data ?? null);
    } catch (error) {
      store.actions.marketDetailFailed({ code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' });
    }
  }, [api, store]);

  /** Persist the chosen view under the independent key; storage errors keep it in memory. */
  const changeView = useCallback((next) => {
    let storage = null;
    try {
      storage = typeof window === 'undefined' ? null : window.localStorage;
    } catch {
      storage = null;
    }
    setView(writeMarketView(storage, next));
  }, []);

  /** Manual refresh: re-read the current first page and installed ledger without clearing the query. */
  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      await Promise.all([loadFirst(true), loadInstalled()]);
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [loadFirst, loadInstalled]);

  /** Open the installed detail for an installed/latest card, saving the list offset first. */
  const openInstalled = useCallback((item) => {
    const current = store.getSnapshot().market;
    if (current.detail === null) {
      const body = scrollBody();
      const top = body === null ? lastScroll.current : body.scrollTop;
      lastScroll.current = top;
      store.actions.marketSetScroll(top);
    }
    onOpenInstalled?.(item, ledgerRecordFor(current, item));
  }, [onOpenInstalled, store]);

  /** Open the inline detail view, remembering the list's scroll offset first. @param {object} item - the market item. @returns {void} */
  const openDetail = useCallback((item) => {
    const body = scrollBody();
    const top = body === null ? 0 : body.scrollTop;
    lastScroll.current = top;
    store.actions.marketSetScroll(top);
    store.actions.marketDetailOpen(item);
    void loadDetail(item);
  }, [loadDetail, store]);

  /** Close the detail view; the effect above restores the scroll offset. @returns {void} */
  const closeDetail = useCallback(() => {
    store.actions.marketDetailClose();
  }, [store]);

  /** Ask before installing: the dialog holds the request back. @param {object} item - the market item. @returns {void} */
  const askInstall = useCallback((item) => {
    store.actions.marketInstallConfirm(marketKeyOf(item));
  }, [store]);

  /** Send the install request and fold the three outcomes back into the store. @param {object} item - the market item. @returns {Promise<void>} */
  const confirmInstall = useCallback(async (item) => {
    const id = marketKeyOf(item);
    store.actions.marketInstallStart(id);
    try {
      const result = await api.marketInstall({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: typeof item.version === 'string' ? item.version : null,
      });
      store.actions.marketInstallOk(id, result ?? {});
    } catch (error) {
      const data = error?.data ?? {};
      store.actions.marketInstallFail(id, t(reasonKeyOf(error?.code), {
        source: sourceLabelOf(item.sourceId, t),
        name: data.declaredName ?? data.name ?? '',
        path: data.path ?? '',
        reason: error?.message ?? '',
      }));
    }
  }, [api, store, t]);

  /** Ask before overwriting: the update dialog holds the request back. @param {object} item - the market item. @returns {void} */
  const askUpdate = useCallback((item) => {
    store.actions.marketInstallConfirm(marketKeyOf(item), 'update');
  }, [store]);

  /**
   * Overwrite the installed copy with the card's version, and fold the outcome back.
   *
   * Every input comes from an authority rather than from a guess: the identity and the target
   * version from the card, the skill's name and the file to overwrite from the ledger
   * (`skillFile`, which the route then re-resolves before writing). The success path writes the
   * new version back into the ledger first - the card, the installed tab's row and the update
   * verdict all read it - and only then pushes the toast through `updateApplied`, which is also
   * what records the `checks` entry; skipping that would leave the installed tab's header
   * claiming an update is available for the version just installed.
   * @param {object} item - the market item.
   * @returns {Promise<void>} resolves when the outcome has been drawn.
   */
  const confirmUpdate = useCallback(async (item) => {
    const id = marketKeyOf(item);
    // The seat is written before the request, so a second click arriving in the same frame (the
    // dialog is still on screen) sees `updating` and sends nothing: one confirmation, one write.
    if (store.getSnapshot().market.installs[id]?.state === 'updating') return;
    // The record may come from the host's claims table, i.e. the namespace was renamed: its
    // `name`/`path`/`skillFile` (all host-built) are still the right ones, and its `identity` is
    // the key the installed tab's row answers to. The `owner` sent below is the **card's**, which
    // is the current handle - the installer derives its namespace and its lock key from it, and an
    // update addressed to the old handle would resolve to a 404.
    const record = ledgerRecordFor(store.getSnapshot().market, item);
    // A claimed record carries an `identity` (an exact one does not), and it may have come from
    // either claim table. Both keys are handed over; the reducer consumes the one that is
    // actually present, which keeps a claim from outliving its record in either table.
    const isClaimed = typeof record?.identity === 'string' && record.identity !== '';
    const claimKey = isClaimed ? claimKeyOf(item) : '';
    const stableClaimKey = isClaimed ? stableClaimKeyOf(item) : '';
    const fromIdentity = claimKey === '' ? '' : record.identity;
    const name = typeof record?.name === 'string' ? record.name : '';
    const dir = typeof record?.path === 'string' ? record.path : '';
    const skillFile = typeof record?.skillFile === 'string' ? record.skillFile : '';
    const target = typeof item.version === 'string' ? item.version : '';
    store.actions.marketUpdateStart(id);
    try {
      const result = await api.marketUpdate({
        source: item.sourceId,
        owner: item.owner,
        slug: item.slug,
        version: target,
        name,
        path: skillFile,
      });
      const applied = typeof result?.version === 'string' && result.version !== '' ? result.version : target;
      // Order matters: the ledger write must land before `updateApplied`, which matches payload
      // rows against the ledger's own record.
      store.actions.marketInstalledVersion(id, applied, 'installed', claimKey, stableClaimKey);
      store.actions.updateApplied({ identity: id, name, path: dir, version: applied, fromIdentity });
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'E_UNKNOWN';
      if (code === 'E_ALREADY_UP_TO_DATE') {
        // Not a failure: the route compared `row.version === version` and they are equal, which is
        // an authoritative answer for this identity. Writing that version into the ledger and
        // dropping the runtime seat turns the card into "up to date", and `checks` records the same
        // verdict - no toast, nothing touched on disk - because leaving it unrecorded would keep
        // the installed tab offering a version the disk already holds.
        const known = store.getSnapshot().checks?.[id] ?? null;
        // `claimKey` rides along even here: the route refused to write because the disk already
        // holds that version, and a claim left in place would keep the card reading an alias that
        // is now redundant with the exact key.
        store.actions.marketInstalledVersion(id, target, null, claimKey, stableClaimKey);
        store.actions.checkLanded([{
          key: id,
          phase: 'ready',
          candidate: target,
          latest: target,
          versions: known?.versions ?? [],
          total: known?.total ?? 0,
          at: Date.now(),
          reason: null,
        }]);
        return;
      }
      const from = typeof error?.data?.from === 'string'
        ? error.data.from
        : (typeof record?.version === 'string' ? record.version : '');
      store.actions.marketUpdateFail(id, updateFailText(code, t, {
        version: from,
        from,
        to: target,
        source: sourceLabelOf(item.sourceId, t),
        name,
        path: dir,
        reason: error?.message ?? '',
      }));
      if (UPDATE_RELOAD_CODES.has(code)) void loadInstalled();
    }
  }, [api, loadInstalled, store, t]);

  // A dialog also stands while its update is running: the host keeps the dialog open and
  // unclosable until the write settles.
  const confirmId = Object.keys(market.installs)
    .find((id) => {
      const seat = market.installs[id];
      if (seat?.state === 'confirm') return true;
      return seat?.state === 'updating' && seat?.mode === 'update';
    }) ?? null;
  const confirmItem = confirmId === null
    ? null
    : market.items.find((entry) => marketKeyOf(entry) === confirmId)
      ?? (market.detail !== null && market.detail.id === confirmId ? market.detail.item : null);
  // Which dialog the seat asked for; the ledger row supplies the versions and the directory the
  // update would replace, so the dialog states both sides instead of only the incoming one.
  const confirmUpdateSeat = confirmId !== null && market.installs[confirmId]?.mode === 'update';
  // The same lookup the request will do, so the dialog states the versions and the directory of
  // the record that will actually be replaced (a claim, when the namespace was renamed).
  const confirmRecord = confirmItem === null ? null : ledgerRecordFor(market, confirmItem);
  // What "this result set" means for the reader: the four query inputs, nothing else. Changing
  // one of them is a different list and starts at the first card; paging, loading and detail
  // round-trips leave `scrollTop` alone. The same key names the stale-result snapshots, so the
  // spelling lives in one function instead of two.
  const queryKey = marketQueryKeyOf(market);
  const shownQuery = useRef(queryKey);

  // Land the list at the top of its own account, in a paint effect: the reference market
  // (dsh-market `MarketSection.tsx`) does exactly this - instant, never smooth, so the move
  // is the frame's first state and not an animation - and it is what makes the landing point
  // independent of how long the answer turns out to be. Waiting for the browser's clamp gives
  // whatever the content height allows (measured: 0 on one path, 228 on another).
  usePaintEffect(() => {
    if (shownQuery.current === queryKey) return;
    shownQuery.current = queryKey;
    const body = scrollBody();
    if (body !== null) body.scrollTop = 0;
  }, [queryKey]);

  const emptyKind = emptyKindOf(market);
  const loadingFirst = market.listStatus === 'loading' && market.items.length === 0;
  // `page.status === 'loading'` covers two requests: page one (refresh, keyword) and the next
  // page (scroll). `pages` separates them - a page-one request starts at 0 - so only an append
  // draws the three placeholder cards and the "loading more" row. A page-one re-fetch over a
  // list still on screen used to grow the tail by a row (+206px) and snap back.
  const loadingTail = market.page.status === 'loading' && market.pages > 0 && market.items.length > 0;
  // A scope change re-reads the counts. While the chip row is already on screen it keeps the
  // numbers it has (one request old, replaced in place) instead of growing a second,
  // placeholder row underneath: that duplicate row moved the grid by 42px every time.
  const chipsRow = visibleCategories(market).visible;

  const emptyCopy = emptyKind === 'search'
    ? {
      title: t('market.emptySearchTitle', { keyword: market.keyword }),
      hint: t('market.emptySearchHint'),
      action: { label: t('market.clearSearch'), run: () => store.actions.marketCommitKeyword('') },
    }
    : emptyKind === 'category'
      ? {
        title: t('market.emptyCategoryTitle'),
        hint: null,
        action: { label: t('market.emptyCategoryAction'), run: () => store.actions.marketSetFilter({ category: null }) },
      }
      : { title: t('market.emptyTitle'), hint: null, action: null };

  return (
    <section
      className={cn('marketSection')}
      aria-label={t('market.sectionLabel')}
      aria-busy={market.listStatus === 'loading'}
      ref={rootRef}
    >
      {detailOpen ? (
        <MarketDetail
          detail={market.detail}
          market={market}
          t={t}
          onBack={closeDetail}
          onRetry={() => void loadDetail(market.detail?.item ?? {})}
          onInstall={askInstall}
          onUpdate={askUpdate}
          onOpenInstalled={openInstalled}
        />
      ) : (
        <Fragment>
          <MarketFilters
            market={market}
            t={t}
            view={view}
            onView={changeView}
            onRefresh={refresh}
            refreshing={refreshing || market.listStatus === 'loading'}
            onInput={(text) => store.actions.marketSetInput(text)}
            onCommit={(text) => store.actions.marketCommitKeyword(text)}
            onFilter={(patch) => store.actions.marketSetFilter(patch)}
          />
          {(market.categoriesLoading && !chipsRow) || (market.boot === 'loading' && market.sources.length === 0)
            ? <MarketChipsSkeleton />
            : null}
          {loadingFirst ? <MarketSkeleton label={t('market.loading')} view={view} /> : null}
          {/* The refresh failed but a previous answer for this query is still here: one line
              above the grid says so, and the grid below it is that older answer. Deliberately
              not the whole-page error state (nothing is missing that the reader can see), and
              deliberately not the tail's "load failed, tap to retry" row - that one means an
              append failed, which would be false here. */}
          {market.stale !== null ? (
            <div className={cn('failure')} data-skc-market-stale="">
              <IconWarningOutlineRegular className={cn('failureIcon')} />
              <div className={cn('failureBody')}>
                <div className={cn('failureHead')}>
                  {/* `status`, not `alert`: the grid below still holds the last answer, so
                      nothing is missing - this is "that answer is one query old". */}
                  <p className={cn('failureText')} role="status">{t('page.refreshError')}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn('failureRetry')}
                    onClick={() => void loadFirst()}
                  >
                    {t('market.retry')}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          {market.listStatus === 'error' ? (
            <div className={cn('marketFailure')}>
              <StateDot state="error" />
              <div className={cn('marketMain')}>
                <p className={cn('marketError')} role="alert">{t('market.errorTitle')}</p>
                <p className={cn('marketScope')}>{t('market.errorHint')}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void loadFirst()}>
                {t('market.retry')}
              </Button>
            </div>
          ) : null}
          {/* One live region for both: "more" while a next page is in flight, plain
              "loading" while page one replaces a visible list (the skeleton speaks for
              itself when there is no list). Exactly one at a time. */}
          {market.page.status === 'loading' && !loadingFirst ? (
            <span className={cn('progressAnnouncement')} role="status">
              {t(loadingTail ? 'market.loadingMore' : 'market.loading')}
            </span>
          ) : null}
          {market.items.length === 0 ? null : (
            <ul className={cn('marketGrid')} data-view={view} aria-busy={market.page.status === 'loading'}>
              {market.items.map((item) => (
                <MarketCard
                  key={marketKeyOf(item)}
                  item={item}
                  market={market}
                  t={t}
                  view={view}
                  onOpen={openDetail}
                  onInstall={askInstall}
                  onUpdate={askUpdate}
                  onOpenInstalled={openInstalled}
                />
              ))}
              {loadingTail ? <MarketTailSkeleton view={view} /> : null}
            </ul>
          )}
          {/* The "loading more" row belongs to the list, not to the toolbar: as a fourth
              toolbar child it narrowed the search box by 21px for the duration of every
              page load. The dot and the words are decoration - the sr-only `role="status"`
              above is what a screen reader hears, so this row is not announced twice. An
              append only: a page-one re-fetch keeps the list and adds nothing at the bottom. */}
          {loadingTail ? (
            <div className={cn('marketLoadMore')} aria-hidden="true">
              <StateDot state="ongoing" size={13} />
              <span>{t('market.loadingMore')}</span>
            </div>
          ) : null}
          {market.page.status === 'error' && market.items.length > 0 ? (
            <p className={cn('marketMore')}>
              <Button variant="ghost" size="sm" onClick={() => void loadMore()}>
                {t('market.moreFailed')}
              </Button>
            </p>
          ) : null}
          {market.page.status === 'done' && market.items.length > 0
            ? <p className={cn('marketMore', 'marketScope')}>{t('market.endOfList')}</p>
            : null}
          {emptyKind === null ? null : (
            <div className={cn('marketEmpty')}>
              <p className={cn('marketEmptyTitle')}>{emptyCopy.title}</p>
              {emptyCopy.hint === null ? null : <p className={cn('marketScope')}>{emptyCopy.hint}</p>}
              {emptyCopy.action === null ? null : (
                <Button variant="outline" size="sm" onClick={emptyCopy.action.run}>
                  {emptyCopy.action.label}
                </Button>
              )}
            </div>
          )}
        </Fragment>
      )}
      {confirmItem === null ? null : confirmUpdateSeat ? (
        <UpdateConfirm
          name={confirmItem.displayName || confirmItem.slug || ''}
          sourceId={confirmItem.sourceId}
          from={typeof confirmRecord?.version === 'string' ? confirmRecord.version : ''}
          to={typeof confirmItem.version === 'string' ? confirmItem.version : ''}
          target={typeof confirmRecord?.path === 'string' ? confirmRecord.path : ''}
          fromOwner={typeof confirmRecord?.owner === 'string' ? confirmRecord.owner : ''}
          toOwner={typeof confirmItem.owner === 'string' ? confirmItem.owner : ''}
          t={t}
          busy={market.installs[confirmId]?.state === 'updating'}
          onCancel={() => store.actions.marketInstallCancel(confirmId)}
          onConfirm={() => void confirmUpdate(confirmItem)}
        />
      ) : (
        <MarketConfirm
          item={confirmItem}
          market={market}
          detail={market.detail !== null && market.detail.id === confirmId ? market.detail : null}
          t={t}
          onCancel={() => store.actions.marketInstallCancel(confirmId)}
          onConfirm={(item) => void confirmInstall(item)}
        />
      )}
    </section>
  );
}
