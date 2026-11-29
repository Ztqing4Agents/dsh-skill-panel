/**
 * The one definition of "the same skill", shared by every place that has to judge it.
 *
 * Three callers, three candidate sets, one relation (see `docs/contracts/market-routes.md`
 * §3.7.1 #8, §3.7.7 P5 and §5 of the drift design): **`source` and `slug` compared letter
 * for letter, `owner` deliberately left out**. `owner` is the one field upstream keeps
 * renaming - one namespace answered to `namespace.handle = indiv-guipi`,
 * `namespace.displayName = user_2dc8a2f8` and `upstream_owner_login = guipi888` in the same
 * 2026-11 sample - so a judgement that lets `owner` in can only be reproduced by re-reading
 * the live upstream, which is what broke in the first place.
 *
 * `slug` is **not globally unique inside one source** (a live 2026-11 sample had four rows
 * named `dev-expert`), so uniqueness is always a property of the **candidate set** the
 * caller actually saw, never of a URL. That is why `pickRow` takes rows and an explicit
 * completeness flag instead of trusting the request.
 *
 * `owner` here always means "the handle the upstream uses **now**". `_meta.json`'s `ownerId`
 * means "the handle at install time". The two being different is drift, not damage.
 *
 * Pure: no I/O, no clock, no `Date`, no `Math.random`. Layer L1
 * (`docs/contracts/acceptance.md` appendix D.1); `test/market-identity.test.mjs`.
 */
import { namespaceIdOf, textOrNull } from './normalize.js';

/**
 * One string field of a reference, never `undefined`.
 * @param {unknown} value - candidate.
 * @returns {string} the text, or an empty string.
 */
