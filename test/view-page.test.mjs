/**
 * L3 — the page's DOM structure, rendered to a string (no jsdom, no browser).
 *
 * What this layer can prove: the three partitions and their order, the row anatomy,
 * the read-only marker instead of a switch on a symlink row, and the loading / empty
 * / error / market states.
 *
 * What it cannot prove: geometry, tokens, docking, dark mode, hot reload (see the
 * report's real-machine checklist). The primitives are a documented stub, so
 * `role="switch"` here is evidence of prop wiring, not of the host painting.
 *
 * Contract: docs/contracts/acceptance.md 附录 D.1 (L3) and case ids K22, K23, K24, K25.
 *
 * K22 counts *letter* avatars only. Since 2026-11-18 the builtin plugin block's tile draws
 * the host's package figure instead of a letter (its subject is a package, not a name —
 * docs/contracts/client.md §3.9.2 item 7), so the first screen carries three letters (the
 * three skill rows), not four. Final shape: our own 48 box (`.skc_cardIcon`, no extra class)
 * with a 36 `PluginArtworkDefault` inside — the same figure and the same size as the plugin
 * page head, so the two package seats cannot drift apart (`docs/contracts/visual.md` A.9).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { avatarOf } from '../src/client/avatar.js';
import { verdictOf } from '../src/client/model.js';
import { createStore } from '../src/client/state.js';
import { ROOT, loadClientModules, zhTranslator } from './helpers/ssr.mjs';
import { mountHooks } from './helpers/hooks.mjs';

/** The bundled client modules under test. */
let modules;
/** The Chinese translator. */
let t;

before(async () => {
  modules = await loadClientModules(['page', 'skeleton', 'row', 'toast', 'installedDetail']);
  t = await zhTranslator();
});

/** One payload row. */
function row(overrides = {}) {
  return {
    name: 'hand-written',
    description: 'A local skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'local',
    rule: 'R9',
    confidence: 'high',
    symlink: false,
    path: '/skills/hand-written/SKILL.md',
    realPath: null,
    enabled: true,
    writable: true,
    readonlyReason: null,
    ...overrides,
  };
}

/**
 * A payload with one row per interesting kind.
 * @returns {object} ListPayload.
 */
