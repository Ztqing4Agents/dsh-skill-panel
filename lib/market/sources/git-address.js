/**
 * Index-source address parsing: the one place a user's text becomes a Git source spec.
 *
 * The rules are deliberately narrow. Only https is accepted, credentials are refused, a
 * leading `-` in any segment is refused (so nothing can ever look like a git option), and
 * private or loopback hosts are refused before any DNS lookup or git call happens. The
 * canonical form of one source is its address with the explicit ref/subdir written out;
 * the source id is a hash of that string, so two spellings of the same target are one
 * source and two refs of one repository are two.
 */
import { createHash } from 'node:crypto';

import { UPSTREAM_OWNER, isSafeRelativePath } from '../../names.js';
import { marketError } from '../errors.js';

/** Longest source address accepted. */
export const MAX_SOURCE_URL = 512;

/** The only host with GitHub-specific URL rules. */
const GITHUB_HOST = 'github.com';

/** Characters allowed in a GitHub owner or repository segment. */
const GITHUB_PART = /^[A-Za-z0-9._-]+$/;

/** Characters allowed in one generic-host path segment. */
const PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/;

/** A git ref name (branch or tag). */
const REF_PATTERN = /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/;

/** A source id shape (`src-` + 12 hex). */
export const SOURCE_ID_PATTERN = /^src-[0-9a-f]{12}$/;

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
 * Whether a ref name is a shape that may be handed to git.
 * @param {unknown} value - candidate ref.
 * @returns {boolean} true when the ref is safe.
 */
export function isValidRef(value) {
  if (typeof value !== 'string' || !REF_PATTERN.test(value)) return false;
  if (value.includes('..') || value.includes('//') || value.endsWith('/') || value.endsWith('.lock')) return false;
  return value.split('/').every((segment) => segment !== '' && !segment.startsWith('-'));
}

/**
 * Whether a subdir is a safe relative path without a `.git` segment.
 * @param {unknown} value - candidate subdir.
 * @returns {boolean} true when the subdir is safe.
 */
export function isValidSubdir(value) {
  if (typeof value !== 'string' || !isSafeRelativePath(value)) return false;
  return !value.split('/').some((segment) => segment === '.git');
}

/**
 * Expand an IPv6 literal into its eight 16-bit groups.
 * Handles `::` compression, an embedded dotted IPv4 tail and a zone suffix.
 * @param {string} raw - the literal (no brackets).
 * @returns {number[]|null} the eight groups, or null when the literal is not valid IPv6.
 */
function ipv6Groups(raw) {
  const zone = raw.indexOf('%');
  const body = zone === -1 ? raw : raw.slice(0, zone);
  const pieces = body.split('::');
  if (pieces.length > 2) return null;
  const compressed = pieces.length === 2;
  let head = pieces[0] === undefined || pieces[0] === '' ? [] : pieces[0].split(':');
  let tail = !compressed || pieces[1] === undefined || pieces[1] === '' ? [] : pieces[1].split(':');
  // A dotted IPv4 tail can only close the whole address, so it lives in the last part.
  const closing = compressed ? tail : head;
  const last = closing[closing.length - 1];
  if (last !== undefined && last.includes('.')) {
    const octets = last.split('.').map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;
    const groups = [
      ((octets[0] * 256) + octets[1]).toString(16),
      ((octets[2] * 256) + octets[3]).toString(16),
    ];
    if (compressed) tail = [...tail.slice(0, -1), ...groups];
    else head = [...head.slice(0, -1), ...groups];
  }
  let all;
  if (compressed) {
    if (head.length + tail.length >= 8) return null;
    all = [...head, ...Array.from({ length: 8 - head.length - tail.length }, () => '0'), ...tail];
  } else {
    all = head;
  }
  if (all.length !== 8) return null;
  const groups = all.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? Number.parseInt(group, 16) : Number.NaN));
  return groups.some((group) => Number.isNaN(group)) ? null : groups;
}

