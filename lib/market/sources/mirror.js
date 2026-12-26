/**
 * The one market adapter implementation: SkillHub's API, configured per source.
 *
 * Both sources are the same HTTP surface - the panel talks to `api.skillhub.cn` and asks
 * for a different catalogue with `source=clawhub` - so the request building, the paging,
 * the manifest reading, the single-file download, the category table and the icon cache
 * live here once. What makes SkillHub and ClawHub different fits in seven hooks:
 *
 * | hook | SkillHub | ClawHub |
 * | --- | --- | --- |
 * | `id` / `caps` | `'skillhub'`, categories on | `'clawhub'`, categories on (U8) |
 * | `source` | `null` | `'clawhub'` (list/search query parameter) |
 * | `normalizeRow` | `fromSkillhubListItem` | `fromClawhubMirrorItem` |
 * | `normalizeDetail` | `fromSkillhubDetail` | `fromClawhubMirrorDetail` |
 * | `resolve` | the owner *is* the namespace | one `keyword=` lookup (below) |
 * | `resolveDrifted` | one `keyword=<slug>` list + `pickRow` | the same lookup without the owner half |
 * | `facts` | one detail call | the same lookup |
 * | `counts` | `true` | `true` (per-scope numbers, U8) |
 *
 * `publisherIdOf` is optional and **both directions** use it - `plan` for the id written at
 * install time, `versions` for the id a check-for-updates hands back for the backfill: it maps the reference plus
 * the id the manifest body could offer onto the publisher's stable id this source stands
 * behind. Default: the body's answer.
 *
 * `resolveDrifted` is optional and only the two read routes use it (`versions`, and `facts`
 * behind `market/icons`): a namespace that upstream renamed stops answering to the handle
 * `_meta.json` recorded, and without a fallback an installed row would report "cannot check
 * for updates" forever while the market card next to it said "update available". `detail`,
 * `plan` and the install path never fall back - "rather no detail than somebody else's
 * package under this name".
 *
 * Shapes taken from a live run against `api.skillhub.cn`:
 *
 * - list: `GET /api/skills?page&pageSize&sortBy&order&keyword&category[&source]` answers
 *   `{code, data: {skills, total}}`;
 * - detail: `GET /api/v1/skills/<slug>?namespace=&version=`;
 * - manifest: `GET /api/v1/skills/<slug>/files?namespace=&version=`;
 * - one file: `GET /api/v1/skills/<slug>/file?path=&namespace=&version=` answers a 302
 *   to the COS bucket, which is the only place this plugin follows a redirect;
 * - short overview: `GET /api/v1/skills/<slug>/overview?namespace=` answers
 *   `{hasOverview, content: "", url}`, and the text itself is the COS object at `url`;
 * - categories: `GET /api/v1/categories`.
 *
 * Two facts shape the code: a live detail body reports `overviewMd` as an empty string, so
 * the overview document is read over its own route (`/overview`, see `readShortOverview`),
 * and the file endpoint silently serves the latest version when `version` is omitted, so
 * every call here passes it explicitly.
 *
 * Every cache is per instance, so a test can reset one source without disturbing the
 * other, and `resetIconCache` / `resetCategoryCache` / `resetCountCache` on the returned
 * object are the only handles onto them.
 */
import { marketError } from '../errors.js';
import { SORT_PARAMS, buildUrl, encodeCursor, pageOf } from '../query.js';
import {
  declaredNameOf,
  isObject,
  nameIsValid,
  overviewOf,
  publisherIdOf,
  sortByUpdatedDesc,
  textOrNull,
  timestampOrNull,
} from '../normalize.js';
import {
  CATEGORY_TIMEOUT_MS, FILE_TIMEOUT_MS, MAX_BINARY_BYTES, READ_TIMEOUT_MS, isAllowedRedirect, mapLimit,
} from '../upstream.js';
import { createMirrorCounts } from './mirror-counts.js';
import { createMirrorDrift } from './mirror-drift.js';
import { createMirrorIcons } from './mirror-icons.js';

/** The one origin the market half may call. */
export const ORIGIN = 'https://api.skillhub.cn';

