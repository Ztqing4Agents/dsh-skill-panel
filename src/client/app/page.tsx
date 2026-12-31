/**
 * The global page: a thin composition root over the app runtime.
 *
 * Data comes only from props (`store`, `api`, optional `runtime`) so the tree can be
 * rendered to a string in a test without a browser. The installed workspace JSX lives in
 * `domains/installed/workspace.tsx`; the market tab is `domains/market/panel.tsx`; all
 * async work belongs to the controllers and the four cross-slice linkages to the
 * coordinator.
 */
import {
  useCallback, useEffect, useId, useState, useSyncExternalStore,
} from 'react';

import { PageHeader, useAddMenu } from './header.tsx';
import { cn } from '../styles.ts';
import { useCompactViewport, useStoreSelector } from '../shared/hooks.ts';
import { bindAppRuntime } from './runtime.ts';
import type { AppRuntime, AppState, AppStore } from './runtime.ts';
import type { AgentCreator } from '../host-shell/cordis-bridge.ts';
import type { SkillCenterApi } from '../shared/api.ts';
import type { InstalledView } from '../domains/installed/controller.ts';
import type { InstalledRecord, MarketItem, MarketSourceDescriptor, Translate } from '../shared/types.ts';
import { selectSkillsView, skillsViewEqual } from './selectors.ts';
import { installedWorkspace, useInstalledWorkspace } from '../domains/installed/workspace.tsx';
import { MarketPanel } from '../domains/market/panel.tsx';
import { AddSkillDialog } from '../domains/installed/dialogs.tsx';
import { identityTranslate } from '../shared/translate.ts';
import { TAB_INSTALLED, TAB_MARKET, toGroups } from '../domains/installed/model.ts';
import {
  SIDEBAR_DEFAULT,
  readSidebarWidth,
  writeSidebarWidth,
} from '../shared/workspace.ts';

/** A portal needs a document; without one the menu renders in place (string render). */
const CAN_PORTAL = typeof document !== 'undefined';

/** The source slice the page needs: descriptors plus whether they have been loaded. */
interface MarketSourcesSlice {
  sources: MarketSourceDescriptor[];
  sourcesLoaded: boolean;
}

/**
 * Project the dynamic source list out of the composed state.
 * @param {AppState} state - the page store snapshot.
 * @returns {MarketSourcesSlice} the slice.
 */
function selectMarketSources(state: AppState): MarketSourcesSlice {
  return { sources: state.market.sources, sourcesLoaded: state.market.sourcesLoaded };
}

/**
 * Value equality for the source slice.
 * @param {MarketSourcesSlice|null} a - previous slice.
 * @param {MarketSourcesSlice|null} b - next slice.
 * @returns {boolean} true when both fields are identical.
 */
function marketSourcesEqual(a: MarketSourcesSlice | null, b: MarketSourcesSlice | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.sources === b.sources && a.sourcesLoaded === b.sourcesLoaded;
}

/** Props of the skill center page. */
export interface SkillsPageProps {
  t?: Translate;
  store: AppStore;
  api: SkillCenterApi;
  agent?: AgentCreator | null;
  runtime?: AppRuntime;
}

/**
 * Render the skill center page.
 * @param {SkillsPageProps} props - locale seat, page store, API client, optional runtime, and the
 *   Creator seat the add menu's second row drives.
 * @returns {import('react').ReactElement} the page.
 */