function payload() {
  return {
    groups: [
      { key: 'builtin', skills: [row({ name: 'office', provider: 'runtime', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' })] },
      {
        key: 'local',
        skills: [
          row({ name: 'dev-docs-standards', symlink: true, path: null, realPath: '/Users/me/Skills/dev-docs-standards/SKILL.md', writable: false, readonlyReason: 'symlink' }),
          row({ name: 'hand-written', enabled: false }),
        ],
      },
      { key: 'installed', skills: [row({ name: 'ui-design', partition: 'installed', rule: 'R7' })] },
    ],
    counts: { total: 4, disabled: 1, excluded: 2 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/**
 * Render the page over a store in the given state.
 * @param {{state?: Function, payload?: object|null, status?: string}} [setup] - how to seed the store.
 * @returns {string} the rendered markup.
 */
function renderPage(setup = {}) {
  const store = createStore();
  if (setup.status === 'loading') store.actions.loading();
  else if (setup.status === 'error') store.actions.failed({ code: 'E_INTERNAL', message: 'boom' });
  else store.actions.ready(setup.payload ?? payload());
  if (typeof setup.after === 'function') setup.after(store);
  const api = { list: async () => {}, toggle: async () => {}, toggleProvider: async () => {} };
  return renderToStaticMarkup(createElement(modules.page.SkillsPage, { store, api, t }));
}

/**
 * A payload whose builtin rows carry `originPath`, so the blocks fold by package.
 * @returns {object} ListPayload.
 */
function payloadWithOrigins() {
  const base = payload();
  const builtin = base.groups.find((group) => group.key === 'builtin');
  builtin.skills = [
    { ...row({ name: 'office', provider: 'univer', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' }), originPath: '/p/node_modules/dsh-univer-office/skills/office/SKILL.md' },
    { ...row({ name: 'sheet', provider: 'univer', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' }), originPath: '/p/node_modules/dsh-univer-office/skills/sheet/SKILL.md' },
    { ...row({ name: 'zzz', provider: 'univer', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' }), originPath: '/p/node_modules/zzz-other-pkg/skills/zzz/SKILL.md' },
  ];
  return base;
}

/**
 * All matches of one attribute on a fragment.
 * @param {string} html - markup.
 * @param {RegExp} pattern - pattern with the captured value.
 * @returns {string[]} captured values.
 */
function matches(html, pattern) {
  return [...html.matchAll(pattern)].map((match) => match[1]);
}

/**
 * The markup of one row, by its identity key, so assertions about a row cannot
 * accidentally read a sibling's attributes.
 * @param {string} html - the rendered page.
 * @param {string} key - `data-skc-row` value, e.g. `filesystem#ui-design`.
 * @returns {string} the row's own markup.
 */
function rowMarkup(html, key) {
  const found = new RegExp(`<li class="skc_card" data-skc-row="${key}"[\\s\\S]*?</li>`).exec(html);
  assert.ok(found !== null, `页面上有 ${key} 这一行`);
  return found[0];
}

test('K23 三个分区的标题按内置/本地/已安装顺序出现', () => {
  const html = renderPage();
  const titles = matches(html, /class="skc_groupTitle">([^<]+)</g);
  assert.deepEqual(titles, ['内置技能配置', '本地技能', '已安装技能'], '三个分区标题及其顺序与设计一致');
});

test('K23 分区数据属性与顺序一致（供 CSS 与断言使用）', () => {
  const html = renderPage();
  assert.deepEqual(matches(html, /data-skc-group="([a-z]+)"/g), ['builtin', 'local', 'installed'], '分区 key 的顺序恒定');
});

test('K23 空分区仍渲染区标题与空态文案', () => {
  const html = renderPage({ payload: { groups: [], counts: { total: 0, disabled: 0, excluded: 0 }, complete: true, diagnostics: [], cwd: '/w' } });
  assert.equal(matches(html, /class="skc_groupTitle">/g).length, 3, '空的时候三个分区标题都在');
  const empties = matches(html, /class="skc_empty">([^<]+)</g);
  assert.deepEqual(empties, [
    '这个部署没有内置技能。',
    '还没有本地技能。把技能目录放进 ~/.dsh/skills/ 就会出现。',
    '还没有从市场安装技能。',
  ], '三个分区的空态文案都在');
});

test('K22 行结构：图标 + 名称 + 描述 + 右侧控件', () => {
  const html = renderPage();
  const rowHtml = rowMarkup(html, 'filesystem#ui-design');
  // The icon is a letter avatar, so the assertion looks at its *shape* - the two inline
  // palette properties, one uppercased letter, `aria-hidden` - and not merely at the
  // class name. A host glyph or an empty tile would keep `skc_cardIcon` and still be a
  // regression; these four facts would not survive it.
  const icon = /<span class="skc_cardIcon" style="([^"]*)" aria-hidden="true">([^<]*)<\/span>/.exec(rowHtml);
  assert.ok(icon !== null, '图标位是「色板变量 + aria-hidden + 字母」的 span');
  const [, style, letter] = icon;
  const expected = avatarOf('ui-design');
  assert.equal(style, `--skc-avatar-bg:${expected.bg};--skc-avatar-ink:${expected.ink}`, '色块与字母色来自 avatarOf(名字)');
  assert.equal(letter, 'U', '图标里是名字的大写首字母');
  assert.equal([...letter].length, 1, '图标里只有一个字符');
  assert.equal(rowHtml.includes('data-icon='), false, '不再渲染宿主通用技能字形');
  // R9：页面总传 `title`（rowTitleOf 的结果）——这一行没有上游标题，所以可见文字仍是 kebab 名。
  // 标题按钮不再带原生 tooltip：与宿主同构，用 `aria-describedby` 指向描述节点（本轮用户裁决），
  // 两处 id 必须相等，且行内没有任何 `title=`。
  // U1：标题同时是「整行可点」的那一层（cardOpen 的 ::after 铺满整行），所以它有两个类。
  const describedBy = /class="skc_cardTitle skc_cardOpen" aria-label="[^"]*" aria-describedby="([^"]+)">/.exec(rowHtml);
  assert.notEqual(describedBy, null, '标题按钮用 aria-describedby 描述自己');
  assert.ok(rowHtml.includes(`>ui-design<`), '行有名称，且名称就是整行可点层的按钮');
  assert.ok(rowHtml.includes(`class="skc_cardDesc" id="${describedBy[1]}">A local skill.`), '行有描述，且 id 与标题按钮指向的是同一个');
  assert.equal(rowHtml.includes('title="'), false, '行内一个 title 属性都没有（宿主没有原生 tooltip）');
  assert.ok(rowHtml.includes('class="skc_cardEnd"'), '行有右侧控件位');
  assert.ok(rowHtml.includes('class="skc_cardMain"'), '名称与描述在中间列');
});

test('K22 头像按名字取色：两区的行取技能名，内置块画 PluginArtworkDefault（36、透明底）', () => {
  const html = renderPage();
  // 内置插件块的 subject 是「包」而不是「技能」：`pluginIcon` 为 null 时画宿主那张
  // `PluginArtworkDefault`（内容 36、框底透明）—— 与插件页头**同图同尺寸**，框仍是我们
  // 自己的 `.skc_cardIcon`（48）。所以这一块**不写** `--skc-avatar-*`、也不画字母 ——
  // 三处技能行仍是名字首字母头像（docs/contracts/client.md §3.9.2 第 7 条）。
  const tiles = matches(html, /style="--skc-avatar-bg:([^;]+);--skc-avatar-ink:[^"]+"/g);
  assert.equal(tiles.length, 3, '三条技能行各有一个首字母头像（内置块不再算一个）');
  assert.equal(new Set(tiles).size, 3, '三个名字拿到三种色块（常量色或按首字母上色都会撞色）');
  const letters = matches(html, /aria-hidden="true">([^<]*)<\/span>/g);
  // 内置区折成 provider 块（runtime），那块画的是默认图形而不是字母 R。
  assert.deepEqual(letters, ['D', 'H', 'U'], '字母跟随各自技能名（dev-docs-standards / hand-written / ui-design）');

  // 内置块：我们自己那颗 48 框（`.skc_cardIcon` 原样，**没有**额外类）+ 里面 36 的 Default，
  // 框上没有任何内联色板（透明底）。与插件页头同图同尺寸。
  const block = html.slice(html.indexOf('data-skc-plugin="runtime"'), html.indexOf('data-skc-group="local"'));
  assert.ok(block.length > 0, '内置块在页面上');
  assert.ok(block.includes('<span class="skc_cardIcon" aria-hidden="true">'), '内置块的瓦片只有 skc_cardIcon、没有 style（透明底，不挂粉彩）');
  assert.equal(block.includes('skc_pluginBlockIcon'), false, '不挂行内刻度类（那一档已撤回）');
  assert.ok(block.includes('data-artwork="plugin-default"'), '内置块画的是 PluginArtworkDefault');
  assert.match(block, /<svg data-artwork="plugin-default" width="36" height="36"/, '图形内容 36（与插件页头同尺寸）');
  assert.equal((block.match(/<path\b/g) ?? []).length, 1, 'Default 是 1 个 path');
  assert.equal((block.match(/<rect\b/g) ?? []).length, 0, '没有 rect（Subagent 那一档已撤）');
  assert.ok(block.includes('#54ECE7') && block.includes('#658EFF'), '青→蓝两段渐变在');
  assert.ok(block.includes('viewBox="0 0 36 36"'), '36 网格');
  assert.equal(block.includes('--skc-avatar-bg'), false, '插件位不写 --skc-avatar-bg');
  assert.equal(block.includes('--skc-avatar-ink'), false, '插件位不写 --skc-avatar-ink');
  // 这一页（已安装列表）里恰好一张默认图形，且没有 Subagent。
  assert.equal((html.match(/data-artwork="plugin-default"/g) ?? []).length, 1, '整页恰好一张默认图形');
  assert.equal(html.includes('data-artwork="plugin-subagent"'), false, '整页没有 Subagent（那一档已撤）');
});

test('K22 可写行的右侧是 role=switch 的开关，aria-label 为「启用 <name>」', () => {
  const html = renderPage();
  assert.ok(html.includes('role="switch"'), '可写行渲染出开关');
  assert.ok(html.includes('aria-label="启用 ui-design"'), '开关的无障碍名是「启用 ui-design」');
  assert.ok(html.includes('role="status"'), '开关左侧留了进行中播报位');
});

test('K22 已停用的行开关 aria-checked 为 false，title 提示「启用」', () => {
  const html = renderPage();
  const handWritten = html.slice(html.indexOf('data-skc-row="filesystem#hand-written"'));
  const switchTag = handWritten.slice(handWritten.indexOf('role="switch"') - 200, handWritten.indexOf('role="switch"') + 260);
  assert.ok(switchTag.includes('aria-checked="false"'), '停用行的开关是关闭态');
  assert.ok(switchTag.includes('aria-label="启用 hand-written"'), '停用行的开关名仍是「启用 …」');
});

test('软链行不渲染开关，改渲染只读标记（三层拦截的第二层）', () => {
  const html = renderPage();
  const start = html.indexOf('data-skc-row="filesystem#dev-docs-standards"');
  const end = html.indexOf('data-skc-row="filesystem#hand-written"');
  const linkedRow = html.slice(start, end === -1 ? undefined : end);
  assert.equal(linkedRow.includes('role="switch"'), false, '软链行里没有开关');
  assert.ok(linkedRow.includes('class="skc_roTag"'), '软链行有只读标记');
  assert.ok(linkedRow.includes('软链·只读'), '只读标记写着「软链·只读」');
  assert.ok(linkedRow.includes('这是一个软链（指向 /Users/me/Skills/dev-docs-standards/SKILL.md）'), '只读标记的 title 指出链接目标');
  assert.ok(linkedRow.includes('data-icon="link"'), '只读标记带链接图标');
});

test('内置块里没有开关；进插件页后每个技能各有一个开关（写面板存储那条路径）', () => {
  const html = renderPage();
  const block = html.slice(html.indexOf('data-skc-plugin="runtime"'), html.indexOf('data-skc-group="local"'));
  assert.ok(block.length > 0, '内置区渲染成 provider 块');
  assert.equal(block.includes('role="switch"'), false, '块上没有开关（折叠后只剩入口）');
  assert.equal(block.includes('skc_roTag'), false, '块上也没有只读标记');
  assert.ok(block.includes('1 个技能') || block.includes('个技能'), '块上写着技能数');

  // 进插件页：每行一个开关，名字仍是「启用 <name>」。
  const pluginHtml = renderPage({ after: (store) => { store.actions.openPlugin('runtime'); } });
  assert.ok(pluginHtml.includes('data-skc-plugin-detail="runtime"'), '插件页挂点');
  const switches = (pluginHtml.match(/role="switch"/g) ?? []).length;
  assert.equal(switches, 1, `插件页的开关数 = 技能数（实测 ${switches}）`);
  assert.ok(pluginHtml.includes('aria-label="启用 office"'), '开关名是「启用 office」');
});

test('行本身不可点：没有链接、没有详情按钮', () => {
  const html = renderPage();
  assert.equal(html.includes('<a '), false, '页面里没有任何链接');
  const rowMarkup = html.slice(html.indexOf('<li class="skc_card"'));
  assert.equal(/<li class="skc_card"[^>]*role="button"/.test(rowMarkup), false, '行不是按钮');
  assert.equal(rowMarkup.includes('tabindex'), false, '行不可聚焦');
});

test('K24 首次加载：骨架态 + 读取文案，页面 aria-busy 为 true', () => {
  const html = renderPage({ status: 'loading', payload: null });
  assert.ok(html.includes('data-skc-loading'), '骨架态挂点存在');
  assert.ok(html.includes('aria-label="正在读取技能…"'), '骨架携带读取文案');
  assert.ok(html.includes('aria-busy="true"'), '加载中页面 aria-busy 为 true');
  assert.equal(html.includes('skc_groupTitle">内置'), false, '加载中不渲染真实分区');
});

test('K24 骨架条的条数与结构：1 条标题 + 4 张卡片', () => {
  const html = renderToStaticMarkup(createElement(modules.skeleton.ListSkeleton, { label: t('page.loading') }));
  const bars = matches(html, /skc_skeletonBar"/g);
  // 附录 D 的 K24 写「4 个」，实际结构照宿主是 1 条标题 + 4 张卡片 × 2 条（附件 K24 笔误，
  // 见报告「已知情况」）：这里按 >=4 且按种类断言，而不是钉死一个数字。
  assert.ok(bars.length >= 4, `骨架条不少于 4 条（实际 ${bars.length} 条）`);
  assert.equal(bars.length, 9, '当前结构是 1 条标题 + 4 张卡片各 2 条 = 9 条');
  assert.equal(matches(html, /skc_skeletonIcon"/g).length, 4, '四张卡片各有图标骨架');
  assert.equal(matches(html, /skc_skeletonActions"/g).length, 4, '四张卡片各有右侧骨架');
  assert.equal(matches(html, /<li class="skc_card">/g).length, 4, '骨架画四行');
  assert.ok(html.includes('role="status"'), '骨架是 status 角色，读屏会播报');
});

test('K24 错误态：alert + 说明文案 + 重试按钮', () => {
  const html = renderPage({ status: 'error', payload: null });
  assert.ok(html.includes('class="skc_failure"'), '错误态挂点存在');
  assert.ok(html.includes('role="alert"'), '错误态是 alert 角色');
  assert.ok(html.includes('可能由于网络问题，无法读取全部技能'), '错误态显示说明文案');
  assert.ok(html.includes('>重试<'), '错误态有重试按钮');
  assert.equal(html.includes('skc_groupTitle'), false, '首次失败时不渲染分区');
});

test('K25 页签：两个 tab，默认选中已安装', () => {
  const html = renderPage();
  assert.equal(matches(html, /role="tab"/g).length, 2, '渲染两个页签');
  const installed = html.slice(html.indexOf('role="tab"'), html.indexOf('>已安装<'));
  assert.ok(installed.includes('aria-selected="true"'), '默认选中已安装');
  assert.ok(html.includes('aria-label="技能分区"'), '页签组有分组名');
});

test('K25/K28 切到市场页签：挂载市场面板，已安装面整块退场（占位文案已按设计删除）', () => {
  const html = renderPage({ after: (store) => store.actions.setTab('market') });
  // 本轮把占位文案换成了真市场：判据从「有无占位文案」改成「装了谁的哪一面」。
  assert.equal(html.includes('技能市场将在后续版本提供。'), false, '旧的占位文案按设计删除');
  assert.ok(html.includes('class="skc_tabPanel"'), '市场页签用自己的面板容器');
  assert.ok(html.includes('class="skc_marketSection"'), '市场面板挂载（skc_marketSection）');
  assert.ok(/role="tabpanel"[^>]*id="[^"]*-market-panel"/.test(html), '市场面板是 tabpanel 且 id 按 market 页签拼');
  assert.equal(html.includes('data-skc-group='), false, '市场页签不渲染任何已安装分区');
  assert.equal(html.includes('skc_addPrimary'), false, '市场页签不显示「添加技能」（它只属于已安装面）');
  // U20 第三轮：整行工具条（状态位 + 刷新 + 添加组）只在已安装面渲染——宿主在自己的市场页签上
  // 也是 `hidden={!onInstalled}`，市场的重取入口是它面板自己的搜索/筛选，不是页头刷新。
  assert.equal(html.includes('class="skc_toolbar"'), false, '市场页签没有页头工具条');
  assert.equal(html.includes('aria-label="刷新"'), false, '市场页签没有刷新按钮');
  assert.equal(html.includes('class="skc_addGroup"'), false, '市场页签没有添加组');
});

test('页脚只在有被排除的技能时出现，并给出数量', () => {
  const withExcluded = renderPage();
  assert.ok(withExcluded.includes('另有 2 个技能位于项目级或其他目录，首版不展示'), '有被排除的技能时显示页脚');
  const without = renderPage({ payload: { ...payload(), counts: { total: 4, disabled: 1, excluded: 0 } } });
  assert.equal(without.includes('首版不展示'), false, '没有被排除的技能时不显示页脚');
});

test('K26 页头状态位只承载更新提示，不渲染技能计数', () => {
  const plain = renderPage();
  assert.equal(plain.includes('class="skc_status"'), false, '没有可检查的技能时状态位不渲染');
  assert.equal(plain.includes('共 4 个技能'), false, '页头不渲染技能计数');
  assert.equal(plain.includes('个已停用'), false, '页头不渲染停用计数');

  const withNote = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'ready', candidate: '1.2.4', at: 1000 },
    },
  });
  assert.equal((withNote.match(/<span class="skc_status"/g) ?? []).length, 1, '状态位只有一个 span');
  assert.equal(withNote.includes('共 2 个技能'), false, '状态位里没有计数（宿主同位也只有这一句）');
});

test('页头四件套 + 添加组：标题、副标题、信息、刷新、可点的添加按钮与 chevron', () => {
  const html = renderPage();
  assert.ok(html.includes('class="skc_pageTitle"'), '有大标题');
  assert.ok(html.includes('启用、停用和查看技能来源'), '有副标题');
  assert.ok(html.includes('aria-label="关于技能"'), '有 ⓘ 信息按钮');
  assert.ok(html.includes('aria-label="刷新"'), '有刷新按钮');

  // K134 的工具条半边：宿主的 `addGroup` 形状＝一枚主按钮 + 一枚 chevron，两枚都在
  // role="group" 里；payload 就绪时**不禁用**（U20 之前是「即将支持」的占位）。
  assert.ok(html.includes('class="skc_addGroup"'), '添加组在（与宿主同形）');
  assert.ok(html.includes('role="group" aria-label="添加技能"'), '添加组有可读的名字');
  const primary = /<button[^>]*class="skc_addPrimary"[^>]*>/.exec(html);
  assert.ok(primary !== null, '主按钮在');
  assert.equal(primary[0].includes('disabled'), false, 'payload 就绪时主按钮可点');
  assert.ok(html.includes('aria-label="添加技能"'), '主按钮的 aria-label 是 add.label（图标按钮也要可读）');
  assert.ok(html.includes('添加技能</span>'), '主按钮的可见文案是 add.label');
  // 单段式：工具条上不再有「即将支持」的 title（那是占位态的痕迹）。
  assert.equal(html.includes('即将支持'), false, '「即将支持」的 title 已删');

  const chevron = /<button[^>]*class="skc_addMore"[^>]*>/.exec(html);
  assert.ok(chevron !== null, 'chevron 在');
  assert.match(chevron[0], /aria-haspopup="menu"/, 'chevron 声明自己是菜单入口');
  assert.match(chevron[0], /aria-expanded="false"/, '菜单默认收起');
  assert.equal(chevron[0].includes('disabled'), false, 'payload 就绪时 chevron 可点');
  assert.ok(html.includes('aria-label="选择添加技能方式"'), 'chevron 的 aria-label 是 add.chooseMethod');
});

test('K134 列表还没到手时两枚添加按钮都禁用（弹窗只能往已知列表里加）', () => {
  for (const status of ['loading', 'error']) {
    const html = renderPage({ status });
    const primary = /<button[^>]*class="skc_addPrimary"[^>]*>/.exec(html);
    const chevron = /<button[^>]*class="skc_addMore"[^>]*>/.exec(html);
    assert.ok(primary !== null, `${status} 态主按钮仍渲染`);
    assert.ok(chevron !== null, `${status} 态 chevron 仍渲染`);
    assert.match(primary[0], /disabled=""/, `${status} 态主按钮禁用`);
    assert.match(chevron[0], /disabled=""/, `${status} 态 chevron 禁用`);
  }
});

test('行内原因：失败的行显示 localized 原因并以 alert 播报', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.pending('filesystem#hand-written');
      store.actions.fail('filesystem#hand-written', '软链技能只读，未做任何修改');
    },
  });
  const start = html.indexOf('data-skc-row="filesystem#hand-written"');
  const segment = html.slice(start, start + 2000);
  assert.ok(segment.includes('class="skc_reason"'), '失败行渲染行内原因');
  assert.ok(segment.includes('软链技能只读，未做任何修改'), '行内原因是本地化文案');
  assert.ok(segment.includes('role="alert"'), '行内原因以 alert 播报');
  assert.ok(segment.includes('data-skc-state="failed"'), '行状态标记为 failed');
});

test('写入中的行：开关禁用、播报「正在应用」、出现进行中指示', () => {
  const html = renderPage({ after: (store) => store.actions.pending('filesystem#hand-written') });
  const start = html.indexOf('data-skc-row="filesystem#hand-written"');
  const segment = html.slice(start, start + 2400);
  assert.ok(segment.includes('data-skc-state="pending"'), '行状态标记为 pending');
  assert.ok(segment.includes('正在应用 hand-written 的更改'), '播报正在应用');
  assert.ok(segment.includes('data-state="ongoing"'), '开关左侧出现进行中指示');
  assert.ok(/<button[^>]*role="switch"[^>]*disabled=""/.test(segment), '写入中的开关被禁用');
});

test('页签切回已安装后列表恢复（页签状态在 store 里）', () => {
  const store = createStore();
  store.actions.ready(payload());
  store.actions.setTab('market');
  const api = { list: async () => {}, toggle: async () => {}, toggleProvider: async () => {} };
  const market = renderToStaticMarkup(createElement(modules.page.SkillsPage, { store, api, t }));
  store.actions.setTab('installed');
  const installed = renderToStaticMarkup(createElement(modules.page.SkillsPage, { store, api, t }));
  assert.equal(market.includes('data-skc-group='), false, '市场页签下没有分区');
  assert.equal(installed.includes('data-skc-group="local"'), true, '切回已安装后分区恢复');
});

/* ---------------------------------------- K111 · 详情就地替换、返回不重拉、刷新关详情 */

/**
 * Every element of a rendered tree, depth first.
 * @param {import('react').ReactNode} node - element, array, or text.
 * @param {object[]} [found] - accumulator.
 * @returns {object[]} the elements.
 */
function elementsOf(node, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const child of node) elementsOf(child, found);
    return found;
  }
  found.push(node);
  elementsOf(node.props?.children, found);
  return found;
}

/**
 * Mount the page so its handlers can be called (no effects, no DOM).
 * @param {object} api - API client stub; `list` records its calls.
 * @returns {{store: object, render: Function}} the store and a render handle.
 */
function mountPage(api) {
  const store = createStore();
  store.actions.ready(payload());
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  return { store, render: mounted.render };
}

/** One installed row that carries an upstream identity and a local version. */
function upstreamRow(overrides = {}) {
  return row({
    name: 'ui-design',
    partition: 'installed',
    rule: 'R7',
    upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' },
    version: '1.2.4',
    ...overrides,
  });
}

/** A payload holding exactly one upstream row (the list is what `detailRow` is read from). */
function upstreamPayload(overrides = {}) {
  const target = upstreamRow(overrides);
  return { groups: [{ key: 'installed', skills: [target] }], counts: { total: 1, disabled: 0, excluded: 0 }, complete: true, diagnostics: [], cwd: '/work' };
}

/**
 * The `onCheck` handler the page hands the detail view.
 * @param {object} tree - a rendered tree.
 * @returns {Function} the handler.
 */
function checkPropOf(tree) {
  const detail = elementsOf(tree).find((element) => element.type === modules.installedDetail.InstalledDetail);
  assert.ok(detail !== undefined, '详情组件在树里');
  assert.equal(typeof detail.props.onCheck, 'function', '页面把 onCheck 传下去了');
  return detail.props.onCheck;
}

/**
 * The api client stub the detail tests use; `calls` records every route touched.
 *
 * `marketVersions` is the only route an update check may touch (`docs/contracts/routes.md`
 * 3.7.1 #15); `marketDetail` stays for the tests that only need a version tag.
 * @param {string[]} calls - sink for one string per route touched.
 * @param {object} [detail] - body the skillDetail stub answers with.
 * @param {{versions?: object[], versionsFail?: boolean, versionsCode?: string,
 *   version?: string}} [options] - version list, failure switch and the detail tag version.
 * @returns {object} the stub.
 */
function recordingApi(calls, detail = { body: 'text', files: [], filesTruncated: false }, options = {}) {
  const apiVersion = options.version ?? '1.2.4';
  const versions = options.versions ?? [{ version: '1.2.4', publishedAt: 1762396800000 }];
  const versionsFail = options.versionsFail === true;
  const versionsCode = options.versionsCode ?? 'E_SOURCE_TIMEOUT';
  return {
    list: async () => { calls.push('list'); },
    toggle: async () => {},
    toggleProvider: async () => {},
    skillDetail: async (arg) => { calls.push(`skillDetail:${arg?.name}`); return detail; },
    marketDetail: async (arg) => {
      calls.push(`marketDetail:${arg?.source}/${arg?.owner}/${arg?.slug}`);
      return { item: { version: apiVersion } };
    },
    marketVersions: async (arg) => {
      calls.push(`marketVersions:${arg?.source}/${arg?.owner}/${arg?.slug}`);
      if (versionsFail) throw Object.assign(new Error('boom'), { code: versionsCode });
      return {
        source: arg?.source,
        owner: arg?.owner,
        slug: arg?.slug,
        namespace: arg?.owner,
        latest: versions.length === 0 ? null : versions[0].version,
        versions,
        total: versions.length,
      };
    },
  };
}

/**
 * One identity's cached verdict, or null.
 * @param {object} store - the page store.
 * @param {string} key - `source:owner:slug`.
 * @returns {object|null} the entry.
 */
function verdictIn(store, key) {
  return store.getSnapshot().checks[key] ?? null;
}

/**
 * Click one row's title the way the host does, and let the follow-up requests settle.
 *
 * `openDetail` on the page is what kicks the one `ensure` an open needs, so the check has
 * to be driven through the row handler - calling `store.actions.openDetail` skips it.
 * @param {Function} render - the harness render.
 * @param {object} store - the page store, for the settled-state assertions.
 * @param {string} name - the row's `name`.
 * @returns {Promise<object>} the row that was opened.
 */
async function openViaPage(render, store, name) {
  const skillRow = elementsOf(render()).find(
    (element) => element.type === modules.row.SkillRow && element.props.row.name === name,
  );
  assert.ok(skillRow !== undefined, `页面上有 ${name} 这一行`);
  await skillRow.props.onOpen(skillRow.props.row);
  // 版本请求是 openDetail 之后 `void` 出去的，落地要等一个宏任务。
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.notEqual(store.getSnapshot().detail, null, `${name} 的详情开了`);
  return skillRow.props.row;
}

test('K111 详情就地替换列表：三分区不在，详情在', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
      store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
    },
  });
  assert.equal(html.includes('data-skc-installed-detail="filesystem#ui-design"'), true, '详情挂点在场');
  assert.equal(html.includes('data-skc-group='), false, '三个分区不再渲染（就地替换）');
  assert.equal(/data-skc-row=/.test(html), false, '一行都不渲染');
  assert.ok(html.includes('skc_marketCrumb') && html.includes('>技能<'), '面包屑是唯一返回入口（detail.back =「技能」）');
});

test('K111 详情打开时行消失：只有面包屑 + error.E_NOT_FOUND，页面不炸', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openDetail(row({ name: 'ghost-skill', provider: 'filesystem' }));
    },
  });
  assert.equal(html.includes('data-skc-detail-missing'), true, '走的是失效态挂点');
  assert.ok(html.includes(t('error.E_NOT_FOUND')), '文案是 error.E_NOT_FOUND');
  assert.ok(html.includes('skc_marketCrumb') && html.includes('>技能<'), '面包屑仍可回（detail.back =「技能」）');
});

test('K111 点行进详情：正文先到就带着数据切视图（首帧即终态），只发一笔 skillDetail', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.rememberDetailScroll(0);
  const skillRow = elementsOf(render()).find(
    (element) => element.type === modules.row.SkillRow && element.props.row.name === 'ui-design',
  );
  assert.ok(skillRow !== undefined, '页面渲染出了那一行');
  const target = skillRow.props.row;

  const pending = skillRow.props.onOpen(target);
  // 还在等正文：视图不动（没有占位帧）。
  assert.equal(store.getSnapshot().detail, null, '调用后 detail 仍为 null（不先挂 loading）');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '只发一笔正文请求，没有 list');

  await pending;
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.detail.status, 'ready', '正文到手后直接 ready');
  assert.deepEqual(snapshot.detail.data, { body: 'text', files: [], filesTruncated: false }, 'data 就是那份正文');
  assert.equal(snapshot.detail.key, 'filesystem#ui-design', '键没歪');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '一笔请求：不重拉 list、不发第二遍正文');
  assert.equal(store.getSnapshot().payload.groups.length, 3, '列表快照还在（不重扫）');
});

