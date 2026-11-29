/**
 * `_meta.json` as the panel writes it: the top-level keys belong to the package, the panel's
 * own account sits in the `_skc` sub-object.
 *
 * Every test that reads the file goes through these two functions. The shape is one decision
 * (`docs/contracts/market-install.md` §3.7.4 I9 / U4), so reading it in ten scattered
 * `JSON.parse(readFile(...))` blocks is how the assertions drift apart - the `_skc` move
 * would otherwise have meant touching every one of them by hand.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Name of the provenance file inside a skill directory. */
export const META_FILE = '_meta.json';

/**
 * Parse a skill directory's `_meta.json`.
 * @param {string} target - the skill directory, or the file path itself.
 * @returns {Promise<object|null>} the document, or null when it is missing / not JSON.
 */
export async function metaOf(target) {
  const path = target.endsWith('.json') ? target : join(target, META_FILE);
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * The panel's own ledger out of a skill directory's `_meta.json`.
 * @param {string} target - the skill directory, or the file path itself.
 * @returns {Promise<object|null>} `_skc`, or null when the file or the sub-object is absent.
 */
export async function ledgerOf(target) {
  const meta = await metaOf(target);
  const ledger = meta === null ? undefined : meta._skc;
  return ledger === undefined || ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)
    ? null
    : ledger;
}
