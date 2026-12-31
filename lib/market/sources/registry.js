/**
 * The runtime source registry: the built-in adapters plus every Git index source the user
 * added in `sources.json`.
 *
 * `reload()` reads the ledger only when the file's stamp changed, so a route can call it
 * on every request without paying for I/O. The add and remove orchestrations run under
 * the route's write lock: add validates, checks reachability, builds the initial cache and
 * only then writes the ledger; remove drops the cache first and never touches
 * `$DSH_HOME/skills`.
 */
import { stat } from 'node:fs/promises';
import { lookup as dnsLookup } from 'node:dns/promises';

import { marketError } from '../errors.js';
import {
  MAX_SOURCE_URL, addressOf, isPrivateAddress, isPrivateHostLiteral, labelOf, parseSourceInput,
  sourceIdOf,
} from './git-address.js';
import { createGitSourceAdapter } from './git-adapter.js';
import { lsRemote } from './git-remote.js';
import {
  MAX_CUSTOM_SOURCES, normalizeSourceRecord, readSources, sourceFile, writeSources,
} from './store.js';

/** The one legal source id shape. */
const SOURCE_ID = /^src-[0-9a-f]{12}$/;

/**
 * Build one registry.
 * @param {{dshHome: string, builtinSources: Record<string, any>[], builtinScopes: Record<string, any>[],
 *   gitCache: Record<string, any>, run: Function, lookup?: Function, now?: () => number,
 *   logger?: {warn: Function}}} options - the home, the built-ins, the cache, the git runner
 *   and the DNS lookup.
 * @returns {Record<string, any>} the registry.
 */
export function createSourceRegistry(options) {
  const dshHome = typeof options.dshHome === 'string' ? options.dshHome : '';
  const builtinSources = Array.isArray(options.builtinSources) ? options.builtinSources : [];
  const builtinScopes = Array.isArray(options.builtinScopes) ? options.builtinScopes : [];
  const gitCache = options.gitCache;
  const run = options.run;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const lookup = typeof options.lookup === 'function'
    ? options.lookup
    : (host, settings) => dnsLookup(host, settings);
  const logger = options.logger ?? { warn: () => {} };
  let custom = [];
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
      label: labelOf(record),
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
      url: record.url,
      ref: record.ref,
      subdir: record.subdir,
      owner: record.owner,
      label: labelOf(record),
      address: addressOf(record),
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
    const { sources } = await readSources(dshHome);
    const entries = [];
    for (const record of sources) {
      const adapter = createGitSourceAdapter({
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
          label: labelOf(record),
          sourceParam: null,
          adapterId: record.id,
          hasCategories: false,
        },
        descriptor: descriptorOf(record),
        row: rowOf(record),
      });
    }
    custom = entries;
    loaded = true;
    stamp = next;
  }

  /**
   * Look one source up (built-in or custom).
   * @param {string} id - source id.
   * @returns {object|undefined} the adapter.
   */
  function sourceById(id) {
    const builtin = builtinSources.find((source) => source.id === id);
    if (builtin !== undefined) return builtin;
    return custom.find((entry) => entry.record.id === id)?.adapter;
  }

  /**
   * Look one scope up (built-in or custom).
   * @param {string} id - scope id.
   * @returns {object|undefined} the scope.
   */
  function scopeById(id) {
    const builtin = builtinScopes.find((scope) => scope.id === id);
    if (builtin !== undefined) return builtin;
    return custom.find((entry) => entry.record.id === id)?.scope;
  }

  /**
   * Describe every scope: the built-in three first, then custom sources in add order.
   * @returns {object[]} the bootstrap descriptors.
   */
  function scopesFor() {
    return [
      ...builtinScopes.map((scope) => ({
        id: scope.id,
        labelKey: scope.labelKey,
        hasCategories: true,
        packageKind: 'files',
      })),
      ...custom.map((entry) => entry.descriptor),
    ];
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
   * Refuse a host that resolves to a private or loopback address.
   * @param {string} url - normalized repository URL.
   * @returns {Promise<void>} resolves when the host is public.
   */
  async function assertPublicHost(url) {
    const host = new URL(url).hostname.toLowerCase();
    if (isPrivateHostLiteral(host)) {
      throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
    }
    // IP literals were already judged above; a hostname gets one DNS lookup.
    if (/^[\d.]+$/.test(host) || host.includes(':')) return;
    let addresses;
    try {
      addresses = await lookup(host, { all: true });
    } catch {
      throw marketError('E_SOURCE_UNREACHABLE', 'the source host could not be resolved');
    }
    const list = Array.isArray(addresses) ? addresses : [addresses];
    if (list.length === 0) throw marketError('E_SOURCE_UNREACHABLE', 'the source host could not be resolved');
    if (list.some((entry) => isPrivateAddress(entry?.address))) {
      throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
    }
  }

  /**
   * Add one index source: validate, check reachability, build the initial cache, then write.
   * @param {unknown} text - the user input.
   * @returns {Promise<object>} the new row.
   */
  async function add(text) {
    const spec = parseSourceInput(text);
    const id = sourceIdOf(spec);
    const { sources } = await readSources(dshHome);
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
      await writeSources(dshHome, [...sources, record]);
    } catch {
      await sourceCache.remove();
      throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
    }
    await reload(true);
    return rowOf(record);
  }

  /**
   * Remove one index source: drop its cache, then rewrite the ledger. Never touches skills.
   * @param {string} id - the source id.
   * @returns {Promise<{removed: string}>} the removed id.
   */
  async function remove(id) {
    const { sources } = await readSources(dshHome);
    if (!sources.some((record) => record.id === id)) {
      throw marketError('E_SOURCE_NOT_FOUND', `source ${id} is not configured`);
    }
    await gitCache.forSource(id).remove();
    const next = sources.filter((record) => record.id !== id);
    try {
      await writeSources(dshHome, next);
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
    listCustom,
    limits,
    add,
    remove,
    publicUrlOf,
    dispose() {},
  };
}
