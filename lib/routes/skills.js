// @ts-nocheck
/**
 * The installed-tab routes: list, toggle, provider-toggle, health and detail.
 *
 * Every route goes through the injected `route()` wrapper; this module never imports the
 * entry, the context or a sibling domain.
 */
import { MAX_BODY_BYTES, fail, ok, readJsonBody, writeJson } from '../http.js';
import { identityKey, isAbsoluteSkillFile, isSkillName, isWithin } from '../names.js';
import { mergeCatalog } from '../classify.js';
import { readLedger } from '../ledger.js';
import { readSkillContent, scanUserSkills } from '../scan.js';
import { snapshotRegistry } from '../registry.js';
import { writeDisableFlag } from '../write-skill.js';
import { read as readProviderToggles, setEnabled as setProviderEnabled } from '../provider-toggles.js';

/** Provider ids are opaque, but bounded and printable. */
const PROVIDER_ID = /^[\x20-\x7e]{0,64}$/;

/**
 * The public page of one skill, for the detail view's "open repository" link.
 *
 * Both source ids resolve here: the skillhub image carries the ClawHub catalogue, so the
 * same path shape is correct for either. Nothing upstream this is used to *call* anything -
 * it is a string the user clicks, which is why it may live in the host half.
 * @param {object} row - the catalog row that was opened.
 * @returns {string|null} the page URL, or null when the skill has no upstream identity.
 */
const repoUrlOf = (row) => {
  const up = row?.upstream ?? null;
  // The public page lives under the namespace *handle*, never under the stable id: the site's
  // own route is `/skills/<handle>/<slug>`.
  if (up === null || typeof up.ownerHandle !== 'string' || typeof up.slug !== 'string') return null;
  return `https://skillhub.cn/skills/${up.ownerHandle}/${up.slug}`;
};

/**
 * Build the five installed-tab routes.
 * @param {object} context - the shared route context.
 * @returns {object[]} the routes, in registration order.
 */
