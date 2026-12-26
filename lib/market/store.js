/**
 * The plugin's own install ledger: `$DSH_HOME/dsh-skill-panel/installed.json`.
 *
 * Two readers depend on this file's shape, and both are already in the tree:
 *
 * - `lib/ledger.js` reads it as the `own-record` source and takes `installs[].name`
 *   (rule R5 of the partition ladder);
 * - `market/installed` reads it to answer "did this panel install that card".
 *
 * So the document is `{version, installs: [{source, publisherId, ownerHandle, slug, name,
 * dirName, fromPath, repo, ref, commit, version, installedAt, files, bytes}]}`: an array of
 * records, each carrying `name`, which is exactly what the existing reader looks for.
 * Changing this shape would quietly drop the R5 evidence for every skill this panel
 * installs.
 *
 * **`installedAt` is epoch milliseconds**, the same shape as upstream's `publishedAt`; the two
 * shapes before this round wrote an ISO string, and `normalizeRecord` reads both (`instantOf`).
 *
 * **`publisherId` is the publisher's stable id and `ownerHandle` the handle at install time.**
 * The field is read under both names it has had: `publisherId` (now) and `ownerId` (the two
 * shapes before this round), so no ledger has to be migrated. A record written before
 * 2026-11-29 carries neither id key: it has `owner` (the handle) only, and `normalizeRecord`
 * folds that in as `ownerHandle` with `publisherId: ''`. An empty id means "unknown", never
 * "no publisher" - every judgement that reads one falls through to the handle rather than
 * guessing.
 * `dirName` and `fromPath` described a record added from a local directory
 * (`source: 'local'`), `repo` / `ref` / `commit` a record added from a GitHub link
 * (`source: 'github'`); new local records no longer enter this ledger, but old records may
 * still carry those fields. Market records leave all five empty. Both `lib/ledger.js` and
 * `installed()` ignore `source: 'local'` records; `installed()` also ignores
 * `source: 'github'` records, because only market installs can answer a market card.
 *
 * A corrupt or unreadable file degrades to an empty ledger with `readable: false` -
 * the panel then shows "not installed" rather than failing the whole page.
 */
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { randomBytes } from 'node:crypto';

import { marketError } from './errors.js';
import { instantOf } from './meta-schema.js';
import { identityKeyOf, slugKeyOf, stableKeyOf } from './identity.js';
import { pathExists, syncDirectory } from '../shared/fs-utils.js';

/** Store schema version; bumped only for an incompatible change. */
/** Monotonic counter, so two temp names in one millisecond cannot collide. */
let tempSequence = 0;

/**
 * The ledger write queue.
 *
 * Every read-modify-write of `installed.json` runs through here, in arrival order, and the
 * queue wraps the whole read + merge + write rather than just the write: two writers that both
 * read the old document and then take turns writing would still lose one of the two records.
 * One process, one queue; two processes sharing a home are out of scope, as with every
 * other local write here.
 */
let storeQueue = Promise.resolve();

/**
 * Run one ledger transaction after every previously queued one has settled.
 * @template T
 * @param {() => Promise<T>} run - the whole read-modify-write.
 * @returns {Promise<T>} whatever `run` returns.
 */
function withStoreTransaction(run) {
  const next = storeQueue.then(() => run());
  // A failed transaction must not poison the queue: the next one starts a clean turn.
  storeQueue = next.then(() => undefined, () => undefined);
  return next;
}

/**
 * The ledger document version this plugin writes.
 *
 * Version 2 is unchanged in shape: the bump records that every record it holds has been through
 * the R14 normalisation (`installedAt` in milliseconds, `publisherId` under its own key). Readers
 * accept 1 and 2 alike - the field is a marker for the startup migration, not a gate.
 */
const STORE_VERSION = 2;

/** Records kept; older entries fall off the end. */
const MAX_RECORDS = 200;

/**
 * Path of the ledger inside a DSH home.
 * @param {string} dshHome - DSH home directory.
 * @returns {string} absolute ledger path.
 */
export function storeFile(dshHome) {
  return join(dshHome, 'dsh-skill-panel', 'installed.json');
}

/**
 * An empty ledger document.
 * @returns {{version: number, installs: Record<string, any>[]}} the document.
 */
function emptyStore() {
  return { version: STORE_VERSION, installs: [] };
}

/**
 * Coerce one record, dropping anything that cannot be read back.
 * @param {unknown} value - candidate record.
 * @param {() => number} [now] - clock, for a record that carries no usable `installedAt`.
 * @returns {Record<string, any>|null} the record, or null.
 */