/**
 * Whether an IPv4 or IPv6 literal is a private, loopback or link-local address.
 * @param {unknown} value - address literal, with or without IPv6 brackets.
 * @returns {boolean} true for the refused ranges.
 */
export function isPrivateAddress(value) {
  if (typeof value !== 'string') return false;
  let ip = value.trim().toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  if (ip === '') return false;
  if (ip.includes(':')) {
    const groups = ipv6Groups(ip);
    if (groups === null) return false;
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
    const ipv4Of = (high, low) => `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      // `::` and `::1` are the unspecified address and loopback; the rest of `::/96`
      // carries an IPv4 in its last 32 bits, judged by the IPv4 rules below.
      if (g6 === 0 && g7 === 0) return true;
      if (g6 === 0 && g7 === 1) return true;
      return isPrivateAddress(ipv4Of(g6, g7));
    }
    // IPv4-mapped `::ffff:a.b.c.d` (which the URL parser normalizes to hex groups) and
    // IPv4-translated `::ffff:0:a.b.c.d` both carry the IPv4 in the last 32 bits.
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      return isPrivateAddress(ipv4Of(g6, g7));
    }
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
      return isPrivateAddress(ipv4Of(g6, g7));
    }
    if ((g0 & 0xfe00) === 0xfc00) return true;
    if ((g0 & 0xffc0) === 0xfe80) return true;
    return false;
  }
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return false;
  const [a, b] = octets;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Whether a hostname is a private literal: localhost, *.localhost, *.local or a private IP.
 * @param {unknown} host - hostname.
 * @returns {boolean} true when the host must not be contacted.
 */
export function isPrivateHostLiteral(host) {
  if (typeof host !== 'string') return false;
  let value = host.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  if (value === '') return false;
  if (value === 'localhost' || value.endsWith('.localhost') || value.endsWith('.local')) return true;
  return isPrivateAddress(value);
}

/**
 * Whether an owner value is a shape the identity checks accept.
 * @param {unknown} value - candidate owner.
 * @returns {boolean} true when the owner passes UPSTREAM_OWNER and has no `..`.
 */
function validOwner(value) {
  return typeof value === 'string' && UPSTREAM_OWNER.test(value) && !value.includes('..');
}

/**
 * Strip one trailing `.git` suffix.
 * @param {string} value - repository segment.
 * @returns {string} the segment without `.git`.
 */
function stripGit(value) {
  return value.endsWith('.git') ? value.slice(0, -4) : value;
}

/**
 * Build one canonical source spec.
 * @param {string} host - lowercase hostname.
 * @param {string[]} segments - decoded path segments.
 * @param {string} ref - explicit ref, or `''`.
 * @param {string} subdir - explicit subdir, or `''`.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 */
function makeSpec(host, segments, ref, subdir) {
  const url = `https://${host}/${segments.join('/')}`;
  let owner;
  if (host === GITHUB_HOST) {
    const first = segments[0] ?? '';
    owner = validOwner(first) ? first : 'repo';
  } else {
    const first = segments[0] ?? '';
    const last = segments[segments.length - 1] ?? '';
    owner = validOwner(first) ? first : (validOwner(last) ? last : 'repo');
  }
  return { url, ref, subdir, owner };
}

/**
 * Parse a GitHub path into a spec.
 * @param {string[]} segments - decoded path segments.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 */
function parseGithub(segments) {
  if (segments.length < 2) throw invalid('a GitHub address needs an owner and a repository');
  const ownerRaw = segments[0] ?? '';
  const repoRaw = segments[1] ?? '';
  if (!GITHUB_PART.test(ownerRaw) || !GITHUB_PART.test(repoRaw)) {
    throw invalid('the GitHub owner or repository contains unsupported characters');
  }
  if (ownerRaw.startsWith('-') || repoRaw.startsWith('-') || ownerRaw.includes('..') || repoRaw.includes('..')) {
    throw invalid('the GitHub owner or repository is not a valid segment');
  }
  const repo = stripGit(repoRaw);
  if (repo === '' || repo === '.' || repo === '..') throw invalid('the GitHub repository name is empty');
  const owner = ownerRaw.toLowerCase();
  const rest = segments.slice(2);
  if (rest.length === 0) return makeSpec(GITHUB_HOST, [owner, repo.toLowerCase()], '', '');
  if (rest[0] !== 'tree' || rest.length < 2) {
    throw invalid('a GitHub sub path must be /tree/<ref>[/<subdir>]');
  }
  const ref = rest[1] ?? '';
  const subdir = rest.slice(2).join('/');
  if (!isValidRef(ref)) throw invalid('the ref is not a valid git ref name');
  if (subdir !== '' && !isValidSubdir(subdir)) throw invalid('the sub directory is not a safe relative path');
  return makeSpec(GITHUB_HOST, [owner, repo.toLowerCase()], ref, subdir);
}

/**
 * Parse a generic host path into a spec; the path must end in `.git`.
 * @param {string} host - lowercase hostname.
 * @param {string[]} segments - decoded path segments.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 */
function parseGeneric(host, segments) {
  if (segments.length === 0) throw marketError('E_SOURCE_NOT_GIT', 'the address is not a git repository');
  const last = segments[segments.length - 1] ?? '';
  if (!last.endsWith('.git')) throw marketError('E_SOURCE_NOT_GIT', 'only git repository addresses are supported');
  for (const segment of segments) {
    if (!PATH_SEGMENT.test(segment) || segment.startsWith('-')) {
      throw invalid('the repository path contains unsupported characters');
    }
  }
  const repo = stripGit(last);
  if (repo === '' || repo === '.' || repo === '..') throw invalid('the repository name is empty');
  const path = [...segments.slice(0, -1), repo];
  return makeSpec(host, path, '', '');
}

/**
 * Parse one https URL into a spec.
 * @param {string} raw - the trimmed input.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 */
function parseUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalid('the address could not be parsed');
  }
  if (parsed.protocol !== 'https:') {
    throw forbidden('only https addresses are supported');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw forbidden('addresses must not carry a username or password');
  }
  if (raw.includes('?') || raw.includes('#') || parsed.search !== '' || parsed.hash !== '') {
    throw invalid('the address must not carry a query or fragment');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '' || host.startsWith('-') || host.includes('..')) throw invalid('the host is not valid');
  if (isPrivateHostLiteral(host)) throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
  const rawSegments = parsed.pathname.split('/').slice(1);
  if (rawSegments.length > 0 && rawSegments[rawSegments.length - 1] === '') rawSegments.pop();
  const segments = rawSegments.map((segment) => {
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
  if (host === GITHUB_HOST) return parseGithub(segments);
  return parseGeneric(host, segments);
}

/**
 * Parse one user input into a canonical Git source spec.
 *
 * Accepted shapes: `owner/repo`, `https://github.com/owner/repo(.git)`,
 * `https://github.com/owner/repo/tree/<ref>[/<subdir>]` and
 * `https://<host>/<path>.git`.
 * @param {unknown} text - the user input.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 * @throws {import('../errors.js').MarketError} with one of the E_SOURCE_* codes.
 */
export function parseSourceInput(text) {
  if (typeof text !== 'string') throw invalid('the source address must be a string');
  const raw = text.trim();
  if (raw === '') throw invalid('the source address is empty');
  if (raw.length > MAX_SOURCE_URL) throw invalid('the source address is too long');
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) throw invalid('the source address contains whitespace or control characters');
  if (raw.includes('://')) return parseUrl(raw);
  if (raw.startsWith('git@') || raw.includes('@')) {
    throw forbidden('only https addresses are supported');
  }
  const parts = raw.split('/');
  if (parts.length !== 2) throw invalid('expected owner/repo or an https git address');
  const ownerRaw = parts[0] ?? '';
  const repoRaw = parts[1] ?? '';
  if (!GITHUB_PART.test(ownerRaw) || !GITHUB_PART.test(repoRaw)) {
    throw invalid('the GitHub owner or repository contains unsupported characters');
  }
  if (ownerRaw.startsWith('-') || repoRaw.startsWith('-') || ownerRaw.includes('..') || repoRaw.includes('..')) {
    throw invalid('the GitHub owner or repository is not a valid segment');
  }
  const repo = stripGit(repoRaw);
  if (repo === '' || repo === '.' || repo === '..') throw invalid('the GitHub repository name is empty');
  return makeSpec(GITHUB_HOST, [ownerRaw.toLowerCase(), repo.toLowerCase()], '', '');
}

