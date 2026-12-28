/**
 * The installed-tab controller: async orchestration for list reads, detail reads, row
 * toggles, updates, add/remove flows and the refresh round. No React: the page subscribes
 * to its tiny view snapshot (`refreshing`, the add dialog state, `updatingKey`, `deletingKey`)
 * through `subscribeView` / `getView`.
 */
import { marketKeyOf } from '../market/model.ts';
import type { AppStore } from '../../app/runtime.ts';
import type { Coordinator } from '../../app/coordinator.ts';
import type { SkillCenterApi } from '../../shared/api.ts';
import type { AddSkillResult, SkillContent, SkillRow, Translate, UpdateRunResult, UpdateStep } from '../../shared/types.ts';
import type { UpdatesController } from '../updates/controller.ts';

/** A scroll container the controller may reset. */
interface ScrollBox {
  scrollTop: number;
}

/** The add dialog's view state. */
interface AddState {
  open: boolean;
  value: string;
  status: string;
  code: string | null;
  params: { name?: string; path?: string; reason?: string; count?: number } | null;
  result: AddSkillResult | null;
  slow: boolean;
  data: AddFailureData | null;
}

/** The route's own failure data for the add dialog. */
export interface AddFailureData {
  candidates?: unknown[];
  candidateTotal?: unknown;
  owner?: unknown;
  repo?: unknown;
}

/** The installed controller's view snapshot. */
export interface InstalledView {
  refreshing: boolean;
  add: AddState;
  updatingKey: string | null;
  deletingKey: string | null;
  expandedVersions: boolean;
  updateTarget: string | null;
  deleteOpen: boolean;
}

/** One list-read failure. */
interface ReloadResult {
  code: string;
  message: string;
}

/** A queued reload while the slot was held. */
interface PendingReload {
  mode: 'initial' | 'refresh';
  waiters: Array<(result: ReloadResult | null) => void>;
}

/** The error shape the route layer throws. */
interface CodedError {
  code?: string;
  message?: string;
  data?: { from?: string; declaredName?: unknown; name?: unknown; path?: unknown; candidateTotal?: unknown; candidates?: unknown[]; owner?: unknown; repo?: unknown } | null;
}

/** Scroll containers passed with a row/plugin open. */
interface RowElements {
  compact?: boolean;
  body?: ScrollBox | null;
  pane?: ScrollBox | null;
}

/** One sidebar entry. */
interface Entry {
  kind?: string;
  row?: SkillRow;
  block?: { key: string };
}

/** Collaborators of the installed controller. */
export interface InstalledControllerDeps {
  store: AppStore;
  api: SkillCenterApi;
  t: Translate;
  updates: UpdatesController;
  coordinatorRef: { current: Coordinator | null };
  now?: () => number;
}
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
const ADD_SLOW_MS = 800;

/** How long a detail read waits before it shows the skeleton for a cold key. */
export const DETAIL_SKELETON_DELAY_MS = 150;

