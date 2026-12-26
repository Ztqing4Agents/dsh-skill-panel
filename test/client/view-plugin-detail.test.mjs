/**
 * L3 — `src/client/domains/installed/detail.tsx`: a builtin package's unified detail (hero, skill
 * rows with host-shaped enable buttons, normal-flow metadata rail).
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['pluginDetail', 'detailShell']);
  t = await zhTranslator();
});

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

function blockOf(provider, names, key = `pkg-${provider}`, extra = {}) {
  return { key, provider, iconUrl: null, version: null, description: null, skills: names.map((name) => builtinOf(provider, name)), ...extra };
}

function render(block, setup = {}) {
  return renderToStaticMarkup(createElement(modules.pluginDetail.PluginDetail, {
    block, t, rows: new Map(), onToggle: () => {}, ...setup,
  }));
}

test('插件详情：统一 Hero（48 盒 + 默认包图形 + 标题/描述）+ 右轨元数据，没有旧面包屑/卡片', () => {
  const html = render(blockOf('univer', ['sheet', 'docx'], 'dsh-univer-office', { version: '0.4.0', description: 'DSH × Univer integration.' }));
  assert.match(html, /data-skc-plugin-detail="univer"/);
  assert.match(html, /data-skc-plugin-pkg="dsh-univer-office"/);
  assert.ok(html.includes('class="skc_detailHero"'));
  assert.ok(html.includes('class="skc_detailHeroIcon"'));
  assert.match(html, /<svg data-artwork="plugin-default" width="36" height="36"/);
  assert.match(html, /<h3 class="skc_detailTitle">dsh-univer-office<\/h3>/);
  assert.ok(html.includes('DSH × Univer integration.'));
  assert.ok(html.includes('data-tone="neutral">v0.4.0</span>'));
  assert.ok(html.includes('class="skc_detailRail"'));
  assert.ok(html.includes(`<dt>${t('detail.factPackage')}</dt><dd><code>dsh-univer-office</code></dd>`));
  assert.ok(html.includes(`<dt>${t('detail.factVersion')}</dt><dd><code>0.4.0</code></dd>`));
  for (const gone of ['skc_marketCrumb', 'skc_card', 'skc_detailBodyBox', 'skc_detailTop', 'skc_detailIntro']) {
    assert.equal(html.includes(gone), false, `旧结构 ${gone} 不在`);
  }
});

test('插件详情的技能行：每行一个 role=switch 的启用按钮，没有旧整行点击层', () => {
  const html = render(blockOf('univer', ['sheet', 'docx', 'slide']));
  for (const name of ['sheet', 'docx', 'slide']) {
    assert.ok(html.includes(`data-skc-row="univer#${name}"`), `${name} 在页面上`);
    assert.ok(html.includes(`aria-label="${t('row.disable', { name })}"`), `${name} 的开关有可读名字`);
  }
  assert.equal((html.match(/role="switch"/g) ?? []).length, 3, '开关数 = 技能数');
  assert.equal(html.includes('skc_cardOpen'), false);
  assert.equal(html.includes('skc_callMeta'), false);
  assert.ok(html.includes(t('plugin.countRunning', { count: 3, running: 3 })));
});

test('终版精修：宿主 Switch、pending StateDot、停用态文字色、displayName 副行、窄屏「信息」页签', () => {
  const block = blockOf('univer', ['sheet', 'docx'], 'pkg', {
    skills: [
      builtinOf('univer', 'sheet', { displayName: 'Sheet Editor', enabled: false }),
      builtinOf('univer', 'docx', { enabled: true }),
    ],
  });
  const html = render(block);
  assert.equal((html.match(/role="switch"/g) ?? []).length, 2, '每行一个宿主 Switch');
  assert.match(html, /aria-label="停用 docx"/);
  assert.ok(html.includes('data-enabled="false"'), '停用态状态文字有 data-enabled 钩子');
  assert.ok(html.includes('<p class="skc_callCallName">sheet</p>'), 'displayName ≠ name 时补一行等宽调用名');
  assert.equal(html.includes('skc_callCallName">docx'), false, 'displayName 空时不补调用名');
  const pending = render(block, { rows: new Map([['univer#sheet', { pending: true, reason: null }]]) });
  assert.match(pending, /data-skc-row="univer#sheet"[\s\S]*?data-state="ongoing"/, '进行中状态区显示 StateDot ongoing');
  assert.match(pending, /role="switch"[^>]*disabled=""/, 'Switch 在 pending 时禁用');
  const source = modules.pluginDetail.PluginDetail.toString();
  assert.equal(source.includes('detail.sectionVersion'), false, '插件详情不再显示版本页签标题');
  assert.ok(html.includes('>信息</button>') === false, '宽屏不显示窄屏页签');
});

test('插件详情没有版本检查/仓库链接/正文盒；没有描述就不画描述', () => {
  const html = render(blockOf('univer', ['sheet']));
  assert.equal(html.includes('skc_detailVersionHead'), false);
  assert.equal(html.includes('skc_detailVersionCard'), false);
  assert.equal(html.includes('skc_detailRepoLink'), false);
  assert.equal(html.includes('skc_detailDescription'), false);
  assert.equal(html.includes('skc_detailBodyBox'), false);
});

test('插件详情：无空字符串类名、窄容器 ResizeObserver 折叠右轨 + 下划线页签', () => {
  const html = render(blockOf('univer', ['sheet', 'docx']));
  assert.equal(html.includes('skc_pluginDotOff'), false, '全部启用时不产生空字符串类名');
  assert.match(html, /class="skc_pluginDot"/);
  const source = modules.detailShell.DetailFrame.toString();
  assert.match(source, /ResizeObserver/);
  assert.match(source, /DETAIL_FOLD_MAX_WIDTH/);
  assert.match(source, /SegmentedTabs/);
});
