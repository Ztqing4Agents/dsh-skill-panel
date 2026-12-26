// @ts-nocheck
/**
 * The shared context every route domain receives: the resolved market assembly, the
 * catalogue reads, the write lock, the local face and the query helpers.
 *
 * The entry passes its `ROUTES` table and `statusOf` lookup in, so this module never imports
 * the entry; it imports only the wrapper and the core helpers, never a domain module.
 */
import { createRouteWrapper } from './wrapper.js';
import { identityKey } from '../names.js';
import { mergeCatalog } from '../classify.js';
import { readLedger } from '../ledger.js';
import { scanUserSkills } from '../scan.js';
import { snapshotRegistry } from '../registry.js';
import { withPluginIcons } from '../plugin-icon.js';
import { read as readProviderToggles } from '../provider-toggles.js';
import { createLocalSkills } from '../local/index.js';
import { marketError } from '../market/errors.js';
import { makeMarketDeps, scopeById } from '../market/sources/index.js';

/**
 * Build the route context for one host instance.
 * @param {{ctx: object, deps: object, ROUTES: object, statusOf: Function}} input -
 *   host context, resolved services, route table and write-face status lookup.
 * @returns {object} the shared route context.
 */
export function createRouteContext({ ctx, deps, ROUTES, statusOf }) {
  const { dshHome, skillsRoot, version, registry, sessions } = deps;
  const logger = deps.logger ?? ctx?.logger ?? { warn: () => {} };
  const market = deps.market ?? makeMarketDeps({ dshHome, skillsRoot, logger });
  const { route } = createRouteWrapper({ logger, statusOf });

  /**
   * The workspace the panel is showing: an explicit override, then the first active
   * session's cwd, then the process cwd.
   * @param {string|undefined} override - `?cwd=` value.
   * @returns {string} absolute directory.
   */
  const panelCwd = (override) => {
    if (typeof override === 'string' && override.trim() !== '') return override.trim();
    try {
      const list = typeof sessions?.list === 'function' ? sessions.list() : [];
      for (const session of list) {
        const cwd = session?.header?.cwd;
        if (typeof cwd === 'string' && cwd !== '') return cwd;
      }
    } catch {
      // A registry that cannot answer leaves the process cwd in charge.
    }
    return process.cwd();
  };

  /**
   * Collect every fact the panel needs, from scratch.
   * @param {string} cwd - workspace directory.
   * @param {{icons?: boolean}} [options] - `icons: false` skips plugin artwork.
   * @returns {Promise<{catalog: object, registry: object[], complete: boolean,
   *   diagnostics: string[], disabled: Set<string>}>} one catalogue pass.
   */
  const collect = async (cwd, options = {}) => {
    const icons = options.icons !== false;
    const [scanned, ledger, view, toggles] = await Promise.all([
      scanUserSkills(skillsRoot),
      readLedger(dshHome, skillsRoot),
      snapshotRegistry(registry, cwd),
      readProviderToggles(dshHome),
    ]);
    const providerDisabled = new Set(toggles.disabled.map((entry) => identityKey(entry.provider, entry.name)));
    const merged = mergeCatalog({
      scanned,
      registry: view.summaries,
      ledger,
      providerDisabled,
      skillsRoot,
      diagnostics: view.diagnostics,
    });
    const catalog = icons ? await withPluginIcons(merged) : merged;
    return {
      catalog,
      registry: view.summaries,
      complete: view.complete,
      diagnostics: [...new Set([
        ...catalog.diagnostics,
        ...ledger.diagnostics,
        ...view.diagnostics,
        ...toggles.diagnostics,
      ])],
      disabled: providerDisabled,
    };
  };

  /**
   * Re-derive the catalogue for a write: the flattened rows plus the registry summary.
   * @returns {Promise<{rows: object[], registry: object[]}>} the fresh pass.
   */
  const rescan = async () => {
    const { catalog, registry: summaries } = await collect(panelCwd(undefined), { icons: false });
    return { rows: catalog.groups.flatMap((group) => group.skills), registry: summaries };
  };

  /**
   * The write lock every local write takes.
   * @type {(key: string, run: Function) => Promise<unknown>}
   */
  const withWriteLock = typeof deps.withWriteLock === 'function'
    ? deps.withWriteLock
    : (key, run) => {
      const lock = market.installer?.withWriteLock;
      return typeof lock === 'function' ? lock.call(market.installer, key, run) : run();
    };

  const localSkills = createLocalSkills({
    skillsRoot,
    dshHome,
    store: market.store,
    withWriteLock,
    rescan,
  });

  /**
   * Find the row the panel would be showing for one skill name.
   * @param {object} catalog - one merge pass.
   * @param {string} name - skill name.
   * @returns {object|undefined} the row, when the catalogue still lists it.
   */
  const findRow = (catalog, name) => catalog.groups
    .flatMap((group) => group.skills)
    .find((row) => row.name === name);

  /**
   * Count what the payload reports.
   * @param {{key: string, skills: object[]}[]} groups - the three partitions.
   * @param {number} excluded - rows left out of the partitions.
   * @returns {{total: number, disabled: number, excluded: number}} counts.
   */
  const countOf = (groups, excluded) => {
    let total = 0;
    let disabled = 0;
    for (const group of groups) {
      total += group.skills.length;
      disabled += group.skills.filter((row) => row.enabled === false).length;
    }
    return { total, disabled, excluded };
  };

  /**
   * Read the `cwd` query parameter.
   * @param {object} request - node HTTP request.
   * @returns {string|undefined} the parameter, when present.
   */
  const queryCwd = (request) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const value = url.searchParams.get('cwd');
      return value === null ? undefined : value;
    } catch {
      return undefined;
    }
  };

  /**
   * Read the query string of one market request.
   * @param {object} request - node HTTP request.
   * @returns {URLSearchParams} the parameters; empty when the URL is unparsable.
   */
  const queryOf = (request) => {
    try {
      return new URL(request.url ?? '/', 'http://localhost').searchParams;
    } catch {
      return new URLSearchParams();
    }
  };

  /**
   * Resolve one registered source.
   * @param {string} id - source id.
   * @returns {object} the adapter.
   * @throws {import('../market/errors.js').MarketError} with code E_BAD_QUERY when unknown.
   */
  const requireSource = (id) => {
    const source = market.sourceById(id);
    if (source === undefined) throw marketError('E_BAD_QUERY', `unknown source: ${id}`);
    return source;
  };

  /**
   * Resolve one scope to the adapter that answers it.
   * @param {string} id - scope id, already whitelisted by `parseListQuery`.
   * @returns {{scope: object, source: object}} the scope and its adapter.
   * @throws {import('../market/errors.js').MarketError} with code E_BAD_QUERY when unknown.
   */
  const requireScope = (id) => {
    const scope = scopeById(id);
    if (scope === undefined) throw marketError('E_BAD_QUERY', `unknown source: ${id}`);
    return { scope, source: requireSource(scope.adapterId) };
  };

  return {
    ctx,
    deps,
    ROUTES,
    statusOf,
    logger,
    market,
    dshHome,
    skillsRoot,
    version,
    registry,
    sessions,
    panelCwd,
    collect,
    rescan,
    withWriteLock,
    localSkills,
    findRow,
    countOf,
    queryCwd,
    queryOf,
    requireSource,
    requireScope,
    route,
  };
}
