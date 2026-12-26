/**
 * The shared shape of a route error across the two faces.
 *
 * Both the local face and the market face raise errors that already know their route
 * code and their HTTP status. What they share lives here, in a zero-dependency module,
 * so the local face can build and classify its errors without importing the market
 * face: a package code such as `E_PACKAGE_INVALID` means the same thing on either side,
 * and the status for it is the same number.
 */

/**
 * The codes both faces can raise, each pinned to one HTTP status.
 *
 * Only codes that exist on both sides belong here. Codes that describe one face - the
 * market's upstream codes, the local face's add and git codes - stay in that face's own
 * table, which is built on top of this one.
 * @type {Readonly<Record<string, number>>}
 */
export const SHARED_STATUS = Object.freeze({
  E_BAD_REQUEST: 400,
  E_ALREADY_INSTALLED: 409,
  E_SKILL_NAME_INVALID: 422,
  E_PACKAGE_INVALID: 422,
  E_INSTALL_BUSY: 429,
  E_INSTALL_IO: 500,
  E_INTERNAL: 500,
});

/**
 * The write face's status table: one frozen record, read by `statusOf` and by the tests.
 *
 * Exported so the contract can be checked against the code instead of against a copy of it:
 * a `code`/`status` pair that exists twice drifts, and a drifted pair is a route answering
 * 409 for something the browser keeps retrying.
 *
 * Three of the six live here only. `E_FILE_CHANGED`, `E_VERIFY_FAILED` and `E_WRITE_FAILED`
 * are raised by the writer, never by an orchestration step, so they never pass through
 * `asLocalError` (whose `LOCAL_STATUS` / `MARKET_STATUS` / `FACE_STATUS` tables do not list
 * them and would turn them into `500 E_INTERNAL`). `statusOf` is their only exit.
 * @type {Readonly<Record<string, number>>}
 */
export const WRITE_STATUS = Object.freeze({
  E_SYMLINK_READONLY: 409,
  E_STALE_PATH: 409,
  E_FILE_CHANGED: 409,
  E_NOT_WRITABLE: 409,
  E_VERIFY_FAILED: 500,
  E_WRITE_FAILED: 500,
});

/**
 * An error that already knows its route code and HTTP status.
 *
 * A plain `Error` with `code`, `status` and `detail` attached; each face subclasses it so
 * `instanceof` still tells the faces apart. The subclass sets its own `name`.
 */
export class RouteError extends Error {
  /**
   * @param {string} code - one of the face's `E_*` codes.
   * @param {string} message - English developer note, never user-facing text.
   * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
   * @param {number} [status] - explicit HTTP status; omitted, looked up in `SHARED_STATUS` then `WRITE_STATUS`.
   */
  constructor(code, message, detail = null, status) {
    super(message);
    this.name = 'RouteError';
    this.code = code;
    this.status = typeof status === 'number' ? status : (SHARED_STATUS[code] ?? WRITE_STATUS[code] ?? 500);
    this.detail = detail;
  }
}

/**
 * Build a route error.
 * @param {string} code - one of the face's `E_*` codes.
 * @param {string} message - English developer note.
 * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
 * @param {number} [status] - explicit HTTP status; omitted, looked up in `SHARED_STATUS` then `WRITE_STATUS`.
 * @returns {RouteError} the error.
 */
export function routeError(code, message, detail = null, status) {
  return new RouteError(code, message, detail, status);
}

/**
 * Describe a system error without leaking a stack.
 * @param {unknown} cause - whatever was thrown.
 * @returns {string} a short description, prefixed with the code when it carries one.
 */
export function describeError(cause) {
  if (cause instanceof Error) {
    const failure = /** @type {Error & { code?: unknown }} */ (cause);
    const code = typeof failure.code === 'string' ? failure.code : '';
    return code === '' ? failure.message : `${code}: ${failure.message}`;
  }
  return String(cause);
}
