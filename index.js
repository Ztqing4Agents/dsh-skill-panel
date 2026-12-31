/**
 * dsh-skill-panel - Host half.
 *
 * Serves the skill center data plane under /api/dsh-skill-panel/*: one read
 * route that merges a fresh scan of $DSH_HOME/skills with the skill registry and
 * the install ledgers, one write route that rewrites the `disable-model-invocation`
 * field of a local SKILL.md byte for byte, one write route for the panel-owned
 * provider toggle store, one health route, and the nine market routes (eight catalogue
 * routes - bootstrap, list, detail, installed map, install, versions, update and batched
 * icons - that talk to the one upstream (the SkillHub mirror) through
 * lib/market/upstream.js, plus index-source management on market/sources, mounted as one
 * prefix route that dispatches GET/POST/DELETE by method). Two write routes serve the
 * installed tab: one copies a local directory into the skills root, one deletes a skill
 * directory and its ledger record.
 *
 * The browser half (./client) renders the sidebar entry and the global page; the
 * two halves meet only at the JSON envelope below.
 */
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { makeRoutes } from './lib/routes.js';
import { runGit } from './lib/local/git.js';
import { makeMarketDeps } from './lib/market/sources/index.js';

const require = createRequire(import.meta.url);
const pkg = require('./package.json');

/** Stable cordis plugin name; also the sidebar panel id. */
export const name = 'dsh-skill-panel';

/** Services that must be up before the route table can mount. */
export const inject = ['webServer', 'skills', 'sessions'];

/**
 * Guard against a second host apply on the same context while the first is still
 * mounted: re-registering an exact route throws and would take the boot down with it.
 * Keyed by context, so two host contexts in one process can each mount; the effect
 * cleanup below removes the context, so a disposed plugin can be applied again.
 */
const appliedContexts = new WeakSet();

/**
 * Resolve the DSH home directory: explicit config, then $DSH_HOME, then ~/.dsh.
 * @param {object|undefined} config - plugin config.
 * @returns {string} absolute DSH home path.
 */
function resolveDshHome(config) {
  const configured = typeof config?.dshHome === 'string' ? config.dshHome.trim() : '';
  if (configured !== '') return configured;
  const fromEnv = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
  if (fromEnv !== '') return fromEnv;
  return join(homedir(), '.dsh');
}

/**
 * Mount the skill center routes.
 * @param {object} ctx - host plugin context carrying webServer/skills/sessions.
 * @param {object} [config] - plugin config: {dshHome?, skillsRoot?}.
 */
export function apply(ctx, config) {
  if (appliedContexts.has(ctx)) return;
  appliedContexts.add(ctx);
  const dshHome = resolveDshHome(config);
  const configuredRoot = typeof config?.skillsRoot === 'string' ? config.skillsRoot.trim() : '';
  const skillsRoot = configuredRoot !== '' ? configuredRoot : join(dshHome, 'skills');
  const logger = { warn: (entry) => ctx.logger.warn(entry) };
  // The safe git environment lives in lib/local/git.js; the market half receives it as an
  // injected runner instead of importing the local face (the dependency direction gate).
  const market = makeMarketDeps({ dshHome, skillsRoot, logger, git: { run: runGit } });
  const routes = makeRoutes(ctx, {
    dshHome,
    skillsRoot,
    version: pkg.version,
    registry: ctx.skills,
    sessions: ctx.sessions,
    logger,
    market,
    // The installed tab's add/remove writes queue on the installer's own lock table:
    // a directory being replaced by an update and one being deleted are the same write.
    withWriteLock: (key, run) => market.installer.withWriteLock(key, run),
  });
  ctx.effect(() => {
    const disposers = routes.map((route) => ctx.webServer.register(route));
    return () => {
      // Reset even when a disposer throws: the routes are gone either way, and the
      // host must be able to apply the plugin again in this process.
      try {
        for (const dispose of disposers) dispose();
        market.dispose();
      } finally {
        appliedContexts.delete(ctx);
      }
    };
  }, 'dsh-skill-panel: routes');
}
