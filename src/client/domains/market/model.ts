/**
 * Pure view-model helpers for the skill market: no DOM, no fetch, no clock.
 *
 * Everything the market tab needs to decide "what to draw" is a function of the
 * merged item list, the filters, and the store's runtime flags, so the whole decision
 * surface can be unit-tested in node without a browser.
 *
 * One query, one page: the source menu picks a *scope* ("SkillHub", "ClawHub" or a
 * custom source) and the route answers it with a single request, so `mergeBatches` only
 * has to append and de-duplicate what came back.
 */

import type {
  InstallSeat, InstalledRecord, MarketBuiltinEntry, MarketCategory, MarketItem,
  MarketSourceDescriptor, SkillGroup, SkillRow, SkillUpstream, Translate,
} from '../../shared/types.ts';

/** One candidate entry of a `market/icons` batch. */
export interface IconBatchEntry {
  key: string;
  sourceId: string;
  owner: string;
  publisherId: string;
  slug: string;
}

/** The card's action state (`installViewOf`). */
export interface InstallView {
  state: string;
  path?: string;
  reason?: string;
  mode?: string;
  from?: string;
  to?: string;
}

/** The market fields the pure helpers read (a full state or a partial fixture). */
interface MarketView {
  items?: MarketItem[];
  icons?: Record<string, string>;
  iconsTried?: Record<string, boolean>;
  names?: Record<string, string>;
  filters?: { source?: string; category?: string | null; sort?: string };
  keyword?: string;
  sources?: MarketSourceDescriptor[];
  sourcesLoaded?: boolean;
  categories?: MarketCategory[];
  categoriesOk?: boolean;
  cursors?: Record<string, string | null>;
  listStatus?: string;
  page?: { status?: string };
  installs?: Record<string, InstallSeat>;
  installed?: Record<string, InstalledRecord>;
  claims?: Record<string, InstalledRecord>;
  claimsById?: Record<string, InstalledRecord>;
}

/**
 * The scopes the panel falls back to before `bootstrap` answers (or after it fails).
 *
 * These are filters, not identities: the two built-in catalogues. Both publish the same
 * category table, so the chips row does not flicker while `bootstrap` is in flight.
 */
