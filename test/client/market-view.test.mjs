/**
 * L3 — the market tab rendered to a string: skeleton, cards, detail, confirm, failures.
 *
 * Contract: test/ (what L3 can and cannot prove),
 * docs/contracts/client.md (market components and state machine),
 * docs/contracts/client.md (market tick classes); case ids K38, K39, K47–K49, K52,
 * K54–K56, K79, K83, K84, K100–K108 (K101–K104 pin the U13 refresh split: a page-one
 * re-fetch keeps the list and draws no tail, an append still draws its three placeholders
 * and the "loading more" row; K106–K107 pin the same split for a filter change plus the
 * chip row that must not grow a second placeholder line).
 *
 * The primitives are the documented stub (`test/helpers/primitives-stub.mjs`), so
 * `role="dialog"` here is evidence of prop wiring, not of the host painting. Geometry,
 * dark mode and scroll restoration stay on the real-machine checklist.
 *
 * What this layer *can* prove, and the reason it exists: which of the six screens the
 * panel picks for a given store state, and that the two tabs cannot borrow each
 * other's click affordance (AGENTS.md rule 9).
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createStore } from '../../src/client/app/runtime.ts';
import { ROOT, loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';
import { readClientCss } from '../helpers/skc-css.mjs';
import { collectElements } from '../helpers/dom-tree.mjs';

/** The bundled client page. */
let page;
/** The bundled market card module (exports `MarketIcon`, `InstallAction`). */
let card;
/** The bundled market panel (mounted directly so a click can be fired into it). */
let panel;
/** The bundled confirmation dialogs (identity, so a tree walk can name the seat). */
let confirm;
/** The Chinese translator. */
let t;

before(async () => {
  const modules = await loadClientModules(['page', 'card', 'panel', 'confirm']);
  page = modules.page;
  card = modules.card;
  panel = modules.panel;
  confirm = modules.confirm;
  t = await zhTranslator();
});

/**
 * The non-null children of one rendered tile, flattened.
 *
 * `tileElement` always emits two slots (probe, then letter-or-visible-image), so the first
 * frame is an array and a settled frame may carry a `null` in the probe slot.
 * @param {{props: {children: unknown}}} node - a rendered element.
 * @returns {unknown[]} the children that actually render.
 */
const kidsOf = (node) => [node.props.children].flat().filter((child) => child !== null && child !== undefined);

/** The letter tile the avatar palette gives a title. */
const LETTER = (title) => title.trim().charAt(0).toUpperCase();

/**
 * One market item.
 *
 * The figures follow the real sources: SkillHub reports stars and a popularity score,
 * ClawHub reports neither (so its `saves`/`score` are null, as the normalizer emits them).
 * @param {{id?: string, sourceId?: string, version?: string|null, downloads?: number|null,
 *   saves?: number|null, score?: number|null, author?: string|null}} [options] - overrides.
 * @returns {object} the item.
 */
function item(options = {}) {
  const sourceId = options.sourceId ?? 'skillhub';
  const id = options.id ?? `${sourceId}:ake:dev-god`;
  return {
    sourceId,
    id,
    owner: 'ake',
    slug: id.split(':').at(-1),
    displayName: 'Dev God',
    summary: 'A fixture skill for the market tab.',
    author: options.author === undefined ? 'Ake' : options.author,
    version: options.version === undefined ? '1.0.0' : options.version,
    downloads: options.downloads === undefined ? 12 : options.downloads,
    saves: options.saves === undefined ? (sourceId === 'skillhub' ? 99 : null) : options.saves,
    score: options.score === undefined ? (sourceId === 'skillhub' ? 55385 : null) : options.score,
    updatedAt: null,
    category: 'dev-tools',
    packageKind: sourceId === 'clawhub' ? 'zip' : 'files',
  };
}

/** A bounded ListPayload for the installed tab (the market tab ignores it). */
const LIST_PAYLOAD = {
  groups: [
    { key: 'builtin', skills: [] },
    { key: 'local', skills: [] },
    { key: 'installed', skills: [] },
  ],
  counts: { total: 0, disabled: 0, excluded: 0 },
  complete: true,
  diagnostics: [],
  cwd: '/work',
};

/** An API stub: nothing here may be called by a string render. */
const API_STUB = {
  list: async () => LIST_PAYLOAD,
  toggle: async () => {},
  toggleProvider: async () => {},
  marketBootstrap: async () => ({ sources: [], categories: [], categoriesOk: true }),
  marketList: async () => ({ items: [], next: null }),
  marketDetail: async () => null,
  marketInstalled: async () => ({ items: {}, readable: true }),
  marketInstall: async () => ({}),
};

/**
 * Render the page for one store, as it stands.
 * @param {object} store - a store (or a lookalike) to render.
 * @returns {string} the markup.
 */
function renderStore(store) {
  return renderToStaticMarkup(createElement(page.SkillsPage, { store, api: API_STUB, t }));
}

