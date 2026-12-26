/**
 * `src/client/page.jsx` — the in-flight split between the first-screen batch and a single row.
 *
 * Contract: docs/contracts/client.md §3.9 (the update-check state machine) and
 * docs/contracts/acceptance-cases.md K178; the reviewer's finding was that opening a row while
 * the batch was still running issued nothing at all ("点了没反应"), because both paths shared
 * one "a round is running" latch.
 *
 * Driven through the real component with the hook harness (`test/helpers/hooks.mjs`): rows come
 * from the store, so the page renders them without running an effect; every transition here is
 * behind a click, which is exactly what the harness can fire.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';

import { createStore } from '../../src/client/state.js';
import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';

/** The bundled page module. */
let page;
/** The bundled header module (expanded in the element walk like a pure child component). */
let header;
/** The Chinese translator. */
let t;

before(async () => {
  const modules = await loadClientModules(['page', 'header', 'sidebarList']);
  page = modules.page;
  header = modules.header;
  t = await zhTranslator();
});

/** Let one handler's promise chain run. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * Every element in a rendered tree.
 * @param {unknown} node - tree or child.
 * @returns {object[]} the elements.
 */
function elementsOf(node) {
  if (node === null || node === undefined || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  const own = typeof node.type === 'function' || typeof node.type === 'string' ? [node] : [];
  if (node.type === header.PageHeader) return [...own, ...elementsOf(header.PageHeader(node.props))];
  const children = node.props?.children;
  return [...own, ...elementsOf(children)];
}

/**
 * All text under one node, in render order.
 * @param {unknown} node - tree or child.
 * @returns {string} the text.
 */
function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

/**
 * The first element whose text content equals the label and which has a click handler.
 * @param {unknown} tree - rendered tree.
 * @param {string} label - visible text.
 * @returns {object|null} the element.
 */
function clickable(tree, label) {
  return elementsOf(tree).find((element) => typeof element.props?.onClick === 'function'
    && textOf(element) === label) ?? null;
}

/**
 * The refresh button, found by its accessible name.
 *
 * Since 0.3.0 the visible label turns into the progress count (`{current}/{total}`) while a
 * round runs, so matching on visible text finds nothing exactly when a batch is in flight -
 * which is the only time this file asks for the button. The `aria-label` stays `page.refresh`.
 * @param {unknown} tree - rendered tree.
 * @returns {object|null} the button element.
 */
function refreshButton(tree) {
  return elementsOf(tree).find((element) => typeof element.props?.onClick === 'function'
    && element.props?.['aria-label'] === t('page.refresh')) ?? null;
}

/**
 * One installed row with a market identity.
 * @param {string} slug - the skill's slug.
 * @param {object} [over] - overrides.
 * @returns {object} the row.
 */
function installedRow(slug, over = {}) {
  return {
    name: slug,
    provider: 'filesystem',
    partition: 'local',
    path: `/skills/${slug}/SKILL.md`,
    writable: true,
    readonlyReason: null,
    enabled: true,
    symlink: false,
    realPath: null,
    version: '1.0.0',
    upstream: {
      sourceId: 'skillhub',
      publisherId: `user_${slug}`,
      ownerHandle: 'ake',
      owner: 'ake',
      slug,
    },
    ...over,
  };
}

/**
 * A deferred promise.
 * @returns {{promise: Promise<unknown>, resolve: Function}} the handle.
 */
function deferred() {
  let resolve;
  const promise = new Promise((settle) => { resolve = settle; });
  return { promise, resolve };
}

test('K178 批量在飞时点开另一行：那一行照常发一次；再点刷新不重开轮次；批量照旧走完（宿主无缓存门）', async () => {
  const store = createStore();
  store.actions.ready({
    groups: [
      { key: 'installed', skills: [installedRow('alpha'), installedRow('beta')] },
    ],
    counts: { installed: 2 },
  });

  const calls = [];
  const pendingBySlug = new Map();
  const payload = {
    groups: [{ key: 'installed', skills: [installedRow('alpha'), installedRow('beta')] }],
    counts: { installed: 2 },
  };
  const api = {
    // The refresh round re-reads the list first (`readList`), then runs the version round;
    // without `list` the round would stop at the failed read and never ask anything.
    list: async () => payload,
    skillList: async () => payload,
    skillDetail: async () => ({ text: 'detail' }),
    marketVersions: (ref) => {
      calls.push(ref.slug);
      const handle = deferred();
      pendingBySlug.set(ref.slug, handle);
      return handle.promise;
    },
  };

  const mounted = mountHooks(page.SkillsPage, { store, api, t });
  let tree = mounted.render();

  // ① 点页头的刷新 = 首屏批量那一轮（同一个 `runCheck`，只是 `force`）。
  const recheck = clickable(tree, t('page.refresh'));
  assert.notEqual(recheck, null, `页头有「${t('page.refresh')}」按钮`);
  recheck.props.onClick();
  await flush();
  assert.equal(calls.length, 1, '批量先问第一条（一次只发一条）');
  assert.equal(calls[0], 'alpha', '按行序：alpha');
  assert.equal(pendingBySlug.get('alpha') !== undefined, true, 'alpha 还在飞');

  // ② 批量卡在 alpha 时点开 beta：beta 必须自己发一次，而不是被批量挡住。
  tree = mounted.render();
  const sidebar = elementsOf(tree).find((element) => element.type?.name === 'SidebarList');
  assert.notEqual(sidebar, undefined, '侧栏在页面树里');
  const betaRow = store.getSnapshot().payload.groups.flatMap((group) => group.skills).find((entry) => entry.name === 'beta');
  assert.notEqual(betaRow, undefined, '找得到 beta 那一行');
  sidebar.props.onSelect({ kind: 'skill', row: betaRow });
  await flush();
  await flush();
  assert.deepEqual(calls, ['alpha', 'beta'], 'beta 自己发了一次（不再「点了没反应」）');

  // ③ beta 在飞时再点「重新检查」：0 条新增（同一轮不重入）。
  // 打开详情后工具栏不在屏上（详情页替换列表），所以先退回列表 —— 用户也是这么做的。
  store.actions.closeDetail();
  tree = mounted.render();
  const refreshAgain = refreshButton(tree);
  assert.notEqual(refreshAgain, null, '退回列表后刷新按钮还在');
  refreshAgain.props.onClick();
  await flush();
  assert.deepEqual(calls, ['alpha', 'beta'], '再点一次批量不新增请求');

  // ④ 单条先回、批量还在飞 ⇒ beta 的答案落地、busy 收起；批量不会被这件事收尾。
  pendingBySlug.get('beta').resolve({
    versions: [{ version: '2.0.0', publishedAt: 1762396800000 }], latest: '2.0.0', total: 1, resolvedOwner: 'ake',
  });
  await flush();
  await flush();
  assert.equal(store.getSnapshot().checks['skillhub:ake:beta']?.busy, undefined, 'beta 落地后不再 busy');
  assert.equal(store.getSnapshot().checks['skillhub:ake:alpha']?.phase, 'checking', 'alpha 仍在检查中');

  // 批量继续问 beta —— 但 beta 刚答过，缓存已有新答案，不该再发一次。
  pendingBySlug.get('alpha').resolve({
    versions: [{ version: '2.0.0', publishedAt: 1762396800000 }], latest: '2.0.0', total: 1, resolvedOwner: 'ake',
  });
  await flush();
  await flush();
  await flush();
  // 批量走到 beta 时又问了一次（beta 的单条答案已经落地，宿主的去重只认「在飞」）。
  pendingBySlug.get('beta').resolve({
    versions: [{ version: '2.0.0', publishedAt: 1762396800000 }], latest: '2.0.0', total: 1, resolvedOwner: 'ake',
  });
  await flush();
  await flush();
  assert.deepEqual(calls, ['alpha', 'beta', 'beta'], '批量照旧走完：beta 被批量再问一次（宿主同）');
  const checks = store.getSnapshot().checks;
  assert.equal(checks['skillhub:ake:alpha']?.candidate, '2.0.0', 'alpha 的答案落进缓存');
  assert.equal(checks['skillhub:ake:beta']?.candidate, '2.0.0', 'beta 的答案落进缓存');
});
