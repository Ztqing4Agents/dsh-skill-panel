/**
 * The install pipeline: resolve, check, write, verify, land, record - and the same pipeline
 * for an update, which differs only in how it lands.
 *
 * The order is chosen so that the cheapest failure happens first. A SkillHub package
 * can list 72 files; fetching all of them only to discover that the package declares
 * an illegal name, or that this machine already has a skill by that name, would waste
 * a full download and hit the upstream 72 times. So `SKILL.md` is fetched alone, its
 * frontmatter is read, the name is checked, the target is stat-ed, and only then does
 * the rest of the package come down.
 *
 * Failure has one shape: nothing. The only thing that ever exists on disk before the
 * final rename is a dot-prefixed temp directory, which the scanner skips, and the
 * `finally` block removes it on every path. A skill directory is never partially
 * written, never renamed over an existing directory, and the ledger is only appended
 * after the directory has landed and read back clean.
 *
 * An update reuses every one of those stages and lands by exchanging two directories with
 * two renames, so at every instant exactly one whole version exists on disk. Because the
 * target directory is *edited in place* rather than created, failure after that point needs
 * three codes instead of one: restored (the old bytes are back), lost (the directory is gone
 * and the old version waits in a backup) and unconfirmed (the new version landed, the ledger
 * did not). `E_INSTALL_IO` only ever describes a failure before the swap.
 */
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { parseFrontmatter, setDisableModelInvocation } from '../frontmatter.js';
import { isSafeRelativePath, isSkillName, isWithin } from '../names.js';
import { asMarketError, marketError } from './errors.js';
import { mapLimit } from './upstream.js';

/** Total budget for one install, including every file download. */
export const INSTALL_BUDGET_MS = 120000;

/** Concurrent file downloads inside one install. */
export const FILE_CONCURRENCY = 4;

/** Installs allowed at once across the process. */
export const MAX_CONCURRENT_INSTALLS = 2;

/** The file every package must carry. */
export const FIRST_FILE = 'SKILL.md';

/** Prefix of the temp directory; the leading dot keeps the scanner away from it. */
export const TEMP_PREFIX = '.skc-install-';

/** Prefix of the staging directory an update writes into (same dot rule). */
export const UPDATE_PREFIX = '.skc-update-';

/** Prefix of the directory the replaced version is parked in until the swap is done. */
export const BACKUP_PREFIX = '.skc-backup-';

/**
 * Whether a path exists, without following a final symlink.
 * @param {string} path - absolute path.
 * @returns {Promise<boolean>} true when something is there.
 */
