/**
 * The install pipeline's staging half: dot-prefixed working paths, metadata writing,
 * enabled-state carry-over, read-back checks and the staging stage itself.
 *
 * Extracted from `install.js` (M3 backend cleanup); the logic is unchanged.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseFrontmatter, setDisableModelInvocation } from '../frontmatter.js';
import { isSkillName, isWithin } from '../names.js';
import { marketError } from './errors.js';
import {
  META_SCHEMA_VERSION,
  OUR_META_KEYS,
  composeMeta,
} from './meta-schema.js';
import { mapLimit } from './upstream.js';
import { TEMP_PREFIX, UPDATE_PREFIX } from '../shared/constants.js';
import { pathExists, syncDirectory } from '../shared/fs-utils.js';
import {
  FILE_CONCURRENCY,
  FIRST_FILE,
  INSTALL_BUDGET_MS,
  describe,
  fetchVerified,
  readIfPresent,
  writePackageFile,
} from './install-fetch.js';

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
export function dotPath(skillsRoot, prefix) {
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
 * Write the provenance metadata the partition ladder reads - **without touching upstream's
 * keys**.
 *
 * `_meta.json` belongs to the package (ClawHub's CLI writes `ownerId` as an internal numeric
 * id, `publishedAt`, `slug`, `version`), so this function writes exactly the eight keys this
 * plugin owns and leaves every other key alone:
 *
 * ```json
 * { "schemaVersion": 2, "source": "skillhub", "publisherId": "user_7e37093e",
 *   "ownerHandle": "indiv-ztqing", "slug": "dev-docs-standards", "version": "1.3.1",
 *   "name": "dev-docs-standards", "installedAt": 1795886930890,
 *   "ownerId": "820028", "publishedAt": 1795886930890 }
 * ```
 *
 * Our keys sit at the top level beside the package's keys. The two keys that
 * exist on both sides are resolved by rule, not by luck - `slug` and `version` are written from
 * this install (upstream forbids changing a slug, and the version on disk is what an update
 * compares against), everything else at the top level is kept value for value.
 *
 * `ownerId` and `publishedAt` are never written by this function: they are the package's
 * evidence, and this plugin has its own key for its own id. A package's numeric `ownerId` is
 * read-only and stays value for value.
 * @param {string} root - staging directory.
 * @param {Record<string, any>} facts - what was installed, and what the package already said.
 * @returns {Promise<{paths: string[], upstream: Record<string, unknown>}>} the relative paths
 *   written (so the caller counts distinct files instead of writes) and the top-level keys that
 *   were kept, for the read-back assertion.
 */
export async function writeMeta(root, facts) {
  const metaPath = join(root, '_meta.json');
  // `facts.metaBytes` is the package's own bytes when the plan could read them (a zip package
  // ships no `_meta.json` beside its files, so the staged read would find nothing).
  const original = facts.metaBytes ?? await readIfPresent(metaPath);
  let existing = {};
  if (original !== null && original !== undefined) {
    try {
      const parsed = JSON.parse(original.toString('utf8'));
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        existing = /** @type {Record<string, any>} */ (parsed);
      }
    } catch {
      // Not JSON: nothing to preserve, and a JSON document cannot carry the bytes.
      existing = {};
    }
  } else if (facts.meta !== null && typeof facts.meta === 'object' && !Array.isArray(facts.meta)) {
    existing = facts.meta;
  }
  const upstream = {};
  for (const [key, value] of Object.entries(existing)) {
    if (OUR_META_KEYS.includes(key)) continue;
    upstream[key] = value;
  }
  const document = composeMeta(upstream, {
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
  });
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
export async function existingVersion(directory) {
  const info = await existingInfoOf(directory);
  return info.version;
}

/**
 * Read what an existing skill directory says about itself: version, source and owner.
 *
 * Used by `E_ALREADY_INSTALLED` so the browser can tell "already installed from this
 * source" from "occupied by another source" without guessing. Every field degrades to
 * empty/null when the directory is hand-made or carries no `_meta.json`.
 * @param {string} directory - existing skill directory.
 * @returns {Promise<{version: string|null, sourceId: string, ownerHandle: string}>} the facts.
 */
