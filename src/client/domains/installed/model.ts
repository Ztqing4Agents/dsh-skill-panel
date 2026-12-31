/**
 * Pure view-model helpers: no DOM, no fetch, no clock.
 *
 * Everything the page needs to decide "what to draw" is a function of the payload
 * plus the page store, so the whole decision surface can be unit-tested in node
 * without a browser.
 */
import { VERSION_TTL_MS, needsVersionCheck } from '../../shared/workspace.ts';
import type {
  Check, DetailData, MarketSourceDescriptor, MarketVersion, RowRuntime, SkillGroup, SkillRow,
  SkillUpstream, Translate,
} from '../../shared/types.ts';

/** One builtin package block as the sidebar shows it. */
export interface PluginBlock {
  key: string;
  provider: string;
  iconUrl: string | null;
  version: string | null;
  description: string | null;
  skills: SkillRow[];
}

/** One check target built from a row's upstream facts. */
export interface CheckTarget {
  key: string;
  source: string;
  owner: string;
  publisherId: string;
  slug: string;
}

export { VERSION_TTL_MS };

/** The tab that lists skills. */
export const TAB_INSTALLED = 'installed';

/** The tab that is a placeholder in this version. */
export const TAB_MARKET = 'market';

/** Route codes that have a localized row-level string; anything else reads as E_UNKNOWN. */
const ROW_ERRORS = new Set([
  'E_NOT_FOUND',
  'E_BAD_NAME',
  'E_BAD_PATH',
  'E_STALE_PATH',
  'E_SYMLINK_READONLY',
  'E_FILE_CHANGED',
  'E_NOT_WRITABLE',
  'E_WRITE_FAILED',
  'E_VERIFY_FAILED',
  // The delete route's own failure: it removes a directory the panel owns, so it belongs to
  // the row-write family (this set) rather than to the market's codes.
  'E_DELETE_IO',
]);

/** Partition keys in the order the page renders them, whatever the payload says. */
const PARTITION_KEYS = ['builtin', 'local', 'installed'];

/**
 * The switch identity of one row: provider plus name, matching the host's identity key.
 * @param {object} row - a row from the payload.
 * @returns {string} identity key such as `filesystem#ui-design`.
 */
export function rowKey(row: Partial<SkillRow> | null | undefined): string {
  return `${row?.provider ?? ''}#${row?.name ?? ''}`;
}

/**
 * Which write route a row's switch drives.
 *
 * A built-in skill has no file to edit, so its switch writes the panel-owned
 * provider store; a file-backed row rewrites its own SKILL.md; anything else has
 * no switch at all and renders a static marker instead.
 * @param {object} row - a row from the payload.
 * @returns {'provider'|'file'|null} the switch kind, or null when the row has none.
 */
export function switchMode(row: Partial<SkillRow> | null | undefined): 'provider' | 'file' | null {
  if (row?.readonlyReason === 'provider-store' && row.partition === 'builtin') return 'provider';
  if (row?.writable === true && row.symlink !== true) return 'file';
  return null;
}

/**
 * Normalise the payload's partitions into the three fixed groups.
 * @param {object|undefined} payload - ListPayload, or undefined before the first load.
 * @returns {{key: string, skills: object[]}[]} three groups in render order.
 */
export function toGroups(payload: { groups?: SkillGroup[] } | null | undefined): SkillGroup[] {
  const source = Array.isArray(payload?.groups) ? payload.groups : [];
  return PARTITION_KEYS.map((key) => {
    const group = source.find((candidate) => candidate?.key === key);
    return { key, skills: Array.isArray(group?.skills) ? group.skills : [] };
  });
}

/**
 * The package that shipped a provider-delivered skill, for the block heading.
 *
 * A provider id is not a package name (`dsh-univer-office` registers itself as `univer`), so
 * three sources are tried in order: the host's own reading of the package (`pluginPackage`,
 * which also covers `link:` installs), the origin path (everything after the **last**
 * `node_modules/`, a scoped package keeping two segments), and finally the provider id -
 * which is at least unique and always present.
 * @param {object} row - one builtin row.
 * @returns {string} the package name, or the provider id.
 */
