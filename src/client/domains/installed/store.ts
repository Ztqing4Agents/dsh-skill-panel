/**
 * The installed-tab slice store: tab, list payload, per-row write state, detail view,
 * sidebar view state, notices and the builtin provider page.
 *
 * The store is created by `createInstalledStore` and composed into the page store by
 * `app/runtime.ts`; it holds no module-level state, so a test can create as many
 * instances as it likes. `notice` sequence numbers come from the composed store through
 * `nextSeq`, because the market slice shares the same toast seat.
 */

/** The tab that lists skills. */
export const TAB_INSTALLED = 'installed';

/** The tab that is a placeholder in this version. */
export const TAB_MARKET = 'market';

/** How many rows of the installed slice are checked against the payload. */
const VIEW_FIELDS = ['tab', 'status', 'payload', 'rows', 'detail', 'pluginDetail', 'checks', 'refreshProgress', 'sidebar'];

/** A fresh installed-tab state: nothing loaded, nothing selected but the default tab. */
export function initialInstalledState() {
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
    pluginDetail: null,
    pluginScrollTop: 0,
  };
}

/**
 * Copy a payload with one row's `enabled` flag replaced.
 * @param {any} payload - current payload.
 * @param {string} key - identity key of the row.
 * @param {boolean} enabled - new flag.
 * @returns {any} new payload.
 */