/** Entry point every skill package must carry. */
const FIRST_FILE = 'SKILL.md';

/** How long the category table stays in memory. */
const CATEGORY_TTL_MS = 10 * 60 * 1000;

/** How long the per-category counts stay in memory (same window as the table). */
const COUNT_TTL_MS = 10 * 60 * 1000;

/** How long a resolved icon stays in memory. */
const ICON_TTL_MS = 10 * 60 * 1000;

/** Default ceiling of each in-memory cache (bounded LRU, one instance per cache). */
const CACHE_LIMIT = 1000;

/** How long "this skill has no icon" stays in memory; short, so a fix shows up. */
const ICON_MISS_TTL_MS = 60 * 1000;

/** How many icon lookups run at once; one detail call is about 0.26s. */
const ICON_CONCURRENCY = 6;

/** Rows the version list keeps; the tail only affects "N more are not listed". */
const VERSIONS_LIMIT = 50;

/** Budget for one `POST market/icons` batch. */
const ICON_BUDGET_MS = 6000;

/** Budget for one detail request inside a batch. */
const ICON_TIMEOUT_MS = 5000;

/** Budget for one `pageSize=1` count request. */
const COUNT_TIMEOUT_MS = 6000;

/** Budget for the whole counts pass; whatever is not answered by then stays null. */
const COUNTS_BUDGET_MS = 10000;

/** How many count requests run at once - the upstream tolerates a handful, not fifteen. */
const COUNT_CONCURRENCY = 6;

/**
 * The next cursor, or null when this page is the last.
 *
 * `rawCount` is the number of rows the upstream returned **before** normalisation, because
 * normalisation can drop a row (an id the panel cannot build, a missing slug) and a short
 * page is then no evidence of the end. `total` is the authority when the upstream reports
 * it; the last branch only fires for an upstream that does not, and never fires for
 * SkillHub, whose `total` is always present.
 * @param {number} page - page just served.
 * @param {number} limit - page size.
 * @param {number} rawCount - rows returned, before normalisation.
 * @param {number|null} total - upstream total, when reported.
 * @returns {string|null} the opaque cursor.
 */
function nextPage(page, limit, rawCount, total) {
  if (rawCount === 0) return null;
  if (total !== null && page * limit >= total) return null;
  if (total === null && rawCount < limit) return null;
  return encodeCursor({ page: page + 1 });
}

/**
 * Read the page number out of our own cursor.
 * @param {Record<string, unknown>|null} cursor - decoded cursor.
 * @returns {number} the page, 1-based.
 * @throws {import('../errors.js').MarketError} with code E_BAD_QUERY when not ours.
 */
function cursorPage(cursor) {
  return pageOf(cursor);
}

/**
 * Build one adapter instance from its per-source configuration.
 * @param {{id: string, source: string|null, normalizeRow: Function, normalizeDetail: Function,
 *   resolve: Function, resolveDrifted?: Function, publisherIdOf?: Function, facts: Function, cacheLimit?: number,
 *   caps: {search: boolean, paged: boolean, categories: boolean, package: 'files'|'zip'},
 *   counts: boolean}} config - the hooks.
 * @returns {Record<string, any>} the MarketSource adapter.
 */
