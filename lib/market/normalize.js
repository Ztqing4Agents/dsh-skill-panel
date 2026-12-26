/**
 * Raw upstream payloads to the one shape the page renders.
 *
 * Two rules hold for every function here:
 *
 * 1. **A missing field is `null`, never `0` and never `''`.** A card that shows
 *    "0 downloads" for a source that does not report downloads is a lie; the page
 *    drops the whole clause when the value is null.
 * 2. **Only mapping, no interpretation.** Whether an item is installable, which
 *    sort order to use, how to merge two sources - none of that belongs here.
 *
 * The overview text of a skill is a document body, whichever document answered: the
 * author's short overview when the skill publishes one (read by the adapter), otherwise the
 * package's own `SKILL.md`, otherwise the summary. `overviewOf` is the single derivation
 * all of them pass through, so the frontmatter rule and the length budget live once.
 */
import { parseFrontmatter, stripFrontmatter } from '../frontmatter.js';
import { isSkillName } from '../names.js';


/** Summary length kept on a card (the card draws one line). */
export const SUMMARY_MAX = 400;

/** Overview length kept in the detail view. */
export const OVERVIEW_MAX = 8000;

/** Prefix the mirror puts in front of a ClawHub owner it has not claimed. */
const CLAWHUB_MIRROR_NAMESPACE_PREFIX = 'clawhub_';

/** The most labels a card shows. */
const MAX_TAGS = 3;

/** The longest label kept, in characters (a chip ellipsises past this). */
const TAG_MAX = 24;

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, any>} true for a non-array object.
 */
export function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Trimmed non-empty string, or null.
 * @param {unknown} value - candidate.
 * @returns {string|null} the text.
 */
export function textOrNull(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : text;
}

/**
 * Integer, or null. Fractions are truncated; non-finite values are dropped.
 * @param {unknown} value - candidate.
 * @returns {number|null} the number.
 */
export function numberOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.trunc(value);
}

/**
 * A finite number kept exactly as it arrived, or null.
 *
 * `numberOrNull` truncates, which is right for counts and wrong for a score: the
 * upstream's popularity score is a continuous number (`95757.41562195931`), and cutting
 * it here would be an interpretation rather than a mapping. Truncation happens where the
 * number is turned into a reading, not where it is read.
 * @param {unknown} value - candidate.
 * @returns {number|null} the number, untouched.
 */
export function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Epoch milliseconds, or null.
 * @param {unknown} value - milliseconds, or an ISO 8601 string.
 * @returns {number|null} epoch milliseconds.
 */