function fieldOf(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * The three fields of a reference, under the one spelling every caller can hand over.
 *
 * `source` (the ledger's spelling) and `sourceId` (the scan row's and the route's spelling)
 * are the same field; accepting both keeps every caller from having to rename its object,
 * and the produced keys stay byte-identical to `normalize.js`'s `marketId`.
 * @param {unknown} ref - `{source|sourceId, owner, slug}`.
 * @returns {{source: string, owner: string, slug: string}} the parts.
 */
function partsOf(ref) {
  const source = fieldOf(ref?.source) !== '' ? ref.source : fieldOf(ref?.sourceId);
  return { source, owner: fieldOf(ref?.owner), slug: fieldOf(ref?.slug) };
}

/**
 * The current-handle of one upstream row, whichever catalogue published it.
 *
 * A ClawHub row on the mirror carries the native handle in `upstream_owner_login` (that is
 * the identity `_meta.json` and the icon cache have always used); a SkillHub row has no such
 * field and names its namespace with `namespace.handle`. The native field wins, because it
 * is the identity the rest of the plugin speaks.
 * @param {unknown} row - one upstream list row.
 * @returns {string} the handle, empty when the row carries none.
 */
function handleOf(row) {
  const native = textOrNull(row?.upstream_owner_login);
  if (native !== null) return native;
  return textOrNull(row?.namespace?.handle) ?? '';
}

/**
 * The identity key of one market item: its dedupe key, its render key, and the key the
 * installed map and the per-item install state are stored under.
 *
 * Byte-identical to `normalize.js`'s `marketId(sourceId, owner, slug)`; the browser's
 * `marketKeyOf` produces the same string from a card. Never migrate this formula: it is the
 * cache key of everything the panel remembers within a session.
 * @param {unknown} ref - `{source|sourceId, owner, slug}`.
 * @returns {string} e.g. `skillhub:ake:dev-god`.
 */
export function identityKeyOf(ref) {
  const { source, owner, slug } = partsOf(ref);
  return `${source}:${owner}:${slug}`;
}

/**
 * The slug key of one skill: the key `market/installed`'s `claims` table is written under,
 * and the only string the browser ever builds itself (`claimKeyOf`).
 *
 * `owner` is out on purpose - a claim exists to survive a rename. Order, separators and the
 * absence of escaping are part of the contract: `source` first, then `slug`, one colon
 * between them, no prefix.
 * @param {unknown} ref - `{source|sourceId, slug}`.
 * @returns {string} e.g. `skillhub:dev-god`.
 */
export function slugKeyOf(ref) {
  const { source, slug } = partsOf(ref);
  return `${source}:${slug}`;
}

/**
 * How two references relate.
 *
 * - `exact`   - same source, same slug, same owner (no drift);
 * - `drifted` - same source, same slug, different owner (upstream renamed the handle);
 * - `none`    - anything else, including a missing source or slug.
 * @param {unknown} a - one reference, e.g. a scan row's `upstream`.
 * @param {unknown} b - the other, e.g. a request's identity.
 * @returns {'exact'|'drifted'|'none'} the relation.
 */
export function sameSkill(a, b) {
  const left = partsOf(a);
  const right = partsOf(b);
  if (left.source === '' || left.slug === '' || right.slug === '') return 'none';
  if (left.source !== right.source || left.slug !== right.slug) return 'none';
  return left.owner === right.owner ? 'exact' : 'drifted';
}

/**
 * Pick the row that belongs to one skill out of the rows a single query returned.
 *
 * Four tiers, strongest first, and nothing else - no name matching, no ordering, no
 * similarity:
 *
 * 1. **record-side stable id** - a row whose `namespaceId` field equals the record's. Reserved:
 *    upstream rows carry no such field today, so this branch is here so that writing the id
 *    into the ledger later does not have to touch the judgement;
 * 2. **publisher id** - a row whose namespace **stable id** (`namespace.displayName`) equals the
 *    record's owner. This is the tier that rescues a record written before the publisher
 *    renamed itself: the handle moves (`indiv-guipi`), the native login moves (`guipi888`), the
 *    issued id does not (`user_2dc8a2f8`). **Deliberately cross-source** - the recorded
 *    `source` is the shelf the skill sat on at install time, and a claim can relabel the same
 *    publication (`community` -> `clawhub`), so the evidence here is "same publisher + same
 *    slug", which is stronger than counting candidates;
 * 3. **exact handle** - a row whose current handle equals the record's owner;
 * 4. **unique** - exactly one row carries this slug **and** the caller proved those rows are
 *    all of them (`options.complete === true`). A first page holding one row is not evidence
 *    that upstream holds one row, so an absent or false flag refuses this tier: the tier is
 *    allowed to be unhelpful, never to be wrong.
 *
 * Tiers 1-3 are reported as `tier: 'exact'`: each pins the candidate with evidence stronger
 * than counting. More than one match at any of them falls through instead of guessing.
 * @param {unknown} record - the reference being looked for, `{source|sourceId, owner, slug}`,
 *   optionally `namespaceId`.
 * @param {unknown} rows - the rows one query returned, in upstream order. Tier 2 reads each
 *   row's own `namespace`, so callers must hand over rows as the upstream sent them.
 * @param {{complete?: boolean}} [options] - `complete: true` only when the query's page is
 *   known to cover the query's whole result set (`data.total <= rows.length`).
 * @returns {{owner: string, namespaceId: string|null, tier: 'exact'|'unique'}|null} the
 *   answer, or null when the rows do not identify exactly one skill.
 */
export function pickRow(record, rows, options = {}) {
  const { source, owner, slug } = partsOf(record);
  if (source === '' || slug === '') return null;
  const list = Array.isArray(rows) ? rows.filter((row) => row !== null && typeof row === 'object') : [];
  const named = list.filter((row) => textOrNull(row.slug) === slug);
  if (named.length === 0) return null;

  const namespaceId = textOrNull(record?.namespaceId);
  if (namespaceId !== null) {
    const byId = named.filter((row) => textOrNull(row.namespaceId) === namespaceId);
    if (byId.length === 1) return { owner: handleOf(byId[0]), namespaceId, tier: 'exact' };
  }

  // The publisher-id tier: see the header. Cross-source on purpose, and it reads the row's own
  // `namespace` object, so every caller must pass rows through untouched.
  if (owner !== '') {
    const byPublisher = named.filter((row) => namespaceIdOf(row) === owner);
    if (byPublisher.length === 1) {
      return { owner: handleOf(byPublisher[0]), namespaceId: namespaceIdOf(byPublisher[0]), tier: 'exact' };
    }
  }

  if (owner !== '') {
    const byOwner = named.filter((row) => handleOf(row) === owner);
    if (byOwner.length === 1) return { owner, namespaceId: namespaceIdOf(byOwner[0]), tier: 'exact' };
  }

  if (options.complete !== true) return null;
  if (named.length !== 1) return null;
  const handle = handleOf(named[0]);
  if (handle === '') return null;
  return { owner: handle, namespaceId: namespaceIdOf(named[0]), tier: 'unique' };
}
