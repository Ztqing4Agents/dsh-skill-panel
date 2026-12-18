/**
 * The one flattening of `_meta.json`, shared by every reader of that file.
 *
 * Three rounds wrote three shapes, and both faces read all of them:
 *
 * 1. flat, our keys at the top level, with `ownerId` holding a handle (oldest records)
 *    or a stable id beside `ownerHandle`;
 * 2. the nested shape: our keys under `_skc`, the package's keys untouched at the top;
 * 3. flat again, with `schemaVersion: 2` and no `_skc`.
 *
 * `lib/scan.js` (the local-disk reader) and `lib/market/meta-schema.js` (the installer
 * and migration) must agree byte for byte on what a document says - a directory read one
 * way here and written back another way there would rewrite a user's metadata. Keeping
 * the function in one zero-dependency module is what lets both import the same copy
 * without either face depending on the other.
 */

/**
 * Collapse the nested shape (round 9) into flat keys.
 *
 * The nested `ownerId` is our publisher id under its old name, so it lands on
 * `publisherId` rather than overwriting the package's numeric `ownerId` at the top
 * level - those two are different id spaces and the merge order decides which one
 * survives. The nested object is merged over the top level, so a document carrying
 * both shapes reads as one and its `_skc` key disappears.
 * @param {unknown} document - parsed `_meta.json`.
 * @returns {Record<string, unknown>} a flat document; `{}` for a non-object input.
 */
export function flattenMeta(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return {};
  const flat = { ...document };
  const nested = flat._skc;
  delete flat._skc;
  if (typeof nested !== 'object' || nested === null || Array.isArray(nested)) return flat;
  const { ownerId: legacyId, ...rest } = /** @type {Record<string, unknown>} */ (nested);
  Object.assign(flat, rest);
  if (flat.publisherId === undefined && legacyId !== undefined) flat.publisherId = legacyId;
  return flat;
}
