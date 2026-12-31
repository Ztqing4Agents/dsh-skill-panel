/**
 * JSON index fetching: probe candidates, follow at most three validated redirects, parse the
 * index document, and fetch one skill file.
 *
 * Every hop validates https, refuses credentials and asks the injected host guard whether the
 * host is public, so a DNS rebinding or a redirect to an internal address is refused before
 * any bytes are requested. Sizes are pinned by the caller's ceiling (`getRaw` aborts a body
 * over it); status codes are mapped onto the market vocabulary.
 */
import { isSafeRelativePath, isSkillName } from '../../names.js';
import { marketError } from '../errors.js';
import { canonicalJsonUrl, parseJsonSource } from './json-address.js';
import { isPrivateHostLiteral } from './git-address.js';

/** Largest index JSON accepted. */
export const MAX_INDEX_BYTES = 1024 * 1024;

/** Largest single skill file accepted. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Most skills one JSON index may list. */
export const MAX_INDEX_SKILLS = 200;

/** Most files one JSON skill may list. */
export const MAX_SKILL_FILES = 200;

/** Largest total size of one JSON skill. */
export const MAX_SKILL_BYTES = 20 * 1024 * 1024;

/** Budget for one index request. */
export const INDEX_TIMEOUT_MS = 10000;

/** Budget for one skill file request. */
export const FILE_TIMEOUT_MS = 30000;

/** Budget for one connection (TLS handshake included). */
export const JSON_CONNECT_TIMEOUT_MS = 5000;

/** Redirect hops a JSON request may follow. */
export const MAX_JSON_REDIRECTS = 3;

/** Statuses that are a redirect. */
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** A digest in the shape the RFC publishes. */
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** The skill entry file. */
const SKILL_FILE = 'SKILL.md';

/**
 * Read the `location` header case-insensitively.
 * @param {Record<string, any>} headers - response headers.
 * @returns {string} the location, or `''`.
 */
function locationOf(headers) {
  if (typeof headers !== 'object' || headers === null) return '';
  const direct = headers.location ?? headers.Location;
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct) && typeof direct[0] === 'string') return direct[0].trim();
  return '';
}

/**
 * Normalize a response body to a Buffer.
 * @param {unknown} body - whatever `getRaw` returned.
 * @returns {Buffer} the bytes.
 */
function bytesOf(body) {
  if (Buffer.isBuffer(body)) return body;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  return Buffer.alloc(0);
}

/**
 * Validate one URL before a request is made.
 * @param {string} url - absolute URL.
 * @param {boolean} redirect - whether this hop came from a redirect.
 * @param {(url: string) => Promise<void>} assertPublicHost - host guard.
 * @returns {Promise<void>} resolves when the hop is allowed.
 */
async function validateHop(url, redirect, assertPublicHost) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw marketError(redirect ? 'E_SOURCE_REDIRECT' : 'E_SOURCE_INPUT_INVALID', 'the address could not be parsed');
  }
  const reject = (message) => marketError(redirect ? 'E_SOURCE_REDIRECT' : 'E_SOURCE_INPUT_INVALID', message);
  if (parsed.protocol !== 'https:') throw reject('only https addresses are supported');
  if (parsed.username !== '' || parsed.password !== '') throw reject('addresses must not carry a username or password');
  if (isPrivateHostLiteral(parsed.hostname.toLowerCase())) {
    throw redirect
      ? marketError('E_SOURCE_REDIRECT', 'the redirect points at a private or loopback address')
      : marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
  }
  try {
    await assertPublicHost(url);
  } catch (error) {
    const code = typeof error === 'object' && error !== null ? /** @type {any} */ (error).code : undefined;
    if (redirect && code === 'E_SOURCE_PRIVATE_ADDRESS') {
      throw marketError('E_SOURCE_REDIRECT', 'the redirect points at a private or loopback address');
    }
    throw error;
  }
}

