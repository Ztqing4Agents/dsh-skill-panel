/**
 * Filesystem helpers shared by the local and market faces.
 *
 * Zero dependencies on purpose: this module imports only `node:*` and may never be
 * imported from another face's directory.
 */
import { lstat, open } from 'node:fs/promises';

/**
 * Best-effort directory fsync, so the rename itself survives a crash.
 *
 * Directory fsync is not portable: on platforms that refuse it the failure is
 * swallowed and the caller carries on, because by then the rename has already landed.
 * @param {string} directory - directory to sync.
 * @returns {Promise<void>} resolves either way.
 */
export async function syncDirectory(directory) {
  let handle;
  try {
    handle = await open(directory, 'r');
    await handle.sync();
  } catch {
    // Directory fsync is not portable; the rename already landed.
  } finally {
    try {
      await handle?.close();
    } catch {
      // Already closed.
    }
  }
}

/**
 * Whether a path exists, without following a final symlink.
 *
 * `lstat` is used so a dangling link still counts as "something is there": the caller
 * is asking whether the name is occupied, not whether its target can be read.
 * @param {string} path - absolute path.
 * @returns {Promise<boolean>} true when something is there.
 */
export async function pathExists(path) {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}
