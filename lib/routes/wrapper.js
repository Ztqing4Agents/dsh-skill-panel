/**
 * The route wrapper: one guard, one unified failure policy, one structured log line.
 *
 * The logger is injected by the entry module. Nothing here knows about a context, a
 * domain or the entry, so every layer above can share this one wrapper without importing
 * back up the tree.
 */
import { MAX_BODY_BYTES, fail, readJsonBody, writeJson } from '../http.js';
import { isLoopbackOrigin, isLoopbackRequest } from '../loopback.js';
import { RouteError, SHARED_STATUS, WRITE_STATUS, routeError } from '../shared/errors.js';
import { LOCAL_STATUS } from '../local/errors.js';
import { MARKET_STATUS } from '../market/errors.js';

/** Status lookup across the four code tables; unknown codes are not answered here. */
function tableStatus(code) {
  for (const table of [SHARED_STATUS, LOCAL_STATUS, MARKET_STATUS, WRITE_STATUS]) {
    if (Object.hasOwn(table, code)) return table[code];
  }
  return null;
}

/**
 * Build the wrapper pieces bound to one logger.
 * @param {{logger: {warn: Function}}} deps - injected logger.
 * @returns {{guard: Function, logFailure: Function, respondFailure: Function,
 *   route: Function}} the wrapper pieces.
 */
export function createRouteWrapper({ logger }) {
  /**
   * Guard one request: loopback first, then the mutating-route Origin check, then the method.
   * @param {import('node:http').IncomingMessage} request - node HTTP request.
   * @param {import('node:http').ServerResponse} response - node HTTP response.
   * @param {string|string[]} method - the method(s) this route answers.
   * @param {boolean|{mutating?: boolean}} [options] - whether the route mutates state.
   * @returns {boolean} true when the handler may run.
   */
  const guard = (request, response, method, options = false) => {
    const allowed = Array.isArray(method) ? method : [method];
    if (!isLoopbackRequest(request)) {
      writeJson(response, 403, fail('E_FORBIDDEN', 'loopback access only'));
      return false;
    }
    const mutating = options === true || (typeof options === 'object' && options !== null && options.mutating === true);
    if (mutating) {
      const headers = request.headers ?? {};
      if (headers.origin !== undefined && !isLoopbackOrigin(headers.origin)) {
        writeJson(response, 403, fail('E_FORBIDDEN', 'cross-site write refused'));
        return false;
      }
    }
    if (!allowed.includes(request.method)) {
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
   * from the error, log the failure, and write the envelope.
   * @param {import('node:http').ServerResponse} response - node HTTP response.
   * @param {string} route - route name for the log line.
   * @param {unknown} error - whatever the handler threw.
   * @returns {void}
   */
  const respondFailure = (response, route, error) => {
    if (response.headersSent) return;
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof RouteError) {
      logFailure(route, error.code, error);
      const body = fail(error.code, error.message);
      writeJson(response, error.status, error.detail === null
        ? body
        : { ...body, data: error.detail });
      return;
    }
    const record = /** @type {{code?: unknown, detail?: unknown}} */ (
      typeof error === 'object' && error !== null ? error : {}
    );
    const rawCode = typeof record.code === 'string' ? record.code : '';
    const status = rawCode === '' ? null : tableStatus(rawCode);
    if (status !== null) {
      logFailure(route, rawCode, error);
      const body = fail(rawCode, message);
      const detail = record.detail ?? null;
      writeJson(response, status, detail === null ? body : { ...body, data: detail });
      return;
    }
    logFailure(route, 'E_INTERNAL', error);
    writeJson(response, 500, fail('E_INTERNAL', message));
  };

  /**
   * Describe one route: the shared guard, the handler body, and the unified failure
   * fallback. `kind` defaults to exact; `method` may be one method or a list (a prefix
   * route dispatches by method); `parseBody` may be a predicate on the request so only
   * the methods that carry a body parse one.
   * @param {{name: string, path: string, kind?: 'exact'|'prefix',
   *   method: string|string[], mutating?: boolean,
   *   parseBody?: boolean|{maxBytes?: number, objectOnly?: boolean}|((request: object) => boolean|object),
   *   run: (request: object, response: object, body?: object) => Promise<void>}} spec - the route.
   * @returns {{kind: string, path: string, auth: string, handler: Function}} the route the
   *   host registers.
   */
  const route = ({ name, path, kind = 'exact', method, mutating = false, parseBody = false, run }) => ({
    kind: kind === 'prefix' ? 'prefix' : 'exact',
    path,
    auth: 'anonymous',
    handler: async (request, response) => {
      if (!guard(request, response, method, mutating === true)) return;
      try {
        let body;
        const decided = typeof parseBody === 'function' ? parseBody(request) : parseBody;
        if (decided !== false && decided !== undefined && decided !== null) {
          const options = decided === true ? {} : decided;
          try {
            body = await readJsonBody(request, { maxBytes: MAX_BODY_BYTES, objectOnly: true, ...options });
          } catch (error) {
            throw routeError('E_BAD_REQUEST', error instanceof Error ? error.message : 'invalid body');
          }
          if (body === null) throw routeError('E_BAD_REQUEST', 'body must be a JSON object');
        }
        await run(request, response, body);
      } catch (error) {
        respondFailure(response, name, error);
      }
    },
  });

  return { guard, logFailure, respondFailure, route };
}
