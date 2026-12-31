/**
 * The shipped bundle's runtime contract, asserted against `client.js` itself.
 *
 * Why this file exists: the node-side view tests bundle the sources themselves and
 * supply whatever they need, so they can pass while the *artifact* would fail in the
 * browser. The browser's `require` resolves only what the host's client graph offers
 * (the three tiers below); an import of anything else is `Cannot find module` at boot -
 * the same blast radius as the missing-`inject` incident (whole web boot, not one panel).
 *
 * Everything here reads `client.js` and `package.json` as files: no build, no bundle.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Package root. */
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/**
 * The module ids a client bundle can `require` inside 0.3.0's client graph, in three tiers.
 *
 * Read out of the shipped host bundles, not guessed - scoping matters, because
 * `dsh-client-store` without the scope is a different, unresolvable specifier:
 *
 *   1. **shell seed** (3 ids): the shell's `staticModules` table. Measured on `0.3.0-rc.1`
 *      from `SHELL/index-DhwETCdw.js` (`staticModules:` -> `function rw(){return Object.values({...})}`).
 *      0.2.3's eleven-id table is gone: React and primitives were taken out of it.
 *   2. **provides** (5 ids): `@deepseek-ai/dsh-client-ui-react` forwards these to its own
 *      chunks (`provides:{"react":require=>require("./client.react.js"),...}`). React is no
 *      longer linked into the shell, so this is where it comes from.
 *   3. **registered client modules**: client packages the host installs into its client graph
 *      because they declare `dsh.client` (`immediately: true`). Since 0.4.0-alpha.1 the
 *      primitives package exposes its browser exports at the `/client` subpath (the host's
 *      own plugin manager requires the same specifier); our bundle requires exactly that one.
 *      This package's own id is listed too: a bundle may always `require` itself.
 *
 * `scripts/test-compat.mjs` re-verifies tiers 1 and 2 against the installed host (H6 / H8);
 * this file only needs the union, so a stale tier shows up here as an "outside" id.
 */
const SEED_MODULES = new Set([
  '@deepseek-ai/cordis',
  'zod',
  '@deepseek-ai/dsh-client-store',
]);

/** Tier 2: what `@deepseek-ai/dsh-client-ui-react` provides (H8 in `test-compat.mjs`). */
const PROVIDED_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@tanstack/react-virtual',
]);

/** Tier 3: client packages whose own `dsh.client.immediately` puts them in the graph. */
const REGISTERED_CLIENT_MODULES = new Set([
  '@deepseek-ai/dsh-client-ui-primitives/client',
]);

/** What the artifact may `require` at runtime: the union of the three tiers. */
const RESOLVABLE = new Set([...SEED_MODULES, ...PROVIDED_MODULES, ...REGISTERED_CLIENT_MODULES]);

/**
 * Read the committed bundle.
 * @returns {Promise<string>} bundle text.
 */
const bundle = () => readFile(join(ROOT, 'client.js'), 'utf8');

test('产物只 require 宿主 client 图给得到的模块（seed ∪ provides ∪ 已注册 id）', async () => {
  const text = await bundle();
  const required = [...new Set([...text.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]))].sort();
  assert.equal(required.length > 0, true, '产物里确实有 require 调用（否则下面等于没测）');
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const resolvable = new Set([...RESOLVABLE, pkg.name]);
  const outside = required.filter((id) => !resolvable.has(id));
  assert.deepEqual(outside, [], `产物没有 require 三档之外的模块（越界：${outside.join(', ')}）`);
});

test('产物是宿主认识的 __ModuleLoader__.load 形状，且 id 与 scoped 包名一致', async () => {
  const text = await bundle();
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(text.includes('window.__ModuleLoader__.load('), true, '产物由 __ModuleLoader__ 装载');
  assert.equal(text.includes(`id: ${JSON.stringify(pkg.name)},`), true, 'loader id 从包名派生：宿主按包名建浏览器模块行、装载后按同一 id 认模块');
  assert.match(text, /factory:\s*\(require\)\s*=>/, 'loader 收到一个 require 工厂');
  assert.equal(text.includes('dsh-skill-panel/client.css'), true, '样式注入钩子随产物一起进包');
});

test('package.json 的客户端契约字段齐全', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@ztqing4agents/dsh-skill-panel', '发布身份是 scoped 包名（内部 id 仍是短名，两者不是一回事）');
  assert.equal(pkg.publishConfig?.access, 'public', 'scoped 包默认 restricted，缺 access:public 发布报 E402');
  assert.equal(pkg.exports['./client'], './client.js', 'exports["./client"] 必须是字符串 "./client.js"');
  assert.equal(pkg.dsh.client.platform, 'web', 'dsh.client.platform 必须是 web');
  assert.equal(Array.isArray(pkg.dsh.client.inject), true, 'dsh.client.inject 是数组（预取依赖）');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml', 'bundle patch 指向包内 patch 文件');
  assert.equal(pkg.main, 'index.js', 'Host 半部入口是 index.js');
});