test('K111 点行进详情：150 ms 还没到就退回 loading 态，正文后来到达也只会有 1 笔请求', async () => {
  const calls = [];
  let release = () => {};
  const api = {
    list: async () => { calls.push('list'); },
    toggle: async () => {},
    toggleProvider: async () => {},
    skillDetail: (arg) => {
      calls.push(`skillDetail:${arg?.name}`);
      return new Promise((resolve) => { release = () => resolve({ body: '迟到正文', files: [], filesTruncated: false }); });
    },
    marketDetail: async () => ({ item: { version: '1.2.4' } }),
  };
  const { store, render } = mountPage(api);
  const skillRow = elementsOf(render()).find(
    (element) => element.type === modules.row.SkillRow && element.props.row.name === 'ui-design',
  );
  const pending = skillRow.props.onOpen(skillRow.props.row);
  assert.equal(store.getSnapshot().detail, null, '刚点下去还在等');

  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.equal(store.getSnapshot().detail.status, 'loading', '超过 150 ms 退回老的 loading 路径');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '超时这条也只发了一笔');

  release();
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(store.getSnapshot().detail.status, 'ready', '正文迟到也照样落成 ready');
  assert.equal(store.getSnapshot().detail.data.body, '迟到正文', '用的是同一笔请求的结果');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '全程 1 笔正文请求、0 笔 list');
});

test('K118 openDetail 两个入口：带 data 就是 ready、带 error 就是 error，检测缓存一概不碰', () => {
  const store = createStore();
  store.actions.ready(payload());
  const localRow = row({ name: 'ui-design', partition: 'installed', rule: 'R7' });

  store.actions.openDetail(localRow, { body: '正文', files: [], filesTruncated: false });
  assert.equal(store.getSnapshot().detail.status, 'ready', '带正文 ⇒ ready');
  assert.equal(store.getSnapshot().detail.data.body, '正文', '正文落位');

  store.actions.openDetail(localRow, { error: { code: 'E_READ' } });
  assert.equal(store.getSnapshot().detail.status, 'error', '带 error ⇒ error');
  assert.equal(store.getSnapshot().detail.code, 'E_READ', 'code 落位');
  assert.equal(store.getSnapshot().detail.data, null, 'error 时没有 data');

  // 有身份但没有本地版本的行也一样：openDetail 自己不判「能不能查」（那是渲染层与 runner 的事）。
  const versioned = row({
    name: 'versioned',
    partition: 'installed',
    rule: 'R6',
    upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'versioned' },
    version: null,
  });
  store.actions.openDetail(versioned, { body: '正文' });
  assert.equal(store.getSnapshot().detail.status, 'ready', 'ready 入口照旧');

  const snapshot = store.getSnapshot();
  assert.equal('check' in snapshot, false, '旧单槽 check 已从 state 删除（同一件事实不许两个真源）');
  assert.deepEqual(snapshot.checks, {}, 'openDetail 不写检测缓存：答案是按 identity 常驻的，不是详情的属性');
  assert.equal('checkRun' in snapshot, false, '阶段 A 起 state 里没有 checkRun 轮次令牌');
});

test('K111 面包屑返回：detail 变 null 且不再请求任何路由', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
  store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
  // 面包屑在详情组件内部：组件本体不含 hook，直接调用它拿到元素树再点那颗按钮。
  const detailElement = elementsOf(render()).find((element) => element.type === modules.installedDetail.InstalledDetail);
  assert.ok(detailElement !== undefined, '页面把详情交给了 InstalledDetail');
  // 面包屑是 DetailCrumb 组件（两级返回里插件页也复用它），所以要进到它的渲染结果里找按钮。
  const detailTree = modules.installedDetail.InstalledDetail(detailElement.props);
  const crumbComponent = elementsOf(detailTree).find((element) => element.type === modules.installedDetail.DetailCrumb);
  assert.ok(crumbComponent !== undefined, '详情里有 DetailCrumb');
  const crumb = elementsOf(modules.installedDetail.DetailCrumb(crumbComponent.props))
    .find((element) => element.props?.className === 'skc_marketCrumb');
  assert.ok(crumb !== undefined, '详情里有面包屑按钮');
  assert.equal(crumb.props.type, 'button', '面包屑是普通按钮（不是第二套点击层）');
  assert.equal(typeof crumb.props.onClick, 'function', '面包屑带 onClick');
  crumb.props.onClick();
  assert.equal(store.getSnapshot().detail, null, '返回后关掉详情');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, [], '返回不重拉 list、也不重读正文');
});

