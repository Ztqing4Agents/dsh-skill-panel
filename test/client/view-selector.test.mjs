/**
 * Selector and narrow-subscription tests for the installed view.
 *
 * These cases pin the store slice boundary (market browsing never changes it), the
 * visuals projection against the legacy formulas, the cached selector hook with its
 * selector-reference guard, the icon sync slice, the server snapshot and the single
 * identityTranslate definition. No new K ids are issued here.
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { shallowEqual, useStoreSelector } from '../../src/client/shared/hooks.ts';
import { iconUrlFor, marketKeyOf, rowTitleOf } from '../../src/client/domains/market/model.ts';
import { rowKey } from '../../src/client/domains/installed/model.ts';
import { identityTranslate } from '../../src/client/shared/translate.ts';
import {
  installedVisualsOf,
  selectIconSync,
  selectSkillsView,
  skillsViewEqual,
} from '../../src/client/app/selectors.ts';
import { createStore } from '../../src/client/app/runtime.ts';
import { mountHooks } from '../helpers/hooks.mjs';
import { ROOT } from '../helpers/ssr.mjs';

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

/** A payload covering upstream rows, a displayName row and rows with no upstream. */
function samplePayload() {
  return {
    groups: [
      {
        key: 'builtin',
        skills: [row({ name: 'office', provider: 'runtime', partition: 'builtin', path: null, writable: false, readonlyReason: 'provider-store' })],
      },
      { key: 'local', skills: [row({ name: 'hand-written' })] },
      {
        key: 'installed',
        skills: [
          row({
            name: 'ui-design',
            partition: 'installed',
            rule: 'R7',
            upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' },
            version: '1.2.4',
          }),
          row({
            name: 'dev-god',
            partition: 'installed',
            rule: 'R7',
            displayName: 'Dev God Local Title',
            upstream: { sourceId: 'clawhub', owner: 'other', slug: 'dev-god' },
            version: '1.0.0',
          }),
          row({
            name: 'plain-installed',
            partition: 'installed',
            rule: 'R7',
            displayName: 'Plain Installed Name',
          }),
        ],
      },
    ],
    counts: { total: 5, disabled: 0, excluded: 0 },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/** A market item for the browsing actions (its key matches no installed row). */
function marketItem(overrides = {}) {
  return {
    id: 'clawhub:other:skill',
    sourceId: 'clawhub',
    owner: 'other',
    slug: 'skill',
    displayName: 'Other Skill',
    version: '1.0.0',
    iconUrl: null,
    ...overrides,
  };
}

/** The visuals computed the old way, straight from iconUrlFor / rowTitleOf. */
function legacyVisuals(payload, market) {
  const visuals = {};
  for (const group of payload.groups) {
    for (const item of group.skills) {
      visuals[rowKey(item)] = {
        iconUrl: item.upstream === null || item.upstream === undefined
          ? null
          : iconUrlFor(marketKeyOf(item.upstream), market),
        title: rowTitleOf(item, market),
      };
    }
  }
  return visuals;
}

/** Every market browsing action, in a sequence that exercises all of them. */
function marketSteps(store) {
  const item = marketItem();
  const detail = { item, installTo: '/skills/other-skill', files: [] };
  return [
    ['marketBootLoading', () => store.actions.marketBootLoading()],
    ['marketBootReady', () => store.actions.marketBootReady({
      source: 'clawhub',
      sources: [{ id: 'clawhub' }],
      categories: [{ key: 'dev-tools', name: 'Dev', nameEn: 'Dev', count: 1 }],
      total: 1,
    })],
    ['marketBootFallback', () => store.actions.marketBootFallback([])],
    ['marketLocale', () => store.actions.marketLocale('en')],
    ['marketSetInput', () => store.actions.marketSetInput('pdf')],
    ['marketCommitKeyword', () => store.actions.marketCommitKeyword('pdf')],
    ['marketSetFilter source', () => store.actions.marketSetFilter({ source: 'clawhub' })],
    ['marketSetFilter sort', () => store.actions.marketSetFilter({ sort: 'downloads' })],
    ['marketSetFilter category', () => store.actions.marketSetFilter({ category: 'dev-tools' })],
    ['marketListLoading', () => store.actions.marketListLoading()],
    ['marketPageStart', () => store.actions.marketPageStart()],
    ['marketPageAppended', () => store.actions.marketPageAppended({
      pages: [{ sourceId: 'clawhub', page: { next: 'cursor-2' }, items: [item] }],
      merged: [item],
    })],
    ['marketListFailed', () => store.actions.marketListFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' })],
    ['marketPageFailed', () => store.actions.marketPageFailed({ code: 'E_SOURCE_TIMEOUT', message: 'timeout' })],
    ['marketDetailOpen', () => store.actions.marketDetailOpen(item)],
    ['marketDetailReady', () => store.actions.marketDetailReady(detail)],
    ['marketDetailClose', () => store.actions.marketDetailClose()],
    ['marketInstalledLoaded', () => store.actions.marketInstalledLoaded({
      'clawhub:other:skill': { name: 'other-skill', version: '1.0.0', path: '/skills/other-skill', exists: true },
    }, {}, {})],
    ['marketIconsReady (unrelated key)', () => store.actions.marketIconsReady({ 'clawhub:other:skill': 'https://example/x.png' })],
    ['marketNamesReady (unrelated key)', () => store.actions.marketNamesReady({ 'clawhub:other:skill': 'Other Skill Upstream' })],
    ['marketIconsSeeded (unrelated key)', () => store.actions.marketIconsSeeded({ 'skillhub:other:seed': 'https://example/seed.png' })],
    ['marketNamesSeeded (unrelated key)', () => store.actions.marketNamesSeeded({ 'skillhub:other:seed': 'Seed Title' })],
    ['marketIconsAttempted', () => store.actions.marketIconsAttempted(['clawhub:other:missing'])],
    ['marketSetScroll', () => store.actions.marketSetScroll(320)],
    ['marketInstallConfirm', () => store.actions.marketInstallConfirm('clawhub:other:skill')],
    ['marketInstallCancel', () => store.actions.marketInstallCancel('clawhub:other:skill')],
    ['marketInstallStart', () => store.actions.marketInstallStart('clawhub:other:skill')],
    ['marketInstallOk', () => store.actions.marketInstallOk('clawhub:other:skill', {
      name: 'other-skill', path: '/skills/other-skill', version: '1.0.0',
    })],
    ['marketInstallFail', () => store.actions.marketInstallFail('clawhub:other:skill', 'nope')],
    ['marketUpdateStart', () => store.actions.marketUpdateStart('clawhub:other:skill')],
    ['marketUpdateFail', () => store.actions.marketUpdateFail('clawhub:other:skill', 'nope')],
    ['marketInstalledVersion', () => store.actions.marketInstalledVersion('clawhub:other:skill', '1.0.1')],
    ['marketInstalledStale', () => store.actions.marketInstalledStale()],
    ['marketClearInstalledDirty', () => store.actions.marketClearInstalledDirty()],
  ];
}

test('selectSkillsView 只含已安装视图字段：市场浏览动作不改变 slice 与 visuals', () => {
  const store = createStore();
  store.actions.ready(samplePayload());
  const baseline = selectSkillsView(store.getSnapshot());

  assert.deepEqual(
    Object.keys(baseline),
    ['tab', 'status', 'payload', 'rows', 'detail', 'pluginDetail', 'checks', 'refreshProgress', 'sidebar', 'visuals'],
    'slice 恰好是已安装视图的十个字段',
  );
  for (const field of [
    'keyword', 'input', 'filters', 'items', 'listStatus', 'page', 'pages', 'cursors', 'exhausted',
    'marketDetail', 'installed', 'installs', 'boot', 'categories', 'snapshots', 'stale', 'scrollTop',
    'market', 'notice', 'error',
  ]) {
    assert.equal(field in baseline, false, `slice 不含市场浏览字段 ${field}`);
  }
  assert.deepEqual(baseline.visuals, legacyVisuals(samplePayload(), store.getSnapshot().market), 'visuals 与旧口径一致');
  assert.equal(baseline.detail, null, 'detail 是已安装详情（此时为空），不是 market.detail');

  for (const [label, run] of marketSteps(store)) {
    run();
    const next = selectSkillsView(store.getSnapshot());
    assert.equal(skillsViewEqual(baseline, next), true, `${label} 后 slice 仍与基线等值`);
    assert.deepEqual(next.visuals, baseline.visuals, `${label} 后 visuals 不变`);
  }

  const end = store.getSnapshot();
  assert.equal(end.market.keyword, 'pdf', '前提：keyword 真的变了');
  assert.equal(end.market.filters.source, 'clawhub', '前提：source 真的变了');
  assert.equal(end.market.filters.sort, 'downloads', '前提：sort 真的变了');
  assert.equal(end.market.filters.category, 'dev-tools', '前提：category 真的变了');
  assert.equal(end.market.items.length, 1, '前提：items 真的有内容');
  assert.ok(end.notice !== null, '前提：notice 真的被写过');
  assert.equal(end.market.installedReady, false, '前提：installedReady 真的变了');
  assert.equal(end.market.scrollTop, 320, '前提：scrollTop 真的变了');
  assert.deepEqual(end.market.icons, {
    'clawhub:other:skill': 'https://example/x.png',
    'skillhub:other:seed': 'https://example/seed.png',
  }, '前提：icons 里只有非已安装行的键');
  assert.deepEqual(end.market.names, {
    'clawhub:other:skill': 'Other Skill Upstream',
    'skillhub:other:seed': 'Seed Title',
  }, '前提：names 里只有非已安装行的键');
  assert.equal(skillsViewEqual(baseline, selectSkillsView(end)), true, '整串市场动作之后基线仍等值');
});

test('已安装相关动作改变 slice：rows / payload / status / detail / checks / refreshProgress / tab', () => {
  const store = createStore();
  store.actions.ready(samplePayload());
  let previous = selectSkillsView(store.getSnapshot());
  const step = (label, run) => {
    run();
    const next = selectSkillsView(store.getSnapshot());
    assert.equal(skillsViewEqual(previous, next), false, `${label} 后 slice 必须不等`);
    previous = next;
    return next;
  };

  const pending = step('pending', () => store.actions.pending('filesystem#hand-written'));
  assert.equal(pending.rows.get('filesystem#hand-written')?.pending, true, 'rows 记下 pending');
  const failed = step('fail', () => store.actions.fail('filesystem#hand-written', 'boom'));
  assert.equal(failed.rows.get('filesystem#hand-written')?.reason, 'boom', 'rows 记下失败原因');
  const committed = step('commit', () => store.actions.commit('filesystem#hand-written', false));
  assert.equal(committed.rows.has('filesystem#hand-written'), false, 'commit 清掉行运行时状态');
  assert.notEqual(committed.payload, failed.payload, 'commit 换掉 payload 引用');
  assert.equal(
    committed.payload.groups.find((group) => group.key === 'local').skills[0].enabled,
    false,
    'commit 写入新 enabled',
  );

  const loading = step('loading', () => store.actions.loading());
  assert.equal(loading.status, 'loading', 'status 进入 loading');

  const nextPayload = samplePayload();
  nextPayload.groups.find((group) => group.key === 'installed').skills.push(row({
    name: 'fresh',
    partition: 'installed',
    rule: 'R7',
    displayName: 'Fresh Local',
    upstream: { sourceId: 'skillhub', owner: 'new', slug: 'fresh' },
    version: '2.0.0',
  }));
  const ready = step('ready', () => store.actions.ready(nextPayload));
  assert.equal(ready.status, 'ready', 'status 回到 ready');
  assert.equal(ready.payload, nextPayload, 'payload 指向新快照');
  assert.deepEqual(ready.visuals['filesystem#fresh'], { iconUrl: null, title: 'Fresh Local' }, '新行有 visuals');

  const target = nextPayload.groups.find((group) => group.key === 'installed').skills[0];
  const opened = step('openDetail', () => store.actions.openDetail(target));
  assert.equal(opened.detail?.key, 'filesystem#ui-design', 'detail 指向打开的行');
  const detailText = { name: 'ui-design', body: '# UI' };
  const detailReady = step('detailReady', () => store.actions.detailReady('filesystem#ui-design', detailText));
  assert.equal(detailReady.detail?.status, 'ready', 'detail 正文到达');
  assert.equal(detailReady.detail?.data, detailText, 'detail 保存正文');
  const closed = step('closeDetail', () => store.actions.closeDetail());
  assert.equal(closed.detail, null, 'closeDetail 清空 detail');

  const patched = step('versionsPatch', () => store.actions.versionsPatch('skillhub:ake:ui-design', {
    key: 'skillhub:ake:ui-design', phase: 'ready', candidate: '2.0.0', latest: '2.0.0',
  }));
  assert.equal(patched.checks['skillhub:ake:ui-design']?.candidate, '2.0.0', 'checks 存入版本结论');
  const progress = step('progressSet', () => store.actions.progressSet({
    phase: 'checking', current: 1, total: 3, keys: ['skillhub:ake:ui-design'],
  }));
  assert.equal(progress.refreshProgress?.phase, 'checking', 'refreshProgress 记下 checking');
  const cleared = step('progressSet(null)', () => store.actions.progressSet(null));
  assert.equal(cleared.refreshProgress, null, 'refreshProgress 清空');

  const tab = step('setTab', () => store.actions.setTab('market'));
  assert.equal(tab.tab, 'market', 'tab 进入市场页签');
});

test('已安装行的 visuals 只随命中其身份的图标/标题批次变化，并与旧口径逐字一致', () => {
  const store = createStore();
  store.actions.ready(samplePayload());
  const payload = samplePayload();
  let previous = selectSkillsView(store.getSnapshot());
  assert.deepEqual(previous.visuals, legacyVisuals(payload, store.getSnapshot().market), '空缓存时与旧口径一致');
  assert.equal(previous.visuals['filesystem#ui-design'].iconUrl, null, '无图标缓存时 iconUrl 为 null');
  assert.equal(previous.visuals['filesystem#ui-design'].title, 'ui-design', '无标题缓存时回落到 name');
  assert.equal(previous.visuals['filesystem#dev-god'].title, 'Dev God Local Title', '无标题缓存时回落到 displayName');
  assert.equal(previous.visuals['filesystem#plain-installed'].title, 'Plain Installed Name', '无 upstream 行展示 displayName');

  store.actions.marketIconsReady({ 'clawhub:other:unrelated': 'https://unrelated/a.png' });
  store.actions.marketNamesReady({ 'clawhub:other:unrelated': 'Unrelated Upstream' });
  store.actions.marketIconsSeeded({ 'skillhub:other:unrelated': 'https://unrelated/b.png' });
  store.actions.marketNamesSeeded({ 'skillhub:other:unrelated': 'Unrelated Seed' });
  let next = selectSkillsView(store.getSnapshot());
  assert.equal(skillsViewEqual(previous, next), true, '非已安装行键的图标/标题批次不改变 slice');

  store.actions.marketIconsReady({ 'skillhub:ake:ui-design': 'https://icon/ui-design.png' });
  next = selectSkillsView(store.getSnapshot());
  assert.equal(skillsViewEqual(previous, next), false, '命中已安装行的图标 ⇒ slice 改变');
  assert.deepEqual(
    next.visuals['filesystem#ui-design'],
    { iconUrl: 'https://icon/ui-design.png', title: 'ui-design' },
    '命中行的 iconUrl 更新，title 保持',
  );
  assert.equal(next.visuals['filesystem#dev-god'].iconUrl, null, '未命中的行不变');
  assert.deepEqual(next.visuals, legacyVisuals(payload, store.getSnapshot().market), '命中后仍与旧口径一致');
  previous = next;

  store.actions.marketNamesReady({ 'clawhub:other:dev-god': 'Dev God Upstream' });
  next = selectSkillsView(store.getSnapshot());
  assert.equal(skillsViewEqual(previous, next), false, '命中已安装行的标题 ⇒ slice 改变');
  assert.deepEqual(
    next.visuals['filesystem#dev-god'],
    { iconUrl: null, title: 'Dev God Upstream' },
    '上游标题压过本地 displayName',
  );
  assert.equal(next.visuals['filesystem#plain-installed'].title, 'Plain Installed Name', '无 upstream 行不受影响');
  assert.deepEqual(next.visuals, legacyVisuals(payload, store.getSnapshot().market), '标题命中后仍与旧口径一致');
  previous = next;

  store.actions.marketNamesReady({ 'skillhub:ake:ui-design': 'UI Design Upstream' });
  next = selectSkillsView(store.getSnapshot());
  assert.equal(skillsViewEqual(previous, next), false, '同一行标题再次变化 ⇒ slice 改变');
  assert.deepEqual(
    next.visuals['filesystem#ui-design'],
    { iconUrl: 'https://icon/ui-design.png', title: 'UI Design Upstream' },
    '图标保留、标题更新',
  );
  previous = next;

  store.actions.marketIconsReady({ 'clawhub:other:dev-god': '' });
  next = selectSkillsView(store.getSnapshot());
  assert.equal(skillsViewEqual(previous, next), true, '空图标 URL 不改变 visuals（只是记了一次 tried）');
  assert.equal(next.visuals['filesystem#dev-god'].iconUrl, null, '空串不当作图标');
});

test('installedVisualsOf：null / 畸形 payload 得空表，逐字段按旧公式回落', () => {
  assert.deepEqual(installedVisualsOf(null, {}, {}), {}, 'payload 为 null ⇒ 空对象');
  assert.deepEqual(installedVisualsOf(undefined, {}, {}), {}, 'payload 为 undefined ⇒ 空对象');
  assert.deepEqual(installedVisualsOf({}, {}, {}), {}, '没有 groups ⇒ 空对象');
  assert.deepEqual(installedVisualsOf({ groups: 'oops' }, {}, {}), {}, 'groups 非数组 ⇒ 空对象');
  assert.deepEqual(installedVisualsOf({ groups: [{ key: 'x' }] }, {}, {}), {}, 'group 无 skills ⇒ 空对象');

  const payload = {
    groups: [{
      key: 'installed',
      skills: [
        row({
          name: 'a',
          displayName: 'A Local',
          partition: 'installed',
          upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' },
        }),
        row({ name: 'b', displayName: 'B Local', partition: 'installed' }),
        row({
          name: 'c',
          displayName: null,
          partition: 'installed',
          upstream: { sourceId: 'clawhub', owner: 'o', slug: 's' },
        }),
      ],
    }],
  };
  const icons = { 'skillhub:ake:ui-design': 'https://i/a.png', 'clawhub:o:s': '' };
  const names = { 'clawhub:o:s': 'C Upstream', 'skillhub:ake:ui-design': '' };
  assert.deepEqual(
    installedVisualsOf(payload, icons, names),
    {
      'filesystem#a': { iconUrl: 'https://i/a.png', title: 'A Local' },
      'filesystem#b': { iconUrl: null, title: 'B Local' },
      'filesystem#c': { iconUrl: null, title: 'C Upstream' },
    },
    '空串缓存值按缺失处理；无 upstream 行 iconUrl 恒 null；标题按 names → displayName → name 回落',
  );
  assert.deepEqual(installedVisualsOf(payload, {}, {}), legacyVisuals(payload, { icons: {}, names: {} }), '空 icons/names 与旧口径逐字一致');
  assert.deepEqual(
    installedVisualsOf(samplePayload(), icons, names),
    legacyVisuals(samplePayload(), { icons, names }),
    '样本 payload 与旧口径逐字一致',
  );
});

test('shallowEqual 逐键 Object.is，非对象走 Object.is', () => {
  assert.equal(shallowEqual({ a: 1, b: 2 }, { b: 2, a: 1 }), true, '键序无关');
  assert.equal(shallowEqual({ a: Number.NaN }, { a: Number.NaN }), true, 'Object.is 视 NaN 相等');
  assert.equal(shallowEqual({ a: 0 }, { a: -0 }), false, 'Object.is 区分 0 与 -0');
  assert.equal(shallowEqual({ a: 1 }, { a: 1, b: 2 }), false, '键数不同');
  assert.equal(shallowEqual({ a: 1 }, { b: 1 }), false, '键不同');
  assert.equal(shallowEqual({ a: 1 }, { a: 2 }), false, '值不同');
  assert.equal(shallowEqual(null, {}), false, '非对象不视为空对象');
  assert.equal(shallowEqual('x', 'x'), true, '非对象用 Object.is');
  assert.equal(shallowEqual([1], [1]), true, '数组逐项浅等');
  assert.equal(shallowEqual([1], { 0: 1 }), false, '数组与普通对象不等');
});

test('useStoreSelector 缓存稳定引用：市场动作后 slice 同一引用，已安装动作后更新', () => {
  function SliceProbe({ store }) {
    return { slice: useStoreSelector(store, selectSkillsView, skillsViewEqual) };
  }

  const store = createStore();
  store.actions.ready(samplePayload());
  const mounted = mountHooks(SliceProbe, { store });
  const first = mounted.render();
  assert.equal(first.slice.tab, 'installed', '首次渲染得到 selector 值');
  assert.equal(first.slice.status, 'ready', '首次渲染得到 status');

  for (const [, run] of marketSteps(store)) run();
  const second = mounted.render();
  assert.equal(second.slice, first.slice, '市场浏览动作后 getSnapshot 返回旧 slice 引用（React 可跳过重渲染）');
  const secondAgain = mounted.render();
  assert.equal(secondAgain.slice, first.slice, '同一 state 连续 getSnapshot 仍返回同一引用');

  const snap = store.getSnapshot();
  const directA = selectSkillsView(snap);
  const directB = selectSkillsView(snap);
  assert.notEqual(directA, directB, '未缓存的 selector 本身每次返回新对象');
  assert.equal(skillsViewEqual(directA, directB), true, '两个新 slice 按值相等');

  store.actions.pending('filesystem#hand-written');
  const third = mounted.render();
  assert.notEqual(third.slice, first.slice, '已安装动作（rows）更新 slice');
  assert.equal(third.slice.rows.get('filesystem#hand-written')?.pending, true, 'rows 字段更新可见');
  assert.equal(third.slice.status, 'ready', '未变字段保留');

  store.actions.setTab('market');
  const fourth = mounted.render();
  assert.notEqual(fourth.slice, third.slice, 'tab 变化更新 slice');
  assert.equal(fourth.slice.tab, 'market', 'tab 字段更新可见');

  const empty = createStore();
  const emptySlice = selectSkillsView(empty.getSnapshot());
  assert.deepEqual(emptySlice.visuals, {}, 'payload 为 null 时 visuals 是空表');
  assert.equal(skillsViewEqual(emptySlice, selectSkillsView(empty.getSnapshot())), true, '空表的两个 slice 按值相等');
});

test('useStoreSelector 的 selector 引用守卫：同一 state 换 selector 必重算，isEqual 分支不跨 selector 复用', () => {
  function ValueProbe({ store, selector }) {
    return { value: useStoreSelector(store, selector) };
  }

  const store = createStore();
  store.actions.ready(samplePayload());

  const mounted = mountHooks(ValueProbe, { store, selector: () => 1 });
  const first = mounted.render();
  assert.equal(first.value, 1, '先缓存 selector() => 1 的结果');
  const second = mounted.render({ store, selector: () => 2 });
  assert.equal(second.value, 2, '同一 state 下传不同 selector 引用必须返回新 selector 的值，不能命中旧缓存');

  const selectorA = () => ({ a: 1, b: 2 });
  const mountedShallow = mountHooks(ValueProbe, { store, selector: selectorA });
  const base = mountedShallow.render();
  store.actions.marketSetInput('changed');
  const selectorB = () => ({ a: 1, b: 2 });
  const changed = mountedShallow.render({ store, selector: selectorB });
  assert.notEqual(changed.value, base.value, 'state 与 selector 都变了：isEqual 分支不得复用旧 selector 的 value');
  assert.deepEqual(changed.value, { a: 1, b: 2 }, '新 selector 的值形状正确');

  const selectorC = () => ({ a: 1, b: 2 });
  const mountedStable = mountHooks(ValueProbe, { store, selector: selectorC });
  const stableFirst = mountedStable.render();
  store.actions.marketSetInput('again');
  const stableSecond = mountedStable.render({ store, selector: selectorC });
  assert.equal(stableSecond.value, stableFirst.value, '同一 selector、state 变化但浅等 ⇒ 沿用旧 value 引用');
});

test('selectIconSync：市场动作后新对象且 selectSkillsView 不变；hook 订阅随 market 引用更新', () => {
  function SyncProbe({ store }) {
    return { sync: useStoreSelector(store, selectIconSync) };
  }

  const store = createStore();
  store.actions.ready(samplePayload());
  const s1 = store.getSnapshot();
  const sync1 = selectIconSync(s1);
  assert.equal(sync1.payload, s1.payload, 'sync 带 payload');
  assert.equal(sync1.market, s1.market, 'sync 带整个 market');

  store.actions.marketSetInput('x');
  const s2 = store.getSnapshot();
  const sync2 = selectIconSync(s2);
  assert.notEqual(sync2, sync1, '市场动作后 selectIconSync 返回新对象');
  assert.equal(sync2.payload, sync1.payload, 'payload 引用未变');
  assert.notEqual(sync2.market, sync1.market, 'market 引用已变');
  assert.equal(
    skillsViewEqual(selectSkillsView(s1), selectSkillsView(s2)),
    true,
    '同一个市场动作不改 selectSkillsView',
  );

  const mounted = mountHooks(SyncProbe, { store });
  const first = mounted.render();
  store.actions.marketSetInput('y');
  const second = mounted.render();
  assert.notEqual(second.sync, first.sync, 'hook 在 market 变化时返回新的 sync 对象（IconSync 会重渲染）');
  const third = mounted.render();
  assert.equal(third.sync, second.sync, '状态未变时 hook 返回缓存引用');
});

test('useStoreSelector 服务端渲染不抛错，hooks.js 的 useSyncExternalStore 带第三参', async () => {
  const store = createStore();
  store.actions.ready(samplePayload());
  store.actions.marketSetInput('not in the slice');

  function SsrProbe({ store: pageStore }) {
    const slice = useStoreSelector(pageStore, selectSkillsView, skillsViewEqual);
    return createElement('span', null, `${slice.tab}:${slice.status}:${Object.keys(slice.visuals).length}:${slice.visuals['filesystem#ui-design']?.title ?? ''}`);
  }
  const html = renderToStaticMarkup(createElement(SsrProbe, { store }));
  assert.equal(html, '<span>installed:ready:5:ui-design</span>', 'SSR 输出 selector 值（IconSync 的 selectIconSync 服务端切片同理由页面渲染覆盖）');

  const source = await readFile(join(ROOT, 'src/client/shared/hooks.ts'), 'utf8');
  assert.ok(
    source.includes('useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot)'),
    'useSyncExternalStore 的第三参 getServerSnapshot 传的是同一个 getSnapshot',
  );
});

test('identityTranslate 只在 shared/translate.ts 定义一处，page/toast/markdown 从 translate.ts import', async () => {
  assert.equal(identityTranslate('page.title'), 'page.title', 'translate.ts 导出恒等翻译');
  const clientDir = join(ROOT, 'src/client');
  const walk = async (dir, out = []) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, out);
      else if (/\.(js|jsx|mjs|ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
    }
    return out;
  };
  const files = await walk(clientDir);
  const definitions = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const count = [...source.matchAll(/\b(?:const|let|var|function)\s+identityTranslate\b/g)].length;
    if (count > 0) definitions.push({ file: relative(clientDir, file).split('\\').join('/'), count });
  }
  assert.deepEqual(definitions, [{ file: 'shared/translate.ts', count: 1 }], '全目录只有 shared/translate.ts 一处定义 identityTranslate');

  for (const file of ['app/page.tsx', 'shared/toast.tsx', 'shared/markdown.tsx']) {
    const source = await readFile(join(clientDir, file), 'utf8');
    assert.match(
      source,
      /import\s*\{[^}]*\bidentityTranslate\b[^}]*\}\s*from\s*'(?:\.\.\/shared\/translate\.ts|\.\/translate\.ts)'/,
      `${file} 从 shared/translate.ts import identityTranslate`,
    );
    assert.equal(/\b(?:const|let|var|function)\s+identityTranslate\b/.test(source), false, `${file} 没有本地定义`);
  }
});
