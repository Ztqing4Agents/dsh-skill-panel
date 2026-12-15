/**
 * L3 — `src/client/row.jsx` on its own: the switch seat, the read-only marker, the
 * inline reason. Rendering is string-only; interaction is asserted through the
 * props the row hands its controls.
 *
 * Contract: docs/contracts/acceptance.md 附录 D.3 K22 and docs/contracts/client.md §3.5 (no optimistic UI).
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { avatarOf } from '../src/client/avatar.js';
import { loadClientModules, ROOT, zhTranslator } from './helpers/ssr.mjs';
import { mountHooks } from './helpers/hooks.mjs';

/** Bundled row module. */
let modules;
/** Chinese translator. */
let t;

before(async () => {
  modules = await loadClientModules(['row', 'iconTile']);
  t = await zhTranslator();
});

/** One row. */
function row(overrides = {}) {
  return {
    name: 'ui-design',
    description: 'Comprehensive UI design skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'installed',
    rule: 'R7',
    confidence: 'high',
    symlink: false,
    path: '/skills/ui-design/SKILL.md',
    realPath: null,
    enabled: true,
    writable: true,
    readonlyReason: null,
    ...overrides,
  };
}

/**
 * Render one row.
 * @param {object} target - the row.
 * @param {Map} [rows] - per-row runtime state.
 * @param {Function} [onToggle] - switch handler.
 * @returns {string} markup.
 */
function render(target, rows = new Map(), onToggle = () => {}) {
  return renderToStaticMarkup(createElement(modules.row.SkillRow, { row: target, t, rows, onToggle }));
}

/**
 * The id the title button points at with `aria-describedby`, and the id the description
 * span carries. The host's `CardHead` describes its title with the description line instead
 * of a native tooltip; the value comes from `useId()` and is therefore asserted by
 * **equality between the two places**, never as a literal string.
 * @param {string} html - markup.
 * @returns {string} the shared id.
 */
function describedByOf(html) {
  // 0.3.0 起按钮同时带 aria-label（宿主 `openDetail{name}`），属性顺序与描述同一处：
  // aria-label 在前、aria-describedby 在后（与源码同序）。
  const hit = /class="skc_cardTitle skc_cardOpen" aria-label="[^"]*" aria-describedby="([^"]+)">/.exec(html);
  assert.notEqual(hit, null, '标题按钮带 aria-describedby');
  return hit[1];
}

test('K22 行的四个部件齐备：图标、名称、描述、右侧控件', () => {
  const html = render(row());
  assert.ok(html.includes('class="skc_cardIcon"'), '有图标位');
  // 列表行图标用 48 内容盒的基础类，不能沾详情那支修饰类（两支取值现在同为 48，但列表行
  // 不该多一个只在详情头成立的类名；行高 66 由图标外框 50 + padding 8×2 决定）。
  assert.equal(html.includes('skc_detailIcon'), false, '列表行的图标不带 .skc_detailIcon');
  assert.ok(html.includes('class="skc_cardMain"'), '有中间列');
  assert.ok(html.includes('>ui-design<'), '有技能名');
  assert.ok(html.includes('class="skc_cardTitle skc_cardOpen"'), '标题同时是整行可点层的按钮');
  assert.ok(html.includes('Comprehensive UI design skill.'), '有描述');
  assert.ok(html.includes('class="skc_cardEnd"'), '有右侧控件位');
  // 与宿主同构：标题按钮用 `aria-describedby` 指向描述节点（宿主 `CardHead` 的写法），
  // 不是原生 tooltip；两处 id 必须相等。
  const describedBy = describedByOf(html);
  assert.ok(html.includes(`class="skc_cardDesc" id="${describedBy}">Comprehensive UI design skill.</span>`), '描述节点带着同一个 id');
  assert.equal(html.includes('title="'), false, '这一行没有任何 title 属性（宿主没有原生 tooltip）');
});

test('K22 图标位是首字母头像：一个字母 + 两个色板变量 + aria-hidden', () => {
  const html = render(row({ name: 'docx' }));
  const icon = /<span class="skc_cardIcon" style="([^"]*)" aria-hidden="true">([^<]*)<\/span>/.exec(html);
  assert.ok(icon !== null, '图标位由 skc_cardIcon、行内两个变量、aria-hidden 与字母组成');
  const [, style, letter] = icon;
  const tile = avatarOf('docx');
  assert.equal(style, `--skc-avatar-bg:${tile.bg};--skc-avatar-ink:${tile.ink}`, '色块与字母色是 avatarOf(名字) 的两个值');
  assert.equal(letter, 'D', '字母是名字首字母并大写');
  assert.equal([...letter].length, 1, '只画一个字符，不拼缩写');
  assert.equal(html.includes('<svg'), false, '图标位里不再有宿主字形（图标是纯文字）');
});

