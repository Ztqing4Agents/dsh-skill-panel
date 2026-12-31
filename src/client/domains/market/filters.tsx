/**
 * The market toolbar: source menu, search box, sort menu, list/grid switch, manual refresh,
 * and category chips. The order follows the host 0.4 Discover toolbar, with the local
 * list/grid view switch seated just before the trailing refresh button.
 *
 * The search box is debounced here, not in the store: the store holds the text and the
 * committed keyword, and this component owns the one timer that bridges them (the host
 * market page uses the same 250ms pause). Enter and the clear button skip the timer.
 *
 * The menus are the host's `Menu` anchored on a `Button` - the same control the host's
 * market page uses for "which index" and "which sort". `portal` is skipped when there is
 * no document: a portal cannot be server-rendered, and the panel has to stay renderable
 * to a string for the structural tests.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChangeEvent, CompositionEvent, KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { MarketFilterPatch, MarketState } from './store.ts';
import type { ScrollBody } from '../../shared/hooks.ts';
import type { MarketView } from '../../shared/workspace.ts';
import type { Translate } from '../../shared/types.ts';

/** One option of a toolbar menu. */
interface MarketSelectItem {
  id: string;
  label: string;
}

/** Props of one anchored menu. */
interface SelectProps {
  name: string;
  label: string;
  prefix?: string;
  value: string;
  items: MarketSelectItem[];
  footer?: MarketSelectItem[];
  menu: string | null;
  className?: string;
  onToggle: (name: string) => void;
  onSelect: (name: string, id: string) => void;
}

/** Props of the market toolbar. */
export interface MarketFiltersProps {
  market: MarketState;
  t: Translate;
  onInput: (text: string) => void;
  onCommit: (text: string) => void;
  onFilter: (patch: MarketFilterPatch) => void;
  view?: MarketView;
  onView?: (view: MarketView) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenSources?: () => void;
}
import {
  Button,
  Input,
  Menu,
  Pill,
  StateDot,
  Tooltip,
  IconChevronDownOutlineRegular,
  IconCloseOutlineRegular,
  IconFlatListOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconSlidersTwoOutlineRegular,
} from '../../host-shell/primitives.ts';

import { useMenuScrollGuard } from '../../shared/hooks.ts';
import { cn } from '../../styles.ts';
import {
  MARKET_SORTS,
  MARKET_DEFAULT_SOURCE,
  chipList,
  countText,
  sourceDescriptors,
  sourceLabelOf,
  sortOptionsOf,
  visibleCategories,
} from './model.ts';

/** Typing pause before the keyword is committed, in milliseconds (host value). */
const TEXT_DELAY_MS = 250;

/** A portal needs a document; without one the menu renders in place (string render). */
const CAN_PORTAL = typeof document !== 'undefined';

/** The scroll container the page owns; only read and written when a menu opens or closes. */
const SCROLL_BODY = '[data-skc-body]';

/** A four-cell icon aligned with the host's regular stroke (1px, round caps/joins) and 16x16 grid. */
const GRID_ICON = (
  <svg
    width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
  >
    <rect x="2.5" y="2.5" width="4" height="4" rx="1" />
    <rect x="9.5" y="2.5" width="4" height="4" rx="1" />
    <rect x="2.5" y="9.5" width="4" height="4" rx="1" />
    <rect x="9.5" y="9.5" width="4" height="4" rx="1" />
  </svg>
);

/**
 * One labelled menu anchored on a ghost button.
 * @param {{name: string, label: string, value: string, items: {id: string, label: string}[],
 *   menu: string|null, className?: string, onToggle: Function, onSelect: Function}} props - the
 *   menu's identity, its current value, its options, which menu is open, an optional class, and
 *   the two handlers.
 * @returns {import('react').ReactElement} the anchored menu.
 */
function Select({ name, label, prefix = '', value, items, footer, menu, className, onToggle, onSelect }: SelectProps) {
  const open = menu === name;
  const current = items.find((item) => item.id === value);
  return (
    <Menu
      open={open}
      onClose={() => onToggle(name)}
      portal={CAN_PORTAL}
      autoFocus
      selectedId={value}
      items={items}
      footer={footer}
      onSelect={(id: string) => onSelect(name, id)}
      anchor={(
        <Button
          variant="ghost"
          size="sm"
          className={className}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          onClick={() => onToggle(name)}
        >
          <span className={cn('marketSelectLabel')}>{prefix}{current === undefined ? label : current.label}</span>
          <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
        </Button>
      )}
    />
  );
}