export function timestampOrNull(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

/**
 * One-line text, truncated on a character boundary.
 *
 * The cut is ASCII-only on purpose: an ellipsis character would travel through the
 * dictionary-free host half, and this module must stay free of display copy.
 * @param {unknown} value - candidate text.
 * @param {number} max - maximum length kept.
 * @returns {string} the flattened text, possibly empty.
 */
export function clampLine(value, max) {
  if (typeof value !== 'string') return '';
  const flat = value.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 3).trimEnd()}...`;
}

/**
 * Multi-line text, truncated.
 * @param {unknown} value - candidate text.
 * @param {number} max - maximum length kept.
 * @returns {string} the text with its line breaks, possibly empty.
 */
export function clampBlock(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n/g, '\n').trim();
  return text.length <= max ? text : `${text.slice(0, max).trimEnd()}\n...`;
}

/**
 * The tag list of one item: at most three labels, no blanks, no duplicates.
 *
 * Both sources publish their labels the same way since U7 (ClawHub's catalogue comes from
 * the SkillHub mirror), and both keep the case: `Bug` and `API` mean something different
 * from `bug` and `api`, and a Chinese category name has no case at all. Neither source
 * promises an array, so anything that is not one is an empty list - never null: this is a
 * list field, and the card only ever asks for its length.
 * @param {unknown} value - `subCategories`, an array of objects carrying a `name`.
 * @returns {string[]} zero to three labels, in upstream order.
 */
function tagListOf(value) {
  const entries = Array.isArray(value) ? value : [];
  const tags = [];
  const seen = new Set();
  for (const entry of entries) {
    const source = isObject(entry) ? textOrNull(entry.name) : null;
    if (source === null) continue;
    const tag = clampLine(source, TAG_MAX);
    if (tag === '') continue;
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

/**
 * The dedupe key and render key of one market item.
 *
 * Upstream ids are not comparable across sources, so the key is assembled locally:
 * `${sourceId}:${owner}:${slug}`. One skill appears once even when two batches of the
 * same source overlap.
 * @param {string} sourceId - adapter id.
 * @param {string|null} owner - upstream owner handle.
 * @param {string|null} slug - upstream slug.
 * @returns {string} the market key.
 */
export function marketId(sourceId, owner, slug) {
  return `${sourceId}:${owner ?? ''}:${slug ?? ''}`;
}

/**
 * The icon address of a SkillHub item, when there is one.
 *
 * The upstream serves icons from two hosts: its own COS bucket
 * (`...cos.accelerate.myqcloud.com/skill-icons/uploads/...`) and a shared CDN
 * (`cloudcache.tencent-cloud.com/qcloud/ui/static/other_external_resource/...`). Both
 * are real per-skill pictures - the second one was mistaken for a site placeholder once,
 * and filtering it out dropped the icon coverage from about eight items in ten to four.
 * So there is no host or path whitelist: an absolute `https:` address is accepted as it
 * is, and a broken one is handled where it can actually be judged - the browser's
 * `onError`, which falls back to the letter avatar.
 *
 * Only values that cannot be an image address at all become null: empty strings,
 * non-strings, relative paths and anything that is not `https:`.
 * @param {unknown} value - upstream `iconUrl`.
 * @returns {string|null} an absolute https URL, or null.
 */
export function skillhubIconUrl(value) {
  const text = textOrNull(value);
  if (text === null) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  return url.toString();
}

/**
 * Assemble one item, filling every field so the browser never sees `undefined`.
 * @param {Record<string, any>} fields - mapped fields.
 * @returns {Record<string, any>} the MarketItem.
 */
export function marketItem(fields) {
  const owner = textOrNull(fields.owner);
  const slug = textOrNull(fields.slug);
  return {
    sourceId: fields.sourceId,
    id: marketId(fields.sourceId, owner, slug),
    owner,
    // The publisher's stable id, for the card's offline claim only: it is never part of `id`
    // or of any cache key, so a card that carries it renders byte-identically to one that
    // does not. `null` means "this row told us nothing", which the claim falls back on.
    publisherId: textOrNull(fields.publisherId),
    slug,
    displayName: textOrNull(fields.displayName) ?? slug ?? '',
    iconUrl: typeof fields.iconUrl === 'string' && fields.iconUrl !== '' ? fields.iconUrl : null,
    summary: clampLine(fields.summary, SUMMARY_MAX),
    author: textOrNull(fields.author),
    version: textOrNull(fields.version),
    downloads: numberOrNull(fields.downloads),
    saves: numberOrNull(fields.saves),
    score: finiteOrNull(fields.score),
    tags: Array.isArray(fields.tags) ? fields.tags : [],
    updatedAt: timestampOrNull(fields.updatedAt),
    category: textOrNull(fields.category),
    packageKind: fields.packageKind === 'zip' ? 'zip' : 'files',
  };
}

/**
 * The overview line of one upstream skill: the localized slot first, the original second.
 *
 * The same sentence arrives under two spellings - a list row carries `description` /
 * `description_zh`, a detail body's `skill` carries `summary` / `summary_zh` - so the pair
 * is read as two slots, not as four fields: `*_zh` is the localization the upstream fills
 * for a Chinese reader, the other one is the text the author wrote. The upstream's own
 * site resolves exactly this way (`description_zh || e.description`,
 * `summary_zh || e.summary`), and its localization slot is the one that is always there:
 * in a 2026-11 sample of 400 de-duplicated rows `description_zh` was non-empty on 400,
 * `description` on 396, while `description_en` did not exist at all (0 keys).
 *
 * Reading the original slot first is what blanked cards like `ppt-generator-skill`: 4 rows
 * of those 400 have an empty `description` and a filled `description_zh`, and the detail
 * path agrees (empty `summary`, filled `summary_zh`). The two slots disagree on wording
 * for 216 of 400 rows, so the order is a visible choice, not a detail.
 *
 * Empty string, never null: an empty summary is how the card learns to drop the whole
 * line (`marketItem` truncates to `SUMMARY_MAX` *after* this choice, so the budget is
 * spent on the text that is actually shown).
 * @param {unknown} raw - a list row, or a detail body's `skill`.
 * @returns {string} the text, possibly empty.
 */
export function summaryTextOf(raw) {
  if (!isObject(raw)) return '';
  return textOrNull(raw.description_zh)
    ?? textOrNull(raw.summary_zh)
    ?? textOrNull(raw.description)
    ?? textOrNull(raw.summary)
    ?? '';
}

/**
 * A SkillHub list item.
 * @param {unknown} raw - upstream item.
 * @param {'files'|'zip'} [packageKind] - the source's package shape.
 * @returns {Record<string, any>|null} the MarketItem, or null for a non-object.
 */
export function fromSkillhubListItem(raw, packageKind = 'files') {
  if (!isObject(raw)) return null;
  const namespace = isObject(raw.namespace) ? raw.namespace : {};
  const publisher = isObject(raw.publisher) ? raw.publisher : {};
  const stats = isObject(raw.stats) ? raw.stats : {};
  const latest = isObject(raw.latestVersion) ? raw.latestVersion : {};
  // `ownerHandle` and `owner.handle` are tolerated aliases from the retired official-API
  // era: the mirror publishes neither today (0/20 rows in a 2026-11 sample, while
  // `namespace.handle` is 20/20). They stay in the chain so a row that regresses to an older
  // payload shape loses its owner only when *every* spelling is empty - and after M9 an
  // owner-less row is dropped rather than shown as a card that cannot be opened.
  return marketItem({
    sourceId: 'skillhub',
    owner: textOrNull(namespace.handle) ?? textOrNull(raw.ownerHandle) ?? textOrNull(raw.owner?.handle),
    publisherId: publisherIdOf(raw),
    slug: textOrNull(raw.slug),
    displayName: textOrNull(raw.name) ?? textOrNull(raw.displayName),
    iconUrl: skillhubIconUrl(raw.iconUrl),
    summary: summaryTextOf(raw),
    // The site names a skill's author with `publisher?.name || ownerName` (its own
    // `skillAuthor()`), and `publisher` only exists on enterprise rows - so `ownerName` is
    // the branch that names an individual. Reading `namespace` before it printed
    // `user_07c3fda9` where the site prints `loonghao` (3 of 400 sampled rows).
    author: textOrNull(publisher.name)
      ?? textOrNull(raw.ownerName)
      ?? textOrNull(namespace.displayName)
      ?? textOrNull(namespace.handle),
    version: textOrNull(raw.version) ?? textOrNull(latest.version),
    downloads: numberOrNull(raw.downloads) ?? numberOrNull(stats.downloads),
    saves: numberOrNull(raw.stars) ?? numberOrNull(stats.stars),
    score: finiteOrNull(raw.score) ?? finiteOrNull(stats.score),
    tags: tagListOf(raw.subCategories),
    updatedAt: timestampOrNull(raw.updated_at) ?? timestampOrNull(raw.updatedAt),
    category: textOrNull(raw.category),
    packageKind,
  });
}

/**
 * A SkillHub detail payload (`{skill, stats, namespace, owner, publisher, latestVersion}`).
 * @param {unknown} raw - upstream body.
 * @param {'files'|'zip'} [packageKind] - the source's package shape.
 * @returns {Record<string, any>|null} the MarketItem, or null when the body carries no skill.
 */
export function fromSkillhubDetail(raw, packageKind = 'files') {
  if (!isObject(raw) || !isObject(raw.skill)) return null;
  const skill = raw.skill;
  const stats = isObject(raw.stats) ? raw.stats : (isObject(skill.stats) ? skill.stats : {});
  const namespace = isObject(raw.namespace) ? raw.namespace : (isObject(skill.namespace) ? skill.namespace : {});
  const publisher = isObject(raw.publisher) ? raw.publisher : (isObject(skill.publisher) ? skill.publisher : {});
  const latest = isObject(raw.latestVersion) ? raw.latestVersion : {};
  return marketItem({
    sourceId: 'skillhub',
    owner: textOrNull(namespace.handle) ?? textOrNull(raw.owner?.handle) ?? textOrNull(skill.namespaceHandle),
    // The detail body keeps `namespace` at the top level, with the skill's own as a fallback;
    // `publisherIdOf` reads one object, so hand it exactly the namespace this function resolved.
    publisherId: publisherIdOf({ namespace, upstream_owner_login: raw.upstream_owner_login ?? skill.upstream_owner_login }),
    slug: textOrNull(skill.slug),
    displayName: textOrNull(skill.name) ?? textOrNull(skill.displayName),
    iconUrl: skillhubIconUrl(skill.iconUrl),
    summary: summaryTextOf(skill),
    // Detail names the author the same way its own stats card does -
    // `publisher?.name || owner.displayName` - and `owner` is the only branch that exists
    // on a detail body (`ownerName` is a list-only key).
    author: textOrNull(publisher.name)
      ?? textOrNull(raw.owner?.displayName)
      ?? textOrNull(namespace.displayName)
      ?? textOrNull(namespace.handle),
    version: textOrNull(latest.version) ?? textOrNull(skill.version),
    downloads: numberOrNull(stats.downloads) ?? numberOrNull(skill.downloads),
    saves: numberOrNull(stats.stars) ?? numberOrNull(skill.stars),
    score: finiteOrNull(stats.score) ?? finiteOrNull(skill.score),
    tags: tagListOf(skill.subCategories ?? raw.subCategories),
    // `updated_at` is a list-row key only: a live detail body (2026-11-27) carries `updatedAt`
    // and `createdAt` on `skill`, never the snake_case spelling, so reading it here was a
    // branch that could not fire. What actually answers is the release date of the newest
    // version - the same semantic the site uses - and the row's own stamp stays the tail.
    updatedAt: timestampOrNull(latest.createdAt) ?? timestampOrNull(skill.updatedAt),
    category: textOrNull(skill.category),
    packageKind,
  });
}

/**
 * The native ClawHub owner of one mirror row.
 *
 * The SkillHub mirror publishes ClawHub items through SkillHub's own shape, adding the
 * native handle as `upstream_owner_login` and keeping its `namespace.handle` as
 * `clawhub_<owner>`. Only the native handle is usable as an identity: it is the one an
 * installed row's `_meta.json` and the icon cache have always carried, so nothing has to
 * be migrated, and it is what the ClawHub API itself calls the owner.
 *
 * When `upstream_owner_login` is missing the prefixed namespace is unwrapped. When it
 * cannot be unwrapped the item is dropped rather than guessed: a row that cannot be
 * installed is worse than a row that is not shown (see docs/contracts/market.md 7.8).
 * @param {unknown} raw - one mirror list row.
 * @returns {string|null} the native owner, or null when it cannot be derived.
 */
export function mirrorOwnerOf(raw) {
  const row = /** @type {Record<string, any>} */ (raw);
  const native = textOrNull(row?.upstream_owner_login);
  if (native !== null) return native;
  const handle = textOrNull(row?.namespace?.handle);
  if (handle === null) return null;
  const stripped = handle.startsWith(CLAWHUB_MIRROR_NAMESPACE_PREFIX)
    ? handle.slice(CLAWHUB_MIRROR_NAMESPACE_PREFIX.length)
    : '';
  return stripped === '' ? null : stripped;
}

/**
 * The id a namespace's `displayName` field carries, when it carries one.
 *
 * `namespace.displayName` is the only field that survived a SkillHub namespace rename in the
 * 2026-11 sample (`handle` had become `indiv-guipi`, `displayName` was still
 * `user_2dc8a2f8`). It is **not** on its own the publisher id this plugin stores - see
 * `publisherIdOf` below, which is the single derivation `_meta.json`, the ledger and
 * `MarketItem` take their publisher id from - but it is what the drift judgement reads off a
 * row (`lib/market/identity.js`'s `pickRow`), because two rows can answer to the same id in
 * different spellings.
 * @param {unknown} raw - one upstream row or detail body.
 * @returns {string|null} the display name, or null when there is none.
 */
export function namespaceIdOf(raw) {
  if (!isObject(raw)) return null;
  const namespace = isObject(raw.namespace) ? raw.namespace : null;
  if (namespace === null) return null;
  return textOrNull(namespace.displayName);
}

/**
 * The publisher's stable id for one upstream row: the single derivation of our `publisherId`.
 *
 * Not called `ownerId`: that name belongs to the package's own numeric account id, a different
 * id space (`docs/contracts/decisions.md` appendix AD).
 *
 * The two catalogues publish differently, so the field has to be picked per row rather than
 * declared once for both:
 *
 * - **SkillHub rows** (`community` / `enterprise`) have no native login; their stable id is
 *   `namespace.displayName` (`user_2dc8a2f8`, `org-b6kzcl68`), which a rename leaves alone.
 * - **ClawHub rows** carry `upstream_owner_login`, the mirror's native handle (`guipi888`,
 *   `jhauga`, `rumengkai`). It wins where it exists because their `displayName` **does** move
 *   once: before a publisher claims its namespace it is the login verbatim, after the claim
 *   it becomes the platform user id. Taking the login skips that rewrite entirely, and it is
 *   the same value `publisherIdOf`'s caller already treats as the owner when talking to the
 *   mirror, so no second notion of "who" enters the plugin.
 *
 * A row with neither spelling yields `null`; the writers store `""` for that (a known-empty
 * id, which every judgement falls through rather than guesses on).
 * @param {unknown} raw - one upstream row or detail body.
 * @returns {string|null} the stable id, or null when the row carries none.
 */
export function publisherIdOf(raw) {
  if (!isObject(raw)) return null;
  const login = textOrNull(raw.upstream_owner_login);
  if (login !== null) return login;
  return namespaceIdOf(raw);
}

/** Upstream row source -> the identity id this panel uses. `enterprise` is SkillHub's own. */
const SOURCE_ID_BY_ROW = { community: 'skillhub', enterprise: 'skillhub', clawhub: 'clawhub' };

/**
 * One row of the mirror list, whichever scope it was asked for.
 *
 * The unfiltered list returns ClawHub rows next to SkillHub's, so the row decides its own
 * identity: the brand mark, the icon key and the install route all follow
 * `sourceId`, and a wrong answer installs one catalogue's package under the other
 * catalogue's name. This is the only place the fold happens - a second copy would drift and
 * make an installed skill look uninstalled. A row from a source this panel does not know is
 * dropped rather than guessed.
 * @param {unknown} raw - upstream item.
 * @returns {Record<string, any>|null} the MarketItem, or null when the row has no identity we can use.
 */
export function fromMirrorRow(raw) {
  const row = /** @type {Record<string, any>} */ (raw);
  const upstream = textOrNull(row?.source);
  const sourceId = upstream === null ? null : (SOURCE_ID_BY_ROW[upstream] ?? null);
  if (sourceId === null) return null;
  const item = sourceId === 'clawhub' ? fromClawhubMirrorItem(row) : fromSkillhubListItem(row);
  // A row without an owner cannot be opened or installed - every downstream request needs
  // it - so it is dropped here rather than shown as a card that fails on click. The fold is
  // the one place both catalogues pass through, which is what keeps this rule from
  // drifting: the ClawHub mapper already drops such rows, the SkillHub one does not.
  if (item === null || textOrNull(item.owner) === null) return null;
  return item;
}

/**
 * A ClawHub item as the SkillHub mirror publishes it.
 *
 * The mirror *is* SkillHub's own API (`?source=clawhub`), so the field reading happens
 * in exactly one place - `fromSkillhubListItem` - and this mapping only replaces what
 * the source owns: the id, the owner, and a version that is a version rather than a
 * version id. The default `packageKind` is `files` like every other mirror row - the
 * package is the mirror's own manifest.
 * @param {unknown} raw - one mirror list row.
 * @param {'files'|'zip'} [packageKind] - the source's package shape.
 * @returns {Record<string, any>|null} the MarketItem, or null when the row cannot be identified.
 */
export function fromClawhubMirrorItem(raw, packageKind = 'files') {
  const base = fromSkillhubListItem(raw, packageKind);
  if (base === null) return null;
  const owner = mirrorOwnerOf(raw);
  if (owner === null) return null;
  const slug = base.slug;
  if (slug === null || slug === '') return null;
  return {
    ...base,
    sourceId: 'clawhub',
    owner,
    id: marketId('clawhub', owner, slug),
    // The mirror may carry ClawHub's version *id* in `version`; a card must not print it.
    version: versionLike(base.version),
  };
}

/**
 * A ClawHub detail payload, as the SkillHub mirror publishes it.
 *
 * The body has SkillHub's shape (`{skill, stats, namespace, latestVersion}`), so the field
 * reading is `fromSkillhubDetail`'s. The owner is the one thing that cannot come from it:
 * the mirror files a ClawHub skill under *its* namespace (`clawhub_<owner>`, or a claimed
 * one like `indiv-guipi`), while this plugin's identity is the native ClawHub handle the
 * row was matched on. So the caller passes the owner it already resolved.
 * @param {unknown} raw - upstream body.
 * @param {unknown} owner - the native ClawHub owner.
 * @returns {Record<string, any>|null} the MarketItem, or null when the body or the owner is unusable.
 */
export function fromClawhubMirrorDetail(raw, owner) {
  const base = fromSkillhubDetail(raw, 'files');
  if (base === null) return null;
  const native = textOrNull(owner);
  if (native === null) return null;
  const slug = base.slug;
  if (slug === null || slug === '') return null;
  return {
    ...base,
    sourceId: 'clawhub',
    owner: native,
    id: marketId('clawhub', native, slug),
  };
}

/**
 * Keep a version-like token, drop anything that is clearly an id.
 * @param {string|null} value - candidate.
 * @returns {string|null} the value when it starts with a digit.
 */
function versionLike(value) {
  return value !== null && /^\d/.test(value) ? value : null;
}

/**
 * Derive the overview text from a `SKILL.md`.
 * @param {unknown} sourceText - the whole file, frontmatter included.
 * @param {unknown} [fallback] - text to use when the body is empty.
 * @returns {string} the overview, possibly empty.
 */
export function overviewOf(sourceText, fallback = '') {
  const body = typeof sourceText === 'string' ? stripFrontmatter(sourceText) : '';
  const text = clampBlock(body, OVERVIEW_MAX);
  if (text !== '') return text;
  return clampBlock(typeof fallback === 'string' ? fallback : '', OVERVIEW_MAX);
}

/**
 * The name a package declares for itself.
 * @param {unknown} sourceText - the whole `SKILL.md`.
 * @returns {string} the declared name, empty when absent.
 */
export function declaredNameOf(sourceText) {
  if (typeof sourceText !== 'string') return '';
  try {
    const name = parseFrontmatter(sourceText).name;
    return typeof name === 'string' ? name.trim() : '';
  } catch {
    return '';
  }
}

/**
 * Whether a declared name can become a directory under the skills root.
 * @param {unknown} name - declared name.
 * @returns {boolean} true for kebab-case names.
 */
export function nameIsValid(name) {
  return isSkillName(name);
}

/**
 * Sort items newest first, leaving unknown timestamps last and the order stable.
 * @param {Record<string, any>[]} items - MarketItems.
 * @returns {Record<string, any>[]} a new array.
 */
export function sortByUpdatedDesc(items) {
  return [...items].sort((left, right) => {
    const a = left.updatedAt;
    const b = right.updatedAt;
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return b - a;
  });
}
