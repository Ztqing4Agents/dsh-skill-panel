/**
 * Smoke test for the Node 20.6+ test loader (`test/helpers/ts-loader.mjs`, preloaded via
 * `test/helpers/register-ts.mjs`).
 *
 * A child process is started exactly the way `scripts/run-tests.mjs` starts `node --test`
 * (`--import register-ts.mjs`) and imports throwaway `.ts` / `.tsx` / `.css` modules:
 *  - `.js` specifiers fall back to `.ts` files and type annotations are stripped;
 *  - `.tsx` is transformed and rendered with the repo's React;
 *  - `.css` default export is the real file text (not an `http:` URL sentinel), also when
 *    the specifier carries `?v=1` / `#frag`, and it equals readFileSync byte for byte;
 *  - the primitives specifier resolves to the shared stub.
 *
 * The probe tree lives under the gitignored `test/.tmp/` (so `react/jsx-runtime` resolves
 * from the repo's node_modules) and is removed before the test returns.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TMP_ROOT = join(ROOT, 'test', '.tmp');
const REGISTER = pathToFileURL(join(ROOT, 'test', 'helpers', 'register-ts.mjs')).href;

const CSS_TEXT = '/* probe */\n.a { color: #123456; }\n.b::after { content: "x\\ny"; }\n';
const PRIMITIVE_CSS_TEXT = '.skc_pageTabList{ color: #123456; }\n';

test('loader 冒烟：--import register-ts.mjs 可直接 import .ts/.tsx/.css（含 ?v=1）且 CSS 为真实文本', async () => {
  await mkdir(TMP_ROOT, { recursive: true });
  const dir = await mkdtemp(join(TMP_ROOT, 'qa-loader-'));
  try {
    await writeFile(join(dir, 'dep.ts'), 'export const base: number = 40;\n');
    await writeFile(join(dir, 'math.ts'), [
      "import { base } from './dep.js';",
      'export interface Pair { a: number; b: number }',
      'export function add(x: number, y: number): number { return base + x + y; }',
      'export const pair: Pair = { a: 1, b: 2 };',
      '',
    ].join('\n'));
    await writeFile(join(dir, 'hello.tsx'), [
      'export function Hello(props: { name: string }) {',
      '  return <span data-probe="tsx">hello {props.name}</span>;',
      '}',
      'export default Hello;',
      '',
    ].join('\n'));
    await writeFile(join(dir, 'style.css'), CSS_TEXT);
    await writeFile(join(dir, 'primitive.css'), PRIMITIVE_CSS_TEXT);
    await writeFile(join(dir, 'entry.mjs'), [
      "import { add, pair } from './math.ts';",
      "import { add as addQ } from './math.ts?v=1';",
      "import Hello from './hello.tsx?raw=1';",
      "import cssDefault, * as cssNs from './style.css?v=1';",
      "import cssAgain from './style.css?v=1#frag';",
      "import primitiveCss from './primitive.css';",
      "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';",
      "import { Button as StubButton } from '../../helpers/primitives-stub.mjs';",
      "import { readFileSync } from 'node:fs';",
      "import { renderToStaticMarkup } from 'react-dom/server';",
      'console.log(JSON.stringify({',
      '  add: add(1, 2), addQ: addQ(1, 2), pair,',
      "  cssMatches: cssDefault === readFileSync(new URL('./style.css', import.meta.url), 'utf8'),",
      '  cssLen: cssDefault.length,',
      '  cssNsDefaultSame: cssNs.default === cssDefault,',
      '  hashSame: cssAgain === cssDefault,',
      '  primitiveCss,',
      '  tsxType: typeof Hello,',
      "  tsxHtml: renderToStaticMarkup(Hello({ name: 'QA' })),",
      "  stubOk: typeof Button === 'function' && Button === StubButton,",
      '}));',
      '',
    ].join('\n'));

    // Sanity: readFileSync of the CSS used by the probe equals the constant above.
    assert.equal(await readFile(join(dir, 'style.css'), 'utf8'), CSS_TEXT);

    const result = spawnSync(process.execPath, ['--import', REGISTER, join(dir, 'entry.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(result.stdout.trim().split('\n').at(-1));
    assert.equal(parsed.add, 43);
    assert.equal(parsed.addQ, 43);
    assert.deepEqual(parsed.pair, { a: 1, b: 2 });
    assert.equal(parsed.cssLen, CSS_TEXT.length);
    assert.equal(parsed.cssMatches, true, 'CSS 默认导出必须等于 readFileSync 的文件文本');
    assert.equal(parsed.cssNsDefaultSame, true);
    assert.equal(parsed.hashSame, true, '?v=1 与 ?v=1#frag 应指向同一 CSS 文本');
    assert.equal(parsed.primitiveCss, '.skc_pageTabList.skc_pageTabList{ color: #123456; }\n', 'CSS 导入经同一个原语类双写变换');
    assert.equal(parsed.tsxType, 'function');
    assert.equal(parsed.tsxHtml, '<span data-probe="tsx">hello QA</span>');
    assert.equal(parsed.stubOk, true, 'primitives 映射到 test/helpers/primitives-stub.mjs');
  } finally {
    await rm(dir, { recursive: true, force: true });
    // Best effort: drop the container only when it happens to be empty.
    await rmdir(TMP_ROOT).catch(() => {});
  }
  assert.equal(existsSync(dir), false, '临时探针目录应已清理');
  assert.equal(existsSync(TMP_ROOT), false, 'test/.tmp 空目录应已清理');
});
