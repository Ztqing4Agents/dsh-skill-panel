/**
 * The git subcommands the Git index engine needs, and nothing else.
 *
 * Every call goes through the injected `run` (the safe environment in
 * `lib/local/git.js`): no module here imports `node:child_process`, no user input is ever
 * an option (every positional value follows `--`), and no remote-controlled text ever
 * leaves this module - failures become `E_SOURCE_UNREACHABLE` with a fixed note.
 */
import { marketError } from '../errors.js';

/** Largest `ls-tree` listing accepted; a bigger repository is refused, not truncated. */
export const TREE_MAX_BYTES = 16 * 1024 * 1024;

/** Per-command budgets. */
export const GIT_SOURCE_TIMEOUTS = Object.freeze({
  lsRemote: 30000,
  clone: 120000,
  checkout: 90000,
  tree: 30000,
  rev: 10000,
});

/** Options every network git command carries: no redirects to another host. */
const NETWORK_CONFIG = ['-c', 'http.followRedirects=false'];

/**
 * Map a child-process failure onto one fixed market code.
 * @param {unknown} error - whatever the injected runner threw.
 * @returns {import('../errors.js').MarketError} an `E_SOURCE_UNREACHABLE` error.
 */
function unreachableOf(error) {
  if (error instanceof Error && /** @type {any} */ (error).overflow === true) {
    return marketError('E_SOURCE_UNREACHABLE', 'the repository tree listing exceeds the size limit');
  }
  const code = typeof (/** @type {any} */ (error))?.code === 'string' ? (/** @type {any} */ (error)).code : '';
  if (code === 'ENOENT') return marketError('E_SOURCE_UNREACHABLE', 'git is not installed on this machine');
  return marketError('E_SOURCE_UNREACHABLE', 'the repository could not be reached');
}

/**
 * Run one git command through the injected runner.
 * @param {Function} run - `(argv, cwd, options) => Promise<{stdout: string, stderr: string}>`.
 * @param {string[]} argv - arguments after the executable.
 * @param {string|undefined} cwd - working directory.
 * @param {number} timeoutMs - budget for this call.
 * @param {number} maxBytes - output ceiling.
 * @returns {Promise<{stdout: string, stderr: string}>} the captured output.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE on any failure.
 */
async function git(run, argv, cwd, timeoutMs, maxBytes) {
  try {
    const result = await run(argv, cwd, { timeoutMs, maxBytes });
    return {
      stdout: typeof result?.stdout === 'string' ? result.stdout : '',
      stderr: typeof result?.stderr === 'string' ? result.stderr : '',
    };
  } catch (error) {
    throw unreachableOf(error);
  }
}

/**
 * Read the remote HEAD (or one explicit ref) without cloning.
 * @param {Function} run - git runner.
 * @param {{url: string, ref?: string}} spec - repository and optional explicit ref.
 * @returns {Promise<{head: string, ref: string}>} the commit id the target currently points at.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE.
 */
export async function lsRemote(run, spec) {
  const url = spec?.url ?? '';
  const ref = typeof spec?.ref === 'string' ? spec.ref : '';
  const argv = [...NETWORK_CONFIG, 'ls-remote'];
  if (ref === '') argv.push('--symref', '--', url, 'HEAD');
  else argv.push('--', url, `refs/heads/${ref}`, `refs/tags/${ref}`, `refs/tags/${ref}^{}`);
  const result = await git(run, argv, undefined, GIT_SOURCE_TIMEOUTS.lsRemote, 1024 * 1024);
  const lines = result.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (ref === '') {
    for (const line of lines) {
      const match = /^([0-9a-f]{40,64})\tHEAD$/.exec(line);
      if (match !== null && match[1] !== undefined) return { head: match[1], ref: '' };
    }
    throw marketError('E_SOURCE_UNREACHABLE', 'the repository reported no HEAD');
  }
  let branch = '';
  let tag = '';
  let deref = '';
  for (const line of lines) {
    const match = /^([0-9a-f]{40,64})\t(.+)$/.exec(line);
    if (match === null || match[1] === undefined || match[2] === undefined) continue;
    const sha = match[1];
    const name = match[2];
    if (name === `refs/heads/${ref}`) branch = sha;
    else if (name === `refs/tags/${ref}`) tag = sha;
    else if (name === `refs/tags/${ref}^{}`) deref = sha;
  }
  const head = branch !== '' ? branch : (deref !== '' ? deref : tag);
  if (head === '') throw marketError('E_SOURCE_UNREACHABLE', 'the requested ref does not exist');
  return { head, ref };
}

