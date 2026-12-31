/**
 * The install pipeline's landing half: the swap, the three update failure codes and the
 * ledger append.
 *
 * Extracted from `install.js` (M3 backend cleanup); the logic is unchanged.
 */
import { mkdir, rename, rm, rmdir } from 'node:fs/promises';

import { marketError } from './errors.js';
import { BACKUP_PREFIX } from '../shared/constants.js';
import { syncDirectory } from '../shared/fs-utils.js';
import { describe } from './install-fetch.js';
import { dotPath, existingInfoOf, existingVersion, stagePackage, verifyLanded } from './install-stage.js';

/**
 * Put the parked old version back where the skill directory belongs.
 * @param {string} backup - parked directory.
 * @param {string} target - where it has to be.
 * @returns {Promise<boolean>} true when the rename landed.
 */
export async function restoreBackup(backup, target) {
  try {
    await rename(backup, target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run one install while holding the per-target lock.
 * @param {Record<string, any>} baseDeps - installer dependencies.
 * @param {{sourceId: string, source: Record<string, any>, owner: string, slug: string, version: string|null}} ref - item reference.
 * @returns {Promise<object>} the install result.
 */
export async function installLocked(baseDeps, ref) {
  const deps = /** @type {Record<string, any>} */ ({ ...baseDeps, source: ref.source });
  let temp = null;
  try {
    const staged = await stagePackage(baseDeps, ref, { update: false });
    temp = staged.temp;
    const { packagePlan, declaredName, target, version, written, metaPaths } = staged;

    try {
      await mkdir(target, { mode: 0o755 });
    } catch (cause) {
      if (cause?.code === 'EEXIST') {
        const info = await existingInfoOf(target);
        throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
          path: target,
          existing: {
            name: declaredName,
            version: info.version,
            sourceId: info.sourceId,
            ownerHandle: info.ownerHandle,
          },
        });
      }
      throw marketError('E_INSTALL_IO', `could not claim the skill directory (${describe(cause)})`);
    }
    try {
      await rename(temp, target);
      temp = null;
    } catch (cause) {
      // The claim was ours only while it is empty. Removing a directory somebody else
      // filled during the race would delete their content; an empty leftover is all this
      // failure is allowed to clean up (same rule as `landSkill`).
      try {
        await rmdir(target);
      } catch {
        // Not empty, or already gone: leave it alone.
      }
      if (cause?.code === 'EEXIST' || cause?.code === 'ENOTEMPTY') {
        const info = await existingInfoOf(target);
        throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
          path: target,
          existing: {
            name: declaredName,
            version: info.version,
            sourceId: info.sourceId,
            ownerHandle: info.ownerHandle,
          },
        });
      }
      throw marketError('E_INSTALL_IO', `could not move the skill into place (${describe(cause)})`);
    }
    await syncDirectory(deps.skillsRoot);

    try {
      await verifyLanded(target, declaredName, ref.sourceId);
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }

    const totalBytes = written.reduce((sum, file) => sum + file.size, 0);
    /** Distinct paths that now exist on disk: a package `_meta.json` is overwritten,
     * not added, so counting write operations would report one file too many. */
    const paths = new Set(written.map((file) => file.path));
    for (const metaPath of metaPaths) paths.add(metaPath);
    try {
      await deps.store.append({
        source: ref.sourceId,
        publisherId: packagePlan.publisherId ?? '',
        ownerHandle: ref.owner,
        slug: ref.slug,
        name: declaredName,
        version,
        files: paths.size,
        bytes: totalBytes,
      });
    } catch (cause) {
      throw marketError(
        'E_INSTALL_IO',
        `the skill landed but the ledger was not written (${describe(cause)})`,
        { path: target, name: declaredName },
      );
    }
    return {
      name: declaredName,
      path: target,
      version,
      source: ref.sourceId,
      owner: ref.owner,
      slug: ref.slug,
      files: paths.size,
      bytes: totalBytes,
    };
  } finally {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true });
    }
  }
}

