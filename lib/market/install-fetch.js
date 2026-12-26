/**
 * The install pipeline's fetch half: read one file if present, describe a system error,
 * write one staged file without overwriting, and fetch one manifest file with its size
 * and sha256 checks.
 *
 * Extracted from `install.js` (M3 backend cleanup); the logic is unchanged.
 */
import { createHash } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { isSafeRelativePath, isWithin } from '../names.js';
import { asMarketError, marketError } from './errors.js';

/** Total budget for one install, including every file download. */
export const INSTALL_BUDGET_MS = 120000;

/** Concurrent file downloads inside one install. */
export const FILE_CONCURRENCY = 4;

/** The file every package must carry. */
export const FIRST_FILE = 'SKILL.md';

/**
 * Read a file, or null when it is not there.
 * @param {string} path - absolute path.
 * @returns {Promise<Buffer|null>} the bytes.
 */
export async function readIfPresent(path) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Describe a system error without leaking a stack.
 * @param {unknown} cause - whatever was thrown.
 * @returns {string} a short description.
 */
export function describe(cause) {
  if (cause instanceof Error) {
    const failure = /** @type {Error & { code?: unknown }} */ (cause);
    const code = typeof failure.code === 'string' ? failure.code : '';
    return code === '' ? failure.message : `${code}: ${failure.message}`;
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
export async function writePackageFile(root, relative, bytes) {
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
 * @param {Record<string, any>} deps - installer dependencies.
 * @param {Record<string, any>} packagePlan - SourcePlan.
 * @param {string} path - manifest path.
 * @param {number} deadline - epoch milliseconds the whole install must finish by.
 * @returns {Promise<Buffer>} the verified bytes.
 */
export async function fetchVerified(deps, packagePlan, path, deadline) {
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
    bytes = await deps.source.fetchFile(packagePlan, path, deps.io, { now: deps.now });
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
