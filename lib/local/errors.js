/**
 * The local write face's error vocabulary: the eleven codes that describe adding a
 * skill from a path or a GitHub link, and deleting one from the skills root.
 *
 * Those eleven are registered here and nowhere else. `lib/market/errors.js` stays at
 * exactly twenty-one codes, because that table is read as "one row per market code" by
 * both the contract and the gate; a new kind of failure living inside it would
 * change a count the market face is pinned on. Codes the two faces share
 * (`E_BAD_REQUEST`, `E_BAD_NAME`, `E_BAD_PATH`, `E_NOT_FOUND`, `E_NOT_WRITABLE`,
 * `E_SYMLINK_READONLY`, `E_STALE_PATH`, `E_ALREADY_INSTALLED`, `E_SKILL_NAME_INVALID`,
 * `E_PACKAGE_INVALID`, `E_INSTALL_BUSY`, `E_INSTALL_IO`, `E_INTERNAL`) keep the status
 * they already have: the ones both faces raise come from `SHARED_STATUS` in
 * `lib/shared/errors.js`, the rest from `FACE_STATUS` below.
 *
 * `LOCAL_STATUS`, `SHARED_STATUS` and `FACE_STATUS` are consulted before falling back to
 * `E_INTERNAL`: those codes are reused on purpose (backend-api.md 8.1), and turning a
 * reused `409 E_STALE_PATH` into a `500 E_INTERNAL` would hide which disk state the
 * user is in.
 */
import { RouteError, SHARED_STATUS } from '../shared/errors.js';

/**
 * The codes this face introduces, each pinned to one HTTP status.
 *
 * The delete codes stay apart from the add codes because the browser shows a
 * different sentence and a different retry for each: "that path does not exist"
 * is a typo the user can fix in the field, "a skill shipped under this name" is a
 * verdict about the machine, and a delete that failed on disk needs a refresh.
 *
 * The seven git codes are separate for the same reason, one step finer: "the link is
 * not one we understand", "we do not speak that transport", "that repository is not
 * there", "we could not reach it", "it took too long", "git is not installed" and
 * "the repository holds several skills" each need their own sentence and their own
 * next action, and none of them may be shown as a raw system message.
 * @type {Readonly<Record<string, number>>}
 */
export const LOCAL_STATUS = {
  E_ADD_NOT_FOUND: 404,
  E_ADD_NOT_SKILL_DIR: 422,
  E_ADD_SHADOWED: 409,
  E_DELETE_IO: 500,
  E_GIT_SPEC_INVALID: 400,
  E_GIT_NOT_SUPPORTED: 400,
  E_GIT_REPO_NOT_FOUND: 404,
  E_GIT_UNREACHABLE: 502,
  E_GIT_TIMEOUT: 504,
  E_GIT_MISSING: 500,
  E_ADD_AMBIGUOUS_SKILL: 422,
};

/**
 * Statuses for the barrier codes the local face reuses from the installed tab.
 *
 * Kept out of `LOCAL_STATUS` on purpose: that object is the record of the four new
 * codes, and this table is the read-only half of "which status does a reused code
 * have". The values match `docs/contracts/backend-api.md` 8.1.
 */
const FACE_STATUS = {
  E_BAD_REQUEST: 400,
  E_BAD_PATH: 400,
  E_BAD_NAME: 400,
  E_NOT_FOUND: 404,
  E_SYMLINK_READONLY: 409,
  E_NOT_WRITABLE: 409,
  E_STALE_PATH: 409,
  E_INTERNAL: 500,
};

/**
 * An error that already knows its route code.
 */
export class LocalError extends RouteError {
  /**
   * @param {string} code - one of LOCAL_STATUS' keys, or a reused face code.
   * @param {string} message - English developer note, never user-facing text.
   * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
   */
  constructor(code, message, detail = null) {
    const status = LOCAL_STATUS[code] ?? SHARED_STATUS[code] ?? FACE_STATUS[code] ?? 500;
    super(code, message, detail, status);
    this.name = 'LocalError';
  }
}

/**
 * Build a local error.
 * @param {string} code - one of LOCAL_STATUS' keys, or a reused face code.
 * @param {string} message - English developer note.
 * @param {Record<string, unknown>|null} [detail] - optional payload for the browser.
 * @returns {LocalError} the error.
 */
export function localError(code, message, detail = null) {
  return new LocalError(code, message, detail);
}

/**
 * Whether a code is one this face knows how to answer.
 * @param {string} code - candidate code.
 * @returns {boolean} true when LOCAL_STATUS, SHARED_STATUS or FACE_STATUS carries it.
 */
function isKnownCode(code) {
  return Object.hasOwn(LOCAL_STATUS, code)
    || Object.hasOwn(SHARED_STATUS, code)
    || Object.hasOwn(FACE_STATUS, code);
}

/**
 * Coerce anything thrown into a local failure description.
 *
 * A system error that happens to carry a known `E_*` code keeps it; everything else
 * becomes `E_INTERNAL`, so a route never leaks a stray `ENOENT` to the browser.
 * @param {unknown} value - whatever was thrown.
 * @returns {{code: string, message: string, detail: object|null, status: number}} the failure.
 */
export function asLocalError(value) {
  const message = value instanceof Error ? value.message : String(value);
  /** @type {{code?: unknown, detail?: unknown}} */
  const candidate = (typeof value === 'object' || typeof value === 'function') && value !== null ? value : {};
  const raw = typeof candidate.code === 'string' ? candidate.code : '';
  const code = isKnownCode(raw) ? raw : 'E_INTERNAL';
  const status = LOCAL_STATUS[code] ?? SHARED_STATUS[code] ?? FACE_STATUS[code] ?? 500;
  const detail = typeof candidate.detail === 'object' && candidate.detail !== null ? candidate.detail : null;
  return { code, message, detail, status };
}
