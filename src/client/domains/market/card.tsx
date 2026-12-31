/**
 * One market entry: the default list row and the optional grid card share this component.
 * Both views use the same item, install state machine and click boundary; only the layout
 * class changes (`marketRow` for list). List rows put title, one-line summary and a compact
 * metadata line in the middle, while grid cards keep the full body (3-line summary, tags,
 * three figures).
 *
 * The head is `[48px tile][title row (title + source mark) / author line][install seat]` in
 * a single row, so the action sits at the top right exactly where the sketch puts it. The
 * row does not wrap (the flex default): when the install label grows to "installing" the
 * title block shrinks into an ellipsis instead, and the seat never drops to a second line.
 * The seat's vertical position comes from the head's `align-items: center` - the same
 * recipe as the installed tab's own row, and it keeps the button still when the card grows.
 *
 * The body is the description, the tag chips and the three figures, all full width and all
 * from the card's left edge.
 *
 * Clickability has exactly one mechanism, copied from the host's own market card: the
 * title button's `::after` covers the whole card (`inset: 0`), and the single action seat
 * carries `z-index: 1` so it floats above that layer. Nothing here is an `<a href>`, and the
 * card itself is not a button - a card that looks clickable in two ways is a card whose
 * clicks land somewhere unexpected. The body deliberately has no z-index and no position:
 * it sits *under* the click layer, so tapping a tag or a figure is tapping blank space,
 * which opens the detail view. That is the one arrangement where nothing looks clickable
 * without being clickable.
 *
 * The avatar is the installed tab's own tile (`.skc_iconTile` + `avatar.js`): the container
 * keeps the host's border, radius and 48px box, unchanged. When the upstream item carries a
 * real icon it is drawn inside that box and the letter is only what is left when there is
 * none - see `MarketIcon`.
 *
 * The three figures are always three slots, even when a source reports nothing: the slot is
 * a position in a fixed track, so the same column lands on the same x in every card of a
 * row. A slot with no value draws nothing at all (no icon, no zero) and is hidden from
 * screen readers; when all three are empty the line is dropped.
 */
import { Button, StateDot } from '../../host-shell/primitives.ts';

import { MarketCardFrame } from '../../host-shell/discover-shell.tsx';
import { tileElement, useIconState } from '../../host-shell/discover-shell.tsx';
import { SourceMark, StatMark } from './marks.tsx';
import { cn } from '../../styles.ts';
import {
  iconUrlOf,
  installViewOf,
  marketKeyOf,
  metaSegments,
  sourceNameOf,
  statSegments,
} from './model.ts';
import type { InstallView } from './model.ts';
import type { MarketState } from './store.ts';
import type { MarketItem, Translate } from '../../shared/types.ts';

/** The action's own label per resting state; the two in-flight states draw their own seat. */
const VIEW_LABELS: Record<string, string> = {
  ready: 'market.install',
  installed: 'market.installed',
  latest: 'detail.upToDate',
  update: 'detail.update',
  failed: 'market.retryInstall',
};

/** The label of the disabled seat while a request is in flight, one per verb. */
const BUSY_LABELS: Record<string, string> = {
  installing: 'market.installing',
  updating: 'detail.updating',
};

/**
 * The install / update seat: one of seven states, never an eighth.
 *
 * Two of them are in flight, one is a verdict ("up to date"), two are resting and clickable
 * ("install", "update"), and the last is a failure that offers the request it came from. The
 * retry is not a plain re-send: it opens the dialog again, so the reader sees the versions
 * once more before a directory is replaced.
 * @param {{item: object, market: object, t: Function, size?: string, className?: string,
 *   onInstall: Function, onUpdate?: Function}} props - the item, the market state, translate,
 *   button size, extra class, and the install / update handlers.
 * @returns {import('react').ReactElement} the action.
 */