function normalizeRecord(value, now = Date.now) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = /** @type {Record<string, unknown>} */ (value);
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (name === '') return null;
  // Two spellings, one value: `ownerHandle` is this file's name for it, `owner` is what every
  // record written before this round carries. A record with neither has no owner at all.
  const handle = typeof record.ownerHandle === 'string' && record.ownerHandle !== ''
    ? record.ownerHandle
    : (typeof record.owner === 'string' ? record.owner : '');
  return {
    source: typeof record.source === 'string' ? record.source : '',
    // `ownerId` is what this field was called in the two shapes before this round; a ledger
    // written then keeps working without a migration pass.
    publisherId: typeof record.publisherId === 'string' && record.publisherId !== ''
      ? record.publisherId
      : (typeof record.ownerId === 'string' ? record.ownerId : ''),
    ownerHandle: handle,
    slug: typeof record.slug === 'string' ? record.slug : '',
    name,
    dirName: typeof record.dirName === 'string' ? record.dirName : '',
    fromPath: typeof record.fromPath === 'string' ? record.fromPath : '',
    repo: typeof record.repo === 'string' ? record.repo : '',
    ref: typeof record.ref === 'string' ? record.ref : '',
    commit: typeof record.commit === 'string' ? record.commit : '',
    version: typeof record.version === 'string' ? record.version : null,
    installedAt: instantOf(record.installedAt, typeof now === 'function' ? now() : Date.now()),
    files: typeof record.files === 'number' ? record.files : null,
    bytes: typeof record.bytes === 'number' ? record.bytes : null,
  };
}

/**
 * Parse a ledger document, degrading every defect to "empty".
 * @param {unknown} raw - file text.
 * @param {() => number} [now] - clock, for records that carry no usable `installedAt`.
 * @returns {{doc: {version: number, installs: Record<string, any>[]}, readable: boolean}} the document and whether it parsed.
 */
export function deserializeStore(raw, now = Date.now) {
  let parsed;
  try {
    parsed = JSON.parse(typeof raw === 'string' ? raw : String(raw));
  } catch {
    return { doc: emptyStore(), readable: false };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { doc: emptyStore(), readable: false };
  }
  const installs = Array.isArray(parsed.installs)
    ? parsed.installs.map((entry) => normalizeRecord(entry, now)).filter(Boolean)
    : [];
  return { doc: { version: STORE_VERSION, installs }, readable: true };
}

/**
 * Render a ledger document.
 * @param {{version: number, installs: Record<string, any>[]}} doc - document.
 * @returns {string} file text.
 */
export function serializeStore(doc) {
  return `${JSON.stringify({ version: STORE_VERSION, installs: doc.installs }, null, 2)}\n`;
}

/**
 * Write bytes through a temp file, fsync, and rename.
 *
 * Exported because other local stores want exactly this durability and nobody should
 * audit two copies of it. The temp prefix is a parameter so two writers in the same
 * directory cannot race for one temp name.
 * @param {string} file - target file.
 * @param {string} text - contents.
 * @param {string} [tempPrefix] - temp file prefix, `installed` by default.
 * @returns {Promise<void>} resolves once the rename landed.
 */
export async function writeAtomic(file, text, tempPrefix = 'installed') {
  const directory = dirname(file);
  await mkdir(directory, { recursive: true, mode: 0o755 });
  const stem = typeof tempPrefix === 'string' && tempPrefix !== '' ? tempPrefix : 'installed';
  // The name has to be unique among *concurrent* writers in this process, not merely likely to
  // be: two writes issued in the same millisecond with one prefix both reach `open(...,'wx')`
  // and the second gets EEXIST. A monotonic counter settles it inside the process; the random
  // tail covers a second process sharing one DSH home, which is otherwise out of scope.
  tempSequence += 1;
  const temp = join(directory, `.${stem}.${process.pid}.${Date.now()}.${tempSequence}.${randomBytes(3).toString('hex')}.tmp`);
  let handle;
  try {
    handle = await open(temp, 'wx', 0o644);
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle?.close();
  }
  try {
    await rename(temp, file);
  } catch (cause) {
    await rm(temp, { force: true });
    throw marketError('E_INSTALL_IO', cause instanceof Error ? cause.message : String(cause));
  }
  await syncDirectory(directory);
}

/**
 * Build the ledger client for one DSH home.
 * @param {{dshHome: string, skillsRoot?: string, now?: () => number}} options - installation roots.
 * @returns {{file: string, read: Function, append: Function, patch: Function, adopt: Function, remove: Function, installed: Function}} the client.
 */
