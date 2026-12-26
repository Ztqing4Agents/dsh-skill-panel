/**
 * The page chrome shell: the 52px single-row sticky bar, the underline tabs and the
 * installed-tab toolbar. Transcribed from the host's 0.4.0-alpha.1 plugin page
 * (PluginManagerPage.module.css `.pageBarWorkspace`).
 *
 * Pure presentation: the wrapper computes every visible string and passes callbacks; this
 * file contains no locale keys and no business state.
 */
import type { KeyboardEvent, ReactElement } from 'react';

import {
  Button,
  IconAgentPresetOutlineRegular,
  IconChevronDownOutlineRegular,
  IconDownloadOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  Menu,
  MenuItemButton,
  SegmentedTabs,
  StateDot,
  Tooltip,
} from './primitives.ts';
import { cn } from '../styles.ts';

/** Every visible string of the chrome, already translated by the wrapper. */
export interface PageChromeLabels {
  title: string;
  refresh: string;
  addLabel: string;
  addBusy: string;
  addChooseMethod: string;
  addFromPath: string;
  addFromPathHint: string;
  addCreateWithAgent: string;
  addCreateWithAgentHint: string;
  addCreateWithAgentOff: string;
}

/** One tab item of the segmented tabs. */
export interface PageChromeTab {
  value: string;
  label: string;
  id: string;
  panelId: string;
}

/** Props of {@link PageChrome}. */
export interface PageChromeProps {
  labels: PageChromeLabels;
  tabsLabel: string;
  tabs: PageChromeTab[];
  tab: string;
  onTabChange: (value: string) => void;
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
 * Render the host-shaped page header.
 * @param props - translated labels, page state and callbacks.
 * @returns the header bar.
 */
export function PageChrome({
  labels,
  tabsLabel,
  tabs,
  tab,
  onTabChange,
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
}: PageChromeProps): ReactElement {
  const refreshLabel = countText === null
    ? <span className={cn('toolbarLabel')}>{labels.refresh}</span>
    : <span className={cn('toolbarLabel', 'refreshCount')}>{countText}</span>;
  return (
    <div className={cn('pageBar', 'pageBarWithTabs')} data-skc-bar="">
      <header className={cn('pageHead')} data-window-drag="">
        <div className={cn('pageHeading')}>
          <h1 className={cn('pageTitle')}>{labels.title}</h1>
        </div>
        {/* The host keeps this row mounted with `hidden` on the market tab instead of
            dropping it from the tree; it occupies the right-hand grid column. */}
        <div className={cn('toolbar')} hidden={!showsInstalled}>
          {announcement === null ? null : (
            <span className={cn('progressAnnouncement')} role="status">{announcement}</span>
          )}
          <Tooltip
            label={labels.refresh}
            delayMs={500}
            focusDelayMs={500}
            side="bottom"
            portal
            disabled={!loaded || refreshing}
          >
            <Button
              variant="outline"
              size="sm"
              className={cn('addButton')}
              aria-label={labels.refresh}
              aria-busy={refreshing}
              disabled={!loaded || refreshing}
              onClick={onRefresh}
              icon={refreshing
                ? <StateDot state="ongoing" size={13} />
                : <IconRefreshOutlineRegular size={13} />}
            >
              {refreshLabel}
            </Button>
          </Tooltip>
          {/* The host's add group: one primary button that opens the dialog and a chevron
              holding the ways to add. Both follow only whether the list is known. */}
          <span className={cn('addGroup')} role="group" aria-label={labels.addLabel}>
            <Tooltip
              label={labels.addLabel}
              delayMs={500}
              focusDelayMs={500}
              side="bottom"
              portal
              disabled={!loaded}
            >
              <Button
                variant="primary"
                size="sm"
                className={cn('addPrimary')}
                aria-label={labels.addLabel}
                aria-busy={addBusy}
                disabled={!loaded || addBusy}
                onClick={onOpenAdd}
                icon={<IconPlusOutlineRegular size={13} />}
              >
                <span className={cn('toolbarLabel')}>{addBusy ? labels.addBusy : labels.addLabel}</span>
              </Button>
            </Tooltip>
            <Menu
              open={addMenu}
              onClose={onCloseMenu}
              align="end"
              portal={canPortal}
              autoFocus
              listClassName={cn('addMenu')}
              anchor={(
                <Button
                  variant="primary"
                  size="sm"
                  className={cn('addMore')}
                  aria-haspopup="menu"
                  aria-expanded={addMenu}
                  aria-label={labels.addChooseMethod}
                  // Not `addBusy`: primitives' `refocusAnchor` skips a disabled trigger,
                  // so a menu closed mid-add would leave focus on the body.
                  disabled={!loaded}
                  onClick={onToggleMenu}
                  onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                    // The host's chevron opens on ArrowDown as well as on click.
                    if (addMenu || event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    onToggleMenu();
                  }}
                >
                  <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
                </Button>
              )}
            >
              <MenuItemButton
                icon={<IconDownloadOutlineRegular size={14} />}
                onSelect={() => {
                  onCloseMenu();
                  onOpenAdd();
                }}
              >
                <span className={cn('addMenuItem')}>
                  <span>{labels.addFromPath}</span>
                  <span className={cn('addMenuDescription')}>{labels.addFromPathHint}</span>
                </span>
              </MenuItemButton>
              <MenuItemButton
                icon={<IconAgentPresetOutlineRegular size={14} />}
                disabled={!agentReady}
                onSelect={() => {
                  onCloseMenu();
                  onStartAgent();
                }}
              >
                <span className={cn('addMenuItem')}>
                  <span>{labels.addCreateWithAgent}</span>
                  <span className={cn('addMenuDescription')}>
                    {agentReady ? labels.addCreateWithAgentHint : labels.addCreateWithAgentOff}
                  </span>
                </span>
              </MenuItemButton>
            </Menu>
          </span>
        </div>
        <div className={cn('pageTabs')}>
          <SegmentedTabs
            className={cn('pageTabList')}
            label={tabsLabel}
            value={tab}
            onChange={onTabChange}
            items={tabs}
          />
        </div>
      </header>
    </div>
  );
}
