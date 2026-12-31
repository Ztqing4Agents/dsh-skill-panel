/**
 * The MarketSource adapter for one Git index source.
 *
 * Read paths come straight out of the local cache snapshot (`index.json`); only `versions`
 * forces a remote HEAD comparison, and the cache itself decides whether a clone is needed.
 * The adapter exposes no icons, categories or counts: a Git source has none, and the
 * routes already skip what a source does not mount.
 *
 * The install path follows the one pipeline: `plan` computes size and sha256 from the
 * checked-out files, `fetchFile` serves only paths the plan listed, and the installer
 * writes the eight-key `_meta.json` exactly as it does for every other source.
 */
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isSafeRelativePath, isSkillName, isWithin } from '../../names.js';
import { marketError } from '../errors.js';
import { overviewOf } from '../normalize.js';
import { encodeCursor, pageOf } from '../query.js';

/** Most files one skill package may carry. */
const MAX_FILES = 200;

/** Largest total package size accepted. */
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

/** The entry file every skill package must carry. */
const SKILL_FILE = 'SKILL.md';

/**
 * Build one Git source adapter.
 * @param {{descriptor: {id: string, url: string, ref?: string, subdir?: string, owner: string, label?: string},
 *   cache: Record<string, any>, now?: () => number}} options - the source descriptor and the Git cache.
 * @returns {Record<string, any>} the MarketSource adapter.
 */
