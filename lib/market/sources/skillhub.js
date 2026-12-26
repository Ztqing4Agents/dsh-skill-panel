/**
 * The SkillHub source: the mirror adapter with SkillHub's own identity.
 *
 * There is nothing here but configuration, because `api.skillhub.cn` *is* the implementation
 * (`./mirror.js`). The owner in a SkillHub row is the upstream namespace, so resolution is
 * free; the list row already carries `iconUrl`, and an installed row is answered by one
 * detail call.
 *
 * One thing is not free: the namespace a skill lives in **changes** when its author renames
 * it. `find-skills` answered to `namespace=user_2dc8a2f8` until 2026-11 and answers to
 * `namespace=indiv-guipi` after (the old name is a 404, the display name still reads
 * `user_2dc8a2f8`). An installed row's `_meta.json` keeps the handle it was installed with,
 * so every read that starts from that row fails - see `resolveDrifted`.
 */
import { pickRow } from '../identity.js';
import { fromMirrorRow, fromSkillhubDetail, isObject, publisherIdOf, textOrNull } from '../normalize.js';
import { buildUrl } from '../query.js';
import { READ_TIMEOUT_MS } from '../upstream.js';
import { ORIGIN, createMirrorAdapter } from './mirror.js';

/** How many rows one drift lookup looks through; the keyword is the slug, so 20 is plenty. */
const DRIFT_PAGE = 20;

/**
 * Find the row a renamed skill moved to.
 *
 * One `keyword=<slug>` list page, then `pickRow` decides - the judgement itself lives in
 * `lib/market/identity.js` so this source and `market/update`'s P5 cannot answer differently.
 * The page is only accepted as evidence of uniqueness when `data.total` says it covers the
 * whole keyword (`complete`), because four rows can share one slug inside this catalogue.
 *
 * The page is handed over **unfiltered and untouched**. It used to drop ClawHub rows, on the
 * theory that this source's identity is SkillHub's own; that filter also dropped the very row
 * this fallback exists to find. A publication that gets claimed is relabelled
 * (`community` -> `clawhub`) without changing publisher or slug, and `pickRow`'s publisher-id
 * tier recognises it by the namespace id - which needs the row as the upstream sent it,
 * nested `namespace` object included. Rows are never flattened in this file for exactly that
 * reason.
 * @param {{owner: string, publisherId?: string, slug: string}} ref - the reference that failed to
 *   resolve; `publisherId` is an optional hint (see `docs/contracts/market-routes.md` §3.7.2).
 * @param {Record<string, any>} io - upstream client.
 * @param {number} [timeoutMs] - budget for this one request.
 * @returns {Promise<{ns: string, owner: string, publisherId: string|null}|null>} the current
 *   namespace, the handle it answers to, and the publisher's stable id when the row carries one;
 *   null when the rows do not identify exactly one skill.
 */
async function resolveDrifted(ref, io, timeoutMs) {
  const body = await io.getJson(
    buildUrl(ORIGIN, '/api/skills', { page: 1, pageSize: DRIFT_PAGE, keyword: ref.slug }),
    { timeoutMs: timeoutMs ?? READ_TIMEOUT_MS },
  );
  const rows = Array.isArray(body?.data?.skills) ? body.data.skills.filter(isObject) : [];
  const total = typeof body?.data?.total === 'number' ? body.data.total : null;
  const picked = pickRow(
    // `publisherId` is the read-side hint the browser already holds for an installed record: it is
    // the publisher's stable id, and it is what lets the first tier answer without waiting for
    // a handle to come back around. A request with no hint simply skips that tier.
    { source: 'skillhub', owner: ref.owner, publisherId: ref.publisherId, slug: ref.slug },
    rows,
    // No `total` means no evidence: the unique tier then refuses instead of extrapolating
    // from "one row on page one".
    { complete: total !== null && total <= rows.length },
  );
  if (picked === null) return null;
  // This source addresses a skill by its namespace, so what the update must send is
  // `namespace.handle` - not the ClawHub native login `pickRow` reports for a ClawHub row
  // (`guipi888` is nobody's namespace on this API). The strict path needs no such care
  // because there the owner already *is* the namespace.
  const row = rows.find((raw) => textOrNull(raw.slug) === ref.slug
    && (textOrNull(raw.upstream_owner_login) === picked.owner
      || textOrNull(raw.namespace?.handle) === picked.owner)) ?? null;
  const ns = textOrNull(row?.namespace?.handle) ?? textOrNull(picked.owner);
  if (ns === null) return null;
  // The row is in hand, so its stable id costs nothing - this is the one resolution that can
  // hand the identity backfill something to write.
  return { ns, owner: ns, publisherId: row === null ? null : publisherIdOf(row) };
}

/**
 * The icon and upstream title of one SkillHub skill, for an installed row.
 *
 * One detail call - the same endpoint the hover view uses, minus the manifest and
 * `SKILL.md` - answers in about 0.26s with both facts. `version` is deliberately absent:
 * an icon and a title belong to the skill, not to a release, and leaving it out keeps the
 * upstream CDN cache warm.
 * @param {{owner: string, slug: string}} ref - skill identity.
 * @param {Record<string, any>} io - upstream client.
 * @param {number} timeoutMs - budget for this one request.
 * @returns {Promise<{iconUrl: string|null, displayName: string|null}>} the facts.
 */
async function detailFacts(ref, io, timeoutMs) {
  const body = await io.getJson(
    buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}`, { namespace: ref.owner }),
    { timeoutMs: timeoutMs ?? READ_TIMEOUT_MS },
  );
  const skill = body?.skill !== null && typeof body?.skill === 'object' ? body.skill : {};
  return {
    iconUrl: skill.iconUrl ?? null,
    displayName: skill.displayName ?? null,
  };
}

/** The SkillHub adapter. */
export const skillhubSource = createMirrorAdapter({
  id: 'skillhub',
  source: null,
  normalizeRow: fromMirrorRow,
  normalizeDetail: (raw) => fromSkillhubDetail(raw),
  resolve: (ref) => ({ ns: ref.owner }),
  resolveDrifted,
  facts: detailFacts,
  caps: { search: true, paged: true, categories: true, package: 'files' },
  counts: true,
});

/** Forget every remembered SkillHub icon (tests, and bootstrap with `?refresh=1`). */
export function resetSkillhubIconCache() {
  skillhubSource.resetIconCache();
}

/** Forget the cached category table (tests and `?refresh=1`). */
export function resetCategoryCache() {
  skillhubSource.resetCategoryCache();
}

/** Forget the cached category counts (tests, and `?refresh=1` through `counts`). */
export function resetCountCache() {
  skillhubSource.resetCountCache();
}