test('K22 头像按名字走：换个名字就换字母与色块，中文名取首字', () => {
  const first = /style="([^"]*)" aria-hidden="true">([^<]*)</.exec(render(row({ name: 'agent-a' })));
  const second = /style="([^"]*)" aria-hidden="true">([^<]*)</.exec(render(row({ name: 'agent-b' })));
  const chinese = /style="([^"]*)" aria-hidden="true">([^<]*)</.exec(render(row({ name: '技能发现' })));
  assert.equal(first[2], 'A', '字母跟随名字');
  assert.equal(second[2], 'A', '两个名字都以 A 开头');
  assert.notEqual(second[1], first[1], '首字母相同、色块不同（色取决于整个名字，不是按首字母上色）');
  assert.equal(chinese[2], '技', '中文名取首字');
});

test('K22 displayName 不参与头像：字母与颜色仍由机器名决定', () => {
  const shown = /style="([^"]*)" aria-hidden="true">([^<]*)</.exec(render(row({ name: 'docx', displayName: 'Word 文档' })));
  const bare = /style="([^"]*)" aria-hidden="true">([^<]*)</.exec(render(row({ name: 'docx' })));
  assert.deepEqual([shown[1], shown[2]], [bare[1], bare[2]], 'displayName 只进 title，不进头像');
});

test('displayName 不上屏也不进 tooltip：可见文字就是机器名', () => {
  // 本轮之前的形状是「可见 kebab 名 + tooltip 放 displayName」，那是我们自己加的悬浮提示，
  // 宿主没有。现在 displayName 连 DOM 都不进：可见文字、无障碍名都只有 kebab 名。
  const html = render(row({ displayName: 'UI 设计规范' }));
  assert.ok(html.includes('>ui-design<'), '可见文字是机器名');
  assert.equal(html.includes('UI 设计规范'), false, 'displayName 不上屏');
  assert.equal(html.includes('title="'), false, '也不进 title');
});