export function InstallAction({
  item, market, t, size = 'sm', className, onInstall, onUpdate, onOpenInstalled,
}: {
  item: MarketItem;
  market: MarketState;
  t: Translate;
  size?: string;
  className?: string;
  onInstall: (item: MarketItem) => void;
  onUpdate?: (item: MarketItem) => void;
  onOpenInstalled?: (item: MarketItem) => void;
}) {
  const view: InstallView = installViewOf(market, marketKeyOf(item), item);
  const name = item.displayName || item.slug || '';
  if (view.state === 'installing' || view.state === 'updating') {
    return (
      <span className={cn('bundleToggle')}>
        <span className={cn('toggleProgress')} role="status">
          {view.state === 'installing'
            ? <span className={cn('progressAnnouncement')}>{t('market.installStarted', { name })}</span>
            : null}
          <StateDot state="ongoing" />
        </span>
        <Button variant="outline" size={size} className={className} disabled>
          {t(BUSY_LABELS[view.state] ?? 'market.installing')}
        </Button>
      </span>
    );
  }
  const done = view.state === 'installed' || view.state === 'latest';
  // Installed / latest are not dead ends: in the market they switch to the installed tab
  // and select the same skill. When the caller has no installed navigation (e.g. a dialog),
  // keep the historical inert button.
  if (done && typeof onOpenInstalled === 'function') {
    return (
      <Button
        variant="ghost"
        size={size}
        className={className}
        aria-label={t('market.openInstalled', { name })}
        title={view.state === 'installed' && view.path !== '' ? t('market.installedTitle', { path: view.path }) : undefined}
        onClick={() => onOpenInstalled(item)}
      >
        {t(VIEW_LABELS[view.state] ?? 'market.install')}
      </Button>
    );
  }
  // A failed update retries the update: installing over a directory that already exists is the
  // `E_ALREADY_INSTALLED` refusal, not a retry.
  const run = view.state === 'update' || view.mode === 'update' ? (onUpdate ?? onInstall) : onInstall;
  return (
    <Button
      variant={done ? 'ghost' : 'outline'}
      size={size}
      className={className}
      disabled={done}
      title={view.state === 'installed' && view.path !== '' ? t('market.installedTitle', { path: view.path }) : undefined}
      onClick={done ? undefined : () => run(item)}
    >
      {t(VIEW_LABELS[view.state] ?? 'market.install')}
    </Button>
  );
}

/**
 * The market's avatar tile: the shared tile, with the URL resolved from the item.
 *
 * It calls `tileElement` / `useIconState` instead of rendering `<IconTile/>` so that a
 * caller looking at this component's own output sees the tile itself, not a component
 * element - the drawing and the failure state still have exactly one implementation.
 * @param {{item: object, title: string, market: object, className?: string}} props - the
 *   market item, its display title, the market state (for progressively fetched icons),
 *   and an extra class for the box.
 * @returns {import('react').ReactElement} the tile.
 */
export function MarketIcon({ item, title, market, className, imageClass }: { item: MarketItem; title: string; market: MarketState; className?: string; imageClass?: string }) {
  const iconUrl = iconUrlOf(item, market);
  return tileElement({ iconUrl, title, className, imageClass }, useIconState(iconUrl));
}

/**
 * The compact metadata line of a list row: version, source and the present figures.
 * Missing fields drop out without placeholders; the whole line is omitted when empty.
 * @param {object} item - market item.
 * @param {object} market - market state (locale).
 * @param {Function} t - translator.
 * @returns {string} the metadata line.
 */
function listMetaText(item: MarketItem, market: MarketState, t: Translate): string {
  const parts: string[] = [];
  if (typeof item.version === 'string' && item.version !== '') parts.push(t('market.metaVersion', { version: item.version }));
  const source = sourceNameOf(item.sourceId, market.sources, item.owner, t);
  if (source !== '') parts.push(source);
  for (const slot of statSegments(item, market.locale)) {
    if (slot.present) parts.push(t(slot.labelKey, { [slot.param]: slot.value }));
  }
  return parts.join(' · ');
}