async function pathExists(path) {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read a file, or null when it is not there.
 * @param {string} path - absolute path.
 * @returns {Promise<Buffer|null>} the bytes.
 */
async function readIfPresent(path) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Best-effort directory fsync.
 * @param {string} directory - directory to sync.
 * @returns {Promise<void>} resolves either way.
 */
async function syncDirectory(directory) {
  let handle;
  try {
    handle = await open(directory, 'r');
    await handle.sync();
  } catch {
    // Directory fsync is not portable; the rename already landed.
  } finally {
    try {
      await handle?.close();
    } catch {
      // Already closed.
    }
  }
}

/**
 * Name one dot-prefixed working path inside the skills root, without creating it.
 *
 * The backup directory has to be named but *not* created: it comes into existence as the
 * rename target when the old version is moved aside, and renaming a directory onto an
 * existing empty one is portable only by accident.
 * @param {string} skillsRoot - directory the skill lives in.
 * @param {string} prefix - which working path this is.
 * @returns {string} the path.
 */
function dotPath(skillsRoot, prefix) {
  return join(skillsRoot, `${prefix}${process.pid}-${randomBytes(3).toString('hex')}`);
}

/**
 * Create one dot-prefixed working directory inside the skills root.
 *
 * The leading dot is the whole reason the scanner never sees a half-written package:
 * `lib/scan.js` skips dot entries, so the only visible moment of an install or an update
 * is the final rename.
 * @param {string} skillsRoot - directory the skill lives in.
 * @param {string} prefix - which working directory this is (install / update).
 * @returns {Promise<string>} the path.
 */
async function makeDotDir(skillsRoot, prefix) {
  const path = dotPath(skillsRoot, prefix);
  try {
    await mkdir(path, { mode: 0o755 });
  } catch (cause) {
    throw marketError('E_INSTALL_IO', `could not create the staging directory (${describe(cause)})`);
  }
  return path;
}

/**
 * Create the dot-prefixed temp directory for one install.
 * @param {string} skillsRoot - directory the skill will land in.
 * @returns {Promise<string>} the temp path.
 */
async function makeTempDir(skillsRoot) {
  return makeDotDir(skillsRoot, TEMP_PREFIX);
}

/**
 * Describe a system error without leaking a stack.
 * @param {unknown} cause - whatever was thrown.
 * @returns {string} a short description.
 */
function describe(cause) {
  if (cause instanceof Error) {
    const code = typeof cause.code === 'string' ? cause.code : '';
    return code === '' ? cause.message : `${code}: ${cause.message}`;
  }
  return String(cause);
}

/**
 * Write one package file inside the staging directory, refusing to overwrite.
 * @param {string} root - staging directory.
 * @param {string} relative - package path, `/` separated.
 * @param {Buffer} bytes - contents.
 * @returns {Promise<void>} resolves once the bytes are durable.
 */
async function writePackageFile(root, relative, bytes) {
  if (!isSafeRelativePath(relative)) {
    throw marketError('E_PACKAGE_INVALID', `package path is not a safe relative path: ${relative}`);
  }
  const target = join(root, ...relative.split('/'));
  if (!isWithin(root, target)) {
    throw marketError('E_PACKAGE_INVALID', `package path escapes the staging directory: ${relative}`);
  }
  try {
    await mkdir(dirname(target), { recursive: true, mode: 0o755 });
  } catch (cause) {
    throw marketError('E_INSTALL_IO', `could not create a package directory (${describe(cause)})`);
  }
  let handle;
  try {
    handle = await open(target, 'wx', 0o644);
    await handle.writeFile(bytes);
    await handle.sync();
  } catch (cause) {
    if (cause?.code === 'EEXIST') {
      throw marketError('E_PACKAGE_INVALID', `the package lists the same path twice: ${relative}`);
    }
    throw marketError('E_INSTALL_IO', `could not write ${relative} (${describe(cause)})`);
  } finally {
    try {
      await handle?.close();
    } catch {
      // Already closed.
    }
  }
}

/**
 * Fetch one package file and verify it against the manifest.
 * @param {object} deps - installer dependencies.
 * @param {object} packagePlan - SourcePlan.
 * @param {string} path - manifest path.
 * @param {number} deadline - epoch milliseconds the whole install must finish by.
 * @returns {Promise<Buffer>} the verified bytes.
 */
async function fetchVerified(deps, packagePlan, path, deadline) {
  if (!isSafeRelativePath(path)) {
    throw marketError('E_PACKAGE_INVALID', `package path is not a safe relative path: ${path}`);
  }
  const entry = packagePlan.files.find((file) => file.path === path);
  if (entry === undefined) throw marketError('E_PACKAGE_INVALID', `the package does not list ${path}`);
  if (deps.now() > deadline) {
    throw marketError('E_SOURCE_TIMEOUT', 'the install exceeded its time budget');
  }
  let bytes;
  try {
    bytes = await deps.source.fetchFile(packagePlan, path, deps.io);
  } catch (error) {
    const failure = asMarketError(error);
    if (failure.code === 'E_SOURCE_UNAVAILABLE' || failure.code === 'E_SOURCE_BAD_RESPONSE') {
      throw marketError('E_DOWNLOAD_FAILED', failure.message, { path });
    }
    throw failure;
  }
  if (!Buffer.isBuffer(bytes)) {
    throw marketError('E_PACKAGE_INVALID', `the package served no bytes for ${path}`);
  }
  if (typeof entry.size === 'number' && entry.size !== null && bytes.length !== entry.size) {
    throw marketError('E_PACKAGE_INVALID', `size mismatch for ${path}`, { path });
  }
  if (typeof entry.sha256 === 'string' && entry.sha256 !== '') {
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== entry.sha256) throw marketError('E_PACKAGE_INVALID', `sha256 mismatch for ${path}`, { path });
  }
  return bytes;
}

/** The seven keys this plugin writes into `_meta.json`. Everything else is the package's. */
const OUR_META_KEYS = ['source', 'publisherId', 'ownerHandle', 'slug', 'version', 'name', 'installedAt'];

/**
 * Collapse the nested shape (2026-11-29 only, `_skc`) into flat keys.
 *
 * That round put our keys under `_skc` so they could not collide with the package's own
 * `ownerId`; the naming rule (`publisherId`) makes the nesting unnecessary, and a document
 * that carries both shapes has to keep working - so the nested object is merged over the top
 * level (our `slug`/`version` win, which is what "the version this machine actually has"
 * means) and the `_skc` key itself is dropped, never written back.
 * @param {unknown} document - parsed `_meta.json`.
 * @returns {Record<string, unknown>} a flat document.
 */
function flattenMeta(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return {};
  const flat = { ...document };
  const nested = flat._skc;
  delete flat._skc;
  if (typeof nested !== 'object' || nested === null || Array.isArray(nested)) return flat;
  // The nested `ownerId` is our publisher id under its old name, not the package's numeric one:
  // merging it as `ownerId` would overwrite the package's account id that sits at the top level.
  const { ownerId: legacyId, ...rest } = /** @type {Record<string, unknown>} */ (nested);
  Object.assign(flat, rest);
  if (flat.publisherId === undefined && legacyId !== undefined) flat.publisherId = legacyId;
  return flat;
}

/**
 * Whether a `_meta.json` document is one this plugin wrote.
 *
 * Two markers at once - `source` and `installedAt` - because neither is enough on its own: a
 * package may ship a `source`, and nothing upstream writes `installedAt`. `installedAt` counts
 * as both an epoch-millisecond number (what every writer emits now) and an ISO string (what the
 * shapes before it wrote).
 * @param {unknown} document - parsed (and flattened) `_meta.json`.
 * @returns {boolean} true when it carries our markers.
 */
