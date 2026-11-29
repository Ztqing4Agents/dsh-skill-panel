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
 * **Two fields with two different jobs.** `publisherId` is the publisher's stable id
 * (`user_2dc8a2f8`, `org-b6kzcl68`, or a ClawHub native login such as `guipi888`), which a
 * rename does not touch; `owner` (spelled `ownerHandle` in a stored record) is the handle the
 * upstream answers to **right now**, which a rename does touch. The id is not called `ownerId`
 * on purpose: that name belongs to the package's own numeric account id, a different id space.
 * `owner` also stays the request parameter and part of every cache key, so it cannot be dropped from
 * the objects this module reads - it is only kept out of the *verdict*. `sameSkill` says
 * `drifted` when the handles differ and upgrades that to `exact` when both sides carry matching
 * ids (a statement, not a gate: P5 passes either way, see
 * `docs/contracts/market-routes.md` §3.7.7). `owner` also stays the request
 * parameter and part of every cache key, so it cannot be dropped from the objects this module
 * reads - it is only kept out of the *verdict*. `sameSkill` says `drifted` when the handles
 * differ and upgrades that to `exact` when both sides carry matching ids (a statement, not a
 * gate: P5 passes either way, see `docs/contracts/market-routes.md` §3.7.7).
 *
 * Pure: no I/O, no clock, no `Date`, no `Math.random`. Layer L1
 * (`docs/contracts/acceptance.md` appendix D.1); `test/market-identity.test.mjs`.
 */
import { namespaceIdOf, publisherIdOf, textOrNull } from './normalize.js';

/**
 * One string field of a reference, never `undefined`.
 * @param {unknown} value - candidate.
 * @returns {string} the text, or an empty string.
 */
