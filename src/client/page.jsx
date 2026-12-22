/**
 * The global page: header, two tabs, three partitions, footer.
 *
 * Data comes only from props (`store`, `api`) so the tree can be rendered to a
 * string in a test without a browser; the header's DOM measurement lives inside
 * `attachHeader`, which a string render never calls.
 */
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Button,
  Menu,
  MenuItemButton,
  SegmentedTabs,
  StateDot,
  Tooltip,
  IconAgentPresetOutlineRegular,
  IconChevronDownOutlineRegular,
  IconDownloadOutlineRegular,
  IconInfoOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';

import { cn } from './styles.js';
import { attachHeader } from './header-scroll.js';
import { useMenuScrollGuard, useStoreSelector } from './hooks.js';
import { InstalledDetail } from './installed-detail.jsx';
import { PluginDetail } from './plugin-detail.jsx';
import { iconBatch, iconSeeds, marketKeyOf, nameSeeds, rowTitleOf } from './market-model.js';
import { MarketPanel } from './market-panel.jsx';
import { selectIconSync, selectSkillsView, skillsViewEqual } from './selectors.js';
import { AddSkillDialog } from './skill-dialogs.jsx';
import { ListSkeleton } from './skeleton.jsx';
import { PluginBlock, SkillRow } from './row.jsx';
import {
  TAB_INSTALLED,
  TAB_MARKET,
  checkPhaseOf,
  detailStateOf,
  detectionTargets,
  groupEmptyKey,
  hasUpdateOf,
  headerUpdateNote,
  identityOf,
  identityTranslate,
  needsVersions,
  reasonText,
  rowByKey,
  rowKey,
  switchMode,
  targetOf,
  toGroups,
  toPluginBlocks,
} from './model.js';
import { reasonKeyOf, updateFailText } from './market-model.js';

/** How long the refresh indicator stays up, so a fast reload does not flicker. */
const MIN_INDICATOR_MS = 400;

/** A portal needs a document; without one the menu renders in place (string render). */
const CAN_PORTAL = typeof document !== 'undefined';

/** The round token `headerUpdateNote` needs to read the cached verdicts as an answer set. */

/** The add dialog at rest: one shape for opening it and for closing it again. */
const idleAdd = (open) => ({
  open,
  value: '',
  status: 'idle',
  code: null,
  params: null,
  result: null,
  slow: false,
  data: null,
});

/**
 * Run the list read one dropped `load()` was waiting for, after the round that held the
 * slot has released it. Every waiter resolves with that read's answer (or null if the
 * read could not run), so a caller chaining work after `load()` stays behind the actual
 * re-read. Clearing the slot first makes the drained round the new owner and lets a
 * later dropped call queue itself for that round's own drain.
 * @param {{current: {mode: 'initial'|'refresh', waiters: Function[]}|null}} pendingReload - the queue ref.
 * @param {Function} load - the page's own load function.
 * @returns {void}
 */
function drainPendingReload(pendingReload, load) {
  const pending = pendingReload.current;
  if (pending === null) return;
  pendingReload.current = null;
  const settle = (result) => {
    for (const resolve of pending.waiters) resolve(result);
  };
  void load(pending.mode).then(settle, () => settle(null));
}

