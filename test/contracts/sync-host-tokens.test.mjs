/**
 * Self-test for `scripts/sync-host-tokens.mjs` and the committed `tokens.css`.
 *
 * Pins the deterministic renderer to the schemaVersion 2 baseline value by value, proves
 * the committed file has not drifted, and exercises the readable failure paths (bad
 * baseline, bad mobileRule, stale `--check`). Everything except the repo's own files is
 * created under mkdtemp and removed again.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderTokens } from '../../scripts/sync-host-tokens.mjs';
import { tempDir } from '../helpers/tree.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BASELINE_PATH = join(ROOT, 'docs', 'reference', 'host-baseline.json');
const TOKENS_PATH = join(ROOT, 'src', 'client', 'host-shell', 'tokens.css');
const SCRIPT = join(ROOT, 'scripts', 'sync-host-tokens.mjs');

const SIMPLE = [
  ['headerCompactHeight', '--skc-host-header-compact-height'],
  ['pageInset', '--skc-host-page-inset'],
  ['pageContentMax', '--skc-host-page-content-max'],
  ['marketOuterMax', '--skc-host-market-outer-max'],
  ['cardIconSize', '--skc-host-card-icon-size'],
  ['workspaceGridColumns', '--skc-host-workspace-grid-columns'],
  ['mineSidebarWidth', '--skc-host-mine-sidebar-width'],
];

const COMPOSITE = [
  ['detailColumns', [
    ['gridTemplateColumns', '--skc-host-detail-columns'],
    ['gap', '--skc-host-detail-gap'],
    ['marginTop', '--skc-host-detail-margin-top'],
  ]],
  ['tabs', [
    ['height', '--skc-host-tabs-height'],
    ['gap', '--skc-host-tabs-gap'],
  ]],
  ['marketCard', [
    ['gap', '--skc-host-market-card-gap'],
    ['margin', '--skc-host-market-card-margin'],
    ['padding', '--skc-host-market-card-padding'],
  ]],
];

/** Run the CLI from the repo root with optional extra env. */
function runCli(args = [], env = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('盘上的 tokens.css 与当前 schema v2 基线逐值一致', async () => {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
  const css = await readFile(TOKENS_PATH, 'utf8');
  assert.equal(baseline.schemaVersion, 2);
  for (const [key] of COMPOSITE) {
    assert.equal(typeof baseline.cssScales[key], 'object', `${key} 应为复合对象`);
    assert.ok(!Array.isArray(baseline.cssScales[key]), `${key} 不应是数组`);
  }
  assert.equal(typeof baseline.cssScales.mobileRule, 'string');
  assert.equal(css, renderTokens(baseline), '盘上 tokens.css 必须等于由基线生成的结果');

  const rootStart = css.indexOf(':root {');
  const rootEnd = css.indexOf('\n}', rootStart);
  assert.ok(rootStart >= 0 && rootEnd > rootStart, '缺少 :root 块');
  const rootDecls = new Map(
    [...css.slice(rootStart, rootEnd).matchAll(/^\s+(--skc-host-[a-z-]+): (.+);$/gm)].map((m) => [m[1], m[2]]),
  );
  assert.equal(rootDecls.size, 15, ':root 应恰好有 15 个令牌声明');
  const normalized = {
    '--skc-host-market-outer-max': 'calc(var(--skc-host-page-content-max) + 2 * 20px)',
    '--skc-host-workspace-grid-columns': 'var(--skc-host-mine-sidebar-width) minmax(0, 1fr)',
    '--skc-host-mine-sidebar-width': 'calc(212px + 6px + 10px)',
  };
  for (const [key, variable] of SIMPLE) {
    assert.equal(rootDecls.get(variable), normalized[variable] ?? baseline.cssScales[key], `${variable} 必须等于归一化后的基线 ${key}`);
  }
  for (const [key, fields] of COMPOSITE) {
    for (const [field, variable] of fields) {
      assert.equal(rootDecls.get(variable), baseline.cssScales[key][field], `${variable} 必须等于基线 ${key}.${field}`);
    }
  }
});

test('tokens.css 的 15 个 --skc-host-* 全部被 layout.css 引用，且不含悬空私有变量', async () => {
  const tokens = await readFile(TOKENS_PATH, 'utf8');
  const layout = await readFile(join(ROOT, 'src', 'client', 'host-shell', 'layout.css'), 'utf8');
  const rootStart = tokens.indexOf(':root {');
  const rootEnd = tokens.indexOf('\n}', rootStart);
  const names = [...new Set([...tokens.slice(rootStart, rootEnd).matchAll(/(--skc-host-[a-z-]+):/g)].map((m) => m[1]))];
  assert.equal(names.length, 15, 'tokens.css 的 :root 声明 15 个唯一变量');
  const uncovered = names.filter((name) => !layout.includes(`var(${name}`));
  assert.deepEqual(uncovered, [], 'layout.css 必须引用 tokens.css 定义的每一个变量（15/15）');
  assert.equal(/--(?:plugin|mine)-/.test(tokens), false, 'tokens.css 不得含未定义的 --plugin-* / --mine-* 引用');
  const declared = new Set([...tokens.matchAll(/(--skc-host-[a-z-]+)\s*:/g)].map((m) => m[1]));
  for (const match of tokens.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    assert.equal(declared.has(match[1]), true, `tokens.css 引用的 ${match[1]} 必须在本文件声明`);
  }
});

test('窄屏 @media 块按 mobileRule 覆盖 --skc-host-page-inset', async () => {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
  const css = await readFile(TOKENS_PATH, 'utf8');
  const parsed = /^max-width:([^;]+);--plugin-page-inset:([^;]+)$/.exec(baseline.cssScales.mobileRule);
  assert.ok(parsed, `基线 mobileRule 形状不合法：${baseline.cssScales.mobileRule}`);
  const [, width, inset] = parsed;
  const block = `@media (max-width: ${width}) {\n  :root {\n    --skc-host-page-inset: ${inset};\n  }\n}`;
  assert.ok(css.includes(block), `缺少窄屏块：${block}`);
  assert.equal(css.includes('@media'), true);
});

test('renderTokens 确定性：两次渲染相同、LF 结尾、无日期/绝对路径/用户名', async () => {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
  const first = renderTokens(baseline);
  const second = renderTokens(structuredClone(baseline));
  assert.equal(first, second);
  assert.equal(first.includes('\r'), false);
  assert.ok(first.endsWith('\n'));
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}/, '生成物不应含日期');
  assert.equal(first.includes(ROOT), false, '生成物不应含仓库绝对路径');
  assert.equal(first.includes(homedir()), false, '生成物不应含用户主目录');
  assert.doesNotMatch(first, /\/Users\/|\/home\/|[A-Za-z]:\\/, '生成物不应含绝对路径');
  const username = userInfo().username;
  if (username !== '' && username !== 'root') {
    assert.equal(first.replaceAll(':root', '').includes(username), false, '生成物不应含用户名');
  }
  assert.equal(first.includes(baseline.hostVersion), false, '生成物不应写死宿主版本');
});

