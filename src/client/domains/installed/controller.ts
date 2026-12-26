/**
 * The installed-tab controller: async orchestration for list reads, detail reads, row
 * toggles, updates, add/remove flows and the refresh round. No React: the page subscribes
 * to its tiny view snapshot (`refreshing`, the add dialog state, `updatingKey`, `deletingKey`)
 * through `subscribeView` / `getView`.
 */
import { reasonKeyOf, updateFailText } from '../market/model.ts';
import { marketKeyOf } from '../market/model.ts';
import {
  identityOf,
  reasonText,
  rowKey,
  switchMode,
  TAB_INSTALLED,
  toGroups,
} from './model.ts';

/** How long the refresh indicator stays up, so a fast reload does not flicker. */
export const MIN_INDICATOR_MS = 400;

/** How long the add dialog's first busy label holds before it moves on to the clone. */
export const ADD_SLOW_MS = 800;

/** The add dialog at rest: one shape for opening it and for closing it again. */
export function idleAdd(open: any) {
  return {
    open,
    value: '',
    status: 'idle',
    code: null,
    params: null,
    result: null,
    slow: false,
    data: null,
  };
}

/**
 * Create the installed-tab controller.
 * @param {any} deps - `{store, api, t, updates, coordinatorRef, now}`.
 * @returns {any} the controller.
 */
