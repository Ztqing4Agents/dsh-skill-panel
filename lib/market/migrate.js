/**
 * Bring every installed skill's `_meta.json` up to the current schema, once, at startup.
 *
 * Why this is a migration and not part of the update path: an installed skill is only touched
 * when its user asks for a new version, which may be never. A record written in an earlier
 * round would then keep an old shape - and an old shape is what every future reader has to
 * carry a branch for. So the shape is fixed where the files are, without a network call, and
 * updating a skill stays a pure "get me the newer version" action.
 *
 * Boundaries, in order of how easy they are to get wrong:
 *
 * - **No network, no version changes.** `version`, `slug`, `name` and `ownerHandle` are never
 *   rewritten, and no file other than `_meta.json` (and the ledger) is opened for writing.
 * - **A document that is not ours is not touched.** A package's own metadata stays byte for
 *   byte, even when it has an `ownerId` this plugin would have written differently.
 * - **Idempotent.** The target document is compared against the file's content; equal means no
 *   write, so a second run leaves every mtime alone.
 * - **One record failing never stops the run.** A read-only directory, a symlink, a file that
 *   is not JSON: each is counted, logged once, and skipped.
 * - **Atomic.** A write goes through the same temp-file-plus-rename as the ledger.
 */
import { constants } from 'node:fs';
import { access, lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { STORE_VERSION, serializeStore, writeAtomic } from './store.js';
import { META_SCHEMA_VERSION, flattenMeta, migrateMetaDocument } from './meta-schema.js';

/** The metadata file this plugin owns a slice of. */
const META_FILE = '_meta.json';

/**
 * List the directories to consider, from the ledger first and the skills root second.
 *
 * Two sources because they answer different halves: the ledger knows what this plugin
 * installed (including records whose directory is gone), and the skills root knows what is on
 * disk (including a market directory whose ledger record was lost). Neither is the answer
 * alone, and a name can only be counted once.
 * @param {string} skillsRoot - the skills directory.
 * @param {object[]} records - ledger records.
 * @returns {Promise<{name: string, directory: string, record: object|null}[]>} candidates, in a
 *   stable order, each with the ledger record it came from (null when only the directory exists).
 */
async function candidates(skillsRoot, records) {
  const byName = new Map();
  for (const record of records) {
    if (typeof record?.name === 'string' && record.name !== '' && !byName.has(record.name)) {
      byName.set(record.name, record);
    }
  }
  let entries = [];
  try {
    entries = await readdir(skillsRoot, { withFileTypes: true });
  } catch {
    // No skills root yet: the ledger half still runs, and the missing directories are skipped.
    entries = [];
  }
  for (const entry of entries) {
    if (!byName.has(entry.name)) byName.set(entry.name, null);
  }
  return [...byName].map(([name, record]) => ({ name, directory: join(skillsRoot, name), record }));
}

/**
 * Migrate one directory's `_meta.json`.
 * @param {string} directory - skill directory.
 * @param {number} now - clock, for a document whose `installedAt` cannot be read.
 * @returns {Promise<{status: string, document?: Record<string, unknown>}>} `skipped` (nothing
 *   to do, or not ours) or `written`, `failed` with a short reason; `document` is the facts as
 *   they now stand on disk, which is what the ledger is brought in line with.
 */
async function migrateOne(directory, now) {
  const metaPath = join(directory, META_FILE);
  let text;
  try {
    text = await readFile(metaPath, 'utf8');
  } catch {
    // No metadata (a hand-made skill) or an unreadable directory: nothing to migrate.
    return { status: 'skipped' };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 'failed', reason: 'meta-not-json' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { status: 'failed', reason: 'meta-not-object' };
  }
  const flat = flattenMeta(parsed);
  if (parsed.schemaVersion === META_SCHEMA_VERSION) return { status: 'skipped', document: flat };
  const { document, changed } = migrateMetaDocument(parsed, now);
  if (!changed) return { status: 'skipped', document };
  if (document.source === undefined) {
    // Not ours after all (no source): the marker check inside `migrateMetaDocument` already
    // refused to normalise it, so this is only a belt for the `changed` flag.
    return { status: 'skipped', document: flat };
  }
  try {
    await writeAtomic(metaPath, `${JSON.stringify(document, null, 2)}\n`, '.skc-migrate');
    return { status: 'written', document };
  } catch {
    return { status: 'failed', reason: 'meta-write-failed' };
  }
}

/**
 * Why a directory will not be migrated, or nothing when it will.
 *
 * Checked before touching the file so three different situations stay distinguishable in the
 * summary: a **record without a directory** (deleted by hand - ordinary, silent), a **symlinked
 * skill** (read-only for this plugin, hard constraint 5), and a **read-only directory** (the user
 * said no - worth one log line, because a user who wonders why their old records keep the old
 * shape needs an answer).
 * @param {string} directory - skill directory.
 * @returns {Promise<string|null>} `absent`, `symlink`, `not-dir`, `not-writable`, or null.
 */
async function refusalOf(directory) {
  let stats;
  try {
    // `lstat`, not `stat`: the entry itself being a link is the fact that matters, and a
    // realpath comparison would be wrong here - the skills root may sit under a symlink itself
    // (`$TMPDIR` on macOS is `/var/...`, which resolves to `/private/var/...`), which would make
    // a whole root look read-only.
    stats = await lstat(directory);
  } catch {
    return 'absent';
  }
  if (stats.isSymbolicLink()) return 'symlink';
  if (!stats.isDirectory()) return 'not-dir';
  try {
    await access(directory, constants.W_OK);
  } catch {
    return 'not-writable';
  }
  return null;
}

/**
 * Bring one ledger record in line with what its directory says.
 *
 * The two stores are two statements about one fact, and a record written before this plugin
 * had a `publisherId` key can lag behind the file the migration just fixed. Only **empty**
 * ledger fields are filled, from the file - never the other way round (the directory is what a
 * reader scans, and overwriting it from a stale record would walk an identity backwards), and
 * never from the network (this runs at startup).
 *
 * It also restores the handle the backfill matches on: a record whose `ownerHandle` is empty
 * cannot be found by `source` + `slug` + handle later, which is how the identity backfill
 * missed every record on a real machine.
 * @param {object|undefined} store - the ledger.
 * @param {string} name - skill name.
 * @param {object|null} record - the ledger record as read, or null when there was none.
 * @param {Record<string, unknown>} document - the directory's facts, as they now stand.
 * @param {{warn: Function}} logger - where a failure goes.
 * @returns {Promise<void>} resolves once the record is as close as it can get.
 */
async function syncRecord(store, name, record, document, logger) {
  if (record === null || store === undefined || typeof store.patch !== 'function') return;
  const fields = {};
  for (const key of ['ownerHandle', 'publisherId']) {
    const current = typeof record[key] === 'string' ? record[key] : '';
    const fromFile = typeof document[key] === 'string' ? document[key] : '';
    if (current === '' && fromFile !== '') fields[key] = fromFile;
  }
  // `source` too: a record without one cannot be matched by any market read, and the file knows.
  if (typeof record.source !== 'string' || record.source === '') {
    if (typeof document.source === 'string' && document.source !== '') fields.source = document.source;
  }
  if (Object.keys(fields).length === 0) return;
  try {
    await store.patch(name, fields);
  } catch (error) {
    logger.warn({ route: 'migrate', code: 'E_MIGRATE_LEDGER_SYNC', error });
  }
}

/**
 * Raise the ledger's own document version to the current one, once.
 *
 * The records themselves were normalised on read already (`deserializeStore` tolerates and
 * rewrites both the millisecond and the ISO shape); this is only the marker, so it is written
 * when the file still says an older number - and not at all when it already matches, which is
 * what keeps a second startup byte-identical. A record whose directory is gone is left exactly
 * as it is: "this skill was installed and is no longer there" is information, and a migration
 * that deletes it would be the delete route wearing a disguise.
 * @param {object|undefined} store - the ledger.
 * @param {{warn: Function}} logger - where a failure goes.
 * @returns {Promise<boolean>} whether the file was rewritten.
 */
async function upgradeLedger(store, logger) {
  if (store === undefined || typeof store.file !== 'string' || typeof store.read !== 'function') return false;
  let parsed;
  try {
    parsed = JSON.parse(await readFile(store.file, 'utf8'));
  } catch {
    // No ledger yet (first run) or one that is not JSON: `store.read()` degrades the same way,
    // and writing over a file this plugin cannot read is not a repair.
    return false;
  }
  if (typeof parsed !== 'object' || parsed === null || parsed.version === STORE_VERSION) return false;
  try {
    const { doc } = await store.read();
    await writeAtomic(store.file, serializeStore(doc));
    return true;
  } catch (error) {
    logger.warn({ route: 'migrate', code: 'E_MIGRATE_LEDGER_WRITE', error });
    return false;
  }
}

/**
 * Migrate every installed skill's metadata once.
 *
 * Never throws: the caller starts this at boot and cannot await a filesystem problem, so every
 * failure is reported through the return value (and one log line) rather than by rejecting.
 * @param {{skillsRoot: string, store?: object, logger?: {warn: Function}, now?: () => number}} options
 *   - dependencies. `store` is optional: without a ledger the skills root alone is migrated.
 * @returns {Promise<{scanned: number, written: number, skipped: number, failed: number,
 *   skips: string[], failures: string[]}>} the run's outcome: how many directories were looked
 *   at, brought forward, left alone, or refused, with the reasons the log also carries.
 */
export async function migrateInstalledMeta(options = {}) {
  const skillsRoot = typeof options.skillsRoot === 'string' ? options.skillsRoot : '';
  const logger = options.logger ?? { warn: () => {} };
  const now = typeof options.now === 'function' ? options.now() : Date.now();
  const store = options.store;
  if (skillsRoot === '') return { scanned: 0, written: 0, skipped: 0, failed: 0, skips: [], failures: [] };

  let records = [];
  if (store !== undefined && typeof store.read === 'function') {
    try {
      const { doc } = await store.read();
      records = Array.isArray(doc?.installs) ? doc.installs : [];
    } catch (error) {
      logger.warn({ route: 'migrate', code: 'E_MIGRATE_LEDGER', error });
    }
  }

  const summary = { scanned: 0, written: 0, skipped: 0, failed: 0, skips: [], failures: [] };
  for (const { name, directory, record } of await candidates(skillsRoot, records)) {
    summary.scanned += 1;
    const refusal = await refusalOf(directory);
    if (refusal !== null) {
      summary.skipped += 1;
      summary.skips.push(refusal);
      // A missing directory is silent (the record outlived it, and dropping that record is the
      // delete route's job, not a migration's). The other two get one line each.
      if (refusal !== 'absent') {
        logger.warn({ route: 'migrate', code: 'E_MIGRATE_SKIP', reason: refusal });
      }
      continue;
    }
    let outcome;
    try {
      outcome = await migrateOne(directory, now);
    } catch (error) {
      outcome = { status: 'failed', reason: error instanceof Error ? error.message : 'unknown' };
    }
    if (outcome.document !== undefined) await syncRecord(store, name, record, outcome.document, logger);
    if (outcome.status === 'written') {
      summary.written += 1;
    } else if (outcome.status === 'failed') {
      summary.failed += 1;
      summary.failures.push(outcome.reason ?? 'unknown');
      // The directory is not logged: a path on this machine is the user's business.
      logger.warn({ route: 'migrate', code: 'E_MIGRATE_META', reason: outcome.reason ?? 'unknown' });
    } else summary.skipped += 1;
  }
  await upgradeLedger(store, logger);
  return summary;
}
