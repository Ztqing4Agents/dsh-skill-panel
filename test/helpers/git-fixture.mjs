/**
 * A throwaway bare Git repository for the index-source tests (real `git`, no network).
 *
 * Why a real repository instead of a fake runner: the whole point of the Git index engine
 * is that `ls-remote`, `--filter=blob:none --no-checkout --depth 1`, `sparse-checkout
 * --no-cone`, `ls-tree` and `rev-parse HEAD^{tree}` behave the way the engine assumes.
 * A fake runner can only prove the argv strings; a bare repository on disk proves the
 * behaviour. Everything runs under `fs.mkdtemp(os.tmpdir())` and `file://` URLs, so the
 * tests stay offline.
 *
 * The repository is driven by a plain `execFile('git', …)` here (with the user's own
 * environment and an explicit author identity), not by the production `runGit`: the
 * fixture is test scaffolding, and the production runner's scrubbed environment is itself
 * under test elsewhere. The engine under test receives `runGit` through `makeMarketDeps`
 * with its argv rewritten from the public `https://…` URL to `file://<bare>`.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** The author identity every fixture commit carries (the machine's own may be unset). */
const IDENTITY = ['-c', 'user.name=skc-fixture', '-c', 'user.email=skc-fixture@example.invalid'];

/**
 * Run one fixture git command and return its stdout.
 * @param {string[]} argv - arguments after the executable.
 * @param {string} [cwd] - working directory.
 * @returns {Promise<string>} stdout.
 */
async function git(argv, cwd) {
  const { stdout } = await exec('git', argv, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout;
}

/**
 * Whether a usable `git` is on PATH. Tests call this once and skip themselves when false.
 * @returns {Promise<boolean>} true when `git --version` succeeds.
 */
export async function gitAvailable() {
  try {
    await git(['--version']);
    return true;
  } catch {
    return false;
  }
}

/**
 * Render one SKILL.md from the fixture skill description.
 * @param {{name: string, description?: string, version?: string, body?: string, extra?: string[]}} skill -
 *   the declared frontmatter.
 * @returns {string} the file text.
 */
function skillText(skill) {
  const lines = ['---', `name: ${skill.name}`];
  if (skill.description !== undefined) lines.push(`description: ${skill.description}`);
  if (skill.version !== undefined) lines.push(`version: ${skill.version}`);
  for (const line of skill.extra ?? []) lines.push(line);
  lines.push('---', '');
  return `${lines.join('\n')}${skill.body ?? '# body\n'}`;
}

/**
 * Write one skill directory into the work tree.
 * @param {string} workDir - the working tree.
 * @param {{dir?: string, name: string, description?: string, version?: string, body?: string,
 *   extra?: string[], files?: Record<string, string>}} skill - the skill.
 * @returns {Promise<void>} resolves when the files are on disk.
 */
async function writeSkill(workDir, skill) {
  const dir = skill.dir ?? skill.name;
  const base = dir === '' ? workDir : join(workDir, ...dir.split('/'));
  await mkdir(base, { recursive: true });
  await writeFile(join(base, 'SKILL.md'), skillText(skill));
  for (const [rel, text] of Object.entries(skill.files ?? {})) {
    const target = join(base, ...rel.split('/'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
}

/**
 * Create one bare repository from a work tree.
 *
 * @param {{branch?: string, skills?: object[], extra?: Record<string, string>}} [options] -
 *   branch name, the skills to commit, and loose files (`path` → `text`).
 * @returns {Promise<{url: string, barePath: string, workDir: string, root: string, branch: string,
 *   head: () => Promise<string>, commitChange: (change: {dir?: string, files?: Record<string, string>,
 *   remove?: string[], message?: string}) => Promise<string>, cleanup: () => Promise<void>}>}
 *   the repository handle.
 */
export async function makeBareRepo(options = {}) {
  const branch = options.branch ?? 'main';
  const root = await mkdtemp(join(tmpdir(), 'skc-git-'));
  const workDir = join(root, 'work');
  const barePath = join(root, 'srv.git');

  await git(['init', '-q', '--initial-branch', branch, workDir]);
  for (const skill of options.skills ?? []) await writeSkill(workDir, skill);
  for (const [path, text] of Object.entries(options.extra ?? {})) {
    const target = join(workDir, ...path.split('/'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }

  await git(['add', '-A'], workDir);
  await git([...IDENTITY, 'commit', '-q', '--allow-empty', '-m', 'initial'], workDir);

  await git(['init', '-q', '--bare', barePath]);
  await git(['-C', barePath, 'config', 'uploadpack.allowFilter', 'true']);
  await git(['-C', workDir, 'remote', 'add', 'origin', barePath]);
  await git(['-C', workDir, 'push', '-q', 'origin', branch], workDir);
  // A bare repository's HEAD starts out on `master`; without this `ls-remote --symref` has
  // no HEAD to report and every default-branch source would look unreachable.
  await git(['-C', barePath, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`]);

  /** The current commit id of the work tree. */
  const head = async () => (await git(['rev-parse', 'HEAD'], workDir)).trim();

  /**
   * Commit one change on the same branch and push it to the bare repository.
   * @param {{dir?: string, files?: Record<string, string>, remove?: string[], message?: string}} change -
   *   files are relative to `dir` (the repository root when omitted).
   * @returns {Promise<string>} the new commit id.
   */
  const commitChange = async (change = {}) => {
    const dir = typeof change.dir === 'string' ? change.dir : '';
    const base = dir === '' ? workDir : join(workDir, ...dir.split('/'));
    for (const [rel, text] of Object.entries(change.files ?? {})) {
      const target = join(base, ...rel.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text);
    }
    for (const rel of change.remove ?? []) {
      await rm(join(base, ...rel.split('/')), { recursive: true, force: true });
    }
    await git(['add', '-A'], workDir);
    await git([...IDENTITY, 'commit', '-q', '--allow-empty', '-m', change.message ?? 'change'], workDir);
    await git(['-C', workDir, 'push', '-q', 'origin', branch], workDir);
    return head();
  };

  return {
    url: `file://${barePath}`,
    barePath,
    workDir,
    root,
    branch,
    head,
    commitChange,
    cleanup: async () => {
      await rm(root, { recursive: true, force: true });
    },
  };
}

/**
 * Wrap the production `runGit` so the engine's public `https://…` URLs reach the local
 * bare repository instead of the network.
 *
 * The engine's argv is only rewritten in the URL position; every other argument (flags,
 * `--` boundaries, refspecs, directories) is passed through untouched, and every call is
 * recorded so a test can assert "zero git calls inside the TTL" without touching the
 * implementation.
 *
 * @param {Function} runGit - the production runner (`lib/local/git.js`).
 * @param {Record<string, string>} urlMap - public URL → `file://` URL.
 * @returns {{run: Function, calls: string[][]}} the wrapped runner and its call log.
 */
export function fileUrlRunner(runGit, urlMap) {
  const calls = [];
  /**
   * @param {string[]} argv - the engine's arguments.
   * @param {string|undefined} cwd - working directory.
   * @param {object} [options] - per-call budget.
   * @returns {Promise<{stdout: string, stderr: string}>} git's answer.
   */
  const run = (argv, cwd, options) => {
    calls.push([...argv]);
    const rewritten = argv.map((part) => urlMap[part] ?? urlMap[`${part}.git`] ?? part);
    return runGit(rewritten, cwd, options);
  };
  return { run, calls };
}
