/**
 * The installed-tab workspace: sidebar + detail pane, the unified skill detail, the
 * builtin provider page, the welcome state and the failure/loading states.
 *
 * A plain render function (no hooks of its own): the page keeps the hooks, refs and
 * effects, and this module keeps the JSX skeleton so the composition root stays small.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { AppRuntime, AppStore } from '../../app/runtime.ts';
import type { SkillsView } from '../../app/selectors.ts';
import type { InstalledView } from './controller.ts';
import type { MarketSourceDescriptor, SkillRow, Translate } from '../../shared/types.ts';

/** Props of the installed workspace view. */
export interface InstalledWorkspaceProps {
  t: Translate;
  store: AppStore;
  state: SkillsView;
  view: InstalledView;
  runtime: AppRuntime;
  compact: boolean;
  sidebarWidth: number;
  onResizeSidebar: (next: number) => void;
  bodyRef: RefObject<HTMLDivElement | null>;
  detailPaneRef: RefObject<HTMLDivElement | null>;
  sidebarListRef: RefObject<HTMLDivElement | null>;
  onCompactScroll: (top: number) => void;
  sources?: MarketSourceDescriptor[];
  sourcesLoaded?: boolean;
}
import {
  Button,
  IconWarningOutlineRegular,
} from '../../host-shell/primitives.ts';
import {
  DetailPane,
  MasterDetail,
  MobileBackBar,
} from '../../host-shell/master-detail.tsx';
import { cn } from '../../styles.ts';
import { SidebarList } from './sidebar.tsx';
import { InstalledDetail, PluginDetail, WelcomePane } from './detail.tsx';
import {
  TAB_INSTALLED,
  detailStateOf,
  identityOf,
  rowByKey,
  rowKey,
  toGroups,
  toPluginBlocks,
} from './model.ts';

/** Layout effects write scroll offsets before paint; SSR has no DOM, so fall back to useEffect. */
const usePaintEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Own the installed workspace's scroll containers and the scroll-offset ownership rules.
 * @param {{ store: AppStore; runtime: AppRuntime; state: SkillsView; compact: boolean }} input - `{store, runtime, state, compact}`.
 * @returns {{ bodyRef: import('react').RefObject<HTMLDivElement | null>; detailPaneRef: import('react').RefObject<HTMLDivElement | null>; sidebarListRef: import('react').RefObject<HTMLDivElement | null>; getBody: () => HTMLDivElement | null; onCompactScroll: (top: number) => void }} the refs the workspace binds, the body getter and the compact-offset sink.
 */
