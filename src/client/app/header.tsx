/**
 * The page header wrapper: translates the chrome's labels and tabs, then renders the
 * pure `PageChrome` shell from `host-shell/`.
 *
 * The bar owns the page title, the underline tabs and the installed-tab toolbar.
 * Everything is pure props: the page keeps the store, the refresh round and the add
 * dialog; this component only draws the host's shape and forwards clicks.
 */
import { useCallback, useEffect, useState } from 'react';
import { PageChrome } from '../host-shell/page-chrome.tsx';
import { TAB_INSTALLED, TAB_MARKET } from '../domains/installed/model.ts';
import { useMenuScrollGuard } from '../shared/hooks.ts';
import type { ScrollBody } from '../shared/hooks.ts';
import type { AgentCreator } from '../host-shell/cordis-bridge.ts';
import type { SkillsView } from './selectors.ts';
import type { Translate } from '../shared/types.ts';

/** Props of the add-menu hook. */
export interface AddMenuInput {
  agent?: AgentCreator | null;
  state: SkillsView;
  detailKey: string | null;
  getBody: () => ScrollBody | null;
}

/** Props of the page header. */
export interface PageHeaderProps {
  t: Translate;
  tab: string;
  onTabChange: (next: string) => void;
  tabsId: string;
  showsInstalled: boolean;
  loaded: boolean;
  refreshing: boolean;
  countText: string | null;
  announcement: string | null;
  onRefresh: () => void;
  addBusy: boolean;
  addMenu: boolean;
  onOpenAdd: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  agentReady: boolean;
  onStartAgent: () => void;
  canPortal: boolean;
}

/**
 * The add menu's open state and the Creator seat it can start.
 * @param {AddMenuInput} input - `{agent, state, detailKey, getBody}`.
 * @returns {{ open: boolean; toggle: () => void; close: () => void; agentReady: boolean; startAgent: () => void }} `{open, toggle, close, agentReady, startAgent}`.
 */
export function useAddMenu({ agent, state, detailKey, getBody }: AddMenuInput) {
  const [open, setOpen] = useState(false);
  const { remember, cancel } = useMenuScrollGuard(open, getBody);
  const [agentBroken, setAgentBroken] = useState(false);

  // The add menu's anchor lives in the toolbar, which is not on screen whenever the
  // installed list is not: drop the open flag at the same moment and forget its offset.
  useEffect(() => {
    if (state.tab === TAB_INSTALLED && detailKey === null && state.pluginDetail === null) return;
    cancel();
    setOpen(false);
  }, [cancel, state.tab, state.pluginDetail, detailKey]);

  const toggle = useCallback(() => {
    if (!open) remember();
    setOpen(!open);
  }, [open, remember]);

  const agentReady = agent?.ready === true && !agentBroken;
  const startAgent = useCallback(() => {
    setOpen(false);
    // A seat that refuses - or throws - must not take the panel with it.
    let started = false;
    try {
      started = agent?.start?.() === true;
    } catch {
      started = false;
    }
    if (!started) setAgentBroken(true);
  }, [agent]);

  return { open, toggle, close: () => setOpen(false), agentReady, startAgent };
}

/**
 * Render the host-shaped page header.
 * @param {object} props - page state and callbacks.
 * @param {Function} props.t - translate function.
 * @param {string} props.tab - active tab value.
 * @param {Function} props.onTabChange - tab selection handler.
 * @param {string} props.tabsId - id prefix for the two tab buttons and panels.
 * @param {boolean} props.showsInstalled - whether the installed tab is active.
 * @param {boolean} props.loaded - whether the list payload has arrived.
 * @param {boolean} props.refreshing - whether the whole refresh round is running.
 * @param {string|null} props.countText - short refresh count while checking, else null.
 * @param {string|null} props.announcement - visually hidden live-region text.
 * @param {Function} props.onRefresh - starts one refresh round.
 * @param {boolean} props.addBusy - whether an add request is in flight.
 * @param {boolean} props.addMenu - whether the add menu is open.
 * @param {Function} props.onOpenAdd - opens the add dialog.
 * @param {Function} props.onToggleMenu - toggles the add menu and remembers scroll.
 * @param {Function} props.onCloseMenu - closes the add menu.
 * @param {boolean} props.agentReady - whether the Creator seat can start a draft.
 * @param {Function} props.onStartAgent - starts the Creator draft.
 * @param {boolean} props.canPortal - whether the menu can portal (false in SSR).
 * @returns {import('react').ReactElement} the header bar.
 */
export function PageHeader({
  t,
  tab,
  onTabChange,
  tabsId,
  showsInstalled,
  loaded,
  refreshing,
  countText,
  announcement,
  onRefresh,
  addBusy,
  addMenu,
  onOpenAdd,
  onToggleMenu,
  onCloseMenu,
  agentReady,
  onStartAgent,
  canPortal,
}: PageHeaderProps) {
  const labels = {
    title: t('page.title'),
    refresh: t('page.refresh'),
    addLabel: t('add.label'),
    addBusy: t('add.busy'),
    addChooseMethod: t('add.chooseMethod'),
    addFromPath: t('add.fromPath'),
    addFromPathHint: t('add.fromPathHint'),
    addCreateWithAgent: t('add.createWithAgent'),
    addCreateWithAgentHint: t('add.createWithAgentHint'),
    addCreateWithAgentOff: t('add.createWithAgentOff'),
  };
  const tabs = [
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
  ];
  return (
    <PageChrome
      labels={labels}
      tabsLabel={t('tabs.label')}
      tabs={tabs}
      tab={tab}
      onTabChange={onTabChange}
      showsInstalled={showsInstalled}
      loaded={loaded}
      refreshing={refreshing}
      countText={countText}
      announcement={announcement}
      onRefresh={onRefresh}
      addBusy={addBusy}
      addMenu={addMenu}
      onOpenAdd={onOpenAdd}
      onToggleMenu={onToggleMenu}
      onCloseMenu={onCloseMenu}
      agentReady={agentReady}
      onStartAgent={onStartAgent}
      canPortal={canPortal}
    />
  );
}
