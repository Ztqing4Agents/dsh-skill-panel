/**
 * The nine market paths: bootstrap, list, detail, installed, install, versions, update,
 * icons and index sources. They share the injected route wrapper and the shared context;
 * this module never imports the entry, the context or a sibling domain.
 */
import { dirname, join } from 'node:path';

import { fail, ok, writeJson } from '../http.js';
import { routeError } from '../shared/errors.js';
import { isWithin } from '../names.js';
import { marketError } from '../market/errors.js';
import {
  parseDetailQuery,
  parseIconRequest,
  parseInstallBody,
  parseListQuery,
  parseUpdateBody,
  parseVersionsQuery,
} from '../market/query.js';
import { sameSkill } from '../market/identity.js';
import { backfillPublisherId } from '../market/backfill.js';
import { scopeById, scopesFor } from '../market/sources/index.js';
import { MAX_SOURCE_URL } from '../market/sources/git-address.js';
import { MAX_CUSTOM_SOURCES } from '../market/sources/store.js';

/** Update steps reported by the installer, in the order the dialog draws them. */
const UPDATE_STEPS = ['checking', 'removing', 'installing', 'restoring'];

/** Progress frame kind accepted by `marketUpdateStream`. */
const STREAM_FRAME = 'progress';

/**
 * Start the streaming response the first time a step or final frame is written.
 * SSE is preferred because the host webserver's gzip middleware only bypasses
 * `text/event-stream`; `application/x-ndjson` remains accepted for older clients.
 * @param {import('node:http').ServerResponse} response - node HTTP response.
 * @param {'sse'|'ndjson'} mode - streaming wire format.
 * @returns {void}
 */
function startStream(response, mode) {
  if (response.headersSent) return;
  response.statusCode = 200;
  response.setHeader('content-type', mode === 'sse' ? 'text/event-stream; charset=utf-8' : 'application/x-ndjson; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-accel-buffering', 'no');
  response.flushHeaders?.();
}

/**
 * Whether the client accepts a progress stream for `market/update`.
 * SSE wins when both are present; every guard error stays a plain JSON response.
 * @param {import('node:http').IncomingMessage} request - node HTTP request.
 * @returns {'sse'|'ndjson'|null} the streaming wire format, or null for plain JSON.
 */
function updateStreamMode(request) {
  const accept = String(request?.headers?.accept ?? '').toLowerCase();
  if (accept.includes('text/event-stream')) return 'sse';
  if (accept.includes('application/x-ndjson')) return 'ndjson';
  return null;
}

/**
 * Write one NDJSON line on an already-started update response.
 * @param {import('node:http').ServerResponse} response - node HTTP response.
 * @param {object} envelope - the progress frame or final envelope.
 * @param {'sse'|'ndjson'} mode - streaming wire format.
 * @returns {void}
 */
function writeFrame(response, envelope, mode) {
  response.write(mode === 'sse' ? `data: ${JSON.stringify(envelope)}\n\n` : `${JSON.stringify(envelope)}\n`);
}

/**
 * Build the nine market routes.
 * @param {object} context - the shared route context.
 * @returns {object[]} the routes, in registration order.
 */