export function useInstalledWorkspace({ store, runtime, state, compact }: { store: AppStore; runtime: AppRuntime; state: SkillsView; compact: boolean }) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const detailPaneRef = useRef<HTMLDivElement | null>(null);
  const sidebarListRef = useRef<HTMLDivElement | null>(null);
  const compactListScrollTopRef = useRef(0);
  const wasCompactRef = useRef(compact);
  const wasSelectedRef = useRef(false);
  const entered = useRef(false);
  const getBody = useCallback(() => bodyRef.current, []);

  const detailKey = state.detail === null ? null : state.detail.key;
  const showsInstalled = state.tab === TAB_INSTALLED;
  const pluginBlock = state.pluginDetail === null
    ? null
    : (toPluginBlocks(toGroups(state.payload).find((group) => group.key === 'builtin'))
      .find((block) => block.key === state.pluginDetail) ?? null);
  const hasSelection = showsInstalled && (detailKey !== null || pluginBlock !== null);

  // Switching tabs or remounting the page keeps the store's view state intact; only the
  // detail's request sequence resets, and a market-opened detail lands at its top.
  useEffect(() => {
    runtime.installed.invalidateDetail();
    if (state.tab !== TAB_INSTALLED) {
      entered.current = false;
      return;
    }
    if (entered.current) return;
    entered.current = true;
    if (store.getSnapshot().detailOrigin === 'market' && store.getSnapshot().detail !== null) {
      const body = bodyRef.current;
      if (body !== null) body.scrollTop = 0;
      if (!compact) {
        const pane = detailPaneRef.current;
        if (pane !== null) pane.scrollTop = 0;
        store.actions.rememberDetailPaneScroll(0);
      }
    }
  }, [runtime, state.tab, store]);

  // Compact workspace scroll ownership: entering a detail lands at the top; coming back to
  // the list restores the offset captured before the selection. Desktop does nothing here.
  usePaintEffect(() => {
    const body = bodyRef.current;
    const wasCompact = wasCompactRef.current;
    const wasSelected = wasSelectedRef.current;
    wasCompactRef.current = compact;
    wasSelectedRef.current = hasSelection;
    if (!compact && showsInstalled) {
      const pane = detailPaneRef.current;
      if (pane !== null) {
        const top = store.getSnapshot().detailPaneScrollTop;
        pane.scrollTop = Number.isFinite(top) && top > 0 ? top : 0;
      }
      const list = sidebarListRef.current;
      if (list !== null) {
        const top = store.getSnapshot().sidebar.scrollTop;
        list.scrollTop = Number.isFinite(top) && top > 0 ? top : 0;
      }
    }
    if (body === null || !compact) return;
    if (showsInstalled && hasSelection) {
      if (!wasSelected || !wasCompact) body.scrollTop = 0;
      return;
    }
    if (showsInstalled && !hasSelection && wasSelected && wasCompact) {
      const top = compactListScrollTopRef.current;
      body.scrollTop = Number.isFinite(top) && top > 0 ? top : 0;
    }
  }, [compact, hasSelection, showsInstalled, store]);

  return {
    bodyRef,
    detailPaneRef,
    sidebarListRef,
    getBody,
    onCompactScroll: (top: number) => { compactListScrollTopRef.current = top; },
  };
}

/**
 * Render the installed workspace.
 * @param {InstalledWorkspaceProps} props - page state, runtime, view snapshot, refs and sidebar controls.
 * @returns {import('react').ReactElement} the workspace.
 */
