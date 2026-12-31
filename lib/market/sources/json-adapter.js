/**
 * The MarketSource adapter for one JSON index source.
 *
 * Read paths come from the per-source index cache (`json-cache/<id>/index.json`); the cache
 * decides when to refetch, and degrades to the last snapshot when the remote is temporarily
 * unreachable. Only `versions` and `refresh=1` force a refetch.
 *
 * A JSON skill is a list of files by URL: `plan` fetches every file, verifies the v0.2.0
 * digest when one is declared, and synthesizes frontmatter when the SKILL.md came without
 * it; `fetchFile` repeats the same transformation on the same raw bytes, so the size and
 * sha256 the plan promised are the bytes the installer writes.
 */
import { createHash } from 'node:crypto';

import { parseFrontmatter } from '../../frontmatter.js';
import { isSafeRelativePath, isSkillName } from '../../names.js';
import { marketError } from '../errors.js';
import { overviewOf } from '../normalize.js';
import { encodeCursor, pageOf } from '../query.js';
import { FILE_TIMEOUT_MS, MAX_FILE_BYTES } from './json-fetch.js';

/** Most files one skill package may carry. */
export const MAX_FILES = 200;

/** Largest total package size accepted. */
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

/** Longest description kept in a synthesized frontmatter block. */
export const MAX_DESCRIPTION = 400;

/** The entry file every skill package must carry. */
const SKILL_FILE = 'SKILL.md';

/** Strict SemVer without build metadata, so `+<8hex>` stays the one build suffix. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;

/** The version grammar the market routes accept. */
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;

/** The frontmatter fence. */
const FENCE = '---';

/**
 * Find the closing fence line of a closed frontmatter block.
 * @param {string} text - whole file text.
 * @returns {{openingStart: number, closeLineStart: number, eol: string, blockLines: string[]}|null}
 *   block facts, or null when the text does not open with a closed frontmatter block.
 */
function blockOf(text) {
  const offset = text.startsWith('\ufeff') ? 1 : 0;
  const opening = text.slice(offset);
  if (!opening.startsWith(`${FENCE}\n`) && !opening.startsWith(`${FENCE}\r\n`)) return null;
  const firstBreak = opening.indexOf('\n');
  const eol = firstBreak > 0 && opening[firstBreak - 1] === '\r' ? '\r\n' : '\n';
  const lines = [];
  let cursor = firstBreak + 1;
  while (cursor <= opening.length) {
    const breakAt = opening.indexOf('\n', cursor);
    const lineEnd = breakAt === -1 ? opening.length : breakAt;
    const line = opening.slice(cursor, lineEnd);
    const bare = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (bare === FENCE || bare === '...') {
      return { openingStart: offset, closeLineStart: offset + cursor, eol, blockLines: lines };
    }
    lines.push(bare);
    if (breakAt === -1) return null;
    cursor = breakAt + 1;
  }
  return null;
}

/**
 * Quote a description for a YAML double-quoted scalar.
 * @param {string} value - the description text.
 * @returns {string} the quoted scalar, bounded to 400 characters.
 */
function quotedDescription(value) {
  return JSON.stringify(String(value).slice(0, MAX_DESCRIPTION));
}

/**
 * Synthesize the frontmatter a JSON-index skill needs.
 *
 * Rules, in order:
 * 1. a closed frontmatter block with a valid `name`: keep it verbatim; a name different from
 *    the index entry's name means this entry is dropped (returns null);
 * 2. a closed block with a missing or invalid name: insert `name: <name>` before the closing
 *    fence, leaving every other line byte for byte;
 * 3. no frontmatter: prefix `---\nname: <name>\ndescription: "..."\n---\n` and keep the body
 *    unchanged;
 * 4. a missing description is added as one quoted line in all three cases.
 * @param {string} text - the raw SKILL.md text.
 * @param {{name: string, description?: string}} entry - the index entry.
 * @returns {string|null} the final text, or null when this entry must be dropped.
 */
export function ensureSkillFrontmatter(text, entry) {
  const raw = typeof text === 'string' ? text : '';
  const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
  const supplied = typeof entry?.description === 'string' ? entry.description.trim() : '';
  if (!isSkillName(name)) return null;
  // A synthesized description must never be empty: `lib/scan.js` treats a skill without a
  // description as not a skill, which would hide an installed skill from the installed tab.
  const description = supplied === '' ? name : supplied;
  let parsed;
  try {
    parsed = parseFrontmatter(raw);
  } catch {
    parsed = { disableModelInvocation: false, present: false };
  }
  const declaredName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const hasDescription = typeof parsed.description === 'string' && parsed.description.trim() !== '';
  if (parsed.present === true) {
    if (declaredName !== '' && isSkillName(declaredName)) {
      if (declaredName !== name) return null;
      return hasDescription ? raw : insertBeforeClose(raw, [`description: ${quotedDescription(description)}`]);
    }
    const insert = [`name: ${name}`];
    if (!hasDescription) insert.push(`description: ${quotedDescription(description)}`);
    return insertBeforeClose(raw, insert);
  }
  const block = [
    FENCE,
    `name: ${name}`,
    `description: ${quotedDescription(description)}`,
    FENCE,
  ].join('\n');
  return `${block}\n${raw}`;
}