export function packageOf(row: Partial<SkillRow> | null | undefined): string {
  const provider = typeof row?.provider === 'string' ? row.provider : '';
  if (typeof row?.pluginPackage === 'string' && row.pluginPackage !== '') return row.pluginPackage;
  const path = typeof row?.originPath === 'string' ? row.originPath : '';
  const at = path.lastIndexOf('node_modules/');
  if (at === -1) return provider;
  const head = path.slice(at + 'node_modules/'.length).split('/');
  if (head[0] === undefined || head[0] === '') return provider;
  return head[0].startsWith('@') && head[1] !== undefined ? `${head[0]}/${head[1]}` : head[0];
}

/**
 * Fold one group's rows into the plugin blocks the builtin partition is shown as.
 *
 * Blocks are keyed by package (see `packageOf`) and ordered by it; the provider id stays on
 * the block because it is the identity a switch writes. Skills keep payload order.
 * @param {{key: string, skills: object[]}|undefined} group - one group from `toGroups`.
 * @returns {{key: string, provider: string, iconUrl: string|null, version: string|null,
 *   description: string|null, skills: object[]}[]} blocks, package ascending; the middle three
 *   are the package manifest's own icon / version / description, null when it has none.
 */
export function toPluginBlocks(group: { skills?: SkillRow[] } | null | undefined): PluginBlock[] {
  const byKey = new Map<string, PluginBlock>();
  for (const row of Array.isArray(group?.skills) ? group.skills : []) {
    const key = packageOf(row);
    const block = byKey.get(key) ?? {
      key,
      provider: typeof row?.provider === 'string' ? row.provider : '',
      iconUrl: row?.pluginIcon ?? null,
      version: row?.pluginVersion ?? null,
      description: row?.pluginDescription ?? null,
      skills: [],
    };
    block.skills.push(row);
    byKey.set(key, block);
  }
  return [...byKey.values()].sort((left, right) => (left.key < right.key ? -1 : (left.key > right.key ? 1 : 0)));
}

/**
 * Whether a row is mid-write or failed its last write.
 * @param {object} row - a row from the payload.
 * @param {Map<string, {pending: boolean, reason: string|null}>} rows - per-row runtime state.
 * @returns {'idle'|'pending'|'failed'} the row's interaction state.
 */
export function rowViewState(row: Partial<SkillRow> | null | undefined, rows: Map<string, RowRuntime> | null | undefined): 'idle' | 'pending' | 'failed' {
  const state = rows?.get?.(rowKey(row));
  if (state === undefined || state === null) return 'idle';
  if (state.pending === true) return 'pending';
  if (typeof state.reason === 'string' && state.reason !== '') return 'failed';
  return 'idle';
}

/**
 * Whether the row identified by `key` is mid-write.
 * @param {Map<string, {pending: boolean}>} rows - per-row runtime state.
 * @param {string} key - identity key.
 * @returns {boolean} true while the write is in flight.
 */
export function isPending(rows: Map<string, RowRuntime> | null | undefined, key: string): boolean {
  return rows?.get?.(key)?.pending === true;
}

/**
 * Whether one row's detail head may offer the delete control.
 *
 * Four independent facts, each one enough to refuse on its own: a builtin skill has no
 * directory this panel owns, a symlink belongs to another tool (hard constraint 5), a row
 * with no path has nothing to remove, and a row that already explains why it is read-only
 * must not be offered the write it just refused. Absent beats disabled, which is the host's
 * own shape - there the button does not render either.
 * @param {object} row - a row from the payload.
 * @returns {boolean} true when the delete button may render.
 */
export function deletable(row: Partial<SkillRow> | null | undefined): boolean {
  if (row === null || row === undefined) return false;
  return row.partition !== 'builtin'
    && row.symlink !== true
    && row.path !== null
    && row.readonlyReason === null;
}


/**
 * The inline reason for a failed write, already localized.
 * @param {string} code - `E_*` code from the route.
 * @param {string} reason - developer message, used as the `{reason}` placeholder.
 * @param {Function} t - translate function.
 * @returns {string} the line to show under the row.
 */
