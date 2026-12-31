/**
 * The runtime source registry: the built-in adapters plus every index source the user
 * added in `sources.json` (Git repositories and JSON indexes).
 *
 * `reload()` reads the ledger only when the file's stamp changed, so a route can call it
 * on every request without paying for I/O. The add and remove orchestrations run under
 * the route's write lock: add validates, checks reachability, builds the initial cache and
 * only then writes the ledger; remove drops the cache first and never touches
 * `$DSH_HOME/skills`.
 *
 * Hiding a built-in source changes only the menu and the default source: the source stays
 * registered and fully usable by identity (installed skills keep upgrading).
 */
import { stat } from 'node:fs/promises';

import { marketError } from '../errors.js';
import {
  MAX_SOURCE_URL, addressOf, labelOf, sourceIdOf,
} from './git-address.js';
import { createGitSourceAdapter } from './git-adapter.js';
import { lsRemote } from './git-remote.js';
import { parseSourceText, jsonOwnerOf, jsonLabelOf, jsonSourceIdOf } from './json-address.js';
import { createJsonSourceAdapter } from './json-adapter.js';
import { createHostGuard } from './public-host.js';
import {
  BUILTIN_IDS, MAX_CUSTOM_SOURCES, normalizeSourceRecord, readSources, sourceFile, writeSources,
} from './store.js';

/** The one legal source id shape. */
const SOURCE_ID = /^src-[0-9a-f]{12}$/;

/**
 * Build one registry.
 * @param {{dshHome: string, builtinSources: Record<string, any>[], builtinScopes: Record<string, any>[],
 *   gitCache: Record<string, any>, jsonCache: Record<string, any>, jsonFetcher: Record<string, any>,
 *   run?: Function, assertPublicHost: (url: string) => Promise<void>, now?: () => number,
 *   lookup?: (host: string, settings?: object) => Promise<object|object[]>,
 *   logger?: {warn: Function}}} options - the home, the built-ins, the caches,
 *   the JSON fetcher and the host guard.
 * @returns {Record<string, any>} the registry.
 */
