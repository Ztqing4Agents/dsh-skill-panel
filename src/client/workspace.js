/**
 * Pure helpers for the installed workspace: sidebar width persistence, substring search,
 * collapse windows and the version-check reuse window.
 *
 * No React and no DOM: node can import this module directly and the page / sidebar keep
 * their DOM handlers thin.
 */

/** Sidebar width bounds and default (px). */
export const SIDEBAR_MIN = 228;
export const SIDEBAR_MAX = 320;
export const SIDEBAR_DEFAULT = 228;
export const SIDEBAR_KEY_STEP = 16;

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
export function normalizeMarketView(value) {
  return value === 'grid' ? 'grid' : 'list';
}

/**
 * Read the persisted market view. Any storage failure or unknown value falls back to list.
 * @param {{getItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @returns {'list'|'grid'} the saved view, or list.
 */
export function readMarketView(storage) {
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
export function writeMarketView(storage, value) {
  const next = normalizeMarketView(value);
  try {
    storage?.setItem?.(MARKET_VIEW_STORAGE_KEY, next);
  } catch {
    // Storage is an enhancement; the in-memory view still applies.
  }
  return next;
}

/**
 * Round and clamp one sidebar width to the supported range.
 * @param {unknown} value - candidate width.
 * @param {number} [fallback] - value used when the candidate is not finite.
 * @returns {number} an integer in [228, 320].
 */
export function clampSidebarWidth(value, fallback = SIDEBAR_DEFAULT) {
  const raw = Number(value);
  if (!Number.isFinite(raw)) {
    const base = Number(fallback);
    if (!Number.isFinite(base)) return SIDEBAR_DEFAULT;
    return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(base)));
  }
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(raw)));
}

/**
 * Read the persisted sidebar width. Storage failures (privacy mode, quota, throwing getter)
 * fall back to the default width instead of taking the panel down.
 * @param {{getItem?: Function}|null|undefined} storage - usually window.localStorage.
 * @returns {number} width in [228, 320].
 */
export function readSidebarWidth(storage) {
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
export function writeSidebarWidth(storage, width) {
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
export function normalizeSearch(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Case-insensitive substring match over an entry's precomputed searchable text.
 * @param {{searchText?: string, label?: string, description?: string, packageName?: string}} entry - entry.
 * @param {unknown} query - raw query.
 * @returns {boolean} true when the normalized query is empty or a substring of the entry text.
 */
export function entryMatches(entry, query) {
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
export function filterEntries(entries, query) {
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
export function collapsedEntries(entries, selectedId, limit = 10) {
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
export function safeExternalUrl(value) {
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
export function needsVersionCheck(check, now = Date.now()) {
  if (check === null || check === undefined) return true;
  if (check.phase === 'checking' || check.phase === 'running') return true;
  const at = Number(check.at);
  if (!Number.isFinite(at)) return true;
  return now - at >= VERSION_TTL_MS || now < at;
}