export function createSkillsRoutes(context) {
  const {
    route, ROUTES, statusOf, panelCwd, collect, findRow, countOf, queryCwd, queryOf,
    skillsRoot, dshHome, version, registry,
  } = context;
  return [
    route({
      name: 'list',
      path: ROUTES.list,
      method: 'GET',
      kind: 'internal',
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
      kind: 'write',
      run: async (request, response) => {
        let body;
        try {
          body = await readJsonBody(request, { maxBytes: MAX_BODY_BYTES, objectOnly: true });
        } catch (error) {
          writeJson(response, 400, fail('E_BAD_REQUEST', error instanceof Error ? error.message : 'invalid body'));
          return;
        }
        if (body === null) {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'body must be a JSON object'));
          return;
        }
        const { name, path, enabled } = body;
        if (!isSkillName(name)) {
          writeJson(response, 400, fail('E_BAD_NAME', 'name must be kebab-case'));
          return;
        }
        if (!isAbsoluteSkillFile(path)) {
          writeJson(response, 400, fail('E_BAD_PATH', 'path must be an absolute SKILL.md path'));
          return;
        }
        if (typeof enabled !== 'boolean') {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'enabled must be a boolean'));
          return;
        }
        const { catalog } = await collect(panelCwd(undefined), { icons: false });
        const row = findRow(catalog, name);
        if (row === undefined) {
          writeJson(response, 404, fail('E_NOT_FOUND', `no skill named ${name}`));
          return;
        }
        if (row.symlink === true) {
          writeJson(response, statusOf('E_SYMLINK_READONLY'), fail('E_SYMLINK_READONLY', 'symlinked skills are read-only'));
          return;
        }
        if (row.path === null || typeof row.path !== 'string') {
          writeJson(response, statusOf('E_NOT_WRITABLE'), fail('E_NOT_WRITABLE', 'skill has no writable file'));
          return;
        }
        if (row.path !== path) {
          writeJson(response, statusOf('E_STALE_PATH'), fail('E_STALE_PATH', 'skill file moved since the panel loaded'));
          return;
        }
        if (!isWithin(skillsRoot, row.path)) {
          writeJson(response, statusOf('E_NOT_WRITABLE'), fail('E_NOT_WRITABLE', 'skill file is outside the skills root'));
          return;
        }
        const result = await writeDisableFlag(row.path, !enabled);
        writeJson(response, 200, ok({
          name,
          enabled,
          modelInvocable: enabled,
          path: result.path,
        }));
      },
    }),

    route({
      name: 'provider-toggle',
      path: ROUTES.providerToggle,
      method: 'POST',
      kind: 'provider',
      run: async (request, response) => {
        let body;
        try {
          body = await readJsonBody(request, { maxBytes: MAX_BODY_BYTES, objectOnly: true });
        } catch (error) {
          writeJson(response, 400, fail('E_BAD_REQUEST', error instanceof Error ? error.message : 'invalid body'));
          return;
        }
        if (body === null) {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'body must be a JSON object'));
          return;
        }
        const { provider, name, enabled } = body;
        if (!isSkillName(name)) {
          writeJson(response, 400, fail('E_BAD_NAME', 'name must be kebab-case'));
          return;
        }
        if (typeof provider !== 'string' || !PROVIDER_ID.test(provider)) {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'provider must be a printable string of at most 64 characters'));
          return;
        }
        if (typeof enabled !== 'boolean') {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'enabled must be a boolean'));
          return;
        }
        const { catalog } = await collect(panelCwd(undefined), { icons: false });
        const row = findRow(catalog, name);
        const switchable = row !== undefined
          && row.partition === 'builtin'
          && row.readonlyReason === 'provider-store'
          && (row.provider ?? '') === provider;
        if (!switchable) {
          writeJson(response, 404, fail('E_NOT_FOUND', `no built-in skill ${provider}#${name}`));
          return;
        }
        await setProviderEnabled(dshHome, { provider, name }, enabled);
        writeJson(response, 200, ok({ provider, name, disabled: !enabled }));
      },
    }),

    route({
      name: 'health',
      path: ROUTES.health,
      method: 'GET',
      kind: 'internal',
      run: async (request, response) => {
        const cwd = panelCwd(queryCwd(request));
        // Four independent reads: run them together, then merge as before.
        const [scanned, ledger, toggles, view] = await Promise.all([
          scanUserSkills(skillsRoot),
          readLedger(dshHome, skillsRoot),
          readProviderToggles(dshHome),
          snapshotRegistry(registry, cwd),
        ]);
        const providerDisabled = new Set(toggles.disabled.map((entry) => identityKey(entry.provider, entry.name)));
        const catalog = mergeCatalog({
          scanned,
          registry: view.summaries,
          ledger,
          providerDisabled,
          skillsRoot,
          diagnostics: view.diagnostics,
        });
        writeJson(response, 200, ok({
          ok: true,
          version,
          dshHome,
          skillsRoot,
          counts: countOf(catalog.groups, catalog.excluded),
          ledger: { sources: ledger.sources },
          providerToggles: { readable: toggles.diagnostics.length === 0, disabled: toggles.disabled.length },
          complete: view.complete,
        }));
      },
    }),

    route({
      name: 'detail',
      path: ROUTES.detail,
      method: 'GET',
      kind: 'internal',
      run: async (request, response) => {
        // One parameter, and only one: the caller names a skill, never a path. The file that
        // gets read is the one this pass resolved by name, so a request cannot point the
        // route at an arbitrary file.
        const name = queryOf(request).get('name');
        if (!isSkillName(name)) {
          writeJson(response, 400, fail('E_BAD_NAME', 'name must be kebab-case'));
          return;
        }
        const { catalog } = await collect(panelCwd(undefined), { icons: false });
        const row = findRow(catalog, name);
        if (row === undefined) {
          writeJson(response, 404, fail('E_NOT_FOUND', `no skill named ${name}`));
          return;
        }
        // A row with no file (a registry-provided skill) answers an empty body and no file
        // list - that is the honest answer, not a failure: the panel says so in words.
        // The public skill page travels with the answer: the browser half never builds an
        // upstream URL (AGENTS.md 13), so the host hands it over ready to put in an href.
        writeJson(response, 200, ok({ ...await readSkillContent(row), repoUrl: repoUrlOf(row) }));
      },
    }),
  ];
}