export async function existingInfoOf(directory) {
  const empty = { version: null, sourceId: '', ownerHandle: '' };
  const metaText = await readIfPresent(join(directory, '_meta.json'));
  if (metaText === null) return empty;
  try {
    const meta = JSON.parse(metaText.toString('utf8'));
    if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) return empty;
    return {
      // A document this plugin wrote carries our `version` at the top level. A hand-copied
      // package reads the same way, which is correct - `version` is the version on disk either way.
      version: typeof meta.version === 'string' && meta.version !== '' ? meta.version : null,
      sourceId: typeof meta.source === 'string' ? meta.source : '',
      ownerHandle: typeof meta.ownerHandle === 'string' ? meta.ownerHandle : '',
    };
  } catch {
    return empty;
  }
}

/**
 * Read the staged result back and assert it is what the caller is about to report.
 * @param {string} directory - landed skill directory.
 * @param {string} name - declared name.
 * @param {string} sourceId - adapter id.
 * @returns {Promise<void>} resolves when the directory reads back clean.
 */
export async function verifyLanded(directory, name, sourceId) {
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
  if (typeof meta.source !== 'string' || meta.source !== sourceId) {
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
 * eight keys are exactly what we meant to write, **and** every other key the package brought is
 * still there with its original value. A write that "kept" upstream's `publishedAt` by dropping
 * it would otherwise look like a success.
 * @param {string} directory - staging directory.
 * @param {{name: string, sourceId: string, publisherId: string, ownerHandle: string, slug: string,
 *   version: string, disabled: boolean, upstream?: Record<string, unknown>}} facts - what the
 *   staged package must say, and the top-level keys that must survive.
 * @returns {Promise<void>} resolves when the staged package reads back clean.
 */
export async function verifyStaged(directory, facts) {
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
  const flat = meta;
  const expectedId = typeof facts.publisherId === 'string' ? facts.publisherId : '';
  // Exact on every key: `writeMeta` always writes all eight (`publisherId` may be `''`),
  // so there is no "only assert when non-empty" branch to get wrong. `installedAt` is checked
  // for shape rather than equality - it is stamped inside `writeMeta`, not passed in.
  const same = flat.schemaVersion === META_SCHEMA_VERSION
    && flat.source === facts.sourceId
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
}

/**
 * Run the staging half of an install or an update: plan, validate the declared name,
 * create the dot-prefixed working directory, fetch the package files, write `_meta.json`
 * and - for an update - carry the enabled state and read the staged result back.
 *
 * The temporary directory belongs to the caller when this resolves; on failure this
 * function removes it itself. Landing (rename / exchange / rollback / ledger) stays in
 * `installLocked` and `updateLocked`.
 * @param {Record<string, any>} baseDeps - installer dependencies.
 * @param {{sourceId: string, source: Record<string, any>, owner: string, slug: string, version?: string,
 *   name?: string}} ref - item reference.
 * @param {{update?: boolean, target?: string}} [options] - update mode and target directory.
 * @returns {Promise<{temp: string, packagePlan: Record<string, any>, declaredName: string, target: string,
 *   version: string|undefined, written: {path: string, size: number}[],
 *   metaPaths: string[]}>} the staged package and the temp directory.
 */
export async function stagePackage(baseDeps, ref, options = {}) {
  const deps = /** @type {Record<string, any>} */ ({ ...baseDeps, source: ref.source });
  const deadline = deps.now() + INSTALL_BUDGET_MS;
  const update = options.update === true;
  const target = update ? options.target : null;
  let temp = null;
  try {
    const packagePlan = await deps.source.plan(
      { owner: ref.owner, slug: ref.slug, version: ref.version },
      deps.io,
      { now: deps.now, update },
    );
    if (!Array.isArray(packagePlan?.files) || packagePlan.files.length === 0) {
      throw marketError('E_PACKAGE_INVALID', 'the source returned an empty package manifest');
    }
    const version = update
      ? ref.version
      : (typeof packagePlan.version === 'string' && packagePlan.version !== ''
        ? packagePlan.version
        : ref.version);
    const declaredVersion = packagePlan.meta !== null && typeof packagePlan.meta === 'object'
      && typeof packagePlan.meta.version === 'string'
      ? packagePlan.meta.version
      : null;
    if (declaredVersion !== null && declaredVersion !== version && (update || typeof version === 'string')) {
      throw marketError(
        'E_PACKAGE_INVALID',
        `the package declares version ${declaredVersion}, the request was ${version}`,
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
        {
          declaredName,
          ...(update ? { name: ref.name } : {}),
          source: ref.sourceId,
          owner: ref.owner,
          slug: ref.slug,
        },
      );
    }
    let resolvedTarget = target;
    if (update) {
      if (declaredName !== ref.name) {
        // Its own code, not `E_SKILL_NAME_INVALID`: after an upstream rename the incoming
        // package is usually well formed, it simply is not this directory's skill - and
        // "this package declares an invalid name" would send the reader looking for a
        // broken package that is not there. The owner in `ref` is the current handle, so
        // a renamed namespace does not change any stage of this pipeline.
        throw marketError(
          'E_SKILL_NAME_MISMATCH',
          `the package declares ${declaredName}, the installed skill is ${ref.name}`,
          { declaredName, name: ref.name },
        );
      }
    } else {
      resolvedTarget = join(deps.skillsRoot, declaredName);
      if (!isWithin(deps.skillsRoot, resolvedTarget)) {
        throw marketError('E_SKILL_NAME_INVALID', 'the declared name does not resolve inside the skills root', {
          declaredName,
        });
      }
      if (await pathExists(resolvedTarget)) {
        const info = await existingInfoOf(resolvedTarget);
        throw marketError('E_ALREADY_INSTALLED', `a skill named ${declaredName} already exists`, {
          path: resolvedTarget,
          existing: {
            name: declaredName,
            version: info.version,
            sourceId: info.sourceId,
            ownerHandle: info.ownerHandle,
          },
        });
      }
    }
    temp = await makeDotDir(deps.skillsRoot, update ? UPDATE_PREFIX : TEMP_PREFIX);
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
      // The id comes from the plan (the manifest response), never from the request: the
      // browser is not allowed to name an identity (hard constraint 6).
      publisherId: packagePlan.publisherId ?? '',
      ownerHandle: ref.owner,
      slug: ref.slug,
      version,
      name: update ? ref.name : declaredName,
      meta: packagePlan.meta,
      // The package's own document wins when it ships one. Otherwise the keys already on
      // disk are the thing "only ever add" has to preserve: an update replaces the whole
      // directory, so without this fallback it would eat what the last package left there.
      metaBytes: update
        ? (packagePlan.metaBytes ?? (await readIfPresent(join(target, '_meta.json'))))
        : packagePlan.metaBytes,
      now: deps.now(),
    });
    let disabled = false;
    if (update) {
      disabled = await readDisabledState(target);
      await carryDisabledState(temp, disabled);
    }
    await syncDirectory(temp);
    if (update) {
      // The top-level keys `writeMeta` decided to keep: the read-back has to prove they are
      // still there, value for value, or an update would silently eat what the package said.
      await verifyStaged(temp, {
        name: ref.name,
        sourceId: ref.sourceId,
        publisherId: packagePlan.publisherId ?? '',
        ownerHandle: ref.owner,
        slug: ref.slug,
        version,
        disabled,
        upstream: keptUpstream,
      });
    }
    return {
      temp,
      packagePlan,
      declaredName,
      target: resolvedTarget,
      version,
      written,
      metaPaths,
    };
  } catch (error) {
    if (temp !== null) {
      await rm(temp, { recursive: true, force: true });
    }
    throw error;
  }
}
