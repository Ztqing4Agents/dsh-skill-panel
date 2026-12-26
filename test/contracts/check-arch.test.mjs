/**
 * Self-test for the zero-dependency architecture gate (`scripts/check-arch.mjs`).
 *
 * Every rule is exercised against a throwaway tree: first the violation has to turn the
 * gate red with the exact rule id and location, then the allowed counterparts (cross-slice
 * non-store, same-slice store) and non-code look-alikes (comments, strings, templates,
 * regex) have to stay green. Needs only the node built-ins, so a host-less clone runs it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tempDir } from '../helpers/tree.mjs';

const GATE = fileURLToPath(new URL('../../scripts/check-arch.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));

/** Materialize a synthetic tree under `dir`. */
async function writeTree(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(dir, rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, text);
  }
}

/** Run the gate against `root` (null = the real repo). */
function runGate(root, extra = []) {
  const args = [GATE, ...(root === null ? [] : ['--root', root]), ...extra];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

/** Build, run, and always remove a throwaway tree. */
async function withTree(files, fn) {
  const { dir, cleanup } = await tempDir();
  try {
    await writeTree(dir, files);
    return await fn(dir);
  } finally {
    await cleanup();
  }
}

test('rule-1：host-shell 引 domains 的静态、转出口与动态 import 都命中', async () => {
  await withTree({
    'src/client/host-shell/a.jsx': "import { x } from '../domains/market/store.js';\n",
    'src/client/host-shell/b.ts': "export { y } from '../domains/market/model.ts';\n",
    'src/client/host-shell/c.js': "const m = await import('../domains/skills/store.js');\n",
  }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 1);
    assert.equal((result.output.match(/\[rule-1\]/g) ?? []).length, 3, result.output);
    assert.match(result.output, /src\/client\/host-shell\/a\.jsx:1 \[rule-1\]/);
    assert.match(result.output, /src\/client\/host-shell\/b\.ts:1 \[rule-1\]/);
    assert.match(result.output, /src\/client\/host-shell\/c\.js:1 \[rule-1\]/);
  });
});

test('rule-2：domains 引 primitives 的根、子路径与 type-only import 都命中', async () => {
  await withTree({
    'src/client/domains/market/a.tsx': [
      "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';",
      "import type { X } from '@deepseek-ai/dsh-client-ui-primitives/client/sub';",
      "import '@deepseek-ai/dsh-client-ui-primitives';",
      '',
    ].join('\n'),
  }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 1);
    assert.equal((result.output.match(/\[rule-2\]/g) ?? []).length, 3, result.output);
    assert.match(result.output, /a\.tsx:1 \[rule-2\] "@deepseek-ai\/dsh-client-ui-primitives\/client"/);
    assert.match(result.output, /a\.tsx:2 \[rule-2\] "@deepseek-ai\/dsh-client-ui-primitives\/client\/sub"/);
    assert.match(result.output, /a\.tsx:3 \[rule-2\] "@deepseek-ai\/dsh-client-ui-primitives"/);
  });
});

test('rule-3：跨 slice 的 store.* 与 store/** 被拒，跨 slice 非 store 与同 slice store 放行', async () => {
  await withTree({
    'src/client/domains/market/a.js': [
      "import { s } from '../skills/store.js';",
      "import { t } from '../skills/store/impl.js';",
      "import { u } from '../skills/model.js';",
      "import { v } from './store.js';",
      "import { w } from './store/part.js';",
      '',
    ].join('\n'),
    'src/client/domains/skills/store.js': 'export const s = 1;\n',
    'src/client/domains/skills/store/impl.js': 'export const t = 1;\n',
    'src/client/domains/skills/model.js': 'export const u = 1;\n',
    'src/client/domains/market/store.js': 'export const v = 1;\n',
    'src/client/domains/market/store/part.js': 'export const w = 1;\n',
  }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 1);
    assert.equal((result.output.match(/\[rule-3\]/g) ?? []).length, 2, result.output);
    assert.match(result.output, /a\.js:1 \[rule-3\] "\.\.\/skills\/store\.js"/);
    assert.match(result.output, /a\.js:2 \[rule-3\] "\.\.\/skills\/store\/impl\.js"/);
    assert.doesNotMatch(result.output, /skills\/model\.js/);
    assert.doesNotMatch(result.output, /"\.\/store/);
  });
});

test('注释、普通字符串、模板字符串与正则里的假 import 不误报', async () => {
  await withTree({
    'src/client/host-shell/a.js': [
      "// import { x } from '../domains/market/store.js';",
      "/* export { y } from '../domains/market/store.js'; */",
      "const s = \"import { z } from '../domains/market/store.js';\";",
      "const t = `import { z } from '../domains/market/store.js'; import('@deepseek-ai/dsh-client-ui-primitives/client')`;",
      "const r = /import x from '..\\/domains\\/market\\/store.js'/;",
      'const d = "abc";',
      '',
    ].join('\n'),
    'src/client/domains/market/b.js': [
      "// import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';",
      "const s = 'import(\"@deepseek-ai/dsh-client-ui-primitives/client\")';",
      '',
    ].join('\n'),
  }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /check-arch: OK \(2 files scanned: host-shell 1, domains 1\)/);
  });
});

test('任一侧目录缺失时按 0 文件通过', async () => {
  await withTree({ 'README.txt': 'no client tree here\n' }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /check-arch: OK \(0 files scanned: host-shell 0, domains 0\)/);
  });
  await withTree({ 'src/client/host-shell/clean.js': 'export const ok = 1;\n' }, async (dir) => {
    const result = runGate(dir);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /host-shell 1, domains 0/);
  });
});

test('未知参数与坏 root 给可读错误并 exit 1', async () => {
  const unknown = runGate(REPO, ['--bogus']);
  assert.equal(unknown.code, 1);
  assert.match(unknown.output, /check-arch: 未知参数 "--bogus"/);
  await withTree({}, async (dir) => {
    const missing = runGate(join(dir, 'does-not-exist'));
    assert.equal(missing.code, 1);
    assert.match(missing.output, /根目录不存在或不是目录/);
  });
});

test('当前仓库 check:arch 通过', () => {
  const result = runGate(null);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /check-arch: OK \(\d+ files scanned: host-shell \d+, domains \d+\)/);
});