test('可写行的开关：role=switch、aria-checked、aria-label 就是无障碍名，不带 title', () => {
  const html = render(row());
  assert.ok(html.includes('role="switch"'), '有开关');
  assert.ok(html.includes('aria-checked="true"'), '开关反映 enabled');
  assert.ok(html.includes('aria-label="启用 ui-design"'), '无障碍名是「启用 ui-design」');
  // 宿主只在只读座位上给开关 title（用来说明为什么点不动），可写座位只靠 label。
  assert.equal(/title="(停用|启用)/.test(html), false, '开关上没有原生 tooltip');
});

test('停用行的开关是关闭态，无障碍名仍是「启用」那串', () => {
  const html = render(row({ enabled: false }));
  assert.ok(html.includes('aria-checked="false"'), '开关反映停用');
  assert.ok(html.includes('aria-label="启用 ui-design"'), '无障碍名不随开关状态改名');
  assert.equal(/title="(停用|启用)/.test(html), false, '停用态同样没有 tooltip');
});

test('软链行：没有开关，只有只读标记与指向目标的 title', () => {
  const html = render(row({ symlink: true, path: null, realPath: '/Users/me/Skills/ui-design/SKILL.md', writable: false, readonlyReason: 'symlink' }));
  assert.equal(html.includes('role="switch"'), false, '软链行没有开关');
  assert.ok(html.includes('class="skc_roTag"'), '软链行有只读标记');
  assert.ok(html.includes('软链·只读'), '标记文案是「软链·只读」');
  assert.ok(html.includes('指向 /Users/me/Skills/ui-design/SKILL.md'), '标记 title 指出真实路径');
});

test('既不可写也不是软链的行：右侧留空，不放任何控件', () => {
  const html = render(row({ path: null, writable: false, readonlyReason: 'no-file' }));
  assert.equal(html.includes('role="switch"'), false, '没有可写文件的行没有开关');
  assert.equal(html.includes('skc_roTag'), false, '也不是软链，因此没有只读标记');
  assert.equal(html.includes('class="skc_cardEnd"'), false, '右侧整块不渲染');
});

test('写入中：开关禁用、出现进行中指示并播报', () => {
  const target = row();
  const html = render(target, new Map([['filesystem#ui-design', { pending: true, reason: null }]]));
  assert.ok(html.includes('data-skc-state="pending"'), '行状态是 pending');
  assert.ok(html.includes('data-state="ongoing"'), '有进行中指示');
  assert.ok(html.includes('正在应用 ui-design 的更改'), '播报正在应用');
  assert.ok(/role="switch"[^>]*disabled=""/.test(html), '开关被禁用');
});

test('失败：行内原因以 alert 出现，且开关回到可用', () => {
  const target = row();
  const html = render(target, new Map([['filesystem#ui-design', { pending: false, reason: '技能文件位置已变化，请刷新后重试' }]]));
  assert.ok(html.includes('data-skc-state="failed"'), '行状态是 failed');
  assert.ok(html.includes('技能文件位置已变化，请刷新后重试'), '显示本地化原因');
  assert.ok(/<p class="skc_reason" role="alert">/.test(html), '原因是 alert 元素');
  assert.equal(/role="switch"[^>]*disabled=""/.test(html), false, '失败后开关可以再试');
});

test('行带身份数据属性，供测试与样式定位', () => {
  assert.ok(render(row()).includes('data-skc-row="filesystem#ui-design"'), '行上带 provider#name');
  assert.ok(render(row()).includes('data-skc-state="idle"'), '默认状态是 idle');
});

test('内置行渲染开关，而不是只读标记', () => {
  const html = render(row({ partition: 'builtin', provider: 'runtime', path: null, writable: false, readonlyReason: 'provider-store' }));
  assert.ok(html.includes('role="switch"'), '内置行有开关');
  assert.equal(html.includes('skc_roTag'), false, '内置行没有只读标记');
});

/* ------------------------------------------------------------------ K74 · title */

/**
 * Render one row with an explicit `title` (what `page.jsx` passes from `rowTitleOf`).
 * @param {object} target - the row.
 * @param {string|undefined} title - resolved title; undefined means "caller gave none".
 * @returns {string} markup.
 */
function renderTitled(target, title) {
  const props = { row: target, t, rows: new Map(), onToggle: () => {} };
  if (title !== undefined) props.title = title;
  return renderToStaticMarkup(createElement(modules.row.SkillRow, props));
}

test('K74 传 title：可见文字是上游标题，标题按钮不带 tooltip', () => {
  const html = renderTitled(row({ name: 'dev-expert-pro' }), '编程专家Pro.Skill');
  const describedBy = describedByOf(html);
  assert.ok(html.includes(`>编程专家Pro.Skill<`), '文字换成上游标题');
  assert.ok(html.includes(`class="skc_cardDesc" id="${describedBy}">`), '描述节点仍被标题按钮描述');
  assert.equal(html.includes('title="dev-expert-pro"'), false, 'kebab 名不再进 tooltip');
  assert.equal(html.includes('title="'), false, '整行一个 title 都没有');
  assert.equal(html.includes('>dev-expert-pro<'), false, 'kebab 名不再是可见文字');
  assert.ok(html.includes('Comprehensive UI design skill.'), '描述不受影响');
  // 标题只是文字：不新增可点区域、不换容器
  assert.equal(/<a\b/.test(html), false, '没有 <a>');
  assert.equal(/tabindex=/i.test(html), false, '没有 tabindex');
  assert.equal((html.match(/role="switch"/g) ?? []).length, 1, '仍然只有一个开关');
});

test('K74 不传 title：可见文字是 kebab 名，displayName 不进 DOM', () => {
  // 不传 title 与传「就是 kebab 名」必须逐字节相同：可见文字只有一种来源，tooltip 不再存在。
  assert.equal(renderTitled(row({ displayName: null }), undefined), render(row({ displayName: null })), '无 displayName 时逐字节相同');
  const withLocal = renderTitled(row({ displayName: '本地名' }), undefined);
  assert.ok(withLocal.includes('>ui-design<'), '可见文字仍是 kebab 名');
  assert.equal(withLocal.includes('本地名'), false, '本地 displayName 连 DOM 都不进（既不上屏也不进 tooltip）');
  assert.equal(withLocal.includes('title="'), false, '没有 title 属性');
  assert.equal(renderTitled(row({ displayName: '本地名' }), undefined), render(row({ displayName: '本地名' })), '有 displayName 时输出也只由 row.name 决定');
});

test('K74 长标题仍单行省略：条目标题只占一行，容器样式没被改', async () => {
  const long = '编程专家Pro.Skill 这是一个非常长的上游标题用来确认它不会把行撑高也不会换行显示成两三行';
  const html = renderTitled(row({ name: 'dev-expert-pro' }), long);
  assert.ok(html.includes(`>${long}<`), '整串都在（不截断内容，交给 CSS 省略）');
  // 只渲染一次标题：不会为了省略而拆成两段
  assert.equal((html.match(/class="skc_cardTitle skc_cardOpen"/g) ?? []).length, 1, '标题元素只有一个');
  assert.equal(html.includes('skc_cardTitleLine'), false, '没有为长标题新增元素/类');

  const css = await readFile(join(ROOT, 'src', 'client', 'styles.js'), 'utf8');
  const start = css.indexOf('.skc_cardTitle{');
  assert.notEqual(start, -1, '样式表里有 .skc_cardTitle 规则');
  const rule = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(rule, /white-space:\s*nowrap/, '不换行');
  assert.match(rule, /text-overflow:\s*ellipsis/, '超出显示省略号');
  assert.match(rule, /overflow:\s*hidden/, '超出部分裁掉');
  // 标题规则本身一个字节都没被 R9 动过：换文字不许顺手动字号/行高/内外边距
  assert.match(rule, /font-size:\s*14px/, '字号仍是 14px');
  assert.match(rule, /line-height:\s*20px/, '行高仍是 20px（单行 20px，行高不因标题变长而变）');
  assert.equal(/max-height|min-height|padding|margin|display:\s*(-webkit-)?box/.test(rule), false, '没有多行截断/内边距一类的新声明');
});

/**
 * Render a row and return its markup (alias used by the long-title case).
 * @param {object} target - the row.
 * @param {string} title - resolved title.
 * @returns {string} markup.
 */
const renderTitledRow = (target, title) => renderTitled(target, title);

test('K74 标题里带 HTML 元字符时被转义，不会破坏行结构', () => {
  const html = renderTitledRow(row({ name: 'x' }), '<img src=x onerror=alert(1)> & "quoted"');
  assert.equal(html.includes('<img src=x'), false, '尖括号被转义');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), '按文本转义后原样显示');
  assert.ok(html.includes('&amp;'), '& 被转义');
  assert.equal(/onerror=/.test(html.replace(/&lt;[^&]*&gt;/g, '')), false, '不会变成真的属性');
});