/**
 * Shallow-clone the directory tree of one repository without checking anything out.
 * @param {Function} run - git runner.
 * @param {{url: string, ref?: string, dir: string}} request - what to clone and where.
 * @returns {Promise<void>} resolves once the clone landed.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE.
 */
export async function cloneShallow(run, request) {
  const url = request?.url ?? '';
  const ref = typeof request?.ref === 'string' ? request.ref : '';
  const argv = [...NETWORK_CONFIG, 'clone', '--depth', '1', '--filter=blob:none', '--no-checkout', '--single-branch'];
  if (ref !== '') argv.push('--branch', ref);
  argv.push('--no-recurse-submodules', '--', url, request?.dir ?? '');
  await git(run, argv, undefined, GIT_SOURCE_TIMEOUTS.clone, 1024 * 1024);
}

/**
 * Check out only the given repository-relative directories (or the whole tree for `''`).
 * @param {Function} run - git runner.
 * @param {string} dir - clone directory.
 * @param {string[]} dirs - repository-relative directory paths; `''` means the repository root.
 * @returns {Promise<void>} resolves once the sparse worktree is materialized.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE.
 */
export async function sparseCheckout(run, dir, dirs) {
  const list = Array.isArray(dirs) ? dirs : [];
  if (list.length === 0) return;
  const whole = list.includes('');
  const patterns = whole ? ['/*'] : list.map((entry) => `/${entry}/`);
  await git(run, ['sparse-checkout', 'init', '--no-cone'], dir, GIT_SOURCE_TIMEOUTS.tree, 1024 * 1024);
  await git(run, ['sparse-checkout', 'set', '--no-cone', ...patterns], dir, GIT_SOURCE_TIMEOUTS.checkout, 1024 * 1024);
  await git(run, ['checkout', '-f', 'HEAD'], dir, GIT_SOURCE_TIMEOUTS.checkout, 1024 * 1024);
}

/**
 * List every entry of the checked-out tree.
 * @param {Function} run - git runner.
 * @param {string} dir - clone directory.
 * @returns {Promise<{mode: string, type: string, sha: string, path: string}[]>} the entries.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE (including size overflow).
 */
export async function listTree(run, dir) {
  const result = await git(run, ['ls-tree', '-r', '-z', 'HEAD'], dir, GIT_SOURCE_TIMEOUTS.tree, TREE_MAX_BYTES);
  const entries = [];
  for (const chunk of result.stdout.split('\0')) {
    if (chunk === '') continue;
    const tab = chunk.indexOf('\t');
    if (tab < 0) continue;
    const meta = chunk.slice(0, tab).split(' ');
    const mode = meta[0] ?? '';
    const type = meta[1] ?? '';
    const sha = meta[2] ?? '';
    const path = chunk.slice(tab + 1);
    if (mode === '' || type === '' || path === '') continue;
    entries.push({ mode, type, sha, path });
  }
  return entries;
}

/**
 * The tree object hash of one directory at HEAD.
 * @param {Function} run - git runner.
 * @param {string} dir - clone directory.
 * @param {string} path - repository-relative directory, or `''` for the repository root.
 * @returns {Promise<string>} the full tree hash.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE.
 */
export async function treeHashOf(run, dir, path) {
  if (typeof path !== 'string' || path === '') {
    const result = await git(run, ['rev-parse', 'HEAD^{tree}'], dir, GIT_SOURCE_TIMEOUTS.rev, 4096);
    const sha = result.stdout.trim().split('\n')[0] ?? '';
    if (!/^[0-9a-f]{40,64}$/.test(sha)) throw marketError('E_SOURCE_UNREACHABLE', 'the repository has no tree hash');
    return sha;
  }
  const result = await git(run, ['ls-tree', '-d', 'HEAD', '--', path], dir, GIT_SOURCE_TIMEOUTS.rev, 64 * 1024);
  const line = result.stdout.trim().split('\n')[0] ?? '';
  const match = /^\d{6}\s+tree\s+([0-9a-f]{40,64})\t/.exec(line);
  if (match === null || match[1] === undefined) {
    throw marketError('E_SOURCE_UNREACHABLE', 'the skill directory has no tree object');
  }
  return match[1];
}

/**
 * The commit id of the clone's HEAD.
 * @param {Function} run - git runner.
 * @param {string} dir - clone directory.
 * @returns {Promise<string>} the commit id, or `''`.
 * @throws {import('../errors.js').MarketError} E_SOURCE_UNREACHABLE.
 */
export async function headOf(run, dir) {
  const result = await git(run, ['rev-parse', 'HEAD'], dir, GIT_SOURCE_TIMEOUTS.rev, 4096);
  const sha = result.stdout.trim().split('\n')[0] ?? '';
  return /^[0-9a-f]{40,64}$/.test(sha) ? sha : '';
}