export function SkillsPage({ t = identityTranslate, store, api, agent = null, runtime }: SkillsPageProps) {
  const rt = runtime ?? bindAppRuntime({ store, api, t });
  const state = useStoreSelector(store, selectSkillsView, skillsViewEqual);
  const marketSources = useStoreSelector(store, selectMarketSources, marketSourcesEqual);
  const view: InstalledView = useSyncExternalStore(rt.installed.subscribeView, rt.installed.getView, rt.installed.getView);
  const tabsId = useId();
  const compact = useCompactViewport();
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      return readSidebarWidth(typeof window === 'undefined' ? null : window.localStorage);
    } catch {
      return SIDEBAR_DEFAULT;
    }
  });
  const resizeSidebar = useCallback((next: number) => {
    let storage = null;
    try {
      storage = typeof window === 'undefined' ? null : window.localStorage;
    } catch {
      storage = null;
    }
    setSidebarWidth(writeSidebarWidth(storage, next));
  }, []);

  const { bodyRef, detailPaneRef, sidebarListRef, getBody, onCompactScroll } = useInstalledWorkspace({
    store, runtime: rt, state, compact,
  });
  const detailKey = state.detail === null ? null : state.detail.key;
  const addMenu = useAddMenu({ agent, state, detailKey, getBody });

  // One read on first mount when nothing has been loaded yet.
  useEffect(() => {
    if (store.getSnapshot().status !== 'idle') return;
    void rt.installed.load('initial');
  }, [rt, store]);

  // The dynamic source list is read once per session; failure keeps it fail-open.
  useEffect(() => {
    void rt.market.loadSources();
  }, [rt]);

  // Desktop: automatically ask each installed market skill for its versions so an available
  // update lights the sidebar's blue dot. The session-only TTL keeps this from repeating.
  useEffect(() => {
    if (compact || state.tab !== TAB_INSTALLED || state.payload === null) return;
    const rows = toGroups(state.payload).find((group) => group.key === 'installed')?.skills ?? [];
    for (const row of rows) rt.updates.ensure(row);
  }, [compact, rt, state.payload, state.tab, marketSources.sourcesLoaded]);

  // Another skill (or the list) means the expander and both dialogs start closed.
  useEffect(() => {
    rt.installed.setExpanded(false);
    rt.installed.setUpdateTarget(null);
    rt.installed.setDeleteOpen(false);
  }, [detailKey, rt]);

  const showsInstalled = state.tab === TAB_INSTALLED;
  const add = view.add;
  const progress = state.refreshProgress;
  const phase = progress === null ? null : (progress.phase === 'checking' ? 'checking' : 'loading');
  const countText = phase === 'checking' && progress !== null ? t('page.refreshCount', { current: progress.current, total: progress.total }) : null;
  const announcement = phase === 'checking' && progress !== null
    ? t('page.refreshChecking', { current: progress.current, total: progress.total })
    : (phase === 'loading' ? t('page.loading') : null);

  return (
    <section className={cn('page')} data-skc-panel="" aria-busy={state.status === 'loading' || view.refreshing}>
      <div
        className={cn('pageBody')}
        data-skc-body=""
        data-workspace-desktop={showsInstalled && !compact ? '' : undefined}
        ref={bodyRef}
      >
        <PageHeader
          t={t}
          tab={state.tab}
          onTabChange={(next: string) => rt.installed.selectTab(next)}
          tabsId={tabsId}
          showsInstalled={showsInstalled}
          loaded={state.payload !== null}
          refreshing={view.refreshing}
          countText={countText}
          announcement={announcement}
          onRefresh={() => { void rt.installed.refreshAll(); }}
          addBusy={add.status === 'busy'}
          addMenu={addMenu.open}
          onOpenAdd={() => rt.installed.openAdd()}
          onToggleMenu={addMenu.toggle}
          onCloseMenu={addMenu.close}
          agentReady={addMenu.agentReady}
          onStartAgent={addMenu.startAgent}
          canPortal={CAN_PORTAL}
        />
        {showsInstalled ? installedWorkspace({
          t,
          store,
          state,
          view,
          runtime: rt,
          compact,
          sidebarWidth,
          onResizeSidebar: resizeSidebar,
          bodyRef,
          detailPaneRef,
          sidebarListRef,
          onCompactScroll,
          sources: marketSources.sources,
          sourcesLoaded: marketSources.sourcesLoaded,
        }) : (
          <div
            className={cn('tabPanel')}
            role="tabpanel"
            id={`${tabsId}-${TAB_MARKET}-panel`}
            aria-labelledby={`${tabsId}-${TAB_MARKET}`}
          >
            <MarketPanel
              store={store}
              api={api}
              t={t}
              runtime={rt}
              onOpenInstalled={(item: MarketItem, record: InstalledRecord | null | undefined) => rt.coordinator.openInstalledFromMarket(item, record)}
            />
          </div>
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
            onChange={(text: string) => rt.installed.setAddValue(text)}
            onSubmit={() => { void rt.installed.runAdd(); }}
            onClose={() => rt.installed.closeAdd()}
          />
        ) : null}
      </div>
    </section>
  );
}