/**
 * Run one overwrite-install while holding the same per-target lock `install` takes.
 *
 * The stages are the install pipeline's plus the two only an update has: carrying the old
 * enabled state onto the new package (before the swap, because it is written into the new
 * bytes) and swapping directories instead of creating one. Nothing touches the target
 * until the swap, so every earlier failure leaves the old version byte-identical; the swap
 * is two renames, so at every instant one whole directory exists on disk. After the swap
 * the three new codes take over: restored (old version whole again), lost (directory gone,
 * old version parked in `.skc-backup-*`, kept) and unconfirmed (new version landed and read
 * back, ledger not written, backup kept).
 * @param {Record<string, any>} baseDeps - installer dependencies.
 * @param {{sourceId: string, source: Record<string, any>, owner: string, slug: string, version: string,
 *   name: string}} ref - the update: identity, target version and the existing directory name.
 * @param {string} target - the skill directory being replaced.
 * @param {(step: string) => void} [onProgress] - optional callback fired at each real swap step.
 * @returns {Promise<object>} the update result, including `from`.
 */
export async function updateLocked(baseDeps, ref, target, onProgress) {
  const report = typeof onProgress === 'function' ? onProgress : () => {};
  const deps = /** @type {Record<string, any>} */ ({ ...baseDeps, source: ref.source });
  const name = ref.name;
  const to = ref.version;
  const from = await existingVersion(target);
  let temp = null;
  let backup = null;
  let keepBackup = false;
  try {
    report('checking');
    const staged = await stagePackage(baseDeps, ref, { update: true, target });
    temp = staged.temp;
    const { packagePlan, written, metaPaths } = staged;
    backup = dotPath(deps.skillsRoot, BACKUP_PREFIX);
    report('removing');
    try {
      await rename(target, backup);
    } catch (cause) {
      backup = null;
      throw marketError('E_INSTALL_IO', `could not move the old version aside (${describe(cause)})`);
    }
    report('installing');
    try {
      await rename(temp, target);
      temp = null;
    } catch (cause) {
      report('restoring');
      const restored = await restoreBackup(backup, target);
      keepBackup = !restored;
      if (restored) {
        throw marketError('E_UPDATE_RESTORED', `the swap failed, ${name} was restored`, { name, path: target, from });
      }
      throw marketError(
        'E_UPDATE_LOST',
        `the swap failed and the old version is at ${backup} (${describe(cause)})`,
        { name, path: target, backup, from },
      );
    }
    await syncDirectory(deps.skillsRoot);
    try {
      await verifyLanded(target, name, ref.sourceId);
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      report('restoring');
      const restored = await restoreBackup(backup, target);
      keepBackup = !restored;
      if (restored) {
        throw marketError('E_UPDATE_RESTORED', `the new version did not read back, ${name} was restored`, {
          name, path: target, from,
        });
      }
      throw marketError(
        'E_UPDATE_LOST',
        `the new version did not read back and the old one is at ${backup} (${describe(error)})`,
        { name, path: target, backup, from },
      );
    }
    const totalBytes = written.reduce((sum, file) => sum + file.size, 0);
    const paths = new Set(written.map((file) => file.path));
    for (const metaPath of metaPaths) paths.add(metaPath);
    try {
      await deps.store.append({
        source: ref.sourceId,
        publisherId: packagePlan.publisherId ?? '',
        ownerHandle: ref.owner,
        slug: ref.slug,
        name,
        version: to,
        files: paths.size,
        bytes: totalBytes,
      });
    } catch (cause) {
      keepBackup = true;
      throw marketError(
        'E_UPDATE_UNCONFIRMED',
        `the new version landed but the ledger was not written (${describe(cause)})`,
        { name, path: target, from },
      );
    }
    try {
      await rm(backup, { recursive: true, force: true });
    } catch {
      // U10 is housekeeping: the update already succeeded.
    }
    backup = null;
    return {
      name,
      path: target,
      version: to,
      from,
      source: ref.sourceId,
      owner: ref.owner,
      slug: ref.slug,
      files: paths.size,
      bytes: totalBytes,
    };
  } finally {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true });
    }
    if (backup !== null && !keepBackup) {
      try {
        await rm(backup, { recursive: true, force: true });
      } catch {
        // Same housekeeping rule as U10.
      }
    }
  }
}
