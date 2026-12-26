/**
 * L3 — the compact sidebar entry (sidebar-list.jsx) and the shared detail controls:
 * icon / label / update dot, no per-row switch, and the host-shaped enable button.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { injectStyles } from '../../src/client/styles.js';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';

let modules;
let t;
let css;

before(async () => {
  modules = await loadClientModules(['sidebarList', 'detailControls']);
  t = await zhTranslator();
  css = capturedCss();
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

function ruleBody(source, selector) {
  const start = source.indexOf(`${selector}{`);
  assert.notEqual(start, -1, `${selector} 规则存在`);
  return source.slice(start + selector.length + 1, source.indexOf('}', start));
}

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
    upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' },
    version: '1.0.0',
    ...overrides,
  };
}

function payload(rows = [row()]) {
  return { groups: [{ key: 'installed', skills: rows }, { key: 'local', skills: [] }, { key: 'builtin', skills: [] }], counts: { total: rows.length, disabled: 0, excluded: 0 } };
}

function renderSidebar(setup = {}) {
  const rows = setup.rows ?? [row()];
  return renderToStaticMarkup(createElement(modules.sidebarList.SidebarList, {
    t,
    payload: setup.payload ?? payload(rows),
    visuals: setup.visuals ?? {},
    checks: setup.checks ?? {},
    selected: setup.selected ?? null,
    onSelect: setup.onSelect ?? (() => {}),
    compact: setup.compact ?? false,
    sidebarWidth: setup.sidebarWidth ?? 228,
  }));
}

test('K22 侧栏条目：24px 图标槽（22px 图标）+ 名称 + 更新圆点，没有逐行开关', () => {
  const html = renderSidebar({ checks: { 'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', at: Date.now() } } });
  assert.ok(html.includes('class="skc_entry"'), '条目是紧凑按钮');
  assert.ok(html.includes('class="skc_entryIcon"'), '24px 图标槽在');
  assert.ok(html.includes('class="skc_entryLetter"'), '无图时画首字母');
  assert.ok(html.includes('>ui-design<'), '可见名称');
  assert.equal(html.includes('role="switch"'), false, '行内没有启用开关');
  assert.equal(html.includes('skc_card'), false, '旧 .skc_card* 类不在');
  assert.match(html, /class="skc_entry"[^>]*>/, '条目是按钮');
  assert.equal((html.match(/class="skc_entry"/g) ?? []).length, 1, '一行一个条目按钮');
});

test('K22 停用条目：data-enabled=false 让文字/图标变淡；选中行 aria-current=page', () => {
  const html = renderSidebar({ rows: [row({ enabled: false })], selected: 'filesystem#ui-design' });
  assert.match(html, /data-enabled="false"/);
  assert.match(html, /aria-current="page"/);
  const entry = ruleBody(css, '.skc_entry');
  for (const declaration of ['min-height: 34px', 'padding: 5px 6px', 'font-size: 13px', 'line-height: 22px', 'border-radius: var(--dsw-radius-md)']) {
    assert.ok(entry.includes(declaration), `条目写了 ${declaration}`);
  }
  assert.match(ruleBody(css, ".skc_entry[aria-current='page']"), /background-color:\s*var\(--dsw-alias-interactive-bg-hover\)/);
  assert.match(ruleBody(css, ".skc_entryRow[data-enabled='false'] .skc_entryLabel"), /label-tertiary/);
  assert.match(ruleBody(css, ".skc_entryRow[data-enabled='false'] .skc_entryIcon"), /opacity:\s*\.65/);
});

test('K74 上游标题来自 visuals.title；长标题单行省略、HTML 元字符被转义', () => {
  const html = renderSidebar({ visuals: { 'filesystem#ui-design': { title: 'UI 设计规范 <b>&</b>', iconUrl: null } } });
  assert.ok(html.includes('UI 设计规范 &lt;b&gt;&amp;&lt;/b&gt;'), '标题原样转义');
  assert.ok(html.includes('aria-label="UI 设计规范 &lt;b&gt;&amp;&lt;/b&gt;"'), '无障碍名取同一标题');
  const label = ruleBody(css, '\n.skc_entryLabel');
  assert.match(label, /text-overflow:\s*ellipsis/);
  assert.match(label, /white-space:\s*nowrap/);
  assert.match(label, /overflow:\s*hidden/);
});

test('K110 条目的唯一点击入口是 .skc_entry 按钮；行不是 li、没有第二可点区、没有 stopPropagation', () => {
  const html = renderSidebar();
  assert.equal(html.includes('<li'), false, '侧栏条目不是旧列表项');
  assert.equal((html.match(/<button/g) ?? []).length, 1, '一行只有一个按钮');
  assert.equal(/<a\b/.test(html), false, '没有 <a>');
  assert.equal(html.includes('stopPropagation'), false);
  const entry = ruleBody(css, '.skc_entry');
  assert.match(entry, /cursor:\s*pointer/);
  assert.match(entry, /background:\s*transparent/);
  assert.match(ruleBody(css, '.skc_entry:focus-visible'), /outline:/);
});

test('K162 更新蓝点：6×6 圆点、business-primary、role=img 且 aria-label=可更新', () => {
  const checks = { 'skillhub:ake:ui-design': { phase: 'ready', candidate: '2.0.0', installed: '1.0.0', at: Date.now() } };
  const html = renderSidebar({ checks });
  assert.match(html, /<span class="skc_updateDot" role="img" aria-label="可更新"><\/span>/);
  const dot = ruleBody(css, '.skc_updateDot');
  assert.match(dot, /width:\s*6px/);
  assert.match(dot, /height:\s*6px/);
  assert.match(dot, /border-radius:\s*50%/);
  assert.match(dot, /background:\s*var\(--dsw-alias-state-business-primary\)/);
  assert.equal(renderSidebar({ checks: {} }).includes('skc_updateDot'), false, '没有可更新就不画点');
});

test('详情启用/停用按钮：Button role=switch、aria-checked、两种图标，busy 用 StateDot', () => {
  const render = (setup) => renderToStaticMarkup(createElement(modules.detailControls.EnableControl, {
    row: setup.row ?? row(), t, pending: setup.pending ?? false, onToggle: () => {}, primary: setup.primary ?? false,
  }));
  const enabled = render({});
  assert.match(enabled, /role="switch"/);
  assert.match(enabled, /aria-checked="true"/);
  assert.match(enabled, /data-icon="disable"/);
  assert.ok(enabled.includes('>停用技能<'));
  const disabled = render({ row: row({ enabled: false }) });
  assert.match(disabled, /aria-checked="false"/);
  assert.match(disabled, /data-icon="enable"/);
  assert.ok(disabled.includes('>启用技能<'));
  assert.equal(disabled.includes('data-state="ongoing"'), false);
  assert.match(render({ pending: true }), /data-state="ongoing"/);
  assert.equal(render({}).includes('title="'), false, '按钮不带原生 title');
});

test('详情只读标记：软链行显示 roTag（span），不是开关', () => {
  const html = renderToStaticMarkup(createElement(modules.detailControls.ReadonlyTag, { row: row({ symlink: true, realPath: '/target/SKILL.md' }), t }));
  assert.match(html, /class="skc_roTag"/);
  assert.ok(html.includes('title="这是一个软链（指向 /target/SKILL.md），本面板不会修改它"'));
  assert.equal(html.includes('role="switch"'), false);
});