/** Render one already-seeded store in the optional grid view via the persisted key. */
function renderStoreGrid(store) {
  const previous = globalThis.window;
  globalThis.window = {
    ...(previous ?? {}),
    localStorage: {
      getItem: (key) => (key === 'dsh.skill-panel.market-view' ? 'grid' : null),
      setItem: () => {},
    },
  };
  try {
    return renderStore(store);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

/**
 * A store parked on the market tab, ready to be seeded.
 * @param {Function} [seed] - mutates the store before it is returned.
 * @returns {object} the store.
 */
function marketStore(seed) {
  const store = createStore();
  store.actions.ready(LIST_PAYLOAD);
  store.actions.setTab('market');
  if (typeof seed === 'function') seed(store);
  return store;
}

/**
 * Render the page on the market tab with a seeded store.
 * @param {Function} [seed] - mutates the store before rendering.
 * @returns {string} the markup.
 */
function renderMarket(seed) {
  // Existing card/grid cases opt into the optional grid view through the persisted key;
  // the list view's default behavior is covered by renderMarketList and the phase-3 cases.
  const previous = globalThis.window;
  globalThis.window = {
    ...(previous ?? {}),
    localStorage: {
      getItem: (key) => (key === 'dsh.skill-panel.market-view' ? 'grid' : null),
      setItem: () => {},
    },
  };
  try {
    return renderStore(marketStore(seed));
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

/** Render the market tab in its default list view (no stored preference). */
function renderMarketList(seed) {
  return renderStore(marketStore(seed));
}

/**
 * All captured values of one attribute pattern.
 * @param {string} html - markup.
 * @param {RegExp} pattern - pattern with one capture group.
 * @returns {string[]} the values.
 */
function matches(html, pattern) {
  return [...html.matchAll(pattern)].map((match) => match[1]);
}

/**
 * Every element of an unrendered tree, depth first.
 *
 * A tree from `mountHooks` is a tree of *elements*: a component element is a leaf here (its
 * own children have not been produced yet), which is exactly what lets a test reach the
 * props the panel handed a child - `onConfirm`, `onUpdate` - without a DOM.
 * @param {unknown} node - element, array, or text.
 * @param {object[]} [found] - accumulator.
 * @returns {object[]} the elements.
 */
function elementsOf(node) {
  return collectElements(node);
}

/**
 * The first element matching a predicate.
 * @param {unknown} node - the tree.
 * @param {(element: object) => boolean} predicate - what to look for.
 * @returns {object|null} the element, or null.
 */
function findElement(node, predicate) {
  for (const element of elementsOf(node)) {
    if (predicate(element) === true) return element;
  }
  return null;
}

/**
 * The first element of one bundled component type.
 * @param {unknown} node - the tree.
 * @param {Function} type - the component (from the same bundle, so identity holds).
 * @returns {object|null} the element, or null.
 */
function findByType(node, type) {
  return findElement(node, (element) => element.type === type);
}

/**
 * The first market card of one id.
 * @param {unknown} node - the tree.
 * @param {string} id - the market key.
 * @returns {object|null} the card element, or null.
 */
function findCard(node, id) {
  return findElement(node, (element) => element.type === card.MarketCard && element.props?.item?.id === id);
}

/** Let the pending promise chain of one handler run to completion. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('K38 首屏骨架：分类 chip 占位 + 6 张卡骨架，带 status 播报与 aria-busy', () => {
  const html = renderMarket((store) => {
    store.actions.marketBootLoading();
    store.actions.marketListLoading();
  });
  assert.ok(html.includes('class="skc_marketChips"'), 'chips 占位行存在');
  assert.equal(matches(html, /skc_marketSkeletonChip"/g).length, 6, '六个 chip 占位');
  assert.equal(matches(html, /<li class="skc_marketCard"/g).length, 6, '首屏六张卡骨架');
  assert.equal(matches(html, /skc_marketSkeletonAction"/g).length, 6, '每张骨架卡有一个动作占位');
  assert.equal(matches(html, /skc_marketSkeletonTag"/g).length, 18, '每张骨架卡三枚标签占位（真件的上限）');
  // The action placeholder sits in the head row, exactly where the real button is.
  const skeletonCard = html.slice(html.indexOf('<li class="skc_marketCard"'), html.indexOf('</li>'));
  const headAt = skeletonCard.indexOf('class="skc_marketHead"');
  const bodyAt = skeletonCard.indexOf('class="skc_marketBody"');
  const actionAt = skeletonCard.indexOf('skc_marketSkeletonAction');
  assert.ok(headAt !== -1 && bodyAt !== -1 && actionAt !== -1, '骨架卡也有头部与正文两块');
  assert.ok(headAt < actionAt && actionAt < bodyAt, '动作占位在头部（正文之前），与真件同位置');
  assert.ok(skeletonCard.indexOf('skc_marketSkeletonTag') > bodyAt, '标签占位在正文里');
  const status = /role="status"[^>]*aria-label="([^"]+)"/.exec(html);
  assert.ok(status !== null, '骨架是 status 角色，读屏会播报');
  assert.equal(status[1], '正在读取…', '播报文案来自 market.loading');
  assert.ok(/aria-busy="true"/.test(html), '骨架标了 aria-busy');
  assert.equal(html.includes('data-skc-market-id'), false, '骨架里没有真卡片');
});

test('K38 卡片：头部（头像 + 标题 + 来源图 + 安装）+ 正文（描述 / 标签 / 三段）', () => {
  const html = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [{ id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' }],
      categories: [{ key: 'dev-tools', name: '开发工具' }],
      categoriesOk: true,
    });
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  assert.equal(matches(html, /data-skc-market-id="([^"]+)"/g).length, 1, '一张卡');
  assert.ok(html.includes('data-skc-market-id="skillhub:ake:dev-god"'), '卡片带稳定的市场键');
  assert.ok(html.includes('skc_iconTile'), '头像复用已安装页签的 48px 容器');
  assert.ok(html.includes('skc_marketCardOpen'), '标题按钮是整卡点击的锚点');
  assert.ok(html.includes('aria-label="查看 Dev God 详情"'), '标题按钮有可读名（来自 market.cardOpen）');
  // The badge seat now holds the source's own brand image, not a text Tag.
  assert.equal(html.includes('data-tone'), false, '不再有文字来源 Tag（徽章位改成品牌图）');
  const mark = /<img class="skc_marketSourceMark"[^>]*>/.exec(html);
  assert.ok(mark !== null, '标题行里有来源图形');
  assert.ok(mark[0].includes('src="data:image/png;base64,'), '图形是内联位图（零请求）');
  assert.ok(mark[0].includes('alt=""'), '图形是装饰（读屏不重复播报来源）');
  assert.ok(mark[0].includes('title="SkillHub"'), '悬停可查来源名（来自字典）');
  assert.ok(mark[0].includes('referrerPolicy="no-referrer"'), '与既有 <img> 同口径');
  assert.ok(html.includes('@ake/dev-god'), '作者行是 @owner/slug（market.metaAuthor）');
  assert.ok(html.includes('· v1.0.0'), '作者行第二段是版本（market.metaVersion）');
  assert.ok(html.includes('A fixture skill for the market tab.'), '描述上屏');
  assert.ok(html.includes('aria-label="评分 4.6"'), '第一段是折算后的评分（草图顺序）');
  assert.ok(html.includes('aria-label="下载 12"'), '第二段是下载数');
  assert.ok(html.includes('aria-label="收藏 99"'), '第三段是上游收藏数（stars，不是本地书签）');
  assert.ok(html.includes('>4.6<'), '评分按一位小数显示（5.0 也是 5.0）');
  const cardHtml = html.slice(html.indexOf('class="skc_marketCard"'));
  assert.equal(cardHtml.includes('aria-pressed'), false, '卡片上没有收藏开关了（U5 撤除）');
  assert.ok(html.includes('>安装<'), '头部右侧是「安装」按钮');
});

test('K38 卡片可点只用一个手段：没有 <a>、卡片本身不是按钮、内部不再嵌第二个可点区', () => {
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  const grid = html.slice(html.indexOf('class="skc_marketGrid"'));
  assert.equal(grid.includes('<a '), false, '市场网格里没有任何链接（不是 <a href>）');
  const cardTag = /<li class="skc_marketCard"[^>]*>/.exec(grid);
  assert.ok(cardTag !== null, '找到卡片元素');
  assert.equal(cardTag[0].includes('role="button"'), false, '卡片本身不是按钮（可点性来自 ::after 层）');
  assert.equal(cardTag[0].includes('tabindex'), false, '卡片本身不可聚焦');
  assert.equal(matches(grid, /class="skc_marketCardOpen"/g).length, 1, '整卡点击只有一个锚点');
  assert.equal(
    matches(grid, /<button/g).length,
    2,
    '卡片里恰好两个按钮：详情锚点 + 安装（U5 撤掉收藏，键盘 Tab 顺序即 DOM 顺序）',
  );
  assert.equal(matches(grid, /skc_marketFavorite/g).length, 0, '收藏控件整块消失');
  assert.ok(grid.includes('skc_marketCardEnd'), '动作位独立成格（z-index:1 让它浮在点击层上）');
});

test('K38 已安装 / 安装中 / 失败三态：按钮文案与禁用、行内原因、播报', () => {
  // M2: a ledger row only counts as installed when the route also said where its `SKILL.md`
  // lives (`skillFile`), and a card that advertises no version cannot be compared with it - that
  // pair is the "installed, no version to guess" state this case pins.
  const installedItem = item({ version: null });
  const installedHtml = renderMarket((store) => {
    store.actions.marketInstalledLoaded({
      'skillhub:ake:dev-god': {
        name: 'dev-god',
        version: '1.0.0',
        path: '/tmp/skills/dev-god',
        skillFile: '/tmp/skills/dev-god/SKILL.md',
        exists: true,
      },
    });
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [installedItem], next: null } }],
      merged: [installedItem],
    });
  });
  assert.ok(installedHtml.includes('>已安装<'), '台账说装过时按钮写「已安装」');
  assert.ok(installedHtml.includes('title="已安装到 /tmp/skills/dev-god"'), 'title 给出安装路径');
  assert.match(installedHtml, /aria-label="在我的技能中查看 Dev God"/, '已安装按钮的可读名指向「在我的技能中查看」');
  assert.equal(/<button[^>]*disabled=""[^>]*>已安装</.test(installedHtml), false, '已安装按钮不再禁用，可跨页签打开详情');

  const installingHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
    store.actions.marketInstallStart('skillhub:ake:dev-god');
  });
  assert.ok(installingHtml.includes('>安装中…<'), '安装中按钮写「安装中…」');
  assert.ok(installingHtml.includes('正在安装 Dev God'), '安装中以 status 播报');
  assert.ok(installingHtml.includes('data-state="ongoing"'), '安装中有进行中指示');
  assert.ok(/<button[^>]*disabled=""[^>]*>安装中…</.test(installingHtml), '安装中按钮禁用（防连点）');

  const failedHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
    store.actions.marketInstallFail('skillhub:ake:dev-god', '这个名字已经被占用');
  });
  assert.ok(failedHtml.includes('>重试<'), '失败后按钮写「重试」');
  assert.ok(failedHtml.includes('这个名字已经被占用'), '行内原因上屏');
  assert.ok(/<p class="skc_reason" role="alert">这个名字已经被占用<\/p>/.test(failedHtml), '行内原因是 alert');
});

test('K38 双源卡片：两源各出一张，来源 Tag 各自本地化', () => {
  const skillhubItem = item({ id: 'skillhub:ake:dev-god' });
  const clawhubItem = item({ sourceId: 'clawhub', id: 'clawhub:ivangdavila:design', version: null });
  const html = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [],
      categoriesOk: true,
    });
    store.actions.marketPageAppended({
      pages: [
        { sourceId: 'skillhub', page: { items: [skillhubItem], next: null } },
        { sourceId: 'clawhub', page: { items: [clawhubItem], next: null } },
      ],
      merged: [skillhubItem, clawhubItem],
    });
  });
  assert.equal(matches(html, /data-skc-market-id="([^"]+)"/g).length, 2, '两张卡');
  assert.ok(html.includes('SkillHub') && html.includes('ClawHub'), '两个来源名都本地化了');
  const clawhubCard = html.slice(html.indexOf('data-skc-market-id="clawhub:ivangdavila:design"'));
  assert.equal(clawhubCard.includes('版本'), false, 'ClawHub 没有版本号时不渲染版本段');
});

test('K39 详情：返回面包屑 + 头 + 事实表六行 + 概览 + 文件清单', () => {
  const detailItem = item();
  const html = renderMarket((store) => {
    store.actions.marketBootReady({ sources: [], categories: [{ key: 'dev-tools', name: '开发工具' }], categoriesOk: true });
    store.actions.marketDetailOpen(detailItem);
    store.actions.marketDetailReady({
      item: detailItem,
      overview: 'First line.\n\n## Usage\n\n- one',
      declaredName: 'dev-god',
      nameValid: true,
      installTo: '/Users/me/.dsh/skills/dev-god',
      files: [{ path: 'SKILL.md', size: 2048 }, { path: 'scripts/run.md', size: 40 }],
      filesComplete: true,
    });
  });
  assert.ok(html.includes('data-skc-market-detail="skillhub:ake:dev-god"'), '详情视图带市场键');
  assert.ok(html.includes('class="skc_marketCrumb"'), '有返回面包屑');
  assert.ok(html.includes('发现'), '面包屑文案来自 market.detailBack');
  assert.ok(html.includes('<h3 class="skc_marketDetailTitle">Dev God</h3>'), '详情标题是技能名');
  assert.equal(matches(html, /<dt>([^<]+)<\/dt>/g).length, 6, '事实表恰好六行');
  for (const label of ['来源', '作者', '版本', '下载量', '分类', '安装到']) {
    assert.ok(html.includes(`<dt>${label}</dt>`), `事实表有「${label}」一行`);
  }
  assert.ok(html.includes('<code>/Users/me/.dsh/skills/dev-god</code>'), '安装路径用等宽体');
  assert.ok(html.includes('data-stub-markdown="body"'), '概览交给宿主 markdown 渲染器');
  assert.ok(html.includes('First line.'), '概览正文上屏');
  assert.equal(matches(html, /class="skc_marketFileName"/g).length, 2, '文件清单两行');
  assert.ok(html.includes('2.0KB'), '文件大小用宿主的 fileSizeText');
  assert.ok(html.includes('40B'), '小文件按 B 显示');
  assert.equal(html.includes('class="skc_marketGrid"'), false, '详情替换了网格（不是叠在上面）');
});

test('K39 详情三种失败/空态：加载中、加载失败可重试、无概览与无文件', () => {
  const detailItem = item();
  const loading = renderMarket((store) => {
    store.actions.marketDetailOpen(detailItem);
  });
  assert.ok(loading.includes('正在读取详情'), '加载中给一行说明（market.detailLoading）');

  const failed = renderMarket((store) => {
    store.actions.marketDetailOpen(detailItem);
    store.actions.marketDetailFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' });
  });
  assert.ok(failed.includes('data-stub-failure-notice'), '详情失败走 primitives FailureNotice');
  assert.ok(failed.includes('role="alert"'), '详情失败以 alert 播报');
  assert.ok(failed.includes('读不到这个技能的详情'), '失败提示来自 market.detailError');
  assert.ok(failed.includes('重试'), '详情失败给重试按钮');
  assert.ok(failed.includes('class="skc_marketCrumb"'), '失败时返回仍然可用');

  const sparse = renderMarket((store) => {
    store.actions.marketDetailOpen(detailItem);
    store.actions.marketDetailReady({
      item: detailItem,
      overview: '',
      declaredName: 'dev-god',
      nameValid: true,
      installTo: '/tmp/x',
      files: [],
      filesComplete: true,
    });
  });
  assert.ok(sparse.includes('这个技能没有单独的说明'), '无概览时给说明文案');
  assert.ok(sparse.includes('这个技能的包里没有可列出的文件'), '无文件时给空态文案');

  const badName = renderMarket((store) => {
    store.actions.marketDetailOpen(detailItem);
    store.actions.marketDetailReady({
      item: { ...detailItem, slug: 'design' },
      overview: 'x',
      declaredName: 'Design',
      nameValid: false,
      installTo: '/Users/me/.dsh/skills',
      files: [],
      filesComplete: true,
    });
  });
  assert.ok(badName.includes('class="skc_marketError"'), '声明名不合规时原地给出提示');
});

test('K39 确认弹窗：dialog 语义 + 标题 + 三项事实 + 第三方提示 + 两个按钮', () => {
  const confirmItem = item();
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [confirmItem], next: null } }],
      merged: [confirmItem],
    });
    store.actions.marketInstallConfirm('skillhub:ake:dev-god');
  });
  assert.ok(html.includes('role="dialog"'), '弹窗是 dialog 角色');
  assert.ok(html.includes('aria-modal="true"'), '弹窗是 modal');
  assert.ok(html.includes('aria-label="安装「Dev God」？"'), '弹窗有可读名（标题同文案）');
  assert.ok(html.includes('class="skc_marketConfirmBody"'), '确认体有自己的容器');
  assert.ok(html.includes('class="skc_marketInstallDialog"'), '安装弹窗宽度走市场刻度');
  assert.equal(matches(html, /<dt>([^<]+)<\/dt>/g).length, 3, '确认表三项（来源/作者/版本，未取详情时没有安装路径）');
  assert.ok(html.includes('第三方'), '有第三方内容提示');
  assert.ok(html.includes('>取消<'), '有取消按钮');
  assert.ok(html.includes('>安装<'), '有确认安装按钮');
  assert.equal(matches(html, /data-skc-market-id=/g).length, 1, '弹窗之外列表仍在原位');
});

test('K38 三类失败态：整页失败、追加失败、搜索无结果', () => {
  // 单源之后「一源失败但另一源照常」这个状态不存在了：那一次请求的失败就是整页失败。
  // 旧的 `skc_marketNotice` 提示条随之删除（`market.partialSource` 键也删了）。
  const wholeFailure = renderMarket((store) => {
    store.actions.marketListFailed({ code: 'E_SOURCE_UNAVAILABLE', message: 'down' });
  });
  assert.ok(wholeFailure.includes('class="skc_marketFailure"'), '请求失败 ⇒ 整页失败容器');
  assert.ok(wholeFailure.includes('无法连接发现源'), '整页失败文案');
  assert.ok(wholeFailure.includes('>重试<'), '整页失败有重试');
  assert.equal(wholeFailure.includes('skc_marketNotice'), false, '不再有「部分源失败」提示条');

  const tailFailure = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    store.actions.marketPageStart();
    store.actions.marketPageFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' });
  });
  assert.ok(tailFailure.includes('class="skc_marketMore"'), '追加失败时尾部给一条');
  assert.ok(tailFailure.includes('data-skc-market-id'), '已加载的卡片不消失');
  assert.ok(tailFailure.includes('加载失败，点此重试'), '追加失败的按钮文案说明可以重试');

  const empty = renderMarket((store) => {
    store.actions.marketCommitKeyword('nothing-matches');
    store.actions.marketPageAppended({ pages: [{ sourceId: 'skillhub', page: { items: [], next: null } }], merged: [] });
  });
  assert.ok(empty.includes('class="skc_marketEmpty"'), '空结果给空态容器');
});

test('K38 空态：搜索无结果带清空、分类为空带复位、all 下不判「来源为空」', () => {
  const search = renderMarket((store) => {
    store.actions.marketCommitKeyword('no-such-skill');
    store.actions.marketPageAppended({ pages: [{ sourceId: 'skillhub', page: { items: [], next: null } }], merged: [] });
  });
  assert.ok(search.includes('没有找到与「no-such-skill」匹配的技能'), '搜索空态回显关键词');
  assert.ok(search.includes('清除搜索'), '搜索空态给「清除搜索」按钮');

  const category = renderMarket((store) => {
    store.actions.marketBootReady({ sources: [], categories: [{ key: 'dev-tools', name: '开发工具' }], categoriesOk: true });
    store.actions.marketSetFilter({ category: 'dev-tools' });
    store.actions.marketPageAppended({ pages: [{ sourceId: 'skillhub', page: { items: [], next: null } }], merged: [] });
  });
  assert.ok(category.includes('这个分类下暂时没有技能'), '分类空态文案');
  assert.ok(category.includes('看全部分类'), '分类空态给复位按钮');

  // Under "all sources" an empty list is not "this source has nothing" (U8).
  const allScope = renderMarket((store) => {
    store.actions.marketPageAppended({ pages: [{ sourceId: 'all', page: { items: [], next: null } }], merged: [] });
  });
  assert.equal(allScope.includes('这个来源还没有技能'), false, 'all 下不说「这个来源还没有技能」');

  const oneScope = renderMarket((store) => {
    store.actions.marketSetFilter({ source: 'clawhub' });
    store.actions.marketPageAppended({ pages: [{ sourceId: 'clawhub', page: { items: [], next: null } }], merged: [] });
  });
  assert.ok(oneScope.includes('class="skc_marketEmptyTitle"'), '选中某个 scope 且为空 ⇒ 有标题');
  assert.equal(oneScope.includes('清除搜索'), false, '来源空态不给清空按钮');
  assert.equal(oneScope.includes('看全部分类'), false, '来源空态不给分类复位按钮');
});

test('K38 到底与追加中：尾部提示与骨架互斥', () => {
  const done = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  assert.ok(done.includes('没有更多了'), '没有下一页时尾部写「没有更多了」');
  assert.equal(matches(done, /<li class="skc_marketCard"/g).length, 1, '到底时不再画尾部骨架');

  const more = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    store.actions.marketPageStart();
  });
  assert.equal(matches(more, /<li class="skc_marketCard"/g).length, 4, '追加中：1 张真卡 + 3 张尾部骨架');
  assert.ok(more.includes('正在加载更多'), '追加中以 status 播报');
  assert.equal(more.includes('没有更多了'), false, '追加中不说到底');
});

test('K38 工具栏：搜索框、来源与排序菜单、分类 chips；ClawHub 也有 chips', () => {
  const skillhub = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [{ key: 'dev-tools', name: '开发工具', count: 137000 }],
      categoriesOk: true,
      total: 2540000,
      countsOk: true,
    });
    // 数字后缀跟界面语言（K54）：这里把语言定成中文，期望值就不再依赖跑测试那台机器的默认语言。
    store.actions.marketLocale('zh');
  });
  assert.ok(skillhub.includes('class="skc_marketToolbar"'), '有工具栏');
  assert.ok(skillhub.includes('placeholder="搜索技能"'), '有搜索框');
  assert.ok(skillhub.includes('aria-label="来源"'), '有来源菜单');
  assert.ok(skillhub.includes('aria-label="排序"'), '有排序菜单');
  assert.ok(skillhub.includes('class="skc_marketChips"'), '有分类 chips 行');
  // 菜单选项只在展开时渲染（Menu 是本组件的 useState），字符串渲染拿到的是锚点上的当前值。
  // 这里断言锚点形状与当前值；点开之后的三个选项由真机抽查覆盖。
  assert.equal(matches(skillhub.slice(skillhub.indexOf('class="skc_marketSection"')), /aria-haspopup="menu"/g).length, 2, '市场工具栏两个锚点声明自己是 menu（来源 / 排序；页头隐藏的添加菜单不算）');
  // U8: the anchor shows the scope, and the default scope is "all sources".
  assert.ok(skillhub.includes('>所有来源<'), '来源锚点显示当前值「所有来源」（默认 scope）');
  assert.ok(skillhub.includes('>排序：默认排序<'), '排序锚点显示前缀+当前值（机器值仍是 recommended）');
  // 分类 chips 上的数字：`total` 挂在「全部」上，`count` 挂在各自 chip 上（K54）。
  assert.equal(matches(skillhub, /class="skc_marketChipCount"/g).length, 2, '「全部」与「开发工具」都带数字');
  assert.ok(skillhub.includes('>254万<'), '「全部」的数字是 total 的紧凑写法（中文界面）');
  assert.ok(skillhub.includes('>14万<'), '分类自己的数字');

  const clawhub = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [{ key: 'dev-tools', name: '开发工具' }],
      categoriesOk: true,
      source: 'clawhub',
    });
    store.actions.marketSetFilter({ source: 'clawhub' });
  });
  assert.ok(clawhub.includes('>ClawHub<'), '切到 ClawHub 后锚点跟着变');
  assert.ok(clawhub.includes('class="skc_marketChips"'), 'U8：ClawHub 顶部也有分类 chips');
  assert.ok(clawhub.includes('>开发工具<'), '分类 chip 照常渲染');

  const unavailable = renderMarket((store) => {
    store.actions.marketBootFallback([{ id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' }]);
  });
  assert.ok(unavailable.includes('class="skc_marketToolbar"'), '失败兜底时仍给搜索与来源（工具栏不依赖 bootstrap）');
  assert.equal(unavailable.includes('class="skc_marketChips"'), false, '没有分类表时不画空的 chips 行');
  assert.ok(unavailable.includes('暂时读不到分类'), '分类不可用时用一行说明代替 chips');
});

test('K47 详情往返不丢已加载页数：返回后卡片数、游标、页数都还在（不重新拉）', () => {
  const first = item({ id: 'skillhub:ake:a' });
  const second = item({ id: 'skillhub:ake:b' });
  const store = createStore();
  store.actions.ready(LIST_PAYLOAD);
  store.actions.setTab('market');
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [first], next: 'c2' } }],
    merged: [first],
  });
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [second], next: 'c3' } }],
    merged: [first, second],
  });
  store.actions.marketSetScroll(640);
  const before = store.getSnapshot().market;
  assert.equal(before.pages, 2, '两页已加载');
  assert.equal(before.cursors.skillhub, 'c3', '游标停在第二页之后');

  store.actions.marketDetailOpen(first);
  store.actions.marketDetailReady({ item: first, overview: 'x', files: [] });
  const detailHtml = renderToStaticMarkup(createElement(page.SkillsPage, { store, api: API_STUB, t }));
  assert.ok(detailHtml.includes('data-skc-market-detail'), '详情替换了网格');
  assert.equal(detailHtml.includes('class="skc_marketGrid"'), false, '详情打开时网格不渲染');

  store.actions.marketDetailClose();
  const after = store.getSnapshot().market;
  assert.equal(after.pages, before.pages, '页数不变');
  assert.deepEqual(after.cursors, before.cursors, '游标不变');
  assert.equal(after.scrollTop, 640, '滚动位置留在 store 里（面板的 effect 用它回位）');
  const backHtml = renderToStaticMarkup(createElement(page.SkillsPage, { store, api: API_STUB, t }));
  assert.equal(matches(backHtml, /data-skc-market-id="([^"]+)"/g).length, 2, '返回后两张卡都还在（没有退回第一页）');
});

test('K48 已安装页签零回归：页头按页签分工，行的可点边界没有借用市场的手段', () => {
  const market = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  const installed = renderToStaticMarkup(createElement(page.SkillsPage, {
    store: (() => {
      const seeded = createStore();
      seeded.actions.ready({
        groups: [
          { key: 'builtin', skills: [{ name: 'office', provider: 'runtime', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store', enabled: true, symlink: false, realPath: null }] },
          { key: 'local', skills: [{ name: 'hand-written', provider: 'filesystem', partition: 'local', path: '/skills/hand-written/SKILL.md', writable: true, readonlyReason: null, enabled: true, symlink: false, realPath: null }] },
          { key: 'installed', skills: [] },
        ],
        counts: { total: 2, disabled: 0, excluded: 0 },
        complete: true,
        diagnostics: [],
        cwd: '/work',
      });
      return seeded;
    })(),
    api: API_STUB,
    t,
  }));

  assert.ok(installed.includes('class="skc_workspace"'), '已安装页签渲染双栏工作区');
  assert.ok(installed.includes('data-skc-sidebar-group='), '已安装页签渲染侧栏分组');
  assert.ok(installed.includes('skc_addPrimary'), '已安装页签有「添加技能」');
  assert.equal(installed.includes('class="skc_marketSection"'), false, '已安装页签不挂载市场面板');
  assert.equal(installed.includes('skc_marketCardOpen'), false, '已安装行没有市场的整卡点击锚点');
  assert.equal(installed.includes('skc_card'), false, '旧卡片类已彻底清掉');
  assert.equal(installed.includes('class="skc_entry"'), true, '行是紧凑的侧栏条目按钮');

  assert.equal(market.includes('class="skc_marketSection"'), true, '市场页签挂载市场面板');
  assert.equal(market.includes('data-skc-sidebar-group='), false, '市场页签不渲染技能侧栏');
});

/**
 * Every market action the store exposes, sorted (U20 收尾：`marketReload` 已删 → 30 个；
 * M14 加 `marketLocale` → 31 个；M2 加 `marketUpdateStart` / `marketInstalledVersion` /
 * `marketUpdateFail` → 34 个；阶段 A 收藏下线，删 `marketFavoritesLoaded` → 33 个）。
 * A closed set on purpose: adding or removing one is a state-machine change and has to
 * be argued for here, not discovered by a count.
 */
const MARKET_ACTIONS = [
  'marketBootFallback',
  'marketBootLoading',
  'marketBootReady',
  'marketClearInstalledDirty',
  'marketCommitKeyword',
  'marketDetailClose',
  'marketDetailFailed',
  'marketDetailOpen',
  'marketDetailReady',
  'marketIconsAttempted',
  'marketIconsReady',
  'marketIconsSeeded',
  'marketInstallCancel',
  'marketInstallConfirm',
  'marketInstallFail',
  'marketInstallOk',
  'marketInstallStart',
  'marketInstalledLoaded',
  'marketInstalledStale',
  'marketInstalledVersion',
  'marketListFailed',
  'marketLocale',
  'marketListLoading',
  'marketNamesReady',
  'marketNamesSeeded',
  'marketPageAppended',
  'marketPageFailed',
  'marketPageStart',
  'marketSetFilter',
  'marketSetInput',
  'marketSetScroll',
  'marketSourcesAdded',
  'marketSourcesBusy',
  'marketSourcesClose',
  'marketSourcesDraft',
  'marketSourcesFail',
  'marketSourcesLoaded',
  'marketSourcesOpen',
  'marketSourcesRemoved',
  'marketSourcesRows',
  'marketUpdateFail',
  'marketUpdateStart',
].sort();

test('K49 市场页头整行工具条 hidden；工具栏刷新走面板回调，store 无市场重载 action', () => {
  // 0.4 页头工具条整行只属于已安装面；阶段3 起市场在自己的 MarketFilters 工具栏提供
  // 刷新按钮（调用面板 refresh 回调），不新增 store action。marketReload 仍不存在。
  const busy = renderMarket((store) => { store.actions.marketListLoading(); });
  assert.match(busy, /<div class="skc_toolbar" hidden="">/, '市场加载中页头工具条整行 hidden（0.4 宿主 hidden={!onInstalled}）');
  assert.equal(busy.includes('class="skc_status"'), false, '市场页签没有状态位');

  const idle = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  assert.match(idle, /<div class="skc_toolbar" hidden="">/, '空闲时页头工具条仍整行 hidden');
  assert.ok(idle.includes('class="skc_marketSection"'), '市场自己的那套栏还在（搜索 / 范围 / 排序）');

  // `marketReload()` 已删（U20 收尾，用户拍板「零调用方的 action 不留」）：`store.actions` 里
  // 不该再有它，页头也不再有它的入口。重取语义改由 `clearedPaging()` 承载（切来源 / 搜索落定 /
  // 面板 effect / 错误态「重试」四条路），所以这半条验的是**语义等价**而不是那个 action。
  const store = marketStore();
  assert.equal('marketReload' in store.actions, false, 'store.actions 里没有 marketReload（已删除）');
  assert.deepEqual(
    Object.keys(store.actions).filter((name) => name.startsWith('market')).sort(),
    MARKET_ACTIONS,
    '市场子状态的 action 清单是闭集（删掉一个就得同轮改这里）',
  );
  store.actions.marketIconsReady({ 'skillhub:ake:pdf': ICON_URL });
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [item()], next: 'c2' } }],
    merged: [item()],
  });
  store.actions.marketDetailOpen(item());
  const before = store.getSnapshot().market;
  store.actions.marketSetFilter({ source: 'clawhub' });
  const after = store.getSnapshot().market;
  assert.equal(after.filters.source, 'clawhub', '来源确实切了（这条断言的前置条件）');
  assert.equal(after.items, before.items, '卡片不重挂（同一数组引用，滚动位置不被甩回顶部）');
  assert.deepEqual(after.icons, before.icons, '图标缓存保留');
  assert.deepEqual(after.iconsTried, before.iconsTried, '「问过没」也保留');
  assert.equal(after.listStatus, 'ready', '有卡片时 listStatus 仍 ready（不闪骨架）');
  assert.equal(after.pages, 0, '分页重置');
  assert.deepEqual(after.cursors, {}, '游标清空');
  assert.deepEqual(after.exhausted, {}, '耗尽标记清空');
  assert.equal(after.detail, null, '详情关闭');
  assert.equal(after.page.status, 'idle', '尾部回 idle（重取第一页不是「追加」）');

  // 这一条正是面板的重取条件（`pages === 0` 且 `listStatus` 不是 loading/error ⇒ loadFirst）。
  store.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 't' });
  store.actions.marketSetFilter({ source: 'skillhub' });
  assert.equal(store.getSnapshot().market.listStatus, 'idle', '空列表上重取回 idle，面板 effect 据此重取第一页');
  assert.equal(store.getSnapshot().market.pages, 0, '分页仍是 0');

  // 整页错误态里的「重试」是面板自己的入口（不是页头）。
  const failed = renderMarket((seeded) => {
    seeded.actions.marketListLoading();
    seeded.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' });
  });
  assert.ok(failed.includes(t('market.retry')), '整页错误态里有「重试」按钮');
  assert.match(failed, /<div class="skc_toolbar" hidden="">/, '错误态页头工具条也整行 hidden');
});

