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
 * An error that already knows its route code.
 *
 * A plain `Error` with `code` and `detail` attached; each face subclasses it so
 * `instanceof` still tells the faces apart. The subclass sets its own `name`.
 */
export class RouteError extends Error {
  /**
   * @param {string} code - one of the face's `E_*` codes.
   * @param {string} message - English developer note, never user-facing text.
   * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
   */
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'RouteError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Build a route error.
 * @param {string} code - one of the face's `E_*` codes.
 * @param {string} message - English developer note.
 * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
 * @returns {RouteError} the error.
 */
export function routeError(code, message, detail = null) {
  return new RouteError(code, message, detail);
}