function carriesOurKeys(document) {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return false;
  if (typeof document.source !== 'string' || document.source === '') return false;
  const stamp = document.installedAt;
  if (typeof stamp === 'number') return Number.isFinite(stamp);
  return typeof stamp === 'string' && stamp !== '';
}

/**
 * Drop a leftover `ownerId` that holds one of our old handles instead of the package's id.
 *
 * Both sides have used the key `ownerId`, so the key name cannot decide whose value this is;
 * its **shape** can. Package ids are account numbers (`820028`, sometimes written as the string
 * `"820028"`), while every id this plugin has ever put there is an opaque handle or stable id
 * with letters, `-` or `_` in it (`indiv-ztqing`, `guipi888`, `user_7e37093e`). So: all-digits
 * means the package's, anything else means ours and is dropped - we write our id under
 * `publisherId` now, and leaving the old spelling behind would put two id-shaped keys named as
 * if they described the same thing in one file.
 *
 * Only documents that are ours are touched: a plain upstream `_meta.json` (no `source`, no
 * `installedAt`) keeps every key it brought, whatever its `ownerId` looks like.
 * @param {Record<string, unknown>} document - flattened `existing`.
 * @returns {Record<string, unknown>} the same document, minus a stale own `ownerId`.
 */
function dropStaleOwnOwnerId(document) {
  if (!carriesOurKeys(document) || !Object.hasOwn(document, 'ownerId')) return document;
  const value = document.ownerId;
  const isPackageId = (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && /^\d+$/.test(value));
  if (isPackageId) return document;
  const { ownerId: _stale, ...rest } = document;
  return rest;
}

/**
 * Write the provenance metadata the partition ladder reads - **without touching upstream's
 * keys**.
 *
 * `_meta.json` belongs to the package (ClawHub's CLI writes `ownerId` as an internal numeric
 * id, `publishedAt`, `slug`, `version`), so this function writes exactly the seven keys this
 * plugin owns and leaves every other key alone:
 *
 * ```json
 * { "ownerId": "820028", "publishedAt": 1795886930890,
 *   "source": "skillhub", "publisherId": "user_7e37093e", "ownerHandle": "indiv-ztqing",
 *   "slug": "dev-docs-standards", "version": "1.3.1", "name": "dev-docs-standards",
 *   "installedAt": 1795886930890 }
 * ```
 *
 * One layer, not two: `_skc` was a collision guard for `ownerId`, and the field is now called
 * `publisherId`, so nesting only added a level for a reader to step through. The two keys that
 * exist on both sides are resolved by rule, not by luck - `slug` and `version` are written from
 * this install (upstream forbids changing a slug, and the version on disk is what an update
 * compares against), everything else at the top level is kept value for value.
 *
 * `ownerId` and `publishedAt` are never written by this function: they are the package's
 * evidence, and this plugin has its own key for its own id. The one exception is a leftover
 * `ownerId` in a document that is ours - if its value is not all digits it is a handle this
 * plugin wrote in an earlier round, and it is dropped rather than preserved
 * (`dropStaleOwnOwnerId`).
 * @param {string} root - staging directory.
 * @param {object} facts - what was installed, and what the package already said.
 * @returns {Promise<{paths: string[], upstream: Record<string, unknown>}>} the relative paths
 *   written (so the caller counts distinct files instead of writes) and the top-level keys that
 *   were kept, for the read-back assertion.
 */
async function writeMeta(root, facts) {
  const metaPath = join(root, '_meta.json');
  // `facts.metaBytes` is the package's own bytes when the plan could read them (a zip package
  // ships no `_meta.json` beside its files, so the staged read would find nothing).
  const original = facts.metaBytes ?? await readIfPresent(metaPath);
  let existing = {};
  if (original !== null && original !== undefined) {
    try {
      const parsed = JSON.parse(original.toString('utf8'));
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) existing = flattenMeta(parsed);
    } catch {
      // Not JSON: nothing to preserve, and a JSON document cannot carry the bytes.
      existing = {};
    }
  } else if (facts.meta !== null && typeof facts.meta === 'object' && !Array.isArray(facts.meta)) {
    existing = flattenMeta(facts.meta);
  }
  const upstream = {};
  for (const [key, value] of Object.entries(dropStaleOwnOwnerId(existing))) {
    if (OUR_META_KEYS.includes(key)) continue;
    upstream[key] = value;
  }
  const document = {
    ...upstream,
    source: facts.sourceId,
    // `publisherId` is the publisher's stable id, `ownerHandle` the handle this install used.
    // The id may legitimately be `''` (upstream answered without a namespace): writing a handle
    // here instead would look like an id to every reader and break the next rename.
    publisherId: typeof facts.publisherId === 'string' ? facts.publisherId : '',
    ownerHandle: facts.ownerHandle,
    slug: facts.slug,
    version: facts.version,
    name: facts.name,
    // Epoch milliseconds, the same shape as upstream's `publishedAt` - one instant per file,
    // not two dialects of the same instant. `facts.now` is the injected clock (already ms).
    installedAt: typeof facts.now === 'number' && Number.isFinite(facts.now) ? facts.now : Date.now(),
  };
  try {
    await writeFile(metaPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  } catch (cause) {
    throw marketError('E_INSTALL_IO', `could not write the install metadata (${describe(cause)})`);
  }
  return { paths: ['_meta.json'], upstream };
}