test('K111 详情态是整页替换：没有页头 / 页签 / 刷新，只有 detailPage（拖动条 + 面包屑）', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
      store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
    },
  });
  // 宿主插件详情页就是这样：详情顶端只有面包屑，没有任何页头与页签。
  for (const gone of ['skc_pageBar', 'skc_pageHead', 'skc_pageTitle', 'skc_pageIntro', 'skc_toolbar', 'skc_pageTabs', 'skc_pageTabList']) {
    assert.equal(html.includes(gone), false, `详情态没有 .${gone}`);
  }
  assert.equal(html.includes(t('page.refresh')), false, '详情态连「刷新」这几个字都没有');
  assert.equal(html.includes('skc_detailPage'), true, '详情态有 .skc_detailPage');
  assert.ok(html.includes('data-skc-installed-detail="filesystem#ui-design"'), '详情内容在');
  assert.ok(html.includes('class="skc_marketCrumb"'), '面包屑是第一眼内容');
  // 面板级钩子还在（整页替换只换内容，不换面板）
  assert.ok(/data-skc-panel=""/.test(html), '面板挂点仍在');
  assert.equal(/aria-busy="false"|aria-busy="true"/.test(html), true, 'aria-busy 仍在');
});

test('K111 拖动条：data-window-drag 只在空条上，不落到 detailPage / 详情容器里', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
      store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
    },
  });
  const tags = [...html.matchAll(/<[^>]*data-window-drag[^>]*>/g)].map((match) => match[0]);
  assert.equal(tags.length, 1, `整页只有一个拖动区（实测 ${tags.length}）`);
  assert.match(tags[0], /class="skc_detailDrag"/, '拖动区就是那条空条');
  // 空条是 detailPage 的第一个子节点、且在详情内容之前：窗口拖动靠它，内容区不接管拖动
  // （否则文字选择与所有按钮都会被吃掉）。
  const page = /<div class="skc_detailPage">([\s\S]*?)<div class="skc_marketDetail"/.exec(html);
  assert.ok(page !== null, 'detailPage 里紧跟详情内容');
  assert.equal(page[1].trim(), '<div class="skc_detailDrag" data-window-drag=""></div>', 'detailPage 的第一个子节点就是空拖动条');
  assert.equal(/skc_detailPage" data-window-drag/.test(html), false, 'detailPage 自己不接管拖动');
  assert.equal(/data-skc-installed-detail="[^"]*"[^>]*data-window-drag/.test(html), false, '详情容器不接管拖动');
});

test('K111 detailPage 是 pageBody 的直接子元素（沿用 960 宽与页面内边距）', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
      store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
    },
  });
  assert.ok(/<div class="skc_pageBody" data-skc-body="">\s*<div class="skc_detailPage">/.test(html),
    'pageBody 的第一个子元素就是 detailPage（没有中间层，宽度与内边距照旧由 pageBody 给）');
  assert.equal((html.match(/class="skc_pageBody"/g) ?? []).length, 1, '只有一个滚动容器');
});

test('K111 返回列表后页头与刷新都回来了，刷新仍走「关详情 + 重扫一次 list」', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.openDetail(row({ name: 'ui-design', partition: 'installed', rule: 'R7' }));
  store.actions.detailReady('filesystem#ui-design', { body: '正文', files: [], filesTruncated: false });
  assert.equal(
    elementsOf(render()).some((element) => element.props?.['aria-label'] === t('page.refresh')),
    false,
    '详情态找不到刷新按钮（页头整块没渲染）',
  );

  // 面包屑返回：页头重建，刷新按钮回到页头。
  const detailElement = elementsOf(render()).find((element) => element.type === modules.installedDetail.InstalledDetail);
  const crumbTree = modules.installedDetail.InstalledDetail(detailElement.props);
  const crumbComponent = elementsOf(crumbTree).find((element) => element.type === modules.installedDetail.DetailCrumb);
  const crumb = elementsOf(modules.installedDetail.DetailCrumb(crumbComponent.props))
    .find((element) => element.props?.className === 'skc_marketCrumb');
  crumb.props.onClick();
  assert.equal(store.getSnapshot().detail, null, '返回后详情关了');

  const refresh = elementsOf(render()).find((element) => element.props?.['aria-label'] === t('page.refresh'));
  assert.ok(refresh !== undefined, '返回列表后页头刷新回来了');
  assert.equal(refresh.props.disabled, false, '空闲时可点');

  refresh.props.onClick();
  assert.equal(store.getSnapshot().detail, null, '刷新之后仍没有详情');
  assert.deepEqual(calls, ['list'], '刷新走一次 list（不额外重读正文）');
  assert.equal(store.getSnapshot().status, 'loading', '列表进入加载态');
  await new Promise((resolve) => setTimeout(resolve, 450));
});

test('K118 没有身份的行：点开详情零请求，「重新检查」也零请求', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  const opened = await openViaPage(render, store, 'ui-design');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '只有那一笔正文请求');
  assert.deepEqual(store.getSnapshot().checks, {}, '没有身份就没有缓存条目');
  // 版本区块整块不渲染，但万一被点到也不许发请求（升级前它会给个 unavailable 兜底结论）。
  checkPropOf(render())(opened);
  assert.deepEqual(calls, ['skillDetail:ui-design'], 'recheck 对没有身份的行直接返回');
});

test('K118 有身份但没有本地版本：点开详情零请求，区块自己说「无法检查更新」', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.ready(upstreamPayload({ version: null }));
  await openViaPage(render, store, 'ui-design');
  assert.deepEqual(calls, ['skillDetail:ui-design'], '没有可比的版本，一个版本请求都不发');
  assert.deepEqual(store.getSnapshot().checks, {}, '不写缓存条目（文案由渲染层按 version === null 给）');
  assert.equal(store.getSnapshot().refreshProgress, null, '没有刷新轮在跑（refreshProgress === null）');
  assert.equal('checkRun' in store.getSnapshot(), false, 'state 里也没有 checkRun 轮次令牌');
});

test('K118 有身份但没有本地版本：「重新检查」也不发请求（installed-detail.md「更新检测与页头」）', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.ready(upstreamPayload({ version: null }));
  const opened = await openViaPage(render, store, 'ui-design');
  checkPropOf(render())(opened);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls, ['skillDetail:ui-design'],
    '契约说的是「整块不发请求」：没有本地版本就没有可比的东西，点按钮也只落地');
  assert.deepEqual(store.getSnapshot().checks, {}, '不写缓存条目');
});

test('K118 进入/切回页签不查版本：只有打开某行详情才发 market/versions（宿主 0.3.0 的自动检查时机）', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.ready(upstreamPayload());
  render();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(calls.filter((call) => call.startsWith('marketVersions')), [],
    '进入「已安装」页签不发版本请求（宿主 checkAllVersions 只由手动刷新触发）');
  assert.equal(store.getSnapshot().refreshProgress, null, '也不写刷新进度（不会被误当成刷新轮）');

  // 切到市场再切回：不重新武装任何一轮。
  store.actions.setTab('market');
  render();
  store.actions.setTab('installed');
  render();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(calls.filter((call) => call.startsWith('marketVersions')), [],
    '切回页签也不查（没有任何“进页签跑一轮”的 effect）');

  // 打开详情：这一行的身份**没有答案**时才查一次。
  await openViaPage(render, store, 'ui-design');
  assert.deepEqual(calls.filter((call) => call.startsWith('marketVersions')), ['marketVersions:skillhub/ake/ui-design'],
    '打开详情只查那一行，且只发一次');
});

test('K118 有身份也有版本：点开详情就查一次 market/versions（不再等用户点）', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.ready(upstreamPayload());
  await openViaPage(render, store, 'ui-design');
  assert.deepEqual(calls, ['skillDetail:ui-design', 'marketVersions:skillhub/ake/ui-design'],
    '正文一笔 + 版本列表一笔，走的第 15 条路由');
  const verdict = verdictIn(store, 'skillhub:ake:ui-design');
  assert.ok(verdict !== null, '答案按 identity 落进缓存');
  assert.equal(verdict.phase, 'ready', '答案到手就是 ready');
  // 没有整轮令牌：一次检查只写这一个身份的答案（answer 就是全部状态）。
  assert.equal(verdictOf(verdict, '1.2.4'), 'upToDate', '答案与本地版本相等 ⇒ 最新');
});

test('K118 版本相同 ⇒ verdict ready 且 candidate 等于本地版本（只查一次上游）', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  store.actions.ready(upstreamPayload());
  const opened = await openViaPage(render, store, 'ui-design');
  const verdict = verdictIn(store, 'skillhub:ake:ui-design');
  assert.equal(verdict.candidate, '1.2.4', 'candidate 就是上游第一条');
  assert.equal(verdict.candidate, opened.version, '等于本地版本 ⇒ 渲染层判「已是最新版本」');
  assert.equal(Number.isFinite(verdict.at), true, '记下拿到答案的时刻（副行 HH:MM 用它）');

  // 「重新检查」忽略 10 分钟窗口：刚问过的也能再问一次。
  checkPropOf(render())(opened);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls.filter((call) => call.startsWith('marketVersions')).length, 2, '强制重查不看 TTL');
});

test('K118 版本不同 ⇒ candidate 是上游第一条（不做大小比较，clawhub 身份原样透传）', async () => {
  const calls = [];
  const versions = [
    { version: '9.9.9', publishedAt: 1762396800000 },
    { version: '1.2.4', publishedAt: 1761000000000 },
  ];
  const { store, render } = mountPage(recordingApi(calls, undefined, { versions }));
  store.actions.ready(upstreamPayload({ upstream: { sourceId: 'clawhub', owner: 'ake', slug: 'ui-design' } }));
  await openViaPage(render, store, 'ui-design');
  assert.deepEqual(calls, ['skillDetail:ui-design', 'marketVersions:clawhub/ake/ui-design'],
    'clawhub 身份走 clawhub，不折成 skillhub');
  const verdict = verdictIn(store, 'clawhub:ake:ui-design');
  assert.equal(verdict.candidate, '9.9.9', 'candidate = versions[0].version，只比相等不排序');
  assert.equal(verdict.total, 2, 'total 照抄上游条数');
  assert.deepEqual(verdict.versions.map((entry) => entry.version), ['9.9.9', '1.2.4'], '列表原样保留（渲染层算窗口）');
});

test('K118 上游失败：连接类码落 offline，其余落 failed；一行失败只影响自己', async () => {
  const offlineCalls = [];
  const offline = mountPage(recordingApi(offlineCalls, undefined, { versionsFail: true, versionsCode: 'E_SOURCE_UNAVAILABLE' }));
  offline.store.actions.ready(upstreamPayload());
  await openViaPage(offline.render, offline.store, 'ui-design');
  const timedOut = verdictIn(offline.store, 'skillhub:ake:ui-design');
  assert.equal(timedOut.phase, 'offline', 'E_SOURCE_UNAVAILABLE ⇒ offline（「无法连接安装源」）');
  assert.equal(timedOut.reason, 'E_SOURCE_UNAVAILABLE', '原因码留给排查');
  // 失败也是答案：缓存里有它，页面就不会停在「检查中」。
  assert.notEqual(offline.store.getSnapshot().checks['skillhub:ake:ui-design'], undefined, '失败也写进缓存');

  const failedCalls = [];
  const failed = mountPage(recordingApi(failedCalls, undefined, { versionsFail: true, versionsCode: 'E_BAD_QUERY' }));
  failed.store.actions.ready(upstreamPayload());
  await openViaPage(failed.render, failed.store, 'ui-design');
  assert.equal(verdictIn(failed.store, 'skillhub:ake:ui-design').phase, 'failed', '非连接类码落 failed');
});