/* ------------------------------------------------- K110 · 行可点与开关互不触发 */

/**
 * Count the interactive elements of one fragment.
 * @param {string} html - markup.
 * @returns {string[]} the opening tags of every button / anchor / input.
 */
function interactivesOf(html) {
  return html.match(/<(?:button|a|input)\b[^>]*>/g) ?? [];
}

test('K110 可写行：标题是整行点击层的按钮，<li> 上没有 onClick / role / tabIndex', async () => {
  const html = renderTitled(row(), 'ui-design');
  // 唯一的手段（AGENTS.md 硬约束 9）：标题按钮的 ::after 铺满整行，开关位靠 z-index 浮起。
  const describedBy = describedByOf(html);
  assert.ok(
    html.includes(`<button type="button" class="skc_cardTitle skc_cardOpen" aria-label="打开 ui-design" aria-describedby="${describedBy}">ui-design</button>`),
    '标题是 button + cardTitle + cardOpen，带可访问名（宿主 openDetail{name}）并用 aria-describedby 指向描述节点（不是 tooltip）',
  );
  assert.ok(html.includes(`class="skc_cardDesc" id="${describedBy}">`), '被指向的就是这一行的描述节点');
  const listItem = /<li [^>]*>/.exec(html);
  assert.equal(
    listItem[0],
    '<li class="skc_card" data-skc-row="filesystem#ui-design" data-skc-state="idle">',
    '<li> 上只有类名与两个数据属性——没有 onClick、role 或 tabIndex',
  );
  assert.equal(/<a\b/.test(html), false, '整行没有 <a href>');
  assert.equal(/href=/.test(html), false, '连 href 都没有');

  const interactives = interactivesOf(html);
  assert.equal(interactives.length, 2, `行内可交互元素恰 2 个（实测 ${interactives.length}）`);
  assert.match(interactives[0], /class="skc_cardTitle skc_cardOpen"/, '第一个是标题（整行点击层）');
  assert.match(interactives[1], /role="switch"/, '第二个是开关（唯一动作位）');

  // 互不触发的结构前提：标题按钮里只有文字，开关在它外面，不是它的子节点。
  assert.match(html, /<button type="button" class="skc_cardTitle skc_cardOpen"[^>]*>[^<]*<\/button>/, '标题按钮的子节点只有文字');
  const titleEnd = html.indexOf('</button>', html.indexOf('skc_cardTitle skc_cardOpen'));
  assert.ok(html.indexOf('role="switch"') > titleEnd, '开关在标题按钮闭合之后（不嵌套，点开关不会冒泡进整行点击层）');
});

