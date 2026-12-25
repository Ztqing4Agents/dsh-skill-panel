/**
 * The page store: one module-level instance, shared by the page, the toast host,
 * and whoever opens the panel next.
 *
 * It outlives the page component on purpose. Leaving the panel and coming back
 * must return to the same tab with the same list, and the refresh-failure toast
 * must still be visible after the page is gone.
 *
 * The market sub-state lives here for the same reason, one step stronger: leaving
 * the market tab and coming back must return to the same filters, the same loaded
 * pages and the same scroll offset. That is why the detail view, the install states
 * and the scroll offset are store fields and not component state.
 *
 * No optimistic UI: a row's `enabled` only changes when the host confirms it, and a
 * card reads "installed" only after the install route answered.
 */
import { MARKET_DEFAULT_SOURCE, marketKeyOf, marketQueryKeyOf } from './market-model.js';
import { identityOf, rowKey, TAB_INSTALLED } from './model.js';

/** How many query results are kept for the "refresh failed, here is what you had" path. */
const MARKET_SNAPSHOT_LIMIT = 8;

/**
 * @typedef {Object} PageState
 * @property {string} tab                            selected partition tab
 * @property {'idle'|'loading'|'ready'|'error'} status load state
 * @property {object|null} payload                   last successful ListPayload
 * @property {{code: string, message: string}|null} error  last list failure
 * @property {Map<string, {pending: boolean, reason: string|null}>} rows per-row write state
 * @property {{kind: string, code: string, message: string, seq: number}|null} notice transient notice
 * @property {{key: string, status: 'loading'|'ready'|'error', data: object|null, code: string|null}|null} detail
 *   the installed tab's detail view: one skill's key plus the text route's three states
 * @property {number} detailScrollTop                list offset remembered when the detail opened
 * @property {number} detailPaneScrollTop             desktop detail pane offset remembered across remounts
 * @property {Record<string, object>} sidebar         sidebar search, group expansion and list offset
 * @property {Record<string, object>} detailCache     session cache of ready detail text by rowKey
 * @property {'market'|null} detailOrigin            detail opened from the market tab (not persisted)
 * @property {Record<string, object>} checks         update verdicts by upstream identity
 * @property {object} market                        the market sub-state (see `initialMarket`)
 */

/**
 * The market sub-state: boot, filters, the merged list, its cursors, the detail view
 * and the per-item install states.
 * @returns {object} fresh market state.
 */
function initialMarket() {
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
    // it back on screen under a "these are the previous results" line instead of throwing the
    // page away. Entries are kept per scope, most recently written last, and only the last
    // MARKET_SNAPSHOT_LIMIT survive: the tab is a session cache, not a database.
    snapshots: {},
    // Non-null while what is on screen came from `snapshots` rather than from the last answer:
    // `{code, message}` of the failure that left it there. Cleared by the next page that lands.
    stale: null,
    detail: null,
    installed: {},
    // The host's judgement for cards whose namespace - not whose skill - was renamed upstream,
    // keyed `${sourceId}:${slug}` (`claimKeyOf`). Only records that appear exactly once per
    // slug and source land here, so an ambiguous slug stays at "install" instead of guessing.
    // Empty object rather than null: every reader indexes it directly.
    claims: {},
    // The same judgement one field further out: `${publisherId}:${slug}` (`stableClaimKeyOf`),
    // with no source, because a claim relabels the catalogue and not the publisher. This is the
    // table that still answers after a rename; `claims` above only survives a handle change
    // within one source. Same "exactly one record per key" rule, same empty-object default.
    claimsById: {},
    installedReady: false,
    installs: {},
    icons: {},
    iconsTried: {},
    names: {},
    installedDirty: false,
    scrollTop: 0,
  };
}

/**
 * The initial state: nothing loaded, nothing selected but the default tab.
 * @returns {PageState} fresh state.
 */
function initialState() {
  return {
    tab: TAB_INSTALLED,
    status: 'idle',
    payload: null,
    error: null,
    rows: new Map(),
    notice: null,
    // The detail view is store state, not component state: opening it must not re-scan the
    // list, leaving the tab must not lose the text, and coming back must not re-request it.
    detail: null,
    detailScrollTop: 0,
    detailPaneScrollTop: 0,
    sidebar: { query: '', expandedGroups: [], scrollTop: 0 },
    // Ready detail text by rowKey: a session cache, so switching back to a skill already read
    // opens straight into its text without a skeleton flash. Cleared by refresh, update,
    // uninstall and list reloads that change or remove the row.
    detailCache: {},
    // Non-persisted navigation origin: only a detail opened from the market shows the
    // "back to market" action. Leaving the tab or resetting the page clears it.
    detailOrigin: null,
    // One level up from a skill detail: the block key (the shipping package) that was opened.
    // The list offset is `detailScrollTop`; this level has its own so coming back from a skill
    // lands where the provider page was.
    pluginDetail: null,
    pluginScrollTop: 0,
    // The update checks, one entry per upstream identity (`source:owner:slug`). A session
    // cache, not an open detail's property: it survives leaving the tab and closing the
    // detail, because the answer belongs to the identity and re-asking costs a request.
    checks: {},
    // What the refresh reports while its version round runs: `phase` is the host's word for
    // the stage (`checking` here; the list-reload stage has no round and lives in the page's
    // own `refreshing` flag), `total` identities covered, `current` settled so far (a skip or
    // a failure counts as settled - the host's rule), `keys` still outstanding. Null outside a
    // round, and untouched by single-row checks: those are the reader asking about one row.
    refreshProgress: null,
    market: initialMarket(),
  };
}

/**
 * Copy a payload with one row's `enabled` flag replaced.
 * @param {object} payload - current payload.
 * @param {string} key - identity key of the row.
 * @param {boolean} enabled - new flag.
 * @returns {object} new payload.
 */
