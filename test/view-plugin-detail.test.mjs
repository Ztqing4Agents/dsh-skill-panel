/**
 * L3 — `src/client/plugin-detail.jsx`: one builtin provider's page.
 *
 * Contract: docs/contracts/installed-detail.md（两级返回：列表 → 插件页 → 技能详情）与
 * docs/contracts/client.md（开关仍是唯一独立动作位）。
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { loadClientModules, zhTranslator } from './helpers/ssr.mjs';
import { mountHooks } from './helpers/hooks.mjs';

/** Bundled modules. */
let modules;
/** Chinese translator. */
let t;

before(async () => {
  // `iconTile` 一起装进来：同一个 bundle 里 `plugin-detail.jsx` 引的就是这个实例，
  // 才能用它把页面交出去的那份 props 走一遍 onload 帧。
  modules = await loadClientModules(['pluginDetail', 'iconTile']);
  t = await zhTranslator();
});

/** One builtin row. */
function builtinOf(provider, name, overrides = {}) {
  return {
    name,
    description: `Skill ${name}.`,
    displayName: null,
    provider,
    partition: 'builtin',
    rule: 'R8',
    confidence: 'high',
    symlink: false,
    path: null,
    realPath: null,
    enabled: true,
    writable: false,
    readonlyReason: 'provider-store',
    upstream: null,
    version: null,
    ...overrides,
  };
}

/** A block of one provider, keyed by its plugin package name. */
function blockOf(provider, names, key = `pkg-${provider}`, extra = {}) {
  // toPluginBlocks 给每个块都会填 version/description/iconUrl（缺就是 null），fixture 照抄这个形状。
  return { key, provider, iconUrl: null, version: null, description: null, skills: names.map((name) => builtinOf(provider, name)), ...extra };
}

/** Render the plugin page. */
function render(block, setup = {}) {
  return renderToStaticMarkup(createElement(modules.pluginDetail.PluginDetail, {
    block,
    t,
    rows: new Map(),
    onBack: () => {},
    onToggle: () => {},
    onOpenRow: () => {},
    ...setup,
  }));
}

/** Just the rows block: from the `.skc_cards` container to the facts table. */
function rowsOf(html) {
  return html.slice(html.indexOf('class="skc_cards"'), html.indexOf('class="skc_marketFacts"'));
}