export function createMirrorAdapter(config) {
  const id = config.id;
  const sourceParam = config.source;
  // Every cache is bounded (least recently used entries are evicted first): a long-lived
  // host must not grow one entry per skill a user ever hovered. `cacheLimit` is a test seam;
  // production always runs with the default ceiling.
  const cacheLimit = Number.isInteger(config.cacheLimit) && config.cacheLimit > 0 ? config.cacheLimit : CACHE_LIMIT;
  // The three controllers each own their caches; `resetIconCache` clears both the icon
  // cache and the two resolution caches, so `?refresh=1` cannot show fresh icons next to a
  // stale resolution.
  const drift = createMirrorDrift({
    id,
    config,
    cacheLimit,
    ttlMs: ICON_TTL_MS,
    missTtlMs: ICON_MISS_TTL_MS,
  });
  const iconController = createMirrorIcons({
    id,
    config,
    cacheLimit,
    drift,
    ttlMs: ICON_TTL_MS,
    missTtlMs: ICON_MISS_TTL_MS,
    concurrency: ICON_CONCURRENCY,
    budgetMs: ICON_BUDGET_MS,
    timeoutMs: ICON_TIMEOUT_MS,
  });
  const countController = createMirrorCounts({
    id,
    sourceParam,
    cacheLimit,
    origin: ORIGIN,
    categoryTtlMs: CATEGORY_TTL_MS,
    countTtlMs: COUNT_TTL_MS,
    categoryTimeoutMs: CATEGORY_TIMEOUT_MS,
    countTimeoutMs: COUNT_TIMEOUT_MS,
    countsBudgetMs: COUNTS_BUDGET_MS,
    countConcurrency: COUNT_CONCURRENCY,
  });
  const { refKey, ownerOfResolved, withDrift, resolveRef, rememberedNamespace } = drift;

  /**
   * Build the one error this adapter raises for a malformed upstream answer.
   * @param {string} message - what is missing.
   * @returns {import('../errors.js').MarketError} an E_SOURCE_BAD_RESPONSE error.
   */
  function badResponse(message) {
    return marketError('E_SOURCE_BAD_RESPONSE', message);
  }

  /**
   * The query parameters every list request shares.
   * @param {Record<string, any>} query - normalised list query.
   * @returns {Record<string, unknown>} the parameters.
   */
  function listParams(query) {
    // A query carries its own `sourceParam` (the scope the user picked); the adapter's own
    // value is the fallback, because one adapter can serve more than one scope.
    const source = query !== null && typeof query === 'object' && 'sourceParam' in query
      ? query.sourceParam
      : sourceParam;
    return {
      ...(source === null || source === undefined ? {} : { source }),
      ...(SORT_PARAMS[query.sort] ?? SORT_PARAMS.recommended),
      category: query.category,
      keyword: query.keyword,
    };
  }

  /**
   * Read one detail payload.
   * @param {{owner: string, slug: string, version: string|null}} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<Record<string, any>>} the upstream body.
   */
  async function readDetail(ref, ns, io) {
    const body = await io.getJson(
      buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}`, {
        namespace: ns,
        version: ref.version,
      }),
      { timeoutMs: READ_TIMEOUT_MS },
    );
    if (!isObject(body.skill)) throw badResponse(`the ${id} detail payload carries no skill`);
    return body;
  }

  /**
   * Read the file manifest of one package, and the publisher id that came with it.
   *
   * The response carries `namespace` beside `files` (`{displayName: 'user_2dc8a2f8',
   * handle: 'indiv-guipi', …}` on a live 2026-11 body), which is the only place the write path
   * can learn a stable publisher id without paying for another request - and `plan()` calls
   * this function anyway. `publisherIdOf` decides which field that id is; a body without a
   * namespace yields `null`, and the installer stores `""` for "known unknown" rather than
   * guessing or failing an install over a missing metadata field.
   * @param {{slug: string, version: string|null}} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<{files: {path: string, size: number|null, sha256: string|null}[],
   *   publisherId: string|null}>} the manifest and the stable publisher id.
   */
  async function readManifest(ref, ns, io) {
    const body = await io.getJson(
      buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}/files`, {
        namespace: ns,
        version: ref.version,
      }),
      { timeoutMs: READ_TIMEOUT_MS },
    );
    if (!Array.isArray(body.files)) throw badResponse(`the ${id} manifest carries no files array`);
    return {
      files: body.files
        .filter((file) => isObject(file) && typeof file.path === 'string')
        .map((file) => ({
          path: file.path,
          size: typeof file.size === 'number' ? file.size : null,
          sha256: typeof file.sha256 === 'string' && file.sha256 !== '' ? file.sha256 : null,
        })),
      publisherId: publisherIdOf(body),
    };
  }

  /**
   * Download one file of a package.
   *
   * `options.lang` is a **reading** switch, not a package edit: with `lang=zh` the upstream
   * answers 302 to `<version>/skill_zh.md`, a machine translation that is *not* one of the
   * manifest paths. Only the overview passes it (see `detail`); the installer reads through
   * `fetchFile`, which never forwards `lang`, so the bytes that land in `skills/<name>` are
   * always the author's own file and never a translation.
   * @param {Record<string, any>} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {string} path - manifest path.
   * @param {Record<string, any>} io - upstream client.
   * @param {{lang?: string}} [options] - reading options; `lang` never reaches an install.
   * @returns {Promise<Buffer>} the file bytes.
   */
  async function readFile(ref, ns, path, io, options = {}) {
    const lang = textOrNull(options?.lang);
    const result = await io.getBytes(
      buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}/file`, {
        path,
        namespace: ns,
        version: ref.version,
        ...(lang === null ? {} : { lang }),
      }),
      { timeoutMs: FILE_TIMEOUT_MS, maxBytes: MAX_BINARY_BYTES },
    );
    return result.body;
  }

  /**
   * Read the latest version of one skill.
   * @param {{slug: string}} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<string>} the version.
   */
  async function latestVersion(ref, ns, io) {
    const body = await io.getJson(
      buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}`, { namespace: ns }),
      { timeoutMs: READ_TIMEOUT_MS },
    );
    const version = textOrNull(body?.latestVersion?.version) ?? textOrNull(body?.skill?.version);
    if (version === null) throw badResponse(`the ${id} detail payload carries no version`);
    return version;
  }

  /**
   * The version list of one skill, newest first exactly as the upstream sends it.
   *
   * Deliberately uncached, like `latestVersion`: a cached answer would make the panel's
   * own "check again" lie for one TTL, which is the whole reason that button exists - the
   * ten minute window lives in the browser. Nothing here compares versions either: the
   * candidate is "the first row", and sorting or filtering pre-releases on this side would
   * invent a judgement the upstream never made. `changelog`, `versionId` and
   * `securityReports` never leave this function.
   *
   * `resolvedOwner` is the handle this answer belongs to. It equals the request's `owner`
   * unless the namespace had been renamed, and it is the value the browser sends back when
   * the reader asks for that version to be installed - an update addressed to the old handle
   * would resolve to a 404 and never reach the disk.
   * @param {{owner: string, slug: string}} ref - item reference.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number}} [options] - injected clock for the namespace TTL.
   * @returns {Promise<{namespace: string, resolvedOwner: string, latest: string|null,
   *   versions: {version: string, publishedAt: number|null}[], total: number,
   *   publisherId?: string|null}>} the list.
   */
  async function versions(ref, io, options = {}) {
    // The one read route that carries both questions a renamed skill raises: "what are the
    // versions" and "which handle owns them now". Both come out of this single wrapped call -
    // a row that resolves strictly never pays for the fallback.
    const clock = typeof options?.now === 'function' ? options.now : Date.now;
    const answered = await withDrift(ref, io, (target) => readVersions(ref, target.ns, io), { drift: true, clock });
    return {
      ...answered.value,
      resolvedOwner: ownerOfResolved(ref, answered.resolved),
      // The publisher's stable id. The versions payload names it (SkillHub's namespace object
      // carries `displayName`), so the strict path - the one the panel takes on every check -
      // answers with the same value a drift lookup would; the resolution's own id is only the
      // fallback for a payload that carries no namespace object.
      publisherId: textOrNull(answered.value.publisherId) ?? textOrNull(answered.resolved?.publisherId),
    };
  }

  /**
   * Read the version list for one already-resolved namespace.
   * @param {{slug: string}} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<{namespace: string, latest: string|null,
   *   versions: {version: string, publishedAt: number|null}[], total: number,
   *   publisherId: string|null}>} the list, and the publisher's stable id when the payload
   *   names one.
   */
  async function readVersions(ref, ns, io) {
    const body = await io.getJson(
      buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}/versions`, {
        namespace: ns,
        source: sourceParam,
      }),
      { timeoutMs: READ_TIMEOUT_MS },
    );
    if (!Array.isArray(body.versions)) throw badResponse(`the ${id} versions payload carries no versions array`);
    const seen = new Set();
    const kept = [];
    for (const raw of body.versions) {
      if (!isObject(raw)) continue;
      const version = textOrNull(raw.version);
      if (version === null || seen.has(version)) continue;
      seen.add(version);
      if (kept.length >= VERSIONS_LIMIT) continue;
      kept.push({ version, publishedAt: timestampOrNull(raw.createdAt) });
    }
    // The same derivation the write path uses: `publisherIdOf(body)` extracts what this payload
    // can say about the publisher, and the adapter's hook decides which half of it is the stable
    // id (ClawHub keeps its native login, which the mirror namespace cannot spell).
    const fromBody = publisherIdOf(body);
    return {
      namespace: ns,
      latest: kept.length === 0 ? null : kept[0].version,
      versions: kept,
      total: body.versions.length,
      publisherId: typeof config.publisherIdOf === 'function'
        ? textOrNull(config.publisherIdOf(ref, fromBody))
        : fromBody,
    };
  }


  /**
   * One page of the catalogue.
   * @param {Record<string, any>} query - normalised list query.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<{items: object[], next: string|null, total: number|null}>} the page.
   */
  async function list(query, io) {
    const page = cursorPage(query.cursor);
    const params = {
      page,
      pageSize: query.limit,
      ...listParams(query),
    };
    const body = await io.getJson(buildUrl(ORIGIN, '/api/skills', params), { timeoutMs: READ_TIMEOUT_MS });
    const data = body.data;
    if (!isObject(data) || !Array.isArray(data.skills)) {
      throw badResponse(`the ${id} list payload carries no data.skills array`);
    }
    const items = data.skills.map((raw) => config.normalizeRow(raw)).filter(Boolean);
    const total = typeof data.total === 'number' ? data.total : null;
    return {
      items: query.sort === 'updated' ? sortByUpdatedDesc(items) : items,
      next: nextPage(page, query.limit, data.skills.length, total),
      total,
    };
  }

  /**
   * One page of search results; the list endpoint already supports a keyword.
   * @param {Record<string, any>} query - normalised list query.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<{items: object[], next: string|null, total: number|null}>} the page.
   */
  async function search(query, io) {
    if (query.keyword === '') throw marketError('E_BAD_QUERY', 'search needs a keyword');
    return list(query, io);
  }

  /**
   * Read the author's own short overview, when the skill publishes one.
   *
   * The site's detail view is `skill.hasOverview ? CustomOverview : SkillFileOverview`, so a
   * skill that has a short copy shows it *instead of* `SKILL.md`; this panel reads the same
   * document for the same reason. Two shapes decide the code: the answer never carries the
   * text in `content` (empty on a live 2026-11-27 answer) - it carries a `url` to a COS
   * object - and that object is a different origin from the API. The URL is therefore
   * followed only when it passes the download whitelist this plugin already keeps for
   * package files; anything else counts as "no short copy" rather than a fetch somewhere
   * else. Every failure is swallowed: a broken short copy must cost the detail view its
   * short copy, never its overview.
   * @param {{owner: string, slug: string}} ref - item reference.
   * @param {string} ns - upstream namespace.
   * @param {Record<string, any>} io - upstream client.
   * @returns {Promise<string>} the short copy, empty when there is none to read.
   */
  async function readShortOverview(ref, ns, io) {
    try {
      const body = await io.getJson(
        buildUrl(ORIGIN, `/api/v1/skills/${encodeURIComponent(ref.slug)}/overview`, { namespace: ns }),
        { timeoutMs: READ_TIMEOUT_MS },
      );
      const url = textOrNull(body?.url);
      if (url === null || !isAllowedRedirect(url, ORIGIN)) return '';
      const result = await io.getBytes(url, { timeoutMs: READ_TIMEOUT_MS, maxBytes: MAX_BINARY_BYTES });
      return result.body.toString('utf8');
    } catch {
      return '';
    }
  }

  /**
   * Detail of one skill: facts, manifest, and the overview document.
   *
   * The overview is the short copy when the skill publishes one (`hasOverview`), otherwise
   * the package's own `SKILL.md` - translated when the upstream offers a Chinese copy -
   * and the summary is the tail when neither document has a body. The declared name always
   * comes from the author's file, never from either derived text.
   * @param {{owner: string, slug: string, version: string|null}} ref - item reference.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number}} [options] - injected clock for the namespace TTL.
   * @returns {Promise<Record<string, any>>} the MarketDetail payload (without `installTo`).
   */
  async function detail(ref, io, options = {}) {
    const clock = typeof options?.now === 'function' ? options.now : Date.now;
    const resolved = await resolveRef(ref, io, clock);
    const body = await readDetail(ref, resolved.ns, io);
    const item = config.normalizeDetail(body, ref);
    if (item === null) throw badResponse(`the ${id} detail payload could not be normalised`);
    // The detail payload has no score on this upstream (its `stats` stops at
    // downloads/stars/installs/versions), so the row the namespace came from supplies it -
    // one request, two facts. Nothing else is borrowed from that row: the detail payload
    // is the authority for every other field.
    const scored = Number.isFinite(resolved.score) ? { ...item, score: resolved.score } : item;
    const version = ref.version ?? scored.version;
    const { files: manifest } = await readManifest({ slug: ref.slug, version }, resolved.ns, io);
    const fileRef = { owner: ref.owner, slug: ref.slug, version };
    // Two texts, on purpose: `fileText` is the author's own `SKILL.md`, and it alone decides
    // the declared name - the installer validates a directory name against it, and a
    // translated frontmatter must never reach that check. `overviewText` is what the detail
    // view reads, and it is chosen once below: short copy, then translation, then the file.
    let fileText = '';
    let overviewText = '';
    const hasSkillFile = manifest.some((file) => file.path === FIRST_FILE);
    if (hasSkillFile) {
      try {
        fileText = (await readFile(fileRef, resolved.ns, FIRST_FILE, io)).toString('utf8');
      } catch {
        // A package whose SKILL.md cannot be read still has a detail view: the overview
        // falls back to the summary and the declared name stays unknown, which turns the
        // install check into a clean E_SKILL_NAME_INVALID instead of a broken page.
        fileText = '';
      }
    }
    // Short copy first, because that is what the site shows when a skill has one. An empty
    // or blank body is not a short copy: it leaves `overviewText` untouched so the chain
    // below still runs, and the translation is then skipped only when the short copy won.
    if (body.skill.hasOverview === true) {
      const short = await readShortOverview(fileRef, resolved.ns, io);
      if (short.trim() !== '') overviewText = short;
    }
    if (overviewText === '' && hasSkillFile && body.contentZhAvailable === true) {
      // `contentZhAvailable` is the upstream's own promise that a Chinese copy of the file
      // exists (`?lang=zh` answers 302 to `skill_zh.md`), and the site feeds it to the
      // overview. Read as data, with every failure absorbed: a missing flag, a non-boolean
      // flag, a 404 and an empty body all leave the author's text in place, so a bad
      // translation can never break the detail view.
      try {
        const translated = (await readFile(fileRef, resolved.ns, FIRST_FILE, io, { lang: 'zh' })).toString('utf8');
        if (translated.trim() !== '') overviewText = translated;
      } catch {
        overviewText = '';
      }
    }
    const declaredName = declaredNameOf(fileText);
    return {
      item: scored,
      overview: overviewOf(overviewText === '' ? fileText : overviewText, scored.summary),
      declaredName,
      nameValid: nameIsValid(declaredName),
      files: manifest.map((file) => ({ path: file.path, size: file.size })),
      filesComplete: true,
    };
  }

  /**
   * Resolve the package of one skill: version plus manifest.
   * @param {{owner: string, slug: string, version: string|null}} ref - item reference.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number}} [options] - injected clock for the namespace TTL.
   * @returns {Promise<Record<string, any>>} the SourcePlan.
   */
  async function plan(ref, io, options = {}) {
    // The write path keeps the strict resolution: the request's owner is already the current
    // handle (the browser takes it from the card or from `market/versions`' `resolvedOwner`),
    // so there is nothing to fall back to - and a write must never guess a namespace. The
    // cache read only saves the lookup a previous read already paid for: ClawHub resolves a
    // namespace with a `keyword=` scan of about 2.7s, and the update that follows a version
    // check asks for the same key.
    const clock = typeof options?.now === 'function' ? options.now : Date.now;
    const known = rememberedNamespace(refKey(ref), clock);
    const resolved = known !== null
      ? { ns: known }
      : await resolveRef(ref, io, clock);
    const version = ref.version ?? await latestVersion(ref, resolved.ns, io);
    const { files, publisherId: fromBody } = await readManifest({ slug: ref.slug, version }, resolved.ns, io);
    // Which string is the publisher id is the source's own question: a SkillHub namespace names
    // itself with `displayName`, a ClawHub row is identified by its native login - and the
    // manifest body only ever carries the namespace, so the ClawHub answer has to come from the
    // reference (whose `owner` *is* the login this mirror matched on).
    const publisherId = typeof config.publisherIdOf === 'function' ? config.publisherIdOf(ref, fromBody) : fromBody;
    if (!files.some((file) => file.path === FIRST_FILE)) {
      throw marketError('E_PACKAGE_INVALID', `the ${id} package does not list SKILL.md`);
    }
    return {
      sourceId: id,
      owner: ref.owner,
      // The publisher's stable id, straight out of the manifest response - the one field of a
      // plan the installer stores rather than uses, and the reason nothing in the write path
      // has to ask upstream a second question. `null` when the response carried no namespace;
      // `writeMeta` stores `""` for that.
      publisherId,
      slug: ref.slug,
      version,
      packageKind: 'files',
      files,
      meta: null,
      metaBytes: null,
    };
  }

  /**
   * Fetch one file of a planned package.
   *
   * The installer's only file read, and the one place `lang` must never appear: the manifest
   * lists the author's files, a translated `skill_zh.md` is not among them, and writing one
   * into `skills/<name>` would install a machine translation as if the author had written it.
   * @param {Record<string, any>} packagePlan - SourcePlan.
   * @param {string} path - manifest path.
   * @param {Record<string, any>} io - upstream client.
   * @param {{now?: () => number}} [options] - injected clock for the namespace TTL.
   * @returns {Promise<Buffer>} the file bytes.
   */
  async function fetchFile(packagePlan, path, io, options = {}) {
    const known = Array.isArray(packagePlan.files) && packagePlan.files.some((file) => file.path === path);
    if (!known) throw marketError('E_PACKAGE_INVALID', 'the requested path is not in the manifest');
    const clock = typeof options?.now === 'function' ? options.now : Date.now;
    const knownNs = rememberedNamespace(refKey(packagePlan), clock);
    const ns = knownNs !== null
      ? knownNs
      : (await resolveRef(packagePlan, io, clock)).ns;
    return readFile(packagePlan, ns, path, io);
  }

  /**
   * Forget every remembered icon and drift resolution (tests, and bootstrap with
   * `?refresh=1`).
   * @returns {void}
   */
  function resetIconCache() {
    iconController.clearIconCache();
    drift.resetResolveCaches();
  }

  /**
   * Forget the cached category table (tests and `?refresh=1`).
   * @returns {void}
   */
  function resetCategoryCache() {
    countController.resetCategoryCache();
  }

  /**
   * Forget the cached category counts (tests, and `?refresh=1` through `counts`).
   * @returns {void}
   */
  function resetCountCache() {
    countController.resetCountCache();
  }

  const { icons } = iconController;
  const { categories, counts } = countController;

  const adapter = {
    id,
    labelKey: `market.source.${id}`,
    caps: config.caps,
    list,
    search,
    detail,
    plan,
    fetchFile,
    versions,
    icons,
    resetIconCache,
    resetCategoryCache,
    resetCountCache,
  };
  // `counts: false` means the source has no category table, so the two methods are not
  // mounted at all - the bootstrap route checks for their presence rather than for a flag.
  if (config.counts === true) {
    adapter.categories = categories;
    adapter.counts = counts;
  }
  return adapter;
}
