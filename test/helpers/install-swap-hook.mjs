/**
 * Test-only seam injection for `lib/market/install-swap.js`.
 *
 * Node ESM namespaces are immutable, so the loader injects shared mutable hook lookups
 * into the transformed module while production source stays untouched.
 */

/**
 * Inject the two failure hooks into the install-swap source before esbuild transforms it.
 * @param {string} source - original `lib/market/install-swap.js` text.
 * @returns {string} transformed source with test hooks.
 */
export function withInstallSwapHooks(source) {
  const verifyLine = 'await verifyLanded(target, name, ref.sourceId);';
  const restoreBlock = `      report('restoring');
      const restored = await restoreBackup(backup, target);`;
  const hookedRestore = `      report('restoring');
      const restored = typeof globalThis.__SKC_TEST_HOOKS__.failRestoreBackup === 'function'
        ? await globalThis.__SKC_TEST_HOOKS__.failRestoreBackup(backup, target)
        : await restoreBackup(backup, target);`;

  let out = source;
  if (!out.includes(verifyLine)) throw new Error('install-swap hook: verifyLanded line not found');
  if (!out.includes(restoreBlock)) throw new Error('install-swap hook: restoreBackup block not found');
  out = out.replace(verifyLine, `if (globalThis.__SKC_TEST_HOOKS__.failVerifyLanded) {
        await globalThis.__SKC_TEST_HOOKS__.failVerifyLanded(target);
      }
    ${verifyLine}`);
  out = out.replaceAll(restoreBlock, hookedRestore);
  return out;
}
