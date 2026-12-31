/**
 * The per-source Git cache: `$DSH_HOME/dsh-skill-panel/git-cache/<id>/{index.json,repo/}`.
 *
 * One source has one serial queue. A refresh clones into a dot-prefixed temporary folder
 * inside the source directory, scans the tree, then swaps `repo/` in place and rewrites
 * `index.json`; a failure at any step leaves the old snapshot untouched. Reads inside the
 * TTL cost no git call at all, an unchanged remote HEAD costs one `ls-remote`, and a
 * remote that is temporarily unreachable keeps serving the last good snapshot.
 */
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { parseFrontmatter } from '../../frontmatter.js';
import { isSafeRelativePath, isSkillName, isWithin } from '../../names.js';
import { marketError } from '../errors.js';
import { writeAtomic } from '../store.js';
import {
  cloneShallow, headOf, listTree, lsRemote, sparseCheckout, treeHashOf,
} from './git-remote.js';

/** How long a snapshot is considered fresh. */
export const SOURCE_TTL_MS = 5 * 60 * 1000;

/** Most skills one repository may contribute. */
const MAX_SKILLS = 200;

/** Most candidate directories scanned before the skill cap applies. */
const MAX_CANDIDATES = 500;

/** Most file entries listed per skill. */
const MAX_FILES = 200;

/** Longest description kept from frontmatter. */
const MAX_DESCRIPTION = 400;

/** Index schema version. */
const INDEX_SCHEMA_VERSION = 1;

/** The entry file every skill directory carries. */
const SKILL_FILE = 'SKILL.md';

/** Strict SemVer without build metadata, so `+<tree>` stays the one build suffix. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;

/** The version grammar the market routes accept. */
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;

/**
 * The version string of one skill from its declared version and tree fingerprint.
 * @param {unknown} declared - frontmatter `version`.
 * @param {string} tree8 - first 8 hex of the skill directory tree hash.
 * @returns {string} `<version>+<8hex>` for strict SemVer, `git-<8hex>` otherwise.
 */
export function versionOf(declared, tree8) {
  const text = typeof declared === 'string' ? declared.trim() : '';
  if (text !== '' && text.length <= 23 && SEMVER.test(text)) {
    const version = `${text}+${tree8}`;
    if (VERSION.test(version)) return version;
  }
  return `git-${tree8}`;
}

/**
 * Read the top-level `version:` scalar out of a SKILL.md frontmatter block.
 *
 * `parseFrontmatter` only returns the fields the local scanner needs, so the one field
 * this engine adds is read here, keeping the frontmatter module untouched.
 * @param {string} text - whole SKILL.md text.
 * @returns {string} the declared version, or `''`.
 */