test('K110 软链行：标题同样是按钮，roTag 是 span 而不是控件', () => {
  const html = renderTitled(
    row({ symlink: true, path: null, realPath: '/Users/me/Skills/ui-design/SKILL.md', writable: false, readonlyReason: 'symlink' }),
    'ui-design',
  );
  const describedBy = describedByOf(html);
  assert.ok(
    html.includes(`<button type="button" class="skc_cardTitle skc_cardOpen" aria-label="打开 ui-design" aria-describedby="${describedBy}">ui-design</button>`),
    '软链行的标题也是同一个按钮（行照样可点），可访问名同样是「打开 {name}」、tooltip 同样不挂',
  );
  assert.ok(html.includes('<span class="skc_roTag"'), '只读标记是 span');
  assert.equal(/<button[^>]*class="skc_roTag"/.test(html), false, 'roTag 不是按钮');
  assert.equal(/role="switch"/.test(html), false, '软链行没有开关');
  const interactives = interactivesOf(html);
  assert.equal(interactives.length, 1, `软链行只有标题一个可交互元素（实测 ${interactives.length}）`);
  assert.match(interactives[0], /class="skc_cardTitle skc_cardOpen"/, '那一个就是标题');
});

test('K110 内置行有 provider 开关、无文件行什么都没有：可交互元素分别是 2 与 1', () => {
  const builtin = renderTitled(row({ partition: 'builtin', provider: 'runtime', path: null, writable: false, readonlyReason: 'provider-store' }), 'ui-design');
  assert.equal(interactivesOf(builtin).length, 2, '内置行 = 标题 + provider 开关（routes.md §3.4.1 那张表）');
  assert.equal(/role="switch"/.test(builtin), true, '内置行的开关确实在');

  const noFile = renderTitled(row({ path: null, writable: false, readonlyReason: 'no-file' }), 'ui-design');
  assert.equal(interactivesOf(noFile).length, 1, '无文件行只剩标题（右侧整块不渲染）');
  assert.equal(noFile.includes('class="skc_cardEnd"'), false, '右侧不留空壳');
});