test('K156 切语言后 chips 与详情事实表换列：同一份 categories，store 的 locale 一变就换一种文字', () => {
  // The two columns come from `bootstrap`; which one is read is a store field (`market.locale`,
  // written by `apply` from `ctx.locale`). Rendering the *same* store twice proves the column
  // is read at render time - a mount-time read would keep the first language for ever.
  const store = marketStore((s) => {
    s.actions.marketBootReady({
      sources: [{ id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' }],
      categories: [{ key: 'office-efficiency', name: '办公效率', nameEn: 'Office Efficiency', count: 137000 }],
      categoriesOk: true,
      total: 2540000,
      countsOk: true,
    });
    // One card, so the two count slots are on screen as well as the chips. The figures are
    // picked so no language spells them the same as the chip numbers above.
    const card = item({ downloads: 137000, saves: 12000 });
    s.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [card], next: null } }],
      merged: [card],
    });
    s.actions.marketLocale('zh');
  });

  const zhHtml = renderStoreGrid(store);
  assert.ok(zhHtml.includes('>办公效率<'), '中文界面：分类 chip 读 name');
  assert.equal(zhHtml.includes('Office Efficiency'), false, '中文界面不出现英文列');
  assert.ok(zhHtml.includes('>254万<') && zhHtml.includes('>14万<'), '中文界面：chip 计数用万（全部 = total、分类 = count）');
  assert.ok(zhHtml.includes('>1.2万<'), '中文界面：卡片收藏格同样用万（statSegments 传了 locale）');

  store.actions.marketLocale('en');
  const enHtml = renderStoreGrid(store);
  assert.ok(enHtml.includes('>Office Efficiency<'), '英文界面：同一份数据换成 nameEn');
  assert.equal(enHtml.includes('办公效率'), false, '英文界面不出现中文列');
  assert.equal(enHtml.includes('skc_marketChipCount'), true, '换列不动数量位（数字照旧在）');
  assert.ok(enHtml.includes('>2.5M<') && enHtml.includes('>137K<'), '英文界面：chip 计数换成 2.5M / 137K（K54 的后缀规则随语言）');
  assert.ok(enHtml.includes('>12K<'), '英文界面：卡片收藏格换成 12K');
  assert.equal(enHtml.includes('万'), false, '英文界面一个「万」都没有（chips 与卡片一起换）');

  // The detail fact table reads the same column, so one skill is never named two ways.
  store.actions.marketDetailOpen({ sourceId: 'skillhub', owner: 'ake', slug: 'dev-god', category: 'office-efficiency' });
  store.actions.marketDetailReady({
    item: { sourceId: 'skillhub', owner: 'ake', slug: 'dev-god', category: 'office-efficiency' },
    installTo: '/tmp/skills/dev-god',
  });
  const detailEn = renderStore(store);
  assert.ok(detailEn.includes('Office Efficiency'), '英文界面：详情事实表的分类名同列');
  store.actions.marketLocale('zh');
  const detailZh = renderStore(store);
  assert.ok(detailZh.includes('办公效率'), '切回中文：详情事实表跟着换');
  assert.equal(detailZh.includes('Office Efficiency'), false, '切回中文后英文列退场');
});

/* ------------------------------------------------- K54/K55/K56 · 数量、单源、contain */

test('K54 countsOk:false ⇒ 一个数字都不渲染（chips 照常可点）', () => {
  const html = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [{ key: 'dev-tools', name: '开发工具', count: null }],
      categoriesOk: true,
      total: null,
      countsOk: false,
    });
  });
  assert.equal(html.includes('skc_marketChipCount'), false, '计数不全时整段不渲染数字（不留 0、不留破折号）');
  assert.ok(html.includes('>全部<'), '「全部」chip 仍在');
  assert.ok(html.includes('>开发工具<'), '分类 chip 仍在（数字没了不影响筛选）');
});

test('K55 单源：一次只问一个 scope，默认「所有来源」；切到 ClawHub 仍有分类行', () => {
  const html = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [{ key: 'dev-tools', name: '开发工具' }],
      categoriesOk: true,
      total: 10,
      countsOk: true,
    });
  });
  assert.ok(html.includes('aria-label="来源"'), '来源菜单在');
  assert.ok(html.includes('>所有来源<'), '锚点显示「所有来源」（默认 scope）');
  // 下拉里的选项在展开时渲染；这里断言「能展开」的那两个稳定钩子，选项数量由真机抽查数。
  assert.equal(matches(html.slice(html.indexOf('class="skc_marketSection"')), /aria-haspopup="menu"/g).length, 2, '市场工具栏来源与排序两个 anchor（页头隐藏的添加菜单不算）');

  const claw = renderMarket((store) => {
    store.actions.marketBootReady({
      sources: [
        { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
        { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
        { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
      ],
      categories: [{ key: 'dev-tools', name: '开发工具' }],
      categoriesOk: true,
      total: 10,
      countsOk: true,
    });
    store.actions.marketSetFilter({ source: 'clawhub' });
  });
  assert.ok(claw.includes('>ClawHub<'), '切到 ClawHub 后锚点跟着变');
  assert.ok(claw.includes('class="skc_marketChips"'), 'ClawHub 有分类表 ⇒ 分类行仍在（U8）');
});

test('K56 图标在 48 框内全幅铺满（object-fit: cover），列表与网格统一', async () => {
  const css = readClientCss(ROOT);
  const start = css.indexOf('.skc_marketIconImg{');
  const rule = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(rule, /object-fit: cover/, '图片全幅铺满 48 框（无 6px 白边）');
  assert.match(rule, /width: 100%/, '宽度铺满');
  assert.match(rule, /height: 100%/, '高度铺满');
  // `.skc_marketIconImg` 仍然只是那几条声明：这轮只改了一个取值，没有顺手加东西。
  // 逐条列出来比数分号稳（多一条就红，少一条也红）。
  const declarations = rule
    .slice(rule.indexOf('{') + 1, rule.lastIndexOf('}'))
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  assert.deepEqual(declarations, [
    'border-radius: calc(var(--dsw-radius-lg) - .5px)',
    'width: 100%',
    'height: 100%',
    'object-fit: cover',
    'display: block',
  ], '四条既有声明 + 只把 contain 换成 cover，没有顺手加东西');
});

/* ------------------------------------------------------------------ K52 · MarketIcon */

const ICON_URL = 'https://cdn.skillhub.cn/skill-icons/ake/dev-god.png';
/** Isolated URL for the three-state test: never pre-warmed by earlier first-frame cases. */
const SWITCH_URL = 'https://cdn.example.invalid/market-icon-switch-three-state.png';

test('K52 ① iconUrl 有效：首帧是「隐藏探测图 + 字母」，onLoad 之后同帧换成可见图', () => {
  // R8：瓦片在图标下载期间**不许空**。结构变成
  //   [隐藏探测图(display:none, eager), 字母]  --onLoad-->  [可见图(skc_marketIconImg, lazy)]
  // 探测图与可见图同 src，所以整条链路只发一次请求。
  const mounted = mountHooks(card.MarketIcon, { item: { iconUrl: ICON_URL }, title: 'Dev God' });
  const first = mounted.render();
  assert.equal(first.type, 'span', '外层还是那一个盒子');
  assert.match(first.props.className, /\bskc_iconTile\b/, '外层仍是已安装页签那个 48px 盒子');
  assert.ok(first.props.style['--skc-avatar-bg'], '字母头像的两个变量照旧写在外层（回落时才有底色）');
  assert.equal(first.props['aria-hidden'], 'true', '整个瓦片对读屏隐藏');

  const children = first.props.children;
  assert.equal(Array.isArray(children), true, '首帧两个子节点：探测图 + 字母');
  const [probe, letter] = children;
  assert.equal(probe.type, 'img', '第一个子节点是探测图');
  assert.equal(probe.props.src, ICON_URL, 'src 原样（不做改写、不加参数）');
  assert.equal(probe.props.loading, 'eager', '探测图必须 eager：display:none + lazy 在 Chromium 里根本不加载');
  assert.deepEqual(probe.props.style, { display: 'none' }, '探测图不可见');
  assert.equal(probe.props.className, undefined, '探测图不带可见类（skc_marketIconImg 只给真正显示的那张）');
  assert.equal(probe.props.alt, '', '装饰图 alt 为空');
  assert.equal(typeof probe.props.onLoad, 'function', '加载成功要能切到可见图');
  assert.equal(typeof probe.props.onError, 'function', '加载失败要能回落字母');
  assert.equal(letter, 'D', '同帧仍然画首字母 —— 这一帧不空');

  // SSR 也是同一形态（它不会触发 onload）：markup 里既有探测图也有字母
  const ssr = renderToStaticMarkup(createElement(card.MarketIcon, { item: { iconUrl: ICON_URL }, title: 'Dev God' }));
  assert.ok(ssr.includes(`src="${ICON_URL}"`), 'SSR 也先放探测图');
  assert.match(ssr, /style="display:none"|style="display: none"/, 'SSR 里探测图是隐藏的');
  assert.ok(ssr.includes('>D<'), 'SSR 首帧有字母');
  assert.equal(ssr.includes('skc_marketIconImg'), false, 'SSR 首帧还没有可见图');

  // 探测图加载完成 ⇒ 同一帧换成可见图，字母退场
  probe.props.onLoad();
  const second = mounted.render();
  const secondKids = [second.props.children].flat();
  const images = secondKids.filter((child) => child !== null && typeof child === 'object' && child.type === 'img');
  assert.equal(images.length, 1, '只剩一张图（探测图退场）');
  const visible = images[0];
  assert.match(visible.props.className, /\bskc_marketIconImg\b/, '可见图用市场刻度里的类');
  assert.equal(visible.props.src, ICON_URL, '与探测图同 src（因此只发过一次请求）');
  assert.equal(visible.props.loading, 'lazy', '可见图仍可懒加载');
  assert.equal(visible.props.decoding, 'async', '异步解码');
  assert.equal(visible.props.referrerPolicy, 'no-referrer', '不带 referrer（第三方 CDN）');
  assert.equal(secondKids.includes('D'), false, '有图之后不再画字母');
  assert.match(second.props.className, /\bskc_iconTile\b/, '盒子没换（几何不跳）');
});

test('K52 ① 填满内容盒的四条声明在样式表里（0.5px 描边仍压在图上方）', async () => {
  const css = readClientCss(ROOT);
  const start = css.indexOf('.skc_marketIconImg{');
  assert.notEqual(start, -1, '样式表里有 .skc_marketIconImg 规则');
  const rule = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(rule, /width: 100%/, '宽度填满内容盒');
  assert.match(rule, /height: 100%/, '高度填满内容盒');
  // object-fit 的取值单独由 K56 守（它是「宽幅 logo 不裁切」这条用户反馈的落点）。
  assert.match(rule, /display: block/, '去掉行内元素的基线缝');
  assert.match(rule, /border-radius: calc\(var\(--dsw-radius-lg\) - \.5px\)/, '内圆角 = 外圆角减描边（同心）');

  // 容器那 9 条既有声明不许被这条新规则带偏（K40 的检查只覆盖了整块，这里点名 48px 盒）。
  const boxStart = css.indexOf('.skc_iconTile{');
  const box = css.slice(boxStart, css.indexOf('}', boxStart) + 1);
  assert.match(box, /width: var\(--skc-host-card-icon-size\); height: var\(--skc-host-card-icon-size\)/, '盒子仍是 48×48（取宿主令牌）');
  assert.match(box, /border: \.5px solid/, '描边仍是 0.5px');
  assert.match(box, /background-clip: padding-box/, '底色仍只铺到 padding box（描边不被盖掉）');
  assert.equal(/\.skc_marketIconImg\{[^}]*position: absolute/.test(css), false, '图片不是绝对定位（正常流里填满内容盒）');
});

test('K52 ② iconUrl 为 null：回落首字母头像，没有 <img> 也没有空盒子', () => {
  for (const iconUrl of [null, undefined, '']) {
    const html = renderToStaticMarkup(createElement(card.MarketIcon, {
      item: { iconUrl },
      title: 'dev-god',
    }));
    assert.equal(html.includes('<img'), false, `iconUrl=${JSON.stringify(iconUrl)} 时不渲染图片`);
    assert.ok(html.includes('>D<'), '画首字母（大写）');
    assert.match(html, /class="skc_iconTile(?: skc_undefined)?"/, '仍是同一个盒子');
    assert.ok(html.includes('--skc-avatar-bg'), '底色变量在（字母头像靠它上色）');
    assert.equal(/<span[^>]*><\/span>/.test(html), false, '不存在「空瓦片」形态');
  }
});

test('K52 ③ 同一实例：onLoad 出图，换 URL 后 404 回落字母，换第三张仍能重新尝试', () => {
  const mounted = mountHooks(card.MarketIcon, { item: { iconUrl: SWITCH_URL }, title: 'Dev God' });

  const first = mounted.render();
  const [probe, letter] = first.props.children;
  assert.equal(letter, 'D', '首帧字母在（不空）');
  assert.equal(probe.props.src, SWITCH_URL, '首帧探测的是这条用例独有的 URL');
  probe.props.onLoad();
  const loaded = mounted.render();
  const shown = [loaded.props.children].flat().find((child) => child !== null && typeof child === 'object' && child.type === 'img');
  assert.match(shown.props.className, /\bskc_marketIconImg\b/, 'onLoad 之后是可见图');
  assert.equal(shown.props.src, SWITCH_URL, 'onLoad 之后显示的仍是同一 URL');

  // 同一实例换到另一张图：探测 → 失败 → 只剩字母（字母从头到尾都在，不会出现空瓦片）
  const other = 'https://cdn.skillhub.cn/skill-icons/other/next.png';
  const second = mounted.render({ item: { iconUrl: other }, title: 'Dev God' });
  const [probe2, letter2] = second.props.children;
  assert.equal(probe2.type, 'img', '换 URL 后重新探测');
  assert.equal(probe2.props.src, other, '用的是新 URL');
  assert.equal(letter2, 'D', '探测期间字母仍在');
  probe2.props.onError();
  const failed = mounted.render();
  const failedKids = kidsOf(failed);
  assert.deepEqual(failedKids, ['D'], 'onError 之后只剩首字母，不是空白');
  assert.notEqual(failedKids[0], '', '内容非空（空瓦片比字母更糟）');
  assert.match(failed.props.className, /\bskc_iconTile\b/, '盒子不变（几何不会跳）');
  assert.equal(failed.props.style['--skc-avatar-bg'], first.props.style['--skc-avatar-bg'], '底色与失败前一致');
  assert.equal(JSON.stringify(failed).includes('<img'), false, '这一步没有再渲染 img');

  // 第三张（没见过的）URL：新图有自己的一次机会
  const thirdUrl = 'https://cdn.skillhub.cn/skill-icons/third/three.png';
  const third = mounted.render({ item: { iconUrl: thirdUrl }, title: 'Dev God' });
  const [probe3, letter3] = third.props.children;
  assert.equal(probe3.type, 'img', '没见过的 URL 重新探测');
  assert.equal(probe3.props.src, thirdUrl, 'src 是新地址');
  assert.equal(letter3, 'D', '探测期间字母仍在');
  probe3.props.onLoad();
  const again = mounted.render();
  const againImg = kidsOf(again).find((child) => typeof child === 'object' && child.type === 'img');
  assert.match(againImg.props.className, /\bskc_marketIconImg\b/, '再次 onLoad 仍然能显示');

  // 换回一张**已经加载过**的 URL：组件记得它，直接给可见图（不再探测、不再发请求）
  const back = mounted.render({ item: { iconUrl: thirdUrl }, title: 'Dev God' });
  const backKids = kidsOf(back);
  assert.equal(backKids.filter((child) => typeof child === 'object' && child.type === 'img').length, 1, '已加载过的 URL 只渲染一次');
  assert.match(backKids[0].props.className, /\bskc_marketIconImg\b/, '直接是可见图');
});

test('K52 三态在卡片/详情/确认弹窗里都走同一个组件（同一张图不会一处有一处没有）', () => {
  const withIcon = item();
  // Fresh URL: K52 ①/onLoad warmed ICON_URL in the session-wide icon cache, so an SSR
  // first frame with that URL would now be a visible image instead of a probe + letter.
  const ssrUrl = 'https://cdn.example.invalid/market-icon-three-views.png';
  withIcon.iconUrl = ssrUrl;
  const cardHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [withIcon], next: null } }],
      merged: [withIcon],
    });
  });
  // SSR 不会触发 onload，所以三处都是「隐藏探测图 + 字母」形态；可见图形态由 K52 ①/K70
  // 用 hooks harness 驱动 onLoad 后再断言。这里要的是「三处用的是同一个视觉单元」。
  const probeForm = (html) => html.includes(`src="${ssrUrl}"`) && /style="display:none"|style="display: none"/.test(html) && html.includes('>D<');
  assert.equal(probeForm(cardHtml), true, '卡片上是探测图 + 字母');

  const detailHtml = renderMarket((store) => {
    store.actions.marketDetailOpen(withIcon);
    store.actions.marketDetailReady({
      item: withIcon,
      iconUrl: ssrUrl,
      overview: 'x',
      declaredName: 'dev-god',
      nameValid: true,
      installTo: '/tmp/x',
      files: [],
      filesComplete: true,
    });
  });
  assert.equal(probeForm(detailHtml), true, '详情头也是同一形态（同一个组件）');

  const confirmHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [withIcon], next: null } }],
      merged: [withIcon],
    });
    store.actions.marketInstallConfirm('skillhub:ake:dev-god');
  });
  assert.equal(probeForm(confirmHtml), true, '确认弹窗也一致');

  // 逆行保护（2026-11-18）：内置插件位改画宿主默认图形后，市场面这三处**没有**跟着变——
  // 它们仍是首字母头像 + 100% 填满的图片，不画默认图形、也不带插件位的 36 覆盖类。
  for (const [where, markup] of [['卡片', cardHtml], ['详情头', detailHtml], ['确认弹窗', confirmHtml]]) {
    assert.equal(markup.includes('data-artwork'), false, `${where}不画宿主默认插件图形`);
    assert.equal(markup.includes('skc_pluginIconImg'), false, `${where}的图片不带插件位的 36 覆盖类`);
    assert.equal(markup.includes('skc_pluginBlockIcon'), false, `${where}不带插件块的行内刻度类（40/30）`);
    assert.equal(markup.includes('--skc-avatar-bg'), true, `${where}仍挂粉彩底（首字母头像）`);
  }

  const bare = item({ id: 'clawhub:ake:plain' });
  bare.sourceId = 'clawhub';
  bare.iconUrl = null;
  const plainHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: [bare], next: null } }],
      merged: [bare],
    });
  });
  assert.equal(plainHtml.includes('skc_marketIconImg'), false, 'ClawHub 的卡片不出现可见图');
  const plainTile = plainHtml.slice(plainHtml.indexOf('skc_iconTile'), plainHtml.indexOf('skc_marketCardOpen'));
  assert.equal(plainTile.includes('<img'), false, '瓦片里连探测图都没有（没有 URL 就没有探测）');
  assert.equal(
    matches(plainHtml, /class="skc_marketSourceMark"/g).length,
    1,
    '卡内唯一的 <img> 是来源图形（它不是头像位的图）',
  );
  assert.match(plainHtml, /class="skc_iconTile(?: skc_undefined)?"/, '仍然是同一个盒子画字母');
});