/**
 * Parse one index document into skill entries.
 *
 * Both RFC shapes are accepted: v0.2.0 entries carrying `type: 'skill-md'` and a `url`, and
 * v0.1.0 entries carrying a `files` list with `SKILL.md`. Archive entries and anything ill
 * shaped are skipped; a document with no usable entry is `E_SOURCE_INDEX_EMPTY`.
 * @param {unknown} doc - the parsed JSON document.
 * @param {string} indexUrl - the URL the document came from.
 * @returns {{indexUrl: string, skills: {name: string, description: string, url: string,
 *   digest: string|null, files: string[]}[]}} the parsed index.
 * @throws {import('../errors.js').MarketError} E_SOURCE_INDEX_INVALID / E_SOURCE_TOO_LARGE /
 *   E_SOURCE_INDEX_EMPTY.
 */
export function parseIndexDocument(doc, indexUrl) {
  let document = doc;
  if (typeof document === 'string') {
    try {
      document = JSON.parse(document);
    } catch {
      throw marketError('E_SOURCE_INDEX_INVALID', 'the index body is not JSON');
    }
  }
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    throw marketError('E_SOURCE_INDEX_INVALID', 'the index document is not an object');
  }
  const rawSkills = /** @type {{skills?: unknown}} */ (document).skills;
  if (!Array.isArray(rawSkills)) {
    throw marketError('E_SOURCE_INDEX_INVALID', 'the index document carries no skills array');
  }
  if (rawSkills.length > MAX_INDEX_SKILLS) {
    throw marketError('E_SOURCE_TOO_LARGE', `the index lists more than ${MAX_INDEX_SKILLS} skills`);
  }
  const canonicalIndex = canonicalJsonUrl(indexUrl) || indexUrl;
  const baseUrl = new URL(indexUrl);
  baseUrl.pathname = baseUrl.pathname.replace(/[^/]*$/, '');
  const baseHref = baseUrl.toString();
  const skills = [];
  const seen = new Set();
  for (const raw of rawSkills) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
    const entry = /** @type {Record<string, unknown>} */ (raw);
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (name === '' || !isSkillName(name)) continue;
    if (seen.has(name)) continue;
    const description = typeof entry.description === 'string' ? entry.description.trim().slice(0, 400) : '';
    const skill = entry.type === 'skill-md'
      ? parseV2Entry(entry, name, description, indexUrl)
      : parseV1Entry(entry, name, description, baseHref);
    if (skill === null) continue;
    seen.add(name);
    skills.push(skill);
  }
  if (skills.length === 0) {
    throw marketError('E_SOURCE_INDEX_EMPTY', 'the index has no usable skill entries');
  }
  return { indexUrl: canonicalIndex, skills };
}

/**
 * Parse one v0.2.0 entry (`type: 'skill-md'`, `url`, optional `digest`).
 * @param {Record<string, unknown>} entry - the raw entry.
 * @param {string} name - the validated skill name.
 * @param {string} description - the entry description.
 * @param {string} indexUrl - the index URL (relative `url` base).
 * @returns {{name: string, description: string, url: string, digest: string|null,
 *   files: string[]}|null} the entry, or null to skip.
 */
function parseV2Entry(entry, name, description, indexUrl) {
  const rawUrl = typeof entry.url === 'string' ? entry.url.trim() : '';
  if (rawUrl === '' || rawUrl.startsWith('-')) return null;
  let resolved;
  try {
    resolved = new URL(rawUrl, indexUrl);
  } catch {
    return null;
  }
  if (resolved.protocol !== 'https:') return null;
  if (resolved.username !== '' || resolved.password !== '') return null;
  if (isPrivateHostLiteral(resolved.hostname.toLowerCase())) return null;
  const digest = typeof entry.digest === 'string' && DIGEST.test(entry.digest.trim())
    ? entry.digest.trim().toLowerCase()
    : null;
  const href = resolved.toString();
  return {
    name,
    description,
    url: href,
    digest,
    files: [SKILL_FILE],
  };
}