export function reasonText(code: unknown, reason: unknown, t: Translate): string {
  const known = typeof code === 'string' && ROW_ERRORS.has(code) ? code : 'E_UNKNOWN';
  return t(`error.${known}`, { reason: reason ?? '' });
}

/**
 * The row one identity key still belongs to.
 *
 * The detail view stores a key, never a row: the list keeps changing underneath it (a
 * switch, a refresh), and a row deleted from disk has to be noticed rather than rendered
 * from a stale copy.
 * @param {object|undefined} payload - ListPayload, or undefined before the first load.
 * @param {string} key - identity key.
 * @returns {object|null} the row, or null when the list no longer carries it.
 */
export function rowByKey(payload: { groups?: SkillGroup[] } | null | undefined, key: string): SkillRow | null {
  const groups = Array.isArray(payload?.groups) ? payload.groups : [];
  for (const group of groups) {
    const skills = Array.isArray(group?.skills) ? group.skills : [];
    for (const row of skills) if (rowKey(row) === key) return row;
  }
  return null;
}

/**
 * The detail status the page shows for one identity key.
 * @param {object} state - the page store snapshot.
 * @param {string} key - identity key.
 * @returns {'idle'|'loading'|'ready'|'error'} `idle` when no detail, or another skill's.
 */
export function detailStateOf(state: { detail?: DetailData | null } | null | undefined, key: string): string {
  const detail = state?.detail ?? null;
  if (detail === null || detail.key !== key) return 'idle';
  return typeof detail.status === 'string' ? detail.status : 'idle';
}

/* -------------------------------------------------------------- update checks */

/*
 * The cache is the host's shape plus a session-only reuse window: one entry per identity,
 * asked again while absent, after VERSION_TTL_MS (5 minutes), on a manual refresh, or after
 * an update of that identity. Nothing is persisted.
 */

/** How many rows the expanded version list prints. */
export const VERSION_ROWS = 20;

/** Upstream codes that mean "we could not reach the source", not "the answer is wrong". */
const OFFLINE_CODES = new Set(['E_SOURCE_UNAVAILABLE', 'E_SOURCE_TIMEOUT', 'E_SOURCE_BAD_RESPONSE']);

/**
 * The identity a row's upstream facts are cached under: `source:owner:slug`.
 *
 * One identity can be installed into more than one directory under different names, and
 * those directories can sit at different versions - so the cache key is the identity,
 * while every verdict drawn from it is computed against that row's own version.
 * @param {object|null} upstream - the row's `upstream`.
 * @returns {string} the key, or '' when the row has no upstream identity.
 */
export function identityOf(upstream: Partial<SkillUpstream> | null | undefined): string {
  const sourceId = typeof upstream?.sourceId === 'string' ? upstream.sourceId : '';
  const owner = typeof upstream?.owner === 'string' ? upstream.owner : '';
  const slug = typeof upstream?.slug === 'string' ? upstream.slug : '';
  if (sourceId === '' || owner === '' || slug === '') return '';
  return `${sourceId}:${owner}:${slug}`;
}

/**
 * The check target for one upstream identity: the cache key plus what the request carries.
 *
 * One builder for all three askers - the first-screen detector, a row the user opened, and the
 * detail view's "check again" - so a target cannot carry the publisher's id on one path and
 * forget it on another (`docs/contracts/client.md`: every target carries `publisherId`, and the
 * cache key stays `source:owner:slug`).
 * @param {object} upstream - the row's `upstream` facts.
 * @returns {{key: string, source: string, owner: string, publisherId: string, slug: string}} the
 *   target.
 */
export function targetOf(upstream: SkillUpstream): CheckTarget {
  return {
    key: identityOf(upstream),
    source: upstream.sourceId,
    owner: upstream.owner ?? '',
    publisherId: typeof upstream.publisherId === 'string' ? upstream.publisherId : '',
    slug: upstream.slug,
  };
}

