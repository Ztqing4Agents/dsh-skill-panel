/**
 * The market slice store: boot descriptors, filters, the merged list, its cursors,
 * snapshots, the inline detail view, the per-item install seats and the icon/title caches.
 *
 * `createMarketStore` returns a plain slice store; the composed page store in
 * `app/runtime.ts` owns the toast notice that `marketInstallOk` also writes, so the
 * market action here only touches the market sub-state.
 */
import {
  MARKET_DEFAULT_BUILTINS, MARKET_DEFAULT_SOURCE, firstVisibleSourceId, marketKeyOf, marketQueryKeyOf,
} from './model.ts';
import type {
  InstallSeat, InstalledRecord, MarketBuiltinEntry, MarketCategory, MarketDetail, MarketDetailData,
  MarketItem, MarketSourceDescriptor, MarketSourceEntry, UpdateRunResult,
} from '../../shared/types.ts';

export type { MarketCategory, MarketSourceDescriptor } from '../../shared/types.ts';

/** The market slice's active query filters. */
export interface MarketFilters {
  source: string;
  category: string | null;
  sort: string;
}

/** The list's page status. */
export interface MarketPageState {
  status: string;
  code: string | null;
  message: string | null;
}

/** One remembered query result (the stale-result fallback). */
export interface MarketSnapshot {
  items: MarketItem[];
  pages: number;
  cursors: Record<string, string | null>;
  exhausted: Record<string, boolean>;
}

/** The market slice state. */
export interface MarketState {
  boot: string;
  sources: MarketSourceDescriptor[];
  categories: MarketCategory[];
  categoriesOk: boolean;
  total: number | null;
  countsOk: boolean;
  locale: string;
  filters: MarketFilters;
  bootScope: string;
  categoriesLoading: boolean;
  keyword: string;
  input: string;
  items: MarketItem[];
  pages: number;
  cursors: Record<string, string | null>;
  exhausted: Record<string, boolean>;
  page: MarketPageState;
  listStatus: string;
  snapshots: Record<string, MarketSnapshot>;
  stale: { code: string | null; message: string | null } | null;
  detail: MarketDetail | null;
  installed: Record<string, InstalledRecord>;
  claims: Record<string, InstalledRecord>;
  claimsById: Record<string, InstalledRecord>;
  installedReady: boolean;
  installs: Record<string, InstallSeat>;
  icons: Record<string, string>;
  iconsTried: Record<string, boolean>;
  names: Record<string, string>;
  installedDirty: boolean;
  scrollTop: number;
  /** Whether the dynamic source list (bootstrap or GET market/sources) has been read. */
  sourcesLoaded: boolean;
  /** The index-source dialog state. */
  sourcesUi: MarketSourcesUi;
  /** Server-side limits of the index-source dialog. */
  limits: { maxSources: number; maxUrl: number };
}

/** The failure shown inside the index-source dialog. */
export interface MarketSourcesFailure {
  code: string;
  params?: Record<string, string>;
}

/** Which index-source action is in flight, or null when the dialog is idle. */
export type MarketSourcesBusy = 'add' | 'remove' | 'toggle' | null;

/** The index-source dialog state. */
export interface MarketSourcesUi {
  open: boolean;
  draft: string;
  busy: MarketSourcesBusy;
  failure: MarketSourcesFailure | null;
  rows: MarketSourceEntry[];
  builtins: MarketBuiltinEntry[];
}

/** Collaborators the market store takes from the composed store. */
export interface MarketDeps {
  nextSeq: () => number;
  onChange?: () => void;
}

/** A partial filter patch accepted by `marketSetFilter`. */
export interface MarketFilterPatch {
  source?: string;
  category?: string | null;
  sort?: string;
}

/** One source page of a list answer. */
export interface MarketPageEntry {
  sourceId: string;
  page: { next?: string | null; total?: number | null };
  items?: MarketItem[];
}

/** The list answer `marketPageAppended` folds in. */
export interface MarketPageResult {
  key?: string;
  pages?: MarketPageEntry[];
  merged?: MarketItem[];
}

/** A failed list/page request. */
export interface MarketListError {
  key?: string;
  code?: string | null;
  message?: string | null;
}

/** The `bootstrap` payload. */
export interface MarketBootData {
  source?: string;
  sources?: MarketSourceDescriptor[];
  categories?: MarketCategory[];
  categoriesOk?: boolean;
  total?: number | null;
  countsOk?: boolean;
}

