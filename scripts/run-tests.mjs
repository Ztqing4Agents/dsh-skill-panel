#!/usr/bin/env node
/**
 * Stable test entry shared by `npm test` and `npm run test:coverage`.
 *
 * Node 20's test runner does not expand a quoted glob (`test/*.test.mjs`) the way Node
 * 22+ does, and Windows shells do not expand it either. Enumerating the direct
 * `test/*.test.mjs` files here and spawning `node --test` with explicit file paths works
 * on Node 20/22/24 and every platform, in a deterministic order. Extra arguments (for
 * example `--experimental-test-coverage`) are forwarded before the file list.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Package root: this script lives one level down, in scripts/. */
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

let entries;
try {
  entries = readdirSync(join(ROOT, 'test'), { withFileTypes: true });
} catch (error) {
  console.error(`run-tests: cannot read test/: ${error?.message ?? error}`);
  process.exit(1);
}

const files = entries
  .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
  .map((entry) => join(ROOT, 'test', entry.name))
  .sort();

if (files.length === 0) {
  console.error('run-tests: no test files found in test/');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--test', ...process.argv.slice(2), ...files],
  { stdio: 'inherit' },
);
if (result.error !== undefined) {
  console.error(`run-tests: failed to spawn node --test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