function versionFieldOf(text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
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
 * The files of one skill directory, relative to that directory.
 * @param {{rel: string}[]} entries - scoped tree entries with repository-scope relative paths.
 * @param {string} relDir - skill directory relative to the scope (`''` for the scope root).
 * @returns {string[]} sorted relative paths, capped.
 */
function filesOf(entries, relDir) {
  const prefix = relDir === '' ? '' : `${relDir}/`;
  const files = [];
  for (const entry of entries) {
    if (prefix !== '' && !entry.rel.startsWith(prefix)) continue;
    const rel = prefix === '' ? entry.rel : entry.rel.slice(prefix.length);
    if (rel === '' || !isSafeRelativePath(rel)) continue;
    files.push(rel);
  }
  files.sort((left, right) => (left < right ? -1 : (left > right ? 1 : 0)));
  // The index keeps the real list (bounded generously); the package limit is enforced by
  // `plan`, so a skill over 200 files is refused at install time instead of silently
  // installing a truncated copy.
  return files.slice(0, MAX_FILES * 5);
}

/**
 * Compare two skill directory paths: shallowest first, then lexicographic.
 * @param {string} left - first path.
 * @param {string} right - second path.
 * @returns {number} sort order.
 */
function compareSkillDir(left, right) {
  const depth = (value) => (value === '' ? 0 : value.split('/').length);
  const diff = depth(left) - depth(right);
  if (diff !== 0) return diff;
  return left < right ? -1 : (left > right ? 1 : 0);
}

/**
 * Scan one cloned repository into an index snapshot.
 * @param {{run: Function, repoDir: string, spec: any,
 *   owner: string, now: () => number, head: string}} input - scan context.
 * @returns {Promise<{schemaVersion: number, head: string, ref: string, fetchedAt: number,
 *   truncated: boolean, skills: object[]}>} the index document.
 */
async function scanRepo({ run, repoDir, spec, owner, now, head }) {
  const entries = await listTree(run, repoDir);
  const scopePrefix = spec.subdir === '' ? '' : `${spec.subdir}/`;
  const scoped = [];
  for (const entry of entries) {
    if (entry.type !== 'blob') continue;
    // Symlinks (120000) and submodule gitlinks (160000) are never package files.
    if (entry.mode === '120000' || entry.mode === '160000') continue;
    if (scopePrefix !== '' && !entry.path.startsWith(scopePrefix)) continue;
    const rel = scopePrefix === '' ? entry.path : entry.path.slice(scopePrefix.length);
    if (rel === '' || !isSafeRelativePath(rel)) continue;
    const segments = rel.split('/');
    if (segments.some((segment) => segment === '.git' || segment === 'node_modules')) continue;
    scoped.push({ rel });
  }
  const dirs = new Set();
  for (const entry of scoped) {
    if (entry.rel === SKILL_FILE) dirs.add('');
    else if (entry.rel.endsWith(`/${SKILL_FILE}`)) dirs.add(entry.rel.slice(0, -(SKILL_FILE.length + 1)));
  }
  const sorted = [...dirs].sort(compareSkillDir);
  const truncatedCandidates = sorted.length > MAX_CANDIDATES;
  const candidates = sorted.slice(0, MAX_CANDIDATES);
  if (candidates.length > 0) {
    const patterns = candidates.map((relDir) => (relDir === '' ? scopePrefix.replace(/\/$/, '') : `${scopePrefix}${relDir}`));
    await sparseCheckout(run, repoDir, patterns);
  }
  const skills = [];
  const seen = new Set();
  let truncated = truncatedCandidates;
  for (const relDir of candidates) {
    const scopePath = relDir === '' ? scopePrefix.replace(/\/$/, '') : `${scopePrefix}${relDir}`;
    const fullDir = scopePath === '' ? repoDir : join(repoDir, ...scopePath.split('/'));
    const skillPath = join(fullDir, SKILL_FILE);
    if (!isWithin(repoDir, skillPath)) continue;
    let stats;
    try {
      stats = await lstat(skillPath);
    } catch {
      continue;
    }
    if (stats.isSymbolicLink() || !stats.isFile()) continue;
    let text;
    try {
      text = await readFile(skillPath, 'utf8');
    } catch {
      continue;
    }
    let parsed;
    try {
      parsed = parseFrontmatter(text);
    } catch {
      parsed = {};
    }
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    if (!isSkillName(name)) continue;
    // Same bar as `lib/scan.js`: a skill needs a non-empty description, so a directory
    // without one is not indexed here either.
    const trimmedDescription = typeof parsed.description === 'string' ? parsed.description.trim() : '';
    if (trimmedDescription === '') continue;
    if (seen.has(name)) continue;
    if (skills.length >= MAX_SKILLS) {
      truncated = true;
      break;
    }
    const treeFull = await treeHashOf(run, repoDir, scopePath);
    const tree8 = treeFull.slice(0, 8);
    const description = trimmedDescription.slice(0, MAX_DESCRIPTION);
    const declaredVersion = typeof parsed.version === 'string' ? parsed.version : versionFieldOf(text);
    skills.push({
      name,
      dir: relDir,
      tree: tree8,
      version: versionOf(declaredVersion, tree8),
      description,
      author: owner,
      files: filesOf(scoped, relDir),
    });
    seen.add(name);
  }
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    head,
    ref: spec.ref ?? '',
    fetchedAt: now(),
    truncated,
    skills,
  };
}

/**
 * Build one Git source cache over a root directory.
 * @param {{root: string, run: Function, now?: () => number,
 *   assertPublicHost?: (url: string) => Promise<void>}} options - cache root, git runner,
 *   clock and the host guard re-run before every network call.
 * @returns {{forSource: (id: string) => object, rootOf: (id: string) => string, root: string}} the cache.
 */