/** How many query results are kept for the "refresh failed, here is what you had" path. */
const MARKET_SNAPSHOT_LIMIT = 8;

/** The market sub-state: boot, filters, the merged list, its cursors, the detail view. */
export function initialMarket(): MarketState {
  return {
    boot: 'idle',
    sources: [],
    categories: [],
    categoriesOk: true,
    total: null,
    countsOk: true,
    // The shell's active locale id: components never see `ctx`, and the category table has
    // two columns (`name` / `nameEn`). `apply` writes it and follows `ctx.locale`; '' reads
    // the column the site does.
    locale: '',
    filters: { source: MARKET_DEFAULT_SOURCE, category: null, sort: 'recommended' },
    // The scope the current `categories` + counts belong to, and whether a scope change is
    // waiting for its numbers: only the chips row goes to skeleton, the cards stay put.
    bootScope: '',
    categoriesLoading: false,
    keyword: '',
    input: '',
    items: [],
    pages: 0,
    cursors: {},
    exhausted: {},
    page: { status: 'idle', code: null, message: null },
    listStatus: 'idle',
    // Per query (`marketQueryKeyOf`): the list as it last loaded, so a failed refresh can put
    // it back on screen under a "these are the previous results" line.
    snapshots: {},
    // Non-null while what is on screen came from `snapshots` rather than from the last answer.
    stale: null,
    detail: null,
    installed: {},
    // The host's judgement for cards whose namespace - not whose skill - was renamed upstream.
    claims: {},
    // The same judgement one field further out: `${publisherId}:${slug}` (`stableClaimKeyOf`).
    claimsById: {},
    installedReady: false,
    installs: {},
    icons: {},
    iconsTried: {},
    names: {},
    installedDirty: false,
    scrollTop: 0,
    sourcesLoaded: false,
    sourcesUi: {
      open: false,
      draft: '',
      busy: null,
      failure: null,
      rows: [],
      builtins: MARKET_DEFAULT_BUILTINS.map((entry) => ({ ...entry })),
    },
    limits: { maxSources: 20, maxUrl: 512 },
  };
}

/**
 * Drop the paging cursors so the next effect run fetches page one again.
 * @param {MarketState} market - current market state.
 * @returns {Partial<MarketState>} the pagination patch.
 */
function clearedPaging(market: MarketState): Partial<MarketState> {
  return {
    pages: 0,
    cursors: {},
    exhausted: {},
    page: { status: 'idle', code: null, message: null },
    listStatus: market.items.length > 0 ? 'ready' : 'idle',
    // A new query is not the stale one.
    stale: null,
  };
}

/**
 * Put one query's result into the snapshot map, newest last, oldest dropped past the cap.
 * @param {Record<string, MarketSnapshot>} snapshots - the current map.
 * @param {string} key - `marketQueryKeyOf` product.
 * @param {MarketSnapshot} entry - `{items, pages, cursors, exhausted}` as it now stands.
 * @returns {Record<string, MarketSnapshot>} the new map.
 */
function withSnapshot(snapshots: Record<string, MarketSnapshot>, key: string, entry: MarketSnapshot): Record<string, MarketSnapshot> {
  const next = { ...snapshots };
  delete next[key];
  next[key] = entry;
  const keys = Object.keys(next);
  for (const stale of keys.slice(0, Math.max(0, keys.length - MARKET_SNAPSHOT_LIMIT))) delete next[stale];
  return next;
}

/**
 * Whether a card's seat is already writing: `installing` or `updating`.
 * @param {Record<string, InstallSeat>} installs - the market sub-state's per-item runtime seats.
 * @param {string} id - the item's market key.
 * @returns {boolean} true when the caller must do nothing.
 */
function seatIsBusy(installs: Record<string, InstallSeat>, id: string) {
  const current = installs?.[id]?.state;
  return current === 'installing' || current === 'updating';
}

/**
 * Create one market-slice store.
 * @param {MarketDeps} deps - sequence source and change hook.
 * @returns {{getState: () => MarketState, set: (patch: Partial<MarketState>) => void, actions: MarketActions}} the slice store.
 */