test('K79 缺段：槽位仍在、内容不出现（不显示 0，读屏也读不到）', () => {
  const clawItem = item({ sourceId: 'clawhub', id: 'clawhub:ivangdavila:design', version: null, downloads: 12 });
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: [clawItem], next: null } }],
      merged: [clawItem],
    });
  });
  assert.ok(html.includes('class="skc_marketStats"'), '底行三段仍在（轨道恒在）');
  assert.equal(matches(html, /class="skc_marketStat"/g).length, 3, '仍然恰好三格：缺的那两格是空格，不是不存在');
  assert.ok(html.includes('aria-label="下载 12"'), '有值的那格照常有可读名');
  assert.equal(matches(html, /role="img"/g).length, 1, '只有一格是 role=img（其余两格不是内容）');
  assert.equal(matches(html, /aria-hidden="true"/g).length >= 2, true, '空格对读屏是隐藏的');
  assert.equal(matches(html, /class="skc_marketStatValue"/g).length, 1, '只有一个数值节点（空格里没有数字、没有 0）');
  assert.equal(html.includes('收藏 0'), false, '缺收藏数时不写 0');
  assert.equal(html.includes('评分'), false, '缺评分时整段不出现（连文案都不渲染）');
});

test('K79 三格全缺时整行不渲染（ClawHub 列表条目可能连下载数都没有）', () => {
  const bare = item({
    sourceId: 'clawhub',
    id: 'clawhub:ivangdavila:design',
    version: null,
    downloads: null,
  });
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: [bare], next: null } }],
      merged: [bare],
    });
  });
  assert.equal(html.includes('skc_marketStats'), false, '全缺 ⇒ 整行不渲染（不留三格空白）');
  assert.ok(html.includes('skc_iconTile'), '卡片其余部分照常');
  assert.ok(html.includes('skc_marketCardOpen'), '标题与点击层照常');
});

test('K79 作者行两级：没有 owner/slug 时回落 publisher 名，两段都没有就整行不渲染', () => {
  const publisherOnly = item({ author: 'Ake Studio' });
  publisherOnly.owner = null;
  publisherOnly.slug = null;
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [publisherOnly], next: null } }],
      merged: [publisherOnly],
    });
  });
  assert.ok(html.includes('@Ake Studio'), '回落 publisher 名（@ 前缀来自字典）');

  const nothing = item({ author: null, version: null });
  nothing.owner = null;
  nothing.slug = null;
  const bareHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [nothing], next: null } }],
      merged: [nothing],
    });
  });
  assert.equal(bareHtml.includes('skc_marketMeta'), false, '两段都缺时作者行整行不渲染');
});

test('K79 没有品牌图的来源：不画 <img>、也不留空盒，标题行其余部分照常', () => {
  // A third source added later has no entry in SOURCE_MARKS. The seat must simply not
  // be drawn (no broken image, no empty box that shifts the title), and the two action
  // seats plus the click anchor must be unaffected.
  const future = item({ sourceId: 'future', id: 'future:ake:dev-god' });
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'future', page: { items: [future], next: null } }],
      merged: [future],
    });
  });
  assert.equal(matches(html, /class="skc_marketSourceMark"/g).length, 0, '没有品牌图就不渲染图形位');
  assert.equal(html.includes('<img'), false, '也不留下一个坏图或空 <img>');
  assert.ok(html.includes('skc_marketCardOpen'), '标题锚点照常（整卡仍可点）');
  const futureCard = html.slice(html.indexOf('data-skc-market-id'), html.indexOf('</li>', html.indexOf('data-skc-market-id')));
  assert.equal(futureCard.includes('aria-pressed'), false, '卡片本来就没有收藏控件（U5），更不依赖来源图');
  assert.ok(html.includes('aria-label="下载 12"'), '三段数字照常');
});

test('K79 上游真给 0 就显示 0：缺值与 0 是两件事', () => {
  const zeros = item({ downloads: 0, saves: 0, score: 0 });
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [zeros], next: null } }],
      merged: [zeros],
    });
  });
  assert.ok(html.includes('aria-label="下载 0"'), '下载数 0 是有值的（显示 0，不是缺段）');
  assert.ok(html.includes('aria-label="收藏 0"'), '收藏数 0 同理');
  assert.equal(matches(html, /class="skc_marketStatValue"/g).length, 2, '两个数字节点：0 各自都在');
  assert.equal(html.includes('评分'), false, 'score 0 折算不出评分（4.0 是缺值伪装），整段不出现');
  assert.equal(matches(html, /class="skc_marketStat"/g).length, 3, '轨道仍然是三格（缺的那格留空）');
});

test('K83 标签行：有就渲染成描边 chip（纯文本，不是按钮），没有就整行不渲染', () => {
  const tagged = item();
  tagged.tags = ['代码生成', 'Bug 修复', '后端开发'];
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [tagged], next: null } }],
      merged: [tagged],
    });
  });
  const list = /<ul class="skc_marketTags">([\s\S]*?)<\/ul>/.exec(html);
  assert.ok(list !== null, '标签行是 ul.skc_marketTags');
  assert.equal(matches(list[1], /<li class="skc_marketTag" title="([^"]+)"/g).length, 3, '三枚都是 li，带 title');
  assert.ok(list[1].includes('>代码生成<'), '标签文本是上游原文（不进字典）');
  assert.equal(matches(list[1], /<button|<a[\s>]/g).length, 0, 'chip 不是按钮也不是链接（点了就是进详情）');
  // Order inside the body: description -> tags -> figures.
  const body = html.slice(html.indexOf('class="skc_marketBody"'));
  assert.ok(body.indexOf('skc_marketDesc') < body.indexOf('skc_marketTags'), '标签在描述之后');
  assert.ok(body.indexOf('skc_marketTags') < body.indexOf('skc_marketStats'), '标签在三段之前');

  const bare = item({ id: 'clawhub:ivangdavila:design', sourceId: 'clawhub', version: null });
  bare.tags = [];
  const bareHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: [bare], next: null } }],
      merged: [bare],
    });
  });
  assert.equal(bareHtml.includes('skc_marketTags'), false, '空数组 ⇒ 整行不渲染（不留空行）');
});

test('K84 卡片新结构：头部三件 + 正文三块，卡片里只有两个按钮', () => {
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
      merged: [item()],
    });
  });
  const card = html.slice(html.indexOf('class="skc_marketCard"'));
  const head = card.slice(card.indexOf('class="skc_marketHead"'), card.indexOf('class="skc_marketBody"'));
  // Head order: tile -> main(title row + meta) -> action seat. No source-name Tag, no bookmark.
  assert.ok(head.indexOf('skc_iconTile') < head.indexOf('class="skc_marketMain"'), '图标在头部最前');
  assert.ok(head.indexOf('class="skc_marketMain"') < head.indexOf('class="skc_marketCardEnd"'), '两行块在动作位之前（安装在最右）');
  assert.ok(head.includes('class="skc_marketTitleRow"'), '标题行在 marketMain 里');
  assert.ok(head.includes('class="skc_marketMeta"'), '作者行也在 marketMain 里（与标题同一块）');
  assert.ok(head.includes('class="skc_marketCardEnd"'), '动作位坐在头部');
  assert.equal(head.includes('skc_marketBody'), false, '正文不在头部里');
  // Body is a direct child of the card, not nested inside marketMain.
  const body = card.slice(card.indexOf('class="skc_marketBody"'));
  assert.ok(body.includes('skc_marketDesc'), '正文第一块是描述');
  assert.ok(body.includes('skc_marketStats'), '正文最后一块是三段数字');
  assert.equal(
    matches(card.slice(0, card.indexOf('class="skc_marketBody"')), /class="skc_marketDesc"/g).length,
    0,
    '描述不在头部（头部只有一行 + 作者行）',
  );
  assert.equal(matches(card, /<button/g).length, 2, '整卡两个按钮：详情锚点 + 安装');
  // Three figures in the sketch's order; the ClawHub card proves the slots stay three.
  const order = [...card.matchAll(/aria-label="(评分|下载|收藏) [^"]*"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['评分', '下载', '收藏'], '三段顺序 = 评分 / 下载 / 收藏');
});

test('K84 缺段不左移（新顺序下）：ClawHub 卡是「空 / 下载 / 空」，下载留在第二格', () => {
  // The three slots are fixed positions, so a source that reports only downloads must not
  // shift it into slot one - that is where every SkillHub card draws its rating.
  const claw = item({ sourceId: 'clawhub', id: 'clawhub:ivangdavila:design', version: null, downloads: 12 });
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: [claw], next: null } }],
      merged: [claw],
    });
  });
  const row = /<p class="skc_marketStats">([\s\S]*?)<\/p>/.exec(html);
  assert.ok(row !== null, '三段那一行在');
  const cells = [...row[1].matchAll(/<span class="skc_marketStat"(?: role="img" aria-label="([^"]+)")?/g)];
  assert.equal(cells.length, 3, '轨道恒三格');
  assert.equal(cells[0][1], undefined, '第一格是空格（评分位，ClawHub 没有）');
  assert.equal(cells[1][1], '下载 12', '第二格才是下载数（没有往前挤）');
  assert.equal(cells[2][1], undefined, '第三格是空格（收藏位，ClawHub 没有）');
  assert.ok(html.includes('aria-label="收藏 12"') === false, '下载数不会被写成收藏');
});

test('K84 标签行的两道防御：item.tags 不是数组就当没有；标签文本按原文转义', () => {
  const noTags = item();
  noTags.tags = null;
  const nullHtml = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [noTags], next: null } }],
      merged: [noTags],
    });
  });
  assert.equal(nullHtml.includes('skc_marketTags'), false, 'tags 为 null（不该发生）⇒ 不渲染、也不抛');

  const hostile = item();
  hostile.tags = ['<b>粗</b>', 'a&b'];
  const escaped = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [hostile], next: null } }],
      merged: [hostile],
    });
  });
  assert.equal(escaped.includes('<b>粗</b>'), false, '标签是纯文本，HTML 元字符不会被当成标签');
  assert.ok(escaped.includes('&lt;b&gt;'), '按原文转义后上屏');
  assert.ok(escaped.includes('a&amp;b'), '& 也转义');
  assert.ok(escaped.includes('title="&lt;b&gt;粗&lt;/b&gt;"'), 'title 属性同样转义');
});

test('K84 四态下动作位都待在唯一那一层里：安装按钮始终落在 marketCardEnd 与 marketBody 之间', () => {
  // If a state rendered its button outside the seat wrapper it would fall under the
  // card-wide click layer, and "click install" would open the detail view instead.
  const LABELS = ['安装', '已安装', '安装中…', '重试'];
  const scenes = [
    ['ready', (store) => {}],
    ['installed', (store) => store.actions.marketInstalledLoaded({
      'skillhub:ake:dev-god': { name: 'dev-god', version: '1.0.0', path: '/tmp/skills/dev-god', exists: true },
    })],
    ['installing', (store) => store.actions.marketInstallStart('skillhub:ake:dev-god')],
    ['failed', (store) => store.actions.marketInstallFail('skillhub:ake:dev-god', '这个名字已经被占用')],
  ];
  for (const [state, extra] of scenes) {
    const html = renderMarket((store) => {
      store.actions.marketPageAppended({
        pages: [{ sourceId: 'skillhub', page: { items: [item()], next: null } }],
        merged: [item()],
      });
      extra(store);
    });
    // Scope to the card: the page's own tab label is also "已安装".
    const cardHtml = html.slice(html.indexOf('class="skc_marketCard"'));
    const seatAt = cardHtml.indexOf('class="skc_marketCardEnd"');
    const bodyAt = cardHtml.indexOf('class="skc_marketBody"');
    assert.ok(seatAt !== -1 && bodyAt !== -1, `${state}: 动作位与正文都在`);
    const label = LABELS.find((text) => cardHtml.indexOf(`>${text}<`) > seatAt && cardHtml.indexOf(`>${text}<`) < bodyAt);
    assert.ok(label !== undefined, `${state}: 动作位文案出现在 cardEnd 与 body 之间（在唯一那一层里）`);
    assert.equal(
      matches(cardHtml.slice(0, seatAt), /<button/g).length,
      1,
      `${state}: 头部动作位之前只有标题一个按钮`,
    );
  }
});

test('K100 工具栏恒为三个子元素：加载更多提示挪到列表底部（视觉件 aria-hidden）', () => {
  /** The toolbar's own markup, so its children can be counted and compared. */
  const toolbarOf = (html) => {
    const start = html.indexOf('class="skc_marketToolbar"');
    assert.equal(start > 0, true, '工具栏存在');
    return html.slice(start, html.indexOf('</div>', start) + 6);
  };

  const idle = renderMarket((store) => {
    store.actions.marketPageAppended({ pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }], merged: [item()] });
  });
  const loading = renderMarket((store) => {
    store.actions.marketPageAppended({ pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }], merged: [item()] });
    store.actions.marketPageStart();
  });

  // Five children in host 0.4 order: source menu, search field, sort menu, view switch,
  // and the trailing refresh button. No status dot in the toolbar (a fourth child once
  // narrowed the search box by 21px for the duration of every page load).
  const toolbar = toolbarOf(loading);
  assert.equal(matches(toolbar, /<(span|button) class="[^"]*skc_market(SearchField|Select|ViewSwitch)[^"]*"/g).length, 4,
    '工具栏前四个子元素（来源、搜索框、排序、视图切换）');
  assert.equal(matches(toolbar, /<button type="button" aria-label="刷新"/g).length, 1, '刷新是工具栏第五个、最右端子元素');
  assert.ok(toolbar.indexOf('class="skc_marketViewSwitch"') < toolbar.indexOf('aria-label="刷新"'), '视图切换在刷新之前');
  assert.equal(toolbar.includes('skc_statusWithDot'), false, '工具栏里没有状态圆点');
  assert.equal(toolbar.includes('skc_marketLoadMore'), false, '加载提示不在工具栏里');
  assert.equal(toolbarOf(idle), toolbar, '加载态与空闲态的工具栏逐字相同（搜索框不再忽宽忽窄）');

  // The row itself: after the grid, decorative, and paired with the one live announcement.
  const gridEnd = loading.indexOf('</ul>', loading.indexOf('class="skc_marketGrid"'));
  const rowAt = loading.indexOf('class="skc_marketLoadMore"');
  assert.equal(rowAt > gridEnd, true, '加载更多提示在卡片列表之后');
  const row = loading.slice(loading.lastIndexOf('<', rowAt), loading.indexOf('</div>', rowAt) + 6);
  assert.match(row, /aria-hidden="true"/, '视觉件对屏幕阅读器隐藏（避免与下方播报重复）');
  assert.equal(row.includes('正在加载更多'), true, '文案复用 market.loadingMore');
  assert.equal(
    matches(loading, /role="status"/g).length,
    matches(idle, /role="status"/g).length + 1,
    '只多出那一条 sr-only 播报（视觉件不算）',
  );

  // An empty list loading its first page is the skeleton's job, not this row's.
  const firstPage = renderMarket((store) => {
    store.actions.marketListLoading();
  });
  assert.equal(firstPage.includes('skc_marketLoadMore'), false, '首屏骨架不画这条（items 为空）');
});

