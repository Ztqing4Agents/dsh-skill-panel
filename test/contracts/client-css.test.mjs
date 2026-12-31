/**
 * The shared client CSS pipeline: primitive whitelist, primitive class scan, build-time
 * selector doubling, the assembled stylesheet and the breakpoint constants.
 *
 * Contract: AGENTS.md hard rules 1 and 4, docs/contracts/client.md（视觉硬不变量）.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  doublePrimitiveSelectors,
  primitiveClassNames,
  readPrimitiveNames,
} from '../../scripts/client-css.mjs';
import {
  flattenDoubling,
  primitiveSelectorDoublingViolations,
  readClientCss,
  ruleBlocks,
} from '../helpers/skc-css.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLIENT = join(ROOT, 'src', 'client');

/** Every source file under `src/client`, excluding declarations and dot directories. */
function clientSources(dir = CLIENT, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || entry === 'node_modules') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) clientSources(full, out);
    else if (/\.(?:js|jsx|ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

test('primitives.ts 的 43 个重导出与 PRIMITIVE_NAMES 一致，且宿主包 specifier 只在两处', async () => {
  const names = readPrimitiveNames(CLIENT);
  assert.equal(names.length, 43, `重导出 43 个符号（实际 ${names.length}）`);
  const { PRIMITIVE_NAMES } = await import('../../src/client/host-shell/primitives.ts');
  assert.deepEqual([...PRIMITIVE_NAMES], names, '只读常量与 export 列表同序同值');
  const holders = clientSources()
    .filter((file) => readFileSync(file, 'utf8').includes('@deepseek-ai/dsh-client-ui-primitives/client'))
    .map((file) => relative(ROOT, file).split('\\').join('/'));
  assert.deepEqual(holders, ['src/client/host-shell/primitives.ts'], '运行时只有 primitives.ts 提到宿主包 specifier');
  assert.match(
    readFileSync(join(CLIENT, 'host-shell', 'dsh-primitives.d.ts'), 'utf8'),
    /declare module '@deepseek-ai\/dsh-client-ui-primitives\/client'/,
    'ambient 声明是唯一另一处',
  );
});

test('primitiveClassNames 扫出 20 个原语类（含 addMore / addMenu / pageTabList / detailVersionChevron / sourcesDialog）', () => {
  const classes = primitiveClassNames(CLIENT);
  assert.deepEqual(classes, [
    'skc_addButton', 'skc_addMenu', 'skc_addMore', 'skc_addPrimary',
    'skc_detailActionButton', 'skc_detailDanger', 'skc_detailDangerFill', 'skc_detailMoreAction',
    'skc_detailRecheck', 'skc_detailTabs', 'skc_detailVersionChevron', 'skc_failureIcon', 'skc_failureRetry',
    'skc_marketConfirmDialog', 'skc_marketCrumbIcon', 'skc_marketInstallDialog', 'skc_marketSearch',
    'skc_marketViewButton', 'skc_pageTabList', 'skc_sourcesDialog',
  ]);
});

test('doublePrimitiveSelectors：只双写选择器里的原语类，幂等且不动括号/属性/字符串/keyframes', () => {
  const set = new Set(['skc_pageTabList', 'skc_skeletonTitle']);
  const css = [
    '.skc_pageTabList{ color: red }',
    '.skc_pageTabList.skc_pageTabList{ color: red }',
    '.skc_pageTabList [role="tab"]{ color: red }',
    '.skc_marketRowIcon{ width: 48px }',
    '.skc_x:not(.skc_pageTabList){ color: red }',
    '.skc_x:has(> .skc_skeletonTitle){ color: red }',
    '[data-x=".skc_pageTabList"]{ color: red }',
    '.skc_x{ content: ".skc_pageTabList" }',
    '@keyframes skc-k{ .skc_pageTabList{ opacity: 1 } }',
    '@font-face{ font-family: x; src: url(".skc_pageTabList") }',
    '@media (hover: hover){ .skc_pageTabList:hover{ color: blue } }',
    '/* .skc_pageTabList */',
  ].join('\n');
  const once = doublePrimitiveSelectors(css, set);
  assert.ok(once.includes('.skc_pageTabList.skc_pageTabList{ color: red }'));
  assert.ok(once.includes('.skc_pageTabList.skc_pageTabList [role="tab"]'));
  assert.ok(once.includes('@media (hover: hover){ .skc_pageTabList.skc_pageTabList:hover'));
  assert.ok(once.includes('.skc_x:not(.skc_pageTabList)'));
  assert.ok(once.includes('.skc_x:has(> .skc_skeletonTitle)'));
  assert.ok(once.includes('[data-x=".skc_pageTabList"]'));
  assert.ok(once.includes('content: ".skc_pageTabList"'));
  assert.ok(once.includes('@keyframes skc-k{ .skc_pageTabList{ opacity: 1 } }'));
  assert.ok(once.includes('@font-face{ font-family: x; src: url(".skc_pageTabList") }'));
  assert.ok(once.includes('/* .skc_pageTabList */'));
  assert.equal((once.match(/\.skc_pageTabList\.skc_pageTabList\.skc_pageTabList/g) ?? []).length, 0, '不三写');
  assert.equal(doublePrimitiveSelectors(once, set), once, '幂等');
  assert.ok(once.includes('.skc_marketRowIcon{ width: 48px }'), '非原语类保持单类');
});

test('三份 CSS 拼装后与构建期双写结果规则多重集相等（228 类名，顺序敏感点保持）', () => {
  const primitives = new Set(primitiveClassNames(CLIENT));
  const raw = readClientCss(ROOT);
  const built = doublePrimitiveSelectors(raw, primitives);
  assert.equal(flattenDoubling(built), raw, '折叠构建期双写后逐字回到源 CSS');
  assert.equal(/(\.skc_[A-Za-z0-9_]+)\.\1/.test(raw), false, '源 CSS 不手写双类');
  assert.deepEqual(primitiveSelectorDoublingViolations(built, primitives), [], '所有原语选择器都双写');
  const classes = (css) => [...new Set([...css.matchAll(/\.(skc_[A-Za-z0-9_]+)/g)].map((match) => match[1]))];
  assert.equal(classes(raw).length, 228, '组装后 228 个 skc_ 类名（215 个既有 + 12 个 sources 弹窗 + 1 个隐藏态名）');
  assert.equal(classes(built).length, 228, '双写不改变类名集合');
  const normalize = (rule) => `${rule.selector.replace(/\s+/g, ' ').trim()}{${rule.body.replace(/\s+/g, ' ').trim()}}`;
  const multiset = (css) => {
    const map = new Map();
    for (const rule of ruleBlocks(css)) {
      const key = normalize(rule);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  };
  assert.deepEqual(multiset(flattenDoubling(built)), multiset(raw), '规则多重集（选择器 + 声明体）逐条相等');
  const order = ['.skc_iconTile{', '.skc_skeletonIcon{', '.skc_marketCard{', '.skc_marketRow{', '.skc_marketDesc{', '.skc_marketRowDesc{', '.skc_marketIconImg{', '.skc_pluginIconImg{'];
  const positions = order.map((selector) => raw.indexOf(selector));
  assert.equal(positions.every((at) => at >= 0), true, '顺序敏感点都在');
  for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7]]) {
    assert.ok(positions[a] < positions[b], `${order[a]} 在 ${order[b]} 之前`);
  }
});

