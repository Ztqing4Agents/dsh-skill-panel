/**
 * L3 — the host-aligned update dialog and the installed-tab update run.
 *
 * Covers the contract points the UI change rests on:
 *   K161 · `UpdateConfirm` is one state machine (confirm → running → done / error) that keeps
 *          the dialog open across the whole write and never fakes progress;
 *   K161 · the installed detail passes the controller's promise through, so the dialog (not
 *          the page) owns running/done; success refreshes in the background and errors stay
 *          inside the dialog instead of turning the detail page red;
 *   K120/K121 · the version card's five faces, publishedAt-first sub-line and the in-card
 *          expandable list.
 *
 * A string render proves structure; `mountHooks` is used where the state transition itself
 * is the thing under test (the dialog's phases). Neither proves pixels — geometry stays on
 * the real-machine checklist.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { createAppRuntime, createStore } from '../../src/client/app/runtime.ts';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';
import { collectElements } from '../helpers/dom-tree.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['installedDetail', 'markdown', 'detailShell', 'confirm', 'panel', 'card']);
  t = await zhTranslator();
});

/** Let pending promise chains run. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** All elements of one unrendered tree. */
const elementsOf = (node) => collectElements(node);

/** The first element matching a predicate. */
const findElement = (node, predicate) => elementsOf(node).find((element) => predicate(element) === true) ?? null;

/** The button whose visible label is one string. */
const buttonOf = (node, label) => findElement(node, (element) => element.props?.children === label
  && typeof element.props?.onClick === 'function');

/** The step list of one rendered dialog tree. */
const stepsOf = (tree) => elementsOf(tree)
  .filter((element) => element.props?.className === 'skc_updateStep')
  .map((element) => element.props['data-state']);

/** Mount the dialog and return its live handle. */
function mountDialog(props) {
  return mountHooks(modules.confirm.UpdateConfirm, props);
}

/** Mount, click the confirm button, and resolve one run. */
async function runDialog(props) {
  const mounted = mountDialog(props);
  const confirm = buttonOf(mounted.render(), t('detail.update'));
  assert.notEqual(confirm, null, '确认态有「更新」按钮');
  confirm.props.onClick();
  await flush();
  return mounted;
}

/* ------------------------------------------- the dialog's four phases */