test('K100 三个页脚互斥：正在加载 / 追加失败 / 到底，任何时刻只有一条', () => {
  const count = (html, needle) => html.split(needle).length - 1;
  const withOnePage = (store) => store.actions.marketPageAppended({
    pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
    merged: [item()],
  });

  const loading = renderMarket((store) => { withOnePage(store); store.actions.marketPageStart(); });
  const failed = renderMarket((store) => {
    withOnePage(store);
    store.actions.marketPageFailed({ code: 'E_SOURCE_TIMEOUT', message: 'upstream timed out' });
  });
  const ended = renderMarket((store) => store.actions.marketPageAppended({
    pages: [{ sourceId: 'all', page: { items: [item()], next: null } }],
    merged: [item()],
  }));

  assert.equal(count(loading, 'skc_marketLoadMore'), 1, '加载中：一条加载提示');
  assert.equal(count(loading, 'skc_marketMore'), 0, '加载中不出现「没有更多了」/重试');
  assert.equal(count(loading, 'skc_marketFailure'), 0, '加载中不出现失败提示');

  assert.equal(count(failed, 'skc_marketLoadMore'), 0, '失败时加载提示必须消失');
  assert.equal(count(failed, 'skc_marketMore'), 1, '失败时只有那一条重试页脚');
  assert.equal(failed.includes('正在加载更多'), false, '失败页脚里没有加载文案');

  assert.equal(count(ended, 'skc_marketLoadMore'), 0, '到底时没有加载提示');
  assert.equal(count(ended, 'skc_marketMore'), 1, '到底时只有「没有更多了」');
  assert.equal(ended.includes('正在加载更多'), false, '到底文案与加载文案不混');

  // The invariant in one sentence: at most one footer, whichever state the page is in.
  for (const [label, html] of [['加载中', loading], ['失败', failed], ['到底', ended]]) {
    const footers = count(html, 'skc_marketLoadMore') + count(html, 'skc_marketMore');
    assert.equal(footers, 1, `${label}：页脚总数恰好一条`);
  }
});

test('K100 连续触发两次追加：工具栏仍逐字相同，底部仍只有一行提示', () => {
  const toolbarOf = (html) => {
    const start = html.indexOf('class="skc_marketToolbar"');
    return html.slice(start, html.indexOf('</div>', start) + 6);
  };
  const count = (html, needle) => html.split(needle).length - 1;
  const seed = (store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
  };

  const idle = renderMarket(seed);
  // Two scroll-triggered appends in the same frame: the state machine may be asked twice.
  const twice = renderMarket((store) => { seed(store); store.actions.marketPageStart(); store.actions.marketPageStart(); });
  assert.equal(toolbarOf(twice), toolbarOf(idle), '两次追加请求后工具栏依旧逐字相同（搜索框不再抖 21px）');
  assert.equal(count(twice, 'skc_marketLoadMore'), 1, '提示只有一行（不是每触发一次多一行）');

  // The row is a loading state, not a permanent footer: the next answer replaces it.
  const answered = renderMarket((store) => {
    seed(store);
    store.actions.marketPageStart();
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item({ id: 'skillhub:ake:next' })], next: null } }],
      merged: [item(), item({ id: 'skillhub:ake:next' })],
    });
  });
  assert.equal(count(answered, 'skc_marketLoadMore'), 0, '答案到了，加载提示消失');
  assert.equal(count(answered, 'skc_marketMore'), 1, '取而代之是「没有更多了」');

  // And a scope/filter change empties the list: the loading row must not survive it.
  const switched = renderMarket((store) => {
    seed(store);
    store.actions.marketPageStart();
    store.actions.marketSetFilter({ source: 'clawhub' });
  });
  assert.equal(count(switched, 'skc_marketLoadMore'), 0, '切来源清空列表后不画这条（items 已空）');
});

test('K100 无障碍只播报一次：视觉行 aria-hidden，sr-only role="status" 恰好一条且在行外', () => {
  const html = renderMarket((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    store.actions.marketPageStart();
  });

  const at = html.indexOf('class="skc_marketLoadMore"');
  assert.ok(at > 0, '加载行存在');
  const row = html.slice(html.lastIndexOf('<', at), html.indexOf('</div>', at) + 6);
  // The row's own tag carries it; the icon inside carries its own (every svg here does), so
  // the assertion is on the element, not on the count of the attribute in its subtree.
  const rowTag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
  assert.match(rowTag, /aria-hidden="true"/, '视觉行本身 aria-hidden（读屏不念这句话）');
  assert.equal(rowTag.includes('role='), false, '视觉行没有角色（不给读屏第二个入口）');

  const statuses = html.split('role="status"').length - 1;
  assert.equal(statuses, 1, '整页只有一条 role="status"（多于一条就是重复播报）');
  assert.equal(row.includes('role="status"'), false, '播报器不在视觉行里（二者是两件事）');
  assert.ok(
    html.indexOf('role="status"') < at,
    'sr-only 播报在列表之前（加载一开始就能被听到）',
  );
  assert.match(row, /正在加载更多/, '视觉行仍给人看得见的那句话');
});

// ---------------------------------------------------------------------------
// U13 — "refresh jitters". Both a scope pick (`marketSetFilter`) and a keyword
// commit keep `items`, so `listStatus` no longer falls to `idle`: the grid on
// screen is the loading placeholder now. `page.status === 'loading'` therefore
// means two different things, and only an append (`pages > 0`) may grow the
// tail. The four cases below pin that split from the markup side: which of the
// six screens the panel picks, how many placeholder cards it draws, and how
// many live regions it leaves behind.
// ---------------------------------------------------------------------------

/** How many placeholder cards (whole-screen skeleton and tail alike) the markup carries. */
const placeholderCards = (html) => html.split('skc_marketSkeletonAction').length - 1;

/** The whole-screen skeleton's own `role="status"` grid; the tail has no such `<ul>`. */
const hasSkeletonGrid = (html) => /<ul class="[^"]*skc_marketGrid"[^>]*role="status"/.test(html);

test('K101 第一页重取（切来源 / 搜索落定）期间：旧卡片直出，不换整页骨架、也不插尾部占位卡', () => {
  const count = (html, needle) => html.split(needle).length - 1;
  const store = marketStore((it) => {
    it.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    // What a scope pick does, in order: `marketSetFilter` clears the paging (page.jsx 已无
    // 页头刷新，`marketReload()` 随之删除), then the panel's effect notices `pages === 0`
    // and calls `marketListLoading` before the request.
    it.actions.marketSetFilter({ source: 'clawhub' });
    it.actions.marketListLoading();
  });
  const html = renderStore(store);

  // The store side of the same moment: the list is `ready` (so the panel never picks the
  // skeleton) while the page-one request is in flight.
  const market = store.getSnapshot().market;
  assert.equal(market.items.length, 1, '重取后列表还在');
  assert.equal(market.listStatus, 'loading', 'listStatus 是 loading（整页骨架的判据是「loading 且列表为空」）');
  assert.equal(market.page.status, 'loading', '第一页请求确实在飞（否则这条用例什么都没测）');
  assert.equal(market.pages, 0, 'pages 归零：这是重取第一页，不是追加');

  // The markup: real cards, and nothing that would make the document grow.
  assert.equal(count(html, 'data-skc-market-id'), 1, '真卡片留在屏幕上');
  assert.equal(placeholderCards(html), 0, '一张占位卡都没有（既不是整页 6 张，也不是尾部 3 张）');
  assert.equal(hasSkeletonGrid(html), false, '没有换成整页骨架（骨架是带 role=status 的那个 ul）');
  assert.equal(count(html, 'skc_marketLoadMore'), 0, '没有「正在加载更多」这一行（列表高度不变）');
  assert.equal(count(html, 'marketMore'), 0, '也没有到底/重试页脚');
  // The grid is the busy one now: the old cards are still a loading placeholder.
  assert.match(html, /<ul class="[^"]*skc_marketGrid"[^>]*aria-busy="true"/, '网格标了 aria-busy（读屏知道它正在等新数据）');
  assert.match(html, /class="[^"]*skc_marketSection"[^>]*aria-busy="true"/, '整块市场区也是 busy');
  assert.equal(count(html, '正在读取…'), 1, '播报说「正在读取…」（不是「正在加载更多」）');
});

test('K102 追加下一页（pages > 0）期间：尾部 3 张占位卡与「加载更多」行照旧出现（U10 不回退）', () => {
  const count = (html, needle) => html.split(needle).length - 1;
  const store = marketStore((it) => {
    it.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    it.actions.marketPageStart();
  });
  const html = renderStoreGrid(store);
  const market = store.getSnapshot().market;
  assert.equal(market.pages, 1, '已经加载过一页');
  assert.equal(market.page.status, 'loading', '追加请求在飞');

  assert.equal(count(html, 'data-skc-market-id'), 1, '真卡片还在一张（占位卡复用 skc_marketCard 类，不能按类数真卡）');
  assert.equal(placeholderCards(html), 3, '尾部三张占位卡（追加的既有行为）');
  assert.equal(hasSkeletonGrid(html), false, '不是整页骨架：占位卡挂在真列表里');

  // Order: real card, then the three tail cards, then the row - all inside/after the grid.
  const gridAt = html.indexOf('class="skc_marketGrid"');
  const rowAt = html.indexOf('class="skc_marketLoadMore"');
  const gridEnd = html.indexOf('</ul>', gridAt);
  assert.ok(gridAt > 0 && rowAt > gridEnd, '「加载更多」行在列表底部');
  assert.ok(html.indexOf('skc_marketSkeletonAction') < gridEnd, '占位卡在 ul 里（跟着最后一行）');
  assert.equal(count(html, 'skc_marketLoadMore'), 1, '只有一行加载提示');
  assert.equal(count(html, '正在加载更多'), 2, '视觉行 + sr-only 播报各一份（视觉行 aria-hidden）');
});

test('K103 重取与追加互斥：任何一刻 role="status" 最多一条', () => {
  const count = (html, needle) => html.split(needle).length - 1;
  const statuses = (html) => count(html, 'role="status"');
  const onePage = (it) => it.actions.marketPageAppended({
    pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
    merged: [item()],
  });

  // ① 首屏：没有列表，骨架自己播报，面板不再叠一条 sr-only。
  const first = renderMarket((it) => { it.actions.marketListLoading(); });
  assert.equal(placeholderCards(first), 6, '首屏六张骨架（列表为空时才走这条）');
  assert.equal(statuses(first), 1, '首屏只有骨架那一条');
  assert.equal(count(first, 'skc_progressAnnouncement'), 0, '叠加的 sr-only 播报不出现（改前这里是两条）');

  // ② 重取第一页（切来源 / 搜索落定）：列表还在 ⇒ 由 sr-only 播报「正在读取」，骨架不说话。
  const reload = renderMarket((it) => {
    onePage(it);
    it.actions.marketSetFilter({ source: 'clawhub' });
    it.actions.marketListLoading();
  });
  assert.equal(statuses(reload), 1, '重取时恰好一条');
  assert.equal(count(reload, 'skc_progressAnnouncement'), 1, '就是面板那条 sr-only 播报器');
  assert.equal(count(reload, '正在加载更多'), 0, '重取不说「加载更多」');

  // ③ 追加下一页：同样只有一条，说的是「正在加载更多」。
  const append = renderMarket((it) => { onePage(it); it.actions.marketPageStart(); });
  assert.equal(statuses(append), 1, '追加时恰好一条');
  assert.equal(count(append, '正在加载更多'), 2, 'sr-only + 视觉行（视觉行 aria-hidden，不算第二个播报口）');
  assert.equal(append.indexOf('role="status"') < append.indexOf('skc_marketLoadMore'), true, '播报器在视觉行之前');

  // ④ 空闲：一条都没有。
  const idle = renderMarket((it) => { onePage(it); });
  assert.equal(statuses(idle), 0, '空闲时没有播报器');
});

test('K104 搜索重取（关键词落定）期间同样只留旧列表：不插尾部占位卡、不长出一行加载提示', () => {
  const count = (html, needle) => html.split(needle).length - 1;
  const twoItems = [item(), item({ id: 'skillhub:ake:second' })];
  const store = marketStore((it) => {
    it.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: twoItems, next: 'c2' } }],
      merged: twoItems,
    });
    // 搜索：落定关键词（清分页、保留列表），面板 effect 随即重取第一页。
    it.actions.marketCommitKeyword('ui');
    it.actions.marketListLoading();
  });
  const html = renderStore(store);
  const market = store.getSnapshot().market;
  assert.equal(market.keyword, 'ui', '关键词落定（这条用例测的是搜索那条路径）');
  assert.equal(market.items.length, 2, '搜索期间旧结果留着（不闪骨架）');
  assert.equal(market.pages, 0, '搜索把分页归零 ⇒ 尾部不该出现');
  assert.equal(market.page.status, 'loading', '第一页请求在飞');

  assert.equal(count(html, 'data-skc-market-id'), 2, '两张真卡都在');
  assert.equal(placeholderCards(html), 0, '没有尾部三张占位卡（改前这里让文档长高一行）');
  assert.equal(count(html, 'skc_marketLoadMore'), 0, '也没有「正在加载更多」行');
  assert.equal(hasSkeletonGrid(html), false, '不换整页骨架');
  assert.equal(count(html, '正在读取…'), 1, '只有一条「正在读取…」播报');
  assert.equal(count(html, '正在加载更多'), 0, '不混用追加的文案');
});

// ---------------------------------------------------------------------------
// M10 — "切来源/分类/排序也不跳". Same judgement as U13 (`loadingTail` needs `pages > 0`),
// but the filter path adds two things of its own: the count chips must not grow a second,
// placeholder row while the old numbers are still on screen, and the answer must replace
// the whole grid (a page-one fetch merges without `existing`, so no old card survives into
// the new query).
//
// What this layer cannot prove: the landing point. The paint effect writes
// `body.scrollTop = 0` into a real DOM (`useLayoutEffect`), and `renderToStaticMarkup`
// renders nothing (K50/K51 territory). K108 pins the *dependency surface* instead - the
// four fields whose change is the only thing that triggers the write - and the real-machine
// numbers for "waiting is motionless / landing is 0" live in the wip note, not here.
// ---------------------------------------------------------------------------

/** Three scope descriptors, shaped like `bootstrap`'s answer. */
const SCOPES = [
  { id: 'all', labelKey: 'market.source.all', hasCategories: true, packageKind: 'files' },
  { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
  { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
];

/** One category, enough for the chip row to be "visible". */
const CATEGORIES = [{ key: 'dev-tools', name: '开发工具', count: 10 }];

/** A store on the market tab with one page of cards and a boot answer already in. */
function filterStore(extra) {
  return marketStore((it) => {
    it.actions.marketPageAppended({
      pages: [{ sourceId: 'all', page: { items: [item()], next: 'c2' } }],
      merged: [item()],
    });
    it.actions.marketBootReady({ source: 'all', sources: SCOPES, categories: CATEGORIES, categoriesOk: true, total: 100, countsOk: true });
    if (typeof extra === 'function') extra(it);
  });
}

test('K106 换来源的等待期：旧卡直出、不换骨架、不插尾部占位；答案落地整表替换', () => {
  const count = (html, needle) => html.split(needle).length - 1;

  const waiting = filterStore((it) => {
    // What the panel does after a scope pick: the store restarts paging, its effect calls
    // `marketListLoading` and the request is in flight.
    it.actions.marketSetFilter({ source: 'clawhub' });
    it.actions.marketListLoading();
  });
  const html = renderStore(waiting);
  const market = waiting.getSnapshot().market;
  assert.equal(market.filters.source, 'clawhub', '来源确实换了（这条用例测的是换来源那条路径）');
  assert.equal(market.items.length, 1, '旧卡还在');
  assert.equal(market.pages, 0, '分页归零：这是首屏重取，不是追加');
  assert.equal(market.page.status, 'loading', '请求在飞（否则这条什么都没测）');
  assert.equal(market.categoriesLoading, true, '计数在补拉');

  assert.equal(count(html, 'data-skc-market-id'), 1, '真卡片留在屏幕上');
  assert.equal(placeholderCards(html), 0, '一张占位卡都没有（既不是整页 6 张，也不是尾部 3 张）');
  assert.equal(hasSkeletonGrid(html), false, '没有换成整页骨架');
  assert.equal(count(html, 'skc_marketLoadMore'), 0, '没有「正在加载更多」这一行（高度不变）');
  assert.match(html, /<ul class="[^"]*skc_marketGrid"[^>]*aria-busy="true"/, '网格标了 busy（读屏知道它在等新数据）');
  assert.equal(count(html, 'role="status"'), 1, '整页只有一条播报（筛选态与 U13 的两态互斥）');
  assert.equal(count(html, '正在加载更多'), 0, '重取不说「加载更多」');

  // The answer replaces the grid wholesale: page one is merged without `existing`.
  const answered = filterStore((it) => {
    it.actions.marketSetFilter({ source: 'clawhub' });
    it.actions.marketListLoading();
    const next = [item({ sourceId: 'clawhub', id: 'clawhub:ivan:design', displayName: 'Design Kit' })];
    it.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { items: next, next: null } }],
      merged: next,
    });
  });
  const landed = renderStore(answered);
  assert.equal(count(landed, 'data-skc-market-id'), 1, '答案落地后只有一张卡（不是旧卡 + 新卡）');
  assert.equal(landed.includes('data-skc-market-id="clawhub:ivan:design"'), true, '留下的是新 scope 的卡');
  assert.equal(landed.includes('data-skc-market-id="skillhub:ake:dev-god"'), false, '旧 scope 的卡没有串进新查询');
  assert.equal(placeholderCards(landed), 0, '答案落地后也没有占位卡');
});

