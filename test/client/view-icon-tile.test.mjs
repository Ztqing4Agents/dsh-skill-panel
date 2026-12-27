/**
 * L3 — the shared avatar / icon tile (`icon-tile.jsx`): probe-then-image, letter fallback,
 * package artwork, and the 48px market tile. Case ids K68 and K70.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { avatarOf } from '../../src/client/shared/avatar.ts';
import { injectStyles } from '../../src/client/styles.ts';
import { ROOT, loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';

let modules;
let cardModules;
let css;
let t;

before(async () => {
  modules = await loadClientModules(['iconTile']);
  cardModules = await loadClientModules(['card']);
  css = capturedCss();
  t = await zhTranslator();
});

const kidsOf = (node) => [node.props.children].flat().filter((child) => child !== null && child !== undefined);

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

function ruleBody(source, selector) {
  const start = source.indexOf(`${selector}{`);
  assert.notEqual(start, -1, `${selector} 规则存在`);
  return source.slice(start + selector.length + 1, source.indexOf('}', start));
}

test('K68 传 iconUrl ⇒ 首帧探测图 + 字母，onLoad 后可见图；容器是 skc_iconTile，远程图 no-referrer', () => {
  const url = 'api/dsh-skill-panel/market/icons?x=1';
  const mounted = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
  const first = mounted.render();
  const [probe, letter] = kidsOf(first);
  assert.equal(first.props.className, 'skc_iconTile', '根容器是 skc_iconTile（旧的 skc_card* 已清理）');
  assert.equal(first.props['aria-hidden'], 'true');
  assert.equal(probe.props.src, url);
  assert.equal(probe.props.loading, 'eager');
  assert.equal(probe.props.style.display, 'none');
  assert.equal(probe.props.referrerPolicy, 'no-referrer', '探测图也不泄露 referrer');
  assert.equal(letter, 'U');
  probe.props.onLoad();
  const visible = kidsOf(mounted.render())[0];
  assert.equal(visible.type, 'img');
  assert.match(visible.props.className, /\bskc_marketIconImg\b/);
  assert.equal(visible.props.src, url);
  assert.equal(visible.props.alt, '');
  assert.equal(visible.props.referrerPolicy, 'no-referrer', '可见远程图必须 no-referrer');
  assert.equal(/skc_card/.test(renderToStaticMarkup(createElement(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' }))), false);
});

test('K68 不传 iconUrl ⇒ 字母瓦片；容器声明仍是 48 内容盒、不写 box-sizing', () => {
  const html = renderToStaticMarkup(createElement(modules.iconTile.IconTile, { title: 'docx' }));
  const tile = avatarOf('docx');
  assert.ok(html.includes(`--skc-avatar-bg:${tile.bg}`));
  assert.ok(html.includes('>D<'));
  const body = ruleBody(css, '.skc_iconTile');
  for (const declaration of ['width: var(--skc-host-card-icon-size)', 'height: var(--skc-host-card-icon-size)', 'border: .5px solid var(--dsw-alias-border-l3)', 'border-radius: var(--dsw-radius-lg)', 'background-clip: padding-box', 'display: inline-flex']) {
    assert.ok(body.includes(declaration), `容器写了 ${declaration}`);
  }
  assert.equal(/box-sizing\s*:/.test(body), false, '宿主原样 content-box，不写 box-sizing');
  assert.equal(css.includes('.skc_card'), false, '旧 .skc_card* 样式一条不剩');
});

test('K70 MarketIcon 与 IconTile 走同一个视觉单元：首帧字母、onLoad 只剩可见图、onError 回字母', () => {
  const url = 'https://example.invalid/icon.png';
  const first = renderToStaticMarkup(createElement(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' }));
  const market = renderToStaticMarkup(createElement(cardModules.card.MarketIcon, { item: { id: 'skillhub:ake:ui-design', sourceId: 'skillhub', owner: 'ake', slug: 'ui-design', iconUrl: url }, market: {}, title: 'UI 设计' }));
  assert.match(first, /class="skc_iconTile"/);
  assert.match(market, /class="skc_iconTile"/);
  const mounted = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
  const probe = kidsOf(mounted.render())[0];
  probe.props.onLoad();
  assert.equal(kidsOf(mounted.render()).length, 1);
  const failed = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
  kidsOf(failed.render())[0].props.onError();
  const after = kidsOf(failed.render());
  assert.equal(after.length, 1, '失败后只剩字母，没有残留图片');
  assert.equal(after[0], 'U');
});

test('K70 插件位 artwork：无图标或失败画 PluginArtworkDefault 36，不挂粉彩底', () => {
  const artwork = createElement('svg', { 'data-artwork': 'plugin-default', width: 36, height: 36 });
  const html = renderToStaticMarkup(createElement(modules.iconTile.IconTile, { title: 'pkg', artwork }));
  assert.match(html, /data-artwork="plugin-default"/);
  assert.equal(html.includes('--skc-avatar-bg'), false, 'package seat 不挂粉彩');
  assert.equal(/skc_pluginIconImg/.test(html), false, '没有图片时不带图片类');
});

test('K68 客户端源码里没有第二条上色/画图路径（视觉单元只有一个）', async () => {
  const tile = await readFile(join(ROOT, 'src', 'client', 'host-shell', 'discover-shell.tsx'), 'utf8');
  const card = await readFile(join(ROOT, 'src', 'client', 'domains', 'market', 'card.tsx'), 'utf8');
  assert.match(card, /import \{[^}]*\btileElement\b[^}]*\buseIconState\b[^}]*\} from '\.\.\/\.\.\/host-shell\/discover-shell\.tsx'/);
  assert.equal(card.includes('avatarOf'), false, '市场卡不自画头像');
  assert.match(tile, /export function tileElement/);
  assert.match(tile, /export function IconTile/);
});

test('同一个 iconUrl 加载成功后跨 IconTile 实例首帧直出图标（无探测图、无字母）', () => {
  const url = 'https://example.invalid/warm-icon-first-frame.png';
  const first = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
  const [probe, letter] = kidsOf(first.render());
  assert.equal(probe.props.src, url, '首个实例首帧仍是探测图');
  assert.equal(letter, 'U', '首个实例首帧仍是字母');
  probe.props.onLoad();
  assert.equal(kidsOf(first.render()).length, 1, '加载成功后只剩可见图');

  const second = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
  const secondKids = kidsOf(second.render());
  assert.equal(secondKids.length, 1, '第二个实例首帧只有一个可见 img');
  assert.equal(secondKids[0].type, 'img');
  assert.match(secondKids[0].props.className, /\bskc_marketIconImg\b/);
  assert.equal(secondKids[0].props.src, url);
  assert.equal(secondKids[0].props.style, undefined, '没有隐藏探测图');

  const warmHtml = renderToStaticMarkup(createElement(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' }));
  assert.match(warmHtml, /class="skc_marketIconImg"/);
  assert.ok(warmHtml.includes(`src="${url}"`));
  assert.equal(warmHtml.includes('>U<'), false, '不先回落字母');
  assert.equal(warmHtml.includes('display:none'), false, '不渲染隐藏探测图');
});

test('已加载成功 URL 的缓存有界（500）：第 501 个起最旧的 URL 回到首帧探测', () => {
  const prefix = 'https://example.invalid/warm-icon-bound-';
  for (let i = 0; i < 505; i += 1) {
    const url = `${prefix}${i}.png`;
    const mounted = mountHooks(modules.iconTile.IconTile, { iconUrl: url, title: 'ui-design' });
    const [probe] = kidsOf(mounted.render());
    probe.props.onLoad();
  }
  const oldest = `${prefix}0.png`;
  const newest = `${prefix}504.png`;
  const oldestKids = kidsOf(mountHooks(modules.iconTile.IconTile, { iconUrl: oldest, title: 'ui-design' }).render());
  assert.equal(oldestKids.length, 2, '最旧的 URL 已被 Crown 逐出，回到探测图 + 字母');
  assert.equal(oldestKids[0].props.src, oldest);
  assert.equal(oldestKids[0].props.style.display, 'none');
  assert.equal(oldestKids[1], 'U');

  const fresh = mountHooks(modules.iconTile.IconTile, { iconUrl: newest, title: 'ui-design' });
  const freshKids = kidsOf(fresh.render());
  assert.equal(freshKids.length, 1, '最后一个加载成功的 URL 仍在缓存中，首帧直出可见图');
  assert.match(freshKids[0].props.className, /\bskc_marketIconImg\b/);
  assert.equal(freshKids[0].props.src, newest);
});