test('K110 每个可点单元恰好一个 onClick：行一个（标题按钮）、块一个（标题按钮），都不许拦冒泡', async () => {
  const source = await readFile(join(ROOT, 'src', 'client', 'row.jsx'), 'utf8');
  assert.equal(source.includes('stopPropagation'), false, 'row.jsx 没有 stopPropagation');
  // 一个文件里有行与块两个可点单元，所以 onClick 恰好两个，且都在标题按钮上——
  // 不是「随便几个都行」：多一个就说明又长出了第二套点击层（或用 onClick 拦冒泡）。
  const clicks = source.match(/onClick=/g) ?? [];
  assert.equal(clicks.length, 2, `row.jsx 里恰好两个 onClick（实测 ${clicks.length}）`);
  assert.match(source, /onClick=\{\(\) => onOpen\?\.\(row\)\}/, '行的那个是标题按钮的 onOpen(row)');
  assert.match(source, /onClick=\{\(\) => onOpen\?\.\(block\.key\)\}/, '块的那个是标题按钮的 onOpen(block.key)（键 = 包名）');
  assert.equal(/<li[^>]*onClick/.test(source), false, '<li> 上没有 onClick（行/块本身不是可点元素）');
});

/* --------------------------------------- 插件位（块）与技能位的分界（2026-11-18） */

/**
 * One plugin block, shaped like `toPluginBlocks` output.
 * @param {object} [overrides] - fields to replace.
 * @returns {object} the block.
 */