/**
 * Insert lines just before the closing frontmatter fence, keeping every other byte.
 * @param {string} raw - the raw text.
 * @param {string[]} lines - lines to insert.
 * @returns {string} the rewritten text.
 */
function insertBeforeClose(raw, lines) {
  const block = blockOf(raw);
  if (block === null) return raw;
  const eol = block.eol;
  const before = raw.slice(0, block.closeLineStart);
  const after = raw.slice(block.closeLineStart);
  const prefix = before.endsWith(eol) ? before : `${before}${eol}`;
  return `${prefix}${lines.join(eol)}${eol}${after}`;
}

/**
 * The version string of one JSON-index skill from its declared version and content hash.
 * @param {unknown} declared - the SKILL.md frontmatter `version`.
 * @param {string} hash8 - 8 hex digits (digest prefix or sha256 prefix).
 * @returns {string} `<version>+<8hex>` for strict SemVer, `sha-<8hex>` otherwise.
 */
export function jsonVersionOf(declared, hash8) {
  const hex = typeof hash8 === 'string' && /^[0-9a-f]{8}$/.test(hash8) ? hash8 : '00000000';
  const text = typeof declared === 'string' ? declared.trim() : '';
  if (text !== '' && text.length <= 23 && SEMVER.test(text)) {
    const version = `${text}+${hex}`;
    if (VERSION.test(version)) return version;
  }
  return `sha-${hex}`;
}

/**
 * Read the declared `version` scalar out of a SKILL.md frontmatter block.
 * @param {string} text - whole SKILL.md text.
 * @returns {string} the declared version, or `''`.
 */
