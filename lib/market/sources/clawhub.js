/**
 * The ClawHub source: the mirror adapter with ClawHub's identity.
 *
 * ClawHub's catalogue, its detail payload and its packages all come from SkillHub's mirror
 * (`source=clawhub`), so the machinery is `./mirror.js` and everything here is the part that
 * differs: the rows are ClawHub's (a native owner instead of a SkillHub namespace), and the
 * namespace a skill lives in cannot be guessed - a claimed ClawHub namespace has no
 * `clawhub_` prefix (measured: `find-skills` lives in `indiv-guipi`).
 *
 * The native owner is itself renameable: a row's `upstream_owner_login` is the ClawHub
 * handle, and a rename turns every installed row's recorded identity into a miss. Reads
 * therefore have a second attempt (`resolveDrifted`), which drops the owner half of the
 * match and lets `pickRow` decide whether the remaining rows identify exactly one skill.
 */
import { marketError } from '../errors.js';
import { pickRow } from '../identity.js';
import {
  finiteOrNull,
  fromClawhubMirrorDetail,
  fromMirrorRow,
  isObject,
  publisherIdOf,
  textOrNull,
} from '../normalize.js';
import { buildUrl } from '../query.js';
import { READ_TIMEOUT_MS } from '../upstream.js';
import { ORIGIN, createMirrorAdapter } from './mirror.js';

/** How many mirror rows one lookup may look through; the match is exact, so 20 is plenty. */
const LOOKUP_PAGE = 20;

/**
 * The first mirror row that belongs to one ClawHub skill.
 *
 * Matched on `slug` **and** `upstream_owner_login` by default: the slug alone is not unique
 * across owners (`find-skills` and `find-skills-robin` both exist), and a row from the wrong
 * owner would put somebody else's numbers - or somebody else's package - on this card.
 *
 * `requireOwner: false` is the drift read: it returns the first row carrying the slug and
 * leaves "is that the same skill" to `pickRow`, which is the only place allowed to answer it.
 * Two spellings of the match would let the strict path and the fallback disagree about the
 * same rows.
 * @param {Record<string, any>[]} rows - mirror rows of one lookup page.
 * @param {{owner: string, slug: string}} ref - item reference.
 * @param {{requireOwner?: boolean}} [options] - `requireOwner: false` matches on slug alone.
 * @returns {Record<string, any>|null} the row, or null when no row matches.
 */
export function findRow(rows, ref, options = {}) {
  const requireOwner = options.requireOwner !== false;
  const list = Array.isArray(rows) ? rows : [];
  return list.find((raw) => isObject(raw)
    && textOrNull(raw.slug) === ref.slug
    && (requireOwner === false || textOrNull(raw.upstream_owner_login) === ref.owner)) ?? null;
}

/**
 * One page of mirror rows for one slug.
 *
 * The rows leave here exactly as the mirror sent them - the nested `namespace` object
 * included, because `pickRow`'s publisher-id tier reads `namespace.displayName` from it and
 * cannot recognise a renamed skill without it.
 * @param {{slug: string}} ref - item reference.
 * @param {Record<string, any>} io - upstream client.
 * @param {number} [timeoutMs] - budget for this one request.
 * @returns {Promise<{rows: Record<string, any>[], complete: boolean}>} the rows, and whether the page is
 *   known to cover every row the keyword matches.
 */
async function lookupRows(ref, io, timeoutMs) {
  const body = await io.getJson(
    buildUrl(ORIGIN, '/api/skills', {
      page: 1,
      pageSize: LOOKUP_PAGE,
      source: 'clawhub',
      keyword: ref.slug,
    }),
    { timeoutMs: timeoutMs ?? READ_TIMEOUT_MS },
  );
  const rows = Array.isArray(body?.data?.skills) ? body.data.skills : [];
  const total = typeof body?.data?.total === 'number' ? body.data.total : null;
  return { rows, complete: total !== null && total <= rows.length };
}

/**
 * Translate a ClawHub identity into the namespace the mirror files it under.
 *
 * There is no prefix rule to fall back on: 95 of 100 ClawHub owners live in
 * `clawhub_<owner>`, but the ones that claimed their namespace do not, and those are the
 * ones a user is most likely to open. So the answer is looked up, not derived. A miss is an
 * error rather than a guess - without a namespace the detail request would answer somebody
 * else's package, or nothing at all.
 *
 * The same row also carries the one figure the detail payload lacks (`score`), so the
 * lookup costs one request and answers two questions.
 * @param {{owner: string, slug: string}} ref - item reference.
 * @param {Record<string, any>} io - upstream client.
 * @returns {Promise<{ns: string, score: number|null, publisherId: string|null}>} the namespace and the score, if any.
 * @throws {import('../errors.js').MarketError} E_SOURCE_BAD_RESPONSE when the mirror has
 *   dropped the skill.
 */