function fieldOf(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * The first non-empty string among a reference's spellings of one field.
 * @param {unknown} ref - the reference.
 * @param {string[]} names - candidate keys, strongest first.
 * @returns {string} the value, or an empty string.
 */
function firstField(ref, names) {
  for (const name of names) {
    const value = fieldOf(ref?.[name]);
    if (value !== '') return value;
  }
  return '';
}

/**
 * The fields of a reference, under the one spelling every caller can hand over.
 *
 * `source` (the ledger's spelling) and `sourceId` (the scan row's and the route's spelling)
 * are the same field; accepting both keeps every caller from having to rename its object,
 * and the produced keys stay byte-identical to `normalize.js`'s `marketId`.
 *
 * `owner` and `ownerHandle` are likewise one field: the ledger, the scan row and the request
 * all call it `owner`, while a newer record may spell it out.
 *
 * The publisher id has **three** accepted spellings, because it was renamed between rounds:
 * `publisherId` (now), `ownerId` (what it was called inside `_skc` and, flat, in the two shapes
 * before), and `namespaceId` (the retired prototype name). A caller from any of those rounds
 * keeps working, and no stored record has to be migrated.
 * @param {unknown} ref - `{source|sourceId, owner|ownerHandle, publisherId|ownerId|namespaceId, slug}`.
 * @returns {{source: string, owner: string, publisherId: string, ownerHandle: string, slug: string}}
 *   the parts; `owner` is the handle and equals `ownerHandle`.
 */
function partsOf(ref) {
  const source = fieldOf(ref?.source) !== '' ? ref.source : fieldOf(ref?.sourceId);
  const handle = fieldOf(ref?.ownerHandle) !== '' ? fieldOf(ref?.ownerHandle) : fieldOf(ref?.owner);
  const publisherId = firstField(ref, ['publisherId', 'ownerId', 'namespaceId']);
  return { source, owner: handle, publisherId, ownerHandle: handle, slug: fieldOf(ref?.slug) };
}

/**
 * The stable ids one upstream row answers to, strongest evidence first.
 *
 * `namespaceIdOf` reads `namespace.displayName`, which the lead's ruling takes for a SkillHub
 * row and which a ClawHub row carries only until it is claimed; `normalize.js`'s `publisherIdOf`
 * prefers the ClawHub native login, which never moves. A caller therefore has to accept both
 * spellings of "this publisher": a record written here uses `publisherIdOf`, a record written
 * before this round may hold either.
 * @param {unknown} row - one upstream list row.
 * @returns {string[]} the ids the row carries, empty strings and duplicates removed.
 */
function rowIdsOf(row) {
  const ids = [namespaceIdOf(row), publisherIdOf(row)];
  return ids.filter((id, index) => id !== null && id !== '' && ids.indexOf(id) === index);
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
 * The key the `installed` payload's cross-source claim table is written under:
 * `publisherId:slug`, with no source.
 *
 * Deliberately bare - upstream holds `skill (namespace_id, slug) UNIQUE`, so one publisher's
 * one skill cannot sit in two catalogues, and this key is the only thing that can recognise a
 * record after upstream relabels the same publication (`community` -> `clawhub`). The browser
 * builds the identical string in `stableClaimKeyOf`; both must stay byte-identical.
 * @param {unknown} ref - `{publisherId|namespaceId, slug}`.
 * @returns {string} e.g. `user_2dc8a2f8:find-skills`, or `''` when either half is missing.
 */
export function stableKeyOf(ref) {
  const { publisherId, slug } = partsOf(ref);
  if (publisherId === '' || slug === '') return '';
  return `${publisherId}:${slug}`;
}

/**
 * How two references relate.
 *
 * - `exact`   - same source and slug, **and** either the handles agree or both sides are in
 *   the new shape and their stable ids agree;
 * - `drifted` - same source and slug, but only the handles can be compared and they differ;
 * - `none`    - anything else, including a missing source or slug.
 *
 * The verdict is still decided by `source` + `slug` alone: `publisherId` can only turn a
 * `drifted` into an `exact`, never the other way, and `none` is never softened. That is what
 * keeps `market/update`'s P5 unchanged - it passes for `drifted` too, so no stored record is
 * refused that used to be accepted.
 * @param {unknown} a - one reference, e.g. a scan row's `upstream`.
 * @param {unknown} b - the other, e.g. a request's identity.
 * @returns {'exact'|'drifted'|'none'} the relation.
 */
export function sameSkill(a, b) {
  const left = partsOf(a);
  const right = partsOf(b);
  if (left.source === '' || left.slug === '' || right.slug === '') return 'none';
  if (left.source !== right.source || left.slug !== right.slug) return 'none';
  if (left.owner === right.owner) return 'exact';
  // A stored record only carries a trustworthy id when it also carries a handle (the old
  // shapes put the handle in the id's slot); comparing ids across shapes would compare a
  // handle with an id and call the mismatch drift, which it is not.
  const bothNew = left.publisherId !== '' && right.publisherId !== ''
    && left.ownerHandle !== '' && right.ownerHandle !== '';
  return bothNew && left.publisherId === right.publisherId ? 'exact' : 'drifted';
}

/**
 * Pick the row that belongs to one skill out of the rows a single query returned.
 *
 * Four tiers, strongest first, and nothing else - no name matching, no ordering, no
 * similarity. **A miss at any tier only falls through; none of them may veto**, because
 * ClawHub rewrites a publisher's id once, on the day the publisher claims its namespace
 * (`rumengkai` becomes `user_…`), so "both sides have an id, therefore they must be equal"
 * would reject the one correct row.
 *
 * 1. **stable id** - only for a record in the new shape (both `publisherId` and `ownerHandle`
 *    present, which is what tells it apart from a record whose id slot really holds a handle);
 *    a row that answers to that id, in either spelling the upstream has ever used
 *    (`namespace.displayName`, or a ClawHub native login). **Deliberately cross-source**: the
 *    recorded `source` is the shelf the skill sat on at install time, and claiming relabels
 *    the same publication (`community` -> `clawhub`), so the evidence here is "same publisher
 *    + same slug", which is stronger than counting candidates;
 * 2. **alias x `namespace.displayName`** - for each alias the record carries (`ownerHandle`,
 *    and the id under any of its spellings), a row whose displayName equals it. This is the
 *    tier that rescues a record written before this round whose id slot happens to hold the
 *    real id, and the one that made the previous round work;
 * 3. **alias x current handle** - for each alias, a row whose handle equals it: the old
 *    record whose id slot holds a handle, and a ClawHub record whose id moved on claim while
 *    its handle did not;
 * 4. **unique** - exactly one row carries this slug **and** the caller proved those rows are
 *    all of them (`options.complete === true`). A first page holding one row is not evidence
 *    that upstream holds one row, so an absent or false flag refuses this tier: the tier is
 *    allowed to be unhelpful, never to be wrong.
 *
 * Tiers 1-3 are reported as `tier: 'exact'`: each pins the candidate with evidence stronger
 * than counting. More than one match at any of them falls through instead of guessing.
 * @param {unknown} record - the reference being looked for,
 *   `{source|sourceId, owner|ownerHandle, publisherId, slug}`.
 * @param {unknown} rows - the rows one query returned, in upstream order. Tiers 1-3 read each
 *   row's own `namespace` / `upstream_owner_login`, so callers must hand over rows as the
 *   upstream sent them, never flattened.
 * @param {{complete?: boolean}} [options] - `complete: true` only when the query's page is
 *   known to cover the query's whole result set (`data.total <= rows.length`).
 * @returns {{owner: string, namespaceId: string|null, tier: 'exact'|'unique'}|null} the
 *   answer (`owner` is the row's current handle), or null when the rows do not identify
 *   exactly one skill.
 */
export function pickRow(record, rows, options = {}) {
  const { source, publisherId, ownerHandle, slug } = partsOf(record);
  if (source === '' || slug === '') return null;
  const list = Array.isArray(rows) ? rows.filter((row) => row !== null && typeof row === 'object') : [];
  const named = list.filter((row) => textOrNull(row.slug) === slug);
  if (named.length === 0) return null;

  // Tier 1: the record's stable id. `ownerHandle` has to be present too: without it the
  // id slot is a handle from an older record and must not be read as an id.
  if (publisherId !== '' && ownerHandle !== '') {
    const byId = named.filter((row) => rowIdsOf(row).includes(publisherId));
    if (byId.length === 1) {
      return { owner: handleOf(byId[0]), namespaceId: namespaceIdOf(byId[0]), tier: 'exact' };
    }
  }

  const aliases = [ownerHandle, publisherId]
    .filter((alias, index, all) => alias !== '' && all.indexOf(alias) === index);

  // Tiers 2 and 3: the two spellings an old record's single `publisherId` may have had.
  for (const alias of aliases) {
    const byDisplayName = named.filter((row) => namespaceIdOf(row) === alias);
    if (byDisplayName.length === 1) {
      return { owner: handleOf(byDisplayName[0]), namespaceId: namespaceIdOf(byDisplayName[0]), tier: 'exact' };
    }
  }
  for (const alias of aliases) {
    const byHandle = named.filter((row) => handleOf(row) === alias);
    if (byHandle.length === 1) {
      return { owner: alias, namespaceId: namespaceIdOf(byHandle[0]), tier: 'exact' };
    }
  }

  if (options.complete !== true) return null;
  if (named.length !== 1) return null;
  const handle = handleOf(named[0]);
  if (handle === '') return null;
  return { owner: handle, namespaceId: namespaceIdOf(named[0]), tier: 'unique' };
}
