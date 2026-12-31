/**
 * The index-source ledger: `$DSH_HOME/dsh-skill-panel/sources.json`.
 *
 * The document is `{schemaVersion: 1, hiddenBuiltins: [], sources: [...]}`. Array order is add
 * order. Each record stores only the normalized description (`id`, `kind`, `url`, `ref`,
 * `subdir`, `owner`, `addedAt`); `kind` defaults to `git` when a Phase 1 file omits it, and a
 * JSON record stores its final canonical index URL with empty `ref`/`subdir`. Display text is
 * derived, never persisted, and no credential field exists in the schema. A corrupt or
 * unreadable file degrades to an empty list, never a failed route, and the writer always
 * replaces the file atomically.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { marketError } from '../errors.js';
import { writeAtomic } from '../store.js';
import { ownerOf, parseSourceInput, sourceIdOf } from './git-address.js';
import { canonicalJsonUrl, jsonOwnerOf, jsonSourceIdOf } from './json-address.js';

/** Schema version this module writes; anything else is unreadable. */
export const SOURCE_SCHEMA_VERSION = 1;

/** Most custom sources a home may hold. */
export const MAX_CUSTOM_SOURCES = 20;

/** The one legal source id shape. */
const SOURCE_ID = /^src-[0-9a-f]{12}$/;

/** Built-in source ids a user may hide, in menu order. */
export const BUILTIN_IDS = Object.freeze(['skillhub', 'clawhub']);

/**
 * Path of the index-source ledger inside a DSH home.
 * @param {string} dshHome - DSH home directory.
 * @returns {string} absolute ledger path.
 */
export function sourceFile(dshHome) {
  return join(dshHome, 'dsh-skill-panel', 'sources.json');
}

/**
 * Coerce one stored record, dropping anything that cannot be trusted.
 *
 * The id is re-derived from the normalized description and must agree with the stored
 * value; the owner is re-derived too, so a hand-edited file cannot widen an identity.
 * @param {unknown} raw - candidate record.
 * @returns {{id: string, kind: 'git'|'json', url: string, ref: string, subdir: string,
 *   owner: string, addedAt: number}|null} the normalized record, or null.
 */
export function normalizeSourceRecord(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = /** @type {Record<string, unknown>} */ (raw);
  const kind = record.kind === undefined || record.kind === null ? 'git' : record.kind;
  if (kind !== 'git' && kind !== 'json') return null;
  const storedId = typeof record.id === 'string' ? record.id : '';
  if (!SOURCE_ID.test(storedId)) return null;
  const addedAt = typeof record.addedAt === 'number' && Number.isFinite(record.addedAt) ? record.addedAt : 0;
  if (kind === 'json') {
    const url = typeof record.url === 'string' ? canonicalJsonUrl(record.url) : '';
    if (url === '') return null;
    if (record.ref !== undefined && record.ref !== '' && record.ref !== null) return null;
    if (record.subdir !== undefined && record.subdir !== '' && record.subdir !== null) return null;
    const id = jsonSourceIdOf(url);
    if (id === '' || id !== storedId) return null;
    return { id, kind: 'json', url, ref: '', subdir: '', owner: jsonOwnerOf(url), addedAt };
  }
  const url = typeof record.url === 'string' ? record.url.trim() : '';
  if (url === '') return null;
  const ref = typeof record.ref === 'string' ? record.ref : '';
  const subdir = typeof record.subdir === 'string' ? record.subdir : '';
  let spec;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'github.com') {
      const input = `${url}${ref === '' ? '' : `/tree/${ref}`}${subdir === '' ? '' : `/${subdir}`}`;
      spec = parseSourceInput(input);
      if (spec.ref !== ref || spec.subdir !== subdir) return null;
    } else {
      if (ref !== '' || subdir !== '') return null;
      spec = parseSourceInput(`${url}.git`);
    }
  } catch {
    return null;
  }
  const id = sourceIdOf(spec);
  if (id !== storedId) return null;
  return { id, kind: 'git', url: spec.url, ref: spec.ref, subdir: spec.subdir, owner: ownerOf(spec), addedAt };
}