async function mirrorLookup(ref, io) {
  const answer = await lookupRows(ref, io);
  const row = findRow(answer.rows, ref, { requireOwner: true });
  if (row === null) {
    throw marketError('E_SOURCE_BAD_RESPONSE', 'the mirror no longer lists this skill');
  }
  return {
    ns: textOrNull(row.namespace?.handle) ?? ref.owner,
    score: finiteOrNull(row.score),
    // The native login is this source's stable id, and the row is already here.
    publisherId: publisherIdOf(row),
  };
}

/**
 * Find the namespace and handle a renamed ClawHub skill moved to.
 *
 * The same lookup as `mirrorLookup` with the owner half of the match removed, then `pickRow`
 * for the judgement (same module as `market/update`'s P5). Two of `pickRow`'s tiers can answer
 * here: the publisher id (`namespace.displayName`, which survives a rename) and - when the
 * upstream hands over no id at all - the plain "one candidate" tier.
 *
 * The answer carries two different strings on purpose: the namespace the mirror files the
 * skill under (`namespace.handle`), and the native handle the rest of this plugin calls the
 * owner (`upstream_owner_login`) - the second one is what the update request must send, since
 * `mirrorLookup` matches on it.
 * @param {{owner: string, slug: string, publisherId?: string}} ref - the reference that failed to resolve.
 * @param {Record<string, any>} io - upstream client.
 * @param {number} [timeoutMs] - budget for this one request.
 * @returns {Promise<{ns: string, owner: string, publisherId: string|null}|null>} where the skill lives and who owns it,
 *   or null when the rows do not identify exactly one skill.
 */
async function resolveDrifted(ref, io, timeoutMs) {
  const answer = await lookupRows(ref, io, timeoutMs);
  const picked = pickRow(
    // The `publisherId` hint is the read-side one (`docs/contracts/market-routes.md` §3.7.2): a
    // browser that already stored the publisher's stable id sends it along, and the first tier
    // answers on it. No hint means the handle and display-name tiers decide, as before.
    { source: 'clawhub', owner: ref.owner, publisherId: ref.publisherId, slug: ref.slug },
    answer.rows,
    { complete: answer.complete },
  );
  if (picked === null) return null;
  const row = findRow(answer.rows, { owner: picked.owner, slug: ref.slug }, { requireOwner: true });
  if (row === null) return null;
  const ns = textOrNull(row.namespace?.handle);
  if (ns === null) return null;
  return { ns, owner: picked.owner, publisherId: publisherIdOf(row) };
}

/**
 * The icon and upstream title of one ClawHub skill, for an installed row.
 *
 * One list page answers both: the mirror row carries `iconUrl` and `name`, where going
 * through the detail endpoint would first need the namespace (two requests).
 *
 * A miss is `null`, not a pair of nulls: the wrapper in `mirror.js` treats "this source did
 * not find the skill" as the strict attempt failing, which is what lets the drift fallback
 * run. Returning an empty answer here would look like a successful lookup of a skill with no
 * icon, and a renamed skill would keep its letter avatar forever.
 * @param {{owner: string, slug: string}} ref - skill identity.
 * @param {Record<string, any>} io - upstream client.
 * @param {number} timeoutMs - budget for this one request.
 * @returns {Promise<{iconUrl: string|null, displayName: string|null}|null>} the facts, or
 *   null when this lookup found no row.
 */
async function mirrorRowFacts(ref, io, timeoutMs) {
  const answer = await lookupRows(ref, io, timeoutMs);
  const row = findRow(answer.rows, ref, { requireOwner: true });
  if (row === null) return null;
  return {
    iconUrl: textOrNull(row.iconUrl),
    displayName: textOrNull(row.name) ?? textOrNull(row.displayName),
  };
}

/** The ClawHub adapter. */
export const clawhubSource = createMirrorAdapter({
  id: 'clawhub',
  source: 'clawhub',
  normalizeRow: fromMirrorRow,
  normalizeDetail: (raw, ref) => fromClawhubMirrorDetail(raw, ref.owner),
  resolve: mirrorLookup,
  resolveDrifted,
  // The stable id of a ClawHub publisher is its native login (`guipi888`); the mirror publishes
  // it as `upstream_owner_login` on a list row only, while the package manifest carries the
  // namespace - and there `displayName` equals the login only until the publisher claims its
  // namespace (then it becomes `user_...`). The reference's `owner` *is* that login, because this
  // adapter resolved the namespace by matching it, so the id comes from there.
  publisherIdOf: (ref, fromBody) => textOrNull(ref?.owner) ?? fromBody,
  facts: mirrorRowFacts,
  caps: { search: true, paged: true, categories: true, package: 'files' },
  counts: true,
});

/** Forget every remembered ClawHub icon (tests, and bootstrap with `?refresh=1`). */
export function resetIconCache() {
  clawhubSource.resetIconCache();
}
