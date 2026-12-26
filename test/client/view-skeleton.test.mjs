/**
 * L3 — the installed workspace's welcome pane (welcome-pane.jsx), replacing the old
 * list skeleton: 120px artwork, 16/24 title and 14/20 hint in two states.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { injectStyles } from '../../src/client/styles.js';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['welcomePane']);
  t = await zhTranslator();
});

function capturedCss() {
  let captured = '';
  globalThis.document = {
    querySelector: () => null,
    createElement: () => ({
      dataset: {},
      set textContent(value) { captured = value; },
      get textContent() { return captured; },
    }),
    head: { appendChild: () => {} },
  };
  try { injectStyles(); } finally { delete globalThis.document; }
  return captured;
}

const render = (hasSkills) => renderToStaticMarkup(createElement(modules.welcomePane.WelcomePane, { hasSkills, t }));

test('欢迎态（有技能未选中）：96×96 无框柔和插画 + 16/24 主标题 + 14/20 提示', () => {
  const html = render(true);
  assert.match(html, /data-skc-welcome="select"/);
  assert.match(html, /<svg[^>]*viewBox="0 0 96 96"/, '96×96 静态插画');
  assert.match(html, /var\(--dsw-alias-bg-layer-2\)/, '插画用宿主层次令牌');
  assert.match(html, /var\(--dsw-alias-border-l3\)/, '插画用宿主描边令牌');
  assert.match(html, /var\(--dsw-alias-label-tertiary\)/, '插画用宿主文字令牌');
  assert.equal(/<button|<a\b/.test(html), false, '纯静态插画，没有交互元素');
  assert.ok(html.includes(t('welcome.selectTitle')));
  assert.ok(html.includes(t('welcome.selectHint')));
  const css = capturedCss();
  const artwork = /\.skc_welcomeArtwork\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(artwork, /width: 96px; height: 96px/);
  assert.equal(/border\s*:|background\s*:/.test(artwork), false, '无框、无方形底盒');
  assert.match(css, /\.skc_welcomeArtwork > svg\{ display: block; width: 96px; height: 96px \}/);
  assert.match(css, /\.skc_welcomeTitle\{[^}]*font-size: 16px; line-height: 24px/);
  assert.match(css, /\.skc_welcomeHint\{[^}]*font-size: 14px; line-height: 20px/);
});

test('欢迎态（暂无技能）：另一套主/副文案，结构不变', () => {
  const html = render(false);
  assert.match(html, /data-skc-welcome="empty"/);
  assert.ok(html.includes(t('welcome.emptyTitle')));
  assert.ok(html.includes(t('welcome.emptyHint')));
  assert.equal(html.includes(t('welcome.selectTitle')), false, '两态文案不混用');
});

test('欢迎态没有按钮、没有整行点击层（纯提示区）', () => {
  const html = render(true);
  assert.equal(/<button|<a\b/.test(html), false);
  assert.equal(html.includes('skc_card'), false);
});

test('侧栏搜索头：固定透明底线，滚动时切 data-scrolled 不插删分割线 DOM', () => {
  const modules2 = loadClientModules(['sidebarList']);
  return modules2.then(({ sidebarList }) => {
    const tree = mountHooks(sidebarList.SidebarList, {
      t, payload: { groups: [{ key: 'installed', skills: [] }] }, sidebarState: { query: '', expandedGroups: [], scrollTop: 0 },
    }).render();
    const header = (function find(node) {
      if (node === null || node === undefined || typeof node !== 'object') return null;
      if (Array.isArray(node)) return node.map(find).find((value) => value !== null) ?? null;
      if (node.props?.className === 'skc_searchHeader') return node;
      return find(node.props?.children);
    }(tree));
    assert.ok(header !== null, '有搜索头');
    assert.equal(header.props['data-scrolled'], undefined, '未滚动时无 data-scrolled');
    assert.equal(JSON.stringify(tree).includes('skc_searchDivider'), false, '没有动态分割线节点');
  });
});
