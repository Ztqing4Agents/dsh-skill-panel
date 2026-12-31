/**
 * The installed-tab routes: list, toggle, provider-toggle, health and detail.
 *
 * Every route goes through the injected `route()` wrapper; this module never imports the
 * entry, the context or a sibling domain.
 */
import { ok, writeJson } from '../http.js';
import { isAbsoluteSkillFile, isSkillName, isWithin } from '../names.js';
import { readSkillContent } from '../scan.js';
import { writeDisableFlag } from '../write-skill.js';
import { setEnabled as setProviderEnabled } from '../provider-toggles.js';
import { routeError } from '../shared/errors.js';
import { writeLockKeyOf } from '../market/skill-dir.js';
import { publicUrlOf } from '../market/sources/index.js';

/** Provider ids are opaque, but bounded and printable. */
const PROVIDER_ID = /^[\x20-\x7e]{0,64}$/;

/** The fixed lock key shared by every provider-toggle write. */
export const PROVIDER_TOGGLES_LOCK_KEY = '__provider_toggles__';

/**
 * Build the five installed-tab routes.
 * @param {Record<string, any>} context - the shared route context.
 * @returns {object[]} the routes, in registration order.
 */
export function createSkillsRoutes(context) {
  const {
    route, ROUTES, panelCwd, collect, findRow, countOf, queryCwd, queryOf,
    skillsRoot, dshHome, version, withWriteLock, rowByName, market,
  } = context;
  return [
    route({
      name: 'list',
      path: ROUTES.list,
      method: 'GET',
      run: async (request, response) => {
        const cwd = panelCwd(queryCwd(request));
        const { catalog, complete, diagnostics } = await collect(cwd);
        writeJson(response, 200, ok({
          groups: catalog.groups,
          counts: countOf(catalog.groups, catalog.excluded),
          complete,
          diagnostics,
          cwd,
        }));
      },
    }),

    route({
      name: 'toggle',
      path: ROUTES.toggle,
      method: 'POST',
      mutating: true,
      parseBody: true,
      run: async (request, response, body) => {
        const { name, path, enabled } = body;
        if (!isSkillName(name)) {
          throw routeError('E_BAD_NAME', 'name must be kebab-case', null, 400);
        }
        if (!isAbsoluteSkillFile(path)) {
          throw routeError('E_BAD_PATH', 'path must be an absolute SKILL.md path', null, 400);
        }
        if (typeof enabled !== 'boolean') {
          throw routeError('E_BAD_REQUEST', 'enabled must be a boolean');
        }
        const result = await withWriteLock(writeLockKeyOf(name), async () => {
          const { catalog } = await collect(panelCwd(undefined), { icons: false });
          const row = findRow(catalog, name);
          if (row === undefined) {
            throw routeError('E_NOT_FOUND', `no skill named ${name}`, null, 404);
          }
          if (row.symlink === true) {
            throw routeError('E_SYMLINK_READONLY', 'symlinked skills are read-only');
          }
          if (row.path === null || typeof row.path !== 'string') {
            throw routeError('E_NOT_WRITABLE', 'skill has no writable file');
          }
          if (row.path !== path) {
            throw routeError('E_STALE_PATH', 'skill file moved since the panel loaded');
          }
          if (!isWithin(skillsRoot, row.path)) {
            throw routeError('E_NOT_WRITABLE', 'skill file is outside the skills root');
          }
          const written = await writeDisableFlag(row.path, !enabled);
          return {
            name,
            enabled,
            modelInvocable: enabled,
            path: written.path,
          };
        });
        writeJson(response, 200, ok(result));
      },
    }),

    route({
      name: 'provider-toggle',
      path: ROUTES.providerToggle,
      method: 'POST',
      mutating: true,
      parseBody: true,
      run: async (request, response, body) => {
        const { provider, name, enabled } = body;
        if (!isSkillName(name)) {
          throw routeError('E_BAD_NAME', 'name must be kebab-case', null, 400);
        }
        if (typeof provider !== 'string' || !PROVIDER_ID.test(provider)) {
          throw routeError('E_BAD_REQUEST', 'provider must be a printable string of at most 64 characters');
        }
        if (typeof enabled !== 'boolean') {
          throw routeError('E_BAD_REQUEST', 'enabled must be a boolean');
        }
        const result = await withWriteLock(PROVIDER_TOGGLES_LOCK_KEY, async () => {
          const { catalog } = await collect(panelCwd(undefined), { icons: false });
          const row = findRow(catalog, name);
          const switchable = row !== undefined
            && row.partition === 'builtin'
            && row.readonlyReason === 'provider-store'
            && (row.provider ?? '') === provider;
          if (!switchable) {
            throw routeError('E_NOT_FOUND', `no built-in skill ${provider}#${name}`, null, 404);
          }
          await setProviderEnabled(dshHome, { provider, name }, enabled);
          return { provider, name, disabled: !enabled };
        });
        writeJson(response, 200, ok(result));
      },
    }),

    route({
      name: 'health',
      path: ROUTES.health,
      method: 'GET',
      run: async (request, response) => {
        const cwd = panelCwd(queryCwd(request));
        const pass = await collect(cwd, { icons: false });
        writeJson(response, 200, ok({
          ok: true,
          version,
          dshHome,
          skillsRoot,
          counts: countOf(pass.catalog.groups, pass.catalog.excluded),
          ledger: { sources: pass.ledger.sources },
          providerToggles: pass.providerToggles,
          complete: pass.complete,
        }));
      },
    }),

    route({
      name: 'detail',
      path: ROUTES.detail,
      method: 'GET',
      run: async (request, response) => {
        // One parameter, and only one: the caller names a skill, never a path. The file that
        // gets read is the one this pass resolved by name, so a request cannot point the
        // route at an arbitrary file.
        const name = queryOf(request).get('name');
        if (!isSkillName(name)) {
          throw routeError('E_BAD_NAME', 'name must be kebab-case', null, 400);
        }
        const row = await rowByName(name);
        if (row === undefined) {
          throw routeError('E_NOT_FOUND', `no skill named ${name}`, null, 404);
        }
        // A row with no file (a registry-provided skill) answers an empty body and no file
        // list - that is the honest answer, not a failure: the panel says so in words.
        // The public skill page travels with the answer: the browser half never builds an
        // upstream URL (AGENTS.md 13), so the host hands it over ready to put in an href.
        // The source owns its public URL: the built-in sources answer the SkillHub page,
        // a Git source answers its directory inside the repository, a removed one null.
        const repoUrl = typeof market?.publicUrlOf === 'function'
          ? await market.publicUrlOf(row.upstream)
          : publicUrlOf(row.upstream);
        writeJson(response, 200, ok({ ...await readSkillContent(row), repoUrl }));
      },
    }),
  ];
}