test('K107 换来源时 chips 行只有一行：旧数字留着就地换，不再叠一行占位（网格不被推下 42px）', () => {
  const count = (html, needle) => html.split(needle).length - 1;

  // 有 chips 行 + categoriesLoading：不画占位行（改前是真行 + 6 根占位条同屏两行）。
  const switching = filterStore((it) => it.actions.marketSetFilter({ source: 'clawhub' }));
  const html = renderStore(switching);
  assert.equal(switching.getSnapshot().market.categoriesLoading, true, '计数确实在补拉');
  assert.equal(count(html, 'skc_marketSkeletonChip'), 0, '没有 chips 占位条（不再同屏两行）');
  assert.equal(count(html, 'class="skc_marketChips"'), 1, 'chips 行恰好一行');
  assert.match(html, /class="[^"]*skc_marketChips"[^>]*role="group"/, '那一行是真 chip 行（不是骨架）');
  assert.equal(count(html, 'skc_marketChipCount'), 1 + CATEGORIES.length, '旧数字仍在（「全部」+ 各分类），就地等新数字替换');

  // 首屏（还没有 chips 行）才画 chips 骨架——这条既有行为不能被顺手改掉。
  const firstScreen = renderMarket((it) => {
    it.actions.marketBootLoading();
    it.actions.marketListLoading();
  });
  assert.equal(count(firstScreen, 'skc_marketSkeletonChip'), 6, '首屏仍有 6 根 chips 占位条');
  assert.equal(firstScreen.slice(firstScreen.indexOf('class="skc_marketSection"')).includes('role="group"'), false, '首屏市场面板没有真 chip 行（页头隐藏的添加组不算）');
});

/* ---------------------- K38 · M3：刷新失败时，屏上只多一行「这是上次的结果」 ---------------------- */

/** The list the stale cases start from: two cards, one more page behind the cursor. */
const STALE_ITEMS = [item({ id: 'skillhub:ake:alpha' }), item({ id: 'skillhub:ake:beta' })];

/**
 * A store holding one page of results for the current query, then failed a refresh.
 * @param {{empty?: boolean}} [options] - land an empty first page instead.
 * @returns {object} the store, in the post-failure state.
 */
function staleStore(options = {}) {
  return marketStore((store) => {
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: options.empty === true ? [] : STALE_ITEMS, next: 'cursor-2' } }],
      merged: options.empty === true ? [] : STALE_ITEMS,
    });
    store.actions.marketListLoading();
    store.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'upstream timed out' });
  });
}

test('K38 陈旧结果：一行提示 + 上次的卡片，且不出整页错误态、不出尾部「加载失败」', () => {
  const store = staleStore();
  assert.equal(store.getSnapshot().market.listStatus, 'ready', '先确认 store 确实停在「有旧结果」的那条路');
  const html = renderStore(store);

  const banner = /<div class="skc_failure"[^>]*data-skc-market-stale[^>]*>/.exec(html);
  assert.notEqual(banner, null, '陈旧行在，且带着稳定标记（容器是宿主 0.3.0 的失败卡片 .skc_failure）');
  assert.ok(html.includes('刷新失败，请重试'), '那行说的是「刷新失败」（page.refreshError）');
  assert.ok(html.includes('>重试<'), '带一个重试按钮');
  assert.equal(matches(html, /data-skc-market-id="[^"]+"/g).length, 2, '上次的两张卡片都在');
  assert.ok(html.includes('data-skc-market-id="skillhub:ake:alpha"'), '第一张还是上次那张');

  // 反向：这是「旧结果 + 一行提示」，不是整页失败，也不是追加失败。
  assert.equal(html.includes('无法连接发现源'), false, '不出整页错误态文案（market.errorTitle）');
  assert.equal(html.includes('加载失败，点此重试'), false, '不出尾部「加载失败，点此重试」（market.moreFailed，那条专属追加失败）');
  assert.equal(matches(html, /role="alert"/g).length, 0, '整页错误态那一块用的是 role="alert"，这里一个都不该有');
  assert.ok(
    html.includes('<p class="skc_failureText" role="status">刷新失败，请重试</p>'),
    '提示是 status 而不是 alert（读屏当场播报，不抢占）',
  );
  assert.equal(matches(html, /class="skc_failureIcon[^"]*"/g).length, 1, '卡片左上那枚警示图形在（宿主失败卡片的形状）');
  assert.equal(matches(html, /class="skc_failureHead"/g).length, 1, '文案与重试同处一行（.failureHead）');
});

test('K38 陈旧结果下的重取：尾部不画骨架、不画「正在加载更多」，列表留在原位', () => {
  const store = staleStore();
  store.actions.marketListLoading();
  const market = store.getSnapshot().market;
  assert.equal(market.stale !== null, true, '重试期间仍是陈旧态（屏上还是旧结果）');
  assert.equal(market.pages, 0, 'pages 归 0：这是一次第一页请求，不是追加');

  const html = renderStore(store);
  assert.equal(html.includes('正在加载更多'), false, '没有「正在加载更多」这一行');
  assert.equal(matches(html, /skc_marketLoadMore/g).length, 0, '加载更多那一行不在');
  assert.equal(matches(html, /skc_marketSkeletonAction/g).length, 0, '网格尾部没有追加骨架卡');
  assert.equal(matches(html, /data-skc-market-id="[^"]+"/g).length, 2, '旧卡片仍留在屏上（不闪骨架）');
  assert.equal(html.includes('data-skc-market-stale'), true, '提示行还在（这正是重试入口）');
});

test('K38 陈旧结果的重试真的重取第一页：从那一行点「重试」，列表被新答案替换、提示消失', async () => {
  const store = staleStore();
  const calls = [];
  const api = {
    ...API_STUB,
    marketList: async (query) => {
      calls.push(query);
      return { items: [item({ id: 'skillhub:ake:gamma' })], next: null };
    },
  };
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const tree = mounted.render();
  const retry = findElement(tree, (element) => element.props?.children === '重试');
  assert.notEqual(retry, null, '陈旧行里有「重试」按钮');
  retry.props.onClick();
  await new Promise((resolve) => { setTimeout(resolve, 0); });

  assert.equal(calls.length, 1, '一次请求（第一页）');
  assert.equal(calls[0].cursor, undefined, '带的是第一页：cursor 是 undefined（追加会带上游标 cursor-2）');
  assert.equal(calls[0].keyword, '', '还是原来那个查询（没有换筛选）');
  const landed = store.getSnapshot().market;
  assert.equal(landed.stale, null, '答案落地 ⇒ 提示消失');
  assert.equal(landed.pages, 1, '页数从 0 记成 1（没被当成第二页）');
  const html = renderStore(store);
  assert.equal(html.includes('data-skc-market-stale'), false, '屏上不再有陈旧行');
  assert.ok(html.includes('data-skc-market-id="skillhub:ake:gamma"'), '屏上是新答案');
});

/**
 * Drive one UpdateConfirm through confirm → running → outcome and render the settled phase.
 * @param {object} props - UpdateConfirm props (onRun/onClose/t/...).
 * @returns {Promise<string>} the settled dialog markup.
 */
async function renderDialogOutcome(props) {
  const mounted = mountHooks(confirm.UpdateConfirm, props);
  const confirmButton = findElement(mounted.render(), (element) => element.props?.children === '更新' && typeof element.props?.onClick === 'function');
  assert.ok(confirmButton !== null, '确认态有「更新」按钮');
  confirmButton.props.onClick();
  await flush();
  return renderToStaticMarkup(mounted.render());
}

/* ------------- K161 · M2：市场页「已装 ⇒ 更新」的调用链（弹窗 / 一次请求 / 失败分档） ------------- */

/** The one card every K161 case is about. */
const UPDATE_ID = 'skillhub:ake:dev-god';
/** The directory the ledger says this skill occupies. */
const UPDATE_DIR = '/tmp/skills/dev-god';

/**
 * The ledger row `market/installed` would answer for the card above.
 * @param {object} [overrides] - fields to replace.
 * @returns {object} the row.
 */
function ledgerRow(overrides = {}) {
  return {
    name: 'dev-god',
    version: '1.0.0',
    path: UPDATE_DIR,
    skillFile: `${UPDATE_DIR}/SKILL.md`,
    exists: true,
    ...overrides,
  };
}

/**
 * A fake API client that records what the panel asked for.
 * @param {{update?: Function, install?: Function, installed?: Function, list?: Function}} [overrides] - per-route behaviour.
 * @returns {{api: object, calls: object[]}} the client and its call log.
 */
function fakeApi(overrides = {}) {
  const calls = [];
  const api = {
    marketBootstrap: async () => ({ sources: [], categories: [], categoriesOk: true }),
    marketList: async (query) => {
      calls.push(['list', query]);
      return overrides.list === undefined ? { items: [], next: null } : overrides.list();
    },
    marketDetail: async () => null,
    marketInstalled: async () => {
      calls.push(['installed']);
      return overrides.installed === undefined ? { items: {}, readable: true } : overrides.installed();
    },
    marketInstall: async (body) => {
      calls.push(['install', body]);
      if (overrides.install !== undefined) return overrides.install(body);
      return {};
    },
    marketVersions: async (ref) => {
      calls.push(['versions', ref]);
      return { versions: [], total: 0 };
    },
    marketUpdateStream: async (body, onStep) => {
      calls.push(['update', body]);
      if (overrides.update !== undefined) return overrides.update(body, onStep);
      onStep?.('checking');
      onStep?.('removing');
      onStep?.('installing');
      return { name: body.name, path: body.path, version: body.version, from: '1.0.0' };
    },
  };
  return { api, calls };
}

/**
 * A store parked on the market tab with one installed card advertising `version`.
 * @param {{cardVersion?: string|null, ledger?: object|null}} [options] - card version and ledger row.
 * @returns {object} the store.
 */
function updateStore(options = {}) {
  const cardVersion = options.cardVersion === undefined ? '2.0.0' : options.cardVersion;
  const cardItem = item({ version: cardVersion });
  const ledger = options.ledger === undefined ? ledgerRow() : options.ledger;
  return marketStore((store) => {
    if (ledger !== null) store.actions.marketInstalledLoaded({ [UPDATE_ID]: ledger });
    store.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [cardItem], next: null } }],
      merged: [cardItem],
    });
  });
}

/**
 * The card element of the K161 item, as the panel handed it to the card component.
 * @param {object} tree - an unrendered tree from `mountHooks`.
 * @returns {object|null} the element.
 */
const updateCardOf = (tree) => findCard(tree, UPDATE_ID);

test('K161 点「更新」只开更新弹窗：取消零请求，确认后恰好一次 market/update 且 body 分三个来源', async () => {
  const { api, calls } = fakeApi();
  const store = updateStore();
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });

  const cardElement = updateCardOf(mounted.render());
  assert.notEqual(cardElement, null, '卡片在屏上');
  assert.equal(typeof cardElement.props.onUpdate, 'function', '卡片拿到更新入口（不是安装入口）');
  cardElement.props.onUpdate(cardElement.props.item);
  assert.deepEqual(
    store.getSnapshot().market.installs[UPDATE_ID],
    { state: 'confirm', mode: 'update' },
    '座位只开弹窗、并记住是哪一个弹窗',
  );
  assert.equal(calls.length, 0, '到这一刻一个请求都没发（确认之前不发请求）');

  const tree = mounted.render();
  assert.notEqual(findByType(tree, confirm.UpdateConfirm), null, '画的是更新弹窗');
  assert.equal(findByType(tree, confirm.MarketConfirm), null, '不是安装弹窗');

  const html = renderStore(store);
  assert.ok(html.includes('更新 Dev God'), '标题是 detail.updateTitle（更新 {name}）');
  assert.ok(html.includes('将从 1.0.0 更新到 2.0.0'), '正文说清方向（detail.updateDescription 的 {from} → {to}）');
  assert.ok(html.includes('class="skc_updateVersions"'), '版本方向块在弹窗里');
  assert.ok(html.includes('data-old="">1.0.0<') && html.includes('>2.0.0<'), '旧版本标 data-old、新版本并列');
  assert.ok(html.includes('安装来源') && html.includes('SkillHub'), '来源行在弹窗里');
  assert.equal(html.includes(UPDATE_DIR), false, '弹窗不再展示目录（target 已退役）');
  assert.equal(html.includes('技能来自第三方，安装前请确认可信'), false, '更新弹窗不再念一遍首次安装的第三方提示');
  assert.ok(html.includes('>取消<') && html.includes('>更新<'), '两个按钮：取消 / 更新');

  findByType(mounted.render(), confirm.UpdateConfirm).props.onClose();
  assert.equal(UPDATE_ID in store.getSnapshot().market.installs, false, '取消 ⇒ 座位清掉');
  assert.equal(calls.length, 0, '取消 ⇒ 零请求');

  // 再开一次并确认：这一次要真的发出去。
  updateCardOf(mounted.render()).props.onUpdate(cardElement.props.item);
  await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
  await flush();

  const updates = calls.filter(([name]) => name === 'update');
  assert.equal(updates.length, 1, '恰好一次 POST market/update（没有第二次）');
  assert.deepEqual(
    updates[0][1],
    { source: 'skillhub', owner: 'ake', slug: 'dev-god', version: '2.0.0', name: 'dev-god', path: `${UPDATE_DIR}/SKILL.md` },
    'body：身份来自条目、版本取自卡上、name 与 path 取自台账的 skillFile',
  );
  assert.notEqual(updates[0][1].path, UPDATE_DIR, 'path 是 SKILL.md 而不是目录（硬约束 6：先认路径再写）');
  assert.equal(calls.some(([name]) => name === 'versions'), false, '不取 market/versions（版本来自卡上）');
  assert.equal(calls.filter(([name]) => name === 'install').length, 0, '没有回落到安装路由');

 // 详情头是同一个动作位（client.md ）：它拿到的也得是更新入口，否则从详情页出发
  // 会在已装的目录上再点一次「安装」。
  store.actions.marketDetailOpen(cardElement.props.item);
  store.actions.marketDetailReady({ item: cardElement.props.item, installTo: UPDATE_DIR });
  // Found by the props the detail view has always had (爬回 / 重试 / detail), not by the one
  // under test - otherwise the assertion would be looking at its own premise.
  const detail = findElement(
    mounted.render(),
    (element) => typeof element.props?.onBack === 'function'
      && typeof element.props?.onRetry === 'function'
      && element.props?.detail !== undefined,
  );
  assert.notEqual(detail, null, '详情头找得到');
  assert.equal(typeof detail.props.onUpdate, 'function', '详情头也拿到更新入口（同一个动作位）');
});

test('K161 更新成功：先写回版本再推通知，checks 就地记成新版本、页头不会再报「可更新」', async () => {
  // The route answers a version different from the card's, so "which version was written back"
  // is a real question rather than a coincidence.
  const { api, calls } = fakeApi({ update: (body) => ({ name: body.name, path: body.path, version: '2.1.0', from: '1.0.0' }) });
  const real = updateStore();
  const order = [];
  const store = {
    getSnapshot: () => real.getSnapshot(),
    subscribe: real.subscribe,
    actions: new Proxy(real.actions, {
      get(target, prop) {
        const action = target[prop];
        if (typeof action !== 'function') return action;
        return (...args) => {
          order.push({ name: prop, writtenVersion: real.getSnapshot().market.installed?.[UPDATE_ID]?.version ?? null });
          return action.apply(target, args);
        };
      },
    }),
  };
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  updateCardOf(mounted.render()).props.onUpdate(item({ version: '2.0.0' }));
  await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
  await flush();

  const names = order.map((entry) => entry.name);
  const wrote = names.indexOf('marketInstalledVersion');
  const noticed = names.indexOf('updateApplied');
  assert.notEqual(wrote, -1, '写回版本这一步发生了');
  assert.notEqual(noticed, -1, '推通知这一步发生了');
  assert.ok(wrote < noticed, '顺序：先写回 installed[id].version，再 updateApplied（反了页头会短暂报「可更新」）');
  assert.equal(
    order[noticed].writtenVersion,
    '2.1.0',
    'updateApplied 跑的时候台账里已经是新版本（路由答的那个，不是卡上的）',
  );

  const market = real.getSnapshot().market;
  assert.equal(market.installed[UPDATE_ID].version, '2.1.0', '台账版本就是路由答的版本');
  assert.equal(market.installs[UPDATE_ID].state, 'updated', '成功座位是 updated（弹窗停留到点「完成」）');
  assert.equal(market.installs[UPDATE_ID].mode, 'update', '座位记着是更新弹窗');
  assert.equal(market.installs[UPDATE_ID].result?.ok, true, '座位带结构化结果');
  assert.equal(market.installedDirty, true, '已安装页签标脏（下一跳会重扫）');
  const notice = real.getSnapshot().notice;
  assert.equal(notice.kind, 'update-ok', '通知是 update-ok（不是 install-ok）');
  assert.equal(notice.name, 'dev-god', '通知带名字');
  assert.equal(notice.version, '2.1.0', '通知带新版本');
  // 反向：漏记 checks 时，已安装页头会按台账的旧答案报「可更新」。
  assert.equal(real.getSnapshot().checks[UPDATE_ID]?.latest, '2.1.0', 'checks 就地记成新版本（不留旧的「可更新」结论）');

  // 弹窗停留：座位还在，面板仍画 UpdateConfirm；点「完成」才清座位。
  assert.notEqual(findByType(mounted.render(), confirm.UpdateConfirm), null, '成功后弹窗仍开着');
  findByType(mounted.render(), confirm.UpdateConfirm).props.onClose();
  assert.equal(UPDATE_ID in real.getSnapshot().market.installs, false, '点「完成」后座位清掉');
  assert.equal(calls.filter(([name]) => name === 'installed').length, 0, '成功这一路不重读台账');
});

