#!/usr/bin/env node
/**
 * Recursive syntax check for every node-executable source file.
 *
 * `node --check` is the zero-dependency syntax gate for plain JS: it walks every `.js`
 * under `lib/` (all nested directories), plus the root entries `index.js` and `client.js`
 * and every `.mjs` direct child of `scripts/`. JSX is not understood by `node --check`;
 * the client sources are guarded by the esbuild build inside `check:client` instead.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Package root: this script lives one level down, in scripts/. */
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/**
 * Collect `.js` files under one directory, recursively.
 * @param {string} dir - absolute directory path.
 * @returns {string[]} absolute file paths in stable order.
 */
function jsFilesUnder(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...jsFilesUnder(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

/**
 * Collect `scripts/*.mjs` direct children.
 * @returns {string[]} absolute file paths in stable order.
 */
function scriptFiles() {
  let entries;
  try {
    entries = readdirSync(join(ROOT, 'scripts'), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
    .map((entry) => join(ROOT, 'scripts', entry.name));
}

const files = [
  join(ROOT, 'index.js'),
  join(ROOT, 'client.js'),
  ...jsFilesUnder(join(ROOT, 'lib')),
  ...scriptFiles(),
].sort((left, right) => relative(ROOT, left).localeCompare(relative(ROOT, right)));

const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.error !== undefined || result.status !== 0) {
    failures.push({ file: relative(ROOT, file), detail: result.error?.message ?? (result.stderr ?? '') });
  }
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`check-syntax: FAIL ${failure.file}`);
    if (failure.detail.trim() !== '') console.error(failure.detail.trimEnd());
  }
  process.exit(1);
}
console.log(`check-syntax: OK (${files.length} files)`);
