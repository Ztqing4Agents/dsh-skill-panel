/**
 * The market's loading placeholders: list rows (default) or the optional grid cards, sharing
 * the same bar and fill classes as the real entries and the installed skeleton.
 */
import { cn } from './styles.js';

/** Placeholder rows for the first screen's list view. */
const FIRST_ROWS = [0, 1, 2, 3];
/** Placeholder cards for the grid first screen (two rows of three at full width). */
const FIRST_CARDS = [0, 1, 2, 3, 4, 5];
/** Tail placeholders while the next page is in flight. */
const TAIL_ROWS = [0, 1];
const TAIL_CARDS = [0, 1, 2];
/** Figure and tag slots (the real card / row always has fixed slots). */
const STAT_SLOTS = [0, 1, 2];
const TAG_STUBS = [0, 1, 2];
/** Category chip placeholders. */
const CHIPS = [0, 1, 2, 3, 4, 5];

/**
 * One list placeholder: 48px icon tile plus two text bars.
 * @returns {import('react').ReactElement} a skeleton row.
 */
function SkeletonRow() {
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

/** One placeholder grid card. @returns {import('react').ReactElement} the card's skeleton. */
function SkeletonCard() {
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
          {TAG_STUBS.map((index) => <span key={index} className={cn('skeletonFill', 'marketSkeletonTag')} />)}
        </div>
        <span className={cn('marketStats')}>
          {STAT_SLOTS.map((index) => (
            <span key={index} className={cn('skeletonFill', 'marketSkeletonStat')} />
          ))}
        </span>
      </div>
    </li>
  );
}

/**
 * The category row's place, drawn while `bootstrap` is in flight.
 * @returns {import('react').ReactElement} six chip-shaped bars.
 */
export function MarketChipsSkeleton() {
  return (
    <div className={cn('marketChips')} aria-hidden="true">
      {CHIPS.map((index) => (
        <span className={cn('skeletonFill', 'marketSkeletonChip')} key={index} />
      ))}
    </div>
  );
}

/**
 * The first screen's placeholder.
 * @param {{label: string, view?: 'list'|'grid'}} props - status text and current view.
 * @returns {import('react').ReactElement} the skeleton list.
 */
export function MarketSkeleton({ label, view = 'list' }) {
  const grid = view === 'grid';
  return (
    <ul className={cn('marketGrid')} data-view={view} role="status" aria-label={label} aria-busy="true">
      {grid
        ? FIRST_CARDS.map((index) => <SkeletonCard key={index} />)
        : FIRST_ROWS.map((index) => <SkeletonRow key={index} />)}
    </ul>
  );
}

/**
 * Tail placeholders that hold the bottom while the next page loads.
 * @param {{view?: 'list'|'grid'}} props - current view.
 * @returns {import('react').ReactElement[]} placeholders for the active view.
 */
export function MarketTailSkeleton({ view = 'list' }) {
  return view === 'grid'
    ? TAIL_CARDS.map((index) => <SkeletonCard key={index} />)
    : TAIL_ROWS.map((index) => <SkeletonRow key={index} />);
}