test('坏基线抛出可读错误（非对象 / schemaVersion 1 / 缺刻度 / 坏 mobileRule）', async () => {
  const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
  assert.throws(() => renderTokens(null), /基线不是 JSON 对象/);
  assert.throws(() => renderTokens({ ...baseline, schemaVersion: 1 }), /schemaVersion=1/);
  const missing = structuredClone(baseline);
  delete missing.cssScales.tabs.gap;
  assert.throws(() => renderTokens(missing), /tabs\.gap 缺失或不是非空字符串/);
  const badMobile = structuredClone(baseline);
  badMobile.cssScales.mobileRule = 'nonsense';
  assert.throws(() => renderTokens(badMobile), /mobileRule 形状不合法/);
  const emptyInset = structuredClone(baseline);
  emptyInset.cssScales.mobileRule = 'max-width:767px;--plugin-page-inset:';
  assert.throws(() => renderTokens(emptyInset), /mobileRule 形状不合法/);
});

test('CLI：--check 一致 exit 0、陈旧基线 exit 1、重跑不重写，异常基线可读报错', async () => {
  const clean = runCli(['--check']);
  assert.equal(clean.code, 0, clean.stderr || clean.stdout);
  assert.match(clean.stdout, /sync-host-tokens: OK/);

  const before = await readFile(TOKENS_PATH, 'utf8');
  const mtimeBefore = (await stat(TOKENS_PATH)).mtimeMs;
  const rerun = runCli();
  assert.equal(rerun.code, 0, rerun.stderr || rerun.stdout);
  assert.match(rerun.stdout, /sync-host-tokens: unchanged/);
  assert.equal(await readFile(TOKENS_PATH, 'utf8'), before, '重跑不应改变文件内容');
  assert.equal((await stat(TOKENS_PATH)).mtimeMs, mtimeBefore, '内容未变时不重写文件');

  const { dir, cleanup } = await tempDir();
  try {
    const baseline = JSON.parse(await readFile(BASELINE_PATH, 'utf8'));
    const drifted = structuredClone(baseline);
    drifted.cssScales.cardIconSize = '99px';
    const driftedPath = join(dir, 'drifted.json');
    await writeFile(driftedPath, JSON.stringify(drifted));
    const stale = runCli(['--check'], { DSH_HOST_BASELINE: driftedPath });
    assert.equal(stale.code, 1);
    assert.match(stale.stderr, /FAIL.*不一致/);

    const missingPath = join(dir, 'missing.json');
    const missing = runCli(['--check'], { DSH_HOST_BASELINE: missingPath });
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /基线文件不存在/);

    const badJsonPath = join(dir, 'bad.json');
    await writeFile(badJsonPath, '{not json');
    const badJson = runCli(['--check'], { DSH_HOST_BASELINE: badJsonPath });
    assert.equal(badJson.code, 1);
    assert.match(badJson.stderr, /基线不是合法 JSON/);

    const unknown = runCli(['--bogus']);
    assert.equal(unknown.code, 1);
    assert.match(unknown.stderr, /未知参数 "--bogus"/);
  } finally {
    await cleanup();
  }
});