test('断点常量：767 / (max-width: 767px) / 740，CSS 保留 767 字面量且不出现 740', async () => {
  const { DETAIL_FOLD_MAX_WIDTH, PAGE_FRAME_MAX_WIDTH, PAGE_FRAME_MEDIA_QUERY } = await import('../../src/client/host-shell/breakpoints.ts');
  assert.equal(PAGE_FRAME_MAX_WIDTH, 767);
  assert.equal(PAGE_FRAME_MEDIA_QUERY, '(max-width: 767px)');
  assert.equal(DETAIL_FOLD_MAX_WIDTH, 740);
  const css = readClientCss(ROOT);
  assert.ok(css.includes('767px'));
  assert.equal(css.includes('740'), false, '740 不进 CSS');
});

test('QA: primitiveClassNames 边界夹具：alias/namespace/listClassName/注释/字符串/模板/${} 与 .d.ts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skc-client-css-'));
  try {
    await mkdir(join(root, 'host-shell'), { recursive: true });
    await writeFile(join(root, 'host-shell', 'primitives.ts'), [
      'export {',
      '  Button,',
      '  IconCheckOutlineRegular,',
      '  Menu,',
      "} from '@deepseek-ai/dsh-client-ui-primitives/client';",
      '',
    ].join('\n'));
    await writeFile(join(root, 'host-shell', 'primitives.d.ts'), [
      "declare module '@deepseek-ai/dsh-client-ui-primitives/client' { export const Button: unknown; }",
      '',
    ].join('\n'));
    await writeFile(join(root, 'host-shell', 'declared.d.ts'), "const x = <Button className={cn('declOnly')} />;\n");
    await writeFile(join(root, 'probe.tsx'), [
      "import { Button as Btn, Menu } from './host-shell/primitives.ts';",
      "import * as P from './host-shell/primitives.ts';",
      "import type { IconCheckOutlineRegular } from './host-shell/primitives.ts';",
      "const a = <Btn className={cn('aliasClass')}>x</Btn>;",
      "const b = <Menu listClassName={cn('menuClass')} anchor={<Btn className={cn('nestedAnchor')} />} />;",
      'const c = <Btn className="literal-class">x</Btn>;',
      "// <Btn className={cn('commented')}>x</Btn>",
      "const d = '<Btn className={cn(\"stringed\")} />';",
      "const e = `<Btn className={cn('templated')} />`;",
      "const f = `${<Btn className={cn('interp')} />}`;",
      "const g = <div><Btn className={cn('own')} /></div>;",
      "const h = <Other className={cn('notPrimitive')} />;",
      "const i = <P.Button className={cn('nsClass')} />;",
      "const j = <Btn className={cond ? 'condA' : 'condB'} />;",
      'const k = <Btn className={`dyn-${value}`} />;',
      'const l = <Btn className={someClass} />;',
      "const m = <IconCheckOutlineRegular className={cn('typeOnly')} />;",
      "const n = <Btn className={cn('first', 'second')} />;",
      '',
    ].join('\n'));
    await writeFile(join(root, 'direct.jsx'), [
      "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';",
      "const x = <Button className={cn('directHost')} />;",
      '',
    ].join('\n'));
    const classes = primitiveClassNames(root);
    assert.deepEqual(classes, [
      'skc_aliasClass',
      'skc_condA',
      'skc_condB',
      'skc_directHost',
      'skc_first',
      'skc_literal-class',
      'skc_menuClass',
      'skc_nestedAnchor',
      'skc_nsClass',
      'skc_own',
      'skc_second',
    ]);
    for (const absent of ['skc_declOnly', 'skc_commented', 'skc_stringed', 'skc_templated', 'skc_interp', 'skc_notPrimitive', 'skc_typeOnly', 'skc_dyn-']) {
      assert.equal(classes.includes(absent), false, `${absent} 不应被扫出`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('QA: doublePrimitiveSelectors 额外边界：:root / 逗号列表 / 嵌套 at-rule 与非原语类', () => {
  const set = new Set(['skc_a', 'skc_b']);
  assert.equal(doublePrimitiveSelectors(':root{--x:1}', set), ':root{--x:1}');
  assert.equal(
    doublePrimitiveSelectors('.skc_a .skc_b, .skc_c{color:red}', set),
    '.skc_a.skc_a .skc_b.skc_b, .skc_c{color:red}',
  );
  assert.equal(
    doublePrimitiveSelectors('@supports (display:grid){ .skc_a{display:grid} }', set),
    '@supports (display:grid){ .skc_a.skc_a{display:grid} }',
  );
  assert.equal(
    doublePrimitiveSelectors('@layer x{ @container y (width < 600px){ .skc_b{color:red} } }', set),
    '@layer x{ @container y (width < 600px){ .skc_b.skc_b{color:red} } }',
  );
  assert.equal(doublePrimitiveSelectors('.skc_marketRowIcon{width:48px}', set), '.skc_marketRowIcon{width:48px}');
});

test('QA: 前缀撞名的复合选择器只双写原语类自身，不吞掉相邻类（addMenu/addMenuItem 等）', () => {
  const set = new Set(['skc_addMenu', 'skc_detailDanger', 'skc_detailDangerFill']);
  assert.equal(
    doublePrimitiveSelectors('.skc_addMenu.skc_addMenuItem{ color: red }', set),
    '.skc_addMenu.skc_addMenu.skc_addMenuItem{ color: red }',
    '非原语类 skc_addMenuItem 必须逐字保留',
  );
  assert.equal(
    doublePrimitiveSelectors('.skc_detailDanger.skc_detailDangerFill{ color: red }', set),
    '.skc_detailDanger.skc_detailDanger.skc_detailDangerFill.skc_detailDangerFill{ color: red }',
    '两个原语类前缀相撞时各自都要双写',
  );
  assert.deepEqual(
    primitiveSelectorDoublingViolations('.skc_addMenu.skc_addMenuItem{ color: red }', set),
    ['.skc_addMenu.skc_addMenuItem (skc_addMenu)'],
    '未双写的原语类必须被 K154 的违规扫描报出',
  );
  assert.equal(
    flattenDoubling('.skc_addMenu.skc_addMenuItem{ color: red }'),
    '.skc_addMenu.skc_addMenuItem{ color: red }',
    '折叠双类只吞掉同名重复，不吞掉前缀相同的另一个类',
  );
});

test('QA: 构建产物 client.js 内嵌 CSS 与同一变换结果一致（build 与 loader 同源）', () => {
  const primitives = new Set(primitiveClassNames(CLIENT));
  const artifact = readFileSync(join(ROOT, 'client.js'), 'utf8');
  for (const parts of [['host-shell', 'tokens.css'], ['host-shell', 'layout.css'], ['shared', 'feature.css']]) {
    const raw = readFileSync(join(CLIENT, ...parts), 'utf8');
    const expected = doublePrimitiveSelectors(raw, primitives);
    assert.ok(artifact.includes(expected), `${parts.join('/')} 以双写后的文本内嵌在 client.js`);
  }
});

test('QA: host-shell 零业务依赖、无 t() 调用、无 UI 文案键字面量，app/index.tsx 保留 inject 字面量', () => {
  const shellDir = join(CLIENT, 'host-shell');
  const files = readdirSync(shellDir).filter((name) => /\.(?:ts|tsx)$/.test(name) && !name.endsWith('.d.ts'));
  assert.equal(files.length >= 6, true, 'host-shell 有壳模块');
  const allowedImports = new Set(['react', './primitives.ts', './breakpoints.ts', '../styles.ts', '../shared/avatar.ts', '@deepseek-ai/dsh-client-ui-primitives/client']);
  const dictionary = JSON.parse(readFileSync(join(ROOT, 'locale', 'zh.json'), 'utf8'));
  const uiKeys = new Set(Object.keys(dictionary).filter((key) => key !== 'meta'));
  for (const name of files) {
    const text = readFileSync(join(shellDir, name), 'utf8');
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const match of code.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      assert.equal(allowedImports.has(match[1]), true, `${name} 只允许展示层依赖（发现 ${match[1]}）`);
    }
    assert.equal(/\bt\(/.test(code), false, `${name} 不调用 t()`);
    for (const literal of code.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      assert.equal(uiKeys.has(literal[2]), false, `${name} 不内嵌 UI 文案键 ${literal[2]}`);
    }
  }
  const entry = readFileSync(join(CLIENT, 'app', 'index.tsx'), 'utf8');
  assert.match(entry, /export const inject = \['slots', 'locale', 'uiWorkspace'\];/, 'inject 保持字面量三件');
});

test('K217 两个眼睛图标进白名单：primitives.ts / PRIMITIVE_NAMES / 环境声明 / 测试 stub 各就各位', async () => {
  const names = readPrimitiveNames(CLIENT);
  const { PRIMITIVE_NAMES } = await import('../../src/client/host-shell/primitives.ts');
  for (const icon of ['IconEyeOutlineRegular', 'IconEyeOffOutlineRegular']) {
    assert.equal(names.includes(icon), true, `primitives.ts 重导出 ${icon}`);
    assert.equal([...PRIMITIVE_NAMES].includes(icon), true, `${icon} 在 PRIMITIVE_NAMES 里`);
  }
  const indexOf = (icon) => [...PRIMITIVE_NAMES].indexOf(icon);
  assert.equal(indexOf('IconEyeOutlineRegular') < indexOf('IconFlatListOutlineRegular'), true, '按字母序插在 IconFlatListOutlineRegular 前');
  assert.equal(indexOf('IconEyeOffOutlineRegular') < indexOf('IconEyeOutlineRegular'), true, 'EyeOff 排在 Eye 前（字母序）');

  const dts = readFileSync(join(CLIENT, 'host-shell', 'dsh-primitives.d.ts'), 'utf8');
  for (const icon of ['IconEyeOutlineRegular', 'IconEyeOffOutlineRegular']) {
    assert.match(dts, new RegExp(`export const ${icon}\\s*:\\s*PrimitiveComponent`), `环境声明有 ${icon}`);
  }
  const stub = readFileSync(join(ROOT, 'test', 'helpers', 'primitives-stub.mjs'), 'utf8');
  assert.match(stub, /export const IconEyeOutlineRegular = iconOf\('eye'\)/, 'stub 有 IconEyeOutlineRegular（data-icon eye）');
  assert.match(stub, /export const IconEyeOffOutlineRegular = iconOf\('eye-off'\)/, 'stub 有 IconEyeOffOutlineRegular（data-icon eye-off）');
});