export function createGitCache({ root, run, now = Date.now, assertPublicHost }) {
  const base = typeof root === 'string' ? root : '';
  const guard = typeof assertPublicHost === 'function' ? assertPublicHost : null;
  /** Per-source promise chains: one writer per source at a time. */
  const queues = new Map();

  /**
   * The cache directory of one source.
   * @param {string} id - source id.
   * @returns {string} the directory.
   */
  const rootOf = (id) => join(base, id);

  /**
   * Run one task after every earlier task of the same source has settled.
   * @param {string} id - source id.
   * @param {() => Promise<unknown>} task - the work.
   * @returns {Promise<any>} whatever the task returns.
   */
  function enqueue(id, task) {
    const previous = queues.get(id) ?? Promise.resolve();
    const next = previous.then(() => task(), () => task());
    queues.set(id, next.then(() => undefined, () => undefined));
    return next;
  }

  /**
   * One source's cache handle.
   * @param {string} id - source id.
   * @returns {Record<string, any>} the handle.
   */
  function forSource(id) {
    const dir = rootOf(id);
    const repoDir = join(dir, 'repo');
    const indexFile = join(dir, 'index.json');

    /**
     * Read the index snapshot, or null when there is none (or it is unreadable).
     * @returns {Promise<any>} the index, or null.
     */
    async function readIndex() {
      let text;
      try {
        text = await readFile(indexFile, 'utf8');
      } catch {
        return null;
      }
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return null;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
      if (parsed.schemaVersion !== INDEX_SCHEMA_VERSION) return null;
      if (!Array.isArray(parsed.skills)) return null;
      return parsed;
    }

    /**
     * Write the index snapshot atomically.
     * @param {object} index - the document.
     * @returns {Promise<void>} resolves once it landed.
     */
    async function writeIndex(index) {
      await writeAtomic(indexFile, `${JSON.stringify(index, null, 2)}\n`, 'git-index');
    }

    /**
     * Build one fresh snapshot in a temporary folder.
     * @param {any} spec - the source spec.
     * @param {string} knownHead - head already reported by `ls-remote`, or `''`.
     * @returns {Promise<{index: any, tempRoot: string, tempRepo: string}>} the built snapshot.
     */
    async function build(spec, knownHead) {
      await mkdir(dir, { recursive: true, mode: 0o755 });
      const tempRoot = join(dir, `.skc-clone-${process.pid}-${randomBytes(3).toString('hex')}`);
      const tempRepo = join(tempRoot, 'repo');
      try {
        await cloneShallow(run, { url: spec.url, ref: spec.ref ?? '', dir: tempRepo });
        const cloned = await headOf(run, tempRepo);
        const head = cloned !== '' ? cloned : knownHead;
        const index = await scanRepo({ run, repoDir: tempRepo, spec, owner: spec.owner, now, head });
        return { index, tempRoot, tempRepo };
      } catch (error) {
        await rm(tempRoot, { recursive: true, force: true });
        throw error;
      }
    }

    /**
     * Swap a built snapshot into place; a failure restores the old `repo/`.
     * @param {{index: any, tempRoot: string, tempRepo: string}} built - the snapshot.
     * @returns {Promise<void>} resolves once the swap and the index write landed.
     */
    async function install(built) {
      const backup = join(dir, `.skc-old-${process.pid}-${randomBytes(3).toString('hex')}`);
      let movedOld = false;
      let placed = false;
      try {
        try {
          await rename(repoDir, backup);
          movedOld = true;
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error;
        }
        await rename(built.tempRepo, repoDir);
        placed = true;
        await writeIndex(built.index);
        if (movedOld) await rm(backup, { recursive: true, force: true });
      } catch {
        if (placed) {
          try {
            await rm(repoDir, { recursive: true, force: true });
          } catch {
            // Best effort.
          }
        }
        if (movedOld) {
          try {
            await rename(backup, repoDir);
          } catch {
            // Best effort.
          }
        }
        throw marketError('E_SOURCE_SAVE_FAILED', 'could not replace the git cache');
      } finally {
        await rm(built.tempRoot, { recursive: true, force: true });
      }
    }

    /**
     * Read a fresh snapshot, refreshing it when the TTL expired or `force` is set.
     * @param {any} spec - the source spec.
     * @param {{force?: boolean, strict?: boolean, head?: string, unreachableCode?: string}} [options] -
     *   force a HEAD comparison, throw instead of degrading, a known remote head, and the code
     *   used when the remote cannot be reached.
     * @returns {Promise<any>} the index snapshot.
     */
    async function ensureFresh(spec, options = {}) {
      return enqueue(id, async () => {
        const force = options?.force === true;
        const strict = options?.strict === true;
        const unreachableCode = options?.unreachableCode === 'E_SOURCE_UNREACHABLE'
          ? 'E_SOURCE_UNREACHABLE'
          : 'E_SOURCE_UNAVAILABLE';
        const current = await readIndex();
        if (current !== null && !force && now() - current.fetchedAt < SOURCE_TTL_MS) return current;
        // Re-check the host before any network call (an edited ledger or a rebinding DNS must
        // not turn a cached source into an internal one). A TTL hit above costs nothing.
        if (guard !== null) {
          try {
            await guard(spec.url);
          } catch (error) {
            // A private or loopback host is never masked by an old snapshot.
            if (error?.code === 'E_SOURCE_PRIVATE_ADDRESS') throw error;
            if (current !== null && !strict) return current;
            if (error?.code === 'E_SOURCE_UNREACHABLE') {
              throw marketError(unreachableCode, error instanceof Error ? error.message : 'the source host could not be resolved');
            }
            throw error;
          }
        }
        let head = typeof options?.head === 'string' && options.head !== '' ? options.head : '';
        if (head === '') {
          try {
            head = (await lsRemote(run, spec)).head;
          } catch (error) {
            if (current !== null && !strict) return current;
            throw marketError(unreachableCode, error instanceof Error ? error.message : 'the repository could not be reached');
          }
        }
        if (current !== null && current.head === head && current.ref === (spec.ref ?? '')) {
          const next = { ...current, fetchedAt: now() };
          try {
            await writeIndex(next);
          } catch {
            // The old snapshot still answers; the TTL simply stays expired.
          }
          return next;
        }
        let built;
        try {
          built = await build(spec, head);
        } catch (error) {
          if (current !== null && !strict) return current;
          if (strict && unreachableCode === 'E_SOURCE_UNREACHABLE' && error?.code === 'E_SOURCE_UNREACHABLE') throw error;
          throw marketError(unreachableCode, error instanceof Error ? error.message : 'the repository could not be read');
        }
        await install(built);
        return built.index;
      });
    }

    /**
     * Delete the whole cache directory (serialized behind any in-flight refresh).
     * @returns {Promise<void>} resolves once the directory is gone.
     */
    async function remove() {
      return enqueue(id, async () => {
        await rm(dir, { recursive: true, force: true });
      });
    }

    /**
     * The public URL of one skill: its directory inside the repository when known.
     * @param {any} spec - the source spec.
     * @param {{slug?: unknown, ownerHandle?: unknown, owner?: unknown}} upstream - the identity.
     * @returns {Promise<string|null>} the URL, or null when the skill is not in the cache.
     */
    async function publicUrlOf(spec, upstream) {
      const index = await readIndex();
      if (index === null) return null;
      const slug = typeof upstream?.slug === 'string' ? upstream.slug : '';
      if (slug === '') return null;
      const owner = typeof upstream?.ownerHandle === 'string' && upstream.ownerHandle !== ''
        ? upstream.ownerHandle
        : (typeof upstream?.owner === 'string' ? upstream.owner : '');
      if (owner !== '' && owner !== spec.owner) return null;
      const skill = index.skills.find((entry) => entry?.name === slug);
      if (skill === undefined) return null;
      let host = '';
      try {
        host = new URL(spec.url).hostname.toLowerCase();
      } catch {
        return null;
      }
      if (host === 'github.com') {
        const ref = typeof spec.ref === 'string' && spec.ref !== '' ? spec.ref : 'HEAD';
        const fullDir = [spec.subdir ?? '', skill.dir ?? ''].filter((part) => part !== '').join('/');
        return `${spec.url}/tree/${ref}${fullDir === '' ? '' : `/${fullDir}`}`;
      }
      return spec.url;
    }

    return { dir, repoDir, indexFile, readIndex, ensureFresh, remove, publicUrlOf };
  }

  return { forSource, rootOf, root: base };
}
