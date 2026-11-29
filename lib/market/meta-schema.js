/**
 * The shape of `_meta.json`: which keys are ours, how the older shapes read, and how one is
 * brought up to the current schema.
 *
 * Three rounds wrote three shapes, and every reader has to understand all of them:
 *
 * 1. R7/R8 - flat, our keys at the top level, and **either** an `ownerId` holding a handle
 *    (the oldest records, no `ownerHandle`) **or** `ownerId` (a stable id) beside
 *    `ownerHandle`.
 * 2. R9 - our keys nested under `_skc`, the package's keys left untouched at the top level.
 * 3. R12 on - flat again, with `schemaVersion: 2` and no `_skc`.
 *
 * The functions here are pure and shared on purpose: the installer decides what to write, the
 * startup migration decides what an old file should become, and `lib/scan.js` has its own copy
 * of the flatten step because the local-disk half must not import the market half. If a shape
 * is discovered or corrected, it is corrected here first.
 */

/** The `_meta.json` schema this plugin writes. Bumped when the shape changes, not the content. */
export const META_SCHEMA_VERSION = 2;

/**
 * The keys this plugin owns, in the order `writeMeta` emits them.
 *
 * Everything else in the file belongs to the package that shipped it (ClawHub's CLI writes
 * `ownerId`, `publishedAt`, `slug`, `version`) and is preserved value for value.
 */
export const OUR_META_KEYS = [
  'schemaVersion',
  'source',
  'publisherId',
  'ownerHandle',
  'slug',
  'version',
  'name',
  'installedAt',
];

/**
 * Collapse the nested shape (R9) into flat keys.
 *
 * The nested `ownerId` is our publisher id under its old name, so it lands on `publisherId`
 * rather than overwriting the package's numeric `ownerId` at the top level - those two are
 * different id spaces and the merge order decides which one survives.
 * @param {unknown} document - parsed `_meta.json`.
 * @returns {Record<string, unknown>} a flat document (the input itself when there is no `_skc`).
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

/**
 * Whether a `_meta.json` document is one this plugin wrote.
 *
 * Two markers at once - `source` and `installedAt` - because neither is enough on its own: a
 * package may ship a `source`, and nothing upstream writes `installedAt`. `installedAt` counts
 * as both an epoch-millisecond number and an ISO string (what the shapes before it wrote).
 * @param {unknown} document - parsed (and flattened) `_meta.json`.
 * @returns {boolean} true when it carries our markers.
 */
export function carriesOurKeys(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return false;
  if (typeof document.source !== 'string' || document.source === '') return false;
  const stamp = document.installedAt;
  if (typeof stamp === 'number') return Number.isFinite(stamp);
  return typeof stamp === 'string' && stamp !== '';
}

/**
 * True when an `ownerId` value is the package's numeric account id rather than one of ours.
 * @param {unknown} value - the stored value.
 * @returns {boolean} true for `820028` and `"820028"`.
 */
function isPackageOwnerId(value) {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && /^\d+$/.test(value));
}

/**
 * Drop a leftover `ownerId` that holds one of our old handles instead of the package's id.
 *
 * Both sides have used the key `ownerId`, so the key name cannot decide whose value this is;
 * its **shape** can. Package ids are account numbers, while every id this plugin has put there
 * is opaque and carries letters, `-` or `_` (`indiv-ztqing`, `guipi888`, `user_7e37093e`). So:
 * all digits means the package's and is kept, anything else means ours and is dropped - our id
 * is written under `publisherId` now, and leaving the old spelling behind would put two
 * id-shaped keys in one file as if they described the same thing.
 *
 * Only documents that are ours are touched: a plain upstream `_meta.json` keeps every key it
 * brought, whatever its `ownerId` looks like.
 * @param {Record<string, unknown>} document - flattened document.
 * @returns {Record<string, unknown>} the same document, minus a stale own `ownerId`.
 */
export function dropStaleOwnOwnerId(document) {
  if (!carriesOurKeys(document) || !Object.hasOwn(document, 'ownerId')) return document;
  if (isPackageOwnerId(document.ownerId)) return document;
  const { ownerId: _stale, ...rest } = document;
  return rest;
}

