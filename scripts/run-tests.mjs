#!/usr/bin/env node
/**
 * Stable test entry shared by `npm test` and `npm run test:coverage`.
 *
 * Node 20's test runner does not expand a quoted glob (`test/**\/*.test.mjs`) the way Node
 * 22+ does, and Windows shells do not expand it either. This script recursively collects
 * `test/**\/*.test.mjs` (four columns: unit / client / routes / contracts), skipping
 * dot-directories (`test/.build`, `test/.tmp`), `node_modules` and `fixtures`, sorting by
 * POSIX relative path, and spawning `node --test` with explicit file paths — stable on
 * Node 20.6+ and every platform. Extra arguments (for example
 * `--experimental-test-coverage`) are forwarded before the file list.
 *
 * The TS/CSS/primitives loader (`test/helpers/register-ts.mjs` -> `ts-loader.mjs`) is
 * preloaded with `--import` before `--test`; child test processes inherit it through the
 * runner's exec arguments (verified on the local Node).
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Package root: this script lives one level down, in scripts/. */
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEST_ROOT = join(ROOT, 'test');
const SKIP_DIRS = new Set(['node_modules', 'fixtures']);

/**
 * Collect test files under one directory, recursively.
 * @param {string} dir - absolute directory.
 * @param {Array<{abs: string, rel: string}>} out - collected files.
 * @returns {void}
 */
function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      walk(abs, out);
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      out.push({ abs, rel: relative(ROOT, abs).split(sep).join('/') });
    }
  }
}

const collected = [];
try {
  walk(TEST_ROOT, collected);
} catch (error) {
  console.error(`run-tests: cannot read test/: ${error?.message ?? error}`);
  process.exit(1);
}
const files = collected
  .sort((left, right) => (left.rel < right.rel ? -1 : left.rel > right.rel ? 1 : 0))
  .map((entry) => entry.abs);

if (files.length === 0) {
  console.error('run-tests: no test files found in test/');
  process.exit(1);
}

const registerUrl = pathToFileURL(join(TEST_ROOT, 'helpers', 'register-ts.mjs')).href;
const result = spawnSync(
  process.execPath,
  ['--import', registerUrl, '--test', ...process.argv.slice(2), ...files],
  { stdio: 'inherit' },
);
if (result.error !== undefined) {
  console.error(`run-tests: failed to spawn node --test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