export const MARKET_FALLBACK_SOURCES = Object.freeze([
  Object.freeze({ id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' }),
  Object.freeze({ id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' }),
]);

/** The two built-in source entries, in menu order, both visible. */
export const MARKET_DEFAULT_BUILTINS: readonly MarketBuiltinEntry[] = Object.freeze([
  Object.freeze({ id: 'skillhub', hidden: false }),
  Object.freeze({ id: 'clawhub', hidden: false }),
]);

/** The sources whose icons this client knows how to fetch (an installed row's identity). */
const MARKET_SOURCE_IDS = Object.freeze(['skillhub', 'clawhub']);

/** Per-source and total caps of one `market/icons` batch (the route's own limits). */
const ICONS_PER_SOURCE = 12;
const ICONS_PER_BATCH = 24;

/** The scope the market opens on: the first built-in catalogue, the host's default. */
export const MARKET_DEFAULT_SOURCE = 'skillhub';

/** Per-source page size. Two sources therefore add 24 cards per scroll page. */
export const MARKET_PAGE_SIZE = 12;

/** The four sort orders the route accepts, in menu order (the site's own list). */
export const MARKET_SORTS = Object.freeze(['recommended', 'updated', 'downloads', 'stars']);

/** Route error codes that have their own localized sentence. */
const MARKET_ERROR_CODES = new Set([
  'E_SOURCE_UNKNOWN',
  'E_SOURCE_UNAVAILABLE',
  'E_SOURCE_TIMEOUT',
  'E_SOURCE_BAD_RESPONSE',
  'E_BAD_QUERY',
  'E_SKILL_NAME_INVALID',
  'E_ALREADY_INSTALLED',
  'E_PACKAGE_INVALID',
  'E_DOWNLOAD_FAILED',
  'E_INSTALL_IO',
  'E_INSTALL_BUSY',
  // The installed tab's two write routes. The add dialog resolves its failure line through
  // `reasonKeyOf`, so a code missing here would print E_UNKNOWN instead of its own sentence;
  // `E_DELETE_IO` is listed because that route can answer it too (the row's own reason line
  // reads it through `reasonText`, which knows the same code).
  'E_BAD_PATH',
  'E_ADD_NOT_FOUND',
  'E_ADD_NOT_SKILL_DIR',
  'E_ADD_SHADOWED',
  'E_DELETE_IO',
  // The GitHub-link form of the same two routes: a spec that cannot be read, a host we do
  // not support, a clone that failed four different ways, and a repository holding several
  // SKILL.md files. One entry each - a missing code would print E_UNKNOWN for a refusal
  // that has its own sentence.
  'E_GIT_SPEC_INVALID',
  'E_GIT_NOT_SUPPORTED',
  'E_GIT_REPO_NOT_FOUND',
  'E_GIT_UNREACHABLE',
  'E_GIT_TIMEOUT',
  'E_GIT_MISSING',
  'E_ADD_AMBIGUOUS_SKILL',
  // The five the update route raises on the way in (M2). A ledger row can be one scan old, and
  // a skill directory moves without the panel being told: each of those refusals has its own
  // sentence, so it must be resolvable instead of printing E_UNKNOWN. Membership only - no new
  // code is introduced by listing them.
  'E_STALE_PATH',
  'E_NOT_FOUND',
  'E_SYMLINK_READONLY',
  'E_NOT_WRITABLE',
  // The one refusal a reader can act on: the copy on disk was not installed from the market, or
  // the market address now points at a different skill, so "uninstall it on the installed tab and
  // install it again" is the next step. It is also the only one of the four defensive refusals
  // that earns its own key (see `updateFailKeyOf`).
  'E_NOT_MARKET_INSTALLED',
  // The package is well formed but declares a name that is not this directory's skill - the shape
  // an upstream rename takes when somebody else took the old address. It has its own sentence,
  // because "this package declares an invalid name" would blame a package that is fine.
  'E_SKILL_NAME_MISMATCH',
]);

/**
 * The identity of one market item: its dedupe key, its React key, and the key the
 * installed map and the per-item install state are stored under.
 * @param {object} item - a MarketItem, or anything carrying the same three fields.
 * @returns {string} e.g. `skillhub:ake:dev-god`.
 */
export function marketKeyOf(item: MarketItem | null | undefined): string {
  if (typeof item?.id === 'string' && item.id !== '') return item.id;
  return `${item?.sourceId ?? ''}:${item?.owner ?? ''}:${item?.slug ?? ''}`;
}

/**
 * The identity of one query: the four inputs that decide "this result set".
 *
 * One spelling, two readers: the panel's landing effect (a changed key is a new list, so the
 * offset goes back to the top) and the stale-result snapshots, which are stored under the same
 * string. Two spellings would let one of them hold a list the other considers gone.
 * @param {object} market - the market sub-state.
 * @returns {string} e.g. `skillhub|null|recommended|pdf`.
 */
export function marketQueryKeyOf(market: Pick<MarketView, 'filters' | 'keyword'> | null | undefined): string {
  const filters = market?.filters ?? {};
  const source = filters.source ?? MARKET_DEFAULT_SOURCE;
  const category = filters.category ?? null;
  const sort = filters.sort ?? 'recommended';
  const keyword = typeof market?.keyword === 'string' ? market.keyword : '';
  return `${source}|${category}|${sort}|${keyword}`;
}

/**
 * Append one page to the list.
 *
 * The page arrives already ordered by the route (one request, one scope, one sort), so
 * this only appends and de-duplicates: re-sorting on this side would be a second opinion
 * on an ordering the upstream already made, and a shuffle on every scroll.
 * @param {{sourceId: string, items: object[]}[]} pages - one page per source, in render order.
 * @param {{existing?: object[]}} [options] - items already on screen, kept in front.
 * @returns {object[]} the merged list: existing items first, then each source's new ones.
 */
export function mergeBatches(pages: Array<{ sourceId?: string; items?: MarketItem[] }> | null | undefined, options: { existing?: MarketItem[] } = {}): MarketItem[] {
  const existing = Array.isArray(options.existing) ? options.existing : [];
  const lists = (Array.isArray(pages) ? pages : []).map((page) => (Array.isArray(page?.items) ? page.items : []));
  const seen = new Set(existing.map((item) => marketKeyOf(item)));
  const merged = [...existing];
  for (const list of lists) {
    for (const item of list) {
      if (item === undefined || item === null) continue;
      const key = marketKeyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * The icon to draw for one item: the item's own field first, then whatever the progressive
 * backfill brought in for the same id (`market.icons`), then nothing - which is the letter
 * tile. ClawHub ships `iconUrl: null` on the list route and fills it in later.
 * @param {object} item - a MarketItem (or a detail's item).
 * @param {object} market - the market sub-state, for the fetched map.
 * @returns {string|null} an image URL, or null when the tile has no image.
 */
export function iconUrlOf(item: MarketItem | null | undefined, market: Pick<MarketView, 'icons'> | null | undefined): string | null {
  const own = typeof item?.iconUrl === 'string' && item.iconUrl !== '' ? item.iconUrl : null;
  if (own !== null) return own;
  return iconUrlFor(marketKeyOf(item), market);
}

/**
 * The icon cached for one identity key (`source:owner:slug`), or null.
 *
 * The key space is shared by both consumers - market entries use `item.id`, installed rows
 * use their `upstream` triple - so a skill fetched once shows its icon on both surfaces
 * without a second request and without a second cache.
 * @param {string} key - a `marketKeyOf()` product.
 * @param {object} market - the market sub-state.
 * @returns {string|null} the cached URL, or null when there is none.
 */
export function iconUrlFor(key: unknown, market: Pick<MarketView, 'icons'> | null | undefined): string | null {
  if (typeof key !== 'string' || key === '') return null;
  const cached = market?.icons?.[key];
  return typeof cached === 'string' && cached !== '' ? cached : null;
}

/**
 * The items whose icon is still worth asking for: ClawHub entries the list route left
 * empty and this session has not asked about yet. Capped at the route's batch limit.
 * @param {object} market - the market sub-state.
 * @param {number} [limit] - batch cap (the route takes at most 24).
 * @returns {{owner: string, slug: string, id: string}[]} the candidates, in list order.
 */
export function iconCandidates(market: MarketView | null | undefined, limit = 24): Array<{ owner: string; slug: string; id: string }> {
  const items = Array.isArray(market?.items) ? market.items : [];
  const tried = market?.iconsTried ?? {};
  const picked: Array<{ owner: string; slug: string; id: string }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (picked.length >= limit) break;
    if (item?.sourceId !== 'clawhub') continue;
    if (iconUrlOf(item, market) !== null) continue;
    if (typeof item?.owner !== 'string' || typeof item?.slug !== 'string') continue;
    if (item.owner === '' || item.slug === '') continue;
    const id = marketKeyOf(item);
    if (tried[id] === true || seen.has(id)) continue;
    seen.add(id);
    picked.push({ owner: item.owner, slug: item.slug, id });
  }
  return picked;
}

/**
 * Icons the list route already answered inline, reshaped into the cache's key space.
 *
 * SkillHub puts `iconUrl` straight on the list item, so the card can draw it without any
 * extra request - but the installed row only looks at `market.icons[key]`, and the two
 * used to have no path between them: installing a SkillHub skill meant asking upstream for
 * an icon the browser had been holding all along (measured 7.5s for one mixed batch).
 * Seeding closes that path without a request.
 *
 * A seed is a *known answer*, not "we asked upstream": it deliberately does not touch
 * `iconsTried`, which stays the ledger of upstream questions.
 * @param {object} market - the market sub-state.
 * @returns {Record<string, string>|null} `{[key]: url}` to seed, or null when there is
 *   nothing new (already cached entries are skipped instead of rewritten every render).
 */
export function iconSeeds(market: MarketView | null | undefined): Record<string, string> | null {
  const items = Array.isArray(market?.items) ? market.items : [];
  const seeds: Record<string, string> = {};
  let count = 0;
  for (const item of items) {
    if (typeof item?.iconUrl !== 'string' || item.iconUrl === '') continue;
    const key = marketKeyOf(item);
    if (iconUrlFor(key, market) !== null) continue;
    seeds[key] = item.iconUrl;
    count += 1;
  }
  return count === 0 ? null : seeds;
}

/**
 * The upstream title cached for one identity key, or null.
 *
 * Same key space as the icons (`source:owner:slug`), same lifetime: a market title fetched
 * once shows on the market card and on the installed row without a second request.
 * @param {string} key - a `marketKeyOf()` product.
 * @param {object} market - the market sub-state.
 * @returns {string|null} the cached title, or null when there is none.
 */
export function nameFor(key: unknown, market: Pick<MarketView, 'names'> | null | undefined): string | null {
  if (typeof key !== 'string' || key === '') return null;
  const cached = market?.names?.[key];
  return typeof cached === 'string' && cached !== '' ? cached : null;
}

/**
 * Titles the market list already carries, reshaped into the cache's key space.
 *
 * `market/list` items carry `displayName` (on SkillHub that is the market title), so an
 * installed row can show the upstream title without any request as soon as the list is in.
 * Like the icon seeds, a seed is a known answer and therefore does not touch
 * `iconsTried`.
 * @param {object} market - the market sub-state.
 * @returns {Record<string, string>|null} `{[key]: title}` to seed, or null when nothing new.
 */
export function nameSeeds(market: MarketView | null | undefined): Record<string, string> | null {
  const items = Array.isArray(market?.items) ? market.items : [];
  const seeds: Record<string, string> = {};
  let count = 0;
  for (const item of items) {
    if (typeof item?.displayName !== 'string' || item.displayName === '') continue;
    const key = marketKeyOf(item);
    if (nameFor(key, market) !== null) continue;
    seeds[key] = item.displayName;
    count += 1;
  }
  return count === 0 ? null : seeds;
}

/**
 * The title an installed row shows, in priority order.
 *
 *   1. the upstream title, once this session has it (market list seed, or the batch that
 *      fills `market.names`);
 *   2. the local `metadata.displayName` the Host parsed out of `SKILL.md` (offline fallback);
 *   3. the skill's own `name` - the kebab-case id the model actually calls.
 *
 * Rows with no `upstream` identity simply start at step 2. The kebab name never disappears
 * from the row: it becomes the tooltip, because that is the string used in prompts.
 * @param {object} row - a catalog row.
 * @param {object} market - the market sub-state.
 * @returns {string} the visible title (never empty unless the row itself is empty).
 */
export function rowTitleOf(row: Partial<SkillRow> | null | undefined, market: Pick<MarketView, 'names'> | null | undefined): string {
  const upstream = row?.upstream ?? null;
  const fromUpstream = upstream === null ? null : nameFor(marketKeyOf(upstream), market);
  if (fromUpstream !== null) return fromUpstream;
  if (typeof row?.displayName === 'string' && row.displayName !== '') return row.displayName;
  return typeof row?.name === 'string' ? row.name : '';
}

/**
 * The one selector both surfaces feed: which icons to ask for next.
 *
 * Two halves, market first (a market entry that still has no icon is the case the list
 * route could not answer, and it carries the fuller record):
 *   - the market list's own candidates (`iconCandidates`, ClawHub only), tagged with
 *     their source id;
 *   - installed rows whose `_meta.json` gave them an identity this client can resolve,
 *     that have no cached icon yet, and that this session has not asked about.
 * Deduplicated by key (first appearance wins), capped at 12 per source and 24 in total -
 * the same limits the route enforces, so a full batch is never rejected.
 * @param {object|null} payload - the installed-list payload (`{groups}`), or null.
 * @param {object} market - the market sub-state.
 * @returns {{key: string, sourceId: string, owner: string, slug: string}[]} the batch.
 */
export function iconBatch(payload: { groups?: SkillGroup[] } | null | undefined, market: MarketView | null | undefined): IconBatchEntry[] {
  const picked: IconBatchEntry[] = [];
  const seen = new Set<string>();
  const perSource = new Map<string, number>();
  const room = () => picked.length < ICONS_PER_BATCH;
  const take = (entry: IconBatchEntry): boolean => {
    if (!room() || seen.has(entry.key)) return false;
    if (!MARKET_SOURCE_IDS.includes(entry.sourceId)) return false;
    // One malformed triple would make the route reject the whole batch (its parameters are
    // validated per request), so a bad entry is skipped here instead of taking the good
    // ones down with it.
    if (typeof entry.owner !== 'string' || entry.owner === '') return false;
    if (typeof entry.slug !== 'string' || entry.slug === '') return false;
    const used = perSource.get(entry.sourceId) ?? 0;
    if (used >= ICONS_PER_SOURCE) return false;
    seen.add(entry.key);
    perSource.set(entry.sourceId, used + 1);
    picked.push(entry);
    return true;
  };

  for (const candidate of iconCandidates(market, ICONS_PER_BATCH)) {
    if (!room()) break;
    // `publisherId` rides along only as a hint for the host's drift fallback; the entry's `key`
    // (and therefore the icon cache key, `source:owner:slug`) is untouched.
    take({
      key: candidate.id,
      sourceId: 'clawhub',
      owner: candidate.owner,
      publisherId: '',
      slug: candidate.slug,
    });
  }

  const groups = Array.isArray(payload?.groups) ? payload.groups : [];
  const tried = market?.iconsTried ?? {};
  for (const group of groups) {
    if (!room()) break;
    const rows = Array.isArray(group?.skills) ? group.skills : [];
    for (const row of rows) {
      if (!room()) break;
      const upstream = row?.upstream ?? null;
      if (upstream === null) continue;
      if (!MARKET_SOURCE_IDS.includes(upstream.sourceId)) continue;
      const key = marketKeyOf(upstream);
      if (tried[key] === true || iconUrlFor(key, market) !== null) continue;
      take({
        key,
        sourceId: upstream.sourceId,
        owner: upstream.owner ?? '',
        publisherId: typeof upstream.publisherId === 'string' ? upstream.publisherId : '',
        slug: upstream.slug,
      });
    }
  }
  return picked;
}

/**
 * The author handle of one item: `owner/slug`, then `owner`, then the publisher name.
 *
 * The card shows a handle rather than the publisher's display name because both market
 * sources always carry an owner and a slug - the route's own whitelist requires them -
 * while `author` (the publisher's display name) may be missing. The publisher name is
 * still visible in the detail view's fact table.
 * @param {object} item - a MarketItem, or anything carrying the same fields.
 * @returns {string|null} the handle to show, or null when there is nothing to show.
 */
export function authorTextOf(item: MarketItem | null | undefined): string | null {
  const owner = typeof item?.owner === 'string' ? item.owner : '';
  const slug = typeof item?.slug === 'string' ? item.slug : '';
  if (owner !== '' && slug !== '') return `${owner}/${slug}`;
  if (owner !== '') return owner;
  const author = typeof item?.author === 'string' ? item.author : '';
  return author === '' ? null : author;
}

/**
 * The author line's segments, in display order: the handle, then the version.
 *
 * Two segments, and an absent field is an absent segment - never an empty one. The
 * figures moved out of this line into `statSegments`, which is why a card can no longer
 * claim "0 downloads" here.
 * @param {object} item - a MarketItem.
 * @returns {{key: string, param: string, value: string}[]} locale key, its interpolation
 *   name, and the value to interpolate.
 */
export function metaSegments(item: MarketItem | null | undefined): Array<{ key: string; param: string; value: string }> {
  const segments: Array<{ key: string; param: string; value: string }> = [];
  const handle = authorTextOf(item);
  if (handle !== null) {
    segments.push({ key: 'market.metaAuthor', param: 'author', value: handle });
  }
  if (typeof item?.version === 'string' && item.version !== '') {
    segments.push({ key: 'market.metaVersion', param: 'version', value: item.version });
  }
  return segments;
}

/** The figure slots of one card, in the order they are drawn (rating first: the sketch). */
export const MARKET_STAT_SLOTS = Object.freeze(['rating', 'downloads', 'saves']);

/** The top of the upstream popularity score, which maps onto a rating of 5.0. */
const SCORE_TOP = 100000;

/** The bottom of the projected rating scale. */
const RATING_BASE = 4;

/**
 * The projected rating of one item: the upstream score folded onto 4.0-5.0.
 *
 * `null` for a missing score **and** for a score of zero or less, because
 * `scoreToRating(0)` is `4.0` - indistinguishable from an upstream that really said 4.0,
 * and a 4.0 drawn out of thin air is exactly the fake number the "never show a zero"
 * rule exists to prevent.
 * @param {object} item - a MarketItem.
 * @returns {number|null} one decimal, 4.0-5.0, or null.
 */
export function ratingOf(item: MarketItem | null | undefined): number | null {
  const score = item?.score;
  if (typeof score !== 'number' || !Number.isFinite(score) || score <= 0) return null;
  return Math.round((RATING_BASE + Math.min(1, score / SCORE_TOP)) * 10) / 10;
}

/**
 * A rating as the card writes it: always one decimal, always a dot.
 *
 * `toFixed` and not `Intl.NumberFormat` on purpose: a scale reading is fixed, and in a
 * German or French locale `Intl` would spell it `4,6` - a different glyph in a
 * fixed-width slot, and a value that no longer matches its neighbours on screen. Counts
 * (downloads, saves) are the ones that go through the locale-aware `countText`.
 * @param {number|null} rating - a `ratingOf` product.
 * @returns {string|null} e.g. `4.6`, or null when there is no rating.
 */
export function ratingTextOf(rating: number | null | undefined): string | null {
  return typeof rating === 'number' && Number.isFinite(rating) ? rating.toFixed(1) : null;
}

/**
 * The three figure slots of one card, always three.
 *
 * The order is rating, downloads, saves (the user's sketch); the slot *identity* is what
 * `StatMark` and `labelKey` follow, so reordering cannot swap an icon or a sentence.
 *
 * The slots are fixed even when a source reports nothing: the track stays, the contents
 * do not. Three fixed slots are the only way the same column lands on the same x in every
 * card of a row, so an item missing its saves cannot push its rating into slot two. A
 * slot that is not `present` is drawn as an empty span with no icon, no number and no
 * zero; when all three are absent the caller drops the whole line.
 *
 * The rating is the exception to the locale rule: it goes through `ratingTextOf` (a fixed
 * `toFixed(1)`), because a scale reading must keep its dot in every language. Only the two
 * counts are formatted per interface language.
 * @param {object} item - a MarketItem.
 * @param {unknown} [locale] - the shell's active locale id, for the two counts.
 * @returns {{slot: string, present: boolean, value: string|null, labelKey: string,
 *   param: string}[]} one entry per slot, in `MARKET_STAT_SLOTS` order.
 */
export function statSegments(item: MarketItem | null | undefined, locale: unknown = ''): Array<{ slot: string; present: boolean; value: string | null; labelKey: string; param: string }> {
  const rating = ratingOf(item);
  return [
    {
      slot: 'rating',
      present: Number.isFinite(rating),
      value: ratingTextOf(rating),
      labelKey: 'market.metaRating',
      param: 'rating',
    },
    {
      slot: 'downloads',
      present: Number.isFinite(item?.downloads),
      value: countText(item?.downloads, locale),
      labelKey: 'market.metaDownloads',
      param: 'count',
    },
    {
      slot: 'saves',
      present: Number.isFinite(item?.saves),
      value: countText(item?.saves, locale),
      labelKey: 'market.metaSaves',
      param: 'count',
    },
  ];
}

/**
 * Whether the category chip row belongs on screen, and which categories it offers.
 *
 * Three rules, all of them user-visible: a source that publishes no categories hides
 * the row instead of offering a filter that can only return nothing; a failed
 * `bootstrap` hides the row and says so in its place; an empty list hides it silently.
 * @param {object} market - the market sub-state.
 * @returns {{visible: boolean, unavailable: boolean, items: object[]}} the row's fate.
 */
export function visibleCategories(market: MarketView | null | undefined): { visible: boolean; unavailable: boolean; items: MarketCategory[] } {
  const selected = market?.filters?.source ?? MARKET_DEFAULT_SOURCE;
  const sources = Array.isArray(market?.sources) ? market.sources : [];
  const categories = Array.isArray(market?.categories) ? market.categories : [];
  const descriptor = sources.find((source) => source?.id === selected);
  const hasCategories = descriptor === undefined ? true : descriptor.hasCategories === true;
  if (!hasCategories) return { visible: false, unavailable: false, items: [] };
  if (market?.categoriesOk === false) return { visible: false, unavailable: true, items: [] };
  if (categories.length === 0) return { visible: false, unavailable: false, items: [] };
  return { visible: true, unavailable: false, items: categories };
}

/**
 * Whether a locale id reads the English column of the category table.
 *
 * The subtag decides, not the whole id: a language pack may register `en-GB`, and every
 * other locale reads `name` - the column the site reads - because the table has only two.
 * @param {unknown} locale - the shell's active locale id.
 * @returns {boolean} true for an English locale.
 */
export function localeIsEnglish(locale: unknown): boolean {
  if (typeof locale !== 'string') return false;
  const id = locale.trim().toLowerCase();
  return id === 'en' || id.startsWith('en-') || id.startsWith('en_');
}

/**
 * The display name of one category, in the active locale.
 *
 * The one place the panel deviates from the site on purpose: the site reads `name` only,
 * while the table ships a real English title in `nameEn` for all thirteen entries. Every
 * chain ends on the key - ugly, but still a name the user can filter by.
 * @param {object} category - `{key, name, nameEn}` from `bootstrap`.
 * @param {unknown} [locale] - the shell's active locale id.
 * @returns {string} the label, empty when the entry carries none of the three.
 */
export function categoryLabelOf(category: Partial<MarketCategory> | null | undefined, locale: unknown = ''): string {
  const name = typeof category?.name === 'string' ? category.name : '';
  const nameEn = typeof category?.nameEn === 'string' ? category.nameEn : '';
  const key = typeof category?.key === 'string' ? category.key : '';
  const chain = localeIsEnglish(locale) ? [nameEn, name, key] : [name, nameEn, key];
  return chain.find((value) => value !== '') ?? '';
}

/**
 * The chips to draw, with the "all categories" chip first.
 * @param {object[]} categories - `{key, name, nameEn}` entries from `bootstrap`.
 * @param {{locale?: string, countsOk?: boolean, total?: number|null}} [options] - the
 *   active locale, whether the counts are trustworthy, and the grand total.
 * @returns {{value: string|null, label: string}[]} machine value plus display text;
 *   the `null` chip has no label of its own and is rendered from the dictionary.
 */
export function chipList(categories: MarketCategory[] | null | undefined, options: { locale?: string; countsOk?: boolean; total?: number | null } = {}): Array<{ value: string | null; label: string; count: number | null }> {
  const items = Array.isArray(categories) ? categories : [];
  const countsOk = options.countsOk !== false;
  const total = typeof options.total === 'number' && Number.isFinite(options.total) ? options.total : null;
  const countOf = (value: unknown): number | null => (countsOk && typeof value === 'number' && Number.isFinite(value) ? value : null);
  return [
    { value: null, label: '', count: countOf(total) },
    ...items.map((category) => ({
      value: typeof category?.key === 'string' ? category.key : '',
      label: categoryLabelOf(category, options.locale),
      count: countOf(category?.count),
    })),
  ];
}

/**
 * A compact count for a chip or a card slot: English writes "2.5M" / "137K", Chinese
 * switches to its own ten-thousand unit. Returns null for "there is no number", which the
 * chip renders as nothing at all - never a zero placeholder, never a dash.
 *
 * The suffix follows the **interface** language, not the browser's: `locale` is the id the
 * shell last wrote into the store, and an empty string keeps the old behaviour (the
 * runtime's default locale) so a panel that has not been told yet still draws numbers.
 * An unusable tag falls back to the plain number rather than dropping the figure.
 * @param {unknown} value - the count from bootstrap or a market item.
 * @param {unknown} [locale] - the shell's active locale id.
 * @returns {string|null} the formatted number, or null.
 */
export function countText(value: unknown, locale: unknown = ''): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const tag = typeof locale === 'string' && locale.trim() !== '' ? locale.trim() : undefined;
  try {
    return new Intl.NumberFormat(tag, { notation: 'compact' }).format(value);
  } catch {
    return String(value);
  }
}

/**
 * The key one card uses to look itself up in the host's `claims` table.
 *
 * `${sourceId}:${slug}` - no owner, no escaping, no prefix. It must stay byte-identical to the
 * host's `slugKeyOf` (`lib/market/identity.js`); the two are one string read from two halves of
 * the bundle, and a divergence would silently stop every claim from matching. This is the only
 * identity the browser builds itself - every other one comes from the host already assembled.
 * @param {object} item - the market item.
 * @returns {string} e.g. `skillhub:dev-god`.
 */
export function claimKeyOf(item: MarketItem | null | undefined): string {
  return `${item?.sourceId ?? ''}:${item?.slug ?? ''}`;
}

/**
 * The key of the host's **cross-source** claim table: `${publisherId}:${slug}`, no source.
 *
 * Byte-identical to the host's `stableKeyOf`. Deliberately without a source: upstream holds
 * `skill (namespace_id, slug) UNIQUE`, so one publisher's one skill cannot appear in two
 * catalogues, and `source` is only the shelf it happened to sit on when the reader installed
 * it - a claim relabels that shelf without changing publisher or slug. Empty string when the
 * card carries no publisher id, which is the host's own rule for "no key, do not look".
 * @param {object} item - the market item.
 * @returns {string} the key, or `''`.
 */
export function stableClaimKeyOf(item: MarketItem | null | undefined): string {
  const publisherId = typeof item?.publisherId === 'string' ? item.publisherId : '';
  const slug = typeof item?.slug === 'string' ? item.slug : '';
  if (publisherId === '' || slug === '') return '';
  return `${publisherId}:${slug}`;
}

/**
 * The ledger record behind one card, or null when this card is not installed.
 *
 * Exact identity first (that is what the ledger has always been keyed by), then the two
 * claim tables, strongest evidence first:
 *
 * 1. `items[marketKeyOf(item)]` - the exact `source:owner:slug`;
 * 2. `claimsById[stableClaimKeyOf(item)]` - the publisher's stable id plus slug, across
 *    sources. This is the table that still answers after upstream renamed the namespace;
 * 3. `claims[claimKeyOf(item)]` - the per-source slug key, but only when the record it holds
 *    is plausibly this card: an old record with no id (fail-open, exactly today's behaviour),
 *    or a record whose id or handle agrees with the card's. A record that disagrees on both
 *    is a *different* skill that happens to share the slug - refused here, because the card
 *    would otherwise offer to overwrite someone else's directory.
 *
 * The browser never judges uniqueness itself (it cannot see how many records a slug has);
 * the host already published only keys with exactly one record.
 * @param {object} market - the market sub-state.
 * @param {object} item - the market item.
 * @returns {object|null} the ledger record, or null when this card is not installed.
 */
export function claimRecordOf(market: MarketView | null | undefined, item: MarketItem): InstalledRecord | null {
  const exact = market?.installed?.[marketKeyOf(item)] ?? null;
  if (exact !== null) return exact;
  // `?? {}` only guards against a host from before these tables existed: an absent table must
  // read as "nothing claimed", not as an error.
  const byIdKey = stableClaimKeyOf(item);
  if (byIdKey !== '') {
    const byId = market?.claimsById?.[byIdKey] ?? null;
    if (byId !== null) return byId;
  }
  const claimed = market?.claims?.[claimKeyOf(item)] ?? null;
  if (claimed === null) return null;
  const recordId = typeof claimed.publisherId === 'string' ? claimed.publisherId : '';
  if (recordId === '') return claimed;
  const cardId = typeof item?.publisherId === 'string' ? item.publisherId : '';
  if (cardId !== '' && recordId === cardId) return claimed;
  const recordHandle = typeof claimed.ownerHandle === 'string' ? claimed.ownerHandle : '';
  const cardOwner = typeof item?.owner === 'string' ? item.owner : '';
  // The ClawHub claim case: the id was rewritten, the handle was not. Same evidence as the
  // host's third `pickRow` tier, not a second judgement invented here.
  return recordHandle !== '' && recordHandle === cardOwner ? claimed : null;
}

/**
 * The ledger record behind one card (`claimRecordOf`'s answer), under the name the callers
 * that predate the id table use.
 * @param {object} market - the market sub-state.
 * @param {object} item - the market item.
 * @returns {object|null} `{name, version, path, skillFile, exists}` plus `owner`/`identity`
 *   when it came from a claim table.
 */
export function ledgerRecordFor(market: MarketView | null | undefined, item: MarketItem): InstalledRecord | null {
  return claimRecordOf(market, item);
}

/**
 * Which action a card offers right now, and why the last attempt failed.
 *
 * Seven states, decided in a fixed order by two sources. The runtime seat (`installs`) wins
 * whenever it has an entry: a request is in flight, or one just failed or landed, and the
 * ledger is one read old. The ledger (`installed`, from `market/installed`) answers the
 * resting states.
 *
 * A ledger hit needs all three of: the entry exists, its directory is still on disk, and the
 * route said where its `SKILL.md` lives (`skillFile`). Without that file there is nothing to
 * overwrite, so the card stays installable instead of offering an update that cannot land.
 *
 * Versions are compared for equality only, never ordered: upstream may publish a lower version
 * than the local one, and that is still a different version - the dialog spells it out as
 * `{from} → {to}` rather than blocking it.
 * @param {object} market - the market sub-state.
 * @param {string} id - the item's market key.
 * @param {object} [item] - the market item, for the version it advertises.
 * @returns {{state: 'ready'|'installing'|'updating'|'installed'|'latest'|'update'|'failed',
 *   path?: string, reason?: string, mode?: string, from?: string, to?: string}} the card's state.
 */
export function installViewOf(market: MarketView | null | undefined, id: string, item?: MarketItem | null): InstallView {
  const runtime = market?.installs?.[id];
  if (runtime !== undefined && runtime !== null) {
    if (runtime.state === 'installing') return { state: 'installing' };
    if (runtime.state === 'updating') return { state: 'updating' };
    if (runtime.state === 'installed') return { state: 'installed', path: runtime.path ?? '' };
    if (runtime.state === 'failed') {
      const view: InstallView = { state: 'failed', reason: runtime.reason ?? '' };
      // Which request failed decides what the retry does: an update goes back through the
      // update dialog, an install through the install one.
      if (runtime.mode === 'update') view.mode = 'update';
      return view;
    }
  }
  // Exact identity first (by the key the caller already resolved), then the claim tables: a
  // ledger record whose namespace was renamed upstream still belongs to the card in front of
  // the reader (see `claimRecordOf`). `id` stays the first lookup because callers hold it as
  // the authoritative card key, and a call without `item` must behave as before.
  const record = market?.installed?.[id] ?? (item === undefined || item === null
    ? null
    : claimRecordOf(market, item));
  if (record === undefined || record === null) return { state: 'ready' };
  if (record.exists === false) return { state: 'ready' };
  const skillFile = typeof record.skillFile === 'string' ? record.skillFile : '';
  if (skillFile === '') return { state: 'ready' };
  const path = typeof record.path === 'string' ? record.path : '';
  const to = typeof item?.version === 'string' ? item.version : '';
  const from = typeof record.version === 'string' ? record.version : '';
  // No version on the card, whatever the ledger holds: there is no target to ask for, and
  // `parseUpdateBody` refuses an empty `version`, so an "update" here is a request that can only
  // fail. Guessing one would install something the reader never chose - the card says installed.
  if (to === '') return { state: 'installed', path };
  // A card version but no ledger version: the target is known even though the "from" is not, so
  // the update is real and the dialog writes "unknown → {to}". Only equality is a verdict.
  if (from !== '' && from === to) return { state: 'latest', path };
  return { state: 'update', path, from, to };
}

/**
 * Which empty state the list is in, if any.
 * @param {object} market - the market sub-state.
 * @returns {'search'|'category'|'source'|null} the empty kind, or null when the list is not empty.
 */
export function emptyKindOf(market: MarketView | null | undefined): 'search' | 'category' | 'source' | null {
  if (market?.listStatus !== 'ready') return null;
  if (Array.isArray(market.items) && market.items.length > 0) return null;
  if (market?.page?.status === 'loading') return null;
  if (typeof market.keyword === 'string' && market.keyword.trim() !== '') return 'search';
  if (market?.filters?.category !== null && market?.filters?.category !== undefined) return 'category';
  return 'source';
}

/**
 * The six facts the detail view states, in order. Unknown values say so; they are
 * never blank and never invented.
 * @param {object} detail - a MarketDetail (or null while loading).
 * @param {object} market - the market sub-state, for the category table.
 * @param {Function} t - translate function.
 * @param {unknown} [locale] - the shell's active locale id; it picks the category column.
 * @returns {{label: string, value: string, code: boolean}[]} table rows.
 */
export function detailFacts(detail: { item?: MarketItem; installTo?: string } | null | undefined, market: Pick<MarketView, 'categories'> | null | undefined, t: Translate, locale: unknown = ''): Array<{ label: string; value: string; code: boolean }> {
  const item: MarketItem = detail?.item ?? {};
  const unknown = t('market.factUnknown');
  const categories = Array.isArray(market?.categories) ? market.categories : [];
  const category = categories.find((entry) => entry?.key === item.category);
  const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
  const sourceId = text(item.sourceId);
  const sources = Array.isArray((market as MarketView | null | undefined)?.sources)
    ? (market as MarketView).sources ?? []
    : [];
  const descriptor = sourceId === null ? undefined : sourceDescriptorOf(sources, sourceId);
  const rows: Array<{ label: string; value: string; code: boolean }> = [
    { label: t('market.factSource'), value: sourceId === null ? unknown : sourceNameOf(sourceId, sources, undefined, t), code: false },
    { label: t('market.factAuthor'), value: text(item.author) ?? unknown, code: false },
    { label: t('market.factVersion'), value: text(item.version) ?? unknown, code: false },
  ];
  // A source without categories or popularity has no meaningful numbers to print: the
  // two rows disappear instead of showing "unknown" forever.
  const hasCategories = descriptor === undefined ? true : descriptor.hasCategories !== false;
  if (hasCategories) {
    rows.push({
      label: t('market.factDownloads'),
      value: typeof item.downloads === 'number' && Number.isFinite(item.downloads) ? String(item.downloads) : unknown,
      code: false,
    });
    rows.push({
      label: t('market.factCategory'),
      value: category === undefined ? unknown : (categoryLabelOf(category, locale) || unknown),
      code: false,
    });
  }
  rows.push({ label: t('market.factInstallTo'), value: text(detail?.installTo) ?? unknown, code: true });
  return rows;
}

/**
 * The locale key that explains a failed market call.
 * @param {string} code - the route's `E_*` code.
 * @returns {string} a key that exists in both dictionaries.
 */
export function reasonKeyOf(code: unknown): string {
  return typeof code === 'string' && MARKET_ERROR_CODES.has(code) ? `error.${code}` : 'error.E_UNKNOWN';
}

/**
 * The locale key that explains a failed `market/update`, or null when the answer is not an error.
 *
 * Three codes describe what happened to the directory *after* the host touched it, so they get
 * conclusions instead of "try again": rolled back, lost, unconfirmed. `E_ALREADY_UP_TO_DATE` is
 * not a failure at all - the card becomes "up to date" and no red line is drawn.
 *
 * Everything else goes through `reasonKeyOf`, so the two surfaces tell one story: a code with its
 * own sentence `error.E_*` in the dictionary says that sentence, and a code without one falls back
 * to `error.E_UNKNOWN`. That is why `E_NOT_MARKET_INSTALLED` (a reader can act on it: uninstall on
 * the installed tab, then install again) and `E_BAD_QUERY` (refresh the page and look at the card
 * again) have keys, while `E_BAD_REQUEST` / `E_INTERNAL` - reachable only when the panel and the
 * Host disagree - keep the fallback template, whose English `{reason}` is the bug report.
 * @param {string} code - the route's `E_*` code.
 * @returns {string|null} a locale key, or null when nothing belongs on the card.
 */
/**
 * The whole sentence for a failed update, composed the way the host composes it.
 *
 * `E_INSTALL_IO` during an update means the old directory could not be moved aside - the host
 * splits that outcome into a title ("could not remove {version}") and a sentence saying the old
 * version is still in use (`updateKeptDetail`). Every other code keeps its single key.
 * @param {string} code - the failure code.
 * @param {Function} t - translate function.
 * @param {object} params - placeholders (`from`, `to`, `version`, `reason`, ...).
 * @returns {string} the sentence to show.
 */
export function updateFailText(code: unknown, t: Translate, params: Record<string, unknown>): string {
  if (code === 'E_INSTALL_IO') {
    return `${t('detail.updateRemoveFailed', params)} ${t('detail.updateKeptDetail', params)}`;
  }
  return t(updateFailKeyOf(code) ?? 'error.E_UNKNOWN', params);
}

export function updateFailKeyOf(code: unknown): string | null {
  if (code === 'E_ALREADY_UP_TO_DATE') return null;
  if (code === 'E_UPDATE_RESTORED') return 'detail.updateRolledBack';
  if (code === 'E_UPDATE_LOST') return 'detail.updateLost';
  if (code === 'E_UPDATE_UNCONFIRMED') return 'detail.updateUnknown';
  return reasonKeyOf(code);
}

/** One step of the update dialog's three-step card. */
export type UpdateStepState = 'done' | 'failed' | 'unknown';

/** What the update dialog draws for one failed run. */
export interface UpdateOutcome {
  title: string;
  detail: string;
  steps: [UpdateStepState, UpdateStepState, UpdateStepState];
  retryable: boolean;
}

/**
 * Map one failed update code to the dialog's title, explanation, step states and retry flag.
 *
 * The backend runs the swap in one request, so the three steps are the real phases the
 * route performs: check/download, back up/replace, write the install record. A code that
 * says the old copy was restored or lost fails step two; an unconfirmed write fails step
 * three; a refusal before the swap fails step one.
 * @param {unknown} code - the route's `E_*` code.
 * @param {Function} t - translate function.
 * @param {{from: string, to: string, sourceId?: string, name?: string, path?: string, reason?: string}} params - captured update facts.
 * @returns {UpdateOutcome} the localized outcome.
 */
export function updateOutcomeOf(
  code: unknown,
  t: Translate,
  params: { from: string; to: string; sourceId?: string; source?: string; name?: string; path?: string; reason?: string },
): UpdateOutcome {
  const from = typeof params.from === 'string' ? params.from : '';
  const to = typeof params.to === 'string' ? params.to : '';
  const reason = typeof params.reason === 'string' ? params.reason : '';
  const source = typeof params.source === 'string' && params.source !== ''
    ? params.source
    : t(`market.source.${params.sourceId ?? ''}`);
  const failParams = {
    version: from,
    from,
    to,
    source,
    name: params.name ?? '',
    path: params.path ?? '',
    reason,
  };
  if (code === 'E_UPDATE_RESTORED') {
    return {
      title: t('detail.updateRolledBack', { version: from }),
      detail: t('detail.updateRestoredDetail', { from, to }),
      steps: ['done', 'failed', 'unknown'],
      retryable: true,
    };
  }
  if (code === 'E_UPDATE_LOST') {
    return {
      title: t('detail.updateLost'),
      detail: t('detail.updateLostDetail', { from }),
      steps: ['done', 'failed', 'unknown'],
      retryable: false,
    };
  }
  if (code === 'E_UPDATE_UNCONFIRMED') {
    return {
      title: t('detail.updateUnknown'),
      detail: t('detail.updateUnconfirmedDetail', { to }),
      steps: ['done', 'done', 'failed'],
      retryable: false,
    };
  }
  if (code === 'E_ALREADY_UP_TO_DATE') {
    return {
      title: t('detail.alreadyUpToDate'),
      detail: t('detail.alreadyUpToDateDetail', { to }),
      steps: ['failed', 'unknown', 'unknown'],
      retryable: false,
    };
  }
  if (code === 'E_INSTALL_IO') {
    return {
      title: t('detail.updateFailed', { version: to }),
      detail: updateFailText(code, t, failParams),
      steps: ['done', 'failed', 'unknown'],
      retryable: true,
    };
  }
  return {
    title: t('detail.updateFailed', { version: to }),
    detail: updateFailText(code, t, failParams),
    steps: ['failed', 'unknown', 'unknown'],
    retryable: true,
  };
}

/**
 * The source descriptors the panel may query, whether or not `bootstrap` answered.
 * @param {object} market - the market sub-state.
 * @returns {{id: string, labelKey: string, hasCategories: boolean, packageKind: string}[]} descriptors.
 */
export function sourceDescriptors(market: Pick<MarketView, 'sources'> | null | undefined): MarketSourceDescriptor[] {
  const sources = Array.isArray(market?.sources) ? market.sources.filter((source) => typeof source?.id === 'string') : [];
  return sources.length > 0 ? sources : [...MARKET_FALLBACK_SOURCES];
}

/**
 * The surviving descriptors after hiding or showing one built-in source.
 *
 * Built-in scopes come first (skillhub, clawhub) and are kept only while visible; a hidden
 * built-in leaves the list, a shown one returns to its fixed slot. Custom sources keep
 * their add order after the built-ins.
 * @param {MarketSourceDescriptor[]|null|undefined} sources - the current descriptors.
 * @param {MarketBuiltinEntry[]|null|undefined} builtins - the new built-in visibility snapshot.
 * @returns {MarketSourceDescriptor[]} the visible descriptors, reordered.
 */
export function visibleDescriptorsOf(
  sources: MarketSourceDescriptor[] | null | undefined,
  builtins: MarketBuiltinEntry[] | null | undefined,
): MarketSourceDescriptor[] {
  const current = Array.isArray(sources) ? sources : [];
  const builtinIds = new Set<string>(MARKET_FALLBACK_SOURCES.map((source) => source.id));
  const custom = current.filter((source) => typeof source?.id === 'string' && !builtinIds.has(source.id));
  const hidden = new Set<string>(
    (Array.isArray(builtins) ? builtins : []).filter((entry) => entry?.hidden === true).map((entry) => entry.id),
  );
  const visibleBuiltins = MARKET_FALLBACK_SOURCES
    .filter((source) => !hidden.has(source.id))
    .map((source) => ({ ...source }));
  return [...visibleBuiltins, ...custom];
}

/**
 * The first visible source id, or the fallback when the list is empty.
 * @param {{id?: string}[]|null|undefined} sources - the visible descriptors.
 * @param {string} [fallback] - the id to use when nothing is visible.
 * @returns {string} a usable source id.
 */
export function firstVisibleSourceId(
  sources: readonly { id?: string }[] | null | undefined,
  fallback: string = MARKET_DEFAULT_SOURCE,
): string {
  const list = Array.isArray(sources) ? sources : [];
  const first = list.find((source) => typeof source?.id === 'string' && source.id !== '');
  return first !== undefined && typeof first.id === 'string' ? first.id : fallback;
}

/**
 * Whether one source id is selectable from the given visible descriptors.
 * @param {unknown} id - the current filter source.
 * @param {{id?: string}[]|null|undefined} sources - the visible descriptors.
 * @returns {boolean} true when the id appears in the visible list.
 */
export function sourceSelectable(id: unknown, sources: readonly { id?: string }[] | null | undefined): boolean {
  if (typeof id !== 'string' || id === '') return false;
  return Array.isArray(sources) && sources.some((source) => source?.id === id);
}

/**
 * How many built-in sources are currently visible.
 * @param {MarketBuiltinEntry[]|null|undefined} builtins - the built-in visibility snapshot.
 * @returns {number} the visible built-in count.
 */
export function visibleBuiltinCount(builtins: MarketBuiltinEntry[] | null | undefined): number {
  return (Array.isArray(builtins) ? builtins : []).filter((entry) => entry !== null && typeof entry === 'object' && entry.hidden !== true).length;
}

/**
 * Whether one built-in source may be hidden without leaving zero visible sources.
 *
 * Showing (hiding a source that is already hidden) is always allowed. Hiding is allowed
 * unless it would take the last visible source away.
 * @param {MarketBuiltinEntry[]|null|undefined} builtins - the built-in visibility snapshot.
 * @param {number} customCount - how many custom sources exist.
 * @param {string} id - the built-in source id.
 * @returns {boolean} true when the toggle may be sent.
 */
export function canHideBuiltin(
  builtins: MarketBuiltinEntry[] | null | undefined,
  customCount: number,
  id: string,
): boolean {
  const list = Array.isArray(builtins) ? builtins : [];
  const entry = list.find((item) => item?.id === id);
  if (entry !== undefined && entry.hidden === true) return true;
  const custom = typeof customCount === 'number' && Number.isFinite(customCount) ? customCount : 0;
  return visibleBuiltinCount(list) - 1 + custom >= 1;
}

/**
 * The sources a fresh query fans out to.
 * @param {object} market - the market sub-state.
 * @returns {string[]} source ids, in render order.
 */
export function queriedSources(market: Pick<MarketView, 'filters'> | null | undefined): string[] {
  return [market?.filters?.source ?? MARKET_DEFAULT_SOURCE];
}

/**
 * The sources an append fans out to: only those that still have a cursor. A source
 * that ran dry is never asked again, so scrolling deeper gets cheaper.
 * @param {object} market - the market sub-state.
 * @returns {string[]} source ids that still have a next page.
 */
export function pagedSources(market: Pick<MarketView, 'cursors' | 'filters'> | null | undefined): string[] {
  const cursors = market?.cursors ?? {};
  return queriedSources(market).filter((id) => cursors[id] !== null);
}

/**
 * The display label of one source id.
 * @param {MarketSourceDescriptor|string} source - a descriptor (custom or built-in) or a bare id.
 * @param {Function} t - translate function.
 * @returns {string} the localized source name.
 */
export function sourceLabelOf(source: MarketSourceDescriptor | string | null | undefined, t: Translate): string {
  if (typeof source === 'string') return t(`market.source.${source}`);
  if (source === null || source === undefined) return '';
  if (typeof source.label === 'string' && source.label !== '') return source.label;
  if (typeof source.labelKey === 'string' && source.labelKey !== '') return t(source.labelKey);
  if (typeof source.id === 'string' && source.id !== '') return t(`market.source.${source.id}`);
  return '';
}

/**
 * One source descriptor out of the current list, by id.
 * @param {MarketSourceDescriptor[]|null|undefined} sources - the descriptors.
 * @param {string} id - the source id.
 * @returns {MarketSourceDescriptor|undefined} the descriptor, when known.
 */
export function sourceDescriptorOf(sources: MarketSourceDescriptor[] | null | undefined, id: unknown): MarketSourceDescriptor | undefined {
  if (!Array.isArray(sources) || typeof id !== 'string' || id === '') return undefined;
  return sources.find((source) => source?.id === id);
}

/**
 * The display name of one source for a surface that only has the id and an installed row.
 *
 * Four tiers: the current descriptor (custom label or built-in key), a built-in id, the
 * installed record's `ownerHandle`, then the generic "custom source". A removed custom
 * source therefore never prints its internal `src-xxxx` id.
 * @param {unknown} sourceId - the upstream source id.
 * @param {MarketSourceDescriptor[]|null|undefined} sources - the current descriptors.
 * @param {unknown} ownerHandle - the installed record's owner handle.
 * @param {Function} t - translate function.
 * @returns {string} the name to show.
 */
export function sourceNameOf(
  sourceId: unknown,
  sources: MarketSourceDescriptor[] | null | undefined,
  ownerHandle: unknown,
  t: Translate,
): string {
  const id = typeof sourceId === 'string' ? sourceId : '';
  const descriptor = sourceDescriptorOf(sources, id);
  if (descriptor !== undefined) {
    const label = sourceLabelOf(descriptor, t);
    if (label !== '') return label;
  }
  if (id === 'skillhub' || id === 'clawhub') return t(`market.source.${id}`);
  const handle = typeof ownerHandle === 'string' ? ownerHandle.trim() : '';
  if (handle !== '' && !/^src-[0-9a-f]{12}$/.test(handle)) return handle;
  return t('market.source.custom');
}

/**
 * The sort options a source actually offers.
 *
 * A source without categories has no downloads/stars numbers to order by, so only the
 * default order is offered; the built-in sources keep the four.
 * @param {Pick<MarketView, 'filters' | 'sources'>|null|undefined} market - the market sub-state.
 * @returns {string[]} the sort ids.
 */
export function sortOptionsOf(market: Pick<MarketView, 'filters' | 'sources'> | null | undefined): string[] {
  const selected = market?.filters?.source ?? MARKET_DEFAULT_SOURCE;
  const descriptor = sourceDescriptorOf(market?.sources, selected);
  if (descriptor !== undefined && descriptor.hasCategories === false) return ['recommended'];
  return [...MARKET_SORTS];
}

/**
 * The locale key that explains a failed index-source call.
 * @param {unknown} code - the route's `E_*` code.
 * @returns {string} a key that exists in both dictionaries.
 */
export function sourcesErrorKeyOf(code: unknown): string {
  switch (code) {
    case 'E_SOURCE_INPUT_INVALID': return 'market.sources.errorInvalid';
    case 'E_SOURCE_SCHEME_FORBIDDEN': return 'market.sources.errorScheme';
    case 'E_SOURCE_PRIVATE_ADDRESS': return 'market.sources.errorPrivate';
    case 'E_SOURCE_NOT_GIT': return 'market.sources.errorNotGit';
    case 'E_SOURCE_DUPLICATE': return 'market.sources.errorDuplicate';
    case 'E_SOURCE_LIMIT': return 'market.sources.errorLimit';
    case 'E_SOURCE_UNREACHABLE': return 'market.sources.errorUnreachable';
    case 'E_SOURCE_EMPTY': return 'market.sources.errorEmpty';
    case 'E_SOURCE_NOT_FOUND':
    case 'E_SOURCE_GONE': return 'market.sources.errorGone';
    case 'E_SOURCE_SAVE_FAILED': return 'market.sources.errorSave';
    case 'E_SOURCE_LAST_VISIBLE': return 'market.sources.errorLastVisible';
    case 'E_SOURCE_INDEX_INVALID': return 'market.sources.errorJsonIndex';
    case 'E_SOURCE_INDEX_EMPTY': return 'market.sources.errorJsonArchive';
    case 'E_SOURCE_TOO_LARGE': return 'market.sources.errorJsonTooLarge';
    case 'E_SOURCE_REDIRECT': return 'market.sources.errorJsonRedirect';
    case 'E_SOURCE_TIMEOUT': return 'market.sources.errorJsonTimeout';
    case 'E_PACKAGE_INVALID': return 'market.sources.errorJsonSha';
    default: return 'market.sources.errorSave';
  }
}

/**
 * The server-side limits of the sources dialog, with safe defaults.
 * @param {{maxSources?: unknown, maxUrl?: unknown}|null|undefined} limits - the payload limits.
 * @returns {{maxSources: number, maxUrl: number}} the limits.
 */
export function sourcesLimitOf(limits: { maxSources?: unknown; maxUrl?: unknown } | null | undefined): { maxSources: number; maxUrl: number } {
  const maxSources = typeof limits?.maxSources === 'number' && Number.isInteger(limits.maxSources) && limits.maxSources > 0
    ? limits.maxSources
    : 20;
  const maxUrl = typeof limits?.maxUrl === 'number' && Number.isInteger(limits.maxUrl) && limits.maxUrl > 0
    ? limits.maxUrl
    : 512;
  return { maxSources, maxUrl };
}

/**
 * The name of the source that occupies an installed skill name, for the conflict message.
 * @param {MarketSourceDescriptor[]|null|undefined} sources - the current descriptors.
 * @param {{sourceId?: unknown, ownerHandle?: unknown}|null|undefined} existing - the host's `data.existing`.
 * @param {Function} t - translate function.
 * @returns {string} the occupying source's name.
 */
export function conflictSourceNameOf(
  sources: MarketSourceDescriptor[] | null | undefined,
  existing: { sourceId?: unknown; ownerHandle?: unknown } | null | undefined,
  t: Translate,
): string {
  return sourceNameOf(existing?.sourceId, sources, existing?.ownerHandle, t);
}