export function createGitSourceAdapter({ descriptor, cache, now = Date.now }) {
  const id = descriptor.id;
  const owner = typeof descriptor.owner === 'string' ? descriptor.owner : 'repo';
  const spec = {
    url: descriptor.url,
    ref: typeof descriptor.ref === 'string' ? descriptor.ref : '',
    subdir: typeof descriptor.subdir === 'string' ? descriptor.subdir : '',
    owner,
  };
  const label = typeof descriptor.label === 'string' ? descriptor.label : '';
  const sourceCache = cache.forSource(id);

  /**
   * Resolve one skill of this source from an index snapshot.
   * @param {any} index - the index snapshot.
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
   * The checked-out directory of one skill.
   * @param {any} skill - the index entry.
   * @returns {string} absolute directory inside the cache.
   */
  function skillDirOf(skill) {
    const parts = [spec.subdir, skill.dir].filter((part) => typeof part === 'string' && part !== '');
    const joined = parts.join('/');
    return joined === '' ? sourceCache.repoDir : join(sourceCache.repoDir, ...joined.split('/'));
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
      author: typeof skill.author === 'string' && skill.author !== '' ? skill.author : owner,
      version: skill.version,
      category: null,
      iconUrl: null,
      publisherId: '',
      packageKind: 'files',
    };
  }

  /**
   * The cached skills that answer one query, in deterministic order.
   * @param {any} index - the index snapshot.
   * @param {Record<string, any>} query - the normalized list query.
   * @returns {any[]} the matching skills.
   */
  function matching(index, query) {
    if (query?.category !== null && query?.category !== undefined && query.category !== '') return [];
    const keyword = typeof query?.keyword === 'string' ? query.keyword.trim().toLowerCase() : '';
    if (keyword === '') return index.skills;
    return index.skills.filter((skill) => [skill.name, skill.description, skill.author]
      .some((value) => typeof value === 'string' && value.toLowerCase().includes(keyword)));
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
    const index = await sourceCache.ensureFresh(spec, { force });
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
   * Read one skill's SKILL.md from the cache.
   * @param {any} skill - the index entry.
   * @returns {Promise<string>} the text, or `''` when unreadable.
   */
  async function readSkillText(skill) {
    const path = join(skillDirOf(skill), SKILL_FILE);
    try {
      const stats = await lstat(path);
      if (stats.isSymbolicLink() || !stats.isFile()) return '';
      return await readFile(path, 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * The file list of one skill with sizes where the cache can stat them.
   * @param {any} skill - the index entry.
   * @returns {Promise<{path: string, size: number|null}[]>} the files.
   */
  async function filesWithSize(skill) {
    const base = skillDirOf(skill);
    const files = [];
    for (const path of Array.isArray(skill.files) ? skill.files : []) {
      let size = null;
      try {
        const stats = await lstat(join(base, ...path.split('/')));
        if (!stats.isSymbolicLink() && stats.isFile()) size = stats.size;
      } catch {
        size = null;
      }
      files.push({ path, size });
    }
    return files;
  }

  /**
   * Detail of one skill.
   * @param {{owner?: string, slug?: string, version?: string|null}} ref - the reference.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<object>} the MarketDetail payload.
   */
  async function detail(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(spec, { force: options?.refresh === true });
    const skill = skillOf(index, ref);
    const text = await readSkillText(skill);
    return {
      item: rowOf(skill),
      overview: overviewOf(text, skill.description),
      declaredName: skill.name,
      nameValid: isSkillName(skill.name),
      files: await filesWithSize(skill),
      filesComplete: true,
    };
  }

  /**
   * Resolve the package of one skill: version plus a manifest computed from the cache.
   * @param {{owner?: string, slug?: string, version?: string|null}} ref - the reference.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @param {{now?: () => number, update?: boolean}} [options] - update strictness.
   * @returns {Promise<object>} the SourcePlan.
   */
  async function plan(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(spec, { force: false });
    const skill = skillOf(index, ref);
    // Only an update names a target version that must match the cache; an install ignores
    // the version the card carried so a long-stale page still installs the latest snapshot.
    if (options?.update === true && typeof ref?.version === 'string' && ref.version !== ''
      && ref.version !== skill.version) {
      throw marketError('E_PACKAGE_INVALID', 'the cached skill version does not match the requested version');
    }
    const base = skillDirOf(skill);
    const files = [];
    let total = 0;
    for (const path of Array.isArray(skill.files) ? skill.files : []) {
      if (!isSafeRelativePath(path)) throw marketError('E_PACKAGE_INVALID', `unsafe package path: ${path}`);
      const full = join(base, ...path.split('/'));
      if (!isWithin(base, full)) throw marketError('E_PACKAGE_INVALID', `package path escapes the skill directory: ${path}`);
      let stats;
      try {
        stats = await lstat(full);
      } catch {
        throw marketError('E_SOURCE_UNAVAILABLE', `the cached file is missing: ${path}`);
      }
      if (stats.isSymbolicLink() || !stats.isFile()) {
        throw marketError('E_PACKAGE_INVALID', `the package contains a non-regular file: ${path}`);
      }
      let bytes;
      try {
        bytes = await readFile(full);
      } catch {
        throw marketError('E_SOURCE_UNAVAILABLE', `the cached file could not be read: ${path}`);
      }
      total += bytes.length;
      if (files.length >= MAX_FILES || total > MAX_TOTAL_BYTES) {
        throw marketError('E_PACKAGE_INVALID', 'the skill exceeds the package limits');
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
   * Fetch one planned file from the cache.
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
    if (index === null) throw marketError('E_SOURCE_UNAVAILABLE', 'the git cache is missing');
    const skill = index.skills.find((entry) => entry?.name === packagePlan.slug);
    if (skill === undefined) throw marketError('E_SOURCE_UNAVAILABLE', 'the skill is no longer in the cache');
    const base = skillDirOf(skill);
    const full = join(base, ...path.split('/'));
    if (!isWithin(base, full)) throw marketError('E_PACKAGE_INVALID', `package path escapes the skill directory: ${path}`);
    let stats;
    try {
      stats = await lstat(full);
    } catch {
      throw marketError('E_SOURCE_UNAVAILABLE', `the cached file is missing: ${path}`);
    }
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw marketError('E_PACKAGE_INVALID', `the package contains a non-regular file: ${path}`);
    }
    try {
      return await readFile(full);
    } catch {
      throw marketError('E_SOURCE_UNAVAILABLE', `the cached file could not be read: ${path}`);
    }
  }

  /**
   * The version list of one skill: exactly the cached version, after a forced HEAD check.
   * @param {{owner?: string, slug?: string}} ref - the reference.
   * @param {object} io - unused.
   * @param {any} [options] - reserved.
   * @returns {Promise<object>} the versions payload.
   */
  async function versions(ref, io, options = {}) {
    const index = await sourceCache.ensureFresh(spec, { force: true, strict: true });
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
   * The public URL of one skill: its directory inside the repository.
   * @param {object} upstream - the installed row's upstream identity.
   * @returns {Promise<string|null>} the URL, or null.
   */
  async function publicUrlOf(upstream) {
    return sourceCache.publicUrlOf(spec, upstream);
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