test('插件页：面包屑 → 包名头（图标 + 版本 Tag）→ 包含的技能（右侧计数）→ 来源信息', () => {
  const html = render(blockOf('univer', ['sheet', 'docx'], 'dsh-univer-office'));
  const order = [
    'class="skc_marketCrumb"',
    'class="skc_detailTop"',
    `<h3 class="skc_marketDetailTitle">dsh-univer-office</h3>`,
    'class="skc_sectionHead"',
    'class="skc_marketFacts"',
  ].map((needle) => html.indexOf(needle));
  assert.ok(order.every((at) => at !== -1), '五段都在');
  assert.deepEqual([...order].sort((a, b) => a - b), order, '顺序：面包屑 → 头 → 包含的技能 → 来源信息');
  // 计数行：区块标题右边那一个 span，文字走 plugin.countRunning。
  assert.equal(
    /<span class="skc_pluginCount">([^<]*)<\/span>/.exec(html)?.[1],
    t('plugin.countRunning', { count: 2, running: 2 }),
    '计数行写「共 N 个 · M 运行中」',
  );
  // 没有 manifest 三件套：没有 Tag、没有副行（intro 里只剩标题行）、来源信息一行 = 包名。
  assert.equal(/data-tone="neutral"/.test(html), false, '没有 version 就不画 Tag');
  assert.equal(html.includes('skc_marketDetailDesc'), false, '没有描述就不画副行');
  assert.ok(html.includes(`<dt>${t('detail.factCodeSource')}</dt><dd><code>dsh-univer-office</code></dd>`), '来源信息一行：代码来源 = 包名');
  assert.equal(html.includes(`<dt>${t('detail.factVersion')}</dt>`), false, '没有 version 就没有「当前版本」行');
  // 挂点仍是 provider id（开关写盘用它），包名单列一个属性。
  assert.ok(html.includes('data-skc-plugin-detail="univer"'), '插件页挂点 = provider id');
  assert.ok(html.includes('data-skc-plugin-pkg="dsh-univer-office"'), '包名在 data-skc-plugin-pkg 上');

  // 三件套齐（version + description）：Tag、副行、来源信息两行都跟着变。
  const full = render(blockOf('univer', ['sheet', 'docx'], 'dsh-univer-office', { version: '0.4.0', description: 'DSH × Univer integration.' }));
  assert.ok(full.includes('<span data-tone="neutral">v0.4.0</span>'), '标题旁有版本 Tag');
  // 副行复用技能页那一套类，只多一个 pluginDesc 修饰类（两行裁切只挂在修饰类上，见 styles 的 K110）。
  const descTag = /<p class="([^"]*)">DSH × Univer integration\.<\/p>/.exec(full);
  assert.ok(descTag !== null, '副行是插件描述');
  assert.ok(descTag[1].split(' ').includes('skc_marketDetailDesc'), '副行带 marketDetailDesc（与技能页共用排版）');
  assert.ok(descTag[1].split(' ').includes('skc_pluginDesc'), '副行还带 pluginDesc（两行裁切只加这个修饰类）');
  assert.ok(full.includes(`<dd><code>dsh-univer-office@0.4.0</code></dd>`), '代码来源 = 包名@版本');
  assert.ok(full.includes(`<dt>${t('detail.factVersion')}</dt><dd><code>0.4.0</code></dd>`), '多一行「当前版本」');
  assert.equal(
    /<span class="skc_pluginCount">([^<]*)<\/span>/.exec(full)?.[1],
    t('plugin.countRunning', { count: 2, running: 2 }),
    '计数行与有没有三件套无关',
  );

  // 行底那行等宽 kebab 已删（`.skc_callMeta` 那条规则与那行 DOM 一起没了）：
  // 行段里一个 <code> 都没有，与有没有 displayName 无关；包名是页级信息，绝不进行内。
  const rowsHtml = rowsOf(html);
  assert.equal(rowsHtml.includes('skc_callMeta'), false, '每行行底都没有 kebab 行（与有没有 displayName 无关）');
  assert.equal((rowsHtml.match(/<code>/g) ?? []).length, 0, '行段内 <code> 数 = 0');
  assert.equal(html.includes('skc_callCommand'), false, '命令行那套修饰类已随复制按钮删除');
  assert.equal(/aria-label="[^"]*复制/.test(html), false, '整页没有复制按钮');
  const named = render({
    ...blockOf('univer', ['sheet'], 'dsh-univer-office'),
    skills: [builtinOf('univer', 'sheet', { displayName: '表格工作台' })],
  });
  assert.ok(named.includes('<p class="skc_callName">表格工作台</p>'), '有 displayName：名字用显示名');
  const namedRows = rowsOf(named);
  assert.equal(namedRows.includes('skc_callMeta'), false, '有 displayName：也没有 kebab 行（显示名那行就是唯一的名字）');
  assert.equal((namedRows.match(/<code>/g) ?? []).length, 0, '有 displayName：行段内 <code> 数也是 0');
  // 包名只在标题与来源信息里：把行区域切出来单独看。
  for (const page of [html, full, named]) {
    const pageRows = rowsOf(page);
    assert.equal(pageRows.includes('dsh-univer-office'), false, '行内不出现包名（页级信息只留在 h3 与来源信息）');
  }
});

test('插件页没有版本区块、没有查看仓库、也没有「无法检查更新」', () => {
  const html = render(blockOf('univer', ['sheet']));
  assert.equal(html.includes('skc_detailVersionHead'), false, '没有版本表头');
  assert.equal(html.includes('skc_detailVersionCard'), false, '没有版本卡');
  assert.equal(html.includes('skc_detailRepoLink'), false, '没有查看仓库');
  assert.equal(html.includes(t('detail.checkUnavailable')), false, '不出现「无法检查更新」');
  assert.equal(html.includes('重新检查'), false, '没有重新检查按钮');
});

