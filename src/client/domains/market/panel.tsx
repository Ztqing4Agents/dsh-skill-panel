/**
 * The market tab: filters, grid, tail, inline detail and the install confirmation.
 *
 * The panel reads the market sub-state from the store and writes it back through the
 * store's actions; it owns no list state of its own, so leaving the tab and coming back
 * restores the same filters, the same loaded pages and the same scroll offset (design
 * ). Only two things need the DOM, and both live in effects: the scroll-offset
 * restore and the bottom prefetch listener.
 *
 * The market shows one source at a time (the source menu has no "all"), so a page is a
 * single request: no fan-out, no per-source settlement. A failed page is the whole page's
 * failure and gets the error state with a retry - while an empty list is not a failure,
 * it is an empty state.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, StateDot, IconWarningOutlineRegular } from '../../host-shell/primitives.ts';

import { cn } from '../../styles.ts';
import {
  emptyKindOf,
  ledgerRecordFor,
  visibleCategories,
  marketKeyOf,
  marketQueryKeyOf,
  sourceNameOf,
} from './model.ts';
import { MarketCard } from './card.tsx';
import { MarketConfirm, UpdateConfirm } from './confirm.tsx';
import { MarketDetail } from './detail.tsx';
import { MarketFilters } from './filters.tsx';
import { SourcesDialog } from './sources-dialog.tsx';
import { MarketChipsSkeleton, MarketSkeleton, MarketTailSkeleton } from '../../host-shell/discover-shell.tsx';
import { readMarketView, writeMarketView } from '../../shared/workspace.ts';
import { bindAppRuntime } from '../../app/runtime.ts';
import type { AppRuntime, AppStore } from '../../app/runtime.ts';
import type { SkillCenterApi } from '../../shared/api.ts';
import type { MarketFilterPatch } from './store.ts';
import type { MarketView } from '../../shared/workspace.ts';
import type { InstalledRecord, MarketItem, Translate } from '../../shared/types.ts';

/** Props of the market tab. */
export interface MarketPanelProps {
  store: AppStore;
  api: SkillCenterApi;
  t: Translate;
  onOpenInstalled?: (item: MarketItem, record: InstalledRecord | null | undefined) => void;
  runtime?: AppRuntime;
}

/** How close to the bottom the next page starts loading, in pixels. */
const PREFETCH_PX = 200;

/** The scroll container the page owns; the panel only reads and writes its offset. */
const SCROLL_BODY = '[data-skc-body]';

/** Writes land before the frame paints; a string render has no DOM to write to. */
const usePaintEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Render the market tab.
 * @param {{store: object, api: object, t: Function, onOpenInstalled?: Function}} props -
 *   page store, API client, translate and the cross-tab installed-detail handler.
 * @returns {import('react').ReactElement} the panel.
 */