test('K161 已是最新（E_ALREADY_UP_TO_DATE）：不画任何错误行，卡面转「已是最新版本」，checks 照样落', async () => {
  const { api, calls } = fakeApi({
    update: async () => { throw Object.assign(new Error('already up to date'), { code: 'E_ALREADY_UP_TO_DATE' }); },
  });
  const store = updateStore();
  // A previous round's answer: the version window belongs to it and must survive this verdict.
  store.actions.checkLanded([{
    key: UPDATE_ID,
    phase: 'ready',
    candidate: '1.0.0',
    latest: '1.0.0',
    versions: [{ version: '1.0.0', at: null }, { version: '0.9.0', at: null }],
    total: 2,
  }]);
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  updateCardOf(mounted.render()).props.onUpdate(item({ version: '2.0.0' }));
  await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
  await flush();

  const market = store.getSnapshot().market;
  assert.equal(store.getSnapshot().checks[UPDATE_ID].versions.length, 2, '上一次答案里的版本清单被继承（不因这个码清空）');
  assert.equal(store.getSnapshot().checks[UPDATE_ID].total, 2, 'total 也继承');
  const seat = market.installs[UPDATE_ID];
  assert.equal(seat?.state, 'failed', '座位留在弹窗错误态（等用户点「关闭」）');
  assert.equal(seat?.mode, 'update', '座位仍记着更新弹窗');
  assert.equal(seat?.result?.ok, false, '座位带结构化失败结果');
  assert.equal(seat?.result?.code, 'E_ALREADY_UP_TO_DATE', '结果码是 E_ALREADY_UP_TO_DATE');
  assert.equal(market.installed[UPDATE_ID].version, '2.0.0', '台账版本写成卡上那个（服务端确认过就是它）');
  assert.equal(store.getSnapshot().notice, null, '不弹 toast（没有东西被写过）');
  assert.equal(store.getSnapshot().checks[UPDATE_ID]?.latest, '2.0.0', 'checks 也落：漏了页头会一直报「可更新」');
  assert.equal(calls.filter(([name]) => name === 'installed').length, 0, '这个码不在重读集合里');

  // 弹窗错误态：标题「已是最新版本」、说明、不可重试只有「关闭」。
  const dialog = findByType(mounted.render(), confirm.UpdateConfirm);
  assert.notEqual(dialog, null, '弹窗仍开着');
  const dialogHtml = await renderDialogOutcome(dialog.props);
  assert.ok(dialogHtml.includes('已是最新版本'), '弹窗标题是「已是最新版本」');
  assert.ok(dialogHtml.includes('当前已是 2.0.0，无需更新。'), '弹窗说明');
  assert.equal(dialogHtml.includes('>重试<'), false, '不可重试：没有重试按钮');
  assert.ok(dialogHtml.includes('>关闭<'), '只有关闭按钮');

  dialog.props.onClose();
  assert.equal(UPDATE_ID in store.getSnapshot().market.installs, false, '点「关闭」后座位清掉');
  const html = renderStore(store);
  assert.ok(html.includes('>已是最新版本<'), '卡面转「已是最新版本」');
  assert.equal(html.includes('class="skc_reason"'), false, '卡上没有一行错误原因');
  assert.equal(html.includes('操作失败：'), false, '也没有兜底错误句');
});

test('K161 更新失败分档：三个结论句各取自己的 detail.*，防御码按三档取句', async () => {
  const cases = [
    { code: 'E_UPDATE_RESTORED', text: '更新失败，已恢复到 1.0.0', reload: false },
    { code: 'E_UPDATE_LOST', text: '更新失败，技能未安装', reload: true },
    { code: 'E_UPDATE_UNCONFIRMED', text: '无法确认更新结果', reload: true },
 // Three tiers (PM 裁定, 理由见 backend-api.md 的前端表现栏): the two a reader really
    // meets each get their own sentence, the two that only appear when the panel and the Host
    // disagree keep the fallback template (`error.E_UNKNOWN` = `操作失败：{reason}`) - its English
    // `{reason}` is the bug report, and neither deserves a key of its own.
    { code: 'E_NOT_MARKET_INSTALLED', text: '本机这份技能不是从发现源装的，或发现源里这个地址已指向别的技能，因此不能在这里更新', reload: false },
    { code: 'E_BAD_QUERY', text: '请求参数不合规', reload: false },
    { code: 'E_BAD_REQUEST', text: '操作失败：route said no', reload: false },
    { code: 'E_INTERNAL', text: '操作失败：route said no', reload: false },
    { code: 'E_STALE_PATH', text: '技能文件位置已变化，请刷新后重试', reload: true },
    { code: 'E_SYMLINK_READONLY', text: '软链技能只读，未做任何修改', reload: true },
    { code: 'E_NOT_WRITABLE', text: '这个技能没有可写的本地文件', reload: true },
    { code: 'E_NOT_FOUND', text: '这个技能已不存在，请刷新', reload: true },
  ];
  const dictionary = JSON.parse(await readFile(join(ROOT, 'locale', 'zh.json'), 'utf8'));

  for (const entry of cases) {
    const { api, calls } = fakeApi({
      update: async () => { throw Object.assign(new Error('route said no'), { code: entry.code }); },
    });
    const store = updateStore();
    const mounted = mountHooks(panel.MarketPanel, { store, api, t });
    updateCardOf(mounted.render()).props.onUpdate(item({ version: '2.0.0' }));
    await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
    await flush();

    const seat = store.getSnapshot().market.installs[UPDATE_ID];
    assert.equal(seat?.state, 'failed', `${entry.code} ⇒ 失败座位`);
    assert.equal(seat.mode, 'update', `${entry.code} 的失败座位仍记着「更新」（重试不回落到安装）`);
    assert.equal(seat.reason, entry.text, `${entry.code} 的文案`);
    assert.equal(seat.result?.ok, false, `${entry.code} 座位带结构化失败结果`);
    assert.equal(seat.result?.code, entry.code, `${entry.code} 结果码`);

    // 反向：三档各有各的证据。有自己句子的两档不许落兜底句，另两档不许出现任何专属句。
    if (['E_NOT_MARKET_INSTALLED', 'E_BAD_QUERY', 'E_BAD_REQUEST', 'E_INTERNAL'].includes(entry.code)) {
      const ownKey = {
        E_NOT_MARKET_INSTALLED: 'error.E_NOT_MARKET_INSTALLED',
        E_BAD_QUERY: 'error.E_BAD_QUERY',
      }[entry.code] ?? null;
      if (ownKey === null) {
        assert.equal(seat.reason.startsWith('操作失败：'), true, `${entry.code} 只给 error.E_UNKNOWN 的句子`);
      } else {
        assert.equal(seat.reason, dictionary[ownKey], `${entry.code} 给出自己那句 ${ownKey}`);
        assert.equal(seat.reason.startsWith('操作失败：'), false, `${entry.code} 不再落兜底句`);
      }
    }

    const reloaded = calls.filter(([name]) => name === 'installed').length;
    assert.equal(reloaded, entry.reload === true ? 1 : 0, `${entry.code} 之后${entry.reload ? '补' : '不'}一次台账重读`);
    assert.equal(calls.filter(([name]) => name === 'update').length, 1, `${entry.code}：只发了一次请求`);

    const html = renderStore(store);
    assert.ok(html.includes(entry.text), `${entry.code} 的句子上了卡面`);
    assert.equal(html.includes('>已是最新版本<'), false, `${entry.code} 不是「已是最新」`);
  }
});

test('K161 卡面的三个「不发请求」档：卡上无版本 ⇒ 已安装、两侧相等 ⇒ 已是最新版本、无台账 ⇒ 安装', () => {
  const handlers = { install: [], update: [] };
  const action = (market, cardItem) => card.InstallAction({
    item: cardItem,
    market: { ...market, installs: market.installs ?? {} },
    t,
    onInstall: (item) => handlers.install.push(item.slug),
    onUpdate: (item) => handlers.update.push(item.slug),
  });

  // ① 卡上没有版本号：台账有也一样——没有目标版本可请求，卡面就写「已安装」。
  const noVersion = action({ installed: { [UPDATE_ID]: ledgerRow() } }, item({ version: null }));
  assert.equal(noVersion.props.disabled, true, '「已安装」是禁用位');
  assert.equal(noVersion.props.onClick, undefined, '没有 onClick：点不出请求');
  assert.equal(noVersion.props.children, '已安装');
  assert.equal(noVersion.props.title, `已安装到 ${UPDATE_DIR}`, 'title 给台账目录（market.installedTitle）');

  // ② 两侧逐字相等：已是最新，同样零请求。
  const latest = action({ installed: { [UPDATE_ID]: ledgerRow() } }, item({ version: '1.0.0' }));
  assert.equal(latest.props.disabled, true, '「已是最新版本」是禁用位');
  assert.equal(latest.props.onClick, undefined, '没有 onClick');
  assert.equal(latest.props.children, '已是最新版本');

  // ③ 台账没有这一条：可装（走原来的安装确认）。
  const installable = action({ installed: {} }, item({ version: '2.0.0' }));
  assert.equal(installable.props.disabled, false, '可点');
  assert.equal(installable.props.children, '安装');
  installable.props.onClick();
  assert.deepEqual(handlers, { install: ['dev-god'], update: [] }, '点的是安装，不是更新');

  assert.equal(handlers.install.length, 1, '前两档一个手都没动');
});

test('K161 失败态的重试回到更新弹窗（座位带 mode），而不落成「安装」', () => {
  const seen = [];
  const button = (runtime) => card.InstallAction({
    item: item({ version: '2.0.0' }),
    market: { installs: { [UPDATE_ID]: runtime }, installed: { [UPDATE_ID]: ledgerRow() } },
    t,
    onInstall: () => seen.push('install'),
    onUpdate: () => seen.push('update'),
  });

  const update = button({ state: 'failed', reason: '磁盘满了', mode: 'update' });
  assert.equal(update.props.disabled, false, '失败态可点');
  assert.equal(update.props.children, '重试', '文案是「重试」（market.retryInstall）');
  update.props.onClick();
  assert.deepEqual(seen, ['update'], '重试走更新');

  // 反向：安装失败的那一回不带 mode，重试仍走安装（两条路不能混）。
  const install = button({ state: 'failed', reason: '磁盘满了' });
  install.props.onClick();
  assert.deepEqual(seen, ['update', 'install'], '不带 mode 的失败态仍走安装');
});

test('K161 台账没有版本时，更新弹窗把 {from} 写成「未知」（不猜一个版本顶上）', () => {
  const { api } = fakeApi();
  const store = updateStore({ ledger: ledgerRow({ version: null }) });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const cardElement = updateCardOf(mounted.render());
  const view = cardElement.props.market.installed[UPDATE_ID];
  assert.equal(view.version, null, '先确认台账这一行确实没有版本');
  cardElement.props.onUpdate(cardElement.props.item);

  const dialog = findByType(mounted.render(), confirm.UpdateConfirm);
  assert.notEqual(dialog, null, '卡上知道版本、台账不知道 ⇒ 仍然可更新');
  assert.equal(dialog.props.from, '', 'from 是空串（交给组件取「未知」文案）');
  assert.equal(dialog.props.to, '2.0.0', 'to 是卡上那个版本');

  const html = renderStore(store);
  assert.ok(html.includes('data-old="">未知<'), '旧版本位写「未知」（market.factUnknown）');
  assert.ok(html.includes('>2.0.0<'), '新版本位写 2.0.0');
  assert.ok(html.includes('将从 未知 更新到 2.0.0'), '正文也是「未知 → 2.0.0」');
});

test('K161 回滚那句用路由给的 from：台账停在旧值时不冒充「恢复到台账版本」', async () => {
  const { api } = fakeApi({
    update: async () => {
      throw Object.assign(new Error('the swap failed'), {
        code: 'E_UPDATE_RESTORED',
        data: { name: 'dev-god', path: '/tmp/skills/dev-god', from: '0.9.5' },
      });
    },
  });
  // 台账这一行是一次扫描前的答案（1.0.0），盘上实际是 0.9.5：恢复的是后者。
  const store = updateStore();
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  updateCardOf(mounted.render()).props.onUpdate(item({ version: '2.0.0' }));
  await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
  await flush();

  const seat = store.getSnapshot().market.installs[UPDATE_ID];
  assert.equal(seat.reason, '更新失败，已恢复到 0.9.5', '用路由的 data.from，不是台账里的 1.0.0');
  assert.equal(seat.reason.includes('1.0.0'), false, '台账那个旧值不许出现在这句里（它会让人以为盘上回到了 1.0.0）');
  assert.equal(seat.result?.from, '0.9.5', '结构化结果也带路由的 from');
  const dialog = findByType(mounted.render(), confirm.UpdateConfirm);
  const dialogHtml = await renderDialogOutcome(dialog.props);
  assert.ok(dialogHtml.includes('更新失败，已恢复到 0.9.5'), '弹窗标题用路由的 from');
  assert.ok(dialogHtml.includes('2.0.0 安装失败，已重新安装 0.9.5。'), '弹窗说明用路由的 from/to');
});

test('K38 上次成功就是空列表：失败仍是整页错误态，不画「这是上次的结果」（空 ≠ 有结果可留）', () => {
  const store = staleStore({ empty: true });
  assert.equal(store.getSnapshot().market.listStatus, 'error', '没有卡片可回填 ⇒ 整页 error');
  const html = renderStore(store);
  assert.ok(html.includes('无法连接发现源'), '整页错误态文案在（market.errorTitle）');
  assert.equal(html.includes('data-skc-market-stale'), false, '没有陈旧行');
  assert.equal(html.includes('加载失败，点此重试'), false, '也没有尾部那句（那是追加失败专属）');
});

/* ---------- K38 · 落地归属（R2 回归）：迟到的答案整条丢弃，不冒充新查询的结果 ---------- */

/**
 * A promise whose settlement the test decides.
 * @returns {{promise: Promise<object>, resolve: Function, reject: Function}} the handle.
 */
function deferred() {
  let settle;
  let fail;
  const promise = new Promise((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, resolve: settle, reject: fail };
}

/** Two cards, so a list can be told apart from a one-card answer. */
const RACE_ITEMS = [item({ id: 'skillhub:ake:alpha' }), item({ id: 'skillhub:ake:beta' })];

test('K38 迟到成功：查询已变、新请求还没发出 ⇒ 整条丢弃（不换列表、不写新键快照、不清陈旧标记）', async () => {
  const late = deferred();
  const { api } = fakeApi({ list: () => late.promise });
  // 屏上：当前查询有一份成功的结果，随后刷新失败 ⇒ 陈旧态（那一行就是重试入口）。
  const store = marketStore((seed) => {
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: RACE_ITEMS, next: 'cursor-2' } }],
      merged: RACE_ITEMS,
    });
    seed.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'slow' });
  });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const retry = findElement(mounted.render(), (element) => element.props?.children === '重试');
  assert.notEqual(retry, null, '陈旧行里有重试');
  retry.props.onClick(); // 第一页请求发出去（查询 ''）
  store.actions.marketCommitKeyword('b'); // 读者改成 b；b 的请求要等下一次 effect 才发出
  const switched = store.getSnapshot().market;
  assert.equal(switched.stale, null, 'b 是新的查询：陈旧标记随查询切换清掉');

  late.resolve({ items: [item({ id: 'skillhub:ake:late' })], next: 'cursor-late' });
  await flush();

  const after = store.getSnapshot().market;
  assert.equal(after.items, switched.items, 'items 的引用没换：旧答案没有落到屏上');
  assert.deepEqual(after.items.map((entry) => entry.slug), ['alpha', 'beta'], '屏上还是切查询前那一份');
  assert.deepEqual(Object.keys(after.snapshots), ['all|null|recommended|'], '没有凭空写出 b 的快照');
  assert.deepEqual(after.cursors, {}, '旧答案的游标没有写进 b');
  assert.equal(after.page.status, 'idle', '尾部也没被推进');

  const html = renderStore(store);
  assert.equal(html.includes('data-skc-market-id="skillhub:ake:late"'), false, '迟到的卡片没有上屏');
  assert.equal(html.includes('data-skc-market-stale'), false, 'b 没有陈旧行（旧答案不许给它安一个）');
});

test('K38 迟到追加成功：旧查询的追加落地时，正在看的查询的陈旧标记与列表都不许动', async () => {
  const late = deferred();
  const { api } = fakeApi({ list: () => late.promise });
  const store = marketStore((seed) => {
    // 查询 ''：成功过一次（有快照），留一张卡
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item({ id: 'skillhub:ake:alpha' })], next: 'cursor-2' } }],
      merged: [item({ id: 'skillhub:ake:alpha' })],
    });
    // 查询 b：一页结果 + 尾部失败（「加载失败，点此重试」那一行就是追加入口）
    seed.actions.marketCommitKeyword('b');
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [item({ id: 'skillhub:ake:beta' })], next: 'cursor-b' } }],
      merged: [item({ id: 'skillhub:ake:beta' })],
    });
    seed.actions.marketPageFailed({ code: 'E_SOURCE_TIMEOUT', message: 'tail slow' });
  });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const moreFailed = findElement(mounted.render(), (element) => element.props?.children === '加载失败，点此重试');
  assert.notEqual(moreFailed, null, '尾部那一行在');
  moreFailed.props.onClick(); // 追加请求发出去（归属查询 b）

  // 读者回到查询 ''，并且它刷新失败 ⇒ 陈旧态（这一份必须活下来）
  store.actions.marketCommitKeyword('');
  store.actions.marketListFailed({ code: 'E_SOURCE_UNAVAILABLE', message: 'down' });
  const watching = store.getSnapshot().market;
  assert.equal(watching.stale.code, 'E_SOURCE_UNAVAILABLE', '正在看的查询进了陈旧态');

  late.resolve({ items: [item({ id: 'skillhub:ake:late-page' })], next: 'cursor-late' });
  await flush();

  const after = store.getSnapshot().market;
  assert.equal(after.stale, watching.stale, '陈旧标记还是那一条（旧追加的答案不许把它清掉）');
  assert.equal(after.items, watching.items, '列表没被旧追加改写');
  assert.deepEqual(after.cursors, watching.cursors, '游标没被旧追加写回');
  assert.equal(after.page.status, 'idle', '尾部仍是 idle（不是旧查询的 done/more）');
  const html = renderStore(store);
  assert.ok(html.includes('data-skc-market-stale'), '陈旧行还在屏上');
  assert.equal(html.includes('data-skc-market-id="skillhub:ake:late-page"'), false, '旧追加的卡片没上屏');
});

test('K38 迟到失败：查询已变 ⇒ 不进整页错误态，屏上不出现那句错误文案', async () => {
  const late = deferred();
  const { api } = fakeApi({ list: () => late.promise });
  const store = marketStore((seed) => {
    seed.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'first slow' });
  });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const retry = findElement(mounted.render(), (element) => element.props?.children === '重试');
  assert.notEqual(retry, null, '整页错误态里有重试');
  retry.props.onClick(); // 查询 '' 的第一页请求发出去
  store.actions.marketCommitKeyword('b'); // 读者改成 b

  late.reject(Object.assign(new Error('slow'), { code: 'E_SOURCE_TIMEOUT' }));
  await flush();

  const after = store.getSnapshot().market;
  assert.equal(after.listStatus, 'idle', 'b 这一屏还没有结果，也没有失败 ⇒ idle（不是 error）');
  assert.equal(after.page.status, 'idle', '尾部也不是错误');
  const html = renderStore(store);
  assert.equal(html.includes('无法连接发现源'), false, '没有整页错误态文案');
  assert.equal(html.includes('加载失败，点此重试'), false, '也没有尾部那一行');
});