/**
 * One instant in epoch milliseconds, from any of the three shapes the field has had.
 * @param {unknown} value - stored value: number, ISO string, or nothing.
 * @param {number} fallback - the instant to use when there is nothing usable.
 * @returns {number} epoch milliseconds.
 */
export function instantOf(value, fallback) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value !== '') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

/**
 * Bring one `_meta.json` document up to the current schema - **shape only, never identity**.
 *
 * The rules, in order:
 *
 * - R9's `_skc` is flattened away (`_skc` is never written again);
 * - a document that is not ours is returned untouched, byte for byte: the package's metadata is
 *   not this plugin's to normalise;
 * - already at `schemaVersion: 2` and carrying a millisecond `installedAt` ⇒ nothing to do;
 * - the oldest flat shape (`ownerId` with no `ownerHandle`) put a **handle** in the id slot, so
 *   that value becomes `ownerHandle` and `publisherId` stays empty - the truth is unknown, and
 *   guessing would be worse than waiting for the next update check to fill it in;
 * - the R8 flat shape that does carry `ownerHandle` put the **stable id** in the id slot, so
 *   that value becomes `publisherId`;
 * - a non-numeric `ownerId` in a document of ours is dropped either way
 *   (`dropStaleOwnOwnerId`), and an ISO `installedAt` becomes milliseconds.
 *
 * `version`, `slug`, `name` and `ownerHandle` are never rewritten, and no key is added except
 * `schemaVersion` and the two moves above: a migration that "helpfully" refreshes a version
 * would be the update path wearing a disguise.
 * @param {unknown} document - parsed `_meta.json`.
 * @param {number} now - clock, for a document whose `installedAt` cannot be read.
 * @returns {{document: Record<string, unknown>, changed: boolean}} the target shape, and
 *   whether it differs from the input.
 */
export function migrateMetaDocument(document, now) {
  const flat = flattenMeta(document);
  const wasNested = typeof document === 'object' && document !== null && Object.hasOwn(document, '_skc');
  if (!carriesOurKeys(flat)) return { document: flat, changed: wasNested };
  const next = { ...flat };
  const idSlot = next.ownerId;
  const hasHandle = typeof next.ownerHandle === 'string' && next.ownerHandle !== '';
  if (!isPackageOwnerId(idSlot) && idSlot !== undefined && idSlot !== '') {
    if (!hasHandle) {
      // The oldest shape: the id slot held a handle and there was no separate handle field.
      next.ownerHandle = idSlot;
      if (next.publisherId === undefined) next.publisherId = '';
    } else if (next.publisherId === undefined || next.publisherId === '') {
      // R8: `ownerId` beside `ownerHandle` was this plugin's own stable id.
      next.publisherId = idSlot;
    }
  }
  const withoutStale = dropStaleOwnOwnerId(next);
  const fields = {
    ...withoutStale,
    schemaVersion: META_SCHEMA_VERSION,
    installedAt: instantOf(withoutStale.installedAt, now),
  };
  // Canonical order: our keys as `writeMeta` writes them, then whatever the package kept. The
  // order is cosmetic to every reader, but a migration that shuffles keys on every run would
  // fail its own idempotence check, and "the file the installer would have written" is the
  // easiest target to reason about.
  const migrated = {};
  for (const key of OUR_META_KEYS) {
    if (Object.hasOwn(fields, key)) migrated[key] = fields[key];
  }
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(migrated, key)) migrated[key] = value;
  }
  const changed = JSON.stringify(migrated) !== JSON.stringify(document);
  return { document: migrated, changed };
}

/**
 * Order a document the way `writeMeta` writes it: our eight keys first, then everything kept
 * from the package. Purely cosmetic - readers do not depend on key order - but an operator
 * opening the file sees ours together instead of interleaved.
 * @param {Record<string, unknown>} kept - the package's keys (already filtered).
 * @param {{source: string, publisherId: string, ownerHandle: string, slug: string,
 *   version: string, name: string, installedAt: number}} facts - this install's facts.
 * @returns {Record<string, unknown>} the document to write.
 */
export function composeMeta(kept, facts) {
  return {
    schemaVersion: META_SCHEMA_VERSION,
    source: facts.source,
    publisherId: facts.publisherId,
    ownerHandle: facts.ownerHandle,
    slug: facts.slug,
    version: facts.version,
    name: facts.name,
    installedAt: facts.installedAt,
    ...kept,
  };
}