test('产物里不带 sourcemap 尾巴（D6：不生成）', async () => {
  const text = await bundle();
  assert.equal(text.includes('//# sourceMappingURL='), false, '产物没有 sourceMappingURL');
});

test('产物体积没有异常膨胀（防止误把依赖打进来）', async () => {
  const text = await bundle();
  const size = Buffer.byteLength(text);
  assert.equal(size > 40_000, true, `产物不小于 40 KB（实际 ${size} B，说明 ui 代码确实在里面）`);
  // The failure this catches is a lost `external`: bundling react/react-dom instead of
  // requiring them from the shell takes the same sources to ~190 KB (measured with the
  // committed build options), so a 150 KB ceiling still leaves ~40 KB of discriminator and
  // bills the mistake on the first build. It is a tripwire, not a design target: M10 raised
  // it from 120 KB when the real artifact reached 121147 B, U1 to 134 KB *after* slimming the
  // stylesheet comments, U1e to 138 KB for the host's bottom blocks, U2 to 142 KB for the
  // builtin provider blocks + provider page, and U2b to 145 KB when that page was rebuilt on
  // the skill detail's own component rows.
  //
  // 160 KB was the lead's call for U19 (update check + overwrite install): that feature is
  // ~10 KB of real client code (five faces, the version list, the dialog, the serial runner)
  // and the artifact reached 160597 B with nothing left to strip - esbuild emits no comments
  // and the code is reachable. U20 raised it once more, see below. Conditions stay the same
  // as before: the stylesheet keeps exactly one CSS comment (the K41 anchor), and any next
  // feature starts by reading `npm run build`'s byte count.
  // 180 KB was the lead's call for U20 (add / delete skill: one dialog module with two
  // components, the toolbar's chevron menu, the detail header's second action and the
  // delete confirmation). Measured after the U20 follow-up round (menu alignment, the
  // uninstall dialog's own fact label, the two-stage status slot, and the market tab
  // dropping the header toolbar, dropping the dead `marketReload` action, U21's GitHub add,
  // then U22's two-row add menu and its ArrowDown handler: **177498 B** (was 160041 B
  // before U20), i.e. ~2502 B of
  // headroom left. U22 raised the ceiling from 175000 on the user's say-so, because the
  // host-parity menu (two rows with icons and hint lines) does not fit under the old one.
  // D21 (2026-11-27) raised it once more, 180 KB -> 190 KB, on the user's call: three rounds
  // in a row had landed within 400 B of the old ceiling (178337 -> 179476 -> 179611, 389 B
  // left), and every raise so far was the same story. The ceiling exists for one purpose -
  // catching a build that bundles react/react-dom instead of requiring them from the shell -
  // and 10 KB does not change what it catches. What it does change is the margin: that
  // mistaken build has been estimated near 190 KB, i.e. right at the new ceiling, so the gate
 // no longer has slack against it. Recorded as D21 in `CHANGELOG.md`.
  // 195 KB is the lead's call for U27 + U28: the update badge, the `claims`/`resolvedOwner`
  // plumbing and the author row are ~4 KB of real client code, and the artifact reached
  // 191207 B with nothing left to strip. Same purpose as every raise before it - catching a
 // lost `external`, not saving bytes (see ).
  // 215 KB: stage 2 (2026-12-25) added the two-column workspace, compact sidebar,
  // welcome pane and unified detail with DetailDocument/FailureNotice. The artifact is
  // 210736 B, so the old 210 KB ceiling was crossed by real feature code, not a bundled
  // React (which would add >=130 KB). Raise the tripwire only, never turn it into a budget.
  // 225 KB: stage 3 added the list/grid market, DetailDocument in market detail, manual
  // refresh and cross-tab return. The artifact is 220361 B; same tripwire, same rationale.
  // 230 KB: the v1.3.0 UI polish batch added distinct install/confirm dialog widths,
  // a filled danger confirm, search divider and detail stability. The artifact is 223603 B.
  // Polish batch 2 (225571 B) crossed 225 KB with a frameless welcome SVG, an independent
  // desktop detail scroller and full repo URL; the ceiling stays 230 KB, same tripwire only.
  // 245 KB: v2 M4.5 wired the generated host tokens into layout.css and typed the client;
  // the artifact is 241811 B. Same tripwire, same rationale.
  // 265 KB: the host-aligned update dialog (confirm → running → done/error state machine,
  // three-step card, version card with in-card expandable list) added ~16 KB of real client
  // code; the artifact is 259121 B. Same tripwire, same rationale.
  // 275 KB: the streaming market/update lifecycle (four update steps, outcome card,
  // version card footer and circle marks, updated installed detail) brought the artifact
  // to 265030 B. Same tripwire, same rationale.
  // 295 KB: v2.1.0 Phase 1 (index-source management: sources dialog, dynamic source
  // filter, deleted-source state) brought the artifact to 285749 B. Same tripwire, same
  // rationale.
  assert.equal(size < 295_000, true, `产物不超过 295 KB（实际 ${size} B，说明没有把 react 之类打进来）`);
});
