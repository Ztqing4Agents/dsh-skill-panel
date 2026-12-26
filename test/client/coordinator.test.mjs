/**
 * The coordinator's four cross-slice linkages, driven through the real runtime with an
 * injected fake api.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppRuntime } from '../../src/client/app/runtime.ts';

/** One installed market row. */
function row(overrides = {}) {
  return {
    name: 'alpha',
    provider: 'filesystem',
    partition: 'installed',
    path: '/skills/alpha/SKILL.md',
    writable: true,
    readonlyReason: null,
    enabled: true,
    symlink: false,
    realPath: null,
    version: '1.0.0',
    upstream: {
      sourceId: 'skillhub',
      publisherId: 'user_alpha',
      ownerHandle: 'ake',
      owner: 'ake',
      slug: 'alpha',
    },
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

/** Let pending promise chains run. */
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** A quiet api: list returns the payload, detail and versions answer at once. */
function fakeApi(payloadValue, calls = { list: 0 }) {
  return {
    calls,
    list: async () => { calls.list += 1; return payloadValue; },
    skillDetail: async () => ({ text: 'detail' }),
    marketVersions: async () => ({ versions: [], latest: null, total: 0, resolvedOwner: 'ake' }),
  };
}

test('coordinator 1：市场安装标脏只在「我的」页签触发一次重读，脏标志留到切回该页签', async () => {
  const calls = { list: 0 };
  const rt = createAppRuntime({ api: fakeApi(payload([row()]), calls), t: (key) => key });
  const { store } = rt;
  store.actions.ready(payload([row()]));

  // On the installed tab: the dirty flag is consumed and the list is re-read once.
  store.actions.marketInstallOk('skillhub:ake:beta', { name: 'beta', path: '/skills/beta', version: '1.0.0' });
  await flush();
  assert.equal(store.getSnapshot().market.installedDirty, false, '脏标志被消费');
  assert.equal(calls.list, 1, '已安装页签重读一次');

  // On the market tab: the flag stays until the installed tab becomes visible.
  store.actions.setTab('market');
  store.actions.marketInstallOk('skillhub:ake:gamma', { name: 'gamma', path: '/skills/gamma', version: '1.0.0' });
  await flush();
  assert.equal(store.getSnapshot().market.installedDirty, true, '市场页签不消费脏标志');
  assert.equal(calls.list, 1, '市场页签不触发重读');
  store.actions.setTab('installed');
  await flush();
  assert.equal(store.getSnapshot().market.installedDirty, false, '切到已安装页签后消费');
  assert.equal(calls.list, 2, '切到已安装页签后重读一次');
  rt.dispose();
});

test('coordinator 2：已安装升级原子写 identity 与 fromIdentity 两条 checks、payload 行、detailCache 与 notice', () => {
  const rt = createAppRuntime({ api: fakeApi(payload([])), t: (key) => key });
  const { store } = rt;
  const original = row({
    name: 'dev-god',
    upstream: {
      sourceId: 'skillhub',
      publisherId: 'user_new',
      ownerHandle: 'new',
      owner: 'new',
      slug: 'dev-god',
    },
  });
  store.actions.ready(payload([original]));
  store.actions.openDetail(original);
  store.actions.detailReady('filesystem#dev-god', { text: 'cached' });
  assert.equal(Object.keys(store.getSnapshot().detailCache).length, 1, '详情缓存已写入');
  rt.coordinator.installedUpdated({
    identity: 'skillhub:new:dev-god',
    fromIdentity: 'skillhub:old:dev-god',
    name: 'dev-god',
    path: '/skills/dev-god/SKILL.md',
    version: '2.0.0',
  });
  const snap = store.getSnapshot();
  assert.equal(snap.checks['skillhub:new:dev-god'].phase, 'ready', 'identity 落 ready');
  assert.equal(snap.checks['skillhub:new:dev-god'].candidate, '2.0.0');
  assert.equal(snap.checks['skillhub:old:dev-god'].phase, 'ready', 'fromIdentity 也落 ready');
  assert.equal(snap.checks['skillhub:old:dev-god'].candidate, '2.0.0');
  assert.equal(snap.payload.groups[0].skills[0].version, '2.0.0', 'payload 行版本改写');
  assert.deepEqual(snap.detailCache, {}, 'detailCache 清空');
  assert.equal(snap.notice.kind, 'update-ok', '推送 update-ok notice');
  assert.equal(snap.notice.version, '2.0.0');
  rt.dispose();
});

test('coordinator 3：locale 切换只写 market.locale，同值不写', () => {
  const rt = createAppRuntime({ api: fakeApi(payload([row()])), t: (key) => key });
  const { store } = rt;
  store.actions.ready(payload([row()]));
  const before = store.getSnapshot();
  let emitted = 0;
  const off = store.subscribe(() => { emitted += 1; });
  rt.coordinator.setLocale('en');
  const after = store.getSnapshot();
  assert.equal(after.market.locale, 'en', '市场切片语言跟上');
  assert.deepEqual({ ...after.market, locale: before.market.locale }, before.market, 'market 切片只改 locale');
  assert.equal(after.tab, before.tab, 'tab 不变');
  assert.equal(after.payload, before.payload, 'payload 引用不变');
  assert.equal(after.checks, before.checks, 'checks 引用不变');
  assert.equal(emitted, 1, '一次写入一次通知');
  rt.coordinator.setLocale('en');
  assert.equal(emitted, 1, '同值不写不通知');
  off();
  rt.dispose();
});

test('coordinator 4：从市场打开已安装详情，返回市场恢复页签、滚动偏移并清 origin', async () => {
  const rt = createAppRuntime({ api: fakeApi(payload([row()])), t: (key) => key });
  const { store } = rt;
  const item = { sourceId: 'skillhub', owner: 'ake', slug: 'alpha', version: '1.0.0' };
  const record = { name: 'alpha', version: '1.0.0', path: '/skills/alpha' };
  store.actions.ready(payload([row()]));
  store.actions.marketSetScroll(240);
  rt.coordinator.openInstalledFromMarket(item, record);
  await flush();
  const opened = store.getSnapshot();
  assert.equal(opened.tab, 'installed', '切到已安装页签');
  assert.equal(opened.detailOrigin, 'market', 'origin 记为 market');
  assert.equal(opened.detail.key, 'filesystem#alpha', '打开对应行的详情');

  rt.coordinator.returnToMarket();
  const back = store.getSnapshot();
  assert.equal(back.tab, 'market', '回到市场页签');
  assert.equal(back.detail, null, '详情关闭');
  assert.equal(back.detailOrigin, null, 'origin 清空');
  assert.equal(back.market.scrollTop, 240, '市场滚动偏移保留');
  rt.dispose();
});

test('coordinator 4（列表未含该行）：先在市场页签重读一次列表，找到后再打开详情', async () => {
  const calls = { list: 0 };
  let tick = 0;
  const clock = () => { tick += 1000; return tick; };
  const rt = createAppRuntime({ api: fakeApi(payload([row()]), calls), t: (key) => key, now: clock });
  const { store } = rt;
  const item = { sourceId: 'skillhub', owner: 'ake', slug: 'alpha', version: '1.0.0' };
  const record = { name: 'alpha', version: '1.0.0', path: '/skills/alpha' };
  store.actions.ready(payload([]));
  store.actions.setTab('market');
  rt.coordinator.openInstalledFromMarket(item, record);
  await flush();
  await flush();
  const snap = store.getSnapshot();
  assert.equal(calls.list, 1, '列表缺行时重读一次');
  assert.equal(snap.tab, 'installed', '找到后切到已安装页签');
  assert.equal(snap.detailOrigin, 'market');
  assert.equal(snap.detail.key, 'filesystem#alpha');
  rt.dispose();
});