export function createStore(options) {
  const dshHome = typeof options.dshHome === 'string' ? options.dshHome : '';
  const skillsRoot = typeof options.skillsRoot === 'string' ? options.skillsRoot : '';
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const file = storeFile(dshHome);

  /**
   * Read the ledger.
   * @returns {Promise<{doc: {version: number, installs: Record<string, any>[]}, readable: boolean}>} the document.
   */
  const read = async () => {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch {
      return { doc: emptyStore(), readable: false };
    }
    // `deserializeStore` normalises whatever version it finds into this module's shape, so a
    // version 1 file left by an earlier round reads exactly like a version 2 one.
    return deserializeStore(text, now);
  };

  return {
    file,
    read,
    /**
     * Append one install record, keeping a single record per skill name.
     * @param {{source: string, publisherId?: string, ownerHandle?: string, owner?: string,
     *   slug: string, name: string, version: string|null, files?: number|null,
     *   bytes?: number|null}} record - the install. `owner` is accepted as the older spelling
     *   of `ownerHandle`; `publisherId` is `''` when upstream told us nothing.
     * @returns {Promise<{version: number, installs: Record<string, any>[]}>} the document written.
     */
    async append(record) {
      return withStoreTransaction(async () => {
        const { doc } = await read();
        // The clock is passed in rather than defaulted here, so a caller that supplies an
        // instant keeps it and everything else is stamped by the same clock this store was
        // built with.
        const normalized = normalizeRecord(record, now);
        if (normalized === null) throw marketError('E_INSTALL_IO', 'install record has no name');
        const installs = [normalized, ...doc.installs.filter((entry) => entry.name !== normalized.name)]
          .slice(0, MAX_RECORDS);
        const next = { version: STORE_VERSION, installs };
        await writeAtomic(file, serializeStore(next));
        return next;
      });
    },
    /**
     * Change fields of one record in place, keeping the document's shape and durability.
     *
     * Used by the migration and by the identity backfill after a successful read: both know one
     * fact about one directory and must not rewrite the rest. An unknown name is a no-op, and a
     * no-change patch does not touch the file at all (so a second run is byte-identical).
     * @param {string} name - the skill name whose record to patch.
     * @param {Record<string, any>} fields - the fields to overwrite; others are kept.
     * @returns {Promise<{doc: {version: number, installs: Record<string, any>[]}, changed: boolean}>} the
     *   document as it now stands, and whether anything was written.
     */
    async patch(name, fields) {
      return withStoreTransaction(async () => {
        const { doc } = await read();
        const index = doc.installs.findIndex((entry) => entry.name === name);
        if (index === -1) return { doc, changed: false };
        const merged = normalizeRecord({ ...doc.installs[index], ...fields }, now);
        if (merged === null) return { doc, changed: false };
        if (JSON.stringify(merged) === JSON.stringify(doc.installs[index])) return { doc, changed: false };
        const installs = doc.installs.slice();
        installs[index] = merged;
        const next = { version: STORE_VERSION, installs };
        await writeAtomic(file, serializeStore(next));
        return { doc: next, changed: true };
      });
    },
    /**
     * Raise the document version to the current one if the file still says an older number.
     *
     * Here rather than in the migration so the file is only ever written inside the queue: a
     * migration that read the file and wrote it back on its own could interleave with an
     * install and resurrect a record the install had just replaced.
     * @returns {Promise<boolean>} whether the file was rewritten.
     */
    async adopt() {
      return withStoreTransaction(async () => {
        let parsed;
        try {
          parsed = JSON.parse(await readFile(file, 'utf8'));
        } catch {
          // No ledger yet, or one this plugin cannot parse: writing over it is not a repair.
          return false;
        }
        const candidate = /** @type {Record<string, any>} */ (parsed);
        if (typeof candidate !== 'object' || candidate === null || candidate.version === STORE_VERSION) return false;
        const { doc } = await read();
        await writeAtomic(file, serializeStore(doc));
        return true;
      });
    },
    /**
     * Drop the record of one skill name, if there is one.
     *
     * Idempotent on purpose: the delete route calls this after the directory is gone,
     * and "there was nothing to clear" is a success, not a failure. A record for a
     * different name is never touched.
     * @param {string} name - the skill name to forget.
     * @returns {Promise<{doc: {version: number, installs: Record<string, any>[]}, removed: boolean}>} the
     *   document as it now stands, and whether a record was actually dropped.
     */
    async remove(name) {
      return withStoreTransaction(async () => {
        const { doc } = await read();
        const installs = doc.installs.filter((entry) => entry.name !== name);
        if (installs.length === doc.installs.length) return { doc, removed: false };
        const next = { version: STORE_VERSION, installs };
        await writeAtomic(file, serializeStore(next));
        return { doc: next, removed: true };
      });
    },
    /**
     * The map the market page uses to mark cards as installed, and to offer an update.
     *
     * `items` is keyed by `${source}:${owner}:${slug}` (`identityKeyOf`), the same key the
     * browser derives from a MarketItem, so no slug guessing happens on either side.
     *
     * `claims` is the same ledger read against the key a **card** can still form after its
     * author renamed the namespace: `${source}:${slug}` (`slugKeyOf`). A card cannot see the
     * ledger, and the handle it carries is the current one while the ledger holds the old
     * one, so the judgement has to happen here - the browser only looks a key up. Only keys
     * with **exactly one** matching record are published: two records sharing a slug leave the
     * card at "install", which is today's behaviour, instead of picking one of them. Each
     * value carries the record's own `owner` and `identity` too, because the surfaces that
     * explain a drift (the update dialog's "author A -> B", the second `checks` key) need
     * both without rebuilding them in the browser.
     *
     * `claimsById` is the same idea one field further out: `${publisherId}:${slug}` (`stableKeyOf`),
     * **with no source**, because upstream holds `skill (namespace_id, slug) UNIQUE` - one
     * publisher's one skill cannot sit in two catalogues. Claiming a namespace relabels the
     * same publication (`community` -> `clawhub`), so this table is the only way a card can be
     * recognised across sources without a request. It only exists for records whose `publisherId`
     * is known; the same "exactly one record per key" rule applies.
     *
     * `path` is the directory (what a reader is shown), `skillFile` is the `SKILL.md` inside it
     * (what a write route must be handed: `market/update` re-resolves it and refuses unless the
     * name still points there). The browser never builds those strings itself.
     *
     * Only market records are published: `source: 'local'` and `source: 'github'` records in an
     * older ledger are skipped before any stat or key is built, so no `local::` or `github:*`
     * row can reach the response and two local records cannot overwrite one another.
     *
     * Pure read: neither table is written back anywhere (`_meta.json` and this ledger keep
     * their shape, `docs/contracts/market-install.md` §3.7.4 I9).
     * @returns {Promise<{items: Record<string, {name: string, version: string|null, path: string,
     *   skillFile: string, exists: boolean}>, claims: Record<string, {name: string,
     *   version: string|null, path: string, skillFile: string, exists: boolean, owner: string,
     *   publisherId: string, ownerHandle: string, identity: string}>,
     *   claimsById: Record<string, object>, readable: boolean}>} the installed view.
     */
    async installed() {
      const { doc, readable } = await read();
      const items = {};
      // One pass over the records: each one is stat'ed once, and the claim table is built from
      // the same answers rather than a second walk.
      const grouped = new Map();
      const groupedById = new Map();
      for (const record of doc.installs) {
        if (record.source === 'local' || record.source === 'github') continue;
        const path = join(skillsRoot, record.name);
        const view = {
          name: record.name,
          version: record.version,
          path,
          skillFile: join(path, 'SKILL.md'),
          exists: await pathExists(path),
        };
        // `identityKeyOf` prefers `ownerHandle` when it is there and falls back to `owner`, so
        // the key is byte-identical for old and new records alike.
        const identity = identityKeyOf({ source: record.source, ownerHandle: record.ownerHandle, slug: record.slug });
        items[identity] = view;
        // A record with no source or no slug cannot be claimed by any card (a card always has
        // both), so it never enters the table - and grouping it would fabricate a key.
        if (record.source === '' || record.slug === '') continue;
        const claim = {
          view,
          owner: record.ownerHandle,
          publisherId: record.publisherId,
          ownerHandle: record.ownerHandle,
          identity,
        };
        const key = slugKeyOf({ source: record.source, slug: record.slug });
        const seen = grouped.get(key);
        if (seen === undefined) grouped.set(key, { count: 1, claim });
        else seen.count += 1;
        // The cross-source table is only formed for records that carry an id: an empty one
        // would key on `:slug` and let any publisher's card claim it.
        const byIdKey = stableKeyOf({ publisherId: record.publisherId, slug: record.slug });
        if (byIdKey === '') continue;
        const seenById = groupedById.get(byIdKey);
        if (seenById === undefined) groupedById.set(byIdKey, { count: 1, claim });
        else seenById.count += 1;
      }
      const publish = (table) => {
        const out = {};
        for (const [key, seen] of table) {
          if (seen.count !== 1) continue;
          out[key] = {
            ...seen.claim.view,
            owner: seen.claim.owner,
            publisherId: seen.claim.publisherId,
            ownerHandle: seen.claim.ownerHandle,
            identity: seen.claim.identity,
          };
        }
        return out;
      };
      return { items, claims: publish(grouped), claimsById: publish(groupedById), readable };
    },
  };
}
