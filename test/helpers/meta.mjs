/**
 * `_meta.json` as the panel writes it: **one flat level** (`schemaVersion: 2`), our eight keys
 * beside whatever the package put there.
 *
 * Every test reads through these helpers so a shape change lands in one place instead of
 * twenty assertions.
 *
 * `ledgerOf` reads **only the top level**: if the writer ever nests again, it returns null
 * (or missing keys) and the assertions fail loudly, instead of quietly agreeing with a shape
 * the contract no longer has.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Name of the provenance file inside a skill directory. */
export const META_FILE = '_meta.json';

/** The `_meta.json` schema this plugin writes (bumped when the *shape* changes). */
export const META_SCHEMA = 2;

/**
 * The keys this plugin owns, in the order `writeMeta` emits them. Every other top-level key
 * belongs to the package - `schemaVersion` leads because its presence is what makes a file
 * recognisably current.
 */
export const OWN_KEYS = Object.freeze([
  'schemaVersion', 'source', 'publisherId', 'ownerHandle', 'slug', 'version', 'name', 'installedAt',
]);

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
 * Our eight keys, read from the top level of a skill directory's `_meta.json`.
 * @param {string} target - the skill directory, or the file path itself.
 * @returns {Promise<object|null>} the keys that are present, or null when none of them are.
 */
export async function ledgerOf(target) {
  const meta = await metaOf(target);
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const own = {};
  let seen = false;
  for (const key of OWN_KEYS) {
    if (Object.hasOwn(meta, key)) {
      own[key] = meta[key];
      seen = true;
    }
  }
  return seen ? own : null;
}