function block(overrides = {}) {
  return {
    key: 'dsh-univer-office',
    provider: 'univer',
    iconUrl: null,
    version: null,
    description: null,
    skills: [row({ name: 'office', provider: 'univer', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' })],
    ...overrides,
  };
}

/**
 * The props the component under test hands its tile seat (`IconTile`), i.e. what the seat
 * asked the visual unit to draw.
 * @param {import('react').ReactElement} element - a rendered element tree.
 * @returns {object|null} the tile props, or null when the tree has no tile.
 */
function tilePropsOf(element) {
  if (element === null || typeof element !== 'object' || element.type === undefined) return null;
  if (element.type === modules.iconTile.IconTile) return element.props;
  const children = [element.props?.children].flat(Infinity);
  for (const child of children) {
    const found = tilePropsOf(child);
    if (found !== null) return found;
  }
  return null;
}

/** The non-null children of one rendered element, flattened. */
const kidsOf = (node) => [node.props.children].flat().filter((child) => child !== null && child !== undefined);

/** Render one plugin block to markup. */
function renderBlock(overrides) {
  return renderToStaticMarkup(createElement(modules.row.PluginBlock, { block: block(overrides), t, onOpen: () => {} }));
}

/** The tile element tree of one PluginBlock (not executed: props only). */
function blockTileProps(overrides) {
  return tilePropsOf(modules.row.PluginBlock({ block: block(overrides), t, onOpen: () => {} }));
}

test('插件块：没有包图标 ⇒ 画 PluginArtworkDefault（36、透明底），不画字母', () => {
  const html = renderBlock({ iconUrl: null });
  // 框就是我们自己的 `.skc_cardIcon`（48 / radius-lg 16），**没有**额外的行内刻度类；
  // 框上没有任何内联色板：插件位不挂粉彩底。
  assert.ok(html.includes('<span class="skc_cardIcon" aria-hidden="true">'), '瓦片类名只有 skc_cardIcon（没有额外类）、没有 style（透明底）');
  assert.equal(html.includes('skc_pluginBlockIcon'), false, '不挂行内刻度类（48 框原样）');
  assert.equal(html.includes('--skc-avatar-bg'), false, '不写 --skc-avatar-bg');
  assert.equal(html.includes('--skc-avatar-ink'), false, '不写 --skc-avatar-ink');
  // 画的是宿主 primitives 的 `PluginArtworkDefault` —— 与插件页头同图同尺寸（36）。
  assert.match(html, /<svg data-artwork="plugin-default" width="36" height="36"/, '宿主 primitives 的 PluginArtworkDefault，内容 36');
  assert.ok(html.includes('viewBox="0 0 36 36"'), '36 网格');
  assert.equal((html.match(/<path\b/g) ?? []).length, 1, 'Default 是 1 个 path');
  assert.equal((html.match(/<rect\b/g) ?? []).length, 0, 'Default 里没有 rect（那一档已随 Subagent 一起撤掉）');
  assert.equal(html.includes('#54ECE7') && html.includes('#658EFF'), true, '青→蓝两段渐变在');
  // 不画字母：瓦片里除了那张 svg 什么都没有。
  const tile = /<span class="skc_cardIcon" aria-hidden="true">([\s\S]*?)<\/span>/.exec(html);
  assert.ok(tile !== null, '瓦片包着一层');
  assert.equal(/^<svg[\s\S]*<\/svg>$/.test(tile[1]), true, `瓦片里只有默认图形，没有字母（实测开头：${tile[1].slice(0, 40)}）`);
  assert.equal(tile[1].includes('>O<'), false, '没有字母 O（office / univer 都不该出现在插件位）');
  // 可点区域零新增：整块仍只有标题那一个按钮。
  assert.equal((html.match(/<button\b/g) ?? []).length, 1, '整块只有一个按钮（标题即整块点击层）');
});

test('插件块：有包图标 ⇒ 交给瓦片的是那张图的 URL 与 PluginArtworkDefault 两条信息', () => {
  const url = 'data:image/svg+xml;base64,AAA';
  const props = blockTileProps({ iconUrl: url });
  assert.equal(props.iconUrl, url, 'URL 原样交给视觉单元');
  assert.equal(props.title, 'dsh-univer-office', '名字（字母占位与散列色用）是包名');
  assert.equal(props.className, undefined, '框上不加额外类（48 框是 .skc_cardIcon 原样）');
  assert.ok(props.artwork !== null && props.artwork !== undefined, '同时带上默认图形：解码失败时回落到它，而不是字母');
  assert.equal(props.artwork.props.size, 36, '默认图形与插件页头同尺寸 36');

  // 首帧（SSR）：探测图 + 字母，瓦片不空。
  const html = renderBlock({ iconUrl: url });
  assert.match(html, new RegExp(`<img[^>]*src="${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), '有那张探测图');
  assert.ok(html.includes('>D<'), '探测期间画字母 D');
  assert.equal(html.includes('plugin-default'), false, '这一帧还没有默认图形（等失败才回落）');

  // onload 之后：可见图带插件位的 36 覆盖类，且不再挂粉彩底。
  const mounted = mountHooks(modules.iconTile.IconTile, props);
  const [probe] = kidsOf(mounted.render());
  probe.props.onLoad();
  const loaded = mounted.render();
  const [visible] = kidsOf(loaded);
  assert.equal(visible.type, 'img', '加载成功就是那张图');
  assert.equal(visible.props.className, 'skc_marketIconImg skc_pluginIconImg', '图片带 36 的覆盖类');
  assert.equal(loaded.props.style, undefined, '显示图片时摘要不挂粉彩底');
});

test('逆行保护：技能行不是插件位 —— 不传 artwork、不带 36 覆盖类、仍画首字母', () => {
  // `SkillRow` 现在带 `useId`（`aria-describedby` 的来源），所以不能当普通函数直接调：
  // 走 hook 调度器渲染一次，拿它交给瓦片的元素树。
  const props = tilePropsOf(mountHooks(modules.row.SkillRow, {
    row: row(), t, rows: new Map(), onToggle: () => {},
  }).render());
  assert.equal(props.iconUrl, null, '技能行把（可能为空的）iconUrl 交给瓦片');
  assert.equal(props.artwork ?? null, null, '技能行不传 artwork（省略或 null 都算没传）');
  assert.equal(props.className, undefined, '技能行不带行内刻度的覆盖类（框仍是 48 / radius-lg）');
  assert.equal(props.title, 'ui-design', '名字参与散列取色');

  const html = render(row());
  assert.ok(html.includes('--skc-avatar-bg'), '技能位照旧写 --skc-avatar-bg');
  assert.ok(html.includes('--skc-avatar-ink'), '技能位照旧写 --skc-avatar-ink');
  assert.ok(html.includes('>U<'), '技能位照旧画首字母');
  assert.equal(html.includes('plugin-default'), false, '技能位不画默认图形');
  assert.equal(html.includes('skc_pluginBlockIcon'), false, '技能位不带插件块的行内刻度类');

  // 有图标、且图片加载成功时：仍然只有基类（100% 填满），没有 36 覆盖类。
  const mounted = mountHooks(modules.iconTile.IconTile, tilePropsOf(mountHooks(modules.row.SkillRow, {
    row: row(), t, rows: new Map(), onToggle: () => {}, iconUrl: 'api/x?name=zap',
  }).render()));
  const [probe] = kidsOf(mounted.render());
  probe.props.onLoad();
  const [visible] = kidsOf(mounted.render());
  assert.equal(visible.props.className, 'skc_marketIconImg', '技能行的图片只有基类');
});

/* ---------------------- K162 · 行内「可更新」标的渲染（U27，L3 半部） ---------------------- */

/** The one badge markup: host `Tag` → `span[data-tone]`, our own class, readable text. */
const BADGE = '<span class="skc_statusTag" data-tone="info">可更新</span>';

/**
 * Render one row, with or without the badge.
 * @param {boolean} hasUpdate - `hasUpdateOf`'s answer.
 * @returns {string} markup.
 */
function renderTagged(hasUpdate) {
  return renderToStaticMarkup(createElement(modules.row.SkillRow, {
    row: row({ version: '1.0.0', upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' } }),
    t,
    rows: new Map(),
    onToggle: () => {},
    hasUpdate,
  }));
}

/**
 * The title row of one rendered row: from its opening tag to its own closing `</div>`.
 * @param {string} html - markup.
 * @returns {string} the fragment.
 */
function titleRowOf(html) {
  const start = html.indexOf('<div class="skc_titleRow">');
  const end = html.indexOf('</div>', start);
  assert.notEqual(start, -1, '有标题行');
  assert.notEqual(end, -1, '标题行闭合');
  return html.slice(start, end);
}

test('K162 标是标题行的直接子元素：紧跟标题按钮、无包裹层、无 title、tone=info', () => {
  const html = renderTagged(true);
  // 与宿主同构：标就是宿主 `Tag` 本身（宿主组件不转发 props，套一层 span 会把标从 flex 子
  // 元素降级成行内内容、按基线对齐 —— 用户当场看到的就是「不居中」，所以放弃 tooltip）。
  assert.ok(html.includes(BADGE), '标 = span.skc_statusTag[data-tone=info]「可更新」，没有任何额外属性');
  const titleRow = titleRowOf(html);
  assert.ok(
    titleRow.includes(`</button>${BADGE}`),
    '标紧跟在标题按钮之后（中间没有包裹节点 ⇒ 它是 .skc_titleRow 的直接子元素，参与 flex 居中）',
  );
  assert.equal((titleRow.match(/<span/g) ?? []).length, 1, '标题行里只有一个 span：就是标自己（没有外层包裹）');
  // 硬约束 9：标不是第二个可点区，也不能自己造层。
  assert.equal(/skc_statusTag[^>]*(onclick|onClick|tabindex|tabIndex|style=)/.test(html), false, '标上没有点击键、没有 tabIndex、没有内联样式');
  assert.equal(/<span class="skc_statusTag"[^>]*title=/.test(html), false, '标不带 title（tooltip 已按用户裁决放弃）');
  assert.equal(html.includes('可更新到'), false, '行内不再出现「可更新到 {version}」这种文案');
});

test('K162 没有标时标题行逐字如旧：多一个空节点都算回归', () => {
  const bare = renderTagged(false);
  assert.equal(bare.includes('skc_statusTag'), false, 'false ⇒ 不渲染标');
  assert.equal(bare.includes('可更新'), false, '屏上不出现「可更新」三个字');
  const tagged = renderTagged(true);
  // 同一个行、同一种渲染，只差标：其余字节必须完全一致（行高与点击层都不受影响）。
  assert.equal(tagged.replace(BADGE, ''), bare, '摘掉标之后与「没有标」逐字相同');
});