/**
 * Parse one v0.1.0 entry (`files: ['SKILL.md', ...]`) relative to the index base.
 * @param {Record<string, unknown>} entry - the raw entry.
 * @param {string} name - the validated skill name.
 * @param {string} description - the entry description.
 * @param {string} baseHref - the index base directory (with trailing slash).
 * @returns {{name: string, description: string, url: string, digest: string|null,
 *   files: string[]}|null} the entry, or null to skip.
 */
function parseV1Entry(entry, name, description, baseHref) {
  if (!Array.isArray(entry.files)) return null;
  const rawFiles = entry.files;
  if (rawFiles.length === 0 || rawFiles.length > MAX_SKILL_FILES) return null;
  if (!rawFiles.includes(SKILL_FILE)) return null;
  let skillBase;
  try {
    skillBase = new URL(`${name}/`, baseHref);
  } catch {
    return null;
  }
  const skillBaseHref = skillBase.toString();
  const files = [];
  const resolvedUrls = {};
  for (const rawPath of rawFiles) {
    if (typeof rawPath !== 'string' || !isSafeRelativePath(rawPath)) return null;
    if (Object.hasOwn(resolvedUrls, rawPath)) return null;
    let resolved;
    try {
      resolved = new URL(rawPath, skillBaseHref);
    } catch {
      return null;
    }
    if (!resolved.toString().startsWith(skillBaseHref)) return null;
    if (resolved.protocol !== 'https:') return null;
    files.push(rawPath);
    resolvedUrls[rawPath] = resolved.toString();
  }
  const url = resolvedUrls[SKILL_FILE];
  if (typeof url !== 'string') return null;
  return { name, description, url, digest: null, files };
}

/**
 * Build the JSON fetcher.
 * @param {{http: {getRaw: Function}, assertPublicHost: (url: string) => Promise<void>}} options -
 *   the injected raw HTTP client and the host guard.
 * @returns {{probe: Function, fetchIndex: Function, fetchFile: Function, parseIndexDocument: Function}}
 *   the fetcher.
 */