test('K38 迟到追加失败：新查询列表下不出现「加载失败，点此重试」', async () => {
  const late = deferred();
  const { api } = fakeApi({ list: () => late.promise });
  const store = marketStore((seed) => {
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: RACE_ITEMS, next: 'cursor-2' } }],
      merged: RACE_ITEMS,
    });
    seed.actions.marketPageFailed({ code: 'E_SOURCE_TIMEOUT', message: 'tail slow' });
  });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  findElement(mounted.render(), (element) => element.props?.children === '加载失败，点此重试').props.onClick();
  store.actions.marketSetFilter({ category: 'dev-tools' }); // 换分类：新查询，卡片留着

  late.reject(Object.assign(new Error('tail slow'), { code: 'E_SOURCE_TIMEOUT' }));
  await flush();

  const after = store.getSnapshot().market;
  assert.equal(after.page.status, 'idle', '新查询的尾部没被旧查询的失败占据');
  assert.equal(after.items.length, 2, '卡片还在（换查询不换列表）');
  const html = renderStore(store);
  assert.equal(html.includes('加载失败，点此重试'), false, '新列表下面没有那行重试');
});

test('K38 同键竞速：同一查询连发两次第一页，先发的后到 ⇒ 被令牌挡住，屏上是后发的结果', async () => {
  const first = deferred();
  const second = deferred();
  let issued = 0;
  const { api } = fakeApi({
    list: () => {
      issued += 1;
      return issued === 1 ? first.promise : second.promise;
    },
  });
  const store = marketStore((seed) => {
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: RACE_ITEMS, next: 'cursor-2' } }],
      merged: RACE_ITEMS,
    });
    seed.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'slow' });
  });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const retry = findElement(mounted.render(), (element) => element.props?.children === '重试');
  retry.props.onClick(); // 第一次（同一个查询、同一行按钮）
  retry.props.onClick(); // 第二次：读者连点了两下重试
  assert.equal(issued, 2, '两次请求都发出去了（这里要验的是结果归属，不是按钮节流）');

  second.resolve({ items: [item({ id: 'skillhub:ake:second' })], next: null });
  await flush();
  assert.deepEqual(store.getSnapshot().market.items.map((entry) => entry.slug), ['second'], '后发的那次先落地：屏上是它');

  first.resolve({ items: [item({ id: 'skillhub:ake:first' })], next: null });
  await flush();
  assert.deepEqual(
    store.getSnapshot().market.items.map((entry) => entry.slug),
    ['second'],
    '先发的那次迟到：被第一页令牌挡住，没有覆盖新答案',
  );
  assert.equal(renderStore(store).includes('data-skc-market-id="skillhub:ake:first"'), false, '迟到的卡片没上屏');
});

test('K161 装完的卡：写着「已安装」、没有可点的手，这一行永远发不出 market/update', () => {
  const { api, calls } = fakeApi();
  const cardItem = item({ version: null });
  const store = marketStore((seed) => {
    seed.actions.marketPageAppended({
      pages: [{ sourceId: 'skillhub', page: { items: [cardItem], next: null } }],
      merged: [cardItem],
    });
    seed.actions.marketInstallStart(UPDATE_ID);
    seed.actions.marketInstallOk(UPDATE_ID, { name: 'dev-god', path: UPDATE_DIR, version: '1.0.0' });
  });
  // 装完的那一行台账是「五键 + skillFile 未知」，与 Host 形状一致但真值还不知道。
  assert.equal(store.getSnapshot().market.installed[UPDATE_ID].skillFile, null, '先确认这一行确实是「未知」');

  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  assert.notEqual(updateCardOf(mounted.render()), null, '卡片在屏上');
  const action = card.InstallAction({ item: cardItem, market: store.getSnapshot().market, t, onInstall: () => {}, onUpdate: () => {} });
  assert.equal(action.props.disabled, true, '「已安装」是禁用位');
  assert.equal(action.props.onClick, undefined, '没有 onClick —— 这一档没有任何请求路径');
  assert.equal(action.props.children, '已安装', '卡面写「已安装」');
  assert.equal(action.props.title, `已安装到 ${UPDATE_DIR}`, 'title 给台账目录');

  const html = renderStore(store);
  assert.ok(html.includes('>已安装<'), '屏上就是「已安装」');
  assert.equal(html.includes('>安装<'), false, '反向：不是「安装」（那一行缺 skillFile，但座位压着它）');
  assert.equal(html.includes('>更新<'), false, '反向：也不是「更新」');
  assert.equal(calls.some(([name]) => name === 'update'), false, '全程没有一次 market/update 由这一行发出');

  // 再渲染几次（会话里座位一直压着这一行）：仍然零请求 —— 「未知」不会被某次渲染猜成真路径。
  for (let index = 0; index < 3; index += 1) mounted.render();
  assert.equal(calls.some(([name]) => name === 'update'), false, '多次渲染也不会');
});

/* ---------- K161 · 防御码在「安装」与「更新」两条路上必须给同一句（R3 的跨路一致性） ---------- */

/** The English note the fake route puts in `{reason}` — the only Latin text either sentence may carry. */
const ROUTE_NOTE = 'the host refused this body';

/**
 * The reason one failed request leaves on the card, for one verb and one code.
 *
 * `E_NOT_MARKET_INSTALLED` is raised by #16 alone today, so the install leg here is a synthetic
 * failure: what it pins is the *vocabulary* - one code, one sentence, whichever button was
 * pressed - not a refusal #9 can actually produce.
 * @param {'install'|'update'} verb - which route to fail.
 * @param {string} code - the route's `E_*` code.
 * @returns {Promise<{reason: string, seat: object, calls: object[]}>} the card's reason and the seat.
 */
async function failedReasonOf(verb, code) {
  const refuse = async () => { throw Object.assign(new Error(ROUTE_NOTE), { code }); };
  const { api, calls } = fakeApi({ update: refuse, install: refuse });
  // The install leg needs a card with no ledger row (that is what makes its button say "安装");
  // the update leg needs the ledger row, otherwise there is no update to confirm.
  const store = updateStore(verb === 'update' ? {} : { ledger: null });
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });
  const cardElement = updateCardOf(mounted.render());
  if (verb === 'update') {
    cardElement.props.onUpdate(cardElement.props.item);
    await findByType(mounted.render(), confirm.UpdateConfirm).props.onRun();
  } else {
    assert.equal(typeof cardElement.props.onInstall, 'function', '安装卡片拿到安装入口');
    cardElement.props.onInstall(cardElement.props.item);
    const dialog = findByType(mounted.render(), confirm.MarketConfirm);
    assert.notEqual(dialog, null, '画的是安装弹窗');
    dialog.props.onConfirm(cardElement.props.item);
  }
  await flush();
  const seat = store.getSnapshot().market.installs[UPDATE_ID];
  return { reason: seat?.reason ?? null, seat, calls };
}

test('K161 四个防御码：安装与更新两条路给同一句；两个各有自己的话，两个只兜底', async () => {
  const dictionary = JSON.parse(await readFile(join(ROOT, 'locale', 'zh.json'), 'utf8'));
  const cases = [
    { code: 'E_NOT_MARKET_INSTALLED', own: 'error.E_NOT_MARKET_INSTALLED' },
    { code: 'E_BAD_QUERY', own: 'error.E_BAD_QUERY' },
    { code: 'E_BAD_REQUEST', own: null },
    { code: 'E_INTERNAL', own: null },
  ];

  for (const entry of cases) {
    const installed = await failedReasonOf('install', entry.code);
    const updated = await failedReasonOf('update', entry.code);
    assert.equal(installed.seat?.state, 'failed', `${entry.code}：安装这条路落在失败座位`);
    assert.equal(updated.seat?.state, 'failed', `${entry.code}：更新这条路也落在失败座位`);
    assert.equal(
      installed.reason,
      updated.reason,
      `${entry.code} 在两条路上必须说同一句（同一个码两种说法，读者会以为是两件事）`,
    );

    if (entry.own === null) {
      assert.equal(installed.reason, `操作失败：${ROUTE_NOTE}`, `${entry.code} 只给兜底模板（带 {reason}）`);
      // 反向：兜底句里除 {reason} 之外不许再有别的拉丁文字，也不许把码本身贴到读者脸上。
      const withoutReason = installed.reason.split(ROUTE_NOTE).join('');
      assert.equal(/[A-Za-z]/.test(withoutReason), false, `${entry.code}：兜底句除 {reason} 外没有别的英文`);
      assert.equal(installed.reason.includes(entry.code), false, `${entry.code}：不把错误码贴上去`);
      assert.equal(installed.reason.includes('E_UNKNOWN'), false, `${entry.code}：也不贴错误码键名`);
    } else {
      assert.equal(installed.reason, dictionary[entry.own], `${entry.code} 给出字典里那句 ${entry.own}`);
      // 反向：自己的那句话里一个拉丁字母都不该有（否则就是中英混排，读者仍看不懂）。
      assert.equal(/[A-Za-z]/.test(installed.reason), false, `${entry.code} 的专属句没有中英混排`);
      assert.equal(installed.reason.startsWith('操作失败：'), false, `${entry.code} 不再落兜底句`);
    }

    // 两条路各自的请求都只发一次，且没有互相串（安装路不碰 update，更新路不碰 install）。
    assert.equal(installed.calls.filter(([name]) => name === 'install').length, 1, `${entry.code}：安装路一次 install`);
    assert.equal(installed.calls.filter(([name]) => name === 'update').length, 0, `${entry.code}：安装路不碰 update`);
    assert.equal(updated.calls.filter(([name]) => name === 'update').length, 1, `${entry.code}：更新路一次 update`);
    assert.equal(updated.calls.filter(([name]) => name === 'install').length, 0, `${entry.code}：更新路不碰 install`);
  }

  // 反向（座位）：安装失败不带 `mode:'update'`，否则重试会去开更新弹窗——那个技能根本还没装。
  const installSeat = (await failedReasonOf('install', 'E_BAD_QUERY')).seat;
  assert.equal('mode' in installSeat, false, '安装失败的座位没有 mode（重试仍走安装）');
  const updateSeat = (await failedReasonOf('update', 'E_BAD_QUERY')).seat;
  assert.equal(updateSeat.mode, 'update', '更新失败的座位带 mode（重试回到更新弹窗）');
});

/* ------------------ K163 · 漂移端到端（浏览器半部：认领 → 弹窗 → 更新 → 转最新） ------------------ */

/** The card of a renamed skill: the handle on the card is the current one. */
const DRIFT_ID = 'skillhub:indiv-new:dev-god';
/** The identity the ledger recorded at install time (the old handle). */
const DRIFT_LEDGER_ID = 'skillhub:user-old:dev-god';

/**
 * The `claims` table the Host answers for a renamed skill: keyed `source:slug`, carrying the
 * record's own (old) owner and its exact identity.
 * @returns {object} the table.
 */
function driftClaims() {
  return {
    'skillhub:dev-god': {
      ...ledgerRow(),
      owner: 'user-old',
      identity: DRIFT_LEDGER_ID,
    },
  };
}

/**
 * A market-tab store holding the drifted card, the claim, and one installed payload row whose
 * `upstream.owner` is still the old handle (that is what a rescan reports).
 * @param {{checks?: boolean}} [options] - seed the "update available" verdict too.
 * @returns {object} the store.
 */
function driftStore(options = {}) {
  const cardItem = { ...item({ id: DRIFT_ID, version: '2.0.0' }), owner: 'indiv-new' };
  const installedRow = {
    name: 'dev-god',
    description: 'Installed fixture.',
    displayName: null,
    provider: 'filesystem',
    partition: 'installed',
    rule: 'R7',
    confidence: 'high',
    symlink: false,
    path: '/skills/dev-god/SKILL.md',
    realPath: null,
    enabled: true,
    version: '1.0.0',
    upstream: { sourceId: 'skillhub', owner: 'user-old', slug: 'dev-god' },
    writable: true,
    readonlyReason: null,
  };
  const store = createStore();
  store.actions.ready({
    ...LIST_PAYLOAD,
    groups: [
      { key: 'builtin', skills: [] },
      { key: 'local', skills: [] },
      { key: 'installed', skills: [installedRow] },
    ],
  });
  store.actions.setTab('market');
  store.actions.marketInstalledLoaded({}, driftClaims());
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [cardItem], next: null } }],
    merged: [cardItem],
  });
  if (options.checks !== false) {
    store.actions.checkLanded([{
      key: DRIFT_ID,
      phase: 'ready',
      candidate: '2.0.0',
      latest: '2.0.0',
      versions: [{ version: '2.0.0', publishedAt: 1762396800000 }],
      total: 1,
      at: 1000,
      reason: null,
    }]);
  }
  return { store, cardItem };
}

test('K163 漂移端到端：认领让卡片显「更新」→ 弹窗给「作者 A → B」→ 请求送新 handle → 台账与新座位同时落地', async () => {
  const { api, calls } = fakeApi();
  const { store, cardItem } = driftStore();
  const mounted = mountHooks(panel.MarketPanel, { store, api, t });

  // ① 卡面：没有精确键，但有一条认领记录 ⇒ 走更新入口而不是「安装」。
  const cardElement = findCard(mounted.render(), DRIFT_ID);
  assert.notEqual(cardElement, null, '漂移卡在屏上');
  assert.equal(typeof cardElement.props.onUpdate, 'function', '卡片拿到的是更新入口（认领生效）');
  assert.equal(typeof cardElement.props.onInstall, 'function', '安装入口仍在（同一张卡的两个座位）');
  cardElement.props.onUpdate(cardItem);

  // ② 弹窗：事实表里多出「作者 旧 → 新」这一行，值就是两个 handle。
  const dialog = findByType(mounted.render(), confirm.UpdateConfirm);
  assert.notEqual(dialog, null, '点更新只开更新弹窗');
  assert.equal(dialog.props.fromOwner, 'user-old', 'fromOwner 取认领记录里的 owner（台账旧 handle）');
  assert.equal(dialog.props.toOwner, 'indiv-new', 'toOwner 取卡片上的 owner（上游当前 handle）');
  assert.equal(dialog.props.from, '1.0.0', '版本仍取认领记录');
  assert.equal(dialog.props.to, '2.0.0', '目标版本取卡片');
  assert.equal('target' in dialog.props, false, 'target 已退役（弹窗不再展示目录）');
  const dialogHtml = renderToStaticMarkup(createElement(confirm.UpdateConfirm, dialog.props));
  assert.ok(dialogHtml.includes('命名空间已变更：user-old → indiv-new'), '弹窗里有命名空间变更行');

  // ③ 确认：请求带的是**卡片上的** handle，目录三项来自认领记录。
  await dialog.props.onRun();
  await flush();
  const updates = calls.filter(([name]) => name === 'update');
  assert.equal(updates.length, 1, '恰好一次 market/update');
  assert.deepEqual(updates[0][1], {
    source: 'skillhub',
    owner: 'indiv-new',
    slug: 'dev-god',
    version: '2.0.0',
    name: 'dev-god',
    path: `${UPDATE_DIR}/SKILL.md`,
  }, 'owner 是当前 handle（旧 handle 会被上游 404 挡下，永远到不了磁盘）');

  // ④ 落地：精确键写上新版本、认领别名被消费掉、两张 checks 键都记成最新。
  const market = store.getSnapshot().market;
  assert.equal(market.installed[DRIFT_ID]?.version, '2.0.0', '台账按精确键写回新版本');
  assert.equal(market.claims['skillhub:dev-god'], undefined, '认领别名被消费（留着会让下次进页签又读回旧版本）');
  assert.equal(market.installs[DRIFT_ID].state, 'updated', '成功座位是 updated（弹窗停留到点「完成」）');
  findByType(mounted.render(), confirm.UpdateConfirm).props.onClose();
  assert.equal(DRIFT_ID in store.getSnapshot().market.installs, false, '点「完成」后座位清掉');
  assert.equal(store.getSnapshot().checks[DRIFT_ID]?.latest, '2.0.0', '新 identity 的结论写成最新');
  assert.equal(
    store.getSnapshot().checks[DRIFT_LEDGER_ID]?.latest,
    '2.0.0',
    '旧 identity 的结论也写成最新（否则已安装行还挂着「可更新」）',
  );

  // ⑤ 已安装行：payload 里的版本被改写，于是行内标消失（U27 与 U28 在这里握手）。
  const installedHtml = renderToStaticMarkup(createElement(page.SkillsPage, {
    store: (() => { store.actions.setTab('installed'); return store; })(),
    api: API_STUB,
    t,
  }));
  assert.equal(installedHtml.includes('skc_statusTag'), false, '更新之后那一行不再挂「可更新」标');
  assert.equal(installedHtml.includes('>可更新<'), false, '屏上不出现「可更新」三个字');

  // ⑥ 下一次会话（没有运行时座位）：台账已是新版本 ⇒ 卡面直接是「已是最新版本」。
  const fresh = createStore();
  fresh.actions.ready(LIST_PAYLOAD);
  fresh.actions.setTab('market');
  fresh.actions.marketInstalledLoaded({
    [DRIFT_ID]: { ...ledgerRow(), version: '2.0.0' },
  }, {});
  fresh.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [cardItem], next: null } }],
    merged: [cardItem],
  });
  const freshHtml = renderStore(fresh);
  assert.ok(freshHtml.includes('>已是最新版本<'), '重进页签：卡面转「已是最新版本」');
  assert.equal(freshHtml.includes('>更新<'), false, '不再提供更新按钮');
});

test('K163 作者行只在两侧 owner 不同且都知道时出现（未漂移逐字如旧）', () => {
  const equal = renderToStaticMarkup(createElement(confirm.UpdateConfirm, {
    name: 'dev-god',
    sourceId: 'skillhub',
    from: '1.0.0',
    to: '2.0.0',
    fromOwner: 'ake',
    toOwner: 'ake',
    t,
    onRun: async () => ({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' }),
    onClose: () => {},
  }));
  assert.equal(equal.includes('命名空间已变更'), false, '两侧相等 ⇒ 不出现命名空间变更行');

  const missing = renderToStaticMarkup(createElement(confirm.UpdateConfirm, {
    name: 'dev-god',
    sourceId: 'skillhub',
    from: '1.0.0',
    to: '2.0.0',
    fromOwner: '',
    toOwner: 'indiv-new',
    t,
    onRun: async () => ({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' }),
    onClose: () => {},
  }));
  assert.equal(missing.includes('命名空间已变更'), false, '一侧未知 ⇒ 整行不出现');
});