/**
 * Whether a source id still exists in the dynamic source list.
 *
 * Fail-open until the list has been loaded: an unready list must never make a custom
 * source look removed. Built-in ids (and any non-custom id) are always known.
 * @param {unknown} sourceId - the upstream source id.
 * @param {MarketSourceDescriptor[]|null|undefined} sources - the current descriptors.
 * @param {unknown} sourcesLoaded - whether the list has been read.
 * @returns {boolean} true when the source may be queried.
 */
export function sourceKnown(
  sourceId: unknown,
  sources: MarketSourceDescriptor[] | null | undefined,
  sourcesLoaded: unknown,
): boolean {
  if (sourcesLoaded !== true) return true;
  if (typeof sourceId !== 'string' || sourceId === '') return true;
  if (!/^src-[0-9a-f]{12}$/.test(sourceId)) return true;
  return Array.isArray(sources) && sources.some((source) => source?.id === sourceId);
}

/**
 * The rows an update check is allowed to ask about: market-installed, not a symlink, and
 * carrying a version of its own. Anything else is one request fewer.
 * @param {object[]} rows - the installed partition's rows.
 * @returns {{key: string, source: string, owner: string, slug: string}[]} one entry per
 *   identity, in row order.
 */
export function detectionTargets(
  rows: SkillRow[] | null | undefined,
  options: { sources?: MarketSourceDescriptor[] | null; sourcesLoaded?: boolean } = {},
): CheckTarget[] {
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Set<string>();
  const targets: CheckTarget[] = [];
  for (const row of list) {
    if (row?.upstream === null || row?.upstream === undefined) continue;
    if (row.symlink === true) continue;
    if (typeof row.version !== 'string' || row.version === '') continue;
    if (!sourceKnown(row.upstream.sourceId, options?.sources, options?.sourcesLoaded)) continue;
    const key = identityOf(row.upstream);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    // The publisher's stable id rides along when the record has one (a record written before
    // 2026-11-29 has `null`); `key` is the `checks` cache key and its formula does not change.
    targets.push(targetOf(row.upstream));
  }
  return targets;
}

/**
 * Whether one identity has to be asked about - the `ensureVersions` gate.
 *
 * An absent entry asks; an answer inside the five-minute TTL is reused; an older answer,
 * an in-flight checking entry, or a failure older than the TTL asks again. Manual refresh
 * bypasses this gate.
 * @param {object|null|undefined} check - the cached verdict.
 * @param {number} [now] - current epoch milliseconds (injectable for tests).
 * @returns {boolean} true when the identity needs a check.
 */
export function needsVersions(check: Check | null | undefined, now = Date.now()): boolean {
  return needsVersionCheck(check, now);
}

/**
 * The five faces the version block can show, computed against the row's own version.
 *
 * `checking` also covers "never asked": the block mounts in that state and the round
 * starts right after. A verdict belongs to an identity, so the same cache entry yields
 * "up to date" here and "update available" one row below.
 * @param {object|null|undefined} verdict - the cached entry for this identity.
 * @param {string|null} version - this row's installed version.
 * @returns {'checking'|'upToDate'|'available'|'offline'|'failed'} the face.
 */
export function verdictOf(verdict: Check | null | undefined, version: string | null): string {
  if (verdict === null || verdict === undefined) return 'checking';
  if (verdict.phase === 'removed') return 'removed';
  if (verdict.phase === 'ready') {
    const candidate = typeof verdict.candidate === 'string' ? verdict.candidate : '';
    if (candidate === '') return 'failed';
    return candidate === version ? 'upToDate' : 'available';
  }
  if (verdict.phase === 'offline') return 'offline';
  if (verdict.phase === 'failed') return 'failed';
  return 'checking';
}