export function createSourceRegistry(options) {
  const dshHome = typeof options.dshHome === 'string' ? options.dshHome : '';
  const builtinSources = Array.isArray(options.builtinSources) ? options.builtinSources : [];
  const builtinScopes = Array.isArray(options.builtinScopes) ? options.builtinScopes : [];
  const gitCache = options.gitCache;
  const jsonCache = options.jsonCache;
  const jsonFetcher = options.jsonFetcher;
  const run = options.run;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  // The host guard is normally the shared instance from `index.js`; a direct caller that only
  // passes `lookup` still gets a working guard instead of an unchecked add chain.
  const assertPublicHost = typeof options.assertPublicHost === 'function'
    ? options.assertPublicHost
    : createHostGuard({ lookup: typeof options.lookup === 'function' ? options.lookup : undefined });
  const logger = options.logger ?? { warn: () => {} };
  let custom = [];
  let hiddenBuiltins = [];
  let loaded = false;
  let stamp = '';

  /**
   * Build the display descriptor of one record.
   * @param {any} record - the stored record.
   * @returns {Record<string, any>} the bootstrap descriptor.
   */
  function descriptorOf(record) {
    return {
      id: record.id,
      label: record.kind === 'json' ? jsonLabelOf(record.url) : labelOf(record),
      url: record.url,
      custom: true,
      hasCategories: false,
      packageKind: 'files',
    };
  }

  /**
   * Build the dialog row of one record.
   * @param {any} record - the stored record.
   * @returns {Record<string, any>} the row.
   */
  function rowOf(record) {
    return {
      id: record.id,
      kind: record.kind,
      url: record.url,
      ref: record.ref,
      subdir: record.subdir,
      owner: record.owner,
      label: record.kind === 'json' ? jsonLabelOf(record.url) : labelOf(record),
      address: record.kind === 'json' ? record.url : addressOf(record),
    };
  }

  /**
   * The file stamp used to notice external edits.
   * @returns {Promise<string>} `mtimeMs:size`, or `missing`.
   */
  async function stampOf() {
    try {
      const stats = await stat(sourceFile(dshHome));
      return `${stats.mtimeMs}:${stats.size}`;
    } catch {
      return 'missing';
    }
  }

  /**
   * Reload the ledger when it changed (or unconditionally with `force`).
   * @param {boolean} [force] - ignore the stamp.
   * @returns {Promise<void>} resolves when the registry is current.
   */
  async function reload(force = false) {
    const next = await stampOf();
    if (!force && loaded && next === stamp) return;
    const { sources, hiddenBuiltins: hidden } = await readSources(dshHome);
    const entries = [];
    for (const record of sources) {
      const adapter = record.kind === 'json'
        ? createJsonSourceAdapter({
          descriptor: { ...record, label: jsonLabelOf(record.url) },
          cache: jsonCache,
          fetcher: jsonFetcher,
          now,
        })
        : createGitSourceAdapter({
          descriptor: { ...record, label: labelOf(record) },
          cache: gitCache,
          now,
        });
      entries.push({
        record,
        adapter,
        scope: {
          id: record.id,
          labelKey: 'market.source.custom',
          label: record.kind === 'json' ? jsonLabelOf(record.url) : labelOf(record),
          sourceParam: null,
          adapterId: record.id,
          hasCategories: false,
        },
        descriptor: descriptorOf(record),
        row: rowOf(record),
      });
    }
    custom = entries;
    hiddenBuiltins = hidden;
    loaded = true;
    stamp = next;
  }

  /**
   * Look one source up (built-in or custom). Hiding a built-in never unregisters it.
   * @param {string} id - source id.
   * @returns {object|undefined} the adapter.
   */
  function sourceById(id) {
    const builtin = builtinSources.find((source) => source.id === id);
    if (builtin !== undefined) return builtin;
    return custom.find((entry) => entry.record.id === id)?.adapter;
  }

  /**
   * Look one scope up (built-in or custom). A hidden built-in stays a legal scope.
   * @param {string} id - scope id.
   * @returns {object|undefined} the scope.
   */
  function scopeById(id) {
    const builtin = builtinScopes.find((scope) => scope.id === id);
    if (builtin !== undefined) return builtin;
    return custom.find((entry) => entry.record.id === id)?.scope;
  }

  /**
   * The built-in sources with their hidden flag, in menu order.
   * @returns {{id: string, hidden: boolean}[]} the built-ins.
   */
  function builtins() {
    return BUILTIN_IDS.map((id) => ({ id, hidden: hiddenBuiltins.includes(id) }));
  }

  /**
   * The visible scopes: visible built-in sources first, then custom sources in add order.
   * @returns {object[]} the bootstrap descriptors.
   */
  function scopesFor() {
    return [
      .../** @type {any[]} */ (builtinScopes)
        .filter((scope) => !hiddenBuiltins.includes(scope.id))
        .map((scope) => ({
          id: scope.id,
          labelKey: scope.labelKey,
          hasCategories: true,
          packageKind: 'files',
        })),
      ...custom.map((entry) => entry.descriptor),
    ];
  }

  /**
   * The first visible scope: the default source of a request that names none.
   * @returns {string} the scope id, or `''` when nothing is visible.
   */
  function firstVisibleScopeId() {
    const visible = /** @type {any[]} */ (scopesFor());
    return visible.length > 0 && typeof visible[0]?.id === 'string' ? visible[0].id : '';
  }

  /**
   * The default source id: the first visible scope.
   * @returns {string} the scope id.
   */
  function defaultScopeId() {
    return firstVisibleScopeId();
  }

  /**
   * The custom sources, as the dialog lists them.
   * @returns {Promise<object[]>} the rows.
   */
  async function listCustom() {
    await reload();
    return custom.map((entry) => entry.row);
  }

  /**
   * The server-side limits the dialog reads.
   * @returns {{maxSources: number, maxUrl: number}} the limits.
   */
  function limits() {
    return { maxSources: MAX_CUSTOM_SOURCES, maxUrl: MAX_SOURCE_URL };
  }

  /**
   * Hide or show one built-in source. Refuses to hide the last visible source.
   * @param {string} id - built-in id (`skillhub` or `clawhub`).
   * @param {boolean} hidden - true to hide.
   * @returns {Promise<{id: string, hidden: boolean, builtins: {id: string, hidden: boolean}[]}>}
   *   the new state.
   * @throws {import('../errors.js').MarketError} E_BAD_QUERY / E_SOURCE_LAST_VISIBLE.
   */
  async function setHidden(id, hidden) {
    if (typeof id !== 'string' || !BUILTIN_IDS.includes(id)) {
      throw marketError('E_BAD_QUERY', 'id must be a built-in source id');
    }
    if (typeof hidden !== 'boolean') throw marketError('E_BAD_QUERY', 'hidden must be a boolean');
    const { sources, hiddenBuiltins: currentHidden } = await readSources(dshHome);
    const nextHidden = new Set(currentHidden);
    if (hidden) nextHidden.add(id);
    else nextHidden.delete(id);
    if (hidden) {
      const visibleBuiltins = BUILTIN_IDS.filter((entry) => !nextHidden.has(entry)).length;
      if (visibleBuiltins + sources.length < 1) {
        throw marketError('E_SOURCE_LAST_VISIBLE', 'at least one visible source must remain');
      }
    }
    try {
      await writeSources(dshHome, { sources, hiddenBuiltins: [...nextHidden] });
    } catch {
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
    }
    await reload(true);
    return { id, hidden, builtins: builtins() };
  }

  /**
   * Add one index source (Git or JSON): validate, check reachability, build the initial cache,
   * then write the ledger.
   * @param {unknown} text - the user input.
   * @returns {Promise<object>} the new row.
   */
  async function add(text) {
    const parsed = parseSourceText(text);
    if (parsed.kind === 'json') return addJson(parsed.spec);
    const spec = parsed.spec;
    const id = sourceIdOf(spec);
    const { sources, hiddenBuiltins: hidden } = await readSources(dshHome);
    if (sources.some((record) => record.id === id)) {
      throw marketError('E_SOURCE_DUPLICATE', `source ${id} is already added`);
    }
    if (sources.length >= MAX_CUSTOM_SOURCES) {
      throw marketError('E_SOURCE_LIMIT', `at most ${MAX_CUSTOM_SOURCES} index sources may be added`);
    }
    await assertPublicHost(spec.url);
    const remote = await lsRemote(run, { url: spec.url, ref: spec.ref });
    const sourceCache = gitCache.forSource(id);
    const index = await sourceCache.ensureFresh({ ...spec, owner: spec.owner }, {
      force: true,
      strict: true,
      head: remote.head,
      unreachableCode: 'E_SOURCE_UNREACHABLE',
    });
    if (!Array.isArray(index?.skills) || index.skills.length === 0) {
      await sourceCache.remove();
      throw marketError('E_SOURCE_EMPTY', 'the repository has no usable skills');
    }
    const record = normalizeSourceRecord({
      id,
      kind: 'git',
      url: spec.url,
      ref: spec.ref,
      subdir: spec.subdir,
      owner: spec.owner,
      addedAt: now(),
    });
    if (record === null) {
      await sourceCache.remove();
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not normalize the new index source');
    }
    try {
      await writeSources(dshHome, { sources: [...sources, record], hiddenBuiltins: hidden });
    } catch {
      await sourceCache.remove();
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
    }
    await reload(true);
    return rowOf(record);
  }

  /**
   * Add one JSON index source: probe, parse, cache, then write the ledger.
   * @param {{candidates: string[]}} spec - the parsed JSON spec.
   * @returns {Promise<object>} the new row.
   */
  async function addJson(spec) {
    const { sources, hiddenBuiltins: hidden } = await readSources(dshHome);
    // The fetcher validates https and the public host on every hop, so no separate pre-check
    // is needed here (its first hop covers the host before any bytes are requested).
    const probed = await jsonFetcher.probe(spec);
    const indexUrl = probed.indexUrl;
    const id = jsonSourceIdOf(indexUrl);
    if (id === '') throw marketError('E_SOURCE_SAVE_FAILED', 'could not derive the index source id');
    if (sources.some((record) => record.id === id)) {
      throw marketError('E_SOURCE_DUPLICATE', `source ${id} is already added`);
    }
    if (sources.length >= MAX_CUSTOM_SOURCES) {
      throw marketError('E_SOURCE_LIMIT', `at most ${MAX_CUSTOM_SOURCES} index sources may be added`);
    }
    const owner = jsonOwnerOf(indexUrl);
    const sourceCache = jsonCache.forSource(id);
    try {
      const snapshot = await sourceCache.ensureFresh(indexUrl, { force: true, strict: true, index: probed });
      if (!Array.isArray(snapshot?.skills) || snapshot.skills.length === 0) {
        throw marketError('E_SOURCE_INDEX_EMPTY', 'the index has no usable skill entries');
      }
    } catch (error) {
      await sourceCache.remove();
      throw error;
    }
    const record = normalizeSourceRecord({
      id,
      kind: 'json',
      url: indexUrl,
      ref: '',
      subdir: '',
      owner,
      addedAt: now(),
    });
    if (record === null) {
      await sourceCache.remove();
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not normalize the new index source');
    }
    try {
      await writeSources(dshHome, { sources: [...sources, record], hiddenBuiltins: hidden });
    } catch {
      await sourceCache.remove();
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
    }
    await reload(true);
    return rowOf(record);
  }

  /**
   * Remove one index source: drop its caches, then rewrite the ledger. Never touches skills.
   * @param {string} id - the source id.
   * @returns {Promise<{removed: string}>} the removed id.
   */
  async function remove(id) {
    const { sources, hiddenBuiltins: hidden } = await readSources(dshHome);
    if (!sources.some((record) => record.id === id)) {
      throw marketError('E_SOURCE_NOT_FOUND', `source ${id} is not configured`);
    }
    const visibleBuiltins = BUILTIN_IDS.filter((entry) => !hidden.includes(entry)).length;
    if (visibleBuiltins + (sources.length - 1) < 1) {
      throw marketError('E_SOURCE_LAST_VISIBLE', 'at least one visible source must remain');
    }
    await gitCache.forSource(id).remove();
    await jsonCache.forSource(id).remove();
    const next = sources.filter((record) => record.id !== id);
    try {
      await writeSources(dshHome, { sources: next, hiddenBuiltins: hidden });
    } catch {
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
    }
    await reload(true);
    return { removed: id };
  }

  /**
   * The public page of one upstream skill, delegated by source kind.
   * @param {unknown} upstream - the installed row's upstream identity.
   * @returns {Promise<string|null>} the URL, or null when the source is gone.
   */
  async function publicUrlOf(upstream) {
    if (upstream === null || typeof upstream !== 'object') return null;
    const record = /** @type {Record<string, unknown>} */ (upstream);
    const sourceId = typeof record.sourceId === 'string' ? record.sourceId : '';
    if (sourceId === '' || sourceId === 'skillhub' || sourceId === 'clawhub') {
      if (typeof record.ownerHandle !== 'string' || typeof record.slug !== 'string') return null;
      return `https://skillhub.cn/skills/${record.ownerHandle}/${record.slug}`;
    }
    if (!SOURCE_ID.test(sourceId)) return null;
    await reload();
    const entry = custom.find((item) => item.record.id === sourceId);
    if (entry === undefined) return null;
    try {
      return await entry.adapter.publicUrlOf(record);
    } catch (error) {
      logger.warn({ route: 'market/public-url', code: 'E_SOURCE_UNAVAILABLE', error });
      return null;
    }
  }

  return {
    reload,
    sourceById,
    scopeById,
    scopesFor,
    firstVisibleScopeId,
    defaultScopeId,
    builtins,
    setHidden,
    listCustom,
    limits,
    add,
    remove,
    publicUrlOf,
    dispose() {},
  };
}
