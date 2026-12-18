/**
 * Dot-prefixed working directory names shared by both faces.
 *
 * Every staging directory an install or an update creates inside the skills root starts
 * with a dot, so the scanner (`lib/scan.js`) skips it: the only visible moment of a
 * write is the final rename. The names live here because the local face stages copies
 * with the same prefix the market installer uses, and the local face must not import
 * the installer to learn it.
 */

/** Prefix of the temp directory an install stages into. */
export const TEMP_PREFIX = '.skc-install-';

/** Prefix of the staging directory an update writes into (same dot rule). */
export const UPDATE_PREFIX = '.skc-update-';

/** Prefix of the directory the replaced version is parked in until the swap is done. */
export const BACKUP_PREFIX = '.skc-backup-';