/**
 * Whether one list row has something to install - the badge's only judgement.
 *
 * This is the **only** place the list decides that a row has something to install, and it
 * reads exactly what the detail page's version block reads: the same `checks` entry (keyed by
 * `identityOf(row.upstream)`), the same `verdictOf`, and the same `row.version`. With two
 * copies of that comparison the row and the page could disagree about one skill, and the badge
 * would be a claim the page contradicts.
 *
 * The answer is a boolean, not the candidate version: the badge says "update available" and
 * nothing more, and the host's own plugin list draws it the same way. Wrapping the badge to
 * carry a tooltip would demote it out of the title row's flex layout (see `row.jsx`), so the
 * target version lives on the detail page, where there is room to state it.
 *
 * Only the `available` verdict produces a badge. `upToDate`, `checking`, `offline` and
 * `failed` (including a round that ran out of budget and skipped the row) draw nothing: the
 * list promises "this row has something to install" and never "no badge means up to date" -
 * that second sentence belongs to the page header and the detail page. A row without an
 * upstream identity, without a version, or on a symlinked skill stops before it even looks at
 * `checks`.
 * @param {object} row - one payload row.
 * @param {Record<string, object>|undefined} checks - the session's verdict cache.
 * @returns {boolean} true when this row should show the badge.
 */
export function hasUpdateOf(
  row: Partial<SkillRow> | null | undefined,
  checks: Record<string, Check> | null | undefined,
  options: { sources?: MarketSourceDescriptor[] | null; sourcesLoaded?: boolean } = {},
): boolean {
  const key = identityOf(row?.upstream);
  if (key === '') return false;
  if (!sourceKnown(row?.upstream?.sourceId, options?.sources, options?.sourcesLoaded)) return false;
  // A symlinked skill is read-only through three layers, and this is the first one: the write
  // route answers 409 E_SYMLINK_READONLY for it, so a badge here would promise an action that
  // cannot land. `detectionTargets()` skips these rows for the same reason.
  if (row?.symlink === true) return false;
  const version = typeof row?.version === 'string' && row.version !== '' ? row.version : null;
  if (version === null) return false;
  return verdictOf(checks?.[key] ?? null, version) === 'available';
}

/**
 * The window of the version list the expanded block prints.
 *
 * `count` is how many versions sit above the installed one - the promise "there is
 * something newer" - and falls back to the upstream's own total when the installed version
 * is not in the list at all (a hand-edited `_meta.json`, or a version the upstream dropped).
 * @param {object[]} versions - the version list, newest first.
 * @param {string|null} current - this row's installed version.
 * @param {number} total - the upstream's reported count.
 * @returns {{count: number, items: object[], more: number}} the window and the tail count.
 */
export function newerVersions(versions: MarketVersion[] | null | undefined, current: string | null, total: number | null | undefined): { count: number; items: MarketVersion[]; more: number } {
  const list = (Array.isArray(versions) ? versions : [])
    .filter((entry) => typeof entry?.version === 'string' && entry.version !== '');
  const at = current === null ? -1 : list.findIndex((entry) => entry.version === current);
  const count: number = at >= 0
    ? at
    : (typeof total === 'number' && Number.isInteger(total) && total > 0 ? total : list.length);
  const pool = (at >= 0 ? list.slice(0, at) : list).filter((entry) => entry.version !== current);
  const items = pool.slice(0, VERSION_ROWS);
  return { count, items, more: Math.max(0, count - items.length) };
}

/**
 * The face state of a failed check, from the code the route reported.
 * @param {string} code - `E_*` code, or '' when the request failed without one.
 * @returns {'offline'|'failed'} which face the block shows.
 */
export function checkPhaseOf(code: unknown): 'offline' | 'failed' {
  return typeof code === 'string' && OFFLINE_CODES.has(code) ? 'offline' : 'failed';
}

/**
 * A local wall-clock time as `HH:MM` (24 hours, no seconds).
 * @param {number|null} at - epoch milliseconds.
 * @returns {string} the time, or '' when there is none.
 */
export function clockText(at: number | null | undefined): string {
  if (typeof at !== 'number' || !Number.isFinite(at)) return '';
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * A local calendar day as `YYYY-MM-DD`.
 *
 * The one date the panel prints (a version's publish date). Never relative: "3 days ago"
 * drifts on every render, and the contract puts the time of day on the check instead.
 * @param {number|null} at - epoch milliseconds.
 * @returns {string} the day, or '' when there is none.
 */
export function dateText(at: number | null | undefined): string {
  if (typeof at !== 'number' || !Number.isFinite(at)) return '';
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