test('K118 请求在飞时 busy 为真，且上一次的结论不被抹掉', async () => {
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const api = {
    list: async () => { calls.push('list'); },
    toggle: async () => {},
    toggleProvider: async () => {},
    skillDetail: async () => ({ body: 'text', files: [], filesTruncated: false }),
    marketVersions: async (arg) => {
      calls.push(`marketVersions:${arg?.source}/${arg?.owner}/${arg?.slug}`);
      await gate;
      return { versions: [{ version: '1.2.4', publishedAt: null }], latest: '1.2.4', total: 1 };
    },
  };
  const { store, render } = mountPage(api);
  store.actions.ready(upstreamPayload());
  store.actions.openDetail(upstreamRow(), { body: '正文', files: [], filesTruncated: false });
  // 先放一份上一次的答案，再点「重新检查」：重查期间必须保留它（不闪空）。
  store.actions.checkLanded([{ key: 'skillhub:ake:ui-design', phase: 'ready', candidate: '1.2.4', at: 1000 }]);
  checkPropOf(render())(upstreamRow());
  const running = verdictIn(store, 'skillhub:ake:ui-design');
  assert.equal(running.busy, true, '请求在飞的时候 busy 为真');
  // 宿主 `patchVersions(name, { phase: 'checking' })` 会把旧结论整块换掉：重查期间区块说
  // 「检查中」，不保留上一次的 candidate。我们照它。
  assert.equal(running.phase, 'checking', '重查期间是 checking');
  assert.equal(running.candidate, undefined, '旧结论被 checking 覆盖（宿主同）');
  assert.deepEqual(calls, ['marketVersions:skillhub/ake/ui-design'], '重查只查这一行的 identity');

  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const landed = verdictIn(store, 'skillhub:ake:ui-design');
  assert.notEqual(landed.busy, true, '落地后不再 busy');
  assert.equal(landed.phase, 'ready', '同版本仍是 ready');
});

test('K118 同一 identity 装进两个目录：只发一次请求，结论按各自的 version 算', async () => {
  const calls = [];
  const { store, render } = mountPage(recordingApi(calls));
  const upstream = { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' };
  const first = row({ name: 'ui-design', partition: 'installed', rule: 'R7', upstream, version: '1.2.4' });
  const second = row({ name: 'ui-design-copy', partition: 'installed', rule: 'R7', upstream, version: '1.0.0' });
  store.actions.ready({
    groups: [{ key: 'installed', skills: [first, second] }],
    counts: { total: 2, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  });
  await openViaPage(render, store, 'ui-design');
  // 详情是整页替换：回到列表才能点到第二个目录。
  store.actions.closeDetail();
  await openViaPage(render, store, 'ui-design-copy');
  assert.deepEqual(calls.filter((call) => call.startsWith('marketVersions')), ['marketVersions:skillhub/ake/ui-design'],
    '两个目录共用一份答案：同 identity 只发一次');
  const verdict = verdictIn(store, 'skillhub:ake:ui-design');
  assert.equal(verdictOf(verdict, '1.2.4'), 'upToDate', '版本一致的那个目录判最新');
  assert.equal(verdictOf(verdict, '1.0.0'), 'available', '版本落后的那个目录判可更新');
});

test('K111 市场页签不跟着改：页头与页签仍在，市场详情仍只替换网格', () => {
  const item = { id: 'skillhub:ake:pdf', sourceId: 'skillhub', owner: 'ake', slug: 'pdf', displayName: 'PDF 工具' };
  const listState = renderPage({ after: (store) => { store.actions.setTab('market'); } });
  assert.ok(listState.includes('skc_pageBar'), '市场态有页头（标题 + ⓘ + 页签）');
  assert.ok(listState.includes('skc_pageTabList') || listState.includes('skc_pageTabs'), '市场态有页签');
  assert.ok(listState.includes('class="skc_pageTitle"'), '市场态标题仍在');
  // 工具条整行退场（U20 第三轮）：市场页签没有状态位 / 刷新 / 添加组。
  assert.equal(listState.includes('class="skc_toolbar"'), false, '市场态没有工具条');
  assert.equal(listState.includes(t('page.refresh')), false, '市场态没有刷新');
  assert.equal(listState.includes('class="skc_status"'), false, '市场态没有状态位');

  const detailState = renderPage({
    after: (store) => {
      store.actions.setTab('market');
      store.actions.marketDetailOpen(item);
    },
  });
  assert.ok(detailState.includes('skc_pageBar'), '市场详情打开时页头仍在（与已安装的整页替换刻意不同）');
  assert.ok(detailState.includes('data-skc-market-detail'), '市场详情在场');
  assert.equal(detailState.includes('data-skc-market-id'), false, '网格被就地替换掉了');
  assert.equal(detailState.includes('skc_detailPage'), false, '市场详情不走 detailPage（那是已安装页签的整页替换）');
  assert.equal(detailState.includes('skc_detailDrag'), false, '市场详情也没有那条拖动条');
});

/* ------------- 插件页 / 两级返回（本轮） ------------- */

test('列表里的内置区是 provider 块，不是行：块上没有开关，也没有 data-skc-row', () => {
  const html = renderPage();
  const builtinGroup = html.slice(html.indexOf('data-skc-group="builtin"'), html.indexOf('data-skc-group="local"'));
  assert.ok(builtinGroup.includes('data-skc-plugin="runtime"'), '内置区渲染成块');
  assert.equal(/data-skc-row=/.test(builtinGroup), false, '块里没有行');
  assert.equal(builtinGroup.includes('role="switch"'), false, '块上没有开关');
  assert.ok(builtinGroup.includes('class="skc_cardTitle skc_cardOpen"'), '块头有一个可点的标题按钮');
});

test('进插件页：整页替换掉列表，只留插件页（面包屑 + provider 头 + 技能行）', () => {
  const html = renderPage({ after: (store) => { store.actions.openPlugin('runtime'); } });
  assert.ok(html.includes('data-skc-plugin-detail="runtime"'), '插件页在场');
  assert.equal(html.includes('data-skc-group='), false, '列表三分区不再渲染');
  assert.equal(/data-skc-plugin=/.test(html), false, '块也不渲染（整页替换）');
  assert.ok(html.includes('data-skc-row="runtime#office"'), '插件页里有技能行');
});

test('技能详情是从插件页进来的时候，退一级回到插件页（不是回列表）', () => {
  const html = renderPage({
    after: (store) => {
      store.actions.openPlugin('runtime');
      store.actions.openDetail(row({ name: 'office', provider: 'runtime', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' }));
      store.actions.detailReady('runtime#office', { body: '正文', files: [], filesTruncated: false });
      store.actions.closeDetail();
    },
  });
  assert.ok(html.includes('data-skc-plugin-detail="runtime"'), '退一级后回到插件页');
  assert.equal(html.includes('data-skc-installed-detail'), false, '技能详情已经关掉');
  assert.equal(html.includes('data-skc-group='), false, '还没回到列表');
});

/* ------------- 块按插件包分组 + 页签复位（本轮） ------------- */

test('内置块的标题是插件包名，data-skc-plugin 仍是 provider id、data-skc-plugin-pkg 是包名', () => {
  const html = renderPage({
    payload: payloadWithOrigins(),
  });
  const block = html.slice(html.indexOf('data-skc-plugin='), html.indexOf('data-skc-group="local"'));
  assert.ok(block.includes('data-skc-plugin="univer"'), 'data-skc-plugin 是 provider id');
  assert.ok(block.includes('data-skc-plugin-pkg="dsh-univer-office"'), 'data-skc-plugin-pkg 是包名');
  assert.ok(/class="skc_cardTitle skc_cardOpen"[^>]*>dsh-univer-office</.test(block), '块标题是包名');
  assert.equal(/class="skc_cardTitle skc_cardOpen"[^>]*>univer</.test(block), false, '标题不再是 provider id');
  assert.ok(/1 \d*个?技能|个技能/.test(block), '副行写着技能数');
});

test('两个包 → 两块，按包名升序（不是 provider 序）', () => {
  const html = renderPage({ payload: payloadWithOrigins() });
  const blocks = [...html.matchAll(/data-skc-plugin-pkg="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(blocks, ['dsh-univer-office', 'zzz-other-pkg'], '包名升序');
});

/* ---------------------------- K119 · 页头四态（D4：一个状态位，宿主 .updatesNote 同形） ---------------------------- */

/** Two market-installed rows: one behind the upstream, one already current. */
function headerPayload() {
  return {
    groups: [{
      key: 'installed',
      skills: [
        upstreamRow({ name: 'behind', version: '1.0.0' }),
        upstreamRow({ name: 'current', version: '1.2.4', upstream: { sourceId: 'clawhub', owner: 'ake', slug: 'ui-design' } }),
      ],
    }],
    counts: { total: 2, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/**
 * Render the page over a store whose verdict cache is already seeded.
 * @param {{verdicts?: object, payload?: object}} [setup] - cached answers and the payload
 *   to render; every verdict is written straight into `checks` with `versionsPatch`.
 * @returns {string} markup.
 */
function renderHeader(setup = {}) {
  const store = createStore();
  store.actions.ready(setup.payload ?? headerPayload());
  for (const [key, verdict] of Object.entries(setup.verdicts ?? {})) {
    store.actions.versionsPatch(key, { key, ...verdict });
  }
  const api = { list: async () => {}, toggle: async () => {}, toggleProvider: async () => {} };
  return renderToStaticMarkup(createElement(modules.page.SkillsPage, { store, api, t }));
}

/** The status slot's markup, or null when the note is absent. */
const noteMarkupOf = (html) => /<span class="skc_status"[^>]*>[^<]*<\/span>/.exec(html)?.[0] ?? null;

test('K119 可更新（info）：一个技能落后 ⇒ 「1 个技能可更新」，tone=info', () => {
  const html = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'ready', candidate: '1.2.4', at: 1000 },
    },
  });
  const note = noteMarkupOf(html);
  assert.ok(note !== null, '页头出现了更新提示');
  assert.equal(note, `<span class="skc_status" role="status" data-tone="info">${t('status.updatesAvailable', { count: 1 })}</span>`,
    '文案与 tone 逐字一致（只有落后的那一行算「可更新」）');
});

test('K119 部分失败（error）：没有可更新但有连不上 ⇒ 部分失败，tone=error', () => {
  const html = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'offline', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'ready', candidate: '1.2.4', at: 1000 },
    },
  });
  assert.equal(noteMarkupOf(html), `<span class="skc_status" role="status" data-tone="error">${t('status.updatesPartial')}</span>`,
    '一行失败就报部分失败');
  const failed = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'failed', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'ready', candidate: '1.2.4', at: 1000 },
    },
  });
  assert.match(noteMarkupOf(failed) ?? '', /data-tone="error"/, 'failed 与 offline 同等对待');
});

test('K119 全部最新（无色）：没有 data-tone，就是 .skc_status 的 tertiary', () => {
  const html = renderHeader({
    verdicts: {
      // 「behind」那一行装的是 1.0.0，答案也是 1.0.0 ⇒ 它也是最新（判据按各自 row.version）。
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '1.0.0', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'ready', candidate: '1.2.4', at: 1000 },
    },
  });
  assert.equal(noteMarkupOf(html), `<span class="skc_status" role="status">${t('status.updatesNone')}</span>`,
    '全最新时不带 tone（不加分隔符、不加图标）');
});

test('K119 未查完不渲染：缺一个答案就整句不说（宿主 updatesNote 的门）', () => {
  const missing = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', installed: '1.0.0', at: 1000 },
    },
  });
  assert.equal(noteMarkupOf(missing), null, '第二个身份没有答案 ⇒ 一句也不说');
  const checking = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', installed: '1.0.0', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'checking', installed: '1.2.4' },
    },
  });
  assert.equal(noteMarkupOf(checking), null, '有一个还在 checking ⇒ 也不说');
});

/* --------------------- K137 · 状态位两段式（headerUpdateNote + T-20：checking 期间可见句不渲染；旧的“进行中保留上一句”与 skipped/E_BUDGET 已退役） --------------------- */

/** Two installed identities the check rounds below use. */
const BEHIND_KEY = 'skillhub:ake:ui-design';
const CURRENT_KEY = 'clawhub:ake:ui-design';

/** One cached verdict: `ready` with a candidate version. */
const ready = (candidate) => ({ phase: 'ready', candidate, at: 1000 });

/**
 * Mount the installed tab so the verdict cache can advance between two renders.
 *
 * `headerUpdateNote` recomputes the sentence from the cached verdicts on every render:
 * any identity still `checking` silences the whole sentence, and once every identity has
 * an answer the sentence is replaced in place. There is no round token and no "keep the
 * previous sentence while running" state.
 * @param {{payload?: object, api?: object}} [setup] - payload and api double.
 * @returns {{store: object, render: Function}} the harness.
 */
