/**
 * The shared context every route domain receives: the resolved market assembly, the
 * catalogue reads, the write lock, the local face and the query helpers.
 *
 * The entry passes its `ROUTES` table in, so this module never imports
 * the entry; it imports only the wrapper and the core helpers, never a domain module.
 */
import { dirname, join } from 'node:path';

import { createRouteWrapper } from './wrapper.js';
import { identityKey, isWithin } from '../names.js';
import { buildRow, classifySkill, mergeCatalog, rankOf } from '../classify.js';
import { readLedger } from '../ledger.js';
import { readSkillCandidate, scanUserSkills } from '../scan.js';
import { snapshotRegistry } from '../registry.js';
import { withPluginIcons } from '../plugin-icon.js';
import { read as readProviderToggles } from '../provider-toggles.js';
import { createLocalSkills } from '../local/index.js';
import { marketError } from '../market/errors.js';
import { makeMarketDeps, scopeById } from '../market/sources/index.js';

/**
 * Build the route context for one host instance.
 * @param {{ctx: object, deps: object, ROUTES: object}} input -
 *   host context, resolved services, route table and write-face status lookup.
 * @returns {object} the shared route context.
 */
export function createRouteContext({ ctx, deps, ROUTES }) {
  const { dshHome, skillsRoot, version, registry, sessions } = deps;
  const logger = deps.logger ?? ctx?.logger ?? { warn: () => {} };
  const market = deps.market ?? makeMarketDeps({ dshHome, skillsRoot, logger });
  const { route } = createRouteWrapper({ logger });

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
 *   diagnostics: string[], disabled: Set<string>, ledger: {sources: string[]},
 *   providerToggles: {readable: boolean, disabled: number}}>} one catalogue pass.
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
      ledger: { sources: ledger.sources },
      providerToggles: { readable: toggles.diagnostics.length === 0, disabled: toggles.disabled.length },
    };
  };

  /**
   * Resolve one skill row by name for the detail route, without scanning the whole root.
   *
   * The registry snapshot is cheap (no disk scan). A registry row with rank below 400 wins
   * exactly as in the merge pass; otherwise the skill directory named after the skill is
   * read directly through the scanner's candidate reader, and the registry remains the
   * fallback for high-rank rows such as bundled skills.
   * @param {string} name - validated skill name.
   * @returns {Promise<object|undefined>} the row, or undefined when nothing answers that name.
   */
  const rowByName = async (name) => {
    const cwd = panelCwd(undefined);
    const [view, ledger, toggles] = await Promise.all([
      snapshotRegistry(registry, cwd),
      readLedger(dshHome, skillsRoot),
      readProviderToggles(dshHome),
    ]);
    const providerDisabled = new Set(toggles.disabled.map((entry) => identityKey(entry.provider, entry.name)));
    let winner;
    for (const summary of view.summaries) {
      if (summary.name !== name) continue;
      if (winner === undefined || summary.rank < winner.rank) winner = summary;
    }
    const rowFromRegistry = (summary) => {
      const rank = typeof summary.rank === 'number' ? summary.rank : rankOf('bundled');
      const provider = typeof summary.provider === 'string' ? summary.provider : '';
      const classification = classifySkill({
        provider,
        rank,
        symlink: false,
        ledgerHit: ledger.entries.has(name),
        metaSource: false,
        metaRelease: false,
        dirName: '',
        declaredName: name,
      });
      if (classification.partition === 'excluded') return undefined;
      return buildRow({
        name,
        winner: { name, rank, provider, origin: 'registry', summary },
        scan: undefined,
        summary,
        classification,
        skillsRoot,
        providerDisabled,
      });
    };
    if (winner !== undefined && winner.rank < 400) return rowFromRegistry(winner);

    const dir = join(skillsRoot, name);
    if (isWithin(skillsRoot, dir) && dirname(dir) === skillsRoot) {
      const candidate = await readSkillCandidate(skillsRoot, name);
      // The list row's name is the frontmatter declared name, while the directory name may
      // differ (market installs use `<handle>--<slug>`). Only use the direct read when the
      // directory named after the request really declares that name.
      if (candidate !== undefined && candidate.declaredName === name) {
        const rank = rankOf('user-dsh');
        const classification = classifySkill({
          provider: 'filesystem',
          rank,
          symlink: candidate.symlink === true,
          ledgerHit: ledger.entries.has(name) || ledger.entries.has(candidate.dirName),
          metaSource: candidate.metaSource === true,
          metaRelease: candidate.metaRelease === true,
          dirName: candidate.dirName,
          declaredName: candidate.declaredName,
        });
        if (classification.partition !== 'excluded') {
          return buildRow({
            name,
            winner: { name, rank, provider: 'filesystem', origin: 'scan', scan: candidate },
            scan: candidate,
            summary: undefined,
            classification,
            skillsRoot,
            providerDisabled,
          });
        }
      }
    }
    // Slow path: the full merge pass, so a declared name whose directory is named
    // differently resolves exactly as the list does, and a directory name that is not a
    // list row stays 404.
    const { catalog } = await collect(cwd, { icons: false });
    const row = findRow(catalog, name);
    if (row !== undefined) return row;
    return winner === undefined ? undefined : rowFromRegistry(winner);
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
    if (source === undefined) {
      // A deterministic custom source id that is no longer registered is a removed source,
      // not a malformed query: the browser shows "this index source has been removed".
      if (typeof id === 'string' && /^src-[0-9a-f]{12}$/.test(id)) {
        throw marketError('E_SOURCE_GONE', `index source ${id} has been removed`);
      }
      throw marketError('E_BAD_QUERY', `unknown source: ${id}`);
    }
    return source;
  };

  /**
   * Resolve one scope to the adapter that answers it.
   * @param {string} id - scope id, already whitelisted by `parseListQuery`.
   * @returns {{scope: object, source: object}} the scope and its adapter.
   * @throws {import('../market/errors.js').MarketError} with code E_BAD_QUERY when unknown.
   */
  const requireScope = (id) => {
    const scope = typeof market.scopeById === 'function' ? market.scopeById(id) : scopeById(id);
    if (scope === undefined) throw marketError('E_BAD_QUERY', `unknown source: ${id}`);
    return { scope, source: requireSource(scope.adapterId) };
  };

  return {
    ctx,
    deps,
    ROUTES,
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
    rowByName,
    countOf,
    queryCwd,
    queryOf,
    requireSource,
    requireScope,
    route,
  };
}
