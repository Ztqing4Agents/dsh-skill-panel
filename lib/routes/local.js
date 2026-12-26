// @ts-nocheck
/**
 * The local-face write routes: add a skill from a directory or GitHub link, and remove a
 * skill directory. The shared context owns the local face; this module only adapts HTTP.
 */
import { MAX_BODY_BYTES, fail, ok, readJsonBody, writeJson } from '../http.js';

/**
 * Build the two local-face routes.
 * @param {object} context - the shared route context.
 * @returns {object[]} the routes, in registration order.
 */
export function createLocalRoutes(context) {
  const { route, ROUTES, localSkills } = context;
  return [
    route({
      name: 'add',
      path: ROUTES.add,
      method: 'POST',
      kind: 'local',
      run: async (request, response) => {
        // One field, and only one: `spec`. What it means (a directory on this machine or
        // a GitHub reference) is decided by the classifier below, and everything the
        // answer reports - name, file count, size, provenance - is derived from disk.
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
        const unknown = Object.keys(body).filter((key) => key !== 'spec');
        if (unknown.length > 0) {
          writeJson(response, 400, fail('E_BAD_REQUEST', 'the add route accepts one field: spec'));
          return;
        }
        writeJson(response, 200, ok(await localSkills.add({ spec: body.spec })));
      },
    }),

    route({
      name: 'remove',
      path: ROUTES.remove,
      method: 'POST',
      kind: 'local',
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
        const result = await localSkills.remove({ name: body.name, path: body.path });
        // A delete whose ledger record survived is still a success: the row is gone
        // from the panel, and the wording says so instead of failing a finished job.
        writeJson(response, 200, result.ledger === 'kept'
          ? { code: 'OK', data: result, message: 'the skill directory was deleted; its ledger record was kept' }
          : ok(result));
      },
    }),
  ];
}