/**
 * The canonical URL of one spec: the normalized repository URL with any explicit
 * ref/subdir written out. Two equivalent spellings of the same target share it, and
 * it is what the deterministic source id hashes.
 * @param {{url: string, ref?: string, subdir?: string}} spec - the spec.
 * @returns {string} the canonical URL.
 */
export function canonicalUrlOf(spec) {
  const url = typeof spec?.url === 'string' ? spec.url : '';
  const ref = typeof spec?.ref === 'string' ? spec.ref : '';
  const subdir = typeof spec?.subdir === 'string' ? spec.subdir : '';
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    host = '';
  }
  if (host === GITHUB_HOST) {
    return `${url}${ref === '' ? '' : `/tree/${ref}`}${subdir === '' ? '' : `/${subdir}`}`;
  }
  return `${url}${ref === '' ? '' : `@${ref}`}${subdir === '' ? '' : `#${subdir}`}`;
}

/**
 * The deterministic id of one source: `src-` plus the first 12 hex digits of the
 * SHA-256 of its canonical URL.
 * @param {{url: string, ref?: string, subdir?: string}} spec - the spec.
 * @returns {string} the source id.
 */
export function sourceIdOf(spec) {
  const digest = createHash('sha256').update(canonicalUrlOf(spec), 'utf8').digest('hex');
  return `src-${digest.slice(0, 12)}`;
}

