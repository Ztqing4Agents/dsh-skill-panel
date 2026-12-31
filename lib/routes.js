/**
 * The fifteen exact routes plus one prefix route: seven for the installed tab (the fifth
 * reads one skill's own SKILL.md and file list for the detail view, the last two add a
 * skill from a directory or a GitHub link and delete a skill directory with its ledger
 * record) and nine for the market tab (eight catalogue routes - bootstrap, list, detail,
 * installed, install, versions, update and icons, see docs/contracts/backend-api.md 3.7.1
 * - plus market/sources, one prefix route that dispatches GET/POST/DELETE by method).
 *
 * Every route shares one guard: loopback fence first, method second. A write route
 * never trusts the path it is handed - it re-scans, resolves the skill by name, and
 * only writes when the freshly resolved path is byte-identical to the submitted one.
 * That is what turns "the panel showed this skill" into a checkable precondition.
 * Each route also declares `auth: 'anonymous'`; the note above the table says why that
 * is the old behaviour written down, not a relaxation (docs/contracts/backend-api.md 3.3).
 *
 * The market routes are a network face, so they share the guard and the envelope but
 * not the collector: a market timeout must never make the installed tab slow.
 *
 * The table is assembled from lib/routes/: `wrapper.js` owns the guard, the failure
 * policy and the log line, `context.js` owns the resolved host state, and the three
 * domain modules (`skills.js`, `market.js`, `local.js`) own their handlers. This entry
 * keeps the public constants and the one assembly point; the order is fixed as
 * installed (5) -> market (9) -> local (2).
 */
import { createRouteContext } from './routes/context.js';
import { createLocalRoutes } from './routes/local.js';
import { createMarketRoutes } from './routes/market.js';
import { createSkillsRoutes } from './routes/skills.js';
import { WRITE_STATUS } from './shared/errors.js';

export { WRITE_STATUS };

/** The route paths, with the leading slash the host server expects. */
export const ROUTES = {
  list: '/api/dsh-skill-panel/list',
  toggle: '/api/dsh-skill-panel/toggle',
  providerToggle: '/api/dsh-skill-panel/provider-toggle',
  health: '/api/dsh-skill-panel/health',
  detail: '/api/dsh-skill-panel/detail',
  marketBootstrap: '/api/dsh-skill-panel/market/bootstrap',
  marketList: '/api/dsh-skill-panel/market/list',
  marketDetail: '/api/dsh-skill-panel/market/detail',
  marketInstalled: '/api/dsh-skill-panel/market/installed',
  marketInstall: '/api/dsh-skill-panel/market/install',
  marketVersions: '/api/dsh-skill-panel/market/versions',
  marketUpdate: '/api/dsh-skill-panel/market/update',
  marketIcons: '/api/dsh-skill-panel/market/icons',
  marketSources: '/api/dsh-skill-panel/market/sources',
  add: '/api/dsh-skill-panel/add',
  remove: '/api/dsh-skill-panel/remove',
};

/**
 * Build the route table.
 * @param {object} ctx - host plugin context; only used for optional lookups.
 * @param {{dshHome: string, skillsRoot: string, version: string, registry: object,
 *   sessions: object, logger: {warn: Function}, market?: object,
 *   withWriteLock?: (key: string, run: Function) => Promise<unknown>}} deps - resolved host services.
 *   `market` is optional: when absent, `makeMarketDeps` assembles one over the real
 *   upstream client, and a test can pass its own object with a fake `io`.
 *   `withWriteLock` is the installer's write mutex; omitted, it is taken from `market`.
 * @returns {{kind: string, path: string, handler: Function}[]} routes for ctx.webServer.register.
 */
export function makeRoutes(ctx, deps) {
  const context = createRouteContext({ ctx, deps, ROUTES });
  return [
    ...createSkillsRoutes(context),
    ...createMarketRoutes(context),
    ...createLocalRoutes(context),
  ];
}

/**
 * HTTP status for a route error code: the table above, and 500 for anything it does not carry.
 * @param {string} code - `E_*` constant.
 * @returns {number} the status to send.
 */
export function statusOf(code) {
  return Object.hasOwn(WRITE_STATUS, code) ? WRITE_STATUS[code] : 500;
}
