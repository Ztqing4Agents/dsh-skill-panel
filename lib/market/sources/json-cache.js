/**
 * The per-source JSON index cache: `$DSH_HOME/dsh-skill-panel/json-cache/<id>/index.json`.
 *
 * One source has one serial queue. A refresh fetches the index and each skill's SKILL.md
 * (bounded concurrency), computes the final version of every skill and writes the snapshot
 * atomically; a failure leaves the old snapshot untouched. Reads inside the TTL cost no
 * network call. A remote that is temporarily unreachable keeps serving the last good
 * snapshot unless the caller is strict (`versions` never degrades).
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { mapLimit } from '../../shared/map-limit.js';
import { marketError } from '../errors.js';
import { overviewOf } from '../normalize.js';
import { writeAtomic } from '../store.js';
import { JSON_INDEX_TTL_MS } from './json-address.js';
import {
  MAX_FILE_BYTES,
  MAX_SKILL_BYTES,
  MAX_SKILL_FILES,
} from './json-fetch.js';
import {
  declaredVersionOf,
  ensureSkillFrontmatter,
  hash8Of,
  jsonVersionOf,
} from './json-adapter.js';

/** Index schema version. */
const INDEX_SCHEMA_VERSION = 1;

/** How many skill files are fetched at once during one refresh. */
const FILE_CONCURRENCY = 4;

/** The entry file every skill package carries. */
const SKILL_FILE = 'SKILL.md';



/**
 * Build one JSON source cache over a root directory.
 * @param {{root: string, fetcher: Record<string, any>, now?: () => number}} options - cache root,
 *   the JSON fetcher and the clock.
 * @returns {{forSource: (id: string) => object, rootOf: (id: string) => string, root: string}} the cache.
 */
export function createJsonCache({ root, fetcher, now = Date.now }) {
  const base = typeof root === 'string' ? root : '';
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
    const indexFile = join(dir, 'index.json');

    /**
     * Read the cached snapshot, or null when there is none (or it is unreadable).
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
     * Write the snapshot atomically.
     * @param {object} index - the document.
     * @returns {Promise<void>} resolves once it landed.
     */
    async function writeIndex(index) {
      await mkdir(dir, { recursive: true, mode: 0o755 });
      await writeAtomic(indexFile, `${JSON.stringify(index, null, 2)}\n`, 'json-index');
    }

    /**
     * Fetch one skill's files and compute its final metadata.
     *
     * A skill whose SKILL.md cannot be fetched, whose declared name differs from the index
     * name, or whose files exceed the size limits is dropped (returns null) rather than
     * failing the whole refresh.
     * @param {any} entry - one parsed index entry.
     * @returns {Promise<object|null>} the cache entry, or null to drop it.
     */
    async function refreshSkill(entry) {
      try {
        const raw = await fetcher.fetchFile(entry.url, {
          maxBytes: MAX_FILE_BYTES,
          timeoutMs: 30000,
        });
        // A declared digest is enforced at install time (`plan`/`fetchFile`), never here: a
        // mismatch must surface as `E_PACKAGE_INVALID {digestMismatch: true}`, not as a
        // silently missing skill in the listing.
        const text = raw.toString('utf8');
        const finalText = ensureSkillFrontmatter(text, { name: entry.name, description: entry.description });
        if (finalText === null) return null;
        const finalBytes = Buffer.from(finalText, 'utf8');
        if (finalBytes.length > MAX_SKILL_BYTES) return { tooLarge: true };
        const version = jsonVersionOf(declaredVersionOf(finalText), hash8Of(entry.digest, finalBytes));
        const files = Array.isArray(entry.files) ? entry.files : [SKILL_FILE];
        if (files.length > MAX_SKILL_FILES) return null;
        // Secondary files are listed and fetched here only to enforce the per-skill total:
        // `plan` fetches them again and measures the final bytes.
        let total = finalBytes.length;
        for (const path of files) {
          if (path === SKILL_FILE) continue;
          const url = resolveSibling(entry.url, path);
          if (url === '') return null;
          const bytes = await fetcher.fetchFile(url, { maxBytes: MAX_FILE_BYTES, timeoutMs: 30000 });
          total += bytes.length;
          if (total > MAX_SKILL_BYTES) return { tooLarge: true };
        }
        return {
          name: entry.name,
          description: entry.description,
          url: entry.url,
          digest: entry.digest ?? null,
          files,
          version,
          size: finalBytes.length,
          overview: overviewOf(finalText, entry.description),
        };
      } catch (error) {
        if (error?.code === 'E_SOURCE_TOO_LARGE') return { tooLarge: true };
        return null;
      }
    }

    /**
     * Fetch the index and every skill, then write a fresh snapshot.
     * @param {string} indexUrl - the index URL.
     * @param {{index?: {indexUrl: string, skills: object[]}}} [options] - an index the caller
     *   already probed, so a forced refresh does not fetch the same document twice.
     * @returns {Promise<object>} the snapshot.
     */
    async function build(indexUrl, options = {}) {
      const index = options.index !== undefined && Array.isArray(options.index.skills)
        ? options.index
        : await fetcher.fetchIndex(indexUrl);
      const refreshed = await mapLimit(index.skills, FILE_CONCURRENCY, (entry) => refreshSkill(entry));
      const outcome = /** @type {any[]} */ (refreshed);
      const skills = outcome.filter((entry) => entry !== null && entry.tooLarge !== true);
      if (skills.length === 0) {
        if (outcome.some((entry) => entry !== null && entry.tooLarge === true)) {
          throw marketError('E_SOURCE_TOO_LARGE', 'the skill content exceeds the size limit');
        }
        throw marketError('E_SOURCE_INDEX_EMPTY', 'the index has no usable skill entries');
      }
      const snapshot = {
        schemaVersion: INDEX_SCHEMA_VERSION,
        indexUrl: index.indexUrl,
        fetchedAt: now(),
        skills,
      };
      await writeIndex(snapshot);
      return snapshot;
    }

    /**
     * Read a fresh snapshot, refetching when the TTL expired or `force` is set.
     * @param {string} indexUrl - the index URL.
     * @param {{force?: boolean, strict?: boolean, index?: {indexUrl: string, skills: object[]}}} [options] -
     *   refetch and degrade flags, plus an already-probed index document.
     * @returns {Promise<any>} the index snapshot.
     */
    async function ensureFresh(indexUrl, options = {}) {
      return enqueue(id, async () => {
        const force = options?.force === true;
        const strict = options?.strict === true;
        const current = await readIndex();
        if (current !== null && !force && now() - current.fetchedAt < JSON_INDEX_TTL_MS) return current;
        try {
          return await build(indexUrl, { index: options?.index });
        } catch (error) {
          if (current !== null && !strict) return current;
          throw error;
        }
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

    return { dir, indexFile, readIndex, ensureFresh, remove };
  }

  return { forSource, rootOf, root: base };
}

/**
 * Resolve a sibling file path against a skill's SKILL.md URL.
 * @param {string} skillUrl - the SKILL.md URL.
 * @param {string} path - the file path.
 * @returns {string} the absolute URL, or `''` when it escapes the directory.
 */
function resolveSibling(skillUrl, path) {
  try {
    const base = new URL('.', skillUrl).toString();
    const resolved = new URL(path, base).toString();
    return resolved.startsWith(base) ? resolved : '';
  } catch {
    return '';
  }
}