function withEnabled(payload, key, enabled) {
  if (payload === null || payload === undefined) return payload;
  const groups = Array.isArray(payload.groups) ? payload.groups : [];
  let disabled = 0;
  const nextGroups = groups.map((group) => {
    const skills = Array.isArray(group.skills) ? group.skills : [];
    return {
      ...group,
      skills: skills.map((row) => {
        if (rowKey(row) !== key) return row;
        return { ...row, enabled };
      }),
    };
  });
  for (const group of nextGroups) {
    for (const row of group.skills) if (row.enabled === false) disabled += 1;
  }
  const counts = payload.counts ?? {};
  return { ...payload, groups: nextGroups, counts: { ...counts, disabled } };
}

/**
 * Drop the paging cursors so the next effect run fetches page one again.
 * `items` and `listStatus` are the caller's business: a filter change clears the list,
 * a keyword change keeps it on screen (the host does the same, to avoid a flash).
 * @param {object} market - current market state.
 * @returns {object} the pagination patch.
 */
function clearedPaging(market) {
  return {
    pages: 0,
    cursors: {},
    exhausted: {},
    page: { status: 'idle', code: null, message: null },
    listStatus: market.items.length > 0 ? 'ready' : 'idle',
    // A new query is not the stale one: whatever was restored from a snapshot belongs to the
    // query the reader just left, so the notice must not survive the switch.
    stale: null,
  };
}

/**
 * Put one query's result into the snapshot map, newest last, oldest dropped past the cap.
 *
 * Re-inserting a key instead of overwriting it in place is what makes the eviction order
 * "least recently written" rather than "first ever written": a scope the reader keeps coming
 * back to is written again every time and therefore never falls off the end.
 * @param {Record<string, object>} snapshots - the current map.
 * @param {string} key - `marketQueryKeyOf` product.
 * @param {object} entry - `{items, pages, cursors, exhausted}` as it now stands.
 * @returns {Record<string, object>} the new map.
 */
function withSnapshot(snapshots, key, entry) {
  const next = { ...snapshots };
  delete next[key];
  next[key] = entry;
  const keys = Object.keys(next);
  for (const stale of keys.slice(0, Math.max(0, keys.length - MARKET_SNAPSHOT_LIMIT))) delete next[stale];
  return next;
}

/**
 * Replace one per-source error entry, or drop it when the source answered again.
 * @param {{sourceId: string, code: string}[]} current - the errors on screen.
 * @param {string[]} answered - sources that answered this round.
 * @param {{sourceId: string, code: string}[]} failed - sources that failed this round.
 * @returns {{sourceId: string, code: string}[]} the deduplicated error list.
 */

/**
 * Whether a card's seat is already writing: `installing` or `updating`.
 *
 * One predicate for every action that would move a seat into an in-flight state. Both starts share
 * it because both cards share one action seat and one rule - a click that arrives while the other
 * verb is already running must not rewrite the seat, which would strand the first request's answer
 * on a seat that no longer describes it. The confirm action reads it too, for the same reason: a
 * dialog must not open over a write that is already in flight.
 * @param {object} installs - the market sub-state's per-item runtime seats.
 * @param {string} id - the item's market key.
 * @returns {boolean} true when the caller must do nothing.
 */
function seatIsBusy(installs, id) {
  const current = installs?.[id]?.state;
  return current === 'installing' || current === 'updating';
}

/**
 * Create a store with the shape the page binds to.
 * @returns {{getSnapshot: Function, subscribe: Function, actions: object}} the store.
 */