export function createInstalledController({ store, api, t, updates, coordinatorRef, now = Date.now }: any) {
  let disposed = false;
  let busy = false;
  /** Reloads requested while `busy` was held, coalesced into one follow-up read. */
  let pendingReload: any = null;
  /** Generation token of the detail-content request. */
  let detailSeq = 0;
  /** Request sequence of the add dialog. */
  let addSeq = 0;
  /** The 800 ms add timer currently owned by the dialog. */
  let addSlowTimer: any = null;

  let view: any = {
    refreshing: false,
    add: idleAdd(false),
    updatingKey: null,
    deletingKey: null,
    expandedVersions: false,
    updateTarget: null,
    deleteOpen: false,
  };
  const viewListeners = new Set<any>();
  const emitView = () => {
    for (const listener of [...viewListeners]) listener();
  };
  const setView = (patch: any) => {
    view = { ...view, ...patch };
    emitView();
  };

  /** Run the list read one dropped `load()` was waiting for, after the slot is released. */
  function drainPendingReload() {
    const pending = pendingReload;
    if (pending === null) return;
    pendingReload = null;
    const settle = (result: any) => {
      for (const resolve of pending.waiters) resolve(result);
    };
    void load(pending.mode).then(settle, () => settle(null));
  }

  /**
   * One list read. No flags and no guard: whoever is running owns the indicator and the floor.
   * @param {'initial'|'refresh'} mode - whether a failure keeps the old answer.
   * @returns {Promise<{code: string, message: string}|null>} the failure, or null.
   */
  async function readList(mode: any) {
    const previous = store.getSnapshot().payload;
    store.actions.loading();
    try {
      const payload = await api.list();
      if (disposed) return null;
      store.actions.ready(payload);
      return null;
    } catch (error: any) {
      if (disposed) return null;
      const failed = { code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' };
      if (mode === 'refresh' && previous !== null) store.actions.refreshFailed(failed);
      else store.actions.failed(failed);
      return failed;
    }
  }

  /**
   * Re-read the list on its own: the post-write paths use this.
   * @param {'initial'|'refresh'} mode - see `readList`.
   * @returns {Promise<{code: string, message: string}|null>} the failure, or null.
   */
  async function load(mode: any) {
    if (disposed) return null;
    if (busy) {
      const pending = pendingReload ?? { mode, waiters: [] };
      if (mode === 'refresh') pending.mode = 'refresh';
      pendingReload = pending;
      return new Promise((resolve) => { pending.waiters.push(resolve); });
    }
    busy = true;
    const startedAt = now();
    if (mode === 'refresh') setView({ refreshing: true });
    try {
      return await readList(mode);
    } finally {
      if (mode === 'refresh') {
        const elapsed = now() - startedAt;
        if (elapsed < MIN_INDICATOR_MS) {
          await new Promise((resolve) => setTimeout(resolve, MIN_INDICATOR_MS - elapsed));
        }
        setView({ refreshing: false });
      }
      busy = false;
      drainPendingReload();
    }
  }

  /**
   * Read one skill's detail text.
   * @param {any} row - the row whose text to read.
   * @param {Promise<any>} [inFlight] - a request the prefetch already started.
   * @returns {Promise<void>}
   */
  async function loadDetail(row: any, inFlight?: any) {
    if (disposed) return;
    const key = rowKey(row);
    const seq = detailSeq + 1;
    detailSeq = seq;
    store.actions.detailLoading(key);
    try {
      // `inFlight` lets the slow path reuse the request the prefetch already started.
      const data = await (inFlight === undefined ? api.skillDetail({ name: row.name }) : inFlight);
      if (disposed || detailSeq !== seq) return;
      store.actions.detailReady(key, data ?? null);
    } catch (error: any) {
      if (disposed || detailSeq !== seq) return;
      store.actions.detailFailed(key, { code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' });
    }
  }

  /**
   * Open one skill's detail: remember where the list was, then read its text.
   * @param {any} row - the row that was clicked.
   * @param {{compact?: boolean, body?: any, pane?: any}} [els] - scroll containers.
   * @returns {void}
   */
  function openRow(row: any, els: any = {}) {
    if (disposed) return;
    const { compact = false, body = null, pane = null } = els;
    const key = rowKey(row);
    const snap = store.getSnapshot();
    const sameReady = snap.detail?.key === key && snap.detail.status === 'ready';
    if (!sameReady) detailSeq += 1;
    if (store.getSnapshot().pluginDetail !== null) store.actions.closePlugin();
    if (!sameReady) store.actions.openDetail(row);
    updates.ensure(row);
    if (!sameReady) void loadDetail(row);
    if (!compact) {
      if (body !== null && body !== undefined) body.scrollTop = 0;
      if (pane !== null && pane !== undefined) pane.scrollTop = 0;
      store.actions.rememberDetailPaneScroll(0);
    } else if (body !== null && body !== undefined) {
      body.scrollTop = 0;
    }
  }

  /**
   * Open one builtin provider's page.
   * @param {string} key - the provider id.
   * @param {{compact?: boolean, pane?: any}} [els] - scroll containers.
   * @returns {void}
   */
  function openPlugin(key: any, els: any = {}) {
    const { compact = false, pane = null } = els;
    detailSeq += 1;
    if (store.getSnapshot().detail !== null) store.actions.closeDetail();
    store.actions.openPlugin(key);
    if (!compact) {
      if (pane !== null && pane !== undefined) pane.scrollTop = 0;
      store.actions.rememberDetailPaneScroll(0);
    }
  }

  /**
   * Select one sidebar entry (a skill row or a plugin block).
   * @param {any} entry - `{kind:'plugin', block}` or `{kind:'skill', row}`.
   * @param {{compact?: boolean, body?: any, pane?: any, onCompactScroll?: (top: number) => void}} [els]
   *   - scroll containers and the compact-offset callback.
   * @returns {void}
   */
  function selectEntry(entry: any, els: any = {}) {
    const { compact = false, body = null, pane = null, onCompactScroll } = els;
    if (compact) {
      const top = body === null || body === undefined ? 0 : body.scrollTop;
      onCompactScroll?.(Number.isFinite(top) && top > 0 ? top : 0);
    }
    store.actions.detailOriginSet(null);
    if (entry?.kind === 'plugin') openPlugin(entry.block.key, { compact, pane });
    else if (entry?.row !== undefined) openRow(entry.row, { compact, body, pane });
  }

  /**
   * Toggle one row's switch through the right write route.
   * @param {any} row - the row.
   * @param {boolean} enabled - the target state.
   * @returns {Promise<void>}
   */
  async function toggle(row: any, enabled: any) {
    const key = rowKey(row);
    store.actions.pending(key);
    try {
      if (switchMode(row) === 'provider') {
        await api.toggleProvider({ provider: row.provider ?? '', name: row.name, enabled });
      } else {
        await api.toggle({ name: row.name, path: row.path, enabled });
      }
      if (disposed) return;
      store.actions.commit(key, enabled);
    } catch (error: any) {
      if (disposed) return;
      const code = error?.code ?? 'E_UNKNOWN';
      store.actions.fail(key, reasonText(code, error?.message ?? '', t));
    }
  }

  /**
   * Overwrite the open skill with one upstream version, and fold the outcome back.
   * @param {any} row - the row being updated.
   * @param {string} to - the version to install.
   * @returns {Promise<void>} resolves when the outcome has been drawn.
   */
  async function runUpdate(row: any, to: any) {
    const upstream = row?.upstream ?? null;
    if (upstream === null || typeof row?.path !== 'string' || row.path === '') return;
    if (typeof to !== 'string' || to === '') return;
    const identity = marketKeyOf(upstream);
    const key = rowKey(row);
    const answered = store.getSnapshot().checks?.[identity] ?? null;
    const owner = typeof answered?.resolvedOwner === 'string' && answered.resolvedOwner !== ''
      ? answered.resolvedOwner
      : upstream.owner;
    setView({ updatingKey: identity });
    updates.setUpdating(identity);
    store.actions.pending(key);
    try {
      const result = await api.marketUpdate({
        source: upstream.sourceId,
        owner,
        slug: upstream.slug,
        version: to,
        name: row.name,
        path: row.path,
      });
      if (disposed) return;
      const applied = typeof result?.version === 'string' && result.version !== '' ? result.version : to;
      coordinatorRef.current?.installedUpdated({ identity, name: row.name, path: row.path, version: applied });
      store.actions.fail(key, '');
      void loadDetail(row);
      void load('initial').then(() => store.actions.dropStaleVersions());
    } catch (error: any) {
      if (disposed) return;
      const code = typeof error?.code === 'string' ? error.code : 'E_UNKNOWN';
      const from = typeof error?.data?.from === 'string'
        ? error.data.from
        : (typeof row.version === 'string' ? row.version : '');
      const reason = error?.message ?? '';
      if (code === 'E_UPDATE_LOST') {
        store.actions.fail(key, t('detail.updateLost'));
        store.actions.detailFailed(store.getSnapshot().detail?.key ?? key, { code: 'E_NOT_FOUND', message: reason });
        void load('initial');
      } else if (code === 'E_UPDATE_UNCONFIRMED') {
        store.actions.fail(key, t('detail.updateUnknown'));
        store.actions.checkLanded([{ key: identity, phase: 'failed', at: now(), reason: code }]);
        void load('initial');
      } else if (code === 'E_UPDATE_RESTORED') {
        store.actions.fail(key, t('detail.updateRolledBack', { version: from }));
      } else if (code === 'E_INSTALL_IO') {
        store.actions.fail(key, updateFailText(code, t, { version: from, from, to, reason }));
      } else if (code === 'E_ALREADY_UP_TO_DATE') {
        store.actions.fail(key, '');
        store.actions.checkLanded([{ key: identity, phase: 'ready', candidate: to, latest: to, at: now() }]);
      } else {
        const explained = t(reasonKeyOf(code), {
          source: t(`market.source.${upstream.sourceId}`),
          name: row.name,
          path: row.path,
          reason,
        });
        store.actions.fail(key, `${t('detail.updateFailed', { version: to })} ${explained}`);
      }
    } finally {
      setView({ updatingKey: null });
      updates.setUpdating(null);
    }
  }

  /** Open the add dialog on a blank form. @returns {void} */
  function openAdd() {
    addSeq += 1;
    setView({ add: idleAdd(true) });
  }

  /** Close the add dialog; a running request is no longer tracked. @returns {void} */
  function closeAdd() {
    addSeq += 1;
    if (addSlowTimer !== null) clearTimeout(addSlowTimer);
    addSlowTimer = null;
    setView({ add: idleAdd(false) });
  }

  /** Change the add dialog's input value. @param {string} text - the typed spec. @returns {void} */
  function setAddValue(text: any) {
    setView({
      add: {
        ...view.add,
        value: text,
        code: null,
        params: null,
        data: null,
      },
    });
  }

  /** Add one skill from the typed spec and fold the three outcomes back. @returns {Promise<void>} */
  async function runAdd() {
    const add = view.add;
    const spec = add.value.trim();
    if (spec === '' || add.status !== 'idle') return;
    const seq = addSeq + 1;
    addSeq = seq;
    setView({
      add: { ...view.add, status: 'busy', code: null, params: null, slow: false, data: null },
    });
    // A clone answers in seconds, not milliseconds: the one busy label would read as a hang.
    const timer = setTimeout(() => {
      if (addSlowTimer !== timer) return;
      addSlowTimer = null;
      if (addSeq !== seq) return;
      if (view.add.open && view.add.status === 'busy') setView({ add: { ...view.add, slow: true } });
    }, ADD_SLOW_MS);
    addSlowTimer = timer;
    const clearTimer = () => {
      clearTimeout(timer);
      if (addSlowTimer === timer) addSlowTimer = null;
    };
    try {
      const result = await api.addSkill({ spec });
      clearTimer();
      if (disposed) return;
      store.actions.addApplied({ name: result?.name ?? '', path: result?.path ?? '' });
      void load('refresh');
      if (addSeq !== seq) return;
      if (view.add.open) {
        setView({ add: { ...view.add, status: 'done', code: null, params: null, result: result ?? null, slow: false } });
      }
    } catch (error: any) {
      clearTimer();
      if (disposed || addSeq !== seq) return;
      const data = error?.data ?? {};
      if (view.add.open) {
        setView({
          add: {
            ...view.add,
            status: 'idle',
            slow: false,
            code: typeof error?.code === 'string' ? error.code : 'E_UNKNOWN',
            params: {
              name: data.declaredName ?? data.name ?? '',
              path: data.path ?? '',
              reason: error?.message ?? '',
              count: Number.isInteger(data.candidateTotal) ? data.candidateTotal : 0,
            },
            data,
          },
        });
      }
    }
  }

  /**
   * Delete the open skill: close the dialog first, then ask the host.
   * @param {any} row - the row of the open detail.
   * @returns {Promise<void>}
   */
  async function runRemove(row: any) {
    if (row === null || row === undefined) return;
    const key = rowKey(row);
    const path = typeof row.path === 'string' ? row.path : '';
    setView({ deleteOpen: false, deletingKey: key });
    store.actions.pending(key);
    try {
      await api.removeSkill({ name: row.name, path });
      if (disposed) return;
      detailSeq += 1;
      store.actions.closeDetail();
      store.actions.detailCacheClear();
      store.actions.fail(key, '');
      store.actions.marketInstalledStale();
      void load('refresh');
    } catch (error: any) {
      if (disposed) return;
      const code = typeof error?.code === 'string' ? error.code : 'E_UNKNOWN';
      store.actions.fail(key, reasonText(code, error?.message ?? '', t));
      if (code === 'E_NOT_FOUND' || code === 'E_STALE_PATH') void load('refresh');
    } finally {
      if (!disposed) setView({ deletingKey: null });
    }
  }

  /** The user's refresh: one whole round delegated to the updates controller. @returns {Promise<void>} */
  async function refreshAll() {
    if (disposed || busy) return;
    busy = true;
    setView({ refreshing: true });
    const startedAt = now();
    try {
      await updates.refresh({ reload: () => readList('refresh') });
    } finally {
      const elapsed = now() - startedAt;
      if (elapsed < MIN_INDICATOR_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_INDICATOR_MS - elapsed));
      }
      setView({ refreshing: false });
      busy = false;
      drainPendingReload();
    }
  }

  /** Whether a refresh round is running. @returns {boolean} true while busy. */
  function isRefreshing() {
    return busy;
  }

  /** Locate the installed row for a market ledger record by its host-given name. @param {any} record - ledger record. @returns {any} the row, or null. */
  function findInstalledRow(record: any) {
    const name = typeof record?.name === 'string' ? record.name : '';
    if (name === '') return null;
    const payload = store.getSnapshot().payload;
    if (payload === null) return null;
    for (const group of toGroups(payload)) {
      const found = group.skills.find((row: any) => row?.name === name);
      if (found !== undefined) return found;
    }
    return null;
  }

  /** Select one tab; a pending row open belongs to the page just left. @param {string} next - tab id. @returns {void} */
  function selectTab(next: any) {
    detailSeq += 1;
    store.actions.detailOriginSet(null);
    store.actions.setTab(next);
  }

  /** Open/close the version list expander. @param {boolean} expanded - the new flag. @returns {void} */
  function setExpanded(expanded: any) {
    setView({ expandedVersions: expanded === true });
  }

  /** Choose the version the update dialog asks about, or close it. @param {string|null} target - the version. @returns {void} */
  function setUpdateTarget(target: any) {
    setView({ updateTarget: typeof target === 'string' && target !== '' ? target : null });
  }

  /** Open/close the delete confirmation. @param {boolean} open - the new flag. @returns {void} */
  function setDeleteOpen(open: any) {
    setView({ deleteOpen: open === true });
  }

  /** Bump the detail generation so a late text answer is dropped. @returns {void} */
  function invalidateDetail() {
    detailSeq += 1;
  }

  /** Clear the selection (back from a detail or plugin page). @returns {void} */
  function clearSelection() {
    detailSeq += 1;
    if (store.getSnapshot().pluginDetail !== null) store.actions.closePlugin();
    else store.actions.closeDetail();
  }

  /** Re-read the detail text of the currently open row. @param {any} row - the row, or null. @returns {void} */
  function retryDetail(row: any) {
    if (row === null || row === undefined) return;
    void loadDetail(row);
  }

  /** The identity whose update is running, or null. @returns {string|null} the identity. */
  function updatingIdentity() {
    return view.updatingKey;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    detailSeq += 1;
    if (addSlowTimer !== null) clearTimeout(addSlowTimer);
    addSlowTimer = null;
    const pending = pendingReload;
    pendingReload = null;
    if (pending !== null) for (const resolve of pending.waiters) resolve(null);
    viewListeners.clear();
  }

  return {
    getView: () => view,
    subscribeView: (listener: any) => {
      viewListeners.add(listener);
      return () => { viewListeners.delete(listener); };
    },
    load,
    readList,
    loadDetail,
    openRow,
    openPlugin,
    selectEntry,
    toggle,
    runUpdate,
    openAdd,
    closeAdd,
    setAddValue,
    runAdd,
    runRemove,
    refreshAll,
    isRefreshing,
    findInstalledRow,
    invalidateDetail,
    selectTab,
    setExpanded,
    setUpdateTarget,
    setDeleteOpen,
    clearSelection,
    retryDetail,
    updatingIdentity,
    dispose,
  };
}

export { TAB_INSTALLED, identityOf };