test('插件页只列本块的技能，每行一个开关（开关数 = 技能数）', () => {
  const html = render(blockOf('univer', ['sheet', 'docx', 'slide']));
  for (const name of ['sheet', 'docx', 'slide']) {
    assert.ok(html.includes(`data-skc-row="runtime#${name}"`) || html.includes(`#${name}"`), `${name} 在页面上`);
    assert.ok(html.includes(`aria-label="${t('row.enable', { name })}"`) || html.includes(`aria-label="启用 ${name}"`), `${name} 有开关`);
  }
  const switches = (html.match(/role="switch"/g) ?? []).length;
  assert.equal(switches, 3, `开关数 = 技能数（实测 ${switches}）`);
  assert.equal(html.includes('univer#sheet') && html.includes('dsh-office'), false, '没有别家技能混进来');
  assert.equal(html.includes('skc_marketTags'), false, '没有标签行');
});

test('插件页的面包屑带 onClick（返回上一级由调用方决定，两级返回靠它）', () => {
  let back = 0;
  const html = render(blockOf('univer', ['sheet']), { onBack: () => { back += 1; } });
  assert.ok(/<button type="button" class="skc_marketCrumb"/.test(html), '面包屑是普通按钮');
  assert.equal(html.includes(t('detail.back')), true, '按钮文字是 detail.back');
});

test('插件页的行是只读信息行：只有 .skc_callRow、没有点击层、行内没有 kebab', () => {
  const html = render(blockOf('univer', ['sheet', 'docx']));
  // 1) 容器类只有基类：可点修饰类与卡片点击层都不在。
  assert.equal((html.match(/class="skc_callRow"/g) ?? []).length, 2, '两行都是纯 .skc_callRow');
  for (const gone of ['skc_callRowOpen', 'cardOpen', 'skc_cardTitle', 'skc_cardOpen']) {
    assert.equal(html.includes(gone), false, `行内没有 ${gone}（没有整行点击层）`);
  }
  // 2) 三段内容：41 图标 / 名字（普通 p，不再是按钮）/ 描述。
  assert.equal((html.match(/class="skc_cardIcon skc_callIcon"/g) ?? []).length, 2, '每行一个 41 图标');
  assert.equal((html.match(/<p class="skc_callName">/g) ?? []).length, 2, '名字是不可点的 <p>');
  assert.equal((html.match(/<p class="skc_callDesc">/g) ?? []).length, 2, '描述是 callDesc');
  assert.equal(/<button[^>]*class="[^"]*skc_callName/.test(html), false, '名字不是按钮');
  // 3) 行底没有等宽 kebab：行段内 <code> 数 = 0、skc_callMeta 不出现；
  //    行内文字只剩名称与描述（右侧状态 + 开关见第 4 段），没有第三行、没有复制按钮。
  const rowsHtml = rowsOf(html);
  assert.equal((rowsHtml.match(/<code>/g) ?? []).length, 0, '行段内 <code> 数 = 0');
  assert.equal(rowsHtml.includes('skc_callMeta'), false, '行内不出现 skc_callMeta');
  const bodies = [...rowsHtml.matchAll(/<div class="skc_callBody">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  assert.equal(bodies.length, 2, '两行都有文字块');
  for (const body of bodies) {
    const paragraphs = [...body.matchAll(/<p class="([^"]*)">([\s\S]*?)<\/p>/g)];
    assert.deepEqual(
      paragraphs.map((m) => m[1]),
      ['skc_callName', 'skc_callDesc'],
      `文字块里只有名称与描述（实测 ${paragraphs.map((m) => m[1]).join(' / ')}）`,
    );
    assert.equal(body.includes('<code>'), false, '文字块里没有 <code>');
  }
  assert.deepEqual(bodies.map((body) => /<p class="skc_callName">([^<]*)<\/p>/.exec(body)?.[1]), ['sheet', 'docx'], '名称就是调用名（这两行没有 displayName）');
  assert.equal(/aria-label="[^"]*复制/.test(html), false, '行内没有复制按钮');
  assert.equal(html.includes('skc_detailCopyInline'), false, '复制按钮专用类不在');
  // 行内唯一的 role=status 是开关自己的进度播报。
  const status = [...html.matchAll(/role="status"/g)].length;
  assert.equal(status, 2, `只有开关的播报位（两行各一个，实测 ${status}）`);
  // 4) 行尾：状态点 + 文字 + 开关。
  const ends = html.match(/<div class="skc_cardEnd">[\s\S]*?<\/div><\/div>/g) ?? [];
  assert.equal(ends.length, 2, '行尾座在');
  assert.ok(ends.every((chunk) => chunk.includes('skc_pluginState')), '行尾有状态字');
  assert.ok(ends.every((chunk) => chunk.includes('role="switch"')), '行尾有开关');
  assert.equal((html.match(/class="skc_pluginDot skc_"/g) ?? []).length, 2, '运行中的点不带 Off 修饰类');
  // 5) 行的身份还在（列表/写盘都用它），只是不再可点。
  assert.ok(html.includes('data-skc-row="univer#sheet"'), '行上仍带技能键');
});