/**
 * Coerce the `hiddenBuiltins` field: only known built-in ids, deduplicated, in input order.
 * @param {unknown} value - the raw field.
 * @returns {string[]} the normalized list (`[]` for anything unusable).
 */
export function normalizeHiddenBuiltins(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !BUILTIN_IDS.includes(entry)) continue;
    if (out.includes(entry)) continue;
    out.push(entry);
  }
  return out;
}

/**
 * Read the ledger, degrading every defect to an empty list.
 * @param {string} dshHome - DSH home directory.
 * @returns {Promise<{sources: {id: string, kind: 'git'|'json', url: string, ref: string,
 *   subdir: string, owner: string, addedAt: number}[], hiddenBuiltins: string[],
 *   readable: boolean}>} the records, the hidden built-ins and readability.
 */
export async function readSources(dshHome) {
  let text;
  try {
    text = await readFile(sourceFile(dshHome), 'utf8');
  } catch {
    return { sources: [], hiddenBuiltins: [], readable: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { sources: [], hiddenBuiltins: [], readable: false };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { sources: [], hiddenBuiltins: [], readable: false };
  }
  const doc = /** @type {{schemaVersion?: unknown, sources?: unknown, hiddenBuiltins?: unknown}} */ (parsed);
  if (doc.schemaVersion !== SOURCE_SCHEMA_VERSION) return { sources: [], hiddenBuiltins: [], readable: false };
  const list = Array.isArray(doc.sources) ? doc.sources : [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const record = normalizeSourceRecord(raw);
    if (record === null || seen.has(record.id)) continue;
    seen.add(record.id);
    out.push(record);
    if (out.length >= MAX_CUSTOM_SOURCES) break;
  }
  const hiddenBuiltins = normalizeHiddenBuiltins(doc.hiddenBuiltins);
  // A hand-edited file may hide every built-in while no custom source exists; the read side
  // then shows the first built-in again in memory only (never written back), so the visible
  // source list is never empty.
  if (out.length === 0 && hiddenBuiltins.length >= BUILTIN_IDS.length) {
    return { sources: out, hiddenBuiltins: hiddenBuiltins.filter((id) => id !== BUILTIN_IDS[0]), readable: true };
  }
  return { sources: out, hiddenBuiltins, readable: true };
}

/**
 * Write the ledger atomically.
 * @param {string} dshHome - DSH home directory.
 * @param {{sources?: unknown[], hiddenBuiltins?: unknown[]}|unknown[]} doc - the document or its
 *   source array.
 * @returns {Promise<{id: string, kind: 'git'|'json', url: string, ref: string, subdir: string,
 *   owner: string, addedAt: number}[]>} the records written.
 * @throws {import('../errors.js').MarketError} with code E_SOURCE_SAVE_FAILED.
 */
export async function writeSources(dshHome, doc) {
  const source = Array.isArray(doc)
    ? { sources: doc, hiddenBuiltins: [] }
    : (typeof doc === 'object' && doc !== null ? /** @type {any} */ (doc) : {});
  const list = Array.isArray(source.sources) ? source.sources : [];
  const records = [];
  for (const raw of list) {
    const record = normalizeSourceRecord(raw);
    if (record === null) continue;
    records.push(record);
    if (records.length >= MAX_CUSTOM_SOURCES) break;
  }
  const hiddenBuiltins = normalizeHiddenBuiltins(source.hiddenBuiltins);
  const text = `${JSON.stringify({
    schemaVersion: SOURCE_SCHEMA_VERSION,
    hiddenBuiltins,
    sources: records,
  }, null, 2)}\n`;
  try {
    await writeAtomic(sourceFile(dshHome), text, 'sources');
  } catch {
    throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
  }
  return records;
}