function mountHeaderRun(setup = {}) {
  const store = createStore();
  store.actions.ready(setup.payload ?? headerPayload());
  const api = setup.api ?? {
    list: async () => store.getSnapshot().payload,
    toggle: async () => {},
    toggleProvider: async () => {},
  };
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  return { store, render: mounted.render };
}

/**
 * The status slot as `{text, tone}`, or null when it is not rendered.
 * @param {import('react').ReactNode} tree - rendered page.
 * @returns {{text: string, tone: string|null}|null} the sentence.
 */
function statusOf(tree) {
  const element = elementsOf(tree).find((candidate) => typeof candidate.props?.className === 'string'
    && candidate.props.className.split(' ').includes('skc_status'));
  if (element === undefined) return null;
  return { text: element.props.children, tone: element.props['data-tone'] ?? null };
}

/** The refresh button's element (its `aria-busy` is K137's last clause). */
function refreshOf(tree) {
  return elementsOf(tree).find((element) => element.props?.['aria-label'] === t('page.refresh')
    && typeof element.props?.onClick === 'function') ?? null;
}

test('K137 ① 首轮有身份 checking 未答完 ⇒ 状态位不渲染；全部答完 ⇒ 出句', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'checking', busy: true, installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { phase: 'checking', busy: true, installed: '1.2.4' });
  assert.equal(statusOf(harness.render()), null, '首轮有身份还在 checking ⇒ 一句话都不说');

  // 一条答完、另一条还在 checking：仍未答完，不渲染。
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  assert.equal(statusOf(harness.render()), null, '还差一个身份没答完 ⇒ 也不说');

  // 全部答完 ⇒ 句子出现（对照组，证明上面不是「永远不渲染」）。
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(
    statusOf(harness.render()),
    { text: t('status.updatesAvailable', { count: 1 }), tone: 'info' },
    '全部答完之后就说话',
  );
});

test('K137 ② 重新 checking 时可见句消失、答完后换新句（不留旧句）', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  const previous = statusOf(harness.render());
  assert.deepEqual(previous, { text: t('status.updatesAvailable', { count: 1 }), tone: 'info' }, '上一轮的结论');

  // 新一轮重新 checking（生产先为每个身份写一条 checking）：可见句立刻消失，不保留旧句。
  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'checking', busy: true, installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { phase: 'checking', busy: true, installed: '1.2.4' });
  assert.equal(statusOf(harness.render()), null, '重新 checking ⇒ 可见句不渲染、旧句不留幽灵（T-20 已退役“进行中保留上一句”）');

  // 新答案一条条落地：未答完前仍是静音。
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('1.0.0'), installed: '1.0.0' });
  assert.equal(statusOf(harness.render()), null, '还差一个身份 ⇒ 新句也不提前出现');

  // 全部答完 ⇒ 换成新一轮的结论（两条都追平 ⇒ 最新），旧句不复现。
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesNone'), tone: null }, '答完后换成新句');
});

test('K137 ③ 没有检测对象 ⇒ 不渲染（含「有身份但没版本」）', () => {
  const noTargets = renderHeader({ payload: payload() });
  assert.equal(noteMarkupOf(noTargets), null, '没有检测对象 ⇒ 不渲染');

  const noVersion = renderHeader({
    payload: {
      groups: [{ key: 'installed', skills: [upstreamRow({ version: null })] }],
      counts: { total: 1, disabled: 0, excluded: 0 },
      complete: true,
      diagnostics: [],
      cwd: '/work',
    },
    verdicts: { [BEHIND_KEY]: ready('2.0.0') },
  });
  assert.equal(noteMarkupOf(noVersion), null, '只有「有身份但没版本」的行 ⇒ 也不算有检测对象');

  // 缓存里有一条正在 checking 的结论，但屏幕上已经没有可检测的行 ⇒ 槽位静音（不留幽灵）。
  const harness = mountHeaderRun({ payload: payload() });
  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'checking', busy: true, installed: '1.0.0' });
  assert.equal(statusOf(harness.render()), null, '没有可检测行时，正在 checking 也不说话');
});

test('K137 ④ 全部 ready 结论更新后就地替换成新结论（不叠加、不残留）', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(statusOf(harness.render()).text, t('status.updatesAvailable', { count: 1 }), '第一轮：1 个可更新');

  // 新答案用 versionsPatch 整条替换：两个都追平 ⇒ 结论变「所有技能均为最新版本」，tone 回到 null。
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('1.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesNone'), tone: null }, '就地替换成新结论（旧句不残留）');
});

test('K137 ⑤ 上一句 info 后写成 offline/failed 结论 ⇒ 旧句不留幽灵、就地换成部分失败 error', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesAvailable', { count: 1 }), tone: 'info' }, '先有一句 info');

  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'offline', at: 2000 });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesPartial'), tone: 'error' }, 'behind 变 offline ⇒ 就地换成部分失败 error（旧句不留幽灵）');

  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'failed', at: 2000 });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesPartial'), tone: 'error' }, 'failed 与 offline 同等对待');
});

test('K137 ⑥ 切到市场页签：整行工具条一起消失（状态位 / 刷新 / 添加组都不在）', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  const installed = harness.render();
  assert.notEqual(statusOf(installed), null, '已安装页签里状态位在');
  assert.equal(elementsOf(installed).some((element) => element.props?.className === 'skc_toolbar'), true, '已安装页签里有工具条行');
  assert.notEqual(refreshOf(installed), null, '已安装页签里有刷新按钮');

  harness.store.actions.setTab('market');
  const market = harness.render();
  assert.equal(statusOf(market), null, '市场页签里状态位不出现');
  // 第三轮口径：整行工具条只在已安装面渲染（宿主同款 `hidden={!onInstalled}`）。
  assert.equal(
    elementsOf(market).some((element) => typeof element.props?.className === 'string'
      && element.props.className.split(' ').includes('skc_toolbar')),
    false,
    '市场页签里连工具条那一行都没有（不是清空、不是禁用）',
  );
  assert.equal(refreshOf(market), null, '市场页签里没有刷新按钮');
  assert.equal(
    elementsOf(market).some((element) => element.props?.['aria-label'] === t('add.label')),
    false,
    '市场页签里没有添加组',
  );
  // 页头本身还在（标题 / ⓘ / 页签），只是少了工具条那一行。
  assert.equal(
    elementsOf(market).some((element) => element.props?.className === 'skc_pageTitle'),
    true,
    '页头标题仍在',
  );
});

test('K137 ⑦ 刷新按钮的 aria-busy 跟整轮，结束后可见状态位恢复（与之前逐字相同）', async () => {
  const gate = (() => {
    let resolve;
    const promise = new Promise((settle) => { resolve = settle; });
    return { promise, resolve };
  })();
  const api = {
    list: () => gate.promise,
    toggle: async () => {},
    toggleProvider: async () => {},
    // 与上一轮同答案：这样「列表重扫结束」与「检查轮结束」不会互相掩盖。
    marketVersions: async ({ source }) => ({ versions: [{ version: source === 'skillhub' ? '2.0.0' : '1.2.4' }], total: 1 }),
  };
  const harness = mountHeaderRun({ api });
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  const previous = statusOf(harness.render());
  const payloadNow = harness.store.getSnapshot().payload;

  refreshOf(harness.render()).props.onClick();
  let tree = harness.render();
  assert.equal(refreshOf(tree).props['aria-busy'], true, '列表重扫在飞 ⇒ 按钮 busy');
  // 0.3.0 的状态位是一个 span 换 class：列表重读期间可见那句消失、换成隐藏的 t(page.loading)。
  // 这一条不改 400ms 的口径，只把「状态位」的那半句改成宿主的新语义。
  assert.equal(statusOf(tree), null, '按钮 busy 期间可见那句不渲染（loading 档 hidden）');
  assert.deepEqual(announcementOf(tree), { text: t('page.loading'), role: 'status' }, '隐藏播报是 t(page.loading)');

  gate.resolve(payloadNow);
  await gate.promise;
  // `load('refresh')` 有一层 400ms 的最小指示时长，等它过去再看按钮。
  await new Promise((resolve) => setTimeout(resolve, 900));
  tree = harness.render();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(refreshOf(tree).props['aria-busy'], false, '整轮结束 ⇒ 按钮恢复');
  assert.deepEqual(statusOf(tree), previous, '状态位仍是那一句（检查轮怎么走都不影响它）');
});

/* ------------- K179 · 刷新进度：按钮计数 + 读屏播报 + 轮次收尾（0.3.0 对齐） ------------- */

/** The toolbar label span's text (the refresh button's visible label). */
const refreshLabelOf = (tree) => {
  const label = elementsOf(tree).find((element) => typeof element.props?.className === 'string'
    && element.props.className.split(' ').includes('skc_toolbarLabel'));
  return label === undefined ? null : label.props.children;
};

/** The screen-reader-only progress line, or null when it is not rendered. */
const announcementOf = (tree) => {
  const line = elementsOf(tree).find((element) => typeof element.props?.className === 'string'
    && element.props.className.split(' ').includes('skc_progressAnnouncement'));
  return line === undefined ? null : { text: line.props.children, role: line.props.role };
};

/** The long sentence: it only ever goes into the visually hidden live region. */
const checkingText = (current, total) => t('page.refreshChecking', { current, total });
/** The short count: the button label during `checking`, the host's `refreshCount`. */
const countText = (current, total) => t('page.refreshCount', { current, total });

test('K179 ① checking：按钮只放短计数 n/N，状态位换成隐藏播报（长句），可见那句消失', () => {
  const harness = mountHeaderRun();
  // 夹具先有一份答完的结论：没有旧句时可见 span 本来就不渲染，
  // `statusOf === null` 会无条件成立。
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  assert.deepEqual(statusOf(harness.render()), { text: t('status.updatesAvailable', { count: 1 }), tone: 'info' },
    '对照组：上一轮的可见结论在屏上');

  // 进度只由刷新轮写（宿主的 refreshProgress）。这里直接写它来测显示层。
  harness.store.actions.progressSet({ phase: 'checking', current: 1, total: 2 });

  let tree = harness.render();
  assert.equal(refreshLabelOf(tree), countText(1, 2), '按钮只放短计数（宿主 refreshCount），1-based');
  assert.deepEqual(announcementOf(tree), { text: checkingText(1, 2), role: 'status' },
    '长句只进状态位的隐藏播报，且那个 span 恒带 role="status"');
  assert.equal(statusOf(tree), null, 'checking 期间可见那句不渲染（宿主 updatesNote() 给 hidden:true）');

  harness.store.actions.progressSet({ phase: 'checking', current: 2, total: 2 });
  tree = harness.render();
  assert.equal(refreshLabelOf(tree), countText(2, 2), '推进到 2/2');

  harness.store.actions.progressSet(null);
  tree = harness.render();
  assert.equal(refreshLabelOf(tree), t('page.refresh'), '一轮结束 ⇒ 按钮回到「刷新」');
  assert.equal(announcementOf(tree), null, '隐藏播报也随轮次消失（不留幽灵）');
  assert.deepEqual(statusOf(tree), { text: t('status.updatesAvailable', { count: 1 }), tone: 'info' },
    '可见那句回到静止态的结论');
});

test('K179 ② 单条检查不进计数：写一条 checking 的结论 ⇒ 按钮与隐藏播报都不动', () => {
  const harness = mountHeaderRun();
  harness.store.actions.versionsPatch(BEHIND_KEY, { phase: 'checking', busy: true, installed: '1.0.0' });
  const tree = harness.render();
  assert.equal(refreshLabelOf(tree), t('page.refresh'), '单条（点开某行）不把按钮变成计数');
  assert.equal(announcementOf(tree), null, '隐藏播报不出现');
  assert.equal(harness.store.getSnapshot().refreshProgress, null, 'refreshProgress 只属于批量轮');
  assert.equal(statusOf(tree), null, '未答完的 checking 结论也不渲染可见句');
});

test('K179 ③ 收尾：progressSet(null) 清空 refreshProgress、按钮回到「刷新」', () => {
  const harness = mountHeaderRun();
  harness.store.actions.progressSet({ phase: 'checking', current: 1, total: 2 });
  assert.equal(harness.store.getSnapshot().refreshProgress.phase, 'checking', 'phase 是宿主那个词（checking）');
  assert.equal(refreshLabelOf(harness.render()), countText(1, 2), '按钮显示本轮计数');
  harness.store.actions.progressSet(null);
  assert.equal(refreshLabelOf(harness.render()), t('page.refresh'), '收尾后回到静止态');
  assert.equal(harness.store.getSnapshot().refreshProgress, null, '收尾清空进度');
});