/**
 * Read the version a pre-existing skill directory declares, when it says.
 *
 * A same-name directory can be hand-made or installed by another tool, so its version
 * is often unknown; the error then reports `null` rather than echoing the version the
 * caller asked for, which would be a claim about somebody else's directory.
 * @param {string} directory - existing skill directory.
 * @returns {Promise<string|null>} the declared version, or null.
 */
async function existingVersion(directory) {
  const metaText = await readIfPresent(join(directory, '_meta.json'));
  if (metaText === null) return null;
  try {
    // Flattened first: a document this plugin wrote carries our `version` at the top level, and
    // a nested (2026-11-29) one has to be read through the same lens. A hand-copied package
    // reads the same way, which is correct - `version` is the version on disk either way.
    const meta = flattenMeta(JSON.parse(metaText.toString('utf8')));
    return typeof meta.version === 'string' && meta.version !== '' ? meta.version : null;
  } catch {
    return null;
  }
}

/**
 * Read the staged result back and assert it is what the caller is about to report.
 * @param {string} directory - landed skill directory.
 * @param {string} name - declared name.
 * @param {string} sourceId - adapter id.
 * @returns {Promise<void>} resolves when the directory reads back clean.
 */
async function verifyLanded(directory, name, sourceId) {
  const skillText = await readIfPresent(join(directory, FIRST_FILE));
  if (skillText === null) throw marketError('E_INSTALL_IO', 'the installed skill has no SKILL.md');
  let parsedName = '';
  try {
    const declared = parseFrontmatter(skillText.toString('utf8')).name;
    parsedName = typeof declared === 'string' ? declared.trim() : '';
  } catch {
    parsedName = '';
  }
  if (parsedName !== name) {
    throw marketError('E_INSTALL_IO', 'the installed SKILL.md does not declare the name it was installed as');
  }
  const metaText = await readIfPresent(join(directory, '_meta.json'));
  if (metaText === null) throw marketError('E_INSTALL_IO', 'the installed skill has no _meta.json');
  let meta;
  try {
    meta = JSON.parse(metaText.toString('utf8'));
  } catch {
    throw marketError('E_INSTALL_IO', 'the installed _meta.json is not JSON');
  }
  // Flattened: `source` is ours and lives at the top level. A flat document written before the
  // `publisherId` rename has it there too, and a nested one is read through the same lens.
  const flat = flattenMeta(meta);
  if (typeof flat.source !== 'string' || flat.source !== sourceId) {
    throw marketError('E_INSTALL_IO', 'the installed _meta.json does not name its source');
  }
}

/**
 * Read the enabled state a skill directory carries today.
 *
 * `disable-model-invocation` missing means enabled, which is the same reading
 * `lib/scan.js` does. Reading uses the frontmatter reader (block scalars included);
 * writing the value into the new package uses the byte-surgeon side, so each half keeps
 * its own rules (docs/contracts/data-model.md 3.2.4).
 * @param {string} directory - existing skill directory.
 * @returns {Promise<boolean>} true when the skill is disabled.
 */
async function readDisabledState(directory) {
  const bytes = await readIfPresent(join(directory, FIRST_FILE));
  if (bytes === null) {
    throw marketError('E_INSTALL_IO', 'the installed skill has no SKILL.md to carry its enabled state from');
  }
  return parseFrontmatter(bytes.toString('utf8')).disableModelInvocation === true;
}

/**
 * Carry the old enabled state onto the freshly staged package.
 *
 * The state is one line of the *old* file that has to end up in the *new* file's bytes.
 * `setDisableModelInvocation` is the only legal way to change that line (AGENTS.md 7):
 * it keeps the new file's own CRLF / BOM / comments and never borrows the old file's
 * endings - those belong to the upstream package. Nothing is written when the new file
 * already says the right thing.
 * @param {string} staged - staging directory holding the new package.
 * @param {boolean} disabled - the state to write.
 * @returns {Promise<void>} resolves once the staged SKILL.md carries that state.
 */
async function carryDisabledState(staged, disabled) {
  const path = join(staged, FIRST_FILE);
  const bytes = await readIfPresent(path);
  if (bytes === null) throw marketError('E_INSTALL_IO', 'the staged package has no SKILL.md');
  let next;
  try {
    next = setDisableModelInvocation(bytes, disabled);
  } catch (cause) {
    throw marketError('E_INSTALL_IO', `could not carry the enabled state over (${describe(cause)})`);
  }
  if (next.changed === false) return;
  try {
    await writeFile(path, next.next);
  } catch (cause) {
    throw marketError('E_INSTALL_IO', `could not write the carried enabled state (${describe(cause)})`);
  }
}