function withEnabled(payload: any, key: any, enabled: any) {
  if (payload === null || payload === undefined) return payload;
  const groups = Array.isArray(payload.groups) ? payload.groups : [];
  let disabled = 0;
  const nextGroups = groups.map((group: any) => {
    const skills = Array.isArray(group.skills) ? group.skills : [];
    return {
      ...group,
      skills: skills.map((row: any) => {
        if (`${row?.provider ?? ''}#${row?.name ?? ''}` !== key) return row;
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
 * Create one installed-slice store.
 * @param {{nextSeq: () => number, onChange?: () => void}} deps - sequence source and change hook.
 * @returns {{getState: () => any, set: (patch: any) => void, actions: any}} the slice store.
 */
export function createInstalledStore({ nextSeq, onChange = () => {} }: any) {
  let state: any = initialInstalledState();

  const set = (patch: any) => {
    state = { ...state, ...patch };
    onChange();
  };
  const setRow = (key: any, entry: any) => {
    const rows = new Map(state.rows);
    if (entry === null) rows.delete(key);
    else rows.set(key, entry);
    set({ rows });
  };

  const actions = {
    /**
     * Select a tab. Survives leaving the panel because the store does.
     * @param {string} tab - tab id.
     * @returns {void}
     */
    setTab: (tab: any) => {
      set({ tab, ...(tab === TAB_INSTALLED ? {} : { detailOrigin: null }) });
    },
    /**
     * Open one installed skill's detail straight from the market action. Tab, origin and
     * loading detail land in one store update so the tab-entry reset cannot race the open.
     * @param {any} row - the installed row matching the market ledger record.
     * @returns {void}
     */
    openDetailFromMarket: (row: any) => {
      const key = `${row?.provider ?? ''}#${row?.name ?? ''}`;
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
    detailOriginSet: (origin: any) => {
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
     * @param {any} payload - ListPayload.
     * @returns {void}
     */
    ready: (payload: any) => {
      set({ status: 'ready', payload, error: null, detailCache: {} });
    },
    /**
     * A list request failed and there is nothing to show.
     * @param {{code: string, message: string}} error - failure code and note.
     * @returns {void}
     */
    failed: (error: any) => {
      set({ status: 'error', error });
    },
    /**
     * A refresh failed while a payload is still on screen.
     * @param {{code: string, message: string}} error - failure code and note.
     * @returns {void}
     */
    refreshFailed: (error: any) => {
      set({
        status: 'ready',
        error,
        detailCache: {},
        notice: { kind: 'refresh-failed', code: error.code, message: error.message, seq: nextSeq() },
      });
    },
    /**
     * Dismiss the current notice, if it is still the one on screen.
     * @param {number} at - the notice sequence that finished.
     * @returns {void}
     */
    dismissNotice: (at: any) => {
      if (state.notice === null || (at !== undefined && state.notice.seq !== at)) return;
      set({ notice: null });
    },
    /**
     * A row's write started.
     * @param {string} key - identity key.
     * @returns {void}
     */
    pending: (key: any) => {
      setRow(key, { pending: true, reason: null });
    },
    /**
     * A row's write was confirmed by the host.
     * @param {string} key - identity key.
     * @param {boolean} enabled - the state the host confirmed.
     * @returns {void}
     */
    commit: (key: any, enabled: any) => {
      set({ payload: withEnabled(state.payload, key, enabled) });
      setRow(key, null);
    },
    /**
     * A row's write failed: keep the old value and show why.
     * @param {string} key - identity key.
     * @param {string} reason - localized reason.
     * @returns {void}
     */
    fail: (key: any, reason: any) => {
      setRow(key, { pending: false, reason });
    },

    /* ----------------------------------------------------------------- detail */

    /**
     * Show one skill's detail view. The list is left exactly as it is: the facts come from
     * the row the page still holds, and only the text is fetched.
     * A ready text in `detailCache` opens straight into its final state; no second read.
     * @param {any} row - the row that was opened.
     * @param {any} [data] - prefetched text (or `{error}`), when the page already has it.
     * @returns {void}
     */
    openDetail: (row: any, data: any) => {
      const key = `${row?.provider ?? ''}#${row?.name ?? ''}`;
      const cached = state.detailCache[key];
      if (data === undefined && cached !== undefined && cached !== null) {
        set({ detail: { key, status: 'ready', data: cached, code: null } });
        return;
      }
      const text = data === undefined
        ? { key, status: 'loading', data: null, code: null }
        : (data?.error === undefined
          ? { key, status: 'ready', data: data ?? null, code: null }
          : { key, status: 'error', data: null, code: data.error?.code ?? null });
      set({ detail: text });
    },
    /**
     * Remember where the list was, read with the rows still on screen.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    rememberDetailScroll: (top: any) => {
      set({ detailScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /**
     * Remember the desktop detail pane's scroll offset across page remounts.
     * @param {number} top - scroll offset in pixels.
     * @returns {void}
     */
    rememberDetailPaneScroll: (top: any) => {
      set({ detailPaneScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /** Drop every cached ready skill text (refresh, update, uninstall, list reload). @returns {void} */
    detailCacheClear: () => {
      if (Object.keys(state.detailCache).length === 0) return;
      set({ detailCache: {} });
    },
    /** Drop one cached ready skill text. @param {string} key - rowKey. @returns {void} */
    detailCacheForget: (key: any) => {
      if (!Object.prototype.hasOwnProperty.call(state.detailCache, key)) return;
      const detailCache = { ...state.detailCache };
      delete detailCache[key];
      set({ detailCache });
    },
    /**
     * Remember the sidebar's search text, expanded groups and list offset.
     * @param {any} patch - sidebar view state.
     * @returns {void}
     */
    sidebarSet: (patch: any) => {
      if (patch === null || typeof patch !== 'object') return;
      const sidebar = { ...state.sidebar };
      if (typeof patch.query === 'string') sidebar.query = patch.query;
      if (Array.isArray(patch.expandedGroups)) sidebar.expandedGroups = patch.expandedGroups.filter((key: any) => typeof key === 'string');
      if (patch.scrollTop !== undefined) sidebar.scrollTop = Number.isFinite(patch.scrollTop) && patch.scrollTop > 0 ? patch.scrollTop : 0;
      set({ sidebar });
    },
    /**
     * The text is being (re)read for one skill.
     * @param {string} key - identity key of the detail's row.
     * @returns {void}
     */
    detailLoading: (key: any) => {
      if (state.detail === null || state.detail.key !== key) return;
      set({ detail: { ...state.detail, status: 'loading', data: null, code: null } });
    },
    /**
     * The text route answered.
     * @param {string} key - identity key the request was made for.
     * @param {any} data - SkillContent.
     * @returns {void}
     */
    detailReady: (key: any, data: any) => {
      if (state.detail === null || state.detail.key !== key) return;
      const cache = data === null || data === undefined
        ? state.detailCache
        : { ...state.detailCache, [key]: data };
      set({ detail: { ...state.detail, status: 'ready', data: data ?? null, code: null }, detailCache: cache });
    },
    /**
     * The text route failed. The page keeps the facts and offers a retry.
     * @param {string} key - identity key the request was made for.
     * @param {any} error - failure code and note.
     * @returns {void}
     */
    detailFailed: (key: any, error: any) => {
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
    openPlugin: (provider: any) => {
      set({ pluginDetail: typeof provider === 'string' ? provider : null });
    },
    /**
     * Back to a fresh installed page: no detail, no provider page, no remembered offsets.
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
    rememberPluginScroll: (top: any) => {
      set({ pluginScrollTop: Number.isFinite(top) && top > 0 ? top : 0 });
    },
    /**
     * A local directory was added as a skill: the toast seat `install-ok` already uses.
     * @param {any} applied - the route's answer: the skill's name and its directory.
     * @returns {void}
     */
    addApplied: (applied: any) => {
      set({
        notice: {
          kind: 'install-ok',
          name: typeof applied?.name === 'string' ? applied.name : '',
          path: typeof applied?.path === 'string' ? applied.path : '',
          code: '',
          message: '',
          seq: nextSeq(),
        },
      });
    },
  };

  return {
    getState: () => state,
    set,
    actions,
  };
}

export { VIEW_FIELDS };