/**
 * Render one market entry in the current view.
 * @param {{item: object, market: object, t: Function, view?: 'list'|'grid', onOpen: Function,
 *   onInstall: Function, onUpdate?: Function, onOpenInstalled?: Function}} props - item,
 *   market state, translate, layout view and handlers.
 * @returns {import('react').ReactElement} the entry.
 */
export function MarketCard({
  item, market, t, view = 'list', onOpen, onInstall, onUpdate, onOpenInstalled,
}: {
  item: MarketItem;
  market: MarketState;
  t: Translate;
  view?: string;
  onOpen: (item: MarketItem) => void;
  onInstall: (item: MarketItem) => void;
  onUpdate?: (item: MarketItem) => void;
  onOpenInstalled?: (item: MarketItem) => void;
}) {
  const key = marketKeyOf(item);
  const title = item.displayName || item.slug || '';
  const list = view === 'grid' ? false : true;
  const segments = metaSegments(item);
  const stats = statSegments(item, market.locale);
  const tags: string[] = Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : [];
  const srcView = installViewOf(market, key, item);
  const source = sourceNameOf(item.sourceId, market.sources, item.owner, t);
  const metaText = list ? listMetaText(item, market, t) : '';
  return (
    <MarketCardFrame
      list={list}
      marketKey={key}
      icon={(
        <MarketIcon
          item={item}
          title={title}
          market={market}
          className={list ? 'marketRowIcon' : undefined}
        />
      )}
      titleRow={(
        <>
          <button
            type="button"
            className={cn('marketCardOpen')}
            aria-label={t('market.cardOpen', { name: title })}
            title={title}
            onClick={() => onOpen(item)}
          >
            {title}
          </button>
          {list ? null : <SourceMark sourceId={item.sourceId} label={source} />}
        </>
      )}
      content={(
        <>
          {list ? (
            typeof item.summary === 'string' && item.summary !== ''
              ? <p className={cn('marketDesc', 'marketRowDesc')}>{item.summary}</p>
              : null
          ) : (segments.length === 0 ? null : (
            <p className={cn('marketMeta')}>
              {segments.map((segment, index) => (
                <span key={segment.key}>
                  {index === 0 ? null : ' · '}
                  {t(segment.key, { [segment.param]: segment.value })}
                </span>
              ))}
            </p>
          ))}
          {list && metaText !== '' ? <p className={cn('marketMeta', 'marketRowMeta')}>{metaText}</p> : null}
        </>
      )}
      action={(
        <InstallAction
          item={item}
          market={market}
          t={t}
          onInstall={onInstall}
          onUpdate={onUpdate}
          onOpenInstalled={onOpenInstalled}
        />
      )}
      body={list ? null : (
        <>
          {typeof item.summary === 'string' && item.summary !== ''
            ? <p className={cn('marketDesc')}>{item.summary}</p>
            : null}
          {tags.length === 0 ? null : (
            <ul className={cn('marketTags')}>
              {tags.map((tag) => <li key={tag} className={cn('marketTag')} title={tag}>{tag}</li>)}
            </ul>
          )}
          {stats.every((slot) => slot.present === false) ? null : (
            <p className={cn('marketStats')}>
              {stats.map((slot) => (slot.present
                ? (
                  <span
                    key={slot.slot}
                    className={cn('marketStat')}
                    role="img"
                    aria-label={t(slot.labelKey, { [slot.param]: slot.value })}
                    title={slot.slot === 'rating'
                      ? t('market.metaRatingHint')
                      : t(slot.labelKey, { [slot.param]: slot.value })}
                  >
                    <StatMark slot={slot.slot} />
                    <span className={cn('marketStatValue')}>{slot.value}</span>
                  </span>
                )
                : <span key={slot.slot} className={cn('marketStat')} aria-hidden="true" />))}
            </p>
          )}
        </>
      )}
      footer={srcView.state === 'failed' && srcView.reason !== ''
        ? <p className={cn('reason')} role="alert">{srcView.reason}</p>
        : null}
    />
  );
}
