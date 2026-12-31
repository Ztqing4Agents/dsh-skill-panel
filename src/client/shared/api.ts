/**
 * The browser's only door to the host half.
 *
 * URLs are document-relative (`api/dsh-skill-panel/list`, no leading slash): the
 * GUI is served from `<base href="./">` and may live under a path prefix, where a
 * root-absolute URL would escape the deployment.
 *
 * The envelope is normalised here, so nothing above this module ever sees an HTTP
 * status: a failure is always an ApiError carrying the route's `E_*` code, which is
 * what the localized inline reason is keyed on.
 */
import type {
  AddSkillResult, InstalledRecord, ListPayload, MarketBootstrapData, MarketDetailData,
  MarketIconRequestItem, MarketIconsData, MarketInstallResult, MarketInstalledData,
  MarketListPage, MarketListQuery, MarketRef, MarketSourceAddData, MarketSourcePatchData,
  MarketSourceRemoveData, MarketSourcesData, MarketUpdateQuery, MarketUpdateResult, MarketVersionsData,
  ProviderToggleResult, RemoveSkillResult, SkillContent, ToggleResult, UpdateStep,
} from './types.ts';

/** A failed call, carrying the route's error code. */
export class ApiError extends Error {
  code: string;
  data: unknown;

  /**
   * @param {string} code - `E_*` code from the route, or E_UNKNOWN for a local failure.
   * @param {string} message - English developer note.
   * @param {unknown} [data] - the envelope's `data`, when the route explained itself there
   *   (an install failure names the colliding path, for instance).
   */
  constructor(code: string, message: string, data: unknown = null) {
    super(message === '' ? code : message);
    this.name = 'ApiError';
    this.code = code;
    this.data = data ?? null;
  }
}

/** One newline-delimited JSON value read from a streaming response body. */
interface StreamBody {
  getReader(): {
    read(): Promise<{ done?: boolean; value?: Uint8Array }>;
    cancel?(): Promise<void> | void;
  };
}

/** What the API needs from a fetch implementation. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<{
  status: number;
  json(): Promise<unknown>;
  headers?: { get(name: string): string | null } | null;
  body?: StreamBody | null;
}>;

/** The route prefix, document-relative on purpose. */
const BASE = 'api/dsh-skill-panel';

/**
 * Whether one parsed JSON value is a plain object.
 * @param {unknown} value - parsed JSON.
 * @returns {value is Record<string, unknown>} true for a non-array object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Build a query string from the values that are actually present.
 *
 * Empty values are dropped rather than sent as empty parameters: a market page is
 * identified by the absence of a cursor, and `cursor=` would be a different request.
 * @param {Record<string, string|null|undefined>} values - one entry per parameter.
 * @returns {string} `?a=b`, or the empty string when no parameter has a value.
 */
function queryString(values: Record<string, string | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string' && value !== '') params.set(name, value);
  }
  const search = params.toString();
  return search === '' ? '' : `?${search}`;
}

/** The client half of the skill center data plane. */
export class SkillCenterApi {
  fetchImpl: FetchLike;

  /**
   * @param {FetchLike} [fetchImpl] - fetch implementation; defaults to the global one.
   */
  constructor(fetchImpl?: FetchLike) {
    this.fetchImpl = fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  }

  /**
   * Unwrap one parsed envelope, shared by JSON and NDJSON responses.
   * @param {unknown} body - parsed envelope.
   * @param {number} status - HTTP status for an unexpected response.
   * @returns {T} the envelope's `data`.
   * @throws {ApiError} when the envelope is not OK.
   */
  static unwrap<T>(body: unknown, status: number): T {
    if (!isRecord(body) || typeof body.code !== 'string') {
      throw new ApiError('E_UNKNOWN', `unexpected response (${status})`);
    }
    if (body.code !== 'OK') {
      throw new ApiError(
        body.code,
        typeof body.message === 'string' ? body.message : '',
        body.data ?? null,
      );
    }
    return body.data as T;
  }

  /**
   * Call one route and unwrap the envelope.
   * @param {string} path - document-relative route path.
   * @param {RequestInit} [init] - fetch init.
   * @returns {Promise<T>} the envelope's `data`.
   * @throws {ApiError} when the transport fails or the route answers a non-OK code.
   */
  async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response;
    try {
      response = await this.fetchImpl(`${BASE}/${path}`, init);
    } catch (cause) {
      throw new ApiError('E_UNKNOWN', cause instanceof Error ? cause.message : String(cause));
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return SkillCenterApi.unwrap<T>(body, response.status);
  }