/**
 * The owner (identity namespace) of one spec.
 * @param {{url: string, owner?: string}} spec - the spec.
 * @returns {string} the owner.
 */
export function ownerOf(spec) {
  if (typeof spec?.owner === 'string' && validOwner(spec.owner)) return spec.owner;
  const url = typeof spec?.url === 'string' ? spec.url : '';
  let host = '';
  let path = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase();
    path = parsed.pathname.replace(/^\//, '');
  } catch {
    return 'repo';
  }
  const segments = path.split('/').filter(Boolean);
  if (host === GITHUB_HOST) {
    const owner = segments[0] ?? '';
    return validOwner(owner) ? owner : 'repo';
  }
  const first = segments[0] ?? '';
  const last = segments[segments.length - 1] ?? '';
  if (validOwner(first)) return first;
  if (validOwner(last)) return last;
  return 'repo';
}

/**
 * The display label of one spec: `owner/repo` (GitHub) or `<host>/<path>`, plus
 * `@<ref>` and `#<subdir>` when explicit.
 * @param {{url: string, ref?: string, subdir?: string}} spec - the spec.
 * @returns {string} the label.
 */
export function labelOf(spec) {
  const url = typeof spec?.url === 'string' ? spec.url : '';
  let host = '';
  let path = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase();
    path = parsed.pathname.replace(/^\//, '');
  } catch {
    return url;
  }
  const base = host === GITHUB_HOST ? path : `${host}/${path}`;
  const ref = typeof spec?.ref === 'string' ? spec.ref : '';
  const subdir = typeof spec?.subdir === 'string' ? spec.subdir : '';
  return `${base}${ref === '' ? '' : `@${ref}`}${subdir === '' ? '' : `#${subdir}`}`;
}

/**
 * The address shown for one source in the dialog: the canonical URL.
 * @param {{url: string, ref?: string, subdir?: string}} spec - the spec.
 * @returns {string} the address.
 */
export function addressOf(spec) {
  return canonicalUrlOf(spec);
}