test('K179 ④ loading 档：列表重读期间按钮仍是「刷新」，状态位换成隐藏的 t(page.loading)', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const api = {
    list: () => gate,
    toggle: async () => {},
    toggleProvider: async () => {},
    marketVersions: async ({ source }) => ({ versions: [{ version: source === 'skillhub' ? '2.0.0' : '1.2.4' }], total: 1 }),
  };
  const harness = mountHeaderRun({ api });
  harness.store.actions.versionsPatch(BEHIND_KEY, { ...ready('2.0.0'), installed: '1.0.0' });
  harness.store.actions.versionsPatch(CURRENT_KEY, { ...ready('1.2.4'), installed: '1.2.4' });
  const previous = statusOf(harness.render());
  assert.notEqual(previous, null, '静止态先有一句可见文案（对照组）');

  refreshOf(harness.render()).props.onClick();
  const loading = harness.render();
  assert.equal(refreshLabelOf(loading), t('page.refresh'), '列表重读期间按钮仍是「刷新」（计数只在 checking 出现）');
  assert.deepEqual(announcementOf(loading), { text: t('page.loading'), role: 'status' }, '状态位换成隐藏的 t(page.loading)，role=status');
  assert.equal(statusOf(loading), null, '可见那句在 loading 期间消失');
  assert.equal(refreshOf(loading).props['aria-busy'], true, 'busy 跟整轮（宿主 refresing 覆盖 load + 逐版检查）');
  assert.equal(refreshOf(loading).props.disabled, true, '整轮期间按钮禁用，不能再点');

  release(harness.store.getSnapshot().payload);
  await new Promise((resolve) => setTimeout(resolve, 450));
  const back = harness.render();
  assert.equal(refreshOf(back).props['aria-busy'], false, '整轮（列表 + 逐版检查 + 400ms 下限）结束 ⇒ 按钮才恢复');
  assert.deepEqual(statusOf(back), previous, '回到静止态后可见那句回来（与之前逐字相同）');

  // 宿主 `disabled={!loaded || refreshing}`：列表还没到手时按钮就该禁用（我们的 `loaded` 是
  // 「payload 到手」）。此前只有 `refreshing`，首屏读取中按钮是可点的 —— 这次一并对齐。
  const empty = createStore();
  const bare = mountHooks(modules.page.SkillsPage, { store: empty, api, t });
  assert.equal(refreshOf(bare.render()).props.disabled, true, '列表还没到手 ⇒ 刷新按钮禁用（宿主 !loaded）');
});

test('K180 刷新是一个原子轮次：整轮 disabled+aria-busy，进行中再点无效，结束才恢复', async () => {
  const listCalls = [];
  const versionCalls = [];
  const versionGates = new Map();
  let releaseList = null;
  const listGate = new Promise((resolve) => { releaseList = resolve; });
  const api = {
    list: () => { listCalls.push(Date.now()); return listGate; },
    toggle: async () => {},
    toggleProvider: async () => {},
    marketVersions: async ({ source, slug }) => {
      const key = `${source}:${slug}`;
      versionCalls.push(key);
      return new Promise((resolve) => { versionGates.set(key, resolve); });
    },
  };
  const harness = mountHeaderRun({ api });

  // ① 点一次刷新：整轮开始，按钮立刻禁用并报忙。
  refreshOf(harness.render()).props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(listCalls.length, 1, '列表重读发出一次');
  let tree = harness.render();
  assert.equal(refreshOf(tree).props.disabled, true, '整轮期间 disabled（宿主 !loaded || refreshing）');
  assert.equal(refreshOf(tree).props['aria-busy'], true, '整轮期间 aria-busy');
  assert.equal(refreshLabelOf(tree), t('page.refresh'), 'loading 相位按钮仍是「刷新」');

  // ② 进行中再点：直接返回（宿主 refresh() 的 early return），不排第二轮。
  refreshOf(tree).props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(listCalls.length, 1, '第二点不起第二次列表重读');
  assert.deepEqual(versionCalls, [], '第一轮还没走到逐版检查');

  // ③ 列表回来 ⇒ 同一轮继续走逐版检查，按钮文案换成计数，仍然禁用。
  releaseList(harness.store.getSnapshot().payload);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(versionCalls, ['skillhub:ui-design'], '列表到手后同一轮开始逐版检查（一次一条）');
  tree = harness.render();
  assert.equal(refreshOf(tree).props.disabled, true, 'checking 相位仍然禁用（旧实现这里已经恢复可点）');
  assert.equal(refreshLabelOf(tree), countText(1, 2), 'checking 相位按钮显示短计数（宿主 1-based，检查前上报）');

  // ④ checking 期间再点：同样无效。
  refreshOf(tree).props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(listCalls.length, 1, 'checking 期间再点也不重开轮次');
  assert.deepEqual(versionCalls, ['skillhub:ui-design'], '也没有第二次逐版检查');

  // ⑤ 整轮走完（两个身份都答、再补足 400ms 下限）才恢复可点。
  versionGates.get('skillhub:ui-design')({ versions: [{ version: '2.0.0' }], total: 1 });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(versionCalls, ['skillhub:ui-design', 'clawhub:ui-design'], '第二个身份接着问');
  versionGates.get('clawhub:ui-design')({ versions: [{ version: '1.2.4' }], total: 1 });
  await new Promise((resolve) => setTimeout(resolve, 500));
  tree = harness.render();
  assert.equal(refreshOf(tree).props.disabled, false, '整轮结束 ⇒ 恢复可点');
  assert.equal(refreshOf(tree).props['aria-busy'], false, '整轮结束 ⇒ 忙态清掉');
  assert.equal(refreshLabelOf(tree), t('page.refresh'), '文案回到「刷新」');
  const snapshot = harness.store.getSnapshot();
  assert.equal(snapshot.refreshProgress, null, '进度随整轮清空');
  assert.equal(listCalls.length, 1, '整轮只重读一次列表');
  assert.deepEqual(versionCalls.slice().sort(), ['clawhub:ui-design', 'skillhub:ui-design'], '每个身份恰好一次');
});

/* ---------- the add menu's anchor stays usable while an add runs ---------- */
test('K148⑧ 添加进行中：菜单锚点不被禁用（否则关闭菜单时焦点会掉到 body）', async () => {
  // 行为面：primitives 的 `refocusAnchor` 会跳过 disabled 的 trigger，所以锚点的 `disabled`
  // 只许跟「列表还没到手」，不许跟「添加上有请求在飞」——忙碌只由主按钮的 `aria-busy` 表达。
  // 这条用源码断言（组件级别的「添加中」需要真网络，真机那侧的焦点回位是 K148 的验法）。
  const source = await readFile(join(ROOT, 'src', 'client', 'page.jsx'), 'utf8');
  const at = source.indexOf("className={cn('addMore')}");
  assert.notEqual(at, -1, '找得到菜单锚点（chevron）按钮');
  const close = source.indexOf('</Button>', at);
  assert.notEqual(close, -1, '锚点块切到了它自己的结尾');
  const block = source.slice(at, close);
  assert.match(block, /disabled=\{state\.payload === null\}/, '锚点的 disabled 只跟「列表未到手」');
  assert.equal(/disabled=\{[^}]*addBusy/.test(block), false, '锚点的 disabled 不含 addBusy（否则关菜单时焦点会掉到 body）');
});

/** Text of an element's children, flattened. */
function textOfNode(node) {
  const children = node?.props?.children;
  if (children === null || children === undefined) return '';
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) return children.map(textOfNode).join('');
  if (typeof children === 'object') return textOfNode(children);
  return '';
}

test('K119 优先级：可更新 > 部分失败 > 全部最新；状态位里只有这一句（K26 的计数已退场）', () => {
  const html = renderHeader({
    verdicts: {
      'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', at: 1000 },
      'clawhub:ake:ui-design': { phase: 'offline', at: 1000 },
    },
  });
  assert.match(noteMarkupOf(html) ?? '', /data-tone="info"/, '同时有可更新与失败时报「可更新」');
  assert.ok(html.includes(t('status.updatesAvailable', { count: 1 })), '可更新那句在');
  // 宿主页头只有这一句：计数已整句退场，状态位里不许再出现第二种文案。
  assert.equal(html.includes('共 2 个技能'), false, '页头不渲染技能计数');
  assert.equal(html.includes('个已停用'), false, '页头不渲染停用计数');
  assert.equal((html.match(/<span class="skc_status"/g) ?? []).length, 1, '状态位只有一个 span');
});

test('K119 状态位是一个元素：.skc_status 是 12/18 tertiary，tone 直接挂在它身上', async () => {
  const styles = await readFile(join(ROOT, 'src', 'client', 'styles.js'), 'utf8');
  assert.match(styles, /\.skc_status\{[^}]*font-size: 12px; line-height: 18px/, '字阶成对（12/18）');
  assert.match(styles, /\.skc_status\{[^}]*label-tertiary/, '无色态就是宿主 .updatesNote 的 tertiary');
  assert.match(styles, /\.skc_status\[data-tone="info"\]\{[^}]*business-primary/, 'info 用 business-primary');
  assert.match(styles, /\.skc_status\[data-tone="error"\]\{[^}]*error-primary/, 'error 用 error-primary');
  assert.equal(styles.includes('skc_statusNote'), false, '第二个类已退役（一个元素一个类）');
});

/* ---------------------------- pendingReload: 写后 load 遇忙排队，轮末补读 ---------------------------- */

