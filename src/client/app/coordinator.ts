/**
 * The app coordinator: the four cross-slice linkages that used to live inside the page
 * component's effects and callbacks.
 *
 *   1. a market install marks the installed tab dirty → re-read the list once when that
 *      tab is (or becomes) the visible one;
 *   2. an installed or market update lands → the updates cache, payload row, detail cache
 *      and notice are written in one atomic store update (`updateApplied`);
 *   3. the shell's active locale switches → the market slice's locale follows;
 *   4. the market's installed/latest action opens the installed detail, and the detail's
 *      "back to market" restores the market tab and its scroll offset.
 */
import {
  TAB_INSTALLED,
  TAB_MARKET,
  rowByKey,
  toGroups,
  toPluginBlocks,
} from '../domains/installed/model.ts';

/**
 * Create the coordinator.
 * @param {any} deps - `{store, installed, market, updates}`.
 * @returns {any} the coordinator.
 */
export function createCoordinator({ store, installed, market, updates }: any) {
  let unsubscribe: any = null;
  let disposed = false;

  /**
   * Follow the store: the dirty flag of the market slice is consumed by the installed
   * list exactly once, and only while the installed tab is the visible one.
   * @returns {void}
   */
  function onStoreChange() {
    if (disposed) return;
    const state = store.getSnapshot();
    // The list is the authority: a reload that no longer carries the selected row or the
    // builtin package falls back to the welcome pane instead of a dead detail.
    if (state.payload !== null) {
      if (state.detail !== null && rowByKey(state.payload, state.detail.key) === null) {
        installed.invalidateDetail();
        store.actions.closeDetail();
      }
      if (state.pluginDetail !== null) {
        const exists = toPluginBlocks(toGroups(state.payload).find((group) => group.key === 'builtin'))
          .some((block) => block.key === state.pluginDetail);
        if (!exists) store.actions.closePlugin();
      }
    }
    if (state.tab !== TAB_INSTALLED || state.market.installedDirty !== true) return;
    store.actions.marketClearInstalledDirty();
    void installed.load('initial');
  }

  /** @returns {void} */
  function attach() {
    if (unsubscribe !== null || disposed) return;
    unsubscribe = store.subscribe(onStoreChange);
    onStoreChange();
  }

  /**
   * An installed-tab update landed.
   * @param {any} applied - `{identity, name, path?, version, fromIdentity?}`.
   * @returns {void}
   */
  function installedUpdated(applied: any) {
    if (disposed) return;
    store.actions.updateApplied(applied);
  }

  /**
   * A market-card update landed.
   * @param {any} applied - `{identity, name, path?, version, fromIdentity?}`.
   * @returns {void}
   */
  function marketUpdated(applied: any) {
    if (disposed) return;
    store.actions.updateApplied(applied);
  }

  /**
   * The shell's active locale changed (or was read for the first time).
   * @param {string} locale - the active locale id.
   * @returns {void}
   */
  function setLocale(locale: any) {
    if (disposed) return;
    store.actions.marketLocale(locale);
  }

  /**
   * Open one installed skill's detail from a market card: close the market detail, find the
   * installed row (re-reading the list once when it is missing), then land the tab, origin,
   * loading detail and the version check together.
   * @param {any} item - the market item that was clicked.
   * @param {any} record - the ledger record the card resolved.
   * @returns {void}
   */
  function openInstalledFromMarket(item: any, record: any) {
    if (disposed) return;
    const open = (row: any) => {
      store.actions.marketDetailClose();
      store.actions.openDetailFromMarket(row);
      updates.ensure(row);
      void installed.loadDetail(row);
    };
    const row = installed.findInstalledRow(record);
    if (row !== null) {
      open(row);
      return;
    }
    if (record === null || record === undefined) return;
    void installed.load('refresh').then(() => {
      if (disposed) return;
      if (store.getSnapshot().tab !== TAB_MARKET) return;
      const found = installed.findInstalledRow(record);
      if (found !== null) open(found);
    });
  }

  /**
   * Return from a market-opened installed detail to the market list at its old offset.
   * @returns {void}
   */
  function returnToMarket() {
    if (disposed) return;
    installed.invalidateDetail();
    store.actions.closeDetail();
    store.actions.setTab(TAB_MARKET);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (unsubscribe !== null) {
      unsubscribe();
      unsubscribe = null;
    }
  }

  return {
    attach,
    installedUpdated,
    marketUpdated,
    setLocale,
    openInstalledFromMarket,
    returnToMarket,
    dispose,
  };
}
