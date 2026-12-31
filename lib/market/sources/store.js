/**
 * The index-source ledger: `$DSH_HOME/dsh-skill-panel/sources.json`.
 *
 * The document is `{schemaVersion: 1, sources: [...]}`. Array order is add order. Each
 * record stores only the normalized description (`id`, `url`, `ref`, `subdir`, `owner`,
 * `addedAt`); display text is derived, never persisted, and no credential field exists in
 * the schema. A corrupt or unreadable file degrades to an empty list, never a failed
 * route, and the writer always replaces the file atomically.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { marketError } from '../errors.js';
import { writeAtomic } from '../store.js';
import { ownerOf, parseSourceInput, sourceIdOf } from './git-address.js';

/** Schema version this module writes; anything else is unreadable. */
export const SOURCE_SCHEMA_VERSION = 1;

/** Most custom sources a home may hold. */
export const MAX_CUSTOM_SOURCES = 20;

/** The one legal source id shape. */
const SOURCE_ID = /^src-[0-9a-f]{12}$/;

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
 * @returns {{id: string, url: string, ref: string, subdir: string, owner: string,
 *   addedAt: number}|null} the normalized record, or null.
 */
export function normalizeSourceRecord(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const record = /** @type {Record<string, unknown>} */ (raw);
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
  const storedId = typeof record.id === 'string' ? record.id : '';
  if (!SOURCE_ID.test(storedId) || storedId !== id) return null;
  const addedAt = typeof record.addedAt === 'number' && Number.isFinite(record.addedAt) ? record.addedAt : 0;
  return { id, url: spec.url, ref: spec.ref, subdir: spec.subdir, owner: ownerOf(spec), addedAt };
}

/**
 * Read the ledger, degrading every defect to an empty list.
 * @param {string} dshHome - DSH home directory.
 * @returns {Promise<{sources: {id: string, url: string, ref: string, subdir: string,
 *   owner: string, addedAt: number}[], readable: boolean}>} the records and readability.
 */
export async function readSources(dshHome) {
  let text;
  try {
    text = await readFile(sourceFile(dshHome), 'utf8');
  } catch {
    return { sources: [], readable: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { sources: [], readable: false };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { sources: [], readable: false };
  }
  const doc = /** @type {{schemaVersion?: unknown, sources?: unknown}} */ (parsed);
  if (doc.schemaVersion !== SOURCE_SCHEMA_VERSION) return { sources: [], readable: false };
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
  return { sources: out, readable: true };
}

/**
 * Write the ledger atomically.
 * @param {string} dshHome - DSH home directory.
 * @param {{sources?: unknown[]}|unknown[]} doc - the document or its source array.
 * @returns {Promise<{id: string, url: string, ref: string, subdir: string, owner: string,
 *   addedAt: number}[]>} the records written.
 * @throws {import('../errors.js').MarketError} with code E_SOURCE_SAVE_FAILED.
 */
export async function writeSources(dshHome, doc) {
  const list = Array.isArray(doc)
    ? doc
    : (typeof doc === 'object' && doc !== null && Array.isArray(/** @type {any} */ (doc).sources)
      ? /** @type {any} */ (doc).sources
      : []);
  const records = [];
  for (const raw of list) {
    const record = normalizeSourceRecord(raw);
    if (record === null) continue;
    records.push(record);
    if (records.length >= MAX_CUSTOM_SOURCES) break;
  }
  const text = `${JSON.stringify({ schemaVersion: SOURCE_SCHEMA_VERSION, sources: records }, null, 2)}\n`;
  try {
    await writeAtomic(sourceFile(dshHome), text, 'sources');
  } catch {
    throw marketError('E_SOURCE_SAVE_FAILED', 'could not save the index sources');
  }
  return records;
}
