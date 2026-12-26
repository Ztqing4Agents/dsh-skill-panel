/**
 * The shape of `_meta.json`: which keys are ours and how an instant is normalised.
 *
 * One layer only: our eight keys sit at the top level beside whatever the package
 * shipped, and the package's keys are preserved value for value. `schemaVersion` is
 * always `2`, the version this plugin writes.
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
 * Whether a `_meta.json` document is one this plugin wrote.
 *
 * Two markers at once - `source` and `installedAt` - because neither is enough on its own: a
 * package may ship a `source`, and nothing upstream writes `installedAt`. `installedAt` is an
 * epoch-millisecond number.
 * @param {unknown} document - parsed `_meta.json`.
 * @returns {boolean} true when it carries our markers.
 */
export function carriesOurKeys(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return false;
  const record = /** @type {{ source?: unknown, installedAt?: unknown }} */ (document);
  if (typeof record.source !== 'string' || record.source === '') return false;
  const stamp = record.installedAt;
  return typeof stamp === 'number' && Number.isFinite(stamp);
}

/**
 * One instant in epoch milliseconds, from a finite number or the fallback.
 * @param {unknown} value - stored value: epoch milliseconds, or nothing.
 * @param {number} fallback - the instant to use when there is nothing usable.
 * @returns {number} epoch milliseconds.
 */
export function instantOf(value, fallback) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  return fallback;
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