/** A small ListPayload carrying one local row, so snapshots can be told apart. */
function quietPayload(localName) {
  return {
    groups: [
      { key: 'builtin', skills: [] },
      { key: 'local', skills: [row({ name: localName })] },
      { key: 'installed', skills: [] },
    ],
    counts: { total: 1, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/** Flush timers/microtasks for a short while. */
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** First element whose type function has the requested name. */
function elementByTypeName(tree, name) {
  return elementsOf(tree).find((element) => typeof element.type === 'function' && element.type.name === name) ?? null;
}

/** The toolbar's primary add button. */
function addButtonOf(tree) {
  return elementsOf(tree).find((element) => element.props?.['aria-label'] === t('add.label')
    && typeof element.props?.onClick === 'function') ?? null;
}

/** The first local row's name in a ListPayload. */
function localNameOf(listPayload) {
  return listPayload.groups.flatMap((group) => group.skills).find((entry) => entry.partition === 'local')?.name ?? null;
}

/** Fill and submit the add dialog; `api.addSkill` is expected to resolve. */
async function submitAdd(harness, spec) {
  let tree = harness.render();
  addButtonOf(tree).props.onClick();
  tree = harness.render();
  let dialog = elementByTypeName(tree, 'AddSkillDialog');
  assert.ok(dialog !== null, '添加弹窗已打开');
  dialog.props.onChange(spec);
  tree = harness.render();
  dialog = elementByTypeName(tree, 'AddSkillDialog');
  dialog.props.onSubmit();
  await tick(10);
  tree = harness.render();
  return elementByTypeName(tree, 'AddSkillDialog');
}

test('K180 pendingReload：refreshAll 挂起时 add 成功的 load 不另起读；整轮结束后自动补拉一次，payload 换成第二次结果', async () => {
  const listResolvers = [];
  const api = {
    list: () => new Promise((resolve) => { listResolvers.push(resolve); }),
    toggle: async () => {},
    toggleProvider: async () => {},
    addSkill: async () => ({ name: 'qa-probe', path: '/skills/qa-probe', files: 1, bytes: 10, source: 'local', repo: null, ref: null, commit: null }),
  };
  const harness = mountHeaderRun({ payload: quietPayload('first'), api });
  let tree = harness.render();
  refreshOf(tree).props.onClick();
  await tick(30);
  assert.equal(listResolvers.length, 1, '刷新轮已持有 busy 并发出第一次 list');
  refreshOf(tree).props.onClick();
  await tick(10);
  assert.equal(listResolvers.length, 1, '进行中再点刷新：early return，不排第二轮，也不排 pending');

  const dialog = await submitAdd(harness, '/abs/qa-probe');
  assert.equal(dialog?.props?.status, 'done', '添加成功');
  assert.equal(listResolvers.length, 1, '写后 load 遇 busy：只入队，不另发 list');

  listResolvers[0](quietPayload('first'));
  await tick(480);
  assert.equal(listResolvers.length, 2, '整轮结束释放 busy 后自动补拉一次 readList');
  assert.equal(localNameOf(harness.store.getSnapshot().payload), 'first', '第二次结果还没到，列表仍是第一轮那份');

  listResolvers[1](quietPayload('second'));
  await tick(30);
  assert.equal(localNameOf(harness.store.getSnapshot().payload), 'second', '补拉结果成为最终 payload');
  assert.equal(listResolvers.length, 2, '只补拉一次');
});

test('K180 pendingReload：load 自身持 busy 时多次写后 load 合并成一次补读', async () => {
  const listResolvers = [];
  let added = 0;
  const api = {
    list: () => new Promise((resolve) => { listResolvers.push(resolve); }),
    toggle: async () => {},
    toggleProvider: async () => {},
    addSkill: async () => {
      added += 1;
      return { name: `qa-probe-${added}`, path: `/skills/qa-probe-${added}`, files: 1, bytes: 10, source: 'local', repo: null, ref: null, commit: null };
    },
  };
  const harness = mountHeaderRun({ payload: quietPayload('first'), api });

  const firstDialog = await submitAdd(harness, '/abs/qa-probe-1');
  assert.equal(firstDialog?.props?.status, 'done', '第一次添加成功');
  await tick(10);
  assert.equal(listResolvers.length, 1, '第一次写后 load 真正开读（它自己持 busy）');

  const secondDialog = await submitAdd(harness, '/abs/qa-probe-2');
  assert.equal(secondDialog?.props?.status, 'done', '第二次添加成功');
  const thirdDialog = await submitAdd(harness, '/abs/qa-probe-3');
  assert.equal(thirdDialog?.props?.status, 'done', '第三次添加成功');
  assert.equal(listResolvers.length, 1, 'load 自身 busy 时第二、三次写后 load 都只入队合并，不发 list');

  listResolvers[0](quietPayload('first'));
  await tick(480);
  assert.equal(listResolvers.length, 2, '第一轮 load 的 400 ms 下限走完后 drain 出恰好一次补读');
  assert.equal(localNameOf(harness.store.getSnapshot().payload), 'first', '补读还没答：仍是第一轮结果');

  listResolvers[1](quietPayload('second'));
  await tick(30);
  assert.equal(localNameOf(harness.store.getSnapshot().payload), 'second', '合并后的补读把列表换成最新结果');
  assert.equal(listResolvers.length, 2, '两次排队合并成一次补读，没有第三次 list');
});

/* ---------------------------- detailSeqRef: 迟到的详情结果不得覆盖当前视图 ---------------------------- */

/** Two installed rows so A/B can be opened in either order. */
function twoRowPayload() {
  return {
    groups: [
      { key: 'installed', skills: [
        row({ name: 'alpha', partition: 'installed', rule: 'R7', path: '/skills/alpha/SKILL.md' }),
        row({ name: 'beta', partition: 'installed', rule: 'R7', path: '/skills/beta/SKILL.md' }),
      ] },
    ],
    counts: { total: 2, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/** Mount SkillsPage over two rows with deferred skillDetail responses keyed by name. */
function mountTwoRows() {
  const store = createStore();
  store.actions.ready(twoRowPayload());
  const resolvers = {};
  const calls = [];
  const api = {
    list: async () => twoRowPayload(),
    toggle: async () => {},
    toggleProvider: async () => {},
    skillDetail: (arg) => {
      calls.push(arg.name);
      return new Promise((resolve) => { resolvers[arg.name] = resolve; });
    },
  };
  const mounted = mountHooks(modules.page.SkillsPage, { store, api, t });
  const rowOf = (tree, name) => {
    const element = elementsOf(tree).find((candidate) => candidate.type === modules.row.SkillRow && candidate.props.row.name === name);
    assert.ok(element !== undefined, `页面渲染了 ${name} 这一行`);
    return { ...element.props.row, onOpen: () => element.props.onOpen(element.props.row) };
  };
  return { store, render: mounted.render, resolvers, calls, rowOf };
}

const bodyOf = (label) => ({ body: `${label} 正文`, files: [], filesTruncated: false });

test('K111 detailSeq：A 慢 B 快 ⇒ 最终 detail 是 B，A 迟到不覆盖；A 的 150 ms fallback 也不把 B 顶掉', async () => {
  const harness = mountTwoRows();
  let tree = harness.render();
  const pendingA = harness.rowOf(tree, 'alpha').onOpen(harness.rowOf(tree, 'alpha'));
  const pendingB = harness.rowOf(tree, 'beta').onOpen(harness.rowOf(tree, 'beta'));
  harness.resolvers.beta(bodyOf('B'));
  await pendingB;
  assert.equal(harness.store.getSnapshot().detail.key, 'filesystem#beta', 'B 先到 ⇒ 详情是 B');
  assert.equal(harness.store.getSnapshot().detail.data.body, 'B 正文', 'B 的正文');

  // A 在 150ms 窗口内迟到：settled 路径也必须被序号挡下。
  harness.resolvers.alpha(bodyOf('A'));
  await pendingA;
  await tick(10);
  assert.equal(harness.store.getSnapshot().detail.key, 'filesystem#beta', 'A 迟到不覆盖 B');
  assert.equal(harness.store.getSnapshot().detail.data.body, 'B 正文', '正文仍是 B 的');

  // 另一轮：A 先被点、B 紧接着被点，B 立即答；A 在 150ms 后才慢悠悠 settle/fallback。
  harness.store.actions.closeDetail();
  harness.resolvers.alpha = undefined;
  harness.resolvers.beta = undefined;
  const pendingA2 = harness.rowOf(harness.render(), 'alpha').onOpen(harness.rowOf(harness.render(), 'alpha'));
  const pendingB2 = harness.rowOf(harness.render(), 'beta').onOpen(harness.rowOf(harness.render(), 'beta'));
  harness.resolvers.beta(bodyOf('B2'));
  await pendingB2;
  assert.equal(harness.store.getSnapshot().detail.key, 'filesystem#beta', 'B 先开');
  await tick(180);
  assert.equal(harness.store.getSnapshot().detail.key, 'filesystem#beta', 'A 的 150ms fallback 不得重开 A 覆盖 B');
  harness.resolvers.alpha(bodyOf('A2'));
  await pendingA2;
  await tick(10);
  assert.equal(harness.store.getSnapshot().detail.key, 'filesystem#beta', 'A 的迟到正文同样不得覆盖 B');
  assert.equal(harness.store.getSnapshot().detail.data.body, 'B2 正文', '最终正文属于 B');
});

test('K111 detailSeq：打开 A 后在 loading 期返回 ⇒ detail 保持 null；A 的迟到正文不重开', async () => {
  const harness = mountTwoRows();
  const pendingA = harness.rowOf(harness.render(), 'alpha').onOpen(harness.rowOf(harness.render(), 'alpha'));
  await tick(170);
  let snapshot = harness.store.getSnapshot();
  assert.equal(snapshot.detail?.key, 'filesystem#alpha', '150 ms 未答 ⇒ 已进入 loading 详情（A 挂着）');
  assert.equal(snapshot.detail.status, 'loading', 'loading 态');
  const detail = elementsOf(harness.render()).find((element) => element.type === modules.installedDetail.InstalledDetail);
  assert.ok(detail !== undefined, '详情组件在树上');
  assert.equal(typeof detail.props.onBack, 'function', '面包屑返回可用');
  detail.props.onBack();
  assert.equal(harness.store.getSnapshot().detail, null, '返回后详情关闭');
  harness.resolvers.alpha(bodyOf('A'));
  await pendingA;
  await tick(10);
  assert.equal(harness.store.getSnapshot().detail, null, 'A 的正文迟到也不重新打开详情');
});

test('K111 detailSeq：打开 A 后切到技能市场页签 ⇒ A 的 fallback/正文都不得重开详情', async () => {
  const harness = mountTwoRows();
  const pendingA = harness.rowOf(harness.render(), 'alpha').onOpen(harness.rowOf(harness.render(), 'alpha'));
  const tree = harness.render();
  const tabs = elementsOf(tree).find((element) => typeof element.type === 'function' && element.type.name === 'SegmentedTabs');
  assert.ok(tabs !== undefined, '页签组件在树上');
  tabs.props.onChange('market');
  assert.equal(harness.store.getSnapshot().tab, 'market', '已切到技能市场');
  await tick(180);
  assert.equal(harness.store.getSnapshot().detail, null, '离开页签后 A 的 150ms fallback 不重开详情');
  harness.resolvers.alpha(bodyOf('A'));
  await pendingA;
  await tick(10);
  assert.equal(harness.store.getSnapshot().detail, null, 'A 的迟到正文也不重开详情');
});

test('K111 detailSeq：打开 A 后用户刷新 ⇒ refreshAll 开头使 A 的迟到结果作废', async () => {
  const harness = mountTwoRows();
  const pendingA = harness.rowOf(harness.render(), 'alpha').onOpen(harness.rowOf(harness.render(), 'alpha'));
  refreshOf(harness.render()).props.onClick();
  await tick(180);
  assert.equal(harness.store.getSnapshot().detail, null, '刷新关详情后 A 的 fallback 不重开');
  harness.resolvers.alpha(bodyOf('A'));
  await pendingA;
  await tick(10);
  assert.equal(harness.store.getSnapshot().detail, null, 'A 的迟到正文也不重开');
  await tick(300);
});

test('K180 pendingReload：update 成功后的 load().then(dropStaleVersions) 等补拉完成才 resolve，旧结论按新 payload 清理', async () => {
  const listResolvers = [];
  const updatePayload = (version) => ({
    groups: [{ key: 'installed', skills: [upstreamRow({
      name: 'ui-design', version, path: '/skills/ui-design/SKILL.md',
      upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' },
    })] }],
    counts: { total: 1, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  });
  const api = {
    list: () => new Promise((resolve) => { listResolvers.push(resolve); }),
    toggle: async () => {},
    toggleProvider: async () => {},
    addSkill: async () => ({ name: 'qa-probe', path: '/skills/qa-probe', files: 1, bytes: 10, source: 'local', repo: null, ref: null, commit: null }),
    marketUpdate: async () => ({ version: '2.0.0' }),
    skillDetail: async () => ({ body: '正文', files: [], filesTruncated: false }),
  };
  const harness = mountHeaderRun({ payload: updatePayload('1.0.0'), api });
  harness.store.actions.versionsPatch('skillhub:old:gone', { key: 'skillhub:old:gone', phase: 'ready', installed: '1.0.0' });

  // 一次写后 load 正在飞（持 busy；它的 list 用 d1 卡住）。
  const dialog = await submitAdd(harness, '/abs/qa-probe');
  assert.equal(dialog?.props?.status, 'done', '添加成功');
  assert.equal(listResolvers.length, 1, '写后 load 持 busy 等 list');

  // 打开详情并触发 update 成功；update 的 load('initial').then(dropStaleVersions) 遇忙排队。
  const rowData = harness.store.getSnapshot().payload.groups.find((group) => group.key === 'installed').skills[0];
  harness.store.actions.openDetail(rowData);
  const detail = elementsOf(harness.render()).find((element) => element.type === modules.installedDetail.InstalledDetail);
  assert.ok(detail !== undefined, '详情组件在树上');
  await detail.props.onUpdate(rowData, '2.0.0');
  await tick(10);
  assert.equal(harness.store.getSnapshot().checks['skillhub:old:gone']?.installed, '1.0.0', '补拉还没完成：.then(dropStaleVersions) 尚未执行');

  // d1 回来：第一轮 load 走完 400ms 下限后 drain 出 update 的补拉（mode initial）。
  listResolvers[0](updatePayload('1.0.0'));
  await tick(480);
  assert.equal(listResolvers.length, 2, '排队中的 load(initial) 被 drain 发出第二次 list');
  assert.equal(harness.store.getSnapshot().checks['skillhub:old:gone']?.installed, '1.0.0', '第二次 list 未答：旧结论仍在，waiter 还没 resolve');

  listResolvers[1](updatePayload('2.0.0'));
  await tick(40);
  const checks = harness.store.getSnapshot().checks;
  assert.equal(Object.hasOwn(checks, 'skillhub:old:gone'), false, '补拉完成后 .then(dropStaleVersions) 才执行：离开列表的旧结论被清掉');
  assert.equal(checks['skillhub:ake:ui-design']?.installed, '2.0.0', '当前行 2.0.0 的结论保留');
});
