/**
 * JSON index source addresses: input validation, probe candidates, canonical URL, id and owner.
 *
 * A non-Git `https://` address is a JSON index source. A path ending in `.json` is fetched
 * as-is; any other path probes the two RFC index locations in order (v0.2.0 first, then
 * v0.1.0). The source id and the owner handle are both deterministic functions of the final
 * canonical index URL, so two spellings of one site are one source.
 */
import { createHash } from 'node:crypto';

import { UPSTREAM_OWNER } from '../../names.js';
import { marketError } from '../errors.js';
import { MAX_SOURCE_URL, isPrivateHostLiteral, parseSourceInput } from './git-address.js';

/** How long a JSON index snapshot is considered fresh. */
export const JSON_INDEX_TTL_MS = 5 * 60 * 1000;

/** RFC v0.2.0 discovery location. */
export const JSON_INDEX_PATH_V2 = '/.well-known/agent-skills/index.json';

/** RFC v0.1.0 discovery location. */
export const JSON_INDEX_PATH_V1 = '/.well-known/skills/index.json';

/** The only host whose addresses are Git-only. */
const GITHUB_HOST = 'github.com';

/** The deterministic id shape (`src-` + 12 hex). */
const SOURCE_ID = /^src-[0-9a-f]{12}$/;

/**
 * Build one invalid-input error.
 * @param {string} message - English developer note.
 * @returns {import('../errors.js').MarketError} the error.
 */
function invalid(message) {
  return marketError('E_SOURCE_INPUT_INVALID', message);
}

/**
 * Build one forbidden-scheme error.
 * @param {string} message - English developer note.
 * @returns {import('../errors.js').MarketError} the error.
 */
function forbidden(message) {
  return marketError('E_SOURCE_SCHEME_FORBIDDEN', message);
}

/**
 * Decode and validate the path segments of one URL.
 * @param {string} pathname - URL pathname.
 * @returns {string[]} the decoded segments.
 * @throws {import('../errors.js').MarketError} with code E_SOURCE_INPUT_INVALID.
 */
function pathSegmentsOf(pathname) {
  const rawSegments = pathname.split('/').slice(1);
  if (rawSegments.length > 0 && rawSegments[rawSegments.length - 1] === '') rawSegments.pop();
  return rawSegments.map((segment) => {
    if (segment === '') throw invalid('the path contains an empty segment');
    let decoded;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw invalid('the path contains an invalid percent escape');
    }
    if (decoded === '' || decoded.includes('/') || decoded.includes('\\') || /[\u0000-\u001f\u007f]/.test(decoded)) {
      throw invalid('a decoded path segment is not usable');
    }
    if (decoded === '.' || decoded === '..' || decoded.startsWith('-')) {
      throw invalid('a path segment is not allowed');
    }
    return decoded;
  });
}

/**
 * Parse one user input into a JSON index spec.
 *
 * Accepted shapes: `https://<host>[/<path>]` where the host is not GitHub and the path does
 * not end in `.git`. A `.json` path is fetched directly; any other path produces the two
 * well-known probe candidates for the origin. A fragment is discarded, a query is refused,
 * credentials and private literals are refused.
 * @param {unknown} text - the user input.
 * @returns {{kind: 'json', inputUrl: string, host: string, direct: boolean, candidates: string[]}}
 *   the spec.
 * @throws {import('../errors.js').MarketError} with one of the E_SOURCE_* codes.
 */
export function parseJsonSource(text) {
  if (typeof text !== 'string') throw invalid('the source address must be a string');
  const raw = text.trim();
  if (raw === '') throw invalid('the source address is empty');
  if (raw.length > MAX_SOURCE_URL) throw invalid('the source address is too long');
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) throw invalid('the source address contains whitespace or control characters');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalid('the address could not be parsed');
  }
  if (parsed.protocol !== 'https:') throw forbidden('only https addresses are supported');
  if (parsed.username !== '' || parsed.password !== '') {
    throw forbidden('addresses must not carry a username or password');
  }
  if (parsed.search !== '' || raw.includes('?')) throw invalid('the address must not carry a query string');
  const host = parsed.hostname.toLowerCase();
  if (host === '' || host.startsWith('-') || host.includes('..')) throw invalid('the host is not valid');
  if (isPrivateHostLiteral(host)) {
    throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
  }
  if (host === GITHUB_HOST) throw invalid('a GitHub address is a git repository, not a JSON index');
  const segments = pathSegmentsOf(parsed.pathname);
  const hostPort = parsed.port === '' ? host : `${host}:${parsed.port}`;
  const origin = `https://${hostPort}`;
  const path = segments.join('/');
  const inputUrl = path === '' ? origin : `${origin}/${path}`;
  const direct = path !== '' && (segments[segments.length - 1] ?? '').endsWith('.json');
  const candidates = direct
    ? [inputUrl]
    : [`${origin}${JSON_INDEX_PATH_V2}`, `${origin}${JSON_INDEX_PATH_V1}`];
  return { kind: 'json', inputUrl, host, direct, candidates };
}

