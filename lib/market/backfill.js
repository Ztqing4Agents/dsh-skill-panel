// @ts-nocheck
/**
 * Write an identity fact back to disk when a **read** happens to learn it.
 *
 * A record installed while upstream answered without a namespace (`publisherId: ""`) has no
 * stable id, so the publisher-id tier of the drift judgement cannot fire for it. Every later
 * check-for-updates resolves the skill anyway, and some of those resolutions carry the id -
 * so the answer is written down once, instead of asking upstream again for something already
 * in hand.
 *
 * Two rules make this safe to run from a read route:
 *
 * - **Only empties are filled.** A record that already has an id is never overwritten, so a
 *   stale answer cannot walk an identity backwards.
 * - **Never in the response's way.** Every failure (read-only directory, symlink, a file that
 *   changed under us, a busy lock) is caught and returned as a boolean; the answer the caller
 *   is about to send does not depend on it.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { carriesOurKeys, flattenMeta, migrateMetaDocument } from './meta-schema.js';
import { refusalOf, writeLockKeyOf } from './skill-dir.js';
import { writeAtomic } from './store.js';

/** The metadata file whose `publisherId` this module may fill in. */
const META_FILE = '_meta.json';

/**
 * The handle one skill directory was installed under, as its `_meta.json` records it.
 * @param {string} directory - skill directory.
 * @returns {Promise<string>} the handle, or an empty string when the file says nothing.
 */
async function handleOnDisk(directory) {
  try {
    const flat = flattenMeta(JSON.parse(await readFile(join(directory, META_FILE), 'utf8')));
    return typeof flat.ownerHandle === 'string' ? flat.ownerHandle : '';
  } catch {
    return '';
  }
}

/**
 * Fill in the `publisherId` of one installed skill, if it is missing.
 *
 * Both halves are written: `_meta.json` (so the next scan reads the id) and the ledger record
 * (so the market page's claim tables can use it). The directory is brought to the current
 * schema on the way past - a file that is still nested is flattened, never re-nested - and a
 * document that is not ours is left alone.
 * @param {{directory: string, name: string, store?: object, publisherId: string}} options -
 *   what to write and where.
 * @returns {Promise<boolean>} whether anything changed.
 */
async function carryPublisherId(options = {}) {
  const directory = typeof options.directory === 'string' ? options.directory : '';
  const publisherId = typeof options.publisherId === 'string' ? options.publisherId : '';
  const store = options.store;
  if (directory === '' || publisherId === '') return false;
  // The same gate the startup migration uses: a symlinked skill is read-only for this plugin
  // (hard constraint 5 - this is the third layer, after the scan fact and the read-only tag),
  // and a directory the user made read-only is a decision, not a defect. `absent` is no
  // directory to write to at all.
  if (await refusalOf(directory) !== null) return false;
  let changed = false;
  const metaPath = join(directory, META_FILE);
  try {
    const parsed = JSON.parse(await readFile(metaPath, 'utf8'));
    const flat = flattenMeta(parsed);
    if (carriesOurKeys(flat) && (typeof flat.publisherId !== 'string' || flat.publisherId === '')) {
      const { document } = migrateMetaDocument(parsed, Date.now());
      document.publisherId = publisherId;
      await writeAtomic(metaPath, `${JSON.stringify(document, null, 2)}\n`, 'skc-identity');
      changed = true;
    }
  } catch {
    // No `_meta.json`, not JSON, or read-only: nothing to fill in, and nothing to report.
    return false;
  }
  if (store !== undefined && typeof store.patch === 'function' && typeof options.name === 'string') {
    try {
      const { changed: ledgerChanged } = await store.patch(options.name, { publisherId });
      changed = changed || ledgerChanged;
    } catch {
      // The ledger is a cache of the directories: a failed patch is retried on the next read.
    }
  }
  return changed;
}