  /**
   * Read the whole catalogue.
   * @returns {Promise<ListPayload>} ListPayload.
   */
  async list(): Promise<ListPayload> {
    return this.request<ListPayload>('list');
  }

  /**
   * Read one installed skill's own text and file list (the detail view's one request).
   * @param {{name?: string}} query - the skill's kebab name; never a path.
   * @returns {Promise<SkillContent>} SkillContent.
   */
  async skillDetail(query: { name?: string }): Promise<SkillContent> {
    return this.request<SkillContent>(`detail${queryString({ name: query?.name })}`);
  }

  /**
   * Enable or disable one file-backed skill.
   * @param {{name: string, path: string, enabled: boolean}} payload - the row identity and the target state.
   * @returns {Promise<ToggleResult>} toggle result.
   */
  async toggle(payload: { name: string; path: string | null; enabled: boolean }): Promise<ToggleResult> {
    return this.request<ToggleResult>('toggle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: payload.name, path: payload.path, enabled: payload.enabled === true }),
    });
  }

  /**
   * Enable or disable one provider-backed (built-in) skill.
   * @param {{provider: string, name: string, enabled: boolean}} payload - the identity and the target state.
   * @returns {Promise<ProviderToggleResult>} provider toggle result.
   */
  async toggleProvider(payload: { provider?: string; name: string; enabled: boolean }): Promise<ProviderToggleResult> {
    return this.request<ProviderToggleResult>('provider-toggle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: payload.provider ?? '', name: payload.name, enabled: payload.enabled === true }),
    });
  }

  /**
   * Read the scope list and the category table of one scope. A failed category read is
   * not an error: the route answers `categoriesOk: false` and the list still works.
   * @param {unknown} [scope] - the scope whose counts to read (`all`, `skillhub`, `clawhub`).
   * @returns {Promise<MarketBootstrapData>} `{source, sources, categories, categoriesOk, categoriesStale}`.
   */
  async marketBootstrap(scope?: unknown): Promise<MarketBootstrapData> {
    const suffix = typeof scope === 'string' && scope !== '' ? `?source=${encodeURIComponent(scope)}` : '';
    return this.request<MarketBootstrapData>(`market/bootstrap${suffix}`);
  }

  /**
   * Read one page of one scope. One request per page: the scope picks which catalogue
   * the mirror lists, and the page carries its own cursor.
   * @param {MarketListQuery} query - the query.
   * @returns {Promise<MarketListPage>} `{source, sort, keyword, category, items, next, total}`.
   */
  async marketList(query: MarketListQuery): Promise<MarketListPage> {
    return this.request<MarketListPage>(`market/list${queryString({
      source: query?.source,
      sort: query?.sort,
      category: query?.category,
      keyword: typeof query?.keyword === 'string' ? query.keyword.trim() : '',
      cursor: query?.cursor,
      limit: typeof query?.limit === 'number' && Number.isInteger(query.limit) && query.limit > 0 ? String(query.limit) : '',
      refresh: query?.refresh === true ? '1' : '',
    })}`);
  }

  /**
   * Read the custom index sources and their server-side limits.
   * @returns {Promise<MarketSourcesData>} `{sources, builtins, limits}`.
   */
  async marketSources(): Promise<MarketSourcesData> {
    return this.request<MarketSourcesData>('market/sources');
  }

  /**
   * Add one Git index source. The host validates, checks reachability, scans the
   * repository and only then writes the ledger.
   * @param {{url: string}} payload - the raw address the user typed.
   * @returns {Promise<MarketSourceAddData>} `{source}`.
   */
  async marketSourceAdd(payload: { url: string }): Promise<MarketSourceAddData> {
    return this.request<MarketSourceAddData>('market/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: payload?.url ?? '' }),
    });
  }

  /**
   * Remove one custom index source (its config and git cache; never an installed skill).
   * @param {string} id - the source id.
   * @returns {Promise<MarketSourceRemoveData>} `{removed}`.
   */
  async marketSourceRemove(id: string): Promise<MarketSourceRemoveData> {
    return this.request<MarketSourceRemoveData>(`market/sources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  /**
   * Hide or show one built-in index source.
   * @param {{id: string, hidden: boolean}} payload - the built-in id and its new state.
   * @returns {Promise<MarketSourcePatchData>} `{id, hidden, builtins}`.
   */
  async marketSourcePatch(payload: { id: string; hidden: boolean }): Promise<MarketSourcePatchData> {
    return this.request<MarketSourcePatchData>('market/sources', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: payload?.id ?? '', hidden: payload?.hidden === true }),
    });
  }

  /**
   * Ask the host for the icons of a batch of identities.
   *
   * `source` travels per item: one batch may mix the two sources, and the route groups
   * them itself (at most 12 per source, 24 in total).
   * `publisherId` rides along when the page has it: it is the publisher's stable id, and the
   * host uses it only to recognise a row whose namespace was renamed - never to pick a
   * different skill (see `market/versions`).
   * @param {{items: MarketIconRequestItem[]}} query - the batch.
   * @returns {Promise<MarketIconsData>} icon URL and upstream title (each maybe null), both
   *   keyed by `source:owner:slug` with one entry per requested identity.
   */
  async marketIcons(query: { items?: MarketIconRequestItem[] }): Promise<MarketIconsData> {
    const items = Array.isArray(query?.items) ? query.items : [];
    return this.request<MarketIconsData>('market/icons', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: items.map((item) => ({
          source: item?.source ?? '',
          owner: item?.owner ?? '',
          publisherId: item?.publisherId ?? '',
          slug: item?.slug ?? '',
        })),
      }),
    });
  }

  /**
   * Read one item's detail: overview text, declared name, target directory, file list.
   * @param {MarketRef} ref - the item.
   * @returns {Promise<MarketDetailData>} MarketDetail.
   */
  async marketDetail(ref: MarketRef): Promise<MarketDetailData> {
    return this.request<MarketDetailData>(`market/detail${queryString({
      source: ref?.source,
      owner: ref?.owner,
      slug: ref?.slug,
      version: ref?.version ?? undefined,
    })}`);
  }

  /**
   * Read every version of one skill, newest first.
   *
   * `source` is the identity here (`skillhub` / `clawhub`), not the list's scope: the
   * versions belong to one source's package.
   * `publisherId` is the optional stable-id hint: it is what lets the host's drift fallback
   * recognise a renamed namespace without waiting for the handle to come back. It is a hint,
   * not a target - the answer is still about `owner` + `slug`.
   * @param {MarketRef} ref - the item.
   * @returns {Promise<MarketVersionsData>} `{source, owner, slug, namespace, latest, versions, total}`.
   */
  async marketVersions(ref: MarketRef): Promise<MarketVersionsData> {
    return this.request<MarketVersionsData>(`market/versions${queryString({
      source: ref?.source,
      owner: ref?.owner,
      publisherId: ref?.publisherId,
      slug: ref?.slug,
    })}`);
  }

  /**
   * Overwrite-install one skill over the directory it already occupies.
   *
   * `path` is the row's own `SKILL.md`: the route re-scans and refuses the write unless the
   * file it resolved is the one the panel is showing (AGENTS.md 6).
   * @param {MarketUpdateQuery} ref - the update.
   * @returns {Promise<MarketUpdateResult>} `{name, path, version, from, source, owner, slug, files, bytes}`.
   */
  async marketUpdate(ref: MarketUpdateQuery): Promise<MarketUpdateResult> {
    return this.request<MarketUpdateResult>('market/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source: ref?.source ?? '',
        owner: ref?.owner ?? '',
        slug: ref?.slug ?? '',
        version: ref?.version ?? '',
        name: ref?.name ?? '',
        path: ref?.path ?? '',
      }),
    });
  }

  /**
   * Overwrite-install one skill while streaming its real progress steps.
   *
   * The route answers a stream only when it accepts the negotiation; a guard refusal
   * or an older host still answers one JSON envelope, which this method reads as the
   * terminal frame without any progress steps.
   * @param {MarketUpdateQuery} ref - the update.
   * @param {(step: UpdateStep) => void} onStep - called once per real step frame.
   * @returns {Promise<MarketUpdateResult>} the final envelope's `data`.
   */
  async marketUpdateStream(ref: MarketUpdateQuery, onStep: (step: UpdateStep) => void): Promise<MarketUpdateResult> {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({
        source: ref?.source ?? '',
        owner: ref?.owner ?? '',
        slug: ref?.slug ?? '',
        version: ref?.version ?? '',
        name: ref?.name ?? '',
        path: ref?.path ?? '',
      }),
    };
    let response;
    try {
      response = await this.fetchImpl(`${BASE}/market/update`, init);
    } catch (cause) {
      throw new ApiError('E_UNKNOWN', cause instanceof Error ? cause.message : String(cause));
    }
    const contentType = String(response.headers?.get?.('content-type') ?? '').toLowerCase();
    const reader = response.body?.getReader?.();
    const streaming = reader !== undefined
      && (contentType.includes('text/event-stream') || contentType.includes('application/x-ndjson'));
    if (!streaming) {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (isRecord(body) && Array.isArray(body.steps)) {
        for (const step of body.steps) {
          if (typeof step === 'string') onStep(step as UpdateStep);
        }
      }
      return SkillCenterApi.unwrap<MarketUpdateResult>(body, response.status);
    }
    const decoder = new TextDecoder();
    let buffer = '';
    let terminal: unknown = null;
    const sse = contentType.includes('text/event-stream');
    const handlePayload = (parsed: unknown): void => {
      if (!isRecord(parsed)) return;
      if (parsed.type === 'progress' && typeof parsed.step === 'string') {
        onStep(parsed.step as UpdateStep);
        return;
      }
      if (typeof parsed.code === 'string') terminal = parsed;
    };
    const handleLine = (rawLine: string): void => {
      let line = rawLine.trim();
      if (sse) {
        if (!line.startsWith('data:')) return;
        line = line.slice(5).trim();
      }
      if (line === '') return;
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      handlePayload(parsed);
    };
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done === true) break;
        const text = typeof chunk.value === 'undefined' ? '' : decoder.decode(chunk.value, { stream: true });
        buffer += text;
        let split = buffer.indexOf('\n');
        while (split >= 0) {
          handleLine(buffer.slice(0, split));
          buffer = buffer.slice(split + 1);
          split = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      handleLine(buffer);
    } finally {
      await reader.cancel?.();
    }
    return SkillCenterApi.unwrap<MarketUpdateResult>(terminal, response.status);
  }

  /**
   * Read which market items this machine already installed, keyed by market item id.
   * @returns {Promise<MarketInstalledData>} `{items, readable}`.
   */
  async marketInstalled(): Promise<MarketInstalledData> {
    return this.request<MarketInstalledData>('market/installed');
  }

  /**
   * Install one item. The body carries identity only: the file list and the target
   * path are the host's business, never the browser's.
   * @param {MarketRef} ref - the item.
   * @returns {Promise<MarketInstallResult>} `{name, path, version, source, owner, slug, files, bytes}`.
   */
  async marketInstall(ref: MarketRef): Promise<MarketInstallResult> {
    const body: Record<string, string> = { source: ref?.source ?? '', owner: ref?.owner ?? '', slug: ref?.slug ?? '' };
    // The route validates `version` with its own grammar, so an unknown version is left
    // out entirely instead of being sent as null ("install this source's current one").
    if (typeof ref?.version === 'string' && ref.version !== '') body.version = ref.version;
    return this.request<MarketInstallResult>('market/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /**
   * Add one skill from a spec: a local directory, or a GitHub repository link.
   *
   * The body carries the spec and nothing else. One field, one classifier on the host: the
   * name, the file list, the target directory and the cloned commit are all its business,
   * and it re-derives them from the same string the reader typed.
   * @param {{spec: string}} ref - what the reader typed.
   * @returns {Promise<AddSkillResult>} `{name, path, files, bytes, source, repo, ref, commit}`.
   */
  async addSkill(ref: { spec?: string }): Promise<AddSkillResult> {
    return this.request<AddSkillResult>('add', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ spec: ref?.spec ?? '' }),
    });
  }

  /**
   * Delete one installed skill's directory and its ledger record.
   *
   * `path` is the row's own `SKILL.md`: the route re-scans and refuses the delete unless
   * the file it resolved is the one the panel is showing (AGENTS.md 6).
   * @param {{name: string, path: string}} ref - the row's name and its own `SKILL.md`.
   * @returns {Promise<RemoveSkillResult>} `{name, dir, ledger}`.
   */
  async removeSkill(ref: { name?: string; path?: string }): Promise<RemoveSkillResult> {
    return this.request<RemoveSkillResult>('remove', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: ref?.name ?? '', path: ref?.path ?? '' }),
    });
  }
}

export type { InstalledRecord };