export function declaredVersionOf(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(typeof text === 'string' ? text : '');
  if (block === null || block[1] === undefined) return '';
  for (const line of block[1].split(/\r?\n/)) {
    const match = /^version\s*:\s*(.*)$/.exec(line);
    if (match === null || match[1] === undefined) continue;
    let value = match[1].trim();
    const comment = value.indexOf(' #');
    if (comment >= 0) value = value.slice(0, comment).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return '';
}

/**
 * Compute the digest prefix of one raw SKILL.md.
 * @param {string|null} digest - the index-declared digest, or null.
 * @param {Buffer} rawBytes - the raw bytes served.
 * @returns {string} 8 hex digits.
 */
export function hash8Of(digest, rawBytes) {
  if (typeof digest === 'string' && /^sha256:[0-9a-f]{64}$/.test(digest)) return digest.slice('sha256:'.length, 'sha256:'.length + 8);
  return createHash('sha256').update(rawBytes).digest('hex').slice(0, 8);
}

/**
 * Resolve the URL of one file of a cached skill.
 *
 * The index entry's `url` is its SKILL.md; every other listed file resolves relative to that
 * file's directory and must stay inside it.
 * @param {any} skill - the cached skill entry.
 * @param {string} path - the package path.
 * @returns {string} the absolute URL, or `''` when unsafe.
 */
function skillFileUrl(skill, path) {
  if (path === SKILL_FILE) return typeof skill?.url === 'string' ? skill.url : '';
  if (typeof skill?.url !== 'string' || skill.url === '') return '';
  if (!Array.isArray(skill.files) || !skill.files.includes(path)) return '';
  let base;
  let resolved;
  try {
    base = new URL('.', skill.url).toString();
    resolved = new URL(path, base).toString();
  } catch {
    return '';
  }
  return resolved.startsWith(base) ? resolved : '';
}

/**
 * Build one JSON source adapter.
 * @param {{descriptor: {id: string, url: string, owner: string, label?: string},
 *   cache: Record<string, any>, fetcher: Record<string, any>, now?: () => number}} options -
 *   the source descriptor, the shared JSON cache and the JSON fetcher.
 * @returns {Record<string, any>} the MarketSource adapter.
 */
export function createJsonSourceAdapter({ descriptor, cache, fetcher, now = Date.now }) {
  const id = descriptor.id;
  const indexUrl = descriptor.url;
  const owner = typeof descriptor.owner === 'string' && descriptor.owner !== '' ? descriptor.owner : 'json';
  const label = typeof descriptor.label === 'string' ? descriptor.label : owner;
  const sourceCache = cache.forSource(id);

  /**
   * Resolve one skill of this source from the index snapshot.
   * @param {any} index - the cached index snapshot.
   * @param {{owner?: string, slug?: string}} ref - the request reference.
   * @returns {Record<string, any>} the skill entry.
   */
  function skillOf(index, ref) {
    if (typeof ref?.owner === 'string' && ref.owner !== '' && ref.owner !== owner) {
      throw marketError('E_NOT_FOUND', `no skill ${ref.owner}/${ref.slug} in this source`);
    }
    const slug = typeof ref?.slug === 'string' ? ref.slug : '';
    const skill = index.skills.find((entry) => entry?.name === slug);
    if (skill === undefined) throw marketError('E_NOT_FOUND', `no skill ${slug} in this source`);
    return skill;
  }

  /**
   * One market row for a cached skill.
   * @param {any} skill - the index entry.
   * @returns {Record<string, any>} the MarketItem row.
   */
  function rowOf(skill) {
    return {
      id: `${id}:${owner}:${skill.name}`,
      sourceId: id,
      owner,
      slug: skill.name,
      displayName: skill.name,
      summary: skill.description,
      description: skill.description,
      author: owner,
      version: skill.version,
      category: null,
      iconUrl: null,
      publisherId: '',
      packageKind: 'files',
    };
  }

  /**
   * The cached skills that answer one query, in index order.
   * @param {any} index - the index snapshot.
   * @param {Record<string, any>} query - the normalized list query.
   * @returns {any[]} the matching skills.
   */
  function matching(index, query) {
    if (query?.category !== null && query?.category !== undefined && query.category !== '') return [];
    const keyword = typeof query?.keyword === 'string' ? query.keyword.trim().toLowerCase() : '';
    if (keyword === '') return index.skills;
    return index.skills.filter((skill) => [skill.name, skill.description]
      .some((value) => typeof value === 'string' && value.toLowerCase().includes(keyword)));
  }

  /**
   * Fetch and verify one skill file.
   * @param {any} skill - the cached skill entry.
   * @param {string} path - the package path.
   * @returns {Promise<Buffer>} the final bytes.
   */
  async function readFinalFile(skill, path) {
    const url = skillFileUrl(skill, path);
    if (url === '') throw marketError('E_SOURCE_UNAVAILABLE', `the skill file ${path} has no URL`);
    const raw = await fetcher.fetchFile(url, { maxBytes: MAX_FILE_BYTES, timeoutMs: FILE_TIMEOUT_MS });
    if (path === SKILL_FILE) {
      if (typeof skill.digest === 'string' && skill.digest !== '') {
        const actual = `sha256:${createHash('sha256').update(raw).digest('hex')}`;
        if (actual !== skill.digest) {
          throw marketError('E_PACKAGE_INVALID', `sha256 mismatch for ${path}`, { path, digestMismatch: true });
        }
      }
      const text = ensureSkillFrontmatter(raw.toString('utf8'), { name: skill.name, description: skill.description });
      if (text === null) throw marketError('E_PACKAGE_INVALID', `the skill ${skill.name} declares another name`);
      return Buffer.from(text, 'utf8');
    }
    return raw;
  }

  /**
   * One page of this source's skills.
   * @param {any} query - normalized list query.
   * @param {object} io - unused (the cache is local).
   * @param {any} [options] - reserved.
   * @returns {Promise<{items: object[], next: string|null, total: number}>} the page.
   */
  async function list(query, io, options = {}) {
    const force = query?.refresh === true || options?.refresh === true;
    const index = await sourceCache.ensureFresh(indexUrl, { force });
    const matched = matching(index, query);
    const page = pageOf(query?.cursor ?? null);
    const limit = Number.isInteger(query?.limit) && query.limit > 0 ? query.limit : 12;
    const start = (page - 1) * limit;
    const items = matched.slice(start, start + limit).map(rowOf);
    const next = start + limit < matched.length ? encodeCursor({ page: page + 1 }) : null;
    return { items, next, total: matched.length };
  }

  /**
   * Keyword search inside this source.
   * @param {any} query - normalized list query.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<{items: object[], next: string|null, total: number}>} the page.
   */
  async function search(query, io, options = {}) {
    if (typeof query?.keyword !== 'string' || query.keyword.trim() === '') {
      throw marketError('E_BAD_QUERY', 'search needs a keyword');
    }
    return list(query, io, options);
  }

  /**
   * Detail of one skill, from the cached snapshot.
   * @param {{owner?: string, slug?: string, version?: string|null}} ref - the reference.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<object>} the MarketDetail payload.
   */
  async function detail(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(indexUrl, { force: options?.refresh === true });
    const skill = skillOf(index, ref);
    const files = (Array.isArray(skill.files) ? skill.files : []).map((path) => ({
      path,
      size: path === SKILL_FILE ? (Number.isInteger(skill.size) ? skill.size : null) : null,
    }));
    return {
      item: rowOf(skill),
      overview: typeof skill.overview === 'string' && skill.overview !== ''
        ? skill.overview
        : overviewOf('', skill.description),
      declaredName: skill.name,
      nameValid: isSkillName(skill.name),
      files,
      filesComplete: true,
    };
  }

  /**
   * Resolve the package of one skill: version plus a manifest computed from fetched files.
   * @param {{owner?: string, slug?: string, version?: string|null}} ref - the reference.
   * @param {object} io - unused.
   * @param {{now?: () => number, update?: boolean}} [options] - update strictness.
   * @returns {Promise<object>} the SourcePlan.
   */
  async function plan(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(indexUrl, { force: false });
    const skill = skillOf(index, ref);
    if (options?.update === true && typeof ref?.version === 'string' && ref.version !== ''
      && ref.version !== skill.version) {
      throw marketError('E_PACKAGE_INVALID', 'the cached skill version does not match the requested version');
    }
    const paths = Array.isArray(skill.files) ? skill.files : [];
    if (paths.length === 0) throw marketError('E_PACKAGE_INVALID', 'the skill package does not list SKILL.md');
    if (paths.length > MAX_FILES) {
      throw marketError('E_SOURCE_TOO_LARGE', `the skill lists more than ${MAX_FILES} files`);
    }
    const files = [];
    let total = 0;
    for (const path of paths) {
      if (!isSafeRelativePath(path)) throw marketError('E_PACKAGE_INVALID', `unsafe package path: ${path}`);
      const bytes = await readFinalFile(skill, path);
      total += bytes.length;
      if (total > MAX_TOTAL_BYTES) {
        throw marketError('E_SOURCE_TOO_LARGE', `the skill exceeds ${MAX_TOTAL_BYTES} bytes`);
      }
      files.push({ path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    if (!files.some((file) => file.path === SKILL_FILE)) {
      throw marketError('E_PACKAGE_INVALID', 'the skill package does not list SKILL.md');
    }
    return {
      sourceId: id,
      owner,
      publisherId: '',
      slug: skill.name,
      version: skill.version,
      packageKind: 'files',
      files,
      meta: null,
      metaBytes: null,
    };
  }

  /**
   * Fetch one planned file, re-verifying the digest and re-running the byte-identical transform.
   * @param {Record<string, any>} packagePlan - the SourcePlan.
   * @param {string} path - package path.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<Buffer>} the file bytes.
   */
  async function fetchFile(packagePlan, path, io, options = {}) {
    const known = Array.isArray(packagePlan?.files) && packagePlan.files.some((file) => file.path === path);
    if (!known) throw marketError('E_PACKAGE_INVALID', 'the requested path is not in the manifest');
    if (!isSafeRelativePath(path)) throw marketError('E_PACKAGE_INVALID', `unsafe package path: ${path}`);
    const index = await sourceCache.readIndex();
    if (index === null) throw marketError('E_SOURCE_UNAVAILABLE', 'the json cache is missing');
    const skill = index.skills.find((entry) => entry?.name === packagePlan.slug);
    if (skill === undefined) throw marketError('E_SOURCE_UNAVAILABLE', 'the skill is no longer in the cache');
    return readFinalFile(skill, path);
  }

  /**
   * The version list of one skill: exactly the cached version, after a forced refetch.
   * @param {{owner?: string, slug?: string}} ref - the reference.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<object>} the versions payload.
   */
  async function versions(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(indexUrl, { force: true, strict: true });
    const skill = skillOf(index, ref);
    return {
      namespace: owner,
      resolvedOwner: owner,
      latest: skill.version,
      versions: [{ version: skill.version, publishedAt: null }],
      total: 1,
      publisherId: '',
    };
  }

  /**
   * The public URL of one skill: its SKILL.md absolute URL, or the index URL when unknown.
   * @param {object} upstream - the installed row's upstream identity.
   * @returns {Promise<string|null>} the URL, or null for a foreign identity.
   */
  async function publicUrlOf(upstream) {
    if (upstream === null || typeof upstream !== 'object') return null;
    const record = /** @type {Record<string, unknown>} */ (upstream);
    const handle = typeof record.ownerHandle === 'string' && record.ownerHandle !== ''
      ? record.ownerHandle
      : null;
    if (handle !== null && handle !== owner) return null;
    const slug = typeof record.slug === 'string' ? record.slug : '';
    if (slug === '') return null;
    const index = await sourceCache.readIndex();
    if (index === null) return null;
    const skill = index.skills.find((entry) => entry?.name === slug);
    if (skill !== undefined && typeof skill.url === 'string' && skill.url !== '') return skill.url;
    return index.indexUrl ?? null;
  }

  return {
    id,
    labelKey: 'market.source.custom',
    label,
    caps: { search: true, paged: true, categories: false, package: 'files' },
    list,
    search,
    detail,
    plan,
    fetchFile,
    versions,
    publicUrlOf,
  };
}