/**
 * Read the staged result back and assert everything the caller is about to report.
 *
 * This runs *before* the swap, so a staged package that lost its name, its enabled state
 * or its provenance costs the user nothing: the target directory has not been touched.
 * Two assertions about `_meta.json`, and the second is the one this shape exists for: our
 * seven keys are exactly what we meant to write, **and** every other key the package brought is
 * still there with its original value. A write that "kept" upstream's `publishedAt` by dropping
 * it would otherwise look like a success.
 * @param {string} directory - staging directory.
 * @param {{name: string, sourceId: string, publisherId: string, ownerHandle: string, slug: string,
 *   version: string, disabled: boolean, upstream?: Record<string, unknown>}} facts - what the
 *   staged package must say, and the top-level keys that must survive.
 * @returns {Promise<void>} resolves when the staged package reads back clean.
 */
async function verifyStaged(directory, facts) {
  const skillText = await readIfPresent(join(directory, FIRST_FILE));
  if (skillText === null) throw marketError('E_INSTALL_IO', 'the staged skill has no SKILL.md');
  const parsed = parseFrontmatter(skillText.toString('utf8'));
  const parsedName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  if (parsedName !== facts.name) {
    throw marketError('E_INSTALL_IO', 'the staged SKILL.md does not declare the name it is replacing');
  }
  if (parsed.disableModelInvocation !== facts.disabled) {
    throw marketError('E_INSTALL_IO', 'the staged SKILL.md lost the enabled state it was given');
  }
  const metaText = await readIfPresent(join(directory, '_meta.json'));
  if (metaText === null) throw marketError('E_INSTALL_IO', 'the staged skill has no _meta.json');
  let meta;
  try {
    meta = JSON.parse(metaText.toString('utf8'));
  } catch {
    throw marketError('E_INSTALL_IO', 'the staged _meta.json is not JSON');
  }
  const flat = flattenMeta(meta);
  const expectedId = typeof facts.publisherId === 'string' ? facts.publisherId : '';
  // Exact on every key: `writeMeta` always writes all seven (`publisherId` may be `''`),
  // so there is no "only assert when non-empty" branch to get wrong. `installedAt` is checked
  // for shape rather than equality - it is stamped inside `writeMeta`, not passed in.
  const same = flat.source === facts.sourceId
    && flat.publisherId === expectedId
    && flat.ownerHandle === facts.ownerHandle
    && flat.slug === facts.slug
    && flat.version === facts.version
    && flat.name === facts.name
    && typeof flat.installedAt === 'number' && Number.isFinite(flat.installedAt);
  if (!same) throw marketError('E_INSTALL_IO', 'the staged _meta.json does not describe this update');
  const kept = facts.upstream === undefined || facts.upstream === null ? {} : facts.upstream;
  for (const [key, value] of Object.entries(kept)) {
    if (JSON.stringify(flat[key]) !== JSON.stringify(value)) {
      throw marketError('E_INSTALL_IO', `the staged _meta.json lost the package key ${key}`);
    }
  }
  if (Object.hasOwn(meta, '_skc')) {
    throw marketError('E_INSTALL_IO', 'the staged _meta.json still carries the retired nested ledger');
  }
}

/**
 * Put the parked old version back where the skill directory belongs.
 * @param {string} backup - parked directory.
 * @param {string} target - where it has to be.
 * @returns {Promise<boolean>} true when the rename landed.
 */
