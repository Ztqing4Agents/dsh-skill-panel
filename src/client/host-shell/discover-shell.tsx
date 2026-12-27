/**
 * The discover/market presentation shells: the shared icon tile, the markdown surface,
 * the overlay toast, the market card frame and the skeleton placeholders.
 *
 * Everything here is presentational; market copy, install state and icon URLs are passed
 * in by the business wrappers.
 */
import { Component, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

import { MarkdownText, Toast } from './primitives.ts';
import { avatarOf } from '../shared/avatar.ts';
import { cn } from '../styles.ts';

/** Maximum number of icon URLs remembered across tiles in one session. */
const MAX_LOADED_ICONS = 500;
/** URLs already decoded by any tile; lets a later tile show the icon on its first frame. */
const LOADED_ICONS = new Set<string>();

/**
 * Record one successfully decoded icon URL, evicting the oldest entry at the cap.
 * @param url - the decoded icon URL.
 * @returns {void}
 */
function markLoadedIcon(url: string): void {
  if (LOADED_ICONS.has(url)) return;
  if (LOADED_ICONS.size >= MAX_LOADED_ICONS) {
    const oldest = LOADED_ICONS.values().next().value;
    if (oldest !== undefined) LOADED_ICONS.delete(oldest);
  }
  LOADED_ICONS.add(url);
}

/**
 * Whether this URL has already been decoded by a tile in this session.
 * @param url - the icon URL, or null.
 * @returns {boolean} true when the icon can be drawn without a probe frame.
 */
function isKnownLoadedIcon(url: string | null): boolean {
  return url !== null && LOADED_ICONS.has(url);
}

/** Props of {@link MarkdownBoundary}. */
export interface MarkdownBoundaryProps {
  text?: string;
  fallback: ReactNode;
  children?: ReactNode;
}

/**
 * Catches a failed markdown render and shows the fallback instead.
 *
 * The boundary is deliberately tiny: its only job is the fallback, and its only child is
 * the host renderer. A failure belongs to the text that caused it: once `text` changes,
 * the fallback is dropped so the next document gets a clean render.
 */
export class MarkdownBoundary extends Component<MarkdownBoundaryProps, { failed: boolean }> {
  /**
   * @param props - `{text?, fallback, children}`; `text` is optional, and callers
   *   that omit it simply never reset on a text change.
   */
  constructor(props: MarkdownBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  /**
   * Reset the fallback when the text it failed on is replaced (switching skills).
   * @param prevProps - the props of the previous render.
   * @returns void
   */
  componentDidUpdate(prevProps: MarkdownBoundaryProps): void {
    if (prevProps.text !== this.props.text && this.state.failed) {
      this.setState({ failed: false });
    }
  }

  /**
   * Switch to the fallback after a render error.
   * @returns the next state.
   */
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  /**
   * @returns the children, or the fallback once they failed.
   */
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Props of {@link MarkdownSurface}. */
export interface MarkdownSurfaceProps {
  text: string;
  labels: Record<string, unknown>;
  fallback: ReactNode;
}

/**
 * The host markdown renderer with its boundary: a new text mounts a new boundary, and a
 * failed render falls back to the same text.
 * @param props - markdown text, host labels and fallback node.
 * @returns the rendered document.
 */
export function MarkdownSurface({ text, labels, fallback }: MarkdownSurfaceProps): ReactElement {
  return (
    <MarkdownBoundary key={text} text={text} fallback={fallback}>
      <MarkdownText text={text} variant="body" labels={labels} />
    </MarkdownBoundary>
  );
}

/** Props of {@link OverlayToast}. */
export interface OverlayToastProps {
  toastKey: number | string;
  tone?: string;
  text: ReactNode;
  icon?: ReactNode;
  holdMs?: number;
  onDone: () => void;
}

/**
 * The shell overlay toast.
 * @param props - toast identity, tone, content, icon, hold time and done callback.
 * @returns the host Toast element.
 */
export function OverlayToast({
  toastKey,
  tone,
  text,
  icon,
  holdMs,
  onDone,
}: OverlayToastProps): ReactElement {
  return (
    <Toast
      key={toastKey}
      tone={tone}
      text={text}
      icon={icon}
      holdMs={holdMs}
      onDone={onDone}
    />
  );
}

/** The state of one icon tile: what is decoded and what still needs probing. */
export interface IconTileState {
  showIcon: boolean;
  probe: string | null;
  onLoad: () => void;
  onError: () => void;
}

/** Props of {@link tileElement}. */
export interface TileElementOptions {
  iconUrl?: string | null;
  title?: string;
  className?: string;
  artwork?: ReactNode | null;
  baseClass?: string;
  imageClass?: string;
}

/**
 * The tile's markup for one render. No hooks, no state: safe to call from any component.
 * @param options - the image URL (null when there is none), the name whose initial and
 *   colours the tile uses, an optional extra class for the box, and the host's default
 *   package figure for a seat whose subject is a package rather than a skill.
 * @param state - whether the image is ready, the URL still being probed, and the handlers.
 * @returns the tile.
 */
export function tileElement(
  {
    iconUrl = null,
    title = '',
    className,
    artwork = null,
    baseClass = 'iconTile',
    imageClass = 'marketIconImg',
  }: TileElementOptions,
  state: IconTileState,
): ReactElement {
  const avatar = avatarOf(title);
  // A package seat keeps the letter only while its icon is still being probed (the generic
  // "never empty" rule); once the answer is known - no icon, or a URL that failed - it draws
  // the host's figure instead. Skill seats never pass `artwork`, so they always draw the
  // letter exactly as before.
  const letterShown = !state.showIcon && (artwork === null || state.probe !== null);
  return (
    <span
      className={cn(baseClass, className)}
      // The pastel exists to carry the letter. A package seat drawing a figure keeps the
      // host's own frame - transparent inside the border - because a 36px icon centred in a
      // 48px tinted box would wear a coloured ring the host does not have. Skill seats keep
      // the inline pair unconditionally, as they always have.
      style={artwork === null || letterShown
        ? { '--skc-avatar-bg': avatar.bg, '--skc-avatar-ink': avatar.ink } as CSSProperties
        : undefined}
      aria-hidden="true"
    >
      {state.probe === null ? null : (
        <img
          src={state.probe}
          alt=""
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          style={{ display: 'none' }}
          onLoad={state.onLoad}
          onError={state.onError}
        />
      )}
      {state.showIcon ? (
        <img
          src={iconUrl ?? undefined}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={state.onLoad}
          onError={state.onError}
          className={cn(imageClass)}
        />
      ) : (letterShown ? avatar.letter : artwork)}
    </span>
  );
}

/**
 * The tile's state: which URL failed, and which URL is decoded and ready to show.
 *
 * `showIcon` only becomes true once the image has actually loaded, so the letter is never
 * removed in favour of an empty box; `probe` is the URL that still needs loading, which
 * the caller renders as a hidden eager image.
 * A URL already decoded by another tile starts ready, avoiding a letter flash on switch.
 * @param iconUrl - the URL this render would draw.
 * @returns whether to draw the image, what to probe (or null), and the two handlers.
 */
export function useIconState(iconUrl: string | null | undefined): IconTileState {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const url = typeof iconUrl === 'string' && iconUrl !== '' ? iconUrl : null;
  const usable = url !== null && failedUrl !== url;
  const knownLoaded = isKnownLoadedIcon(url);
  return {
    showIcon: usable && (knownLoaded || loadedUrl === url),
    probe: usable && !knownLoaded && loadedUrl !== url ? url : null,
    onLoad: () => {
      if (url !== null) markLoadedIcon(url);
      setLoadedUrl(url);
    },
    onError: () => setFailedUrl(url),
  };
}

/** Props of {@link IconTile}. */
export interface IconTileProps {
  iconUrl?: string | null;
  title?: string;
  className?: string;
  artwork?: ReactNode | null;
  baseClass?: string;
  imageClass?: string;
}

/**
 * Render one avatar tile.
 * @param props - image URL, title, extra class, package artwork and class names.
 * @returns the tile.
 */
export function IconTile({
  iconUrl = null,
  title = '',
  className,
  artwork = null,
  baseClass = 'iconTile',
  imageClass = 'marketIconImg',
}: IconTileProps): ReactElement {
  return tileElement({ iconUrl, title, className, artwork, baseClass, imageClass }, useIconState(iconUrl));
}

/** Props of {@link MarketCardFrame}. */
export interface MarketCardFrameProps {
  list: boolean;
  marketKey: string;
  icon: ReactNode;
  titleRow: ReactNode;
  content?: ReactNode;
  action: ReactNode;
  body?: ReactNode;
  footer?: ReactNode;
}

/**
 * The market card frame: the `<li>` and its head/main/title/action/body wrappers.
 * @param props - list flag, market key and the content slots.
 * @returns the card element.
 */
export function MarketCardFrame({
  list,
  marketKey,
  icon,
  titleRow,
  content = null,
  action,
  body = null,
  footer = null,
}: MarketCardFrameProps): ReactElement {
  return (
    <li className={cn('marketCard', list ? 'marketRow' : null)} data-skc-market-id={marketKey}>
      <div className={cn('marketHead')}>
        {icon}
        <div className={cn('marketMain')}>
          <div className={cn('marketTitleRow')}>{titleRow}</div>
          {content}
        </div>
        <div className={cn('marketCardEnd')}>{action}</div>
      </div>
      {list ? null : <div className={cn('marketBody')}>{body}</div>}
      {footer}
    </li>
  );
}

/** Props of {@link CardSkeleton}. */
export interface CardSkeletonProps {
  list: boolean;
}

/**
 * One placeholder card: the list row or the grid card.
 * @param props - list flag.
 * @returns the placeholder element.
 */
export function CardSkeleton({ list }: CardSkeletonProps): ReactElement {
  if (list) {
    return (
      <li className={cn('marketCard', 'marketRow')} aria-hidden="true">
        <div className={cn('marketHead')}>
          <span className={cn('iconTile', 'marketRowIcon', 'skeletonFill', 'skeletonIcon')} />
          <div className={cn('marketMain')}>
            <span className={cn('skeletonText', 'skeletonTitle')}>
              <span className={cn('skeletonFill', 'skeletonBar')} />
            </span>
            <span className={cn('skeletonText', 'skeletonDescription')}>
              <span className={cn('skeletonFill', 'skeletonBar')} />
            </span>
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className={cn('marketCard')} aria-hidden="true">
      <div className={cn('marketHead')}>
        <span className={cn('iconTile', 'skeletonFill', 'skeletonIcon')} />
        <div className={cn('marketMain')}>
          <div className={cn('marketTitleRow')}>
            <span className={cn('skeletonText', 'skeletonTitle')}>
              <span className={cn('skeletonFill', 'skeletonBar')} />
            </span>
          </div>
          <span className={cn('skeletonText', 'skeletonDescription')}>
            <span className={cn('skeletonFill', 'skeletonBar')} />
          </span>
        </div>
        <div className={cn('marketCardEnd')}>
          <span className={cn('skeletonFill', 'marketSkeletonAction')} />
        </div>
      </div>
      <div className={cn('marketBody')}>
        <span className={cn('skeletonText', 'skeletonDescription')}>
          <span className={cn('skeletonFill', 'skeletonBar')} />
        </span>
        <div className={cn('marketTags')}>
          {[0, 1, 2].map((index) => <span key={index} className={cn('skeletonFill', 'marketSkeletonTag')} />)}
        </div>
        <span className={cn('marketStats')}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={cn('skeletonFill', 'marketSkeletonStat')} />
          ))}
        </span>
      </div>
    </li>
  );
}

/** Placeholder rows for the first screen's list view. */
const FIRST_ROWS = [0, 1, 2, 3];
/** Placeholder cards for the grid first screen (two rows of three at full width). */
const FIRST_CARDS = [0, 1, 2, 3, 4, 5];
/** Tail placeholders while the next page is in flight. */
const TAIL_ROWS = [0, 1];
const TAIL_CARDS = [0, 1, 2];
/** Category chip placeholders. */
const CHIPS = [0, 1, 2, 3, 4, 5];

/**
 * The category row's place, drawn while `bootstrap` is in flight.
 * @returns six chip-shaped bars.
 */
export function MarketChipsSkeleton(): ReactElement {
  return (
    <div className={cn('marketChips')} aria-hidden="true">
      {CHIPS.map((index) => (
        <span className={cn('skeletonFill', 'marketSkeletonChip')} key={index} />
      ))}
    </div>
  );
}

/** Props of {@link MarketSkeleton}. */
export interface MarketSkeletonProps {
  label: string;
  view?: 'list' | 'grid';
}

/**
 * The first screen's placeholder.
 * @param props - status text and current view.
 * @returns the skeleton list.
 */
export function MarketSkeleton({ label, view = 'list' }: MarketSkeletonProps): ReactElement {
  const grid = view === 'grid';
  return (
    <ul className={cn('marketGrid')} data-view={view} role="status" aria-label={label} aria-busy="true">
      {grid
        ? FIRST_CARDS.map((index) => <CardSkeleton key={index} list={false} />)
        : FIRST_ROWS.map((index) => <CardSkeleton key={index} list />)}
    </ul>
  );
}

/** Props of {@link MarketTailSkeleton}. */
export interface MarketTailSkeletonProps {
  view?: 'list' | 'grid';
}

/**
 * Tail placeholders that hold the bottom while the next page loads.
 * @param props - current view.
 * @returns placeholders for the active view.
 */
export function MarketTailSkeleton({ view = 'list' }: MarketTailSkeletonProps): ReactElement[] {
  return view === 'grid'
    ? TAIL_CARDS.map((index) => <CardSkeleton key={index} list={false} />)
    : TAIL_ROWS.map((index) => <CardSkeleton key={index} list />);
}
