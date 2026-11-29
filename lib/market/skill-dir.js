/**
 * Two facts every write to a skill directory needs, in one place.
 *
 * They were being answered twice - once in the startup migration, once in the identity
 * backfill - and the two answers disagreed: one refused symlinks, the other walked straight
 * through them, and one took a lock keyed by the handle while the other keyed by the name, so
 * a backfill and an uninstall of the same directory could overlap. Both are properties of "this
 * directory", not of either caller, so they live here.
 */
import { constants } from 'node:fs';
import { access, lstat } from 'node:fs/promises';

/**
 * Why a directory must not be written to, or null when it may be.
 *
 * The three refusals are kept apart on purpose: a **record without a directory** is ordinary
 * (the user deleted it, and clearing that record is the delete route's job), a **symlinked
 * skill** is read-only for this plugin by design (hard constraint 5, and the third of its three
 * layers), and a **read-only directory** is a decision the user made - worth one log line, since
 * somebody wondering why an old record keeps its old shape needs an answer.
 * @param {string} directory - skill directory.
 * @returns {Promise<string|null>} `absent`, `symlink`, `not-dir`, `not-writable`, or null.
 */
export async function refusalOf(directory) {
  let stats;
  try {
    // `lstat`, not `stat`: the entry itself being a link is the fact that matters, and a
    // realpath comparison would be wrong - the skills root may sit under a symlink itself
    // (`$TMPDIR` on macOS is `/var/...`, which resolves to `/private/var/...`), which would make
    // a whole root look read-only.
    stats = await lstat(directory);
  } catch {
    return 'absent';
  }
  if (stats.isSymbolicLink()) return 'symlink';
  if (!stats.isDirectory()) return 'not-dir';
  try {
    await access(directory, constants.W_OK);
  } catch {
    return 'not-writable';
  }
  return null;
}

/**
 * The write-lock key for one skill directory.
 *
 * Keyed by the **directory name**, not by the market identity: an update, an uninstall, an
 * identity backfill and a metadata migration are all "writes to this directory", and the panel's
 * local face already names its writes `local:<name>`. Sharing the key space is what makes them
 * mutually exclusive; a key built from `source:owner:slug` would let a backfill and an uninstall
 * of the same directory run at once, because the handle may differ between the two.
 * @param {string} name - skill directory name.
 * @returns {string} the lock key.
 */
export function writeLockKeyOf(name) {
  return `local:${typeof name === 'string' ? name : ''}`;
}
