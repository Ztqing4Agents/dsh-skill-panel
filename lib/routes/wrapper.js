// @ts-nocheck
/**
 * The route wrapper: one guard, one failure policy per kind, one structured log line.
 *
 * The logger and the write-face status lookup are injected by the entry module. Nothing
 * here knows about a context, a domain or the entry, so every layer above can share this
 * one wrapper without importing back up the tree.
 */
import { fail, writeJson } from '../http.js';
import { isLoopbackRequest } from '../loopback.js';
import { asLocalError } from '../local/errors.js';
import { asMarketError, statusOfMarketError } from '../market/errors.js';

/**
 * Build the wrapper pieces bound to one logger and one status lookup.
 * @param {{logger: {warn: Function}, statusOf: (code: string) => number}} deps -
 *   injected logger and write-face status table lookup.
 * @returns {{guard: Function, logFailure: Function, respondFailure: Function,
 *   route: Function}} the wrapper pieces.
 */
export function createRouteWrapper({ logger, statusOf }) {
  /**
   * Guard one request: loopback first, then the method.
   * @param {object} request - node HTTP request.
   * @param {object} response - node HTTP response.
   * @param {string} method - the only method this route answers.
   * @returns {boolean} true when the handler may run.
   */
  const guard = (request, response, method) => {
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, fail('E_FORBIDDEN', 'loopback access only'));
      return false;
    }
    if (request.method !== method) {
      writeJson(response, 405, fail('E_METHOD', `method not allowed: ${request.method}`));
      return false;
    }
    return true;
  };

  /**
   * Write one failure log line: the route and the code, and the thrown error only for an
   * unexpected internal failure. A known code is an answer the browser acts on, so its
   * message (which may name a path, an owner or a slug) is never logged.
   * @param {string} route - route name, e.g. `list` or `market/detail`.
   * @param {string} code - the failure code the response carries.
   * @param {unknown} error - whatever the handler threw.
   * @returns {void}
   */
  const logFailure = (route, code, error) => {
    if (code === 'E_INTERNAL') logger.warn({ route, code, error });
    else logger.warn({ route, code });
  };

  /**
   * The one failure handler behind the `route()` wrapper: decide the status and the code
   * from the route's kind, log the failure, and write the envelope. Each kind keeps the
   * exact mapping its handler used to inline.
   * @param {object} response - node HTTP response.
   * @param {string} route - route name for the log line.
   * @param {unknown} error - whatever the handler threw.
   * @param {'internal'|'write'|'provider'|'local'|'market'} kind - the route's failure policy.
   * @returns {void}
   */
  const respondFailure = (response, route, error, kind) => {
    const message = error instanceof Error ? error.message : String(error);
    if (kind === 'internal') {
      logFailure(route, 'E_INTERNAL', error);
      writeJson(response, 500, fail('E_INTERNAL', message));
      return;
    }
    if (kind === 'write') {
      const code = typeof error?.code === 'string' ? error.code : 'E_INTERNAL';
      if (code === 'E_INTERNAL') {
        logFailure(route, code, error);
        writeJson(response, 500, fail('E_INTERNAL', message));
        return;
      }
      logFailure(route, code, error);
      writeJson(response, statusOf(code), fail(code, message));
      return;
    }
    if (kind === 'provider') {
      logFailure(route, 'E_WRITE_FAILED', error);
      writeJson(response, 500, fail('E_WRITE_FAILED', message));
      return;
    }
    if (kind === 'local') {
      const failure = asLocalError(error);
      logFailure(route, failure.code, error);
      const body = fail(failure.code, failure.message);
      writeJson(response, failure.status, failure.detail === null
        ? body
        : { ...body, data: failure.detail });
      return;
    }
    const failure = asMarketError(error);
    logFailure(route, failure.code, error);
    const body = fail(failure.code, failure.message);
    writeJson(response, statusOfMarketError(failure), failure.detail === null
      ? body
      : { ...body, data: failure.detail });
  };

  /**
   * Describe one exact route: the shared guard, the handler body, and one exception
   * fallback chosen by `kind`.
   * @param {{name: string, path: string, method: 'GET'|'POST',
   *   kind: 'internal'|'write'|'provider'|'local'|'market',
   *   run: (request: object, response: object) => Promise<void>}} spec - the route.
   * @returns {{kind: string, path: string, auth: string, handler: Function}} the route the
   *   host registers.
   */
  const route = ({ name, path, method, kind, run }) => ({
    kind: 'exact',
    path,
    auth: 'anonymous',
    handler: async (request, response) => {
      if (!guard(request, response, method)) return;
      try {
        await run(request, response);
      } catch (error) {
        respondFailure(response, name, error, kind);
      }
    },
  });

  return { guard, logFailure, respondFailure, route };
}