export function createStore() {
  let state = initialState();
  const listeners = new Set();
  let seq = 0;
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  const set = (patch) => {
    state = { ...state, ...patch };
    emit();
  };
  const setRow = (key, entry) => {
    const rows = new Map(state.rows);
    if (entry === null) rows.delete(key);
    else rows.set(key, entry);
    set({ rows });
  };
  const setMarket = (patch) => {
    set({ market: { ...state.market, ...patch } });
  };
  const setInstall = (id, entry) => {
    const installs = { ...state.market.installs };
    if (entry === null) delete installs[id];
    else installs[id] = entry;
    setMarket({ installs });
  };
  const actions = {
    /**
     * Select a tab. Survives leaving the panel because the store does.
     * @param {string} tab - tab id.
     * @returns {void}
     */
    setTab: (tab) => {
      set({ tab, ...(tab === TAB_INSTALLED ? {} : { detailOrigin: null }) });
    },
    /**
     * Open one installed skill's detail straight from the market action. Tab, origin and
     * loading detail land in one store update so the tab-entry reset cannot race the open.
     * @param {object} row - the installed row matching the market ledger record.
     * @returns {void}
     */
    openDetailFromMarket: (row) => {
      const key = rowKey(row);
      set({
        tab: TAB_INSTALLED,
        detailOrigin: 'market',
        pluginDetail: null,
        detail: { key, status: 'loading', data: null, code: null },
      });
    },
    /**
     * Mark the open detail as entered from the market (or clear that origin).
     * @param {'market'|null} origin - navigation origin.
     * @returns {void}
     */
    detailOriginSet: (origin) => {
      const next = origin === 'market' ? 'market' : null;
      if (state.detailOrigin === next) return;
      set({ detailOrigin: next });
    },
    /**
     * A list request is in flight.
     * @returns {void}
     */
    loading: () => {
      set({ status: 'loading', error: null });
    },
    /**
     * A list request succeeded.
     * @param {object} payload - ListPayload.
     * @returns {void}
     */
    ready: (payload) => {
      set({ status: 'ready', payload, error: null, detailCache: {} });
    },
    /**
     * A list request failed and there is nothing to show.
     * @param {{code: string, message: string}} error - failure code and note.
     * @returns {void}
     */
    failed: (error) => {
      set({ status: 'error', error });
    },
    /**
     * A refresh failed while a payload is still on screen.
     * @param {{code: string, message: string}} error - failure code and note.
     * @returns {void}
     */
    refreshFailed: (error) => {
      seq += 1;
      set({
        status: 'ready',
        error,
        detailCache: {},
        notice: { kind: 'refresh-failed', code: error.code, message: error.message, seq },
      });
    },
    /**
     * Dismiss the current notice, if it is still the one on screen.
     * @param {number} at - the notice sequence that finished.
     * @returns {void}
     */
    dismissNotice: (at) => {
      if (state.notice === null || (at !== undefined && state.notice.seq !== at)) return;
      set({ notice: null });
    },
    /**
     * A row's write started.
     * @param {string} key - identity key.
     * @returns {void}
     */
    pending: (key) => {
      setRow(key, { pending: true, reason: null });
    },
    /**
     * A row's write was confirmed by the host.
     * @param {string} key - identity key.
     * @param {boolean} enabled - the state the host confirmed.
     * @returns {void}
     */
    commit: (key, enabled) => {
      set({ payload: withEnabled(state.payload, key, enabled) });
      setRow(key, null);
    },
    /**
     * A row's write failed: keep the old value and show why.
     * @param {string} key - identity key.
     * @param {string} reason - localized reason.
     * @returns {void}
     */
    fail: (key, reason) => {
      setRow(key, { pending: false, reason });
    },

    /* ----------------------------------------------------------------- detail */

    /**
     * Show one skill's detail view. The list is left exactly as it is: the facts come from
     * the row the page still holds, and only the text is fetched.
     * A ready text in `detailCache` opens straight into its final state; no second read.
     * @param {object} row - the row that was opened.
     * @returns {void}
     */
    openDetail: (row, data) => {
      const key = rowKey(row);
      const cached = state.detailCache[key];
      if (data === undefined && cached !== undefined && cached !== null) {
        set({ detail: { key, status: 'ready', data: cached, code: null } });
        return;
      }
      // With the text already read (the page waits up to 150 ms for it) the detail opens on its
      // final state, so nothing below the body has to move once it renders.
      const text = data === undefined
        ? { key, status: 'loading', data: null, code: null }
        : (data?.error === undefined
          ? { key, status: 'ready', data: data ?? null, code: null }
          : { key, status: 'error', data: null, code: data.error?.code ?? null });
      // No check state is touched here: the verdicts are keyed by upstream identity and
      // outlive the detail, and the page kicks the one `ensure` this open needs.
      set({ detail: text });
    },
    /**
     * Remember where the list was, read with the rows still on screen (the detail view
     * replaces them one render later, and after that the offset is gone).
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    rememberDetailScroll: (top) => {
      set({ detailScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /**
     * Remember the desktop detail pane's scroll offset across page remounts.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    rememberDetailPaneScroll: (top) => {
      set({ detailPaneScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /** Drop every cached ready skill text (refresh, update, uninstall, list reload). @returns {void} */
    detailCacheClear: () => {
      if (Object.keys(state.detailCache).length === 0) return;
      set({ detailCache: {} });
    },
    /** Drop one cached ready skill text. @param {string} key - rowKey. @returns {void} */
    detailCacheForget: (key) => {
      if (!Object.prototype.hasOwnProperty.call(state.detailCache, key)) return;
      const detailCache = { ...state.detailCache };
      delete detailCache[key];
      set({ detailCache });
    },
    /**
     * Remember the sidebar's search text, expanded groups and list offset.
     * @param {{query?: string, expandedGroups?: string[], scrollTop?: number}} patch - sidebar view state.
     * @returns {void}
     */
    sidebarSet: (patch) => {
      if (patch === null || typeof patch !== 'object') return;
      const sidebar = { ...state.sidebar };
      if (typeof patch.query === 'string') sidebar.query = patch.query;
      if (Array.isArray(patch.expandedGroups)) sidebar.expandedGroups = patch.expandedGroups.filter((key) => typeof key === 'string');
      if (patch.scrollTop !== undefined) sidebar.scrollTop = Number.isFinite(patch.scrollTop) && patch.scrollTop > 0 ? patch.scrollTop : 0;
      set({ sidebar });
    },
    /**
     * The text is being (re)read for one skill.
     * @param {string} key - identity key of the detail's row.
     * @returns {void}
     */
    detailLoading: (key) => {
      if (state.detail === null || state.detail.key !== key) return;
      set({ detail: { ...state.detail, status: 'loading', data: null, code: null } });
    },
    /**
     * The text route answered.
     *
     * The key is checked, not assumed: a slow answer for a detail the user already closed
     * (or replaced by opening another row) must not land in the current one.
     * @param {string} key - identity key the request was made for.
     * @param {object|null} data - SkillContent.
     * @returns {void}
     */
    detailReady: (key, data) => {
      if (state.detail === null || state.detail.key !== key) return;
      const cache = data === null || data === undefined
        ? state.detailCache
        : { ...state.detailCache, [key]: data };
      set({ detail: { ...state.detail, status: 'ready', data: data ?? null, code: null }, detailCache: cache });
    },
    /**
     * The text route failed. The page keeps the facts and offers a retry.
     * @param {string} key - identity key the request was made for.
     * @param {{code?: string, message?: string}} error - failure code and note.
     * @returns {void}
     */
    detailFailed: (key, error) => {
      if (state.detail === null || state.detail.key !== key) return;
      set({ detail: { ...state.detail, status: 'error', data: null, code: error?.code ?? null } });
    },
    /**
     * Close the skill detail. With a plugin page underneath, that page is where the user came
     * from, so this only drops one level - the plugin level closes on its own action.
     * @returns {void}
     */
    closeDetail: () => {
      if (state.detail === null && state.detailOrigin === null) return;
      set({ detail: null, detailOrigin: null });
    },
    /**
     * Open one builtin provider's page.
     * @param {string} provider - the provider id, which is the block's key.
     * @returns {void}
     */
    openPlugin: (provider) => {
      set({ pluginDetail: typeof provider === 'string' ? provider : null });
    },
    /**
     * Back to a fresh installed page: no detail, no provider page, no remembered offsets.
     * Used when the tab is entered, which never resumes the previous visit.
     * @returns {void}
     */
    resetPage: () => {
      set({
        detail: null, pluginDetail: null, detailScrollTop: 0, pluginScrollTop: 0,
        detailPaneScrollTop: 0, detailOrigin: null, detailCache: {},
      });
    },
    /** Leave the plugin page, back to the list (or to whatever is below it). @returns {void} */
    closePlugin: () => {
      if (state.pluginDetail === null) return;
      set({ pluginDetail: null });
    },
    /**
     * Remember where the plugin page was, read with its rows still on screen.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    rememberPluginScroll: (top) => {
      set({ pluginScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /**
     * Write one identity's cached verdict (the host's `patchVersions`).
     * @param {string} key - the identity.
     * @param {object|null} check - the verdict, or null to forget it.
     * @returns {void}
     */
    versionsPatch: (key, check) => {
      if (typeof key !== 'string' || key === '') return;
      const checks = { ...state.checks };
      if (check === null) delete checks[key];
      else checks[key] = check;
      set({ checks });
    },

    /**
     * Forget verdicts that no longer describe a row - the host's `dropStaleVersions`: an
     * identity that left the list, one that stopped being checkable, and one that answered
     * for another installed version (after an update, or a change from another surface).
     * @returns {void}
     */
    dropStaleVersions: () => {
      const checks = state.checks ?? {};
      const groups = Array.isArray(state.payload?.groups) ? state.payload.groups : [];
      const rows = groups.flatMap((group) => (Array.isArray(group?.skills) ? group.skills : []));
      const versions = new Map();
      for (const row of rows) {
        const key = identityOf(row?.upstream);
        if (key === '') continue;
        versions.set(key, typeof row.version === 'string' && row.version !== '' ? row.version : null);
      }
      const keep = {};
      let dropped = false;
      for (const [key, check] of Object.entries(checks)) {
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
     * @param {{phase: 'loading'|'checking', current?: number, total?: number, keys?: string[]}|null} progress
     *   - the stage, or null to clear it.
     * @returns {void}
     */
    progressSet: (progress) => {
      if (progress === null || progress === undefined) {
        if (state.refreshProgress === null) return;
        set({ refreshProgress: null });
        return;
      }
      const phase = progress.phase === 'checking' ? 'checking' : 'loading';
      set({
        refreshProgress: {
          phase,
          total: Number.isInteger(progress.total) ? progress.total : 0,
          current: Number.isInteger(progress.current) ? progress.current : 0,
          keys: Array.isArray(progress.keys) ? progress.keys : [],
        },
      });
    },
    /**
     * Answers landed. Merged by identity, never by "who is open": a slow answer for a skill
     * the user already left still belongs to that skill's cache, and the verdict drawn from
     * it is recomputed against whichever row asks.
     * @param {{key: string, phase?: string, candidate?: string|null, latest?: string|null,
     *   versions?: object[], total?: number, at?: number|null, reason?: string|null}[]} entries -
     *   one entry per identity.
     * @returns {void}
     */
    checkLanded: (entries) => {
      const list = Array.isArray(entries) ? entries : [];
      const checks = { ...state.checks };
      let touched = false;
      for (const entry of list) {
        const key = typeof entry?.key === 'string' ? entry.key : '';
        if (key === '') continue;
        const next = {
          key,
          phase: 'failed',
          busy: false,
          candidate: null,
          latest: null,
          total: 0,
          at: checks[key]?.at ?? null,
          reason: null,
          ...entry,
        };
        // The readers (the version window and the date line) drop unusable rows themselves,
        // so the cache stores the list as the route reported it.
        next.versions = Array.isArray(next.versions) ? next.versions : [];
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
      // count just like an answer (the host's `current` moves on whatever the outcome).
      const landed = new Set(list.map((entry) => entry?.key).filter((key) => typeof key === 'string'));
      const keys = progress.keys.filter((key) => !landed.has(key));
      set({ checks, refreshProgress: { ...progress, keys, current: progress.total - keys.length } });
    },
    /**
     * An update landed: the row's version becomes the version that was installed, and that
     * identity's verdict becomes "this is the latest" without another round trip.
     *
     * Two `checks` keys are written when the update came from a card whose namespace had been
     * renamed (`fromIdentity`): the card reads `identity` (the current handle), the installed
     * tab's row reads `fromIdentity` (its `upstream.owner` is still the old one). Writing only
     * one of them makes the two tabs contradict each other immediately - the card says "up to
     * date" while the row keeps its "update available" badge.
     *
     * `name` narrows the patch to the directory that was updated: the same identity may be
     * installed twice, and the other copy is still at its own version.
     * @param {{identity: string, name: string, path?: string, version: string,
     *   fromIdentity?: string}} applied - what the route reported, plus the exact key of the
     *   record that was claimed (absent when the card matched the ledger exactly).
     * @returns {void}
     */
    updateApplied: (applied) => {
      const identity = typeof applied?.identity === 'string' ? applied.identity : '';
      const name = typeof applied?.name === 'string' ? applied.name : '';
      const version = typeof applied?.version === 'string' && applied.version !== '' ? applied.version : null;
      const fromIdentity = typeof applied?.fromIdentity === 'string' ? applied.fromIdentity : '';
      if (identity === '' || version === null) return;
      const at = Date.now();
      /** The verdict one identity lands at: this version *is* the latest. */
      const landed = (key) => ({
        key,
        phase: 'ready',
        busy: false,
        candidate: version,
        latest: version,
        // The version this verdict answers for: `dropStaleVersions` keeps it only while the
        // row still carries the same installed version.
        installed: version,
        versions: state.checks[key]?.versions ?? [],
        total: state.checks[key]?.total ?? 0,
        at,
        reason: null,
      });
      const checks = { ...state.checks, [identity]: landed(identity) };
      if (fromIdentity !== '' && fromIdentity !== identity) checks[fromIdentity] = landed(fromIdentity);
      // The success notice rides on the same update: one event, one entry in the store. The
      // toast seat is the one `install-ok` already uses, so it is visible after leaving the page.
      seq += 1;
      const patch = {
        checks,
        detailCache: {},
        notice: { kind: 'update-ok', name, path: applied?.path ?? '', version, code: '', message: '', seq },
      };
      const payload = state.payload;
      if (payload !== null && payload !== undefined) {
        let changed = false;
        const groups = (Array.isArray(payload.groups) ? payload.groups : []).map((group) => ({
          ...group,
          skills: (Array.isArray(group.skills) ? group.skills : []).map((row) => {
            // Either identity matches: the card's (a renamed namespace) or the claimed record's
            // (the installed row, whose `upstream.owner` is what `_meta.json` recorded). Without
            // the second one a drifted row keeps its old version until the background rescan
            // lands, and its badge stays on a skill that is up to date.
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
      set(patch);
    },

    /* ------------------------------------------------------------------ market */

    /**
     * `bootstrap` is in flight. A first visit has nothing to draw yet; a scope change keeps
     * the cards on screen and only puts the chips row into its skeleton - the numbers for
     * the new scope are a different query, not a different list.
     * @returns {void}
     */
    marketBootLoading: () => {
      const known = state.market.boot === 'ready';
      setMarket({
        boot: known ? 'ready' : 'loading',
        ...(known ? { categoriesLoading: true } : {}),
      });
    },
    /**
     * `bootstrap` answered: the panel now knows which scopes exist, which categories they
     * publish, and - through `source` - which scope these counts belong to.
     * @param {{source?: string, sources?: object[], categories?: object[], categoriesOk?: boolean}} data -
     *   route payload.
     * @returns {void}
     */
    marketBootReady: (data) => {
      setMarket({
        boot: 'ready',
        sources: Array.isArray(data?.sources) ? data.sources : [],
        categories: Array.isArray(data?.categories) ? data.categories : [],
        categoriesOk: data?.categoriesOk !== false,
        total: Number.isFinite(data?.total) ? data.total : null,
        countsOk: data?.countsOk !== false,
        bootScope: typeof data?.source === 'string' ? data.source : '',
        categoriesLoading: false,
      });
    },
    /**
     * `bootstrap` failed. Not an error state: the list still works with the built-in
     * source list, only the category row disappears.
     * @param {object[]} sources - descriptors to fall back to.
     * @returns {void}
     */
    marketBootFallback: (sources) => {
      setMarket({
        boot: 'ready',
        categoriesLoading: false,
        sources: Array.isArray(sources) ? sources : [],
        categories: [],
        categoriesOk: false,
        total: null,
        countsOk: false,
      });
    },
    /**
     * The shell's active locale changed (or was read for the first time).
     *
     * In the store, not in a component: a switch has to repaint what is on screen without a
     * remount. An unchanged value writes nothing - the shell notifies on every snapshot
     * bump, and republishing would churn the page for nothing.
     * @param {string} id - the active locale id; anything else is treated as unknown.
     * @returns {void}
     */
    marketLocale: (id) => {
      const locale = typeof id === 'string' ? id : '';
      if (state.market.locale === locale) return;
      setMarket({ locale });
    },
    /**
     * The search box's current text, before any debounce is decided.
     * @param {string} text - raw input value.
     * @returns {void}
     */
    marketSetInput: (text) => {
      setMarket({ input: typeof text === 'string' ? text : '' });
    },
    /**
     * Commit a keyword: it becomes the query, and paging restarts. The list stays on
     * screen until the answer arrives, so the page does not flash a skeleton.
     * @param {string} text - the keyword to send.
     * @returns {void}
     */
    marketCommitKeyword: (text) => {
      const keyword = typeof text === 'string' ? text : '';
      setMarket({ keyword, input: keyword, ...clearedPaging(state.market) });
    },
    /**
     * Narrow the query by source, category or sort. Paging restarts and an open detail view
     * closes, but the cards stay on screen until the answer arrives: `clearedPaging` keeps
     * `listStatus` at `ready` while `items` is non-empty, so the page does not trade a full
     * grid for the six-card skeleton (that swap moved the document by ~1k px and let the
     * browser clamp the scroll offset to the top). The answer replaces the list wholesale -
     * `loadFirst` merges without `existing`, so no old card survives into the new scope.
     * A scope change also reloads the counts: `categoriesLoading` puts the chip row in its
     * placeholder while `boot` re-reads that scope's table.
     * @param {{source?: string, category?: string|null, sort?: string}} patch - the filters to change.
     * @returns {void}
     */
    marketSetFilter: (patch) => {
      if (patch === null || typeof patch !== 'object') return;
      const filters = { ...state.market.filters };
      let changed = false;
      for (const key of ['source', 'category', 'sort']) {
        if (!(key in patch)) continue;
        if (patch[key] === filters[key]) continue;
        filters[key] = patch[key];
        changed = true;
      }
      if (!changed) return;
      // Every filter change restarts the list (the cursor holds a page number, not a
      // filter signature). A scope change also invalidates the counts on screen: they
      // belong to the previous scope until the new ones arrive.
      const scopeChanged = filters.source !== state.market.filters.source;
      setMarket({
        filters,
        detail: null,
        ...(scopeChanged ? { categoriesLoading: true } : {}),
        ...clearedPaging(state.market),
      });
    },
    /**
     * Cache icons the list route already answered inline (SkillHub puts `iconUrl` on the
     * item itself). This is a known answer, not an upstream question, so `iconsTried` is
     * deliberately left alone - seeding must not claim we asked anyone anything.
     * @param {Record<string, string>} icons - icon URL keyed by market id; empties ignored.
     * @returns {void}
     */
    marketIconsSeeded: (icons) => {
      const entries = icons !== null && typeof icons === 'object' ? Object.entries(icons) : [];
      const usable = entries.filter(([, url]) => typeof url === 'string' && url !== '');
      if (usable.length === 0) return;
      const nextIcons = { ...state.market.icons };
      for (const [id, url] of usable) {
        if (Object.prototype.hasOwnProperty.call(nextIcons, id)) continue;
        nextIcons[id] = url;
      }
      setMarket({ icons: nextIcons });
    },
    /**
     * Cache titles the market list already carries (its `displayName`). A known answer,
     * not an upstream question, so `iconsTried` is left alone - same rule as
     * `marketIconsSeeded`.
     * @param {Record<string, string>} names - title keyed by market id; empties ignored.
     * @returns {void}
     */
    marketNamesSeeded: (names) => {
      const entries = names !== null && typeof names === 'object' ? Object.entries(names) : [];
      const usable = entries.filter(([, title]) => typeof title === 'string' && title !== '');
      if (usable.length === 0) return;
      const nextNames = { ...state.market.names };
      for (const [id, title] of usable) {
        if (Object.prototype.hasOwnProperty.call(nextNames, id)) continue;
        nextNames[id] = title;
      }
      setMarket({ names: nextNames });
    },
    /**
     * Fold the titles that came back with a batch of icons. Missing or null titles are
     * skipped: an unknown title simply leaves the row on its own `displayName`/`name`, and
     * a missing title must not block the icons that did arrive.
     * @param {Record<string, string|null>|null} names - title (or null) keyed by market id.
     * @returns {void}
     */
    marketNamesReady: (names) => {
      const entries = names !== null && typeof names === 'object' ? Object.entries(names) : [];
      const usable = entries.filter(([, title]) => typeof title === 'string' && title !== '');
      if (usable.length === 0) return;
      const nextNames = { ...state.market.names };
      for (const [id, title] of usable) nextNames[id] = title;
      setMarket({ names: nextNames });
    },
    /**
     * Fold one batch of progressively fetched icons into the market state.
     *
     * Every id in the batch is recorded as tried, including the ones that came back null:
     * "this entry has no icon" is a result too, and asking again next render would hammer
     * the route for an answer that cannot change within a session. Icon URLs already held
     * for other ids survive (switching source or keyword must not lose them).
     * @param {Record<string, string|null>} icons - icon URL or null, keyed by market id.
     * @returns {void}
     */
    marketIconsReady: (icons) => {
      const entries = icons !== null && typeof icons === 'object' ? Object.entries(icons) : [];
      if (entries.length === 0) return;
      const nextIcons = { ...state.market.icons };
      const nextTried = { ...state.market.iconsTried };
      for (const [id, url] of entries) {
        nextTried[id] = true;
        if (typeof url === 'string' && url !== '') nextIcons[id] = url;
      }
      setMarket({ icons: nextIcons, iconsTried: nextTried });
    },
    /**
     * Mark ids as tried without an icon: the batch itself failed, and a silent retry on
     * every render is worse than an entry that keeps its letter tile for this session.
     * @param {string[]} ids - market ids the failed batch covered.
     * @returns {void}
     */
    marketIconsAttempted: (ids) => {
      const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id !== '') : [];
      if (list.length === 0) return;
      const nextTried = { ...state.market.iconsTried };
      for (const id of list) nextTried[id] = true;
      setMarket({ iconsTried: nextTried });
    },
    /**
     * The page-one request is in flight.
     *
     * While a stale result set is on screen the page counter drops to 0: the answer that is
     * coming is page one of the same query, so the tail must not read it as an append (a tail
     * skeleton under a list that is not being extended), and `pages` has to be 1 again when it
     * lands rather than the restored count plus one.
     * @returns {void}
     */
    marketListLoading: (reset = false) => {
      setMarket({
        listStatus: 'loading',
        page: { status: 'loading', code: null, message: null },
        ...(state.market.stale === null && reset !== true ? {} : { pages: 0 }),
      });
    },
    /**
     * The page-one request failed: this is a failure, not an empty list.
     *
     * `key` is the query the request went out for (captured by the panel). A failure belonging to
     * a query the reader has left must not draw its error state under the query that replaced it:
     * nothing is wrong with the new list, whose own request is about to answer. Same ownership
     * rule as `marketPageAppended`; callers that omit it mean "the current query".
     *
     * Two readings, one action. With a snapshot of this query in hand the failure must not cost
     * the reader the list they were looking at: the snapshot goes back on screen (items, page
     * count, cursors, exhausted) and `stale` says so, which the panel draws as one line above
     * the grid instead of the whole-page error state. Without a snapshot there is nothing to
     * keep, so the list is cleared exactly as before - and an empty snapshot counts as nothing
     * to keep: "nothing matched" is not a result this failure can still vouch for, while "we
     * cannot reach the market" is exactly what happened.
     * @param {{code?: string, message?: string}} error - failure code and note.
     * @returns {void}
     */
    marketListFailed: (error) => {
      const owned = typeof error?.key === 'string' && error.key !== '' ? error.key : marketQueryKeyOf(state.market);
      if (owned !== marketQueryKeyOf(state.market)) return;
      const page = { status: 'error', code: error?.code ?? null, message: error?.message ?? null };
      const snapshot = state.market.snapshots[marketQueryKeyOf(state.market)] ?? null;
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
     * The append request is in flight. The cards already on screen stay where they are.
     * @returns {void}
     */
    marketPageStart: () => {
      setMarket({ page: { status: 'loading', code: null, message: null } });
    },
    /**
     * A page answered: adopt the merged list and remember that source's cursor.
     *
     * `key` is the query the request was issued for, captured by the caller when it went out.
     * It decides two things that must not be decided by "what is on screen now":
     *   - an answer for a query the reader has left is not this list's answer, so it is dropped
     *     whole (no card swap, no cursor, no snapshot, and above all no clearing of the stale
     *     notice, which belongs to the query that replaced it);
     *   - the snapshot is filed under that key. Reading the key at landing time is exactly how
     *     one search's results used to end up shown under the next search's "refresh failed"
     *     banner. Callers that omit `key` (older call sites, tests) mean "the current query".
     * @param {{key?: string, pages: {sourceId: string, page: object, items: object[]}[],
     *   merged: object[]}} result - the answered page, the list to render (the array keeps room
     *   for several sources later, but the market shows one source at a time), and the query it
     *   belongs to.
     * @returns {void}
     */
    marketPageAppended: (result) => {
      const key = typeof result?.key === 'string' && result.key !== '' ? result.key : marketQueryKeyOf(state.market);
      if (key !== marketQueryKeyOf(state.market)) return;
      const pages = Array.isArray(result?.pages) ? result.pages : [];
      const cursors = { ...state.market.cursors };
      const exhausted = { ...state.market.exhausted };
      for (const entry of pages) {
        const next = entry?.page?.next ?? null;
        cursors[entry.sourceId] = next;
        exhausted[entry.sourceId] = next === null;
      }
      const more = Object.values(cursors).some((cursor) => cursor !== null);
      const items = Array.isArray(result?.merged) ? result.merged : state.market.items;
      const count = state.market.pages + (pages.length > 0 ? 1 : 0);
      setMarket({
        items,
        pages: count,
        cursors,
        exhausted,
        page: { status: more ? 'more' : 'done', code: null, message: null },
        listStatus: 'ready',
        // An answer that landed is newer than the snapshot it may have replaced, and it is the
        // one worth restoring next time: this is also where the stale notice goes away.
        snapshots: withSnapshot(state.market.snapshots, key, {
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
     *
     * Same ownership rule as `marketPageAppended`: a failure for a query the reader has left
     * must not draw its retry row under the list that replaced it (`clearedPaging` already put
     * the tail back to `idle` for the new query).
     * @param {{key?: string, code?: string, message?: string}} error - failure code, note, and
     *   the query the request belonged to.
     * @returns {void}
     */
    marketPageFailed: (error) => {
      const key = typeof error?.key === 'string' && error.key !== '' ? error.key : marketQueryKeyOf(state.market);
      if (key !== marketQueryKeyOf(state.market)) return;
      setMarket({ page: { status: 'error', code: error?.code ?? null, message: error?.message ?? null } });
    },
    /**
     * The install ledger answered: which market items are already on this machine.
     * @param {Record<string, {name: string, version: string|null, path: string, exists: boolean}>} map - installed map.
     * @param {Record<string, object>} [claims] - the host's per-slug claims table (see
     *   `claimRecordOf`); an absent table reads as "nothing claimed", which is what a host
     *   from before the field answers.
     * @param {Record<string, object>} [claimsById] - the host's cross-source id table; same
     *   rule for an absent one.
     * @returns {void}
     */
    marketInstalledLoaded: (map, claims, claimsById) => {
      setMarket({
        installed: map !== null && typeof map === 'object' ? map : {},
        claims: claims !== null && typeof claims === 'object' ? claims : {},
        claimsById: claimsById !== null && typeof claimsById === 'object' ? claimsById : {},
        installedReady: true,
      });
    },
    /**
     * Open the inline detail view. The scroll offset is written by the panel first,
     * so "back to the market" can restore it.
     * @param {object} item - the market item that was opened.
     * @returns {void}
     */
    marketDetailOpen: (item) => {
      setMarket({ detail: { id: marketKeyOf(item), item, status: 'loading', data: null, code: null } });
    },
    /**
     * The detail route answered.
     * @param {object} data - MarketDetail.
     * @returns {void}
     */
    marketDetailReady: (data) => {
      const current = state.market.detail;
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
     * @param {{code?: string, message?: string}} error - failure code and note.
     * @returns {void}
     */
    marketDetailFailed: (error) => {
      const current = state.market.detail;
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
     *
     * One seat, two dialogs: `mode` says which one the panel draws - `install` for a skill that
     * is not here yet, `update` for one the ledger already owns. Both hold the request back the
     * same way, and a second click while the first request is in flight is dropped.
     * @param {string} id - the item's market key.
     * @param {'install'|'update'} [mode] - which dialog to draw; `install` by default.
     * @returns {void}
     */
    marketInstallConfirm: (id, mode) => {
      if (seatIsBusy(state.market.installs, id)) return;
      setInstall(id, { state: 'confirm', mode: mode === 'update' ? 'update' : 'install' });
    },
    /**
     * Dismiss the confirm dialog without installing.
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketInstallCancel: (id) => {
      if (state.market.installs[id]?.state !== 'confirm') return;
      setInstall(id, null);
    },
    /**
     * The install route is being called. Idempotent through the shared gate: a seat that is
     * already writing (`installing` or `updating`) is left untouched - no new request generation
     * and no seat rewrite - so a double click cannot send two requests, and an install click can
     * never demote an in-flight update to "installing".
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketInstallStart: (id) => {
      if (seatIsBusy(state.market.installs, id)) return;
      seq += 1;
      setInstall(id, { state: 'installing', seq });
    },
    /**
     * The skill is on disk. The card flips, the installed tab is marked stale, and a
     * toast says where it went and when it takes effect.
     *
     * The ledger row written here carries `skillFile: null`, i.e. "unknown", and that is
     * deliberate: the install route answers with the directory, while the `SKILL.md` inside it is
     * a string only the Host builds (a write route must be handed a path the Host resolved, never
     * one the browser assembled). A guessed `join(path, 'SKILL.md')` would be exactly that
     * assembly. Nothing breaks by leaving it unknown, because:
     *   - the card reads the runtime seat first (`installs[id].state === 'installed'`), so it says
     *     "installed" for the rest of the session regardless of this row;
     *   - `installViewOf` treats a row without a `skillFile` as "no file to overwrite" and never
     *     offers an update for it, so an incomplete row cannot produce a request that would 409;
     *   - the next `market/installed` read (mount, tab re-entry after `marketInstalledStale`, or
     *     any update-failure reload) replaces this row with the Host's, and `skillFile` becomes
     *     the real path. That is also the only moment an update can be offered, which is right:
     *     it is the moment the Host has told us where the file is.
     * @param {string} id - the item's market key.
     * @param {{name?: string, path?: string, version?: string|null}} result - route payload.
     * @returns {void}
     */
    marketInstallOk: (id, result) => {
      const name = typeof result?.name === 'string' ? result.name : '';
      const path = typeof result?.path === 'string' ? result.path : '';
      const version = typeof result?.version === 'string' ? result.version : null;
      seq += 1;
      const installs = { ...state.market.installs, [id]: { state: 'installed', path, version } };
      // The toast is not part of the market sub-state: `ToastHost` reads the top-level
      // `notice` (same field `refreshFailed` writes), so this is one atomic update of both.
      set({
        market: {
          ...state.market,
          installs,
          installed: {
            ...state.market.installed,
            [id]: { name, version, path, skillFile: null, exists: true },
          },
          installedDirty: true,
        },
        notice: { kind: 'install-ok', name, path, code: '', message: '', seq },
      });
    },
    /**
     * The install failed: the card keeps its place and explains itself, with a retry.
     * @param {string} id - the item's market key.
     * @param {string} reason - localized reason.
     * @returns {void}
     */
    marketInstallFail: (id, reason) => {
      setInstall(id, { state: 'failed', reason: typeof reason === 'string' ? reason : '' });
    },
    /**
     * The update route is being called. Same seat as the install, same gate, different verb.
     *
     * The gate is `seatIsBusy`, exactly as for the install: a seat that is already writing is
     * left alone, so one confirmation can never send two overwrite requests and an update click
     * can never be answered with "installing".
     * @param {string} id - the item's market key.
     * @returns {void}
     */
    marketUpdateStart: (id) => {
      if (seatIsBusy(state.market.installs, id)) return;
      seq += 1;
      setInstall(id, { state: 'updating', seq });
    },
    /**
     * The directory now holds the card's version: write it back before anything else reads it.
     *
     * The ledger entry is the card's answer from here on, so leaving it at the old version would
     * show "update available" for a skill that was just updated. `installedDirty` makes the
     * installed tab re-scan once, which is the only place the row's version is read from disk.
     *
     * `runtime` decides what the card itself shows: the update route leaves the runtime seat at
     * `installed` (the card must not fall back to "install" while the ledger catches up), while
     * `E_ALREADY_UP_TO_DATE` passes null so the card is decided by the ledger and reads "up to
     * date" - no request was made, so no seat should claim one was.
     *
     * `claimKey` is the card's `claimKeyOf` product, passed only when the record came from the
     * host's `claims` table. The record then *moves* to its exact key and the alias is dropped:
     * leaving both would let the card read the stale copy next time the tab is entered, and the
     * version just installed would look like an available update. Default `''` keeps every
     * existing call site - and the behaviour - exactly as it was.
     * @param {string} id - the item's market key.
     * @param {string} version - the version now on disk.
     * @param {'installed'|null} [runtime] - the runtime seat to leave behind; `installed` by default.
     * @param {string} [claimKey] - the claimed slug key to consume, `''` when there was none.
     * @param {string} [stableClaimKey] - the claimed `${publisherId}:${slug}` key to consume, `''`
     *   when the record came from the exact map or from `claims`.
     * @returns {void}
     */
    marketInstalledVersion: (id, version, runtime = 'installed', claimKey = '', stableClaimKey = '') => {
      const claims = state.market.claims ?? {};
      const claimed = claimKey !== '' ? claims[claimKey] ?? null : null;
      const claimsById = state.market.claimsById ?? {};
      const claimedById = stableClaimKey !== '' ? claimsById[stableClaimKey] ?? null : null;
      const record = state.market.installed?.[id] ?? claimedById ?? claimed;
      if (record === null) {
        // No ledger entry to correct: drop the seat rather than leave a spinner behind.
        setInstall(id, null);
        return;
      }
      const value = typeof version === 'string' && version !== '' ? version : (record.version ?? null);
      const installed = { ...state.market.installed, [id]: { ...record, version: value } };
      const installs = { ...state.market.installs };
      if (runtime === null) delete installs[id];
      else installs[id] = { state: 'installed', path: record.path ?? '', version: value };
      const patch = { installed, installs, installedDirty: true };
      if (claimed !== null) {
        const keptClaims = {};
        for (const [key, entry] of Object.entries(claims)) {
          if (key !== claimKey) keptClaims[key] = entry;
        }
        patch.claims = keptClaims;
      }
      // The same one-shot consumption for the cross-source table: a claim that outlived its
      // own record would let the card read the old copy after the next tab entry.
      if (claimedById !== null) {
        const keptById = {};
        for (const [key, entry] of Object.entries(claimsById)) {
          if (key !== stableClaimKey) keptById[key] = entry;
        }
        patch.claimsById = keptById;
      }
      setMarket(patch);
    },
    /**
     * The update failed: the card keeps its place and explains itself, with a retry.
     *
     * The seat carries `mode: 'update'`, so the retry re-enters the update dialog instead of
     * the install one - falling back to "install" would ask the route to write a directory that
     * already exists.
     * @param {string} id - the item's market key.
     * @param {string} reason - localized reason, empty for "nothing to say".
     * @returns {void}
     */
    marketUpdateFail: (id, reason) => {
      setInstall(id, {
        state: 'failed',
        reason: typeof reason === 'string' ? reason : '',
        mode: 'update',
      });
    },
    /**
     * Remember the list's scroll offset before the detail view replaces it.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    marketSetScroll: (top) => {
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
     *
     * Only `installedReady` moves. `installed` keeps the entries it has - a stale map is
     * better than a blank one, and the next visit to the market tab reads it again. This is
     * deliberately not `installedDirty`, which only makes the list re-scan.
     * @returns {void}
     */
    marketInstalledStale: () => {
      setMarket({ installedReady: false });
    },
    /**
     * A local directory was added as a skill.
     *
     * One event, one field: the toast seat `install-ok` already uses (same kind, so the
     * toast host needs no new branch and `notice.kind` stays at three values), and nothing
     * else - an added skill is not a market item, so `installed`/`installs` must not grow an
     * entry that the market cards would then have to explain. The list re-scan is the
     * page's explicit follow-up, never an implied one.
     * @param {{name?: string, path?: string}} applied - the route's answer: the skill's name
     *   and the directory it now occupies.
     * @returns {void}
     */
    addApplied: (applied) => {
      seq += 1;
      set({
        notice: {
          kind: 'install-ok',
          name: typeof applied?.name === 'string' ? applied.name : '',
          path: typeof applied?.path === 'string' ? applied.path : '',
          code: '',
          message: '',
          seq,
        },
      });
    },
  };
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    actions,
  };
}

/** The one store the panel, the toast host, and the next page visit share. */
export const store = createStore();