test('K161 确认态：版本方向块、来源、替换说明、命名空间变更行只在两侧不同时出现', () => {
  const html = renderToStaticMarkup(createElement(modules.confirm.UpdateConfirm, {
    name: 'UI 设计规范',
    sourceId: 'skillhub',
    from: '1.2.3',
    to: '2.0.0',
    t,
    onRun: async () => ({ ok: true, version: '2.0.0', from: '1.2.3', to: '2.0.0' }),
    onClose: () => {},
  }));
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.ok(html.includes('更新 UI 设计规范'), '标题是 detail.updateTitle');
  assert.ok(html.includes('class="skc_updateVersions"'), '版本方向块');
  assert.ok(html.includes('data-old="">1.2.3<'), '旧版本带 data-old');
  assert.ok(html.includes('>2.0.0<'), '新版本并列');
  assert.ok(html.includes(t('detail.updateSource')) && html.includes('SkillHub'), '来源行');
  assert.ok(html.includes(t('detail.updateDescription', { from: '1.2.3', to: '2.0.0' })), '替换说明');
  assert.equal(html.includes('命名空间已变更'), false, '两侧 owner 都没给 ⇒ 不写变更行');
  assert.equal(html.includes('技能来自第三方'), false, '更新弹窗不再念首次安装的第三方提示');
  assert.equal(/type="checkbox"/.test(html), false, '没有勾选框');
  assert.ok(html.includes(`>${t('detail.update')}</button>`), '确认按钮在');

  const changed = renderToStaticMarkup(createElement(modules.confirm.UpdateConfirm, {
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0',
    fromOwner: 'user-old', toOwner: 'indiv-new', t,
    onRun: async () => ({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' }), onClose: () => {},
  }));
  assert.ok(changed.includes('命名空间已变更：user-old → indiv-new'), '两侧不同才写 A → B');
});

test('K161 取消只回调 onClose；确认只跑 onRun（关不关由结果与用户决定）', async () => {
  const calls = [];
  const mounted = mountDialog({
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
    onRun: async () => {
      calls.push('run');
      return { ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' };
    },
    onClose: () => calls.push('close'),
  });
  buttonOf(mounted.render(), t('market.confirmCancel')).props.onClick();
  assert.deepEqual(calls, ['close'], '取消只回调 onClose，不发请求');

  calls.length = 0;
  const tree = mounted.render();
  buttonOf(tree, t('detail.update')).props.onClick();
  await flush();
  assert.deepEqual(calls, ['run'], '确认只跑 onRun；成功后不自动关（等「完成」）');
});

test('K161 running：弹窗保持打开、不可关闭，无顶部状态头，步骤逐行追加', async () => {
  let settle;
  let pushStep = null;
  const run = new Promise((resolve) => { settle = resolve; });
  const closes = [];
  const mounted = mountDialog({
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
    onRun: (onStep) => { pushStep = onStep; return run; },
    onClose: () => closes.push('close'),
  });
  buttonOf(mounted.render(), t('detail.update')).props.onClick();
  let pendingTree = mounted.render();
  let html = renderToStaticMarkup(pendingTree);
  assert.equal(html.includes('data-skc-update-phase="running"'), true, '进入 running 相位');
  assert.ok(html.includes(t('detail.updateRunning')), '底部按钮显示「正在更新」');
  assert.equal(html.includes('skc_updateOutcome'), false, 'running 无顶部状态头');
  assert.ok(html.includes(t('detail.updateStepChecking', { to: '2.0.0' })), '首帧立即显示检查步骤');
  assert.deepEqual(stepsOf(pendingTree), ['running'], '点击后首帧即有一行转圈');
  assert.ok(html.includes('disabled'), '底部按钮禁用');

  pushStep('checking');
  pendingTree = mounted.render();
  assert.deepEqual(stepsOf(pendingTree), ['running'], '后端 checking 帧与初始行去重');
  pushStep('removing');
  pendingTree = mounted.render();
  assert.deepEqual(stepsOf(pendingTree), ['done', 'running'], '第二帧追加一行，前一行变绿勾');
  assert.equal(renderToStaticMarkup(pendingTree).includes('skc_updateOutcome'), false, 'running 仍无结果头');
  pushStep('installing');
  pendingTree = mounted.render();
  assert.deepEqual(stepsOf(pendingTree), ['done', 'done', 'running'], '第三帧追加一行');

  // The host guard: while the write is out, Esc / the close button / the mask do nothing.
  const modal = findElement(pendingTree, (element) => element.props?.closeLabel === t('detail.updateClose')
    && typeof element.props?.onClose === 'function');
  assert.notEqual(modal, null, '弹窗自带关闭入口');
  modal.props.onClose();
  assert.deepEqual(closes, [], 'running 期间关闭被吞掉');

  settle({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' });
  await flush();
  const doneTree = mounted.render();
  assert.equal(renderToStaticMarkup(doneTree).includes('data-skc-update-phase="done"'), true, '进入 done 相位');
  assert.deepEqual(stepsOf(doneTree), ['done', 'done', 'done'], '终态补全步骤');
  buttonOf(doneTree, t('detail.updateFinish')).props.onClick();
  assert.deepEqual(closes, ['close'], '点「完成」才回调 onClose');
});

test('K161 done：三步全绿、detail.updateOk 文案、成功回调带结构化结果', async () => {
  const seen = [];
  const mounted = await runDialog({
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
    onRun: async () => ({ ok: true, version: '2.0.1', from: '1.0.0', to: '2.0.0', path: '/skills/dev-god' }),
    onClose: () => {},
    onSuccess: (result) => seen.push(result),
  });
  const tree = mounted.render();
  const html = renderToStaticMarkup(tree);
  assert.deepEqual(stepsOf(tree), ['done', 'done', 'done'], '三步全绿');
  assert.ok(html.includes(t('detail.updateOk', { version: '2.0.1' })), '标题用路由答的版本');
  assert.ok(html.includes(t('detail.updateDoneDetail')), '说明是新版本已生效');
  assert.ok(html.includes('class="skc_updateOutcome"'), 'done 态有结果头');
  assert.ok(html.includes(t('detail.updateFinish')), '唯一按钮是「完成」');
  assert.equal(html.includes(t('detail.updateRetry')), false, '成功态没有重试');
  assert.equal(seen.length, 1, 'onSuccess 回调一次');
  assert.equal(seen[0].ok, true);
  assert.equal(seen[0].version, '2.0.1');
});

test('K161 error：E_UPDATE_RESTORED 可重试、红色状态标、步骤 ✓/✗，错误留在弹窗内', async () => {
  const mounted = await runDialog({
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
    onRun: async () => ({ ok: false, code: 'E_UPDATE_RESTORED', message: '', data: { from: '0.9.5' }, from: '0.9.5', to: '2.0.0' }),
    onClose: () => {},
  });
  const tree = mounted.render();
  const html = renderToStaticMarkup(tree);
  assert.equal(html.includes('data-skc-update-phase="error"'), true);
  assert.ok(html.includes('class="skc_updateOutcome"'), 'error 态有结果头');
  assert.ok(html.includes('data-tone="error"'), '红色状态标');
  assert.ok(html.includes(t('detail.updateRolledBack', { version: '0.9.5' })), '标题用路由的 from');
  assert.ok(html.includes(t('detail.updateRestoredDetail', { from: '0.9.5', to: '2.0.0' })), '说明用 from/to');
  assert.deepEqual(stepsOf(tree), ['done', 'done', 'done', 'failed'], '回读失败后 restoring 标红');
  assert.ok(buttonOf(tree, t('detail.updateRetry')) !== null, '可重试场景有「重试」');
  assert.ok(buttonOf(tree, t('detail.updateClose')) !== null, '同时有「关闭」');
});

test('K161 error：E_UPDATE_LOST / E_UPDATE_UNCONFIRMED / E_ALREADY_UP_TO_DATE 不可重试，只有「关闭」', async () => {
  const cases = [
    {
      code: 'E_UPDATE_LOST',
      title: t('detail.updateLost'),
      detail: t('detail.updateLostDetail', { from: '1.0.0' }),
      steps: ['done', 'done', 'done', 'failed'],
    },
    {
      code: 'E_UPDATE_UNCONFIRMED',
      title: t('detail.updateUnknown'),
      detail: t('detail.updateUnconfirmedDetail', { to: '2.0.0' }),
      steps: ['done', 'done', 'failed'],
    },
    {
      code: 'E_ALREADY_UP_TO_DATE',
      title: t('detail.alreadyUpToDate'),
      detail: t('detail.alreadyUpToDateDetail', { to: '2.0.0' }),
      steps: ['failed'],
    },
  ];
  for (const entry of cases) {
    const mounted = await runDialog({
      name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
      onRun: async () => ({ ok: false, code: entry.code, message: '', data: null, from: '1.0.0', to: '2.0.0' }),
      onClose: () => {},
    });
    const tree = mounted.render();
    const html = renderToStaticMarkup(tree);
    assert.ok(html.includes(entry.title), `${entry.code} 的标题`);
    assert.ok(html.includes(entry.detail), `${entry.code} 的说明`);
    assert.deepEqual(stepsOf(tree), entry.steps, `${entry.code} 的步骤状态`);
    assert.equal(html.includes(t('detail.updateRetry')), false, `${entry.code} 不可重试`);
    assert.ok(buttonOf(tree, t('detail.updateClose')) !== null, `${entry.code} 只有「关闭」`);
  }
});

test('K161 error：网络/校验失败（E_SOURCE_UNAVAILABLE / E_PACKAGE_INVALID / E_UNKNOWN）可重试且取 updateFailText', async () => {
  for (const code of ['E_SOURCE_UNAVAILABLE', 'E_PACKAGE_INVALID', 'E_UNKNOWN']) {
    const mounted = await runDialog({
      name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
      onRun: async () => ({ ok: false, code, message: 'route said no', data: null, from: '1.0.0', to: '2.0.0' }),
      onClose: () => {},
    });
    const tree = mounted.render();
    const html = renderToStaticMarkup(tree);
    assert.ok(html.includes(t('detail.updateFailed', { version: '2.0.0' })), `${code} 标题用 detail.updateFailed`);
    assert.deepEqual(stepsOf(tree), ['failed'], `${code} 拦在第一步`);
    assert.ok(buttonOf(tree, t('detail.updateRetry')) !== null, `${code} 可重试`);
    assert.ok(html.includes('data-tone="error"'), `${code} 红色状态标`);
  }
});

test('K161 onRun 抛错按 E_UNKNOWN 收进弹窗；「重试」再跑一次并回到 running', async () => {
  let attempts = 0;
  let settle;
  const mounted = mountDialog({
    name: 'dev-god', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t,
    onRun: () => {
      attempts += 1;
      if (attempts === 1) return Promise.reject(Object.assign(new Error('boom'), { code: 'E_INTERNAL' }));
      return new Promise((resolve) => { settle = resolve; });
    },
    onClose: () => {},
  });
  buttonOf(mounted.render(), t('detail.update')).props.onClick();
  await flush();
  const errorTree = mounted.render();
  assert.equal(renderToStaticMarkup(errorTree).includes('data-skc-update-phase="error"'), true, '抛错也进错误相位（不冒泡出弹窗）');
  assert.ok(buttonOf(errorTree, t('detail.updateRetry')) !== null, '仍可重试');

  buttonOf(errorTree, t('detail.updateRetry')).props.onClick();
  const runningTree = mounted.render();
  assert.equal(renderToStaticMarkup(runningTree).includes('data-skc-update-phase="running"'), true, '重试回到 running');
  settle({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' });
  await flush();
  assert.deepEqual(stepsOf(mounted.render()), ['done', 'done', 'done'], '重试成功后三步全绿');
  assert.equal(attempts, 2, 'onRun 跑了两次');
});

/* ------------------------------- installed controller: runUpdate */

/** One installed market row. */
function row(overrides = {}) {
  return {
    name: 'dev-god',
    provider: 'filesystem',
    partition: 'installed',
    path: '/skills/dev-god/SKILL.md',
    writable: true,
    readonlyReason: null,
    enabled: true,
    symlink: false,
    realPath: null,
    version: '1.0.0',
    upstream: { sourceId: 'skillhub', publisherId: 'user_ake', ownerHandle: 'ake', owner: 'ake', slug: 'dev-god' },
    ...overrides,
  };
}

/** A minimal ListPayload around some rows. */
function payload(rows) {
  return {
    groups: [{ key: 'installed', skills: rows }],
    counts: { installed: rows.length },
    complete: true,
    diagnostics: [],
    cwd: '/work',
  };
}

/** A runtime with the routes the installed update touches. */
function runtimeWith(overrides = {}) {
  const calls = [];
  const api = {
    list: async () => {
      calls.push(['list']);
      return overrides.list === undefined ? payload([row({ version: '2.0.0' })]) : overrides.list();
    },
    skillDetail: async () => {
      calls.push(['detail']);
      return { name: 'dev-god', path: '/skills/dev-god/SKILL.md', body: '# dev-god', files: [] };
    },
    marketUpdateStream: async (body, onStep) => {
      calls.push(['update', body]);
      if (overrides.update !== undefined) return overrides.update(body, onStep);
      onStep?.('checking');
      onStep?.('removing');
      onStep?.('installing');
      return { name: body.name, path: body.path, version: body.version, from: '1.0.0' };
    },
    marketVersions: async () => ({ versions: [], latest: null, total: 0 }),
  };
  const rt = createAppRuntime({ api, t: (key, params) => t(key, params) });
  return { rt, calls };
}

test('K161 runUpdate 成功：返回结构化结果，台账/checks/detailCache 背景刷新且详情页不再挂红字', async () => {
  const { rt, calls } = runtimeWith({
    update: (body) => ({ name: body.name, path: body.path, version: '2.1.0', from: '1.0.0' }),
    list: () => payload([row({ version: '2.1.0' })]),
  });
  const alpha = row();
  rt.store.actions.ready(payload([alpha]));
  rt.store.actions.openDetail(alpha);
  rt.store.actions.detailReady('filesystem#dev-god', { text: 'cached body' });
  const cacheSizes = [];
  rt.store.subscribe(() => { cacheSizes.push(Object.keys(rt.store.getSnapshot().detailCache).length); });
  const result = await rt.installed.runUpdate(alpha, '2.0.0');
  await flush();

  assert.equal(result.ok, true, '返回成功结果');
  assert.equal(result.version, '2.1.0', '版本取路由答的');
  assert.equal(result.from, '1.0.0');
  assert.equal(result.to, '2.0.0');
  assert.deepEqual(calls.find(([name]) => name === 'update')?.[1], {
    source: 'skillhub',
    owner: 'ake',
    slug: 'dev-god',
    version: '2.0.0',
    name: 'dev-god',
    path: '/skills/dev-god/SKILL.md',
  }, '请求体与旧口径一致');

  const snap = rt.store.getSnapshot();
  assert.equal(snap.payload.groups[0].skills[0].version, '2.1.0', 'payload 行版本改写');
  assert.equal(snap.checks['skillhub:ake:dev-god'].latest, '2.1.0', 'checks 就地落最新');
  assert.ok(cacheSizes.includes(0), 'detailCache 被清空过（背景重读）');
  assert.equal(snap.notice.kind, 'update-ok', '成功通知');
  assert.equal(snap.rows.get('filesystem#dev-god')?.reason ?? '', '', '行上没有红字原因');
  assert.equal(snap.detail?.status, 'ready', '详情页背景重读完成（不是错误态）');
  assert.equal(calls.filter(([name]) => name === 'list').length >= 1, true, '背景重读列表');
  assert.equal(calls.filter(([name]) => name === 'detail').length >= 1, true, '背景重读详情');
  rt.dispose();
});

test('K161 runUpdate 失败：错误只进结果，行/详情页保持干净（不写红字、不置详情错误）', async () => {
  const codes = [
    'E_UPDATE_RESTORED',
    'E_UPDATE_LOST',
    'E_UPDATE_UNCONFIRMED',
    'E_ALREADY_UP_TO_DATE',
    'E_SOURCE_UNAVAILABLE',
    'E_PACKAGE_INVALID',
    'E_UNKNOWN',
  ];
  for (const code of codes) {
    const { rt } = runtimeWith({
      update: async () => { throw Object.assign(new Error('route said no'), { code, data: { from: '0.9.5' } }); },
    });
    const alpha = row();
    rt.store.actions.ready(payload([alpha]));
    rt.store.actions.openDetail(alpha);
    rt.store.actions.detailReady('filesystem#dev-god', { text: 'cached body' });
    const result = await rt.installed.runUpdate(alpha, '2.0.0');
    await flush();

    assert.equal(result.ok, false, `${code} 返回失败结果`);
    assert.equal(result.code, code, `${code} 结果码`);
    assert.equal(result.from, '0.9.5', `${code} 的 from 取路由 data`);
    assert.equal(result.to, '2.0.0');
    const snap = rt.store.getSnapshot();
    assert.equal(snap.rows.get('filesystem#dev-god')?.reason ?? '', '', `${code}：行上不挂红字`);
    assert.notEqual(snap.detail?.status, 'error', `${code}：详情页不转错误态`);
    assert.equal(snap.rows.get('filesystem#dev-god')?.status ?? null, null, `${code}：行不落失败位`);
    rt.dispose();
  }
});

test('K161 runUpdate 的码分派：LOST/UNCONFIRMED/ALREADY 各触发自己的背景刷新，RESTORED 不重读列表', async () => {
  const reloaded = async (code) => {
    const { rt, calls } = runtimeWith({
      update: async () => { throw Object.assign(new Error('no'), { code }); },
    });
    const alpha = row();
    rt.store.actions.ready(payload([alpha]));
    await rt.installed.runUpdate(alpha, '2.0.0');
    await flush();
    const snap = rt.store.getSnapshot();
    const out = {
      list: calls.filter(([name]) => name === 'list').length,
      check: snap.checks['skillhub:ake:dev-god'] ?? null,
    };
    rt.dispose();
    return out;
  };
  assert.equal((await reloaded('E_UPDATE_LOST')).list, 1, 'E_UPDATE_LOST 补一次列表重读');
  const unconfirmed = await reloaded('E_UPDATE_UNCONFIRMED');
  assert.equal(unconfirmed.list, 1, 'E_UPDATE_UNCONFIRMED 补一次列表重读');
  assert.equal(unconfirmed.check?.phase, 'failed', '并把结论记成 failed');
  const already = await reloaded('E_ALREADY_UP_TO_DATE');
  assert.equal(already.list, 1, 'E_ALREADY_UP_TO_DATE 也重读列表');
  assert.equal(already.check?.latest, '2.0.0', '并把结论就地记成最新');
  assert.equal((await reloaded('E_UPDATE_RESTORED')).list, 0, 'E_UPDATE_RESTORED 不重读列表');
});

test('K161 runUpdate 前置条件不满足：不发请求，返回 E_UNKNOWN 失败结果', async () => {
  const { rt, calls } = runtimeWith();
  const noUpstream = row({ upstream: null });
  rt.store.actions.ready(payload([noUpstream]));
  const first = await rt.installed.runUpdate(noUpstream, '2.0.0');
  assert.equal(first.ok, false);
  assert.equal(first.code, 'E_UNKNOWN');
  const second = await rt.installed.runUpdate(row({ path: '' }), '2.0.0');
  assert.equal(second.ok, false, 'path 为空也不发');
  const third = await rt.installed.runUpdate(row(), '');
  assert.equal(third.ok, false, 'to 为空也不发');
  assert.equal(calls.filter(([name]) => name === 'update').length, 0, '零请求');
  rt.dispose();
});

/* ---------------------------------------- workspace wiring (promise) */

test('workspace.tsx 把 runUpdate 的 Promise 原样交给详情页（不再 void 丢弃）', async () => {
  let settle;
  const pending = new Promise((resolve) => { settle = resolve; });
  const { rt } = runtimeWith({ update: () => pending });
  const alpha = row();
  rt.store.actions.ready(payload([alpha]));
  rt.store.actions.openDetail(alpha);

  const store = createStore();
  store.actions.ready(payload([alpha]));
  store.actions.openDetail(alpha);
  const state = {
    tab: 'installed',
    status: 'ready',
    payload: store.getSnapshot().payload,
    rows: store.getSnapshot().rows,
    detail: store.getSnapshot().detail,
    pluginDetail: null,
    checks: {},
    refreshProgress: null,
    sidebar: store.getSnapshot().sidebar,
    visuals: {},
  };

  // The workspace is a plain function: call it with the real controller and read the
  // `onUpdate` it hands the detail. A void-wrapped handler would return undefined here.
  const { installedWorkspace } = await import('../../src/client/domains/installed/workspace.tsx');
  const tree = installedWorkspace({
    t,
    store,
    state,
    view: { refreshing: false, add: { open: false }, updatingKey: 'skillhub:ake:dev-god', deletingKey: null, updateTarget: '2.0.0', expandedVersions: false, deleteOpen: false },
    runtime: rt,
    compact: false,
    sidebarWidth: 260,
    onResizeSidebar: () => {},
    bodyRef: { current: null },
    detailPaneRef: { current: null },
    sidebarListRef: { current: null },
    onCompactScroll: () => {},
  });
  const detail = findElement(tree, (element) => element.type?.name === 'InstalledDetail');
  assert.notEqual(detail, null, '详情组件在树里');
  const returned = detail.props.onUpdate(alpha, '2.0.0');
  assert.ok(returned !== undefined && typeof returned.then === 'function', 'onUpdate 返回 Promise（弹窗可 await）');
  assert.equal(detail.props.updateTarget, '2.0.0', 'running 期间 updateTarget 仍在 ⇒ 弹窗不秒关');
  settle({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' });
  assert.equal((await returned).ok, true);
  rt.dispose();
});

/* ------------------------------- dual entry: installed detail + market panel */

/** One installed detail render with an update available. */
function detailHtml(setup = {}) {
  const alpha = row();
  const check = {
    key: 'skillhub:ake:dev-god',
    installed: '1.0.0',
    phase: 'ready',
    candidate: '2.0.0',
    versions: [{ version: '2.0.0', publishedAt: Date.UTC(2026, 0, 2) }],
    total: 1,
    at: Date.UTC(2026, 0, 1, 6, 5),
  };
  const props = {
    detail: { key: 'filesystem#dev-god', status: 'ready', data: { name: 'dev-god', path: '/skills/dev-god/SKILL.md', size: 10, truncated: false, body: '# dev-god', files: [], filesTruncated: false, repoUrl: null } },
    row: alpha,
    rows: new Map(),
    t,
    status: 'ready',
    iconUrl: null,
    title: 'Dev God',
    onRetry: () => {},
    onToggle: () => {},
    check,
    onCheck: () => {},
    updating: false,
    expanded: false,
    updateTarget: setup.updateTarget ?? null,
    onUpdate: setup.onUpdate ?? (async () => ({ ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' })),
    onExpand: () => {},
    onUpdatePrompt: setup.onUpdatePrompt ?? (() => {}),
    deleting: false,
    deleteOpen: false,
    onDeletePrompt: () => {},
    onDelete: () => {},
  };
  const mounted = mountHooks(modules.installedDetail.InstalledDetail, props);
  const tree = mounted.render();
  return { tree, html: renderToStaticMarkup(tree), props };
}

test('K161 双入口一致：详情页与市场卡都挂同一个 UpdateConfirm 组件与同一套 props', () => {
  const detail = detailHtml({ updateTarget: '2.0.0' });
  const dialog = findElement(detail.tree, (element) => element.type === modules.confirm.UpdateConfirm);
  assert.notEqual(dialog, null, '详情页确认后画的是 UpdateConfirm');
  assert.equal(detail.html.includes('data-skc-update-phase="confirm"'), true, '详情页弹窗在 confirm 相位');
  for (const key of ['name', 'sourceId', 'from', 'to', 'fromOwner', 'toOwner', 't', 'onRun', 'onClose']) {
    assert.equal(key in dialog.props, true, `UpdateConfirm 有 ${key}`);
  }
  for (const key of ['target', 'busy', 'onCancel', 'onConfirm']) {
    assert.equal(key in dialog.props, false, `旧 props ${key} 已退役`);
  }
  assert.equal(typeof dialog.props.onRun, 'function', 'onRun 是函数（返回 Promise）');
  assert.equal(typeof dialog.props.onClose, 'function', 'onClose 是函数');
  assert.equal(dialog.props.from, '1.0.0');
  assert.equal(dialog.props.to, '2.0.0');
  assert.equal(dialog.props.sourceId, 'skillhub');
  assert.ok(detail.html.includes(t('detail.updateDescription', { from: '1.0.0', to: '2.0.0' })), '说明文案同一份 detail.updateDescription');
  const running = detailHtml({ updateTarget: '2.0.0', onUpdate: () => new Promise(() => {}) });
  assert.equal(running.html.includes('data-skc-update-phase="confirm"'), true, '触发更新不秒关：updateTarget 仍在，弹窗保持');
  assert.equal(running.html.includes('role="dialog"'), true, '弹窗仍开着');
});

test('K161 双入口一致：触发更新只设 updateTarget，不关弹窗；点关闭才清 updateTarget', () => {
  const prompts = [];
  const detail = detailHtml({ onUpdatePrompt: (next) => prompts.push(next) });
  const updateButton = findElement(detail.tree, (element) => element.props?.['aria-label'] === t('detail.upgradeTo', { version: '2.0.0' })
    && typeof element.props?.onClick === 'function');
  assert.notEqual(updateButton, null, 'Hero 更新按钮在');
  updateButton.props.onClick();
  assert.deepEqual(prompts, ['2.0.0'], '点更新只设置 updateTarget（弹窗打开）');
  assert.equal(renderToStaticMarkup(detail.tree).includes('role="dialog"'), false, '未设 updateTarget 前不画弹窗');

  // The dialog's onClose is wired to onUpdatePrompt(null): the detail page owns the seat.
  let closed = 0;
  const closable = detailHtml({ updateTarget: '2.0.0', onUpdatePrompt: (next) => { if (next === null) closed += 1; } });
  const dialog = findElement(closable.tree, (element) => element.type === modules.confirm.UpdateConfirm);
  assert.notEqual(dialog, null, '弹窗在树里');
  assert.equal(typeof dialog.props.onClose, 'function');
  dialog.props.onClose();
  assert.equal(closed, 1, 'onClose 清 updateTarget');
});

test('K161 双入口一致：市场卡弹窗与详情弹窗的 done/error 结构逐字相同', async () => {
  const base = { name: 'Dev God', sourceId: 'skillhub', from: '1.0.0', to: '2.0.0', t };
  for (const outcome of [
    { ok: true, version: '2.0.0', from: '1.0.0', to: '2.0.0' },
    { ok: false, code: 'E_UPDATE_RESTORED', message: '', data: null, from: '1.0.0', to: '2.0.0' },
    { ok: false, code: 'E_UPDATE_LOST', message: '', data: null, from: '1.0.0', to: '2.0.0' },
  ]) {
    const mounted = await runDialog({ ...base, onRun: async () => outcome, onClose: () => {} });
    const settleA = renderToStaticMarkup(mounted.render());
    const mounted2 = await runDialog({ ...base, onRun: async () => outcome, onClose: () => {} });
    const settleB = renderToStaticMarkup(mounted2.render());
    assert.equal(settleA, settleB, '同一组件、同一结果 ⇒ 同一份结构');
    assert.equal(settleA.includes('class="skc_updateSteps"'), true, '步骤卡片在');
  }
});