/** The add dialog at rest: one shape for opening it and for closing it again. */
function idleAdd(open: boolean): AddState {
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
 * @param {InstalledControllerDeps} deps - `{store, api, t, updates, coordinatorRef, now}`.
 * @returns {InstalledController} the controller.
 */
export function createInstalledController({ store, api, t, updates, coordinatorRef, now = Date.now }: InstalledControllerDeps) {
  let disposed = false;
  let busy = false;
  /** Reloads requested while `busy` was held, coalesced into one follow-up read. */
  let pendingReload: PendingReload | null = null;
  /** Generation token of the detail-content request. */
  let detailSeq = 0;
  /** Request sequence of the add dialog. */
  let addSeq = 0;
  /** The 800 ms add timer currently owned by the dialog. */
  let addSlowTimer: ReturnType<typeof setTimeout> | null = null;
  /** The delayed skeleton timer owned by `loadDetail` (null when none is pending). */
  let detailSkeletonTimer: ReturnType<typeof setTimeout> | null = null;

  /** Drop the pending skeleton timer, leaving the current detail generation untouched. */
  const clearDetailSkeletonTimer = () => {
    if (detailSkeletonTimer !== null) clearTimeout(detailSkeletonTimer);
    detailSkeletonTimer = null;
  };

  /** Invalidate the current detail generation and cancel any skeleton it scheduled. */
  const bumpDetailSeq = () => {
    detailSeq += 1;
    clearDetailSkeletonTimer();
  };

  let view: InstalledView = {
    refreshing: false,
    add: idleAdd(false),
    updatingKey: null,
    deletingKey: null,
    expandedVersions: false,
    updateTarget: null,
    deleteOpen: false,
  };
  const viewListeners = new Set<() => void>();
  const emitView = () => {
    for (const listener of [...viewListeners]) listener();
  };
  const setView = (patch: Partial<InstalledView>) => {
    view = { ...view, ...patch };
    emitView();
  };

  /** Run the list read one dropped `load()` was waiting for, after the slot is released. */
  function drainPendingReload() {
    const pending = pendingReload;
    if (pending === null) return;
    pendingReload = null;
    const settle = (result: ReloadResult | null) => {
      for (const resolve of pending.waiters) resolve(result);
    };
    void load(pending.mode).then(settle, () => settle(null));
  }

  /**
   * One list read. No flags and no guard: whoever is running owns the indicator and the floor.
   * @param {'initial'|'refresh'} mode - whether a failure keeps the old answer.
   * @returns {Promise<{code: string, message: string}|null>} the failure, or null.
   */
  async function readList(mode: 'initial' | 'refresh'): Promise<ReloadResult | null> {
    const previous = store.getSnapshot().payload;
    store.actions.loading();
    try {
      const payload = await api.list();
      if (disposed) return null;
      store.actions.ready(payload);
      return null;
    } catch (error: unknown) {
      if (disposed) return null;
      const err = (error ?? {}) as CodedError;
      const failed = { code: err.code ?? 'E_UNKNOWN', message: err.message ?? '' };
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
  async function load(mode: 'initial' | 'refresh'): Promise<ReloadResult | null> {
    if (disposed) return null;
    if (busy) {
      const pending = pendingReload ?? { mode, waiters: [] };
      if (mode === 'refresh') pending.mode = 'refresh';
      pendingReload = pending;
      return new Promise<ReloadResult | null>((resolve) => { pending.waiters.push(resolve); });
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
   * A cold open already carries `detail.status === 'loading'` from `openDetail`, but the
   * skeleton is published only after `DETAIL_SKELETON_DELAY_MS`, so a fast answer never
   * flashes a frame of grey bars. A re-read of ready text (manual refresh / update) switches
   * to loading immediately so the user sees the refresh.
   * @param {SkillRow} row - the row whose text to read.
   * @param {Promise<SkillContent | null>} [inFlight] - a request the prefetch already started.
   * @returns {Promise<void>}
   */
  async function loadDetail(row: SkillRow, inFlight?: Promise<SkillContent | null>): Promise<void> {
    if (disposed) return;
    const key = rowKey(row);
    bumpDetailSeq();
    const seq = detailSeq;
    // A cold `openDetail` already put `detail` into loading; publishing `detailLoading` at
    // once would emit a skeleton frame. Any explicit `loadDetail` or retry (including a
    // re-read of ready text) shows loading immediately.
    const current = store.getSnapshot().detail;
    const skeletonAlreadyShown = current?.key === key && current.status === 'loading';
    if (skeletonAlreadyShown && typeof setTimeout === 'function') {
      detailSkeletonTimer = setTimeout(() => {
        detailSkeletonTimer = null;
        if (disposed || detailSeq !== seq) return;
        store.actions.detailLoading(key);
      }, DETAIL_SKELETON_DELAY_MS);
    } else {
      store.actions.detailLoading(key);
    }
    try {
      // `inFlight` lets the slow path reuse the request the prefetch already started.
      const data = await (inFlight === undefined ? api.skillDetail({ name: row.name }) : inFlight);
      clearDetailSkeletonTimer();
      if (disposed || detailSeq !== seq) return;
      store.actions.detailReady(key, data ?? null);
    } catch (error: unknown) {
      clearDetailSkeletonTimer();
      if (disposed || detailSeq !== seq) return;
      const err = (error ?? {}) as CodedError;
      store.actions.detailFailed(key, { code: err.code ?? 'E_UNKNOWN', message: err.message ?? '' });
    }
  }

  /**
   * Open one skill's detail: remember where the list was, then read its text.
   * @param {SkillRow} row - the row that was clicked.
   * @param {RowElements} [els] - scroll containers.
   * @returns {void}
   */
  function openRow(row: SkillRow, els: RowElements = {}) {
    if (disposed) return;
    const { compact = false, body = null, pane = null } = els;
    const key = rowKey(row);
    bumpDetailSeq();
    if (store.getSnapshot().pluginDetail !== null) store.actions.closePlugin();
    store.actions.openDetail(row);
    const detail = store.getSnapshot().detail;
    updates.ensure(row);
    // `openDetail` promotes a cached ready text straight into `detail`; do not re-read it.
    if (!(detail?.key === key && detail.status === 'ready')) {
      void loadDetail(row);
    }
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
   * @param {RowElements} [els] - scroll containers.
   * @returns {void}
   */
  function openPlugin(key: string, els: RowElements = {}) {
    const { compact = false, pane = null } = els;
    bumpDetailSeq();
    if (store.getSnapshot().detail !== null) store.actions.closeDetail();
    store.actions.openPlugin(key);
    if (!compact) {
      if (pane !== null && pane !== undefined) pane.scrollTop = 0;
      store.actions.rememberDetailPaneScroll(0);
    }
  }

  /**
   * Select one sidebar entry (a skill row or a plugin block).
   * @param {Entry | null | undefined} entry - `{kind:'plugin', block}` or `{kind:'skill', row}`.
   * @param {RowElements & {onCompactScroll?: (top: number) => void}} [els]
   *   - scroll containers and the compact-offset callback.
   * @returns {void}
   */
  function selectEntry(entry: Entry | null | undefined, els: RowElements & { onCompactScroll?: (top: number) => void } = {}) {
    const { compact = false, body = null, pane = null, onCompactScroll } = els;
    if (compact) {
      const top = body === null || body === undefined ? 0 : body.scrollTop;
      onCompactScroll?.(Number.isFinite(top) && top > 0 ? top : 0);
    }
    store.actions.detailOriginSet(null);
    if (entry?.kind === 'plugin') openPlugin(entry.block?.key ?? '', { compact, pane });
    else if (entry?.row !== undefined) openRow(entry.row, { compact, body, pane });
  }

  /**
   * Toggle one row's switch through the right write route.
   * @param {SkillRow} row - the row.
   * @param {boolean} enabled - the target state.
   * @returns {Promise<void>}
   */
  async function toggle(row: SkillRow, enabled: boolean): Promise<void> {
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
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as CodedError;
      const code = err.code ?? 'E_UNKNOWN';
      store.actions.fail(key, reasonText(code, err.message ?? '', t));
    }
  }

  /**
   * Overwrite the open skill with one upstream version, and fold the outcome back.
   * @param {SkillRow} row - the row being updated.
   * @param {string} to - the version to install.
   * @param {(step: UpdateStep) => void} [onStep] - receives each real progress step.
   * @returns {Promise<UpdateRunResult>} the structured outcome the dialog renders.
   */
  async function runUpdate(row: SkillRow, to: string, onStep?: (step: UpdateStep) => void): Promise<UpdateRunResult> {
    const upstream = row?.upstream ?? null;
    const from = typeof row?.version === 'string' ? row.version : '';
    if (upstream === null || typeof row?.path !== 'string' || row.path === '' || typeof to !== 'string' || to === '') {
      return { ok: false, code: 'E_UNKNOWN', message: '', data: null, from, to: typeof to === 'string' ? to : '' };
    }
    const identity = marketKeyOf(upstream);
    const key = rowKey(row);
    const answered = store.getSnapshot().checks?.[identity] ?? null;
    const owner = typeof answered?.resolvedOwner === 'string' && answered.resolvedOwner !== ''
      ? answered.resolvedOwner
      : upstream.owner;
    setView({ updatingKey: identity });
    updates.setUpdating(identity);
    store.actions.pending(key);
    const steps: UpdateStep[] = [];
    try {
      const result = await api.marketUpdateStream({
        source: upstream.sourceId,
        owner,
        slug: upstream.slug,
        version: to,
        name: row.name,
        path: row.path,
      }, (step) => { steps.push(step); onStep?.(step); });
      if (disposed) {
        return { ok: true, version: to, from, to, name: row.name, path: row.path, data: result ?? null, steps };
      }
      const applied = typeof result?.version === 'string' && result.version !== '' ? result.version : to;
      const appliedFrom = typeof result?.from === 'string' && result.from !== '' ? result.from : from;
      coordinatorRef.current?.installedUpdated({ identity, name: row.name, path: row.path, version: applied });
      store.actions.fail(key, '');
      void loadDetail(row);
      void load('initial').then(() => store.actions.dropStaleVersions());
      return { ok: true, version: applied, from: appliedFrom, to, name: row.name, path: row.path, data: result ?? null, steps };
    } catch (error: unknown) {
      if (disposed) {
        return { ok: false, code: 'E_UNKNOWN', message: '', data: null, from, to, steps };
      }
      const err = (error ?? {}) as CodedError;
      const code = typeof err.code === 'string' ? err.code : 'E_UNKNOWN';
      const failedFrom = typeof err.data?.from === 'string' && err.data.from !== ''
        ? err.data.from
        : from;
      const reason = err.message ?? '';
      const failure: UpdateRunResult = {
        ok: false,
        code,
        message: reason,
        data: err.data ?? null,
        from: failedFrom,
        to,
        steps,
      };
      // The dialog owns the error; the row and the detail page stay free of red text.
      store.actions.fail(key, '');
      if (code === 'E_UPDATE_LOST') {
        void load('initial');
      } else if (code === 'E_UPDATE_UNCONFIRMED') {
        store.actions.checkLanded([{ key: identity, phase: 'failed', at: now(), reason: code }]);
        void load('initial');
      } else if (code === 'E_ALREADY_UP_TO_DATE') {
        store.actions.checkLanded([{ key: identity, phase: 'ready', candidate: to, latest: to, at: now() }]);
        void load('initial');
      }
      return failure;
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
  function setAddValue(text: string) {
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
    } catch (error: unknown) {
      clearTimer();
      if (disposed || addSeq !== seq) return;
      const err = (error ?? {}) as CodedError;
      const data = err.data ?? {};
      if (view.add.open) {
        setView({
          add: {
            ...view.add,
            status: 'idle',
            slow: false,
            code: typeof err.code === 'string' ? err.code : 'E_UNKNOWN',
            params: {
              name: typeof data.declaredName === 'string'
                ? data.declaredName
                : (typeof data.name === 'string' ? data.name : ''),
              path: typeof data.path === 'string' ? data.path : '',
              reason: err.message ?? '',
              count: typeof data.candidateTotal === 'number' && Number.isInteger(data.candidateTotal) ? data.candidateTotal : 0,
            },
            data,
          },
        });
      }
    }
  }

  /**
   * Delete the open skill: close the dialog first, then ask the host.
   * @param {SkillRow} row - the row of the open detail.
   * @returns {Promise<void>}
   */
  async function runRemove(row: SkillRow): Promise<void> {
    if (row === null || row === undefined) return;
    const key = rowKey(row);
    const path = typeof row.path === 'string' ? row.path : '';
    setView({ deleteOpen: false, deletingKey: key });
    store.actions.pending(key);
    try {
      await api.removeSkill({ name: row.name, path });
      if (disposed) return;
      bumpDetailSeq();
      store.actions.closeDetail();
      store.actions.detailCacheClear();
      store.actions.fail(key, '');
      store.actions.marketInstalledStale();
      void load('refresh');
    } catch (error: unknown) {
      if (disposed) return;
      const err = (error ?? {}) as CodedError;
      const code = typeof err.code === 'string' ? err.code : 'E_UNKNOWN';
      store.actions.fail(key, reasonText(code, err.message ?? '', t));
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

  /** Locate the installed row for a market ledger record by its host-given name. @param {{ name?: string } | null | undefined} record - ledger record. @returns {SkillRow | null} the row, or null. */
  function findInstalledRow(record: { name?: string } | null | undefined): SkillRow | null {
    const name = typeof record?.name === 'string' ? record.name : '';
    if (name === '') return null;
    const payload = store.getSnapshot().payload;
    if (payload === null) return null;
    for (const group of toGroups(payload)) {
      const found = group.skills.find((row: SkillRow) => row?.name === name);
      if (found !== undefined) return found;
    }
    return null;
  }

  /** Select one tab; a pending row open belongs to the page just left. @param {string} next - tab id. @returns {void} */
  function selectTab(next: string) {
    bumpDetailSeq();
    store.actions.detailOriginSet(null);
    store.actions.setTab(next);
  }

  /** Open/close the version list expander. @param {boolean} expanded - the new flag. @returns {void} */
  function setExpanded(expanded: unknown) {
    setView({ expandedVersions: expanded === true });
  }

  /** Choose the version the update dialog asks about, or close it. @param {string|null} target - the version. @returns {void} */
  function setUpdateTarget(target: unknown) {
    setView({ updateTarget: typeof target === 'string' && target !== '' ? target : null });
  }

  /** Open/close the delete confirmation. @param {boolean} open - the new flag. @returns {void} */
  function setDeleteOpen(open: unknown) {
    setView({ deleteOpen: open === true });
  }

  /** Bump the detail generation so a late text answer is dropped. @returns {void} */
  function invalidateDetail() {
    bumpDetailSeq();
  }

  /** Clear the selection (back from a detail or plugin page). @returns {void} */
  function clearSelection() {
    bumpDetailSeq();
    if (store.getSnapshot().pluginDetail !== null) store.actions.closePlugin();
    else store.actions.closeDetail();
  }

  /** Re-read the detail text of the currently open row. @param {SkillRow | null} row - the row, or null. @returns {void} */
  function retryDetail(row: SkillRow | null) {
    if (row === null || row === undefined) return;
    void loadDetail(row);
  }

  /** The identity whose update is running, or null. @returns {string|null} the identity. */
  function updatingIdentity(): string | null {
    return view.updatingKey;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    bumpDetailSeq();
    if (addSlowTimer !== null) clearTimeout(addSlowTimer);
    addSlowTimer = null;
    const pending = pendingReload;
    pendingReload = null;
    if (pending !== null) for (const resolve of pending.waiters) resolve(null);
    viewListeners.clear();
  }

  return {
    getView: (): InstalledView => view,
    subscribeView: (listener: () => void) => {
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

/** The installed controller's surface. */
export type InstalledController = ReturnType<typeof createInstalledController>;

export { TAB_INSTALLED, identityOf };