/** Writes land before the frame paints; a string render has no DOM to write to. */
const usePaintEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Run the body of one update check for one identity.
 *
 * The answer is reduced to what the cache stores: the first version is the candidate
 * (newest first is the upstream's own order, never ours), and a list without a usable first
 * row is a failure rather than an empty "up to date".
 * @param {object} api - API client.
 * @param {{key: string, source: string, owner: string, publisherId?: string, slug: string}} target
 *   - the identity, plus the publisher's stable id when this machine recorded one.
 * @returns {Promise<object>} one `checkLanded` entry.
 */
async function askVersions(api, target) {
  try {
    const data = await api.marketVersions({
      source: target.source,
      owner: target.owner,
      // The publisher's stable id, when the record has one: it is what lets the host recognise
      // a renamed namespace on the first tier instead of waiting for a handle to come back
      // around (`docs/contracts/market-routes.md` §3.7.2). An empty value is simply not sent.
      publisherId: target.publisherId,
      slug: target.slug,
    });
    const versions = Array.isArray(data?.versions) ? data.versions : [];
    const candidate = versions.length > 0 && typeof versions[0]?.version === 'string' ? versions[0].version : '';
    return {
      key: target.key,
      phase: candidate === '' ? 'failed' : 'ready',
      candidate: candidate === '' ? null : candidate,
      latest: typeof data?.latest === 'string' ? data.latest : null,
      versions,
      total: Number.isInteger(data?.total) ? data.total : versions.length,
      at: Date.now(),
      reason: candidate === '' ? 'E_NO_VERSIONS' : null,
      // The handle this answer actually belongs to. It equals the one asked about unless the
      // namespace was renamed upstream, and the update dialog and the update request both read
      // it from here - the recorded handle would address a skill that no longer answers.
      resolvedOwner: typeof data?.resolvedOwner === 'string' && data.resolvedOwner !== ''
        ? data.resolvedOwner
        : target.owner,
    };
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : '';
    return {
      key: target.key,
      phase: checkPhaseOf(code),
      at: Date.now(),
      reason: code === '' ? 'E_UNKNOWN' : code,
    };
  }
}

/**
 * Headless icon loop for both tabs. It lives here rather than in `MarketPanel` because
 * the two tab panels are mounted exclusively and the installed tab is the default: a
 * loop inside the market panel would never run for someone who opens the panel and
 * stays on the installed list. One selector (`iconBatch`) and one in-flight flag mean
 * the same identity can never be asked for twice at once. Returns null; only this
 * component re-renders on market changes, not the SkillsPage tree.
 * @param {{store: object, api: object}} props - the page store and API client.
 * @returns {null} nothing.
 */
function IconSync({ store, api }) {
  const sync = useStoreSelector(store, selectIconSync);
  const iconsInFlight = useRef(false);
  useEffect(() => {
    // Seed first, ask later. SkillHub ships its icons inside the list payload, so the
    // market cards never needed a request - but an installed row reads the cache, and
    // nothing used to move the inline URLs into it (a mixed batch then took 7.5s to draw
    // an icon the page already had). Seeding is local, so it returns before the network
    // step; writing the cache re-runs this effect, and *that* pass is the network one.
    // It cannot loop: the seeded keys are skipped by `iconSeeds` from then on.
    // Titles ride along: `market/list` carries `displayName`, which is the market title on
    // SkillHub, so an installed row can show the upstream title before any request. Both
    // seeds are local; writing them re-runs this effect, and that pass is the network one.
    const seeds = iconSeeds(sync.market);
    const titles = nameSeeds(sync.market);
    if (seeds !== null || titles !== null) {
      if (seeds !== null) store.actions.marketIconsSeeded(seeds);
      if (titles !== null) store.actions.marketNamesSeeded(titles);
      return;
    }
    if (iconsInFlight.current) return;
    const batch = iconBatch(sync.payload, sync.market);
    if (batch.length === 0) return;
    iconsInFlight.current = true;
    void (async () => {
      try {
        const data = await api.marketIcons({
          items: batch.map((entry) => ({
            source: entry.sourceId,
            owner: entry.owner,
            publisherId: entry.publisherId,
            slug: entry.slug,
          })),
        });
        const icons = {};
        for (const entry of batch) {
          const url = data?.icons?.[entry.key];
          icons[entry.key] = typeof url === 'string' && url !== '' ? url : null;
        }
        store.actions.marketIconsReady(icons);
        // One response, two maps: a missing title leaves the row on its own name and must
        // never hold back the icons.
        store.actions.marketNamesReady(data?.names ?? null);
      } catch {
        // Silent by design: the tiles keep their letters, nothing is announced.
        store.actions.marketIconsAttempted(batch.map((entry) => entry.key));
      } finally {
        iconsInFlight.current = false;
      }
    })();
  }, [api, sync.payload, sync.market.items, sync.market.icons, sync.market.iconsTried, sync.market.names, store]);
  return null;
}

/**
 * Render the skill center page.
 * @param {{t?: Function, store: object, api: object, agent?: object|null}} props - locale seat,
 *   page store, API client, and the Creator seat the add menu's second row drives.
 * @returns {import('react').ReactElement} the page.
 */
export function SkillsPage({ t = identityTranslate, store, api, agent = null }) {
  const state = useStoreSelector(store, selectSkillsView, skillsViewEqual);
  const tabsId = useId();
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);
  /**
   * Reloads requested while `busy` was held, coalesced into one follow-up read. `mode` is
   * sticky to `'refresh'` (a post-write reload must not downgrade to blanking on failure),
   * and `waiters` resolve once that read finishes.
   * @type {{current: {mode: 'initial'|'refresh', waiters: Function[]}|null}}
   */
  const pendingReload = useRef(null);
  /**
   * Sequence of the row-open intent. A late 150ms fallback or a slow detail response from
   * an earlier row must not replace the detail the user opened since.
   */
  const detailSeqRef = useRef(0);
  const disposeHeader = useRef(null);
  /** The page's scroll container: the detail view reads and restores its offset. */
  const bodyRef = useRef(null);
  /** The scroll container for the menu guard; stable so the guard's effect keeps its listener. */
  const getBody = useCallback(() => bodyRef.current, []);
  /**
   * The 800 ms add timer currently owned by the page. A request keeps its own handle and
   * clears only that handle, so a late callback can never cancel a newer dialog's timer.
   */
  const addSlowTimer = useRef(null);

  useEffect(() => () => {
    detailSeqRef.current += 1;
    disposeHeader.current?.();
    disposeHeader.current = null;
    if (addSlowTimer.current !== null) clearTimeout(addSlowTimer.current);
    addSlowTimer.current = null;
  }, []);

  const headerRef = useCallback((element) => {
    disposeHeader.current?.();
    disposeHeader.current = null;
    if (element !== null && element !== undefined) disposeHeader.current = attachHeader(element);
  }, []);

  /** The identity whose update is running, or null: a check for it would answer for the
   * version being replaced, so `checkVersions` skips it (the host's own guard). */
  const [updatingKey, setUpdatingKey] = useState(null);
  /**
   * The same identity for `checkVersions` to read without taking the state value as a
   * dependency: a version check must not change identity every time an update starts.
   */
  const updatingKeyRef = useRef(null);

  /**
   * One list read. No flags and no guard: whoever is running (a post-write reload, or the
   * refresh round below) owns the indicator and the 400ms floor.
   * @param {'initial'|'refresh'} mode - whether a failure keeps the old answer (refresh) or
   *   takes the page to its error state (initial).
   * @returns {Promise<{code: string, message: string}|null>} the failure, or null.
   */
  const readList = useCallback(async (mode) => {
    const previous = store.getSnapshot().payload;
    store.actions.loading();
    try {
      const payload = await api.list();
      store.actions.ready(payload);
      return null;
    } catch (error) {
      const failed = { code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' };
      if (mode === 'refresh' && previous !== null) store.actions.refreshFailed(failed);
      else store.actions.failed(failed);
      return failed;
    }
  }, [api, store]);

  /**
   * Re-read the list on its own: the post-write paths (install, delete, a stale row) use
   * this. The user's refresh is `refreshAll` below - a different, longer operation.
   * @param {'initial'|'refresh'} mode - see `readList`.
   * When another round holds the slot, the request joins the pending reload instead of
   * being dropped; the returned promise resolves after that follow-up read finishes.
   * @returns {Promise<{code: string, message: string}|null>} the failure, or null.
   */
  const load = useCallback(async (mode) => {
    if (busy.current) {
      const pending = pendingReload.current ?? { mode, waiters: [] };
      if (mode === 'refresh') pending.mode = 'refresh';
      pendingReload.current = pending;
      return new Promise((resolve) => { pending.waiters.push(resolve); });
    }
    busy.current = true;
    const startedAt = Date.now();
    if (mode === 'refresh') setRefreshing(true);
    try {
      return await readList(mode);
    } finally {
      if (mode === 'refresh') {
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_INDICATOR_MS) {
          await new Promise((resolve) => setTimeout(resolve, MIN_INDICATOR_MS - elapsed));
        }
        setRefreshing(false);
      }
      busy.current = false;
      drainPendingReload(pendingReload, load);
    }
  }, [readList]);

  const loadDetail = useCallback(async (row, inFlight) => {
    const key = rowKey(row);
    store.actions.detailLoading(key);
    try {
      // `inFlight` lets the slow path reuse the request the prefetch already started.
      const data = await (inFlight === undefined ? api.skillDetail({ name: row.name }) : inFlight);
      store.actions.detailReady(key, data ?? null);
    } catch (error) {
      store.actions.detailFailed(key, { code: error?.code ?? 'E_UNKNOWN', message: error?.message ?? '' });
    }
  }, [api, store]);

  /**
   * Every identity's in-flight version request, keyed by identity - the host's
   * `versionChecks`. Asking twice for one identity returns the promise already running
   * instead of issuing a second request, so a refresh that walks the list while a row is
   * open costs one request per identity.
   */
  const versionChecks = useRef(new Map());

  /**
   * Write one identity's verdict (the host's `patchVersions`).
   * @param {string} key - the identity.
   * @param {object} check - the verdict to cache.
   * @returns {void}
   */
  const patchVersions = useCallback((key, check) => {
    store.actions.versionsPatch(key, check);
  }, [store]);

  /**
   * Ask one identity for its versions - the host's `checkVersions`, one for one.
   *
   * Three guards, all the host's: an in-flight request for this identity is returned rather
   * than repeated; an identity whose update is running is not asked at all (the answer would
   * describe the version being replaced); and the verdict is written twice - `checking`
   * before the request, the answer after it - so a block can draw its spinner without a
   * round. Nothing here writes the toolbar's progress: that belongs to the refresh round.
   * @param {{key: string, source: string, owner: string, publisherId?: string, slug: string,
   *   installed?: string|null}} target - the identity, plus the version on screen.
   * @returns {Promise<void>} resolves when the answer landed.
   */
  const checkVersions = useCallback((target) => {
    const inFlight = versionChecks.current.get(target.key);
    if (inFlight !== undefined) return inFlight;
    if (updatingKeyRef.current !== null && updatingKeyRef.current === target.key) return Promise.resolve();
    const installed = typeof target.installed === 'string' ? target.installed : null;
    patchVersions(target.key, { key: target.key, phase: 'checking', busy: true, installed });
    const check = askVersions(api, target)
      .then((entry) => { patchVersions(target.key, { ...entry, installed }); })
      .finally(() => { versionChecks.current.delete(target.key); });
    versionChecks.current.set(target.key, check);
    return check;
  }, [api, patchVersions]);

  /**
   * Check every checkable identity, one at a time, reporting the 1-based position **before**
   * each check - the host's `checkAllVersions`. One request at a time in row order, so a slow
   * upstream cannot turn a visit into a burst.
   * @param {(current: number, total: number) => void} report - 1-based position, then count.
   * @returns {Promise<void>} resolves when the last answer landed.
   */
  const checkAllVersions = useCallback(async (report) => {
    // The installed partition is what the header's sentence talks about, so that is what the
    // walk covers - the host's `packages.filter(update === 'registry')` in our own terms.
    const rows = toGroups(store.getSnapshot().payload).find((group) => group.key === 'installed')?.skills ?? [];
    const targets = detectionTargets(rows).map((target) => {
      const row = rows.find((item) => identityOf(item?.upstream) === target.key);
      return { ...target, installed: typeof row?.version === 'string' ? row.version : null };
    });
    for (const [index, target] of targets.entries()) {
      report(index + 1, targets.length);
      await checkVersions(target);
    }
  }, [checkVersions, store]);

  /**
   * Ask about one row's identity, only while this session has **no** answer for it - the
   * host's `ensureVersions` (`versions[name] === undefined`). The age of an answer is never
   * a reason to ask: there is no reuse window here, exactly as on the host.
   * @param {object} row - the row being opened.
   * @returns {void}
   */
  const ensureVersions = useCallback((row) => {
    const upstream = row?.upstream ?? null;
    if (upstream === null || row?.symlink === true) return;
    if (typeof row?.version !== 'string' || row.version === '') return;
    const key = marketKeyOf(upstream);
    if (!needsVersions(store.getSnapshot().checks[key])) return;
    void checkVersions({ ...targetOf(upstream), installed: row.version });
  }, [checkVersions, store]);

  /**
   * Open one skill's detail: remember where the list was, then read its text.
   * @param {object} row - the row that was clicked.
   * @returns {void}
   */
  const openRow = useCallback(async (row) => {
    const seq = detailSeqRef.current + 1;
    detailSeqRef.current = seq;
    const body = bodyRef.current;
    const top = body === null ? 0 : body.scrollTop;
    // Two levels remember two offsets: a row opened from a provider page has to come back to
    // that page, not to the list, so the level it was opened from decides which one to write.
    if (store.getSnapshot().pluginDetail === null) store.actions.rememberDetailScroll(top);
    else store.actions.rememberPluginScroll(top);
    // Read the text before the view changes, for at most 150 ms: a detail that opens on its
    // final text never has a placeholder frame to move everything below the body.
    const raw = api.skillDetail({ name: row.name });
    const settled = raw.then(
      (data) => ({ data: data ?? null }),
      (error) => ({ data: { error: { code: error?.code ?? 'E_UNKNOWN' } } }),
    );
    const late = new Promise((resolve) => { setTimeout(() => resolve(null), 150); });
    const first = await Promise.race([settled, late]);
    if (detailSeqRef.current !== seq) return;
    if (first === null) {
      // Too slow to wait for: show the list's own loading state, reusing the request.
      store.actions.openDetail(row);
      ensureVersions(row);
      void loadDetail(row, raw);
      return;
    }
    store.actions.openDetail(row, first.data);
    // Opening a detail asks this row's versions only while the session has no answer for it -
    // the host's `ensureVersions`, called when a version section mounts.
    ensureVersions(row);
  }, [api, ensureVersions, loadDetail, store]);

  const closeDetail = useCallback(() => {
    detailSeqRef.current += 1;
    store.actions.closeDetail();
  }, [store]);

  const openPlugin = useCallback((key) => {
    detailSeqRef.current += 1;
    const body = bodyRef.current;
    store.actions.rememberDetailScroll(body === null ? 0 : body.scrollTop);
    store.actions.openPlugin(key);
  }, [store]);

  const closePlugin = useCallback(() => {
    // Crash the offset to 0 before the list remounts: the page bar's compact state is derived
    // from this offset and hides the intro, so a header mounted at the provider page's offset
    // would swallow the offset the next effect restores (scroll anchoring pulls it back up).
    const body = bodyRef.current;
    if (body !== null) body.scrollTop = 0;
    store.actions.closePlugin();
  }, [store]);

  useEffect(() => {
    if (store.getSnapshot().status !== 'idle') return;
    void load('initial');
  }, [load, store]);

  // An install writes a new directory into the skills root, so the installed tab has to
  // re-read it - but only when the user actually goes there, and only once.
  useEffect(() => {
    if (state.tab !== TAB_INSTALLED || store.getSnapshot().market.installedDirty !== true) return;
    store.actions.marketClearInstalledDirty();
    void load('initial');
  }, [load, state.tab, store]);

  const onToggle = useCallback(async (row, enabled) => {
    const key = rowKey(row);
    store.actions.pending(key);
    try {
      if (switchMode(row) === 'provider') {
        await api.toggleProvider({ provider: row.provider ?? '', name: row.name, enabled });
      } else {
        await api.toggle({ name: row.name, path: row.path, enabled });
      }
      store.actions.commit(key, enabled);
    } catch (error) {
      const code = error?.code ?? 'E_UNKNOWN';
      store.actions.fail(key, reasonText(code, error?.message ?? '', t));
    }
  }, [api, store, t]);

  /** The version list's expander and the update dialog: view state of one open detail. */
  const [expandedVersions, setExpandedVersions] = useState(false);
  const [updateTarget, setUpdateTarget] = useState(null);
  /**
   * The add dialog's state machine: `idle` / `busy` / `done`, the typed path, the failure
   * code with its placeholders, and the route's answer for the outcome screen. The page
   * owns it because the request is the page's business; the dialog only draws it.
   */
  const [add, setAdd] = useState({
    open: false,
    value: '',
    status: 'idle',
    code: null,
    params: null,
    result: null,
    /** The request has outlived the fast path: the busy label moves on to the clone. */
    slow: false,
  });
  /**
   * Request sequence of the add dialog. Closing or reopening the dialog advances it, so a
   * callback from an earlier submission knows it no longer speaks for the dialog on screen.
   */
  const addSeqRef = useRef(0);
  /** The add toolbar's chevron menu, and the list offset it must put back when it closes. */
  const [addMenu, setAddMenu] = useState(false);
  const { remember: rememberAddMenu, cancel: cancelAddMenu } = useMenuScrollGuard(addMenu, getBody);
  /** The Creator seat failed once: its row stays visible but disabled, with its own hint. */
  const [agentBroken, setAgentBroken] = useState(false);
  /** The delete confirmation, and the identity whose delete is in flight. */
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingKey, setDeletingKey] = useState(null);

  /**
   * Overwrite the open skill with one upstream version, and fold the outcome back.
   *
   * Five endings, three of which only exist after the host touched the directory (restored /
   * lost / unconfirmed): each one leaves the page in the state that disk is actually in, and
   * a rescan follows the two where the list itself may have changed.
   * @param {object} row - the row being updated.
   * @param {string} to - the version to install.
   * @returns {Promise<void>} resolves when the outcome has been drawn.
   */
  const runUpdate = useCallback(async (row, to) => {
    const upstream = row?.upstream ?? null;
    if (upstream === null || typeof row?.path !== 'string' || row.path === '') return;
    if (typeof to !== 'string' || to === '') return;
    const identity = marketKeyOf(upstream);
    const key = rowKey(row);
    // The owner the request must carry is the handle the upstream currently uses, not the one
    // `_meta.json` recorded: it is what the installer derives the package namespace and its lock
    // key from, and the old handle answers 404. The version check just told us which one that is
    // (`resolvedOwner`); without an answer there is no update button on screen, and the recorded
    // handle is then the only thing to fall back to.
    const answered = store.getSnapshot().checks?.[identity] ?? null;
    const owner = typeof answered?.resolvedOwner === 'string' && answered.resolvedOwner !== ''
      ? answered.resolvedOwner
      : upstream.owner;
    updatingKeyRef.current = identity;
    setUpdatingKey(identity);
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
      const applied = typeof result?.version === 'string' && result.version !== '' ? result.version : to;
      store.actions.updateApplied({ identity, name: row.name, path: row.path, version: applied });
      store.actions.fail(key, '');
      // The disk is new; the page still shows the old text, so it is read once more, and the
      // verdicts that answered for the old version are dropped afterwards (the host's
      // `dropStaleVersions`). Both follow-ups are best-effort: the directory answers for itself.
      void loadDetail(row);
      void load('initial').then(() => store.actions.dropStaleVersions());
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'E_UNKNOWN';
      const from = typeof error?.data?.from === 'string'
        ? error.data.from
        : (typeof row.version === 'string' ? row.version : '');
      const reason = error?.message ?? '';
      if (code === 'E_UPDATE_LOST') {
        // The directory is gone and the old copy waits in a backup: this skill is no longer
        // installed, and saying so beats "try again".
        store.actions.fail(key, t('detail.updateLost'));
        store.actions.detailFailed(store.getSnapshot().detail?.key ?? key, { code: 'E_NOT_FOUND', message: reason });
        void load('initial');
      } else if (code === 'E_UPDATE_UNCONFIRMED') {
        store.actions.fail(key, t('detail.updateUnknown'));
        store.actions.checkLanded([{ key: identity, phase: 'failed', at: Date.now(), reason: code }]);
        void load('initial');
      } else if (code === 'E_UPDATE_RESTORED') {
        store.actions.fail(key, t('detail.updateRolledBack', { version: from }));
      } else if (code === 'E_INSTALL_IO') {
        // The old directory could not be moved aside: the update never started, so the sentence
        // is the host's "could not remove / still in use" pair rather than a write failure.
        store.actions.fail(key, updateFailText(code, t, { version: from, from, to, reason }));
      } else if (code === 'E_ALREADY_UP_TO_DATE') {
        store.actions.fail(key, '');
        store.actions.checkLanded([{ key: identity, phase: 'ready', candidate: to, latest: to, at: Date.now() }]);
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
      updatingKeyRef.current = null;
      setUpdatingKey(null);
    }
  }, [api, load, loadDetail, store, t]);

  /** Open the add dialog on a blank form: a finished add is not a template for the next one. */
  const openAdd = useCallback(() => {
    // Reopening retires whatever an earlier submission would still draw into the dialog.
    addSeqRef.current += 1;
    setAdd(idleAdd(true));
  }, []);

  /** Close it. A request still running is not cancelled - it is no longer tracked. */
  const closeAdd = useCallback(() => {
    addSeqRef.current += 1;
    if (addSlowTimer.current !== null) clearTimeout(addSlowTimer.current);
    addSlowTimer.current = null;
    setAdd(idleAdd(false));
  }, []);

  /**
   * Add one skill from the typed spec and fold the three outcomes back.
   *
   * Success keeps the page where it is: the dialog turns into its outcome screen, one toast
   * says where the skill landed, and the list re-reads itself once. A failure puts the form
   * back with the spec still typed and the route's code under the field - the reader fixes
   * it instead of starting over, and a repository with several skills comes back as a list
   * of subdirectories to pick from.
   *
   * Once the dialog was closed or reopened, this submission is stale: the host still
   * finishes the add on disk, but the callback neither redraws the dialog nor reports a
   * failure there. A completed stale add still records its toast and refreshes the list,
   * because the skill really landed.
   * @returns {Promise<void>} resolves when the outcome has been drawn.
   */
  const runAdd = useCallback(async () => {
    const spec = add.value.trim();
    if (spec === '' || add.status !== 'idle') return;
    const seq = addSeqRef.current + 1;
    addSeqRef.current = seq;
    setAdd((current) => ({
      ...current,
      status: 'busy',
      code: null,
      params: null,
      slow: false,
      data: null,
    }));
    // A clone answers in seconds, not milliseconds: the one busy label would read as a hang.
    // The dialog only picks the word; the clock belongs to whoever owns the request.
    const timer = setTimeout(() => {
      if (addSlowTimer.current !== timer) return;
      addSlowTimer.current = null;
      if (addSeqRef.current !== seq) return;
      setAdd((current) => (current.open && current.status === 'busy' ? { ...current, slow: true } : current));
    }, 800);
    addSlowTimer.current = timer;
    // Only this request's timer is cleared, and only the request that owns it lets go of
    // the slot: a late callback must not cancel the timer a newer dialog has already set.
    const clearTimer = () => {
      clearTimeout(timer);
      if (addSlowTimer.current === timer) addSlowTimer.current = null;
    };
    try {
      const result = await api.addSkill({ spec });
      clearTimer();
      // The backend does not cancel a clone when the dialog closes, so a stale success is a
      // skill that landed: the list and the toast agree, the dialog on screen is left alone.
      store.actions.addApplied({ name: result?.name ?? '', path: result?.path ?? '' });
      void load('refresh');
      if (addSeqRef.current !== seq) return;
      // A dialog closed while the request ran stays closed: the skill is on disk either
      // way, and reopening a window the user dismissed is worse than saying nothing.
      setAdd((current) => (current.open
        ? { ...current, status: 'done', code: null, params: null, result: result ?? null, slow: false }
        : current));
    } catch (error) {
      clearTimer();
      // A dialog that is gone or has been reopened must not carry this failure.
      if (addSeqRef.current !== seq) return;
      const data = error?.data ?? {};
      setAdd((current) => (current.open
        ? {
          ...current,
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
        }
        : current));
    }
  }, [add.status, add.value, api, load, store]);

  /**
   * Delete the open skill: close the dialog first, then ask the host.
   *
   * The order is the host's own `confirm()`: a started deletion must never sit under a
   * dialog that still offers to cancel it. Success says nothing - the row disappearing and
   * the page falling back to the list is the message - so no toast is pushed (only a
   * refresh-failure, an install and an update have one).
   * @param {object} row - the row of the open detail.
   * @returns {Promise<void>} resolves when the outcome has been drawn.
   */
  const runRemove = useCallback(async (row) => {
    if (row === null || row === undefined) return;
    const key = rowKey(row);
    const path = typeof row.path === 'string' ? row.path : '';
    setDeleteOpen(false);
    setDeletingKey(key);
    store.actions.pending(key);
    try {
      await api.removeSkill({ name: row.name, path });
      detailSeqRef.current += 1;
      store.actions.closeDetail();
      store.actions.fail(key, '');
      store.actions.marketInstalledStale();
      void load('refresh');
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'E_UNKNOWN';
      // One line, one key: the delete route answers the row-write family's codes
      // (`E_STALE_PATH` / `E_SYMLINK_READONLY` / `E_NOT_WRITABLE` / `E_NOT_FOUND` /
      // `E_DELETE_IO`), so the row's own reason helper is the one that has their sentences.
      store.actions.fail(key, reasonText(code, error?.message ?? '', t));
      // The row, not the request, is what was wrong: re-read the list so the page stops
      // offering a control that cannot work any more.
      if (code === 'E_NOT_FOUND' || code === 'E_STALE_PATH') void load('refresh');
    } finally {
      setDeletingKey(null);
    }
  }, [api, load, store, t]);

  /** The delete dialog's one visible flag: the page owns it, the detail page draws it. */
  const askDelete = useCallback((open) => {
    setDeleteOpen(open === true);
  }, []);

  /** Open the chevron menu, remembering the list offset it will steal back on close. */
  const toggleAddMenu = useCallback(() => {
    if (!addMenu) rememberAddMenu();
    setAddMenu(!addMenu);
  }, [addMenu, rememberAddMenu]);

  /** The chevron's two rows: install a third-party skill, or have an Agent build one. */
  const agentReady = agent?.ready === true && !agentBroken;
  const startAgent = useCallback(() => {
    setAddMenu(false);
    // A seat that refuses - or throws - must not take the panel with it: the row disables
    // itself and says why, and nothing reaches the shell's error overlay.
    let started = false;
    try {
      started = agent?.start?.() === true;
    } catch {
      started = false;
    }
    if (!started) setAgentBroken(true);
  }, [agent]);

  // The provider page is a view of rows the list already holds: no request of its own.
  const pluginProvider = state.pluginDetail;
  const pluginBlock = pluginProvider === null
    ? null
    : (toPluginBlocks(toGroups(state.payload).find((group) => group.key === 'builtin'))
      .find((block) => block.key === pluginProvider) ?? null);
  const detailKey = state.detail === null ? null : state.detail.key;
  const detailRow = detailKey === null ? null : rowByKey(state.payload, detailKey);
  const detailStatus = detailKey === null ? 'idle' : detailStateOf(state, detailKey);
  // The detail's verdict is a read-only projection of the cache: the identity it belongs to
  // outlives the page, and the same entry is read by the list's header as well.
  const detailIdentity = detailRow === null ? '' : identityOf(detailRow.upstream);
  const detailCheck = detailIdentity === '' ? null : (state.checks[detailIdentity] ?? null);
  const retryDetail = useCallback(() => {
    if (detailRow === null) return;
    void loadDetail(detailRow);
  }, [detailRow, loadDetail]);

  // Another skill (or the list) means the expander and both dialogs start closed: none of
  // them describes anything once the row underneath them changed.
  useEffect(() => {
    setExpandedVersions(false);
    setUpdateTarget(null);
    setDeleteOpen(false);
  }, [detailKey]);

  // "Check again" on the version block: this row's identity only, and it ignores the ten
  // minute window - asking again is the whole point of the button. The comparison itself
  // (two strings, equal or not, no ordering) happens where the verdict is drawn.
  const recheckDetail = useCallback((row) => {
    const upstream = row?.upstream ?? null;
    if (upstream === null) return;
    // Same guard as `ensureVersions`: with no version of its own there is nothing to compare,
    // so the block sits on "cannot check" and asking the upstream would answer nothing new.
    if (typeof row?.version !== 'string' || row.version === '') return;
    void checkVersions({ ...targetOf(upstream), installed: row.version });
  }, [checkVersions]);

  // Two moves, both in a paint effect so neither is visible as a jump:
  //   entering the detail -> 0, because the page header is gone and the detail starts at the
  //     breadcrumb (an offset from the list would start it mid-page);
  //   leaving it -> the offset that was read while the rows were still on screen.
  // No request, no smooth scroll: the restore is the frame's first state, as the market does.
  usePaintEffect(() => {
    const body = bodyRef.current;
    if (body === null) return;
    if (detailKey !== null) {
      body.scrollTop = 0;
      return;
    }
    const snapshot = store.getSnapshot();
    // Back on the provider page -> its own offset; back on the list -> the list's. Written
    // unconditionally: 0 means "top", not "leave whatever was there".
    body.scrollTop = snapshot.pluginDetail === null ? snapshot.detailScrollTop : snapshot.pluginScrollTop;
  }, [detailKey, state.pluginDetail, store]);

  // Entering the skills tab always starts on the list - not on the detail or the provider page
  // the last visit stopped at, and not at its offset. Going back *inside* the tab still
  // restores offsets; only leaving and re-entering resets.
  const entered = useRef(false);
  useEffect(() => {
    detailSeqRef.current += 1;
    if (state.tab !== TAB_INSTALLED) {
      entered.current = false;
      return;
    }
    if (entered.current) return;
    entered.current = true;
    store.actions.resetPage();
    const body = bodyRef.current;
    if (body !== null) body.scrollTop = 0;
  }, [state.tab, store]);

  /** Switch the visible tab; any pending row open belongs to the page just left. */
  const selectTab = useCallback((next) => {
    detailSeqRef.current += 1;
    store.actions.setTab(next);
  }, [store]);

  // The add menu's anchor lives in the toolbar, and the toolbar is not on screen whenever
  // the installed list is not: the market tab replaces the whole header row, and the
  // provider page or a skill's own page replaces the list. The open flag is page state and
  // outlives its anchor, so it is dropped at the same moment - a flag left true re-opens
  // the menu by itself when the toolbar is mounted again. The remembered offset goes with
  // it: it belongs to the list this menu was opened on, and keeping it would let the next
  // close pull whatever is on screen back to that offset.
  useEffect(() => {
    if (state.tab === TAB_INSTALLED && detailKey === null && state.pluginDetail === null) return;
    cancelAddMenu();
    setAddMenu(false);
  }, [cancelAddMenu, state.tab, state.pluginDetail, detailKey]);

  const groups = toGroups(state.payload);
  const counts = state.payload?.counts;
  const excluded = Number.isInteger(counts?.excluded) ? counts.excluded : 0;
  const showsInstalled = state.tab === TAB_INSTALLED;
  const installedRows = groups.find((group) => group.key === 'installed')?.skills ?? [];
  // The header's sentence is the host's `updatesNote()`: one span, hidden while the refresh
  // round runs, and silent until every checkable identity has an answer.
  const noteSeat = showsInstalled && state.payload !== null;
  const updateNote = noteSeat ? headerUpdateNote(installedRows, state.checks, state.refreshProgress, t) : null;

  /**
   * The user's refresh, as one operation - the host's `refresh()`:
   * `refreshing` covers `await load()` **and** `await checkAllVersions()`, then the list
   * stage clears its progress, the 400ms floor is topped up, and only then does the button
   * come back. A click while any of that runs is a no-op (the host early-returns too), so
   * there is never a second round racing the first.
   * @returns {Promise<void>} resolves when the whole round is over.
   */
  const refreshAll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    const startedAt = Date.now();
    try {
      detailSeqRef.current += 1;
      store.actions.closeDetail();
      store.actions.progressSet({ phase: 'loading' });
      const failed = await readList('refresh');
      // The list is the authority on which identities exist: verdicts for rows that left, or
      // that answered for another installed version, are dropped before the walk.
      if (failed === null) store.actions.dropStaleVersions();
      // A list that failed to arrive leaves nothing to check: the header already carries the
      // failure sentence, and asking versions for rows we do not have would only spend time.
      if (failed === null) {
        await checkAllVersions((current, total) => {
          store.actions.progressSet({ phase: 'checking', current, total });
        });
      }
    } finally {
      store.actions.progressSet(null);
      const elapsed = Date.now() - startedAt;
      if (elapsed < MIN_INDICATOR_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_INDICATOR_MS - elapsed));
      }
      setRefreshing(false);
      busy.current = false;
      drainPendingReload(pendingReload, load);
    }
  }, [checkAllVersions, load, readList, store]);
  // The host replaces the whole page header when a plugin's detail opens, and the installed
  // detail follows it: breadcrumb first, nothing above it. The market keeps its header and
  // swaps only the grid - that difference is deliberate (host parity is per page).
  const detailOpen = showsInstalled && detailKey !== null;
  // One level below the skill detail: a provider page replaces the page body the same way.
  const pluginOpen = showsInstalled && detailKey === null && pluginBlock !== null;
  const loadingFirst = state.status === 'loading' && state.payload === null;
  const failedFirst = state.status === 'error' && state.payload === null;
  // The add request in flight: both toolbar buttons follow it, and the primary button says
  // what is happening instead of what it would do.
  const addBusy = add.status === 'busy';
  // Two phases while a refresh runs, the host's names for them: `loading` is the list being
  // re-read (our `refreshing` state), `checking` is the version round. The button carries only
  // the short count during `checking` (the long sentence would not fit a 28px button and the
  // host does not put it there either); the status slot swaps its class and speaks both.
  const progress = state.refreshProgress;
  // The round's own stage, both halves written by it: `loading` while the list is re-read,
  // `checking` while the version round walks the rows. Not derived from `refreshing` - that
  // flag now covers the whole round, including the settling 400ms.
  const phase = progress === null ? null : (progress.phase === 'checking' ? 'checking' : 'loading');
  const countText = phase === 'checking' ? t('page.refreshCount', { current: progress.current, total: progress.total }) : null;

  // The builtin partition is shown as one block per provider (the provider is the row's own
  // field); local and installed rows stay exactly as they were.
  const renderGroup = (group) => (
    <section className={cn('group')} data-skc-group={group.key} key={group.key}>
      <div className={cn('groupHead')}>
        <h3 className={cn('groupTitle')}>{t(`group.${group.key}`)}</h3>
      </div>
      {group.skills.length === 0
        ? <p className={cn('empty')}>{t(groupEmptyKey(group.key))}</p>
        : (
          <ul className={cn('cards')}>
            {group.key === 'builtin'
              ? toPluginBlocks(group).map((block) => (
                <PluginBlock key={block.key} block={block} t={t} onOpen={openPlugin} />
              ))
              : group.skills.map((row) => (
                <SkillRow
                  key={rowKey(row)}
                  row={row}
                  t={t}
                  rows={state.rows}
                  onToggle={onToggle}
                  onOpen={openRow}
                  iconUrl={state.visuals[rowKey(row)]?.iconUrl ?? null}
                  title={state.visuals[rowKey(row)]?.title ?? rowTitleOf(row, { names: {} })}
                  hasUpdate={hasUpdateOf(row, state.checks)}
                />
              ))}
          </ul>
        )}
    </section>
  );

  return (
    <section className={cn('page')} data-skc-panel="" aria-busy={state.status === 'loading' || refreshing}>
      <IconSync store={store} api={api} />
      <div className={cn('pageBody')} data-skc-body="" ref={bodyRef}>
        {detailOpen || pluginOpen ? (
          <div className={cn('detailPage')}>
            {/* A window drag region cannot go on the whole card: it would swallow text
                selection and every button. An empty strip with the header's darwin inset
                keeps the window draggable and nothing else. */}
            <div className={cn('detailDrag')} data-window-drag="" />
            {pluginOpen ? (
              <PluginDetail
                block={pluginBlock}
                t={t}
                rows={state.rows}
                onBack={closePlugin}
                onToggle={onToggle}
              />
            ) : (
            <InstalledDetail
              detail={state.detail}
              row={detailRow}
              rows={state.rows}
              t={t}
              status={detailStatus}
              check={detailCheck}
              updating={detailIdentity !== '' && updatingKey === detailIdentity}
              deleting={deletingKey !== null && deletingKey === detailKey}
              iconUrl={detailRow === null ? null : (state.visuals[rowKey(detailRow)]?.iconUrl ?? null)}
              title={detailRow === null ? '' : (state.visuals[rowKey(detailRow)]?.title ?? '')}
              expanded={expandedVersions}
              updateTarget={updateTarget}
              onBack={closeDetail}
              onRetry={retryDetail}
              onToggle={onToggle}
              onCheck={recheckDetail}
              onUpdate={runUpdate}
              onExpand={setExpandedVersions}
              onUpdatePrompt={setUpdateTarget}
              deleteOpen={deleteOpen}
              onDeletePrompt={askDelete}
              onDelete={(row) => void runRemove(row)}
            />
            )}
          </div>
        ) : (
          <Fragment>
            <div
              className={cn('pageBar', 'pageBarWithTabs')}
              data-skc-bar=""
              ref={headerRef}
            >
              <header className={cn('pageHead')} data-window-drag="">
                <div className={cn('pageHeading')}>
                  <h1 className={cn('pageTitle')} data-skc-header-part="title">{t('page.title')}</h1>
                  <div className={cn('pageIntro')} data-skc-header-part="intro">
                    <span>{t('page.intro')}</span>
                    <Tooltip
                      label={t('page.infoDescription')}
                      side="bottom"
                      delayMs={300}
                      maxWidth={300}
                      portal
                      openOnClick
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn('infoButton')}
                        aria-label={t('page.infoLabel')}
                      >
                        <IconInfoOutlineRegular size={11} aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  </div>
                </div>
                {/* The host hides this whole row on its market tab (`hidden={!onInstalled}`),
                    and the market tab here keeps only its own filter toolbar inside the panel:
                    status slot, refresh and add group therefore belong to the installed tab. */}
                {showsInstalled ? (
                  <div
                    className={cn('toolbar')}
                    data-skc-header-part="toolbar"
                  >
                    {/* One span, the host's shape (0.3.0): the class swaps between the visible
                        sentence and the visually hidden live region, and `role="status"` is always
                        on it. While a refresh runs the visible sentence disappears - `updatesNote`
                        answers with `hidden: true` for both stages. */}
                    {updateNote === null ? null : (
                      <span
                        className={cn(updateNote.hidden === true ? 'progressAnnouncement' : 'status')}
                        role="status"
                        data-tone={updateNote.hidden === true ? undefined : (updateNote.tone ?? undefined)}
                      >
                        {updateNote.text}
                      </span>
                    )}
                    <Tooltip
                      label={t('page.refresh')}
                      delayMs={500}
                      focusDelayMs={500}
                      side="bottom"
                      portal
                      disabled={state.payload === null || refreshing}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn('addButton')}
                        aria-label={t('page.refresh')}
                        aria-busy={refreshing}
                        disabled={state.payload === null || refreshing}
                        // One click, one round: list + versions + the settle floor. A click
                        // while it runs is ignored (the button is disabled anyway), which is
                        // the host's early return.
                        onClick={() => void refreshAll()}
                        icon={refreshing
                          ? <StateDot state="ongoing" size={13} />
                          : <IconRefreshOutlineRegular size={13} />}
                      >
                        <span className={cn('toolbarLabel', countText === null ? null : 'refreshCount')}>
                          {countText ?? t('page.refresh')}
                        </span>
                      </Button>
                    </Tooltip>
                    {/* The host's own add group: one primary button that opens the dialog, and a
                        chevron holding the menu of ways to add (we have one - a local directory).
                        Both stay disabled until the list itself is known, because the dialog's
                        only job is to add to that list. */}
                    <span className={cn('addGroup')} role="group" aria-label={t('add.label')}>
                      <Tooltip
                        label={t('add.label')}
                        delayMs={500}
                        focusDelayMs={500}
                        side="bottom"
                        portal
                        disabled={state.payload === null}
                      >
                        <Button
                          variant="primary"
                          size="sm"
                          className={cn('addPrimary')}
                          aria-label={t('add.label')}
                          aria-busy={addBusy}
                          disabled={state.payload === null || addBusy}
                          onClick={openAdd}
                          icon={<IconPlusOutlineRegular size={13} />}
                        >
                          <span className={cn('toolbarLabel')}>{t(addBusy ? 'add.busy' : 'add.label')}</span>
                        </Button>
                      </Tooltip>
                      <Menu
                        open={addMenu}
                        onClose={() => setAddMenu(false)}
                        align="end"
                        portal={CAN_PORTAL}
                        autoFocus
                        listClassName={cn('addMenu')}
                        anchor={(
                          <Button
                            variant="primary"
                            size="sm"
                            className={cn('addMore')}
                            aria-haspopup="menu"
                            aria-expanded={addMenu}
                            aria-label={t('add.chooseMethod')}
                            // Not `addBusy`: primitives' `refocusAnchor` skips a disabled
                            // trigger, so a menu closed mid-add would leave focus on the body.
                            // The add's own state is spoken by the primary button's aria-busy.
                            disabled={state.payload === null}
                            onClick={toggleAddMenu}
                            onKeyDown={(event) => {
                              // The host's chevron opens on ArrowDown as well as on click, and the
                              // menu's own keys only work once it is open - opening it is the
                              // owner's job. Same path as the click, so the scroll compensation
                              // still records where the list was before the menu takes focus.
                              if (addMenu || event.key !== 'ArrowDown') return;
                              event.preventDefault();
                              toggleAddMenu();
                            }}
                          >
                            <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
                          </Button>
                        )}
                      >
                        {/* The host's own two-row menu, one row per way to get a skill: it is
                            installed, or it is created here. The rows carry the title and a
                            one-line hint each; the pick closes the menu first. */}
                        <MenuItemButton
                          icon={<IconDownloadOutlineRegular size={14} />}
                          onSelect={() => {
                            setAddMenu(false);
                            openAdd();
                          }}
                        >
                          <span className={cn('addMenuItem')}>
                            <span>{t('add.fromPath')}</span>
                            <span className={cn('addMenuDescription')}>{t('add.fromPathHint')}</span>
                          </span>
                        </MenuItemButton>
                        <MenuItemButton
                          icon={<IconAgentPresetOutlineRegular size={14} />}
                          disabled={!agentReady}
                          onSelect={startAgent}
                        >
                          <span className={cn('addMenuItem')}>
                            <span>{t('add.createWithAgent')}</span>
                            <span className={cn('addMenuDescription')}>
                              {t(agentReady ? 'add.createWithAgentHint' : 'add.createWithAgentOff')}
                            </span>
                          </span>
                        </MenuItemButton>
                      </Menu>
                    </span>
                  </div>
                ) : null}
                <div className={cn('pageTabs')} data-skc-header-part="tabs">
                  <SegmentedTabs
                    size="sm"
                    className={cn('pageTabList')}
                    label={t('tabs.label')}
                    value={state.tab}
                    onChange={selectTab}
                    items={[
                      {
                        value: TAB_INSTALLED,
                        label: t('tabs.installed'),
                        id: `${tabsId}-${TAB_INSTALLED}`,
                        panelId: `${tabsId}-${TAB_INSTALLED}-panel`,
                      },
                      {
                        value: TAB_MARKET,
                        label: t('tabs.market'),
                        id: `${tabsId}-${TAB_MARKET}`,
                        panelId: `${tabsId}-${TAB_MARKET}-panel`,
                      },
                    ]}
                  />
                </div>
              </header>
            </div>
            {showsInstalled ? (
              <div
                className={cn('installedPanel')}
                role="tabpanel"
                id={`${tabsId}-${TAB_INSTALLED}-panel`}
                aria-labelledby={`${tabsId}-${TAB_INSTALLED}`}
              >
                {loadingFirst ? <ListSkeleton label={t('page.loading')} /> : null}
                {failedFirst ? (
                  <div className={cn('failure')}>
                    <IconWarningOutlineRegular className={cn('failureIcon')} />
                    <div className={cn('failureBody')}>
                      <div className={cn('failureHead')}>
                        <p className={cn('failureText')} role="alert">{t('page.error')}</p>
                        <Button
                          variant="outline"
                          size="sm"
                          className={cn('failureRetry')}
                          onClick={() => void load('initial')}
                        >
                          {t('page.retry')}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
                {state.payload === null ? null : (
                  <Fragment>
                    {groups.map(renderGroup)}
                    {excluded > 0 ? <p className={cn('footer')}>{t('footer.excluded', { count: excluded })}</p> : null}
                  </Fragment>
                )}
                {add.open ? (
                  <AddSkillDialog
                    t={t}
                    status={add.status}
                    value={add.value}
                    code={add.code}
                    params={add.params}
                    result={add.result}
                    slow={add.slow}
                    data={add.data}
                    onChange={(text) => setAdd((current) => ({
                      ...current,
                      value: text,
                      // A rewritten spec or a retyped one is a new attempt: the refusal and
                      // the candidate list described the old one.
                      code: null,
                      params: null,
                      data: null,
                    }))}
                    onSubmit={() => void runAdd()}
                    onClose={closeAdd}
                  />
                ) : null}
              </div>
            ) : (
              <div
                className={cn('tabPanel')}
                role="tabpanel"
                id={`${tabsId}-${TAB_MARKET}-panel`}
                aria-labelledby={`${tabsId}-${TAB_MARKET}`}
              >
                <MarketPanel store={store} api={api} t={t} />
              </div>
            )}
          </Fragment>
        )}
      </div>
    </section>
  );
}