/**
 * Fill in the publisher id of every installed record that a read just resolved.
 *
 * Called from `market/versions` after the response is on its way out. The records are matched
 * on `source` + `slug` + an empty `publisherId`, and on the **handle** as well - two skills of
 * one source really can share a slug under different namespaces (`dev-expert` has four), so a
 * handle that matches neither the request nor the resolution means "not this one".
 *
 * The handle is read from the **directory**, not from the ledger: a record written before this
 * plugin had a `publisherId` key also tends to have no `ownerHandle` (that is the same vintage),
 * and requiring one from the ledger meant the backfill matched nothing on a real machine. The
 * directory always knows the handle it was installed under; the ledger is only consulted when
 * the file cannot answer.
 * @param {{sourceId: string, owner: string, resolvedOwner: string, slug: string,
 *   publisherId: string, skillsRoot: string, store?: object, withLock?: Function,
 *   logger?: {warn: Function}}} facts - the resolved answer and the surfaces to write.
 * @returns {Promise<number>} how many records were filled in.
 */
export async function backfillPublisherId(facts = {}) {
  const publisherId = typeof facts.publisherId === 'string' ? facts.publisherId : '';
  const slug = typeof facts.slug === 'string' ? facts.slug : '';
  const sourceId = typeof facts.sourceId === 'string' ? facts.sourceId : '';
  const skillsRoot = typeof facts.skillsRoot === 'string' ? facts.skillsRoot : '';
  const store = facts.store;
  const logger = facts.logger ?? { warn: () => {} };
  if (publisherId === '' || slug === '' || sourceId === '' || skillsRoot === '') return 0;
  if (store === undefined || typeof store.read !== 'function') return 0;
  let records;
  try {
    const { doc } = await store.read();
    records = Array.isArray(doc?.installs) ? doc.installs : [];
  } catch (error) {
    logger.warn({ route: 'market/versions', code: 'E_BACKFILL_READ', error });
    return 0;
  }
  const handles = new Set([facts.owner, facts.resolvedOwner].filter((value) => typeof value === 'string' && value !== ''));
  const suspects = records.filter((record) => record.source === sourceId
    && record.slug === slug
    && (typeof record.publisherId !== 'string' || record.publisherId === ''));
  let written = 0;
  for (const record of suspects) {
    // The handle that decides: the one on disk, falling back to the record's own (both are
    // written by the same install, so a disagreement means the directory moved on).
    const directory = join(skillsRoot, record.name);
    // Symlinked or read-only directories are skipped, not failed: the read route's answer does
    // not depend on this write, and one log line keeps "why did that record keep its empty id"
    // answerable.
    const refusal = await refusalOf(directory);
    if (refusal !== null) {
      if (refusal !== 'absent') logger.warn({ route: 'market/versions', code: 'E_BACKFILL_SKIP', reason: refusal });
      continue;
    }
    const onDisk = await handleOnDisk(directory);
    const handle = onDisk !== '' ? onDisk : (typeof record.ownerHandle === 'string' ? record.ownerHandle : '');
    // No handle anywhere means no way to tell this record from a namesake of another publisher:
    // leave it alone rather than guess.
    if (handle === '' || !handles.has(handle)) continue;
    const run = () => carryPublisherId({
      directory: join(skillsRoot, record.name),
      name: record.name,
      store,
      publisherId,
    });
    try {
      // The same lock table the installer uses, keyed by the **directory** (`local:<name>`) so
      // this shares one slot with an update, an uninstall and a metadata migration of the same
      // skill. A key built from `source:owner:slug` would not: the handle this record carries is
      // exactly what may differ between the two callers.
      const changed = typeof facts.withLock === 'function'
        ? await facts.withLock(writeLockKeyOf(record.name), run)
        : await run();
      if (changed) written += 1;
    } catch (error) {
      // A busy lock is the expected case here; a write failure means the directory is not ours
      // to change. Both are logged once and cost the read nothing.
      logger.warn({ route: 'market/versions', code: 'E_BACKFILL_WRITE', error });
    }
  }
  return written;
}
