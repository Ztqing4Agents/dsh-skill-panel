/**
 * The market error vocabulary.
 *
 * One `E_*` code per failure the market routes can report, each pinned to one HTTP
 * status so the route layer never has to guess. Codes that describe the upstream
 * (unavailable / timed out / unreadable answer) are kept apart from codes that
 * describe the package (invalid / checksum mismatch) because the browser shows a
 * different sentence and offers a different retry for each.
 *
 * A failure may carry a small `detail` object: the market routes are the only
 * routes in this plugin that put anything other than `null` in `data` on failure,
 * because the browser needs the existing path or the declared name to explain
 * itself. See docs/contracts/backend-api.md .
 *
 * `E_SKILL_NAME_INVALID` and `E_SKILL_NAME_MISMATCH` are two different sentences on
 * purpose: the first says the package's name does not obey the skill-name grammar (the
 * package is broken), the second says a perfectly valid name is not the one this directory
 * holds (the market address now points somewhere else). Only the update path can raise the
 * second - an install has no installed name to compare against.
 *
 * The three update codes are a partition of the outcomes that happen *after* the
 * skill directory has been touched: restored (the old version is whole again),
 * lost (the directory is gone and the old version waits in a backup) and
 * unconfirmed (the new version landed and read back, the ledger did not). A failure
 * before that point reports `E_INSTALL_IO` or an upstream code - reporting
 * `E_INSTALL_IO` for "already rolled back" would hide which disk state the user has.
 */

import { RouteError, SHARED_STATUS } from '../shared/errors.js';

/**
 * HTTP status for every market error code.
 *
 * The codes both faces can raise come from `SHARED_STATUS` (`lib/shared/errors.js`);
 * the rest are listed here. `E_NOT_FOUND` belongs here although the local face raises
 * it too (pinned in `lib/local/errors.js`): the Git source uses it for a skill missing
 * from the snapshot, and without a row here `marketError('E_NOT_FOUND', ...)` would fall
 * back to 500. The sets are disjoint, so the merged object has one row per market code.
 */
export const MARKET_STATUS = {
  ...SHARED_STATUS,
  E_BAD_QUERY: 400,
  E_NOT_FOUND: 404,
  E_SOURCE_UNKNOWN: 400,
  E_SKILL_NAME_MISMATCH: 422,
  E_DOWNLOAD_FAILED: 502,
  E_SOURCE_BAD_RESPONSE: 502,
  E_SOURCE_UNAVAILABLE: 503,
  E_SOURCE_TIMEOUT: 504,
  E_NOT_MARKET_INSTALLED: 409,
  E_ALREADY_UP_TO_DATE: 409,
  E_UPDATE_RESTORED: 500,
  E_UPDATE_LOST: 500,
  E_UPDATE_UNCONFIRMED: 500,
  // Index-source management (v2.1.0): the input chain, the ledger and the Git cache.
  E_SOURCE_INPUT_INVALID: 400,
  E_SOURCE_SCHEME_FORBIDDEN: 400,
  E_SOURCE_PRIVATE_ADDRESS: 400,
  E_SOURCE_NOT_GIT: 400,
  E_SOURCE_DUPLICATE: 409,
  E_SOURCE_LIMIT: 409,
  E_SOURCE_UNREACHABLE: 502,
  E_SOURCE_EMPTY: 422,
  E_SOURCE_SAVE_FAILED: 500,
  E_SOURCE_NOT_FOUND: 404,
  E_SOURCE_GONE: 404,
  // Index-source management (v2.1.0 Phase 2): visibility floors and the JSON index engine.
  E_SOURCE_LAST_VISIBLE: 409,
  E_SOURCE_INDEX_INVALID: 502,
  E_SOURCE_INDEX_EMPTY: 422,
  E_SOURCE_TOO_LARGE: 413,
  E_SOURCE_REDIRECT: 502,
};

/**
 * An error that already knows its route code.
 */
export class MarketError extends RouteError {
  /**
   * @param {string} code - one of MARKET_STATUS' keys.
   * @param {string} message - English developer note, never user-facing text.
   * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
   */
  constructor(code, message, detail = null) {
    super(code, message, detail, MARKET_STATUS[code] ?? 500);
    this.name = 'MarketError';
  }
}

/**
 * Build a market error.
 * @param {string} code - one of MARKET_STATUS' keys.
 * @param {string} message - English developer note.
 * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
 * @returns {MarketError} the error.
 */
export function marketError(code, message, detail = null) {
  return new MarketError(code, message, detail);
}

/**
 * Build the error for a malformed upstream answer.
 * @param {string} message - English developer note.
 * @returns {MarketError} an `E_SOURCE_BAD_RESPONSE` error.
 */
export function badResponse(message) {
  return marketError('E_SOURCE_BAD_RESPONSE', message);
}

/**
 * Whether a value is already a market error.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for a MarketError.
 */
export function isMarketError(value) {
  return value instanceof MarketError;
}

/**
 * Coerce anything thrown into a market error.
 *
 * A system error that happens to carry a known `E_*` code keeps it; everything else
 * becomes `E_INTERNAL`, so a route never leaks a stray `ENOENT` to the browser.
 * @param {unknown} value - whatever was thrown.
 * @returns {MarketError} the coerced error.
 */
export function asMarketError(value) {
  if (value instanceof MarketError) return value;
  const message = value instanceof Error ? value.message : String(value);
  /** @type {{code?: unknown, detail?: unknown}} */
  const candidate = (typeof value === 'object' || typeof value === 'function') && value !== null ? value : {};
  const code = typeof candidate.code === 'string' && Object.hasOwn(MARKET_STATUS, candidate.code)
    ? candidate.code
    : 'E_INTERNAL';
  const detail = typeof candidate.detail === 'object' && candidate.detail !== null
    ? /** @type {Record<string, unknown>} */ (candidate.detail)
    : null;
  return new MarketError(code, message, detail);
}

/**
 * HTTP status for whatever was thrown.
 * @param {unknown} value - whatever was thrown.
 * @returns {number} the status to send.
 */
export function statusOfMarketError(value) {
  return MARKET_STATUS[asMarketError(value).code] ?? 500;
}
