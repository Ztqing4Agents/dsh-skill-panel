/**
 * The page header: a 52px single-row sticky bar, transcribed from the host's
 * 0.4.0-alpha.1 plugin page (PluginManagerPage.module.css `.pageBarWorkspace`).
 *
 * The bar owns the page title, the underline tabs and the installed-tab toolbar.
 * Everything is pure props: the page keeps the store, the refresh round and the add
 * dialog; this component only draws the host's shape and forwards clicks.
 */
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
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { cn } from './styles.js';
import { TAB_INSTALLED, TAB_MARKET } from './model.js';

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
}) {
  return (
    <div className={cn('pageBar', 'pageBarWithTabs')} data-skc-bar="">
      <header className={cn('pageHead')} data-window-drag="">
        <div className={cn('pageHeading')}>
          <h1 className={cn('pageTitle')}>{t('page.title')}</h1>
        </div>
        {/* The host keeps this row mounted with `hidden` on the market tab instead of
            dropping it from the tree; it occupies the right-hand grid column. */}
        <div className={cn('toolbar')} hidden={!showsInstalled}>
          {announcement === null ? null : (
            <span className={cn('progressAnnouncement')} role="status">{announcement}</span>
          )}
          <Tooltip
            label={t('page.refresh')}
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
              aria-label={t('page.refresh')}
              aria-busy={refreshing}
              disabled={!loaded || refreshing}
              onClick={onRefresh}
              icon={refreshing
                ? <StateDot state="ongoing" size={13} />
                : <IconRefreshOutlineRegular size={13} />}
            >
              <span className={cn('toolbarLabel', countText === null ? null : 'refreshCount')}>
                {countText ?? t('page.refresh')}
              </span>
            </Button>
          </Tooltip>
          {/* The host's add group: one primary button that opens the dialog and a chevron
              holding the ways to add. Both follow only whether the list is known. */}
          <span className={cn('addGroup')} role="group" aria-label={t('add.label')}>
            <Tooltip
              label={t('add.label')}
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
                aria-label={t('add.label')}
                aria-busy={addBusy}
                disabled={!loaded || addBusy}
                onClick={onOpenAdd}
                icon={<IconPlusOutlineRegular size={13} />}
              >
                <span className={cn('toolbarLabel')}>{t(addBusy ? 'add.busy' : 'add.label')}</span>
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
                  aria-label={t('add.chooseMethod')}
                  // Not `addBusy`: primitives' `refocusAnchor` skips a disabled trigger,
                  // so a menu closed mid-add would leave focus on the body.
                  disabled={!loaded}
                  onClick={onToggleMenu}
                  onKeyDown={(event) => {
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
                  <span>{t('add.fromPath')}</span>
                  <span className={cn('addMenuDescription')}>{t('add.fromPathHint')}</span>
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
                  <span>{t('add.createWithAgent')}</span>
                  <span className={cn('addMenuDescription')}>
                    {t(agentReady ? 'add.createWithAgentHint' : 'add.createWithAgentOff')}
                  </span>
                </span>
              </MenuItemButton>
            </Menu>
          </span>
        </div>
        <div className={cn('pageTabs')}>
          <SegmentedTabs
            className={cn('pageTabList')}
            label={t('tabs.label')}
            value={tab}
            onChange={onTabChange}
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
  );
}
