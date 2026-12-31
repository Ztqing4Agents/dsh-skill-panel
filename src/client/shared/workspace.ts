/**
 * Pure helpers for the installed workspace: sidebar width persistence, substring search,
 * collapse windows and the version-check reuse window.
 *
 * No React and no DOM: node can import this module directly and the page / sidebar keep
 * their DOM handlers thin.
 */

import { SIDEBAR_DEFAULT, clampSidebarWidth } from '../host-shell/master-detail.tsx';
import type { Check } from './types.ts';

/** The two market view modes. */
export type MarketView = 'list' | 'grid';

/** The storage subset the helpers touch (window.localStorage satisfies it). */
export interface StorageLike {
  getItem?: (key: string) => string | null;
  setItem?: (key: string, value: string) => void;
}

/** One searchable sidebar entry. */
export interface SearchEntry {
  id?: string;
  searchText?: string;
  label?: string;
  description?: string;
  packageName?: string;
}

/** Sidebar width helpers live with the workspace shell; re-exported for existing callers. */
export {
  SIDEBAR_DEFAULT,
  SIDEBAR_KEY_STEP,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  clampSidebarWidth,
} from '../host-shell/master-detail.tsx';

/** Independent storage key: never the host's own plugin-manager key. */
export const SIDEBAR_STORAGE_KEY = 'dsh.skill-panel.sidebar-width';

/** Version-check answers are reused for five minutes in memory (never persisted). */
export const VERSION_TTL_MS = 5 * 60 * 1000;

/** Independent storage key for the market view mode (list default, grid opt-in). */
export const MARKET_VIEW_STORAGE_KEY = 'dsh.skill-panel.market-view';

/**
 * Accept only the two supported market views.
 * @param {unknown} value - stored or requested value.
 * @returns {'list'|'grid'} the normalized view.
 */
export function normalizeMarketView(value: unknown): MarketView {
  return value === 'grid' ? 'grid' : 'list';
}

/**
 * Read the persisted market view. Any storage failure or unknown value falls back to list.
 * @param {{getItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @returns {'list'|'grid'} the saved view, or list.
 */
export function readMarketView(storage: StorageLike | null | undefined): MarketView {
  try {
    const raw = storage?.getItem?.(MARKET_VIEW_STORAGE_KEY);
    return raw === 'grid' || raw === 'list' ? raw : 'list';
  } catch {
    return 'list';
  }
}

/**
 * Persist one market view, ignoring storage failures.
 * @param {{setItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @param {unknown} value - candidate view.
 * @returns {'list'|'grid'} the normalized view that was written.
 */
export function writeMarketView(storage: StorageLike | null | undefined, value: unknown): MarketView {
  const next = normalizeMarketView(value);
  try {
    storage?.setItem?.(MARKET_VIEW_STORAGE_KEY, next);
  } catch {
    // Storage is an enhancement; the in-memory view still applies.
  }
  return next;
}

/**
 * Read the persisted sidebar width. Storage failures (privacy mode, quota, throwing getter)
 * fall back to the default width instead of taking the panel down.
 * @param {{getItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @returns {number} width in [228, 320].
 */
export function readSidebarWidth(storage: StorageLike | null | undefined): number {
  try {
    const raw = storage?.getItem?.(SIDEBAR_STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return SIDEBAR_DEFAULT;
    const value = Number(raw);
    return Number.isFinite(value) ? clampSidebarWidth(value) : SIDEBAR_DEFAULT;
  } catch {
    return SIDEBAR_DEFAULT;
  }
}

/**
 * Persist one sidebar width, ignoring storage failures.
 * @param {{setItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @param {unknown} width - candidate width.
 * @returns {number} the clamped width that was written (or would have been).
 */
export function writeSidebarWidth(storage: StorageLike | null | undefined, width: unknown): number {
  const next = clampSidebarWidth(width);
  try {
    storage?.setItem?.(SIDEBAR_STORAGE_KEY, String(next));
  } catch {
    // Storage is an enhancement; the in-memory width still applies.
  }
  return next;
}

/**
 * Lower-case and trim a search query. No regular expressions are built from user input.
 * @param {unknown} value - raw query.
 * @returns {string} normalized query.
 */
export function normalizeSearch(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Case-insensitive substring match over an entry's precomputed searchable text.
 * @param {{searchText?: string, label?: string, description?: string, packageName?: string}} entry - entry.
 * @param {unknown} query - raw query.
 * @returns {boolean} true when the normalized query is empty or a substring of the entry text.
 */
export function entryMatches(entry: SearchEntry | null | undefined, query: unknown): boolean {
  const needle = normalizeSearch(query);
  if (needle === '') return true;
  const haystack = normalizeSearch(
    entry?.searchText
      ?? [entry?.label, entry?.description, entry?.packageName].filter((part) => typeof part === 'string').join(' '),
  );
  return haystack.includes(needle);
}

/**
 * Filter entries by substring match.
 * @param {object[]} entries - all entries.
 * @param {unknown} query - raw query.
 * @returns {object[]} matching entries, original order kept.
 */
export function filterEntries<T extends SearchEntry>(entries: T[] | null | undefined, query: unknown): T[] {
  const list = Array.isArray(entries) ? entries : [];
  if (normalizeSearch(query) === '') return list;
  return list.filter((entry) => entryMatches(entry, query));
}

/**
 * The rows shown while a group is folded: the first `limit`, with a selected entry outside
 * that window taking the last slot instead of disappearing.
 * @param {object[]} entries - group entries.
 * @param {string|null} selectedId - currently selected entry id.
 * @param {number} [limit] - slots shown while folded.
 * @returns {object[]} visible entries in group order.
 */
export function collapsedEntries<T extends { id?: string }>(entries: T[] | null | undefined, selectedId: string | null | undefined, limit = 10): T[] {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length <= limit) return list;
  const initial = list.slice(0, limit);
  if (selectedId === null || selectedId === undefined) return initial;
  if (initial.some((entry) => entry?.id === selectedId)) return initial;
  const selected = list.find((entry) => entry?.id === selectedId);
  if (selected === undefined) return initial;
  return [...list.slice(0, Math.max(0, limit - 1)), selected];
}

/**
 * Whether a URL may be used as an external link: only absolute http(s) URLs.
 * @param {unknown} value - candidate URL.
 * @returns {string|null} the URL when it is http(s), otherwise null.
 */
export function safeExternalUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Whether a cached version verdict still counts as fresh inside the five-minute TTL.
 * @param {object|null|undefined} check - cached verdict.
 * @param {number} [now] - current epoch ms.
 * @returns {boolean} true when the entry is missing or older than the TTL (ask again).
 */
export function needsVersionCheck(check: Check | null | undefined, now = Date.now()): boolean {
  if (check === null || check === undefined) return true;
  if (check.phase === 'checking' || check.phase === 'running') return true;
  // A "source removed" verdict is not an answer about versions: once the source is back,
  // the next ensure() asks again instead of waiting out the TTL.
  if (check.phase === 'removed') return true;
  const at = Number(check.at);
  if (!Number.isFinite(at)) return true;
  return now - at >= VERSION_TTL_MS || now < at;
}