test('插件页没有正文盒 / 版本卡 / 仓库链接 / 旧的头行类名', () => {
  const html = render(blockOf('univer', ['sheet']));
  assert.equal(html.includes('skc_detailBodyBox'), false, '没有正文盒');
  assert.equal(html.includes('skc_detailVersionCard'), false, '没有版本卡');
  assert.equal(html.includes('skc_detailRepoLink'), false, '没有查看仓库');
  assert.equal(html.includes('skc_pluginHead'), false, '旧的 .skc_pluginHead 已不在');
  assert.ok(html.includes('class="skc_detailTop"'), '头行是 .skc_detailTop');
  assert.ok(html.includes('class="skc_cardIcon skc_detailIcon"'), '头图标是 .skc_detailIcon（48 内容盒那颗）');
});

/* ------------------------------------------- 插件页头：包图标位（2026-11-18） */

/** The head slice: from `.skc_detailTop` to the title group below it. */
function headOf(html) {
  return html.slice(html.indexOf('class="skc_detailTop"'), html.indexOf('class="skc_detailIntro"'));
}

/**
 * The props the page hands its head tile (`IconTile`), found by walking the element tree.
 * @param {import('react').ReactElement} element - rendered element tree.
 * @returns {object|null} the tile props, or null when the tree has no tile.
 */
function firstTileProps(element) {
  if (element === null || typeof element !== 'object' || element.type === undefined) return null;
  if (element.type === modules.iconTile.IconTile) return element.props;
  const children = [element.props?.children].flat(Infinity);
  for (const child of children) {
    const found = firstTileProps(child);
    if (found !== null) return found;
  }
  return null;
}

/** The non-null children of one rendered element, flattened. */
const kidsOf = (node) => [node.props.children].flat().filter((child) => child !== null && child !== undefined);

test('插件页头：没有包图标 ⇒ 画 PluginArtworkDefault（36、48 内容盒、透明底），与列表块同图同尺寸', () => {
  const html = render(blockOf('univer', ['sheet', 'docx']));
  const head = headOf(html);
  assert.ok(head.length > 0, '头行在页面上');
  // 那颗 48 内容盒的框仍是容器，但头上没有内联色板（插件位不挂粉彩底）。
  assert.ok(head.includes('class="skc_cardIcon skc_detailIcon"'), '头像位还是那颗 48 内容盒图标');
  assert.equal(head.includes('--skc-avatar-bg'), false, '头位不写 --skc-avatar-bg');
  assert.equal(head.includes('--skc-avatar-ink'), false, '头位不写 --skc-avatar-ink');
  assert.match(head, /<svg data-artwork="plugin-default" width="36" height="36"/, '头位画 PluginArtworkDefault，内容 36');
  // 两处插件位（列表块 / 页头）是**同一张图同尺寸**：都是 Default、都是 36；框各按各的座位
  // （列表块与页头都是 48 内容盒 ⇒ 渲染 50）。这里正面钉住页头那一半，列表块那一半在 `view-page.test.mjs` K22。
  // 防混面：Default 是 1 个 path + 青→蓝两段渐变，撤掉的 Subagent（2 个 rect + 四段渐变）不该出现。
  assert.equal((head.match(/<path\b/g) ?? []).length, 1, '头位图形是 1 个 path');
  assert.equal((head.match(/<rect\b/g) ?? []).length, 0, '头位图形里没有 rect');
  assert.equal(head.includes('#54ECE7') && head.includes('#658EFF'), true, '青→蓝两段渐变在');
  assert.equal(head.includes('#45E7A4'), false, '没有行内那张的四段渐变');
  assert.equal(head.includes('plugin-subagent'), false, '整页没有 Subagent（那一档已撤）');
  assert.equal((html.match(/data-artwork="plugin-default"/g) ?? []).length, 1, '整页恰好一张 Default（头位那一张）');
  assert.equal(html.includes('skc_pluginBlockIcon'), false, '整页不带列表块的行内刻度类（头位是 48 内容盒/36）');
  assert.equal(head.includes('>P<'), false, '头位没有字母 P（包名首字母不该出现）');
  assert.equal(head.includes('data:image'), false, '没有图标时不出现任何 img 数据');
});