async function restoreBackup(backup, target) {
  try {
    await rename(backup, target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run one install while holding the per-target lock.
 * @param {object} deps - installer dependencies.
 * @param {{sourceId: string, source: object, owner: string, slug: string, version: string|null}} ref - item reference.
 * @returns {Promise<object>} the install result.
 */
async function installLocked(baseDeps, ref) {
  const deps = { ...baseDeps, source: ref.source };
  const deadline = deps.now() + INSTALL_BUDGET_MS;
  let temp = null;
  try {
    const packagePlan = await deps.source.plan(
      { owner: ref.owner, slug: ref.slug, version: ref.version },
      deps.io,
    );
    if (!Array.isArray(packagePlan?.files) || packagePlan.files.length === 0) {
      throw marketError('E_PACKAGE_INVALID', 'the source returned an empty package manifest');
    }
    const version = typeof packagePlan.version === 'string' && packagePlan.version !== ''
      ? packagePlan.version
      : ref.version;
    if (packagePlan.meta !== null && typeof packagePlan.meta === 'object'
      && typeof packagePlan.meta.version === 'string' && typeof version === 'string'
      && packagePlan.meta.version !== version) {
      throw marketError(
        'E_PACKAGE_INVALID',
        `the package declares version ${packagePlan.meta.version}, the request was ${version}`,
        { path: FIRST_FILE },
      );
    }
    const skillBytes = await fetchVerified(deps, packagePlan, FIRST_FILE, deadline);
    let declaredName = '';
    try {
      const parsed = parseFrontmatter(skillBytes.toString('utf8'));
      declaredName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    } catch {
      declaredName = '';
    }
    if (!isSkillName(declaredName)) {
      throw marketError(
        'E_SKILL_NAME_INVALID',
        `the package declares an invalid name: ${declaredName === '' ? '(missing)' : declaredName}`,
        { declaredName, source: ref.sourceId, owner: ref.owner, slug: ref.slug },
      );
    }
    const target = join(deps.skillsRoot, declaredName);
    if (!isWithin(deps.skillsRoot, target)) {
      throw marketError('E_SKILL_NAME_INVALID', 'the declared name does not resolve inside the skills root', {
        declaredName,
      });
    }
    if (await pathExists(target)) {
      throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
        path: target,
        existing: { name: declaredName, version: await existingVersion(target) },
      });
    }

    temp = await makeTempDir(deps.skillsRoot);
    const written = [{ path: FIRST_FILE, size: skillBytes.length }];
    await writePackageFile(temp, FIRST_FILE, skillBytes);
    const rest = packagePlan.files.filter((file) => file.path !== FIRST_FILE);
    await mapLimit(rest, FILE_CONCURRENCY, async (file) => {
      const bytes = await fetchVerified(deps, packagePlan, file.path, deadline);
      await writePackageFile(temp, file.path, bytes);
      written.push({ path: file.path, size: bytes.length });
    });
    const { paths: metaPaths } = await writeMeta(temp, {
      sourceId: ref.sourceId,
      // The id comes from the plan (the manifest response), never from the request: the
      // browser is not allowed to name an identity (hard constraint 6).
      publisherId: packagePlan.publisherId ?? '',
      ownerHandle: ref.owner,
      slug: ref.slug,
      version,
      name: declaredName,
      meta: packagePlan.meta,
      metaBytes: packagePlan.metaBytes,
      now: deps.now(),
    });
    await syncDirectory(temp);

    try {
      await mkdir(target, { mode: 0o755 });
    } catch (cause) {
      if (cause?.code === 'EEXIST') {
        throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
          path: target,
          existing: { name: declaredName, version: await existingVersion(target) },
        });
      }
      throw marketError('E_INSTALL_IO', `could not claim the skill directory (${describe(cause)})`);
    }
    try {
      await rename(temp, target);
      temp = null;
    } catch (cause) {
      await rm(target, { recursive: true, force: true });
      if (cause?.code === 'EEXIST' || cause?.code === 'ENOTEMPTY') {
        throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
          path: target,
          existing: { name: declaredName, version: await existingVersion(target) },
        });
      }
      throw marketError('E_INSTALL_IO', `could not move the skill into place (${describe(cause)})`);
    }
    await syncDirectory(deps.skillsRoot);

    try {
      await verifyLanded(target, declaredName, ref.sourceId);
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }

    const totalBytes = written.reduce((sum, file) => sum + file.size, 0);
    /** Distinct paths that now exist on disk: a package `_meta.json` is overwritten,
     * not added, so counting write operations would report one file too many. */
    const paths = new Set(written.map((file) => file.path));
    for (const metaPath of metaPaths) paths.add(metaPath);
    try {
      await deps.store.append({
        source: ref.sourceId,
        publisherId: packagePlan.publisherId ?? '',
        ownerHandle: ref.owner,
        slug: ref.slug,
        name: declaredName,
        version,
        files: paths.size,
        bytes: totalBytes,
      });
    } catch (cause) {
      throw marketError(
        'E_INSTALL_IO',
        `the skill landed but the ledger was not written (${describe(cause)})`,
        { path: target, name: declaredName },
      );
    }
    return {
      name: declaredName,
      path: target,
      version,
      source: ref.sourceId,
      owner: ref.owner,
      slug: ref.slug,
      files: paths.size,
      bytes: totalBytes,
    };
  } finally {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true });
    }
  }
}

/**
 * Run one overwrite-install while holding the same per-target lock `install` takes.
 *
 * The stages are the install pipeline's plus the two only an update has: carrying the old
 * enabled state onto the new package (before the swap, because it is written into the new
 * bytes) and swapping directories instead of creating one. Nothing touches the target
 * until the swap, so every earlier failure leaves the old version byte-identical; the swap
 * is two renames, so at every instant one whole directory exists on disk. After the swap
 * the three new codes take over: restored (old version whole again), lost (directory gone,
 * old version parked in `.skc-backup-*`, kept) and unconfirmed (new version landed and read
 * back, ledger not written, backup kept).
 * @param {object} baseDeps - installer dependencies.
 * @param {{sourceId: string, source: object, owner: string, slug: string, version: string,
 *   name: string}} ref - the update: identity, target version and the existing directory name.
 * @param {string} target - the skill directory being replaced.
 * @returns {Promise<object>} the update result, including `from`.
 */