export function createMarketStore({ nextSeq, onChange = () => {} }: MarketDeps) {
  let state: MarketState = initialMarket();

  const set = (patch: Partial<MarketState>) => {
    state = { ...state, ...patch };
    onChange();
  };
  const setMarket = (patch: Partial<MarketState>) => {
    set({ ...patch });
  };
  const setInstall = (id: string, entry: InstallSeat | null) => {
    const installs = { ...state.installs };
    if (entry === null) delete installs[id];
    else installs[id] = entry;
    setMarket({ installs });
  };

  const actions = {
    /**
     * `bootstrap` is in flight. A first visit has nothing to draw yet; a scope change keeps
     * the cards on screen and only puts the chips row into its skeleton.
     * @returns {void}
     */
    marketBootLoading: () => {
      const known = state.boot === 'ready';
      setMarket({
        boot: known ? 'ready' : 'loading',
        ...(known ? { categoriesLoading: true } : {}),
      });
    },
    /**
     * `bootstrap` answered.
     * @param {MarketBootData | null | undefined} data - route payload.
     * @returns {void}
     */
    marketBootReady: (data: MarketBootData | null | undefined) => {
      setMarket({
        boot: 'ready',
        sources: Array.isArray(data?.sources) ? data.sources : [],
        sourcesLoaded: true,
        categories: Array.isArray(data?.categories) ? data.categories : [],
        categoriesOk: data?.categoriesOk !== false,
        total: typeof data?.total === 'number' && Number.isFinite(data.total) ? data.total : null,
        countsOk: data?.countsOk !== false,
        bootScope: typeof data?.source === 'string' ? data.source : '',
        categoriesLoading: false,
      });
    },
    /**
     * `bootstrap` failed. Not an error state: the list still works with the fallback sources.
     * @param {MarketSourceDescriptor[]} sources - descriptors to fall back to.
     * @returns {void}
     */
    marketBootFallback: (sources: readonly MarketSourceDescriptor[] | null | undefined) => {
      setMarket({
        boot: 'ready',
        categoriesLoading: false,
        sources: Array.isArray(sources) ? [...sources] : [],
        categories: [],
        categoriesOk: false,
        total: null,
        countsOk: false,
      });
    },
    /**
     * The shell's active locale changed (or was read for the first time).
     * @param {string} id - the active locale id; anything else is treated as unknown.
     * @returns {void}
     */
    marketLocale: (id: unknown) => {
      const locale = typeof id === 'string' ? id : '';
      if (state.locale === locale) return;
      setMarket({ locale });
    },
    /**
     * The search box's current text, before any debounce is decided.
     * @param {string} text - raw input value.
     * @returns {void}
     */
    marketSetInput: (text: unknown) => {
      setMarket({ input: typeof text === 'string' ? text : '' });
    },
    /**
     * Commit a keyword: it becomes the query, and paging restarts.
     * @param {string} text - the keyword to send.
     * @returns {void}
     */
    marketCommitKeyword: (text: unknown) => {
      const keyword = typeof text === 'string' ? text : '';
      setMarket({ keyword, input: keyword, ...clearedPaging(state) });
    },
    /**
     * Narrow the query by source, category or sort. Paging restarts and an open detail view
     * closes, but the cards stay on screen until the answer arrives.
     * @param {MarketFilterPatch|null} patch - the filters to change.
     * @returns {void}
     */
    marketSetFilter: (patch: MarketFilterPatch | null) => {
      if (patch === null || typeof patch !== 'object') return;
      const filters = { ...state.filters };
      let changed = false;
      if ('source' in patch && patch.source !== undefined && patch.source !== filters.source) {
        filters.source = patch.source;
        // A new source is a new filter world: categories belong to the old source, and a
        // source without categories only offers the default order.
        filters.category = null;
        const descriptor = state.sources.find((source) => source?.id === filters.source);
        if (descriptor !== undefined && descriptor.hasCategories === false) filters.sort = 'recommended';
        changed = true;
      }
      if ('category' in patch && patch.category !== undefined && patch.category !== filters.category) {
        filters.category = patch.category;
        changed = true;
      }
      if ('sort' in patch && patch.sort !== undefined && patch.sort !== filters.sort) {
        filters.sort = patch.sort;
        changed = true;
      }
      if (!changed) return;
      const scopeChanged = filters.source !== state.filters.source;
      setMarket({
        filters,
        detail: null,
        ...(scopeChanged ? { categoriesLoading: true } : {}),
        ...clearedPaging(state),
      });
    },
    /**
     * Cache icons the list route already answered inline.
     * @param {Record<string, unknown>|null} icons - icon URL keyed by market id; empties ignored.
     * @returns {void}
     */
    marketIconsSeeded: (icons: Record<string, unknown> | null) => {
      const entries = icons !== null && typeof icons === 'object' ? Object.entries(icons) : [];
      const usable = entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
      if (usable.length === 0) return;
      const nextIcons = { ...state.icons };
      for (const [id, url] of usable) {
        if (Object.prototype.hasOwnProperty.call(nextIcons, id)) continue;
        nextIcons[id] = url;
      }
      setMarket({ icons: nextIcons });
    },
    /**
     * Cache titles the market list already carries (its `displayName`).
     * @param {Record<string, unknown>|null} names - title keyed by market id; empties ignored.
     * @returns {void}
     */
    marketNamesSeeded: (names: Record<string, unknown> | null) => {
      const entries = names !== null && typeof names === 'object' ? Object.entries(names) : [];
      const usable = entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
      if (usable.length === 0) return;
      const nextNames = { ...state.names };
      for (const [id, title] of usable) {
        if (Object.prototype.hasOwnProperty.call(nextNames, id)) continue;
        nextNames[id] = title;
      }
      setMarket({ names: nextNames });
    },
    /**
     * Fold the titles that came back with a batch of icons.
     * @param {Record<string, unknown>|null} names - title (or null) keyed by market id.
     * @returns {void}
     */
    marketNamesReady: (names: Record<string, unknown> | null) => {
      const entries = names !== null && typeof names === 'object' ? Object.entries(names) : [];
      const usable = entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
      if (usable.length === 0) return;
      const nextNames = { ...state.names };
      for (const [id, title] of usable) nextNames[id] = title;
      setMarket({ names: nextNames });
    },
    /**
     * Fold one batch of progressively fetched icons into the market state.
     * @param {Record<string, unknown>|null} icons - icon URL or null, keyed by market id.
     * @returns {void}
     */
    marketIconsReady: (icons: Record<string, unknown> | null) => {
      const entries = icons !== null && typeof icons === 'object' ? Object.entries(icons) : [];
      if (entries.length === 0) return;
      const nextIcons = { ...state.icons };
      const nextTried = { ...state.iconsTried };
      for (const [id, url] of entries) {
        nextTried[id] = true;
        if (typeof url === 'string' && url !== '') nextIcons[id] = url;
      }
      setMarket({ icons: nextIcons, iconsTried: nextTried });
    },
    /**
     * Mark ids as tried without an icon: the batch itself failed.
     * @param {unknown} ids - market ids the failed batch covered.
     * @returns {void}
     */
    marketIconsAttempted: (ids: unknown) => {
      const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && id !== '') : [];
      if (list.length === 0) return;
      const nextTried = { ...state.iconsTried };
      for (const id of list) nextTried[id] = true;
      setMarket({ iconsTried: nextTried });
    },
    /**
     * The page-one request is in flight.
     * @param {boolean} [reset] - true when the list is being replaced rather than refreshed.
     * @returns {void}
     */
    marketListLoading: (reset = false) => {
      setMarket({
        listStatus: 'loading',
        page: { status: 'loading', code: null, message: null },
        ...(state.stale === null && reset !== true ? {} : { pages: 0 }),
      });
    },
    /**
     * The page-one request failed: this is a failure, not an empty list.
     * @param {MarketListError} error - failure code and note.
     * @returns {void}
     */
    marketListFailed: (error: MarketListError) => {
      const owned = typeof error?.key === 'string' && error.key !== '' ? error.key : marketQueryKeyOf(state);
      if (owned !== marketQueryKeyOf(state)) return;
      const page = { status: 'error', code: error?.code ?? null, message: error?.message ?? null };
      const snapshot = state.snapshots[marketQueryKeyOf(state)] ?? null;
      const kept = snapshot !== null && Array.isArray(snapshot.items) && snapshot.items.length > 0;
      if (!kept) {
        setMarket({ listStatus: 'error', page, items: [], pages: 0 });
        return;
      }
      setMarket({
        listStatus: 'ready',
        page: { status: 'idle', code: null, message: null },
        items: snapshot.items,
        pages: snapshot.pages,
        cursors: snapshot.cursors,
        exhausted: snapshot.exhausted,
        stale: { code: page.code, message: page.message },
      });
    },
    /**
     * The append request is in flight.
     * @returns {void}
     */
    marketPageStart: () => {
      setMarket({ page: { status: 'loading', code: null, message: null } });
    },
    /**
     * A page answered: adopt the merged list and remember that source's cursor.
     * @param {MarketPageResult} result - the answered page and the query it belongs to.
     * @returns {void}
     */
    marketPageAppended: (result: MarketPageResult) => {
      const key = typeof result?.key === 'string' && result.key !== '' ? result.key : marketQueryKeyOf(state);
      if (key !== marketQueryKeyOf(state)) return;
      const pages = Array.isArray(result?.pages) ? result.pages : [];
      const cursors = { ...state.cursors };
      const exhausted = { ...state.exhausted };
      for (const entry of pages) {
        const next = entry?.page?.next ?? null;
        cursors[entry.sourceId] = next;
        exhausted[entry.sourceId] = next === null;
      }
      const more = Object.values(cursors).some((cursor) => cursor !== null);
      const items = Array.isArray(result?.merged) ? result.merged : state.items;
      const count = state.pages + (pages.length > 0 ? 1 : 0);
      setMarket({
        items,
        pages: count,
        cursors,
        exhausted,
        page: { status: more ? 'more' : 'done', code: null, message: null },
        listStatus: 'ready',
        snapshots: withSnapshot(state.snapshots, key, {
          items,
          pages: count,
          cursors,
          exhausted,
        }),
        stale: null,
      });
    },
    /**
     * The append request failed: the loaded cards stay, the tail says so.
     * @param {MarketListError} error - failure code, note, and the query the request belonged to.
     * @returns {void}
     */
    marketPageFailed: (error: MarketListError) => {
      const key = typeof error?.key === 'string' && error.key !== '' ? error.key : marketQueryKeyOf(state);
      if (key !== marketQueryKeyOf(state)) return;
      setMarket({ page: { status: 'error', code: error?.code ?? null, message: error?.message ?? null } });
    },
    /**
     * The install ledger answered: which market items are already on this machine.
     * @param {Record<string, InstalledRecord>|null|undefined} map - installed map.
     * @param {Record<string, InstalledRecord>|null} [claims] - per-slug claims table.
     * @param {Record<string, InstalledRecord>|null} [claimsById] - cross-source id table.
     * @returns {void}
     */
    marketInstalledLoaded: (map: Record<string, InstalledRecord> | null | undefined, claims?: Record<string, InstalledRecord> | null, claimsById?: Record<string, InstalledRecord> | null) => {
      setMarket({
        installed: map !== null && typeof map === 'object' ? map : {},
        claims: claims !== null && typeof claims === 'object' ? claims : {},
        claimsById: claimsById !== null && typeof claimsById === 'object' ? claimsById : {},
        installedReady: true,
      });
    },
    /**
     * Open the inline detail view.
     * @param {MarketItem} item - the market item that was opened.
     * @returns {void}
     */
    marketDetailOpen: (item: MarketItem) => {
      setMarket({ detail: { id: marketKeyOf(item), item, status: 'loading', data: null, code: null } });
    },
    /**
     * The detail route answered.
     * @param {MarketDetailData|null} data - MarketDetail.
     * @returns {void}
     */
    marketDetailReady: (data: MarketDetailData | null) => {
      const current = state.detail;
      if (current === null) return;
      setMarket({
        detail: {
          ...current,
          item: data?.item ?? current.item,
          status: 'ready',
          data,
          code: null,
        },
      });
    },
    /**
     * The detail route failed. The way back stays usable.
     * @param {{ code?: string | null; message?: string | null }} error - failure code and note.
     * @returns {void}
     */
    marketDetailFailed: (error: { code?: string | null; message?: string | null }) => {
      const current = state.detail;
      if (current === null) return;
      setMarket({
        detail: { ...current, status: 'error', code: error?.code ?? null, message: error?.message ?? null },
      });
    },
    /** Close the detail view (the panel restores the scroll offset). @returns {void} */
    marketDetailClose: () => {
      setMarket({ detail: null });
    },
    /**
     * Ask before writing. No request is sent until the dialog is confirmed.
     * @param {string} id - the item's market key.
     * @param {'install'|'update'} [mode] - which dialog to draw; `install` by default.
     * @returns {void}
     */
    marketInstallConfirm: (id: string, mode?: string) => {
      if (seatIsBusy(state.installs, id)) return;
      setInstall(id, { state: 'confirm', mode: mode === 'update' ? 'update' : 'install' });
    },
    /**
     * Dismiss the confirm dialog without installing.
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketInstallCancel: (id: string) => {
      const current = state.installs[id]?.state;
      if (current === 'updating' || current === 'installing') return;
      setInstall(id, null);
    },
    /**
     * The install route is being called. Idempotent through the shared gate.
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketInstallStart: (id: string) => {
      if (seatIsBusy(state.installs, id)) return;
      setInstall(id, { state: 'installing', seq: nextSeq() });
    },
    /**
     * The skill is on disk. Only the market sub-state is written here; the composed store
     * adds the toast notice in the same batch.
     * @param {string} id - the item's market key.
     * @param {{ name?: unknown; path?: unknown; version?: unknown }|null|undefined} result - route payload.
     * @returns {void}
     */
    marketInstallOk: (id: string, result: { name?: unknown; path?: unknown; version?: unknown } | null | undefined) => {
      const name = typeof result?.name === 'string' ? result.name : '';
      const path = typeof result?.path === 'string' ? result.path : '';
      const version = typeof result?.version === 'string' ? result.version : null;
      const installs = { ...state.installs, [id]: { state: 'installed', path, version } };
      setMarket({
        installs,
        installed: {
          ...state.installed,
          [id]: { name, version, path, skillFile: null, exists: true },
        },
        installedDirty: true,
      });
    },
    /**
     * The install failed: the card keeps its place and explains itself, with a retry.
     * @param {string} id - the item's market key.
     * @param {string} reason - localized reason.
     * @returns {void}
     */
    marketInstallFail: (id: string, reason: unknown) => {
      setInstall(id, { state: 'failed', reason: typeof reason === 'string' ? reason : '' });
    },
    /**
     * The update route is being called. Same seat as the install, same gate, different verb.
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketUpdateStart: (id: string) => {
      if (seatIsBusy(state.installs, id)) return;
      setInstall(id, { state: 'updating', seq: nextSeq(), mode: 'update' });
    },
    /**
     * The directory now holds the card's version: write it back before anything else reads it.
     * @param {string} id - the item's market key.
     * @param {string} version - the version now on disk.
     * @param {'installed'|'updated'|'failed'|null} [runtime] - the runtime seat to leave behind.
     * @param {string} [claimKey] - the claimed slug key to consume.
     * @param {string} [stableClaimKey] - the claimed `${publisherId}:${slug}` key to consume.
     * @param {UpdateRunResult|null} [result] - the structured update outcome for the dialog seat.
     * @returns {void}
     */
    marketInstalledVersion: (
      id: string,
      version: unknown,
      runtime: 'installed' | 'updated' | 'failed' | null = 'installed',
      claimKey = '',
      stableClaimKey = '',
      result: UpdateRunResult | null = null,
    ) => {
      const claims = state.claims ?? {};
      const claimed = claimKey !== '' ? claims[claimKey] ?? null : null;
      const claimsById = state.claimsById ?? {};
      const claimedById = stableClaimKey !== '' ? claimsById[stableClaimKey] ?? null : null;
      const record = state.installed?.[id] ?? claimedById ?? claimed;
      if (record === null) {
        if (runtime === 'updated' || runtime === 'failed') {
          setInstall(id, { state: runtime, mode: 'update', result });
        } else {
          setInstall(id, null);
        }
        return;
      }
      const value = typeof version === 'string' && version !== '' ? version : (record.version ?? null);
      const installed = { ...state.installed, [id]: { ...record, version: value } };
      const installs = { ...state.installs };
      if (runtime === null) delete installs[id];
      else if (runtime === 'updated' || runtime === 'failed') {
        installs[id] = { state: runtime, mode: 'update', result };
      }
      else installs[id] = { state: 'installed', path: record.path ?? '', version: value };
      const patch: Partial<MarketState> = { installed, installs, installedDirty: true };
      if (claimed !== null) {
        const keptClaims: Record<string, InstalledRecord> = {};
        for (const [key, entry] of Object.entries(claims)) {
          if (key !== claimKey) keptClaims[key] = entry;
        }
        patch.claims = keptClaims;
      }
      if (claimedById !== null) {
        const keptById: Record<string, InstalledRecord> = {};
        for (const [key, entry] of Object.entries(claimsById)) {
          if (key !== stableClaimKey) keptById[key] = entry;
        }
        patch.claimsById = keptById;
      }
      setMarket(patch);
    },
    /**
     * The update failed: the card keeps its place and explains itself, with a retry.
     * @param {string} id - the item's market key.
     * @param {string} reason - localized reason, empty for "nothing to say".
     * @returns {void}
     */
    marketUpdateFail: (id: string, reason: unknown, result: UpdateRunResult | null = null) => {
      setInstall(id, {
        state: 'failed',
        reason: typeof reason === 'string' ? reason : '',
        mode: 'update',
        ...(result === null ? {} : { result }),
      });
    },
    /**
     * The dynamic source list arrived (bootstrap or GET market/sources).
     * @param {MarketSourceDescriptor[]} descriptors - every source, built-ins first.
     * @param {{maxSources?: number, maxUrl?: number}|null} [limits] - server limits.
     * @returns {void}
     */
    marketSourcesLoaded: (descriptors: MarketSourceDescriptor[], limits?: { maxSources?: number; maxUrl?: number } | null) => {
      const patch: Partial<MarketState> = {
        sources: Array.isArray(descriptors) ? descriptors : [],
        sourcesLoaded: true,
      };
      if (limits !== undefined && limits !== null) {
        patch.limits = {
          maxSources: typeof limits.maxSources === 'number' && Number.isInteger(limits.maxSources) && limits.maxSources > 0
            ? limits.maxSources
            : state.limits.maxSources,
          maxUrl: typeof limits.maxUrl === 'number' && Number.isInteger(limits.maxUrl) && limits.maxUrl > 0
            ? limits.maxUrl
            : state.limits.maxUrl,
        };
      }
      setMarket(patch);
    },
    /**
     * The dialog's row list arrived (or changed).
     * @param {MarketSourceEntry[]} rows - the custom sources.
     * @param {{maxSources?: number, maxUrl?: number}|null} [limits] - server limits.
     * @param {MarketBuiltinEntry[]} [builtins] - the built-in visibility snapshot, when known.
     * @returns {void}
     */
    marketSourcesRows: (
      rows: MarketSourceEntry[],
      limits?: { maxSources?: number; maxUrl?: number } | null,
      builtins?: MarketBuiltinEntry[],
    ) => {
      const patch: Partial<MarketState> = {
        sourcesUi: {
          ...state.sourcesUi,
          rows: Array.isArray(rows) ? rows : [],
          ...(Array.isArray(builtins) ? { builtins } : {}),
        },
      };
      if (limits !== undefined && limits !== null) {
        patch.limits = {
          maxSources: typeof limits.maxSources === 'number' && Number.isInteger(limits.maxSources) && limits.maxSources > 0
            ? limits.maxSources
            : state.limits.maxSources,
          maxUrl: typeof limits.maxUrl === 'number' && Number.isInteger(limits.maxUrl) && limits.maxUrl > 0
            ? limits.maxUrl
            : state.limits.maxUrl,
        };
      }
      setMarket(patch);
    },
    /** Open the index-source dialog. @returns {void} */
    marketSourcesOpen: () => {
      setMarket({ sourcesUi: { ...state.sourcesUi, open: true, failure: null } });
    },
    /** Close the dialog: the failure goes, the draft stays. @returns {void} */
    marketSourcesClose: () => {
      setMarket({ sourcesUi: { ...state.sourcesUi, open: false, failure: null } });
    },
    /**
     * Edit the draft; typing clears the previous failure.
     * @param {unknown} text - the input value.
     * @returns {void}
     */
    marketSourcesDraft: (text: unknown) => {
      setMarket({
        sourcesUi: { ...state.sourcesUi, draft: typeof text === 'string' ? text : '', failure: null },
      });
    },
    /**
     * One add/remove request is in flight.
     * @param {'add'|'remove'|'toggle'|null} busy - which action is in flight (`null` when idle).
     * @returns {void}
     */
    marketSourcesBusy: (busy: MarketSourcesBusy) => {
      setMarket({ sourcesUi: { ...state.sourcesUi, busy: busy === 'add' || busy === 'remove' || busy === 'toggle' ? busy : null } });
    },
    /**
     * Record (or clear) the dialog's inline failure.
     * @param {MarketSourcesFailure|null} failure - the failure.
     * @returns {void}
     */
    marketSourcesFail: (failure: MarketSourcesFailure | null) => {
      setMarket({
        sourcesUi: {
          ...state.sourcesUi,
          failure: failure !== null && typeof failure === 'object' && typeof failure.code === 'string'
            ? failure
            : null,
        },
      });
    },
    /**
     * One source was added: it joins the dialog rows and the source list, becomes the
     * current source, and the draft clears.
     * @param {MarketSourceEntry} row - the new row.
     * @returns {void}
     */
    marketSourcesAdded: (row: MarketSourceEntry) => {
      if (row === null || typeof row !== 'object' || typeof row.id !== 'string') return;
      const rows = state.sourcesUi.rows.filter((entry) => entry?.id !== row.id);
      rows.push(row);
      const sources = state.sources.filter((source) => source?.id !== row.id);
      sources.push({ id: row.id, label: row.label, url: row.url, custom: true, hasCategories: false, packageKind: 'files' });
      setMarket({
        sources,
        sourcesLoaded: true,
        filters: { source: row.id, category: null, sort: 'recommended' },
        detail: null,
        categoriesLoading: true,
        sourcesUi: { ...state.sourcesUi, rows, draft: '', failure: null },
        ...clearedPaging(state),
      });
    },
    /**
     * One built-in source was hidden or shown.
     *
     * `builtins` is the new snapshot and `sources` the server-synchronised visible
     * descriptors. When the current source was hidden, the selection falls to the first
     * remaining visible source and the list reloads; otherwise nothing else changes.
     * @param {string} id - the built-in source id.
     * @param {boolean} hidden - the new hidden state.
     * @param {MarketBuiltinEntry[]} builtins - the new built-in visibility snapshot.
     * @param {MarketSourceDescriptor[]} sources - the visible descriptors after the change.
     * @returns {void}
     */
    marketSourcesToggled: (
      id: string,
      hidden: boolean,
      builtins: MarketBuiltinEntry[],
      sources: MarketSourceDescriptor[],
    ) => {
      if (typeof id !== 'string' || id === '') return;
      const nextBuiltins = Array.isArray(builtins) ? builtins : state.sourcesUi.builtins;
      const nextSources = Array.isArray(sources) ? sources : state.sources;
      const wasCurrentHidden = hidden === true && state.filters.source === id;
      setMarket({
        sources: nextSources,
        sourcesUi: { ...state.sourcesUi, builtins: nextBuiltins },
        ...(wasCurrentHidden
          ? {
            filters: { source: firstVisibleSourceId(nextSources), category: null, sort: 'recommended' },
            detail: null,
            categoriesLoading: true,
            ...clearedPaging(state),
          }
          : {}),
      });
    },
    /**
     * One source was removed: the row and descriptor disappear; if it was the current
     * source the selection falls back to the first visible source.
     * @param {string} id - the removed source id.
     * @returns {void}
     */
    marketSourcesRemoved: (id: string) => {
      if (typeof id !== 'string' || id === '') return;
      const rows = state.sourcesUi.rows.filter((entry) => entry?.id !== id);
      const sources = state.sources.filter((source) => source?.id !== id);
      const wasCurrent = state.filters.source === id;
      setMarket({
        sources,
        sourcesUi: { ...state.sourcesUi, rows },
        ...(wasCurrent
          ? {
            filters: { source: firstVisibleSourceId(sources), category: null, sort: 'recommended' },
            detail: null,
            categoriesLoading: true,
            ...clearedPaging(state),
          }
          : {}),
      });
    },
    /**
     * Remember the list's scroll offset before the detail view replaces it.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    marketSetScroll: (top: number) => {
      setMarket({ scrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /**
     * The installed tab reloaded, so the "something was installed" flag can go.
     * @returns {void}
     */
    marketClearInstalledDirty: () => {
      setMarket({ installedDirty: false });
    },
    /**
     * A skill was added or deleted on disk: the market's installed map is one answer old.
     * @returns {void}
     */
    marketInstalledStale: () => {
      setMarket({ installedReady: false });
    },
  };

  return {
    getState: () => state,
    set: setMarket,
    actions,
  };
}

/** The market slice's action surface. */
export type MarketActions = ReturnType<typeof createMarketStore>['actions'];

export { MARKET_SNAPSHOT_LIMIT };