test('插件页头：有包图标 ⇒ 先探测图 + 字母，onload 后是带 36 覆盖类的可见图', () => {
  const url = 'data:image/svg+xml;base64,AAA';
  const withIcon = render({ ...blockOf('univer', ['sheet']), iconUrl: url });
  assert.ok(withIcon.includes('class="skc_cardIcon skc_detailIcon"'), '头像位还是那颗 48 内容盒图标');
  // 头像是「先探测、加载成功才替换字母」（SSR 阶段拿到的是隐藏的 eager 探针图）。
  assert.ok(/<img[^>]*src="data:image\/svg\+xml;base64,AAA"/.test(withIcon), 'data URL 进了 img');
  assert.ok(/<img[^>]*loading="eager"/.test(withIcon), '是 eager 探针图');
  assert.ok(/style="display:none"/.test(withIcon), '探测图不可见（瓦片这一帧靠字母撑着）');

  // 用页面真正交出去的那份 props 驱动视觉单元，走到 onload 那一帧。
  const props = firstTileProps(modules.pluginDetail.PluginDetail({
    block: blockOf('univer', ['sheet'], 'pkg-univer', { iconUrl: url }),
    t,
    rows: new Map(),
    onBack: () => {},
    onToggle: () => {},
  }));
  assert.equal(props.artwork === null || props.artwork === undefined, false, '头位同时带着默认图形（解码失败时回落到它）');
  const mounted = mountHooks(modules.iconTile.IconTile, props);
  const [probe] = kidsOf(mounted.render());
  probe.props.onLoad();
  const loaded = mounted.render();
  const [visible] = kidsOf(loaded);
  assert.equal(visible.props.className, 'skc_marketIconImg skc_pluginIconImg', '可见图带插件位的 36 覆盖类');
  assert.equal(loaded.props.style, undefined, '显示图片时不挂粉彩底');
});

test('逆行保护：插件页里的技能行（callIcon）仍是首字母头像，整页只有头位那一张默认图形', () => {
  const html = render(blockOf('univer', ['sheet', 'docx']));
  // 行段：从 `.skc_cards` 到事实表。
  const rowsHtml = rowsOf(html);
  assert.equal(rowsHtml.includes('plugin-default'), false, '行段里没有默认插件图形');
  assert.equal(rowsHtml.includes('--skc-avatar-bg'), true, '技能行照旧写 --skc-avatar-bg');
  assert.equal((rowsHtml.match(/style="--skc-avatar-bg:/g) ?? []).length, 2, '两行各一个首字母头像');
  assert.deepEqual(
    // 状态点也是 `aria-hidden="true"` 的 span，但它是空的（点靠 CSS 上色），所以只取有字的那几个。
    [...rowsHtml.matchAll(/aria-hidden="true">([^<]+)<\/span>/g)].map((match) => match[1]),
    ['S', 'D'],
    '字母跟随技能名（sheet / docx）',
  );
  assert.equal((html.match(/data-artwork="plugin-default"/g) ?? []).length, 1, '整页恰好一张默认图形（头位那一张）');
  assert.equal(html.includes('data-artwork="plugin-subagent"'), false, '插件页里没有列表行那张 Subagent（两面不混）');

  assert.equal(rowsHtml.includes('skc_pluginIconImg'), false, '行段里没有插件位的 36 覆盖类（技能行仍是 100% 填满）');
  // 头位之外的瓦片不传 artwork：页面里只有头位那一处把默认图形交给视觉单元。
  const headProps = firstTileProps(modules.pluginDetail.PluginDetail({
    block: blockOf('univer', ['sheet', 'docx']), t, rows: new Map(), onBack: () => {}, onToggle: () => {},
  }));
  assert.equal(headProps.artwork === null || headProps.artwork === undefined, false, '头位带 artwork');
  assert.equal(headProps.className, 'detailIcon', '带 artwork 的只有头位那颗（callIcon 行由页面内部渲染，没有这张图）');
});