/**
 * Render the market toolbar and the category row.
 * @param {{market: object, t: Function, onInput: Function, onCommit: Function,
 *   onFilter: Function}} props - market state, translate, and the three handlers.
 * @returns {import('react').ReactElement} the toolbar.
 */
export function MarketFilters({
  market, t, onInput, onCommit, onFilter, view = 'list', onView, onRefresh, refreshing = false,
  onOpenSources,
}: MarketFiltersProps) {
  const [menu, setMenu] = useState<string | null>(null);
  /** The field container, so the clear button can hand focus back to the input. */
  const fieldRef = useRef<HTMLSpanElement | null>(null);
  /** True while an IME composition owns the input (pinyin/zhuyin/kana in progress). */
  const composing = useRef(false);
  /** The pending debounce, so a composition or a clear can cancel it. */
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * The page body, found from this component's own box.
   * @returns {HTMLElement|null} the scroll container, or null outside a browser.
   */
  const getBody = useCallback((): ScrollBody | null => (fieldRef.current?.closest?.(SCROLL_BODY) ?? null) as ScrollBody | null, []);
  /** The scroll offset to put back when the open menu closes (P-3). */
  const menuGuard = useMenuScrollGuard(menu !== null, getBody);

  const chips = visibleCategories(market);
  const selectedSource = market.filters.source ?? MARKET_DEFAULT_SOURCE;
  const selectedSort = market.filters.sort ?? MARKET_SORTS[0] ?? 'recommended';
  const sourceItems = sourceDescriptors(market)
    .map((source) => ({ id: source.id, label: sourceLabelOf(source, t) }));
  // The footer entry is a command, not a source: it never takes the selected mark.
  const sourceFooter = [{
    id: 'manage',
    label: t('market.sources.manage'),
    icon: <IconSlidersTwoOutlineRegular size={14} />,
  }];
  const sortItems = sortOptionsOf(market).map((value) => ({ id: value, label: t(`market.sort.${value}`) }));

  /**
   * Drop a pending commit, if there is one.
   * @returns {void}
   */
  const cancelCommit = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };

  /**
   * Commit a keyword now, and make sure nothing else commits later.
   * @param {string} text - the keyword.
   * @returns {void}
   */
  const commitNow = (text: string) => {
    cancelCommit();
    onCommit(text);
  };

  /**
   * Commit a keyword after the typing pause - never during an IME composition, which is
   * why this lives with the handlers instead of an effect on the state.
   * @param {string} text - the keyword.
   * @returns {void}
   */
  const scheduleCommit = (text: string) => {
    cancelCommit();
    if (composing.current) return;
    if (text === '') commitNow(text);
    else timer.current = setTimeout(() => onCommit(text), TEXT_DELAY_MS);
  };

  // Leaving the tab must not apply a query the user never finished typing.
  useEffect(() => () => cancelCommit(), []);

  /**
   * Clear the box and the query together, then put the caret back where the user was.
   *
   * Clearing only the committed keyword would leave the typed text on screen until the
   * store echoed back; clearing only the input would leave the list filtered by a keyword
   * nothing on screen shows. Both, in that order, and the focus goes back into the field -
   * the host `Input` renders the native element internally and forwards no ref, so the
   * only way in is through this component's own container.
   * @returns {void}
   */
  const clear = () => {
    composing.current = false;
    // Cancel first: a debounce armed 200ms ago would otherwise land *after* the clear and
    // put the old keyword back on the list the user just emptied.
    cancelCommit();
    onInput('');
    onCommit('');
    fieldRef.current?.querySelector('input')?.focus();
  };

  const onToggle = (name: string) => {
    // Remember where the list was before the menu takes focus; closing it would lose that.
    if (menu === null) menuGuard.remember();
    setMenu(menu === name ? null : name);
  };
  const onSelect = (name: string, id: string) => {
    if (name === 'source' && id === 'manage') {
      setMenu(null);
      onOpenSources?.();
      return;
    }
    // A pick that changes the query hands the landing point to the panel's paint effect (top);
    // only a pick of the value already selected keeps the offset captured at open time.
    if (id !== (name === 'source' ? selectedSource : selectedSort)) menuGuard.cancel();
    setMenu(null);
    onFilter(name === 'source' ? { source: id } : { sort: id });
  };

  return (
    <>
      <div className={cn('marketToolbar')}>
        <Select
          name="source"
          label={t('market.sourceLabel')}
          value={selectedSource}
          items={sourceItems}
          footer={sourceFooter}
          menu={menu}
          className={cn('marketSelect', 'marketSourceSelect')}
          onToggle={onToggle}
          onSelect={onSelect}
        />
        <span className={cn('marketSearchField')} ref={fieldRef}>
          <Input
            className={cn('marketSearch')}
            type="search"
            icon={<IconSearchOutlineRegular size={14} aria-hidden="true" />}
            value={market.input}
            placeholder={t('market.searchPlaceholder')}
            aria-label={t('market.searchLabel')}
            spellCheck={false}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              onInput(event.target.value);
              scheduleCommit(event.target.value);
            }}
            onCompositionStart={() => {
              // An IME is mid-syllable: neither the debounce nor Enter may fire on half a
              // word (this is the one every Chinese user hits).
              composing.current = true;
              cancelCommit();
            }}
            onCompositionEnd={(event: CompositionEvent<HTMLInputElement>) => {
              composing.current = false;
              scheduleCommit(event.currentTarget.value);
            }}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              // keyCode 229 is what a composing Enter reports on Windows IMEs, where
              // `isComposing` is already false by the time React sees the event.
              if (composing.current || event.nativeEvent?.isComposing === true || event.keyCode === 229) return;
              commitNow(event.currentTarget.value);
            }}
          />
          {market.input === '' ? null : (
            <button
              type="button"
              className={cn('marketClear')}
              aria-label={t('market.clearSearch')}
              title={t('market.clearSearch')}
              onClick={clear}
            >
              <IconCloseOutlineRegular size={13} aria-hidden="true" />
            </button>
          )}
        </span>
        <Select
          name="sort"
          label={t('market.sortLabel')}
          prefix={t('market.sortPrefix')}
          value={selectedSort}
          items={sortItems}
          menu={menu}
          className={cn('marketSelect')}
          onToggle={onToggle}
          onSelect={onSelect}
        />
        <span className={cn('marketViewSwitch')}>
          <Tooltip label={t('market.viewList')} side="bottom" portal={CAN_PORTAL} delayMs={300}>
            <Button
              variant="ghost"
              size="sm"
              className={cn('marketViewButton')}
              aria-label={t('market.viewList')}
              aria-pressed={view === 'list'}
              onClick={() => onView?.('list')}
              icon={<IconFlatListOutlineRegular size={14} />}
            />
          </Tooltip>
          <Tooltip label={t('market.viewGrid')} side="bottom" portal={CAN_PORTAL} delayMs={300}>
            <Button
              variant="ghost"
              size="sm"
              className={cn('marketViewButton')}
              aria-label={t('market.viewGrid')}
              aria-pressed={view === 'grid'}
              onClick={() => onView?.('grid')}
              icon={GRID_ICON}
            />
          </Tooltip>
        </span>
        <Tooltip label={t('market.refresh')} side="bottom" portal={CAN_PORTAL} delayMs={300}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('market.refresh')}
            disabled={refreshing === true}
            onClick={() => onRefresh?.()}
            icon={refreshing === true
              ? <StateDot state="ongoing" size={13} />
              : <IconRefreshOutlineRegular size={14} />}
          />
        </Tooltip>
      </div>
      {chips.visible ? (
        <div className={cn('marketChips')} role="group" aria-label={t('market.categoriesLabel')}>
          {chipList(chips.items, {
            total: market.total,
            countsOk: market.countsOk,
            locale: market.locale,
          }).map((chip) => {
            const count = countText(chip.count, market.locale);
            return (
              <Pill
                key={chip.value === null ? 'category-all' : chip.value}
                active={market.filters.category === chip.value}
                aria-pressed={market.filters.category === chip.value}
                onClick={() => onFilter({ category: chip.value })}
              >
                {chip.value === null ? t('market.category.all') : chip.label}
                {count === null ? null : <span className={cn('marketChipCount')}>{count}</span>}
              </Pill>
            );
          })}
        </div>
      ) : null}
      {!chips.visible && chips.unavailable
        ? <p className={cn('marketScope')}>{t('market.categoriesUnavailable')}</p>
        : null}
    </>
  );
}