export function createJsonFetcher({ http, assertPublicHost }) {
  const guard = typeof assertPublicHost === 'function' ? assertPublicHost : async () => {};

  /**
   * Perform one GET, following validated redirects.
   * @param {string} url - absolute URL.
   * @param {{maxBytes: number, timeoutMs: number}} options - size and time budget.
   * @param {{kind: 'index'|'file'}} mode - status mapping family.
   * @returns {Promise<{status: number, headers: Record<string, any>, body: Buffer, url: string}>}
   *   the final response.
   */
  async function fetchWithRedirects(url, options, mode) {
    let current = url;
    let hops = 0;
    for (;;) {
      await validateHop(current, hops > 0, guard);
      let response;
      try {
        response = await http.getRaw(current, {
          maxBytes: options.maxBytes,
          timeoutMs: options.timeoutMs,
          connectTimeoutMs: JSON_CONNECT_TIMEOUT_MS,
        });
      } catch (error) {
        const code = typeof error === 'object' && error !== null ? /** @type {any} */ (error).code : undefined;
        if (code === 'E_SOURCE_TOO_LARGE' || code === 'E_SOURCE_TIMEOUT' || code === 'E_SOURCE_UNAVAILABLE'
          || code === 'E_SOURCE_REDIRECT') {
          throw error;
        }
        throw marketError('E_SOURCE_UNAVAILABLE', error instanceof Error ? error.message : 'the source could not be reached');
      }
      const status = typeof response?.status === 'number' ? response.status : 0;
      const headers = typeof response?.headers === 'object' && response.headers !== null ? response.headers : {};
      if (REDIRECT_STATUS.has(status)) {
        const location = locationOf(headers);
        if (location === '') throw marketError('E_SOURCE_REDIRECT', 'the redirect carries no location');
        if (hops >= MAX_JSON_REDIRECTS) throw marketError('E_SOURCE_REDIRECT', `more than ${MAX_JSON_REDIRECTS} redirects`);
        let next;
        try {
          next = new URL(location, current);
        } catch {
          throw marketError('E_SOURCE_REDIRECT', 'the redirect location is not a URL');
        }
        if (next.protocol !== 'https:' || next.username !== '' || next.password !== '') {
          throw marketError('E_SOURCE_REDIRECT', 'the redirect leaves https or carries credentials');
        }
        current = next.toString();
        hops += 1;
        continue;
      }
      if (status >= 300 && status < 400) {
        throw marketError('E_SOURCE_REDIRECT', `unsupported redirect status ${status}`);
      }
      if (status >= 200 && status < 300) {
        const body = bytesOf(response?.body);
        if (body.length > options.maxBytes) {
          throw marketError('E_SOURCE_TOO_LARGE', `response exceeds ${options.maxBytes} bytes`);
        }
        return { status, headers, body, url: current };
      }
      if (mode.kind === 'index') {
        if (status === 404 || status === 410) {
          throw marketError('E_SOURCE_INDEX_INVALID', `the index answered ${status}`);
        }
        if (status === 429 || status >= 500) {
          throw marketError('E_SOURCE_UNAVAILABLE', `the source answered ${status}`);
        }
        throw marketError('E_SOURCE_INDEX_INVALID', `the index request was refused (${status})`);
      }
      throw marketError('E_SOURCE_UNAVAILABLE', `the file request answered ${status}`);
    }
  }

  /**
   * Fetch and parse one index URL.
   * @param {string} url - the index URL.
   * @returns {Promise<{indexUrl: string, skills: object[]}>} the parsed index.
   */
  async function fetchIndex(url) {
    const response = await fetchWithRedirects(
      url,
      { maxBytes: MAX_INDEX_BYTES, timeoutMs: INDEX_TIMEOUT_MS },
      { kind: 'index' },
    );
    let document;
    try {
      document = JSON.parse(response.body.toString('utf8'));
    } catch {
      throw marketError('E_SOURCE_INDEX_INVALID', 'the index body is not JSON');
    }
    return parseIndexDocument(document, response.url);
  }

  /**
   * Probe one input: direct `.json` URL or the two well-known locations in order.
   * @param {string|{candidates?: string[]}} input - user input or its parsed spec.
   * @returns {Promise<{indexUrl: string, skills: object[]}>} the first usable index.
   */
  async function probe(input) {
    let candidates;
    if (typeof input === 'string') {
      candidates = parseJsonSource(input).candidates;
    } else if (Array.isArray(input?.candidates)) {
      candidates = input.candidates;
    } else {
      throw marketError('E_SOURCE_INPUT_INVALID', 'the probe needs an address');
    }
    let emptyError = null;
    let lastError = null;
    for (const candidate of candidates) {
      try {
        return await fetchIndex(candidate);
      } catch (error) {
        const code = typeof error === 'object' && error !== null ? /** @type {any} */ (error).code : undefined;
        if (code === 'E_SOURCE_INDEX_EMPTY') {
          emptyError = error;
          continue;
        }
        if (code === 'E_SOURCE_INDEX_INVALID') {
          lastError = error;
          continue;
        }
        throw error;
      }
    }
    if (emptyError !== null) throw emptyError;
    throw lastError ?? marketError('E_SOURCE_INDEX_INVALID', 'no usable skill index was found at this address');
  }

  /**
   * Fetch one skill file.
   * @param {string} url - absolute file URL.
   * @param {{maxBytes?: number, timeoutMs?: number}} [options] - overrides.
   * @returns {Promise<Buffer>} the bytes.
   */
  async function fetchFile(url, options = {}) {
    const maxBytes = Number.isInteger(options.maxBytes) ? options.maxBytes : MAX_FILE_BYTES;
    const timeoutMs = Number.isInteger(options.timeoutMs) ? options.timeoutMs : FILE_TIMEOUT_MS;
    const response = await fetchWithRedirects(url, { maxBytes, timeoutMs }, { kind: 'file' });
    return response.body;
  }

  return { probe, fetchIndex, fetchFile, parseIndexDocument };
}