export function createMarketRoutes(context) {
  const {
    route, ROUTES, market, logger, skillsRoot, withWriteLock, queryOf, requireSource,
    requireScope, collect, panelCwd, findRow,
  } = context;
  /** Refresh the runtime source snapshot before a request reads it (no-op for older fakes). */
  const reloadSources = async () => {
    if (typeof market.reloadSources === 'function') await market.reloadSources();
  };
  /** The runtime scope lookup, falling back to the built-in table. */
  const scopeOf = (id) => (typeof market.scopeById === 'function' ? market.scopeById(id) : scopeById(id));
  /** The runtime scope descriptors, falling back to the built-in table. */
  const scopesOf = () => (typeof market.scopesFor === 'function' ? market.scopesFor() : scopesFor());
  /** Whether the runtime registry knows this source id. */
  const isKnownSource = (id) => market.sourceById(id) !== undefined;
  /** The source routes' registry API, or null on a hand-built test assembly. */
  const sourcesApi = market.sourcesApi ?? null;
  /** The default source id: the first visible scope (the fallback when no `source` is sent). */
  const defaultScope = () => {
    if (typeof market.defaultScopeId === 'function') {
      const id = market.defaultScopeId();
      if (typeof id === 'string' && id !== '') return id;
    }
    const visible = scopesOf();
    return visible.length > 0 && typeof visible[0]?.id === 'string' ? visible[0].id : '';
  };
  /** The pathname of one request, or `''` when unparsable. */
  const pathnameOf = (request) => {
    try {
      return new URL(request.url ?? '/', 'http://localhost').pathname;
    } catch {
      return '';
    }
  };
  return [
    route({
      name: 'market/bootstrap',
      path: ROUTES.marketBootstrap,
      method: 'GET',
      run: async (request, response) => {
        await reloadSources();
        const params = queryOf(request);
        const refresh = params.get('refresh') === '1';
        if (refresh) market.resetIconCache?.();
        // The counts belong to one scope: the same category holds a different number in
        // each, so asking for all three up front would triple the cost and still show two
        // wrong figures. The client sends its current scope and gets that scope's numbers.
        const scopeId = params.get('source') ?? '';
        const fallback = scopeId === '' ? defaultScope() : scopeId;
        const scope = fallback === '' ? undefined : scopeOf(fallback);
        if (scope === undefined) throw marketError('E_BAD_QUERY', 'source must be a registered source id');
        const source = market.sourceById(scope.adapterId);
        const table = typeof source?.categories === 'function'
          ? await source.categories(market.io, { now: market.now, refresh })
          : { items: [], ok: false, stale: false };
        // Counts are a separate, expensive answer (thirteen upstream requests): a source
        // that cannot count leaves the numbers null and `countsOk` false, but bootstrap
        // still answers 200 with the chips intact.
        const counted = typeof source?.counts === 'function'
          ? await source.counts(market.io, { now: market.now, refresh, sourceParam: scope.sourceParam })
          : { counts: {}, total: null, ok: false };
        const countOf = (key) => {
          const value = counted.counts?.[key];
          return Number.isInteger(value) ? value : null;
        };
        writeJson(response, 200, ok({
          source: scope.id,
          sources: scopesOf(),
          categories: table.items.map((entry) => ({
            key: entry.key,
            name: entry.name,
            nameEn: entry.nameEn,
            count: countOf(entry.key),
          })),
          categoriesOk: table.ok,
          categoriesStale: table.stale,
          total: Number.isInteger(counted.total) ? counted.total : null,
          countsOk: counted.ok === true,
        }));
      },
    }),

    route({
      name: 'market/list',
      path: ROUTES.marketList,
      method: 'GET',
      run: async (request, response) => {
        await reloadSources();
        const query = parseListQuery(queryOf(request), {
          isKnownScope: (id) => scopeOf(id) !== undefined,
          defaultScope: defaultScope(),
        });
        const { source } = requireScope(query.scope);
        const page = query.keyword === ''
          ? await source.list(query, market.io)
          : await source.search(query, market.io);
        writeJson(response, 200, ok({
          source: query.scope,
          sort: query.sort,
          keyword: query.keyword,
          category: query.category,
          items: Array.isArray(page?.items) ? page.items : [],
          next: typeof page?.next === 'string' ? page.next : null,
          total: typeof page?.total === 'number' ? page.total : null,
        }));
      },
    }),

    route({
      name: 'market/detail',
      path: ROUTES.marketDetail,
      method: 'GET',
      run: async (request, response) => {
        await reloadSources();
        const query = parseDetailQuery(queryOf(request), { isKnownSource });
        const source = requireSource(query.sourceId);
        const detail = await source.detail({
          owner: query.owner,
          slug: query.slug,
          version: query.version,
        }, market.io, { now: market.now });
        const nameValid = detail?.nameValid === true;
        writeJson(response, 200, ok({
          item: detail?.item ?? null,
          iconUrl: typeof detail?.item?.iconUrl === 'string' ? detail.item.iconUrl : null,
          overview: typeof detail?.overview === 'string' ? detail.overview : '',
          declaredName: typeof detail?.declaredName === 'string' ? detail.declaredName : '',
          nameValid,
          installTo: nameValid ? join(skillsRoot, String(detail.declaredName)) : skillsRoot,
          files: Array.isArray(detail?.files) ? detail.files : [],
          filesComplete: detail?.filesComplete === true,
        }));
      },
    }),

    route({
      name: 'market/installed',
      path: ROUTES.marketInstalled,
      method: 'GET',
      run: async (request, response) => {
        await reloadSources();
        const view = await market.store.installed();
        // Three tables: the exact identities (`items`, unchanged), the per-source slug keys a
        // card can still form after its author renamed the namespace (`claims`), and the
        // cross-source `${publisherId}:${slug}` keys (`claimsById`) that survive the other rename
        // - a claim relabels the catalogue, not the publisher. The browser only looks them
        // up; the judgement of "is this the same skill" happens in `store.installed()`.
        writeJson(response, 200, ok({
          items: view.items,
          claims: view.claims ?? {},
          claimsById: view.claimsById ?? {},
          readable: view.readable,
        }));
      },
    }),

    route({
      name: 'market/install',
      path: ROUTES.marketInstall,
      method: 'POST',
      mutating: true,
      parseBody: true,
      run: async (request, response, body) => {
        await reloadSources();
        const ref = parseInstallBody(body, { isKnownSource });
        requireSource(ref.sourceId);
        const result = await market.installer.install(ref);
        writeJson(response, 200, ok({
          name: result.name,
          path: result.path,
          version: result.version,
          source: result.source,
          owner: result.owner,
          slug: result.slug,
          files: result.files,
          bytes: result.bytes,
        }));
      },
    }),

    route({
      name: 'market/versions',
      path: ROUTES.marketVersions,
      method: 'GET',
      run: async (request, response) => {
        await reloadSources();
        // `source` is an identity here, exactly as it is on detail / install / icons:
        // the versions of one skill belong to one source's package.
        const query = parseVersionsQuery(queryOf(request), { isKnownSource });
        const source = requireSource(query.sourceId);
        if (typeof source.versions !== 'function') {
          throw marketError('E_BAD_QUERY', `source ${query.sourceId} cannot list versions`);
        }
        // `publisherId` is handed over only as the drift fallback's hint (it recognises a row
        // whose handle moved); the request target is still `owner`, so a hint can never
        // redirect the answer to another skill.
        const answer = await source.versions(
          { owner: query.owner, publisherId: query.publisherId, slug: query.slug },
          market.io,
          { now: market.now },
        );
        // `owner` stays the request's echo; `resolvedOwner` is the handle that actually
        // answered, and the two differ exactly when the namespace was renamed upstream. The
        // browser sends `resolvedOwner` back on update - an update addressed to the old
        // handle would resolve to a 404 and never reach the disk.
        const resolvedOwner = typeof answer?.resolvedOwner === 'string' && answer.resolvedOwner !== ''
          ? answer.resolvedOwner
          : query.owner;
        const resolvedPublisherId = typeof answer?.publisherId === 'string' ? answer.publisherId : '';
        writeJson(response, 200, ok({
          source: query.sourceId,
          owner: query.owner,
          slug: query.slug,
          resolvedOwner,
          namespace: typeof answer?.namespace === 'string' ? answer.namespace : query.owner,
          // The publisher's stable id, when this resolution learned one (a drift lookup reads
          // a catalogue row, which carries it; the strict path does not spend a request on it).
          publisherId: resolvedPublisherId,
          latest: typeof answer?.latest === 'string' ? answer.latest : null,
          versions: Array.isArray(answer?.versions) ? answer.versions : [],
          total: Number.isInteger(answer?.total) ? answer.total : 0,
        }));
        // Reading is allowed to write one fact down: a record installed while upstream named
        // no publisher now has one, so it is filled in - after the answer is on the wire, only
        // into an empty field, and any failure is a log line rather than a broken response.
        //
        // Awaited, not fired and forgotten: the bytes are already flushed by `writeJson`, so
        // the browser waits for nothing, while the handler's own completion stays observable -
        // which is what makes "the directory and the ledger agree" testable instead of a race.
        try {
          await backfillPublisherId({
            sourceId: query.sourceId,
            owner: query.owner,
            resolvedOwner,
            slug: query.slug,
            publisherId: resolvedPublisherId,
            skillsRoot,
            store: market.store,
            withLock: withWriteLock,
            logger,
          });
        } catch (error) {
          logger.warn({ route: 'market/versions', code: 'E_BACKFILL_WRITE', error });
        }
      },
    }),

    route({
      name: 'market/update',
      path: ROUTES.marketUpdate,
      method: 'POST',
      mutating: true,
      parseBody: true,
      run: async (request, response, body) => {
        await reloadSources();
        // P0 - the whitelist. Then the six offline checks, in an order where every early
        // return still gives a code the browser can act on: the skill is not there, it is
        // a symlink, the file moved, the directory is outside the root, the identity is
        // not the one in `_meta.json`, there is nothing to do.
        const ref = parseUpdateBody(body, { isKnownSource });
        requireSource(ref.sourceId);
        const { catalog } = await collect(panelCwd(undefined), { icons: false });
        const row = findRow(catalog, ref.name);
        if (row === undefined) {
          throw routeError('E_NOT_FOUND', `no skill named ${ref.name}`, null, 404);
        }
        if (row.symlink === true) {
          throw routeError('E_SYMLINK_READONLY', 'symlinked skills are read-only', null, 409);
        }
        if (row.path === null || typeof row.path !== 'string' || row.path !== ref.path) {
          throw routeError('E_STALE_PATH', 'skill file moved since the panel loaded', null, 409);
        }
        if (!isWithin(skillsRoot, row.path)) {
          throw routeError('E_NOT_WRITABLE', 'skill file is outside the skills root', null, 409);
        }
        const upstream = row.upstream ?? null;
        // P5 asks one question: is this directory the skill the request names? A rename
        // upstream keeps the answer yes - `source` and `slug` are compared letter for letter
        // and the owner is deliberately left out of the verdict, because a namespace can be
        // renamed and the handle recorded at install time is then simply the old one.
        // Ownership is not the question here and never was: what the incoming package is
        // allowed to replace is decided by the declared name (U2 stage) and told to the
        // reader by the confirmation dialog's "author A -> B" row.
        //
        // **P5 does not compare stable ids**, and that is a decision, not an omission. The
        // request carries no id (`parseUpdateBody`'s whitelist has no room for one, hard
        // constraint 6), the host can only read the id from upstream - which would mean
        // sending the manifest request P5 exists to avoid - and even then the comparison
        // would reject the first update after a ClawHub publisher claims its namespace,
        // because claiming rewrites the id once. `sameSkill` therefore only uses the ids to
        // *describe* a pair as `exact` instead of `drifted`; both pass. The known gap that
        // leaves - same source, same slug, different namespace - is recorded in
 // `CHANGELOG.md`
        const identityOk = upstream !== null
          && sameSkill(
            {
              sourceId: upstream.sourceId,
              publisherId: upstream.publisherId,
              ownerHandle: upstream.ownerHandle,
              slug: upstream.slug,
            },
            { sourceId: ref.sourceId, owner: ref.owner, slug: ref.slug },
          ) !== 'none';
        if (!identityOk) {
          throw routeError('E_NOT_MARKET_INSTALLED', 'this directory is not the package the request names', null, 409);
        }
        if (row.version === ref.version) {
          throw routeError('E_ALREADY_UP_TO_DATE', `the skill is already at ${ref.version}`, null, 409);
        }
        const streamMode = updateStreamMode(request);
        const stream = streamMode !== null;
        const report = (step) => {
          if (!stream) return;
          startStream(response, streamMode);
          writeFrame(response, { type: STREAM_FRAME, step }, streamMode);
        };
        let result;
        try {
          result = await market.installer.update(ref, dirname(row.path), { onProgress: report });
        } catch (error) {
          if (stream) {
            startStream(response, streamMode);
            const record = /** @type {{code?: unknown, detail?: unknown, message?: unknown}} */ (
              typeof error === 'object' && error !== null ? error : {}
            );
            const code = typeof record.code === 'string' ? record.code : 'E_INTERNAL';
            const body = fail(code, error instanceof Error ? error.message : String(error));
            const envelope = record.detail === null || record.detail === undefined
              ? body
              : { ...body, data: record.detail };
            writeFrame(response, envelope, streamMode);
            response.end();
            return;
          }
          throw error;
        }
        const payload = ok({
          name: result.name,
          path: result.path,
          version: result.version,
          from: typeof result.from === 'string' ? result.from : null,
          source: result.source,
          owner: result.owner,
          slug: result.slug,
          files: result.files,
          bytes: result.bytes,
        });
        if (stream) {
          startStream(response, streamMode);
          writeFrame(response, payload, streamMode);
          response.end();
          return;
        }
        writeJson(response, 200, payload);
      },
    }),

    route({
      name: 'market/icons',
      path: ROUTES.marketIcons,
      method: 'POST',
      mutating: true,
      parseBody: true,
      run: async (request, response, body) => {
        await reloadSources();
        const refs = parseIconRequest(body, {
          isKnownSource,
        });
        // One request per source, in parallel: SkillHub answers in about 0.3s and ClawHub
        // in about 2.7s, so a mixed batch costs max(the two) rather than the sum. A source
        // that fails outright leaves only its own entries null - decoration never turns
        // into an error for the other half of the batch.
        const groups = new Map();
        for (const ref of refs) {
          const list = groups.get(ref.sourceId);
          if (list === undefined) groups.set(ref.sourceId, [ref]);
          else list.push(ref);
        }
        const values = new Map();
        await Promise.all([...groups].map(async ([sourceId, list]) => {
          const source = market.sourceById(sourceId);
          if (typeof source?.icons !== 'function') return;
          // A source only ever sees its own references, in the shape its contract
          // promises: which source an entry belongs to is the router's business.
          const refsOfSource = list.map(({ owner, slug }) => ({ owner, slug }));
          try {
            const answered = await source.icons(refsOfSource, market.io, { now: market.now });
            for (const [key, iconUrl] of Object.entries(answered?.icons ?? {})) {
              values.set(key, {
                iconUrl: typeof iconUrl === 'string' ? iconUrl : null,
                displayName: typeof answered?.names?.[key] === 'string' ? answered.names[key] : null,
              });
            }
          } catch {
            // The other source still answers; these entries stay null for both maps.
          }
        }));
        // Filled in request order, so the response cannot shuffle between two identical
        // calls even though the two sources finish in their own time. `names` mirrors
        // `icons` key for key: same order, and a missing title is a null value, not a
        // missing key - the browser walks one map and indexes the other.
        const icons = {};
        const names = {};
        for (const ref of refs) {
          const key = `${ref.sourceId}:${ref.owner}:${ref.slug}`;
          const facts = values.get(key);
          icons[key] = facts?.iconUrl ?? null;
          names[key] = facts?.displayName ?? null;
        }
        writeJson(response, 200, ok({ icons, names }));
      },
    }),

    // Index-source management: one prefix route dispatches by method - GET lists the custom
    // sources in add order (no network), POST adds one (Git repository or JSON index),
    // PATCH hides or shows a built-in source and DELETE /<id> removes a custom one. It must be
    // a single route, not an exact GET beside a prefix write half: the host router resolves a
    // pathname by the exact table first and never looks at the method. Reads need no lock;
    // every write takes the shared lock under `market-sources`. The pathname is checked
    // exactly: GET/POST/PATCH only on the route path itself, DELETE only on `/<src-12hex>`.
    route({
      name: 'market/sources',
      kind: 'prefix',
      path: ROUTES.marketSources,
      method: ['GET', 'POST', 'PATCH', 'DELETE'],
      mutating: true,
      // POST keeps the object-only body parse it always had; PATCH parses any JSON so a
      // non-object body is answered with E_BAD_QUERY (the field whitelist below) instead of
      // the generic E_BAD_REQUEST.
      parseBody: (request) => (request.method === 'POST'
        ? true
        : (request.method === 'PATCH' ? { objectOnly: false } : false)),
      run: async (request, response, body) => {
        await reloadSources();
        const pathname = pathnameOf(request);
        const method = request.method;
        if (method === 'GET' || method === 'POST' || method === 'PATCH') {
          if (pathname !== ROUTES.marketSources) {
            throw marketError('E_BAD_QUERY', 'the index source route takes no sub-path');
          }
        } else {
          const prefix = `${ROUTES.marketSources}/`;
          const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
          if (!/^src-[0-9a-f]{12}$/.test(rest)) {
            throw marketError('E_BAD_QUERY', 'source id is not an id this panel issued');
          }
        }
        if (method === 'GET') {
          const rows = sourcesApi === null ? [] : await sourcesApi.list();
          const limits = sourcesApi === null
            ? { maxSources: MAX_CUSTOM_SOURCES, maxUrl: MAX_SOURCE_URL }
            : sourcesApi.limits();
          const builtinList = sourcesApi !== null && typeof sourcesApi.builtins === 'function'
            ? sourcesApi.builtins()
            : [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }];
          writeJson(response, 200, ok({ sources: rows, builtins: builtinList, limits }));
          return;
        }
        if (sourcesApi === null) {
          throw marketError('E_SOURCE_SAVE_FAILED', 'index sources are not available');
        }
        if (method === 'POST') {
          const url = typeof body?.url === 'string' ? body.url : '';
          const row = await withWriteLock('market-sources', async () => sourcesApi.add(url));
          writeJson(response, 200, ok({ source: row }));
          return;
        }
        if (method === 'PATCH') {
          const id = typeof body?.id === 'string' ? body.id : '';
          const hidden = body?.hidden;
          if ((id !== 'skillhub' && id !== 'clawhub') || typeof hidden !== 'boolean') {
            throw marketError('E_BAD_QUERY', 'PATCH market/sources takes {id: skillhub|clawhub, hidden: boolean}');
          }
          if (typeof sourcesApi.setHidden !== 'function') {
            throw marketError('E_SOURCE_SAVE_FAILED', 'built-in visibility is not available');
          }
          const answer = await withWriteLock('market-sources', async () => sourcesApi.setHidden(id, hidden));
          writeJson(response, 200, ok({
            id: answer.id,
            hidden: answer.hidden,
            builtins: answer.builtins,
          }));
          return;
        }
        const id = pathname.slice(`${ROUTES.marketSources}/`.length);
        const removed = await withWriteLock('market-sources', async () => sourcesApi.remove(id));
        writeJson(response, 200, ok({ removed: removed?.removed ?? id }));
      },
    }),
  ];
}