async function updateLocked(baseDeps, ref, target) {
  const deps = { ...baseDeps, source: ref.source };
  const deadline = deps.now() + INSTALL_BUDGET_MS;
  const name = ref.name;
  const to = ref.version;
  const from = await existingVersion(target);
  let temp = null;
  let backup = null;
  let keepBackup = false;
  try {
    const packagePlan = await deps.source.plan({ owner: ref.owner, slug: ref.slug, version: to }, deps.io);
    if (!Array.isArray(packagePlan?.files) || packagePlan.files.length === 0) {
      throw marketError('E_PACKAGE_INVALID', 'the source returned an empty package manifest');
    }
    if (packagePlan.meta !== null && typeof packagePlan.meta === 'object'
      && typeof packagePlan.meta.version === 'string' && packagePlan.meta.version !== to) {
      throw marketError(
        'E_PACKAGE_INVALID',
        `the package declares version ${packagePlan.meta.version}, the request was ${to}`,
        { path: FIRST_FILE },
      );
    }
    const skillBytes = await fetchVerified(deps, packagePlan, FIRST_FILE, deadline);
    let declaredName = '';
    try {
      const parsed = parseFrontmatter(skillBytes.toString('utf8'));
      declaredName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    } catch {
      declaredName = '';
    }
    if (!isSkillName(declaredName)) {
      throw marketError(
        'E_SKILL_NAME_INVALID',
        `the package declares an invalid name: ${declaredName === '' ? '(missing)' : declaredName}`,
        { declaredName, name, source: ref.sourceId, owner: ref.owner, slug: ref.slug },
      );
    }
    if (declaredName !== name) {
      // Its own code, not `E_SKILL_NAME_INVALID`: after an upstream rename the incoming
      // package is usually perfectly well formed, it simply is not this directory's skill -
      // and "this package declares an invalid name" would send the reader looking for a
      // broken package that is not there. The owner in `ref` is the current handle (the
      // browser sends the one it was handed), so a renamed namespace does not change any
      // stage of this pipeline: identities in `_meta.json` and the ledger are written from
      // `ref`, which is already the new one.
      throw marketError(
        'E_SKILL_NAME_MISMATCH',
        `the package declares ${declaredName}, the installed skill is ${name}`,
        { declaredName, name },
      );
    }
    temp = await makeDotDir(deps.skillsRoot, UPDATE_PREFIX);
    const written = [{ path: FIRST_FILE, size: skillBytes.length }];
    await writePackageFile(temp, FIRST_FILE, skillBytes);
    const rest = packagePlan.files.filter((file) => file.path !== FIRST_FILE);
    await mapLimit(rest, FILE_CONCURRENCY, async (file) => {
      const bytes = await fetchVerified(deps, packagePlan, file.path, deadline);
      await writePackageFile(temp, file.path, bytes);
      written.push({ path: file.path, size: bytes.length });
    });
    const { paths: metaPaths, upstream: keptUpstream } = await writeMeta(temp, {
      sourceId: ref.sourceId,
      publisherId: packagePlan.publisherId ?? '',
      ownerHandle: ref.owner,
      slug: ref.slug,
      version: to,
      name,
      meta: packagePlan.meta,
      // The package's own document wins when it ships one - that is upstream's current evidence.
      // Otherwise the keys already on disk are the thing "only ever add" has to preserve: an
      // update replaces the whole directory, so without this an update from a package that
      // carries no `_meta.json` would eat the `ownerId`/`publishedAt` the last one left there.
      metaBytes: packagePlan.metaBytes ?? (await readIfPresent(join(target, '_meta.json'))),
      now: deps.now(),
    });
    const disabled = await readDisabledState(target);
    await carryDisabledState(temp, disabled);
    await syncDirectory(temp);
    await verifyStaged(temp, {
      name,
      sourceId: ref.sourceId,
      publisherId: packagePlan.publisherId ?? '',
      ownerHandle: ref.owner,
      slug: ref.slug,
      version: to,
      disabled,
      // The top-level keys `writeMeta` decided to keep: the read-back has to prove they are
      // still there, value for value, or an update would silently eat what the package said.
      upstream: keptUpstream,
    });
    backup = dotPath(deps.skillsRoot, BACKUP_PREFIX);
    try {
      await rename(target, backup);
    } catch (cause) {
      backup = null;
      throw marketError('E_INSTALL_IO', `could not move the old version aside (${describe(cause)})`);
    }
    try {
      await rename(temp, target);
      temp = null;
    } catch (cause) {
      const restored = await restoreBackup(backup, target);
      keepBackup = !restored;
      if (restored) {
        throw marketError('E_UPDATE_RESTORED', `the swap failed, ${name} was restored`, { name, path: target, from });
      }
      throw marketError(
        'E_UPDATE_LOST',
        `the swap failed and the old version is at ${backup} (${describe(cause)})`,
        { name, path: target, backup, from },
      );
    }
    await syncDirectory(deps.skillsRoot);
    try {
      await verifyLanded(target, name, ref.sourceId);
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      const restored = await restoreBackup(backup, target);
      keepBackup = !restored;
      if (restored) {
        throw marketError('E_UPDATE_RESTORED', `the new version did not read back, ${name} was restored`, {
          name, path: target, from,
        });
      }
      throw marketError(
        'E_UPDATE_LOST',
        `the new version did not read back and the old one is at ${backup} (${describe(error)})`,
        { name, path: target, backup, from },
      );
    }
    const totalBytes = written.reduce((sum, file) => sum + file.size, 0);
    const paths = new Set(written.map((file) => file.path));
    for (const metaPath of metaPaths) paths.add(metaPath);
    try {
      await deps.store.append({
        source: ref.sourceId,
        publisherId: packagePlan.publisherId ?? '',
        ownerHandle: ref.owner,
        slug: ref.slug,
        name,
        version: to,
        files: paths.size,
        bytes: totalBytes,
      });
    } catch (cause) {
      keepBackup = true;
      throw marketError(
        'E_UPDATE_UNCONFIRMED',
        `the new version landed but the ledger was not written (${describe(cause)})`,
        { name, path: target, from },
      );
    }
    try {
      await rm(backup, { recursive: true, force: true });
    } catch {
      // U10 is housekeeping: the update already succeeded.
    }
    backup = null;
    return {
      name,
      path: target,
      version: to,
      from,
      source: ref.sourceId,
      owner: ref.owner,
      slug: ref.slug,
      files: paths.size,
      bytes: totalBytes,
    };
  } finally {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true });
    }
    if (backup !== null && !keepBackup) {
      try {
        await rm(backup, { recursive: true, force: true });
      } catch {
        // Same housekeeping rule as U10.
      }
    }
  }
}

