/**
 * L3 — the installed workspace's welcome pane (welcome-pane.jsx), replacing the old
 * list skeleton: 120px artwork, 16/24 title and 14/20 hint in two states.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { injectStyles } from '../src/client/styles.js';
import { loadClientModules, zhTranslator } from './helpers/ssr.mjs';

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

test('欢迎态（有技能未选中）：76×76 柔和底板 + 38px 图标 + 16/24 主标题 + 14/20 提示', () => {
  const html = render(true);
  assert.match(html, /data-skc-welcome="select"/);
  assert.match(html, /<svg[^>]*width="38"[^>]*height="38"/, '38px 图标');
  assert.ok(html.includes(t('welcome.selectTitle')));
  assert.ok(html.includes(t('welcome.selectHint')));
  const css = capturedCss();
  assert.match(css, /\.skc_welcomeArtwork\{[^}]*width: 76px; height: 76px/);
  assert.match(css, /\.skc_welcomeArtwork\{[^}]*background: var\(--dsw-alias-bg-layer-2\)/);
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