export function installedWorkspace(props: InstalledWorkspaceProps) {
  const {
    t, store, state, view, runtime, compact, sidebarWidth, onResizeSidebar,
    bodyRef, detailPaneRef, sidebarListRef, onCompactScroll, sources = [], sourcesLoaded = false,
  } = props;
  const controller = runtime.installed;

  const pluginProvider = state.pluginDetail;
  const pluginBlock = pluginProvider === null
    ? null
    : (toPluginBlocks(toGroups(state.payload).find((group) => group.key === 'builtin'))
      .find((block) => block.key === pluginProvider) ?? null);
  const detailKey = state.detail === null ? null : state.detail.key;
  const detailRow = detailKey === null ? null : rowByKey(state.payload, detailKey);
  const detailStatus = detailKey === null ? 'idle' : detailStateOf(state, detailKey);
  const detailIdentity = detailRow === null ? '' : identityOf(detailRow.upstream);
  const detailCheck = detailIdentity === '' ? null : (state.checks[detailIdentity] ?? null);

  const loadingFirst = state.status === 'loading' && state.payload === null;
  const failedFirst = state.status === 'error' && state.payload === null;
  const groups = toGroups(state.payload);
  const counts = state.payload?.counts;
  const excluded = typeof counts?.excluded === 'number' && Number.isInteger(counts.excluded) ? counts.excluded : 0;
  const hasSelection = detailKey !== null || pluginBlock !== null;
  const selectedEntryId = detailKey !== null ? detailKey : (pluginBlock !== null ? `plugin:${pluginBlock.key}` : null);
  const hasAnySkill = groups.some((group) => group.skills.length > 0);
  const fromMarket = store.getSnapshot().detailOrigin === 'market';

  const selectEntry = (entry: { kind?: string; row?: SkillRow; block?: { key: string } }) => {
    controller.selectEntry(entry, {
      compact,
      body: bodyRef.current,
      pane: detailPaneRef.current,
      onCompactScroll,
    });
  };
  const onToggle = (row: SkillRow, enabled: boolean) => { void controller.toggle(row, enabled); };
  const runUpdate = (row: SkillRow, to: string, onStep?: (step: import('../../shared/types.ts').UpdateStep) => void) =>
    controller.runUpdate(row, to, onStep);
  const runRemove = (row: SkillRow) => { void controller.runRemove(row); };
  const retryDetail = () => controller.retryDetail(detailRow);
  const recheckDetail = (row: SkillRow) => { runtime.updates.recheck(row); };
  const returnToMarket = () => { runtime.coordinator.returnToMarket(); };
  const clearSelection = () => controller.clearSelection();

  return (
    <MasterDetail
      compact={compact}
      sidebarWidth={sidebarWidth}
      sidebar={(
        <SidebarList
          t={t}
          payload={state.payload}
          visuals={state.visuals}
          checks={state.checks}
          selected={selectedEntryId}
          onSelect={selectEntry}
          compact={compact}
          loading={loadingFirst}
          hidden={compact && hasSelection}
          sidebarWidth={sidebarWidth}
          onResizeSidebar={onResizeSidebar}
          sidebarListRef={sidebarListRef}
          sidebarState={state.sidebar}
          onSidebarState={store.actions.sidebarSet}
          footer={excluded > 0 ? t('footer.excluded', { count: excluded }) : null}
          sources={sources}
          sourcesLoaded={sourcesLoaded}
        />
      )}
      detail={(
        <DetailPane
          hidden={compact && !hasSelection}
          paneRef={detailPaneRef}
          onScroll={(event) => {
            if (!compact) store.actions.rememberDetailPaneScroll(event.currentTarget.scrollTop);
          }}
        >
          {compact && hasSelection ? (
            <MobileBackBar
              label={t(fromMarket ? 'market.detailBack' : 'sidebar.backToList')}
              onClick={fromMarket ? returnToMarket : clearSelection}
            />
          ) : null}
          <div className={cn('workspaceContent')} data-empty={!hasSelection || undefined}>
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
                      onClick={() => void controller.load('initial')}
                    >
                      {t('page.retry')}
                    </Button>
                  </div>
                </div>
              </div>
            ) : loadingFirst ? (
              <p className={cn('workspaceLoading')} role="status">{t('page.loading')}</p>
            ) : pluginBlock !== null && detailKey === null ? (
              <PluginDetail
                block={pluginBlock}
                t={t}
                rows={state.rows}
                onToggle={onToggle}
              />
            ) : detailRow !== null ? (
              <InstalledDetail
                detail={state.detail}
                row={detailRow}
                rows={state.rows}
                t={t}
                status={detailStatus}
                check={detailCheck}
                updating={detailIdentity !== '' && view.updatingKey === detailIdentity}
                deleting={view.deletingKey !== null && view.deletingKey === detailKey}
                iconUrl={state.visuals[rowKey(detailRow)]?.iconUrl ?? null}
                title={state.visuals[rowKey(detailRow)]?.title ?? ''}
                expanded={view.expandedVersions}
                updateTarget={view.updateTarget}
                onRetry={retryDetail}
                onToggle={onToggle}
                onCheck={recheckDetail}
                onUpdate={runUpdate}
                onExpand={(next: boolean) => controller.setExpanded(next === true)}
                onUpdatePrompt={(target: string | null) => controller.setUpdateTarget(target)}
                deleteOpen={view.deleteOpen}
                onDeletePrompt={(open: boolean) => controller.setDeleteOpen(open === true)}
                onDelete={(row: SkillRow) => { void runRemove(row); }}
                origin={compact ? null : (fromMarket ? 'market' : null)}
                onBackToMarket={returnToMarket}
                sources={sources}
                sourcesLoaded={sourcesLoaded}
              />
            ) : (
              <WelcomePane hasSkills={hasAnySkill} t={t} />
            )}
          </div>
        </DetailPane>
      )}
    />
  );
}

export { TAB_INSTALLED };