/**
 * Build the installer for one skills root.
 *
 * An install and an update are the same write, so they share one lock table and one
 * concurrency cap: a skill being installed cannot be updated at the same time, and two
 * updates of the same skill queue on the same key rather than racing for one directory.
 * The installed tab's add/remove writes join that same table through `withWriteLock`,
 * because a directory being replaced by an update and a directory being deleted by the
 * panel are also the same kind of write.
 * @param {{skillsRoot: string, io: object, sourceById: (id: string) => object|undefined,
 *   store: object, now?: () => number}} options - dependencies.
 * @returns {{install: Function, update: Function, withWriteLock: Function}} the installer.
 */
export function createInstaller(options) {
  const skillsRoot = typeof options.skillsRoot === 'string' ? options.skillsRoot : '';
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const state = { locks: new Set(), running: 0 };

  /**
   * Run one write while holding its identity lock and a global slot.
   * @param {string} lockKey - identity of the write; two runs with one key never overlap.
   * @param {Function} run - the work, called with no arguments.
   * @returns {Promise<object>} whatever `run` returns.
   */
  async function withSlot(lockKey, run) {
    if (state.locks.has(lockKey)) {
      throw marketError('E_INSTALL_BUSY', 'this skill is already being installed');
    }
    if (state.running >= MAX_CONCURRENT_INSTALLS) {
      throw marketError('E_INSTALL_BUSY', 'too many installs are running');
    }
    state.locks.add(lockKey);
    state.running += 1;
    try {
      return await run();
    } finally {
      state.locks.delete(lockKey);
      state.running -= 1;
    }
  }

  /**
   * Run one market write while holding the identity derived from the item reference.
   * @param {{sourceId: string, owner: string, slug: string}} ref - item reference.
   * @param {Function} run - receives the resolved adapter.
   * @returns {Promise<object>} whatever `run` returns.
   */
  async function withLock(ref, run) {
    const source = options.sourceById(ref.sourceId);
    if (source === undefined) {
      throw marketError('E_BAD_QUERY', `unknown source: ${ref.sourceId}`);
    }
    return withSlot(`${ref.sourceId}:${ref.owner}:${ref.slug}`, () => run(source));
  }

  return {
    /**
     * Take a write slot under a caller-chosen key.
     *
     * The local face names its writes `local:<name>`: that key cannot collide with a
     * market key (`<source>:<owner>:<slug>`), so an add and an install of the same
     * skill name are two slots on one table rather than two tables.
     * @param {string} key - non-empty lock identity.
     * @param {Function} run - the work to run while holding the slot.
     * @returns {Promise<unknown>} whatever `run` returns.
     * @throws {import('./errors.js').MarketError} `E_BAD_QUERY` for an empty key,
     *   `E_INSTALL_BUSY` when the key is already running or the global cap is reached.
     */
    async withWriteLock(key, run) {
      if (typeof key !== 'string' || key === '') {
        throw marketError('E_BAD_QUERY', 'a write lock needs a non-empty key');
      }
      if (typeof run !== 'function') {
        throw marketError('E_BAD_QUERY', 'a write lock needs something to run');
      }
      return withSlot(key, run);
    },
    /**
     * Install one market item.
     * @param {{sourceId: string, owner: string, slug: string, version: string|null}} ref - item reference.
     * @returns {Promise<object>} the install result.
     * @throws {import('./errors.js').MarketError} on every failure path.
     */
    async install(ref) {
      return withLock(ref, (source) => installLocked({
        skillsRoot,
        io: options.io,
        store: options.store,
        now,
      }, { ...ref, source }));
    },
    /**
     * Overwrite-install one market item over the directory it already occupies.
     * @param {{sourceId: string, owner: string, slug: string, version: string, name: string}} ref -
     *   identity, target version and the existing directory name.
     * @param {string} target - the skill directory to replace; the route resolved it from
     *   a fresh scan, so a target outside the skills root is a programming error.
     * @returns {Promise<object>} the update result, including `from`.
     * @throws {import('./errors.js').MarketError} on every failure path.
     */
    async update(ref, target) {
      if (!isWithin(skillsRoot, target)) {
        throw marketError('E_NOT_MARKET_INSTALLED', 'the update target is not a skill directory this panel owns');
      }
      return withLock(ref, (source) => updateLocked({
        skillsRoot,
        io: options.io,
        store: options.store,
        now,
      }, { ...ref, source }, target));
    },
  };
}