/**
 * Whether one text looks like a JSON candidate the Git parser refused only for a fragment.
 * @param {string} text - raw user input.
 * @returns {boolean} true when the JSON reading should be attempted.
 */
function looksLikeJsonCandidate(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('https://')) return false;
  const withoutFragment = trimmed.split('#')[0] ?? '';
  let parsed;
  try {
    parsed = new URL(withoutFragment);
  } catch {
    return false;
  }
  if (parsed.hostname.toLowerCase() === GITHUB_HOST) return false;
  return !parsed.pathname.endsWith('.git');
}

/**
 * Parse one user input into either a Git spec or a JSON spec.
 *
 * The Git parser runs first (Phase 1 behaviour unchanged). Only when it says "not a git
 * repository" does the JSON reading apply; a fragment is discarded for a JSON candidate,
 * which the Git parser refuses before it can answer that way.
 * @param {unknown} text - the user input.
 * @returns {{kind: 'git', spec: {url: string, ref: string, subdir: string, owner: string}}
 *   | {kind: 'json', spec: {kind: 'json', inputUrl: string, host: string, direct: boolean,
 *   candidates: string[]}}} the parsed source.
 * @throws {import('../errors.js').MarketError} with one of the E_SOURCE_* codes.
 */
export function parseSourceText(text) {
  try {
    return { kind: 'git', spec: parseSourceInput(text) };
  } catch (error) {
    const code = typeof error === 'object' && error !== null ? /** @type {any} */ (error).code : undefined;
    if (code === 'E_SOURCE_NOT_GIT') return { kind: 'json', spec: parseJsonSource(text) };
    if (code === 'E_SOURCE_INPUT_INVALID' && typeof text === 'string' && text.includes('#')
      && looksLikeJsonCandidate(text)) {
      try {
        return { kind: 'json', spec: parseJsonSource(text) };
      } catch {
        // Fall through to the Git parser's own refusal.
      }
    }
    throw error;
  }
}

/**
 * The canonical form of one JSON index URL: lowercase host, default port dropped, trailing
 * slash removed (the root path keeps its `/`).
 * @param {unknown} url - candidate index URL.
 * @returns {string} the canonical URL, or `''` when the value is not usable.
 */
export function canonicalJsonUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username !== '' || parsed.password !== '') return '';
  const host = parsed.hostname.toLowerCase();
  if (host === '' || isPrivateHostLiteral(host)) return '';
  const hostPort = parsed.port === '' ? host : `${host}:${parsed.port}`;
  let path = parsed.pathname;
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  if (path === '') path = '/';
  return `https://${hostPort}${path}`;
}

/**
 * The deterministic id of one JSON source: `src-` plus the first 12 hex digits of the
 * SHA-256 of its canonical index URL.
 * @param {unknown} url - the final index URL.
 * @returns {string} the source id, or `''` when the URL is not usable.
 */
export function jsonSourceIdOf(url) {
  const canonical = canonicalJsonUrl(url);
  if (canonical === '') return '';
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');
  const id = `src-${digest.slice(0, 12)}`;
  return SOURCE_ID.test(id) ? id : '';
}

/**
 * The owner (identity namespace) of one JSON source: the lowercase host without `www.`
 * when it passes UPSTREAM_OWNER, otherwise `json-` plus 12 hex of the host's SHA-256.
 * @param {unknown} url - the final index URL.
 * @returns {string} the owner handle.
 */
export function jsonOwnerOf(url) {
  let host = '';
  try {
    host = new URL(String(url)).hostname.toLowerCase();
  } catch {
    host = '';
  }
  if (host.startsWith('www.')) host = host.slice(4);
  if (host !== '' && host.length <= 64 && UPSTREAM_OWNER.test(host) && !host.includes('..')) return host;
  const digest = createHash('sha256').update(host, 'utf8').digest('hex');
  return `json-${digest.slice(0, 12)}`;
}

/**
 * The display label of one JSON source: its owner handle.
 * @param {unknown} url - the final index URL.
 * @returns {string} the label.
 */
export function jsonLabelOf(url) {
  return jsonOwnerOf(url);
}