export function MarketPanel({ store, api, t, onOpenInstalled, runtime }: MarketPanelProps) {
  const getSnapshot = useCallback(() => store.getSnapshot().market, [store]);
  const market = useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
  const controller = (runtime ?? bindAppRuntime({ store, api, t })).market;
  const rootRef = useRef<HTMLElement | null>(null);
  /** The last scroll offset the list itself showed; valid even after the DOM is swapped. */
  const lastScroll = useRef(0);
  const detailOpen = market.detail !== null;
  const [view, setView] = useState<MarketView>(() => {
    try {
      return readMarketView(typeof window === 'undefined' ? null : window.localStorage);
    } catch {
      return 'list';
    }
  });
  const [refreshing, setRefreshing] = useState(false);

  /**
   * The scroll container of the page, found from the panel's own box.
   * @returns {HTMLElement|null} the scrolling element, or null outside a browser.
   */
  const scrollBody = (): Element | null => (rootRef.current === null ? null : rootRef.current.closest(SCROLL_BODY));

  // Bootstrap, the installed ledger, the first page and the append loop belong to the
  // market controller; the effects below only tell it when to run.
  useEffect(() => {
    const current = store.getSnapshot().market;
    if (current.boot === 'idle') void controller.boot(current.filters.source);
    // A scope change needs that scope's own numbers: the chips row is the only thing that
    // waits for them, and the previous scope's figures are already off screen.
    else if (current.boot === 'ready' && current.bootScope !== current.filters.source) void controller.boot(current.filters.source);
    if (current.installedReady !== true) void controller.loadInstalled();
  }, [controller, store, market.boot, market.bootScope, market.filters.source]);

  useEffect(() => {
    const current = store.getSnapshot().market;
    if (current.pages > 0) return;
    if (current.listStatus === 'loading' || current.listStatus === 'error') return;
    void controller.loadFirst();
  }, [market.pages, market.listStatus, controller, store]);

  useEffect(() => {
    if (detailOpen) return;
    const saved = store.getSnapshot().market.scrollTop;
    lastScroll.current = saved;
    const body = scrollBody();
    if (body === null || saved <= 0) return;
    body.scrollTop = saved;
  }, [detailOpen, store]);

  // Upstreams answer short pages, so "the page did not fill the viewport" must not stop paging.
  useEffect(() => {
    if (detailOpen || market.page.status !== 'more') return;
    const body = scrollBody();
    if (body === null) return;
    if (body.scrollHeight - body.clientHeight > PREFETCH_PX) return;
    void controller.loadMore();
  }, [detailOpen, market.page.status, market.pages, controller, store]);

  useEffect(() => {
    if (detailOpen) return undefined;
    const root = rootRef.current;
    const body = scrollBody();
    if (body === null) return undefined;
    const onScroll = () => {
      lastScroll.current = body.scrollTop;
      const remaining = body.scrollHeight - body.scrollTop - body.clientHeight;
      if (remaining > PREFETCH_PX) return;
      void controller.loadMore();
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      body.removeEventListener('scroll', onScroll);
      // Writing the offset is the *unmount* case only (leaving the tab).
      if (root !== null && body.contains(root)) return;
      store.actions.marketSetScroll(lastScroll.current);
    };
  }, [detailOpen, controller, store]);

  /** Persist the chosen view under the independent key; storage errors keep it in memory. */
  const changeView = useCallback((next: MarketView) => {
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
    setRefreshing(true);
    try {
      await controller.refresh();
    } finally {
      setRefreshing(false);
    }
  }, [controller]);

  /** Open the installed detail for an installed/latest card, saving the list offset first. */
  const openInstalled = useCallback((item: MarketItem) => {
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
  const openDetail = useCallback((item: MarketItem) => {
    const body = scrollBody();
    const top = body === null ? 0 : body.scrollTop;
    lastScroll.current = top;
    store.actions.marketSetScroll(top);
    store.actions.marketDetailOpen(item);
    void controller.loadDetail(item);
  }, [controller, store]);

  /** Close the detail view; the effect above restores the scroll offset. @returns {void} */
  const closeDetail = useCallback(() => {
    store.actions.marketDetailClose();
  }, [store]);

  /** Ask before installing: the dialog holds the request back. @param {object} item - the market item. @returns {void} */
  const askInstall = useCallback((item: MarketItem) => controller.askInstall(item), [controller]);

  /** Send the install request and fold the three outcomes back into the store. */
  const confirmInstall = useCallback((item: MarketItem) => controller.confirmInstall(item), [controller]);

  /** Ask before overwriting: the update dialog holds the request back. */
  const askUpdate = useCallback((item: MarketItem) => controller.askUpdate(item), [controller]);

  /** Overwrite the installed copy with the card's version, and fold the outcome back. */
  const confirmUpdate = useCallback(
    (item: MarketItem, onStep?: (step: import('../../shared/types.ts').UpdateStep) => void) =>
      controller.confirmUpdate(item, onStep),
    [controller],
  );

  // A dialog also stands while its update is running: the host keeps the dialog open and
  // unclosable until the write settles, and keeps it open in its done/error state until
  // the user closes it.
  const confirmId = Object.keys(market.installs)
    .find((id) => {
      const seat = market.installs[id];
      if (seat?.state === 'confirm') return true;
      if (seat?.mode !== 'update') return false;
      return seat.state === 'updating' || seat.state === 'updated' || seat.state === 'failed';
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
  const confirmSource = confirmItem === null
    ? ''
    : sourceNameOf(
      confirmItem.sourceId,
      market.sources,
      (typeof confirmRecord?.ownerHandle === 'string' && confirmRecord.ownerHandle !== ''
        ? confirmRecord.ownerHandle
        : confirmItem.owner) ?? '',
      t,
    );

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
          onRetry={() => void controller.loadDetail(market.detail?.item ?? {})}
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
            onInput={(text: string) => store.actions.marketSetInput(text)}
            onCommit={(text: string) => store.actions.marketCommitKeyword(text)}
            onFilter={(patch: MarketFilterPatch) => store.actions.marketSetFilter(patch)}
            onOpenSources={() => { void controller.openSources(); }}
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
                    onClick={() => void controller.loadFirst()}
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
              <Button variant="outline" size="sm" onClick={() => void controller.loadFirst()}>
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
              {market.items.map((item: MarketItem) => (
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
              <Button variant="ghost" size="sm" onClick={() => void controller.loadMore()}>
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
      {confirmItem === null || confirmId === null ? null : confirmUpdateSeat ? (
        <UpdateConfirm
          key={confirmId}
          name={confirmItem.displayName || confirmItem.slug || ''}
          sourceId={confirmItem.sourceId}
          source={confirmSource}
          from={typeof confirmRecord?.version === 'string' ? confirmRecord.version : ''}
          to={typeof confirmItem.version === 'string' ? confirmItem.version : ''}
          fromOwner={typeof confirmRecord?.owner === 'string' ? confirmRecord.owner : ''}
          toOwner={typeof confirmItem.owner === 'string' ? confirmItem.owner : ''}
          t={t}
          onRun={(onStep) => confirmUpdate(confirmItem, onStep)}
          onClose={() => store.actions.marketInstallCancel(confirmId)}
        />
      ) : (
        <MarketConfirm
          item={confirmItem}
          market={market}
          detail={market.detail !== null && market.detail.id === confirmId ? market.detail : null}
          t={t}
          onCancel={() => store.actions.marketInstallCancel(confirmId)}
          onConfirm={(item: MarketItem) => void confirmInstall(item)}
        />
      )}
      <SourcesDialog
        open={market.sourcesUi.open}
        rows={market.sourcesUi.rows}
        builtins={market.sourcesUi.builtins}
        draft={market.sourcesUi.draft}
        busy={market.sourcesUi.busy}
        failure={market.sourcesUi.failure}
        limits={market.limits}
        t={t}
        onDraft={(text: string) => controller.editSourceDraft(text)}
        onSubmit={() => { void controller.addSource(); }}
        onRemove={(id: string) => { void controller.removeSource(id); }}
        onToggle={(id: string) => { void controller.toggleBuiltin(id); }}
        onClose={() => controller.closeSources()}
      />
    </section>
  );
}
