/**
 * Write-route guards: shared write locks on toggle / provider-toggle, mutating-route
 * Origin defence, parseBody validation and the route-object shape.
 *
 * Contract: docs/contracts/routes.md §3.3.3 / §3.3.5 / §8.1 and
 * docs/contracts/market-install.md (write lock).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { ROUTES, makeRoutes, statusOf } from '../../lib/routes.js';
import { PROVIDER_TOGGLES_LOCK_KEY } from '../../lib/routes/skills.js';
import { createRouteWrapper } from '../../lib/routes/wrapper.js';
import { makeMarketDeps } from '../../lib/market/sources/index.js';
import { isLoopbackOrigin } from '../../lib/loopback.js';
import { LOOPBACK_HEADERS, callRoute } from '../helpers/http.mjs';
import { customTree, skillFile } from '../helpers/tree.mjs';

/** POST routes: every mutating route the panel owns. */
const POST_ROUTES = ['toggle', 'providerToggle', 'marketInstall', 'marketUpdate', 'marketIcons', 'add', 'remove'];

/** Let a held lock become visible in the lock table. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Mount the real route table over one throwaway tree.
 * @param {{entries?: object, registry?: object}} [options] - seed rows and registry.
 * @returns {Promise<object>} the harness.
 */
async function mount(options = {}) {
  const tree = await customTree(options.entries ?? { 'hand-made': skillFile({ name: 'hand-made' }) });
  const market = makeMarketDeps({ dshHome: tree.dshHome, skillsRoot: tree.skillsRoot });
  const routes = makeRoutes({}, {
    dshHome: tree.dshHome,
    skillsRoot: tree.skillsRoot,
    version: '9.9.9-test',
    registry: options.registry,
    sessions: null,
    logger: { warn: () => {} },
    market,
  });
  const byPath = Object.fromEntries(routes.map((route) => [route.path, route]));
  return {
    tree,
    market,
    byPath,
    call: (name, body, overrides = {}) => callRoute(byPath[ROUTES[name]], {
      method: 'POST',
      url: ROUTES[name],
      headers: LOOPBACK_HEADERS,
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...overrides,
    }),
    close: async () => {
      market.dispose?.();
      await tree.cleanup();
    },
  };
}

test('toggle 写锁：持 local:<name> 时第二路 429 且文件字节不变；释放后成功；remove 共用同一把锁', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const before = await readFile(file);
    let release;
    const held = mounted.market.installer.withWriteLock('local:hand-made', () => new Promise((resolve) => { release = resolve; }));
    await tick();

    const blocked = await mounted.call('toggle', { name: 'hand-made', path: file, enabled: false });
    assert.equal(blocked.status, 429, '锁被占时 toggle ⇒ 429');
    assert.equal(blocked.json.code, 'E_INSTALL_BUSY', '码是 E_INSTALL_BUSY');
    assert.equal((await readFile(file)).equals(before), true, '被挡的 toggle 没有改文件');

    const blockedRemove = await mounted.call('remove', { name: 'hand-made', path: file });
    assert.equal(blockedRemove.status, 429, '同 key 的 remove 也 429');
    assert.equal(blockedRemove.json.code, 'E_INSTALL_BUSY', 'remove 与 toggle 共用 local:<name> 锁');
    assert.equal((await readFile(file)).equals(before), true, '被挡的 remove 没有删目录');

    release();
    await held;
    const allowed = await mounted.call('toggle', { name: 'hand-made', path: file, enabled: false });
    assert.equal(allowed.status, 200, '释放后 toggle 成功');
    assert.equal(allowed.json.code, 'OK', '信封是 OK');
    assert.equal((await readFile(file, 'utf8')).includes('disable-model-invocation: true'), true, '文件已写入停用键');
  } finally {
    await mounted.close();
  }
});

test('provider-toggle 写锁：固定 key __provider_toggles__，持锁时 429 且存储未变，释放后成功', async () => {
  assert.equal(PROVIDER_TOGGLES_LOCK_KEY, '__provider_toggles__', '固定锁 key 常量');
  const registry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'office', provider: 'runtime', source: 'runtime', description: 'Built-in office skill.' }],
    }),
  };
  const mounted = await mount({ registry });
  try {
    const storeFile = join(mounted.tree.dshHome, 'dsh-skill-panel', 'provider-toggles.json');
    let release;
    const held = mounted.market.installer.withWriteLock(PROVIDER_TOGGLES_LOCK_KEY, () => new Promise((resolve) => { release = resolve; }));
    await tick();
    const blocked = await mounted.call('providerToggle', { provider: 'runtime', name: 'office', enabled: false });
    assert.equal(blocked.status, 429, '锁被占时 provider-toggle ⇒ 429');
    assert.equal(blocked.json.code, 'E_INSTALL_BUSY', '码是 E_INSTALL_BUSY');
    await assert.rejects(() => readFile(storeFile), '被挡的 provider-toggle 没有写存储文件');

    release();
    await held;
    const allowed = await mounted.call('providerToggle', { provider: 'runtime', name: 'office', enabled: false });
    assert.equal(allowed.status, 200, '释放后 provider-toggle 成功');
    const stored = JSON.parse(await readFile(storeFile, 'utf8'));
    assert.deepEqual(stored.disabled, [{ provider: 'runtime', name: 'office' }], '存储里登记了这条身份');
  } finally {
    await mounted.close();
  }
});

test('isLoopbackOrigin 表驱动：只认可解析的回环 origin', () => {
  for (const origin of ['http://127.0.0.1:5173', 'http://localhost:3000', 'http://127.1.2.3', 'http://[::1]:5173']) {
    assert.equal(isLoopbackOrigin(origin), true, `${origin} 是回环 origin`);
  }
  for (const origin of [undefined, null, '', 'null', 'not a url', 'https://evil.example', 'http://127.0.0.1.evil.example', 'http://localhost.evil.example', 'file:///tmp/x', 42]) {
    assert.equal(isLoopbackOrigin(origin), false, `${String(origin)} 不是回环 origin`);
  }
});

test('mutating 路由 Origin 防护：7 条 POST 带外部 Origin 一律 403 E_FORBIDDEN 且零副作用', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const before = await readFile(file);
    const entriesBefore = (await readdir(mounted.tree.skillsRoot)).sort();
    const evil = { ...LOOPBACK_HEADERS, origin: 'https://evil.example' };
    for (const name of POST_ROUTES) {
      const response = await mounted.call(name, '{}', { headers: evil });
      assert.equal(response.status, 403, `${name} 带外部 Origin ⇒ 403`);
      assert.equal(response.json.code, 'E_FORBIDDEN', `${name} 的码是 E_FORBIDDEN`);
    }
    assert.equal((await readFile(file)).equals(before), true, '技能文件字节不变');
    assert.deepEqual((await readdir(mounted.tree.skillsRoot)).sort(), entriesBefore, 'skills root 目录不变');
    await assert.rejects(() => readFile(join(mounted.tree.dshHome, 'dsh-skill-panel', 'provider-toggles.json')), '没有写 provider 存储');
  } finally {
    await mounted.close();
  }
});

test('Origin 与方法顺序：外部 Origin + 错方法仍是 403；GET 外部 Origin 仍被既有围栏拒绝', async () => {
  const mounted = await mount();
  try {
    const evil = { ...LOOPBACK_HEADERS, origin: 'https://evil.example' };
    const wrongMethod = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'GET', headers: evil });
    assert.equal(wrongMethod.status, 403, 'POST 路由 + GET + 外部 Origin ⇒ 403（先于 405）');
    assert.equal(wrongMethod.json.code, 'E_FORBIDDEN', '码是 E_FORBIDDEN');
    const getRoute = await callRoute(mounted.byPath[ROUTES.list], { method: 'GET', headers: evil });
    assert.equal(getRoute.status, 403, 'GET 路由带外部 Origin 仍被围栏拒绝');
    assert.equal(getRoute.json.code, 'E_FORBIDDEN', '码是 E_FORBIDDEN');
  } finally {
    await mounted.close();
  }
});

test('回环 Origin 与无 Origin 都放行 mutating 路由', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const withOrigin = await mounted.call(
      'toggle',
      { name: 'hand-made', path: file, enabled: false },
      { headers: { ...LOOPBACK_HEADERS, origin: 'http://127.0.0.1:5173' } },
    );
    assert.equal(withOrigin.status, 200, '回环 Origin 通过 guard');
    const noOrigin = await mounted.call('toggle', { name: 'hand-made', path: file, enabled: true });
    assert.equal(noOrigin.status, 200, '无 Origin 的本地请求照常放行');
  } finally {
    await mounted.close();
  }
});

test('parseBody：7 条 POST 的空正文 / 坏 JSON / 数组 / 70KiB 都是 400 E_BAD_REQUEST', async () => {
  const mounted = await mount();
  try {
    for (const name of POST_ROUTES) {
      const route = mounted.byPath[ROUTES[name]];
      const empty = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS });
      assert.equal(empty.status, 400, `${name} 空正文 400`);
      assert.equal(empty.json.code, 'E_BAD_REQUEST', `${name} 空正文码 E_BAD_REQUEST`);
      assert.equal(empty.json.message, 'body must be a JSON object', `${name} 空正文消息不变`);

      const broken = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: '{oops' });
      assert.equal(broken.status, 400, `${name} 坏 JSON 400`);
      assert.equal(broken.json.message, 'body is not valid JSON', `${name} 坏 JSON 消息不变`);

      const array = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: '[]' });
      assert.equal(array.status, 400, `${name} 数组正文 400`);
      assert.equal(array.json.message, 'body must be a JSON object', `${name} 数组消息不变`);

      const huge = await callRoute(route, {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: `{"pad":"${'x'.repeat(70 * 1024)}"}`,
      });
      assert.equal(huge.status, 400, `${name} 70KiB 正文 400`);
      assert.equal(huge.json.message, 'body exceeds 65536 bytes', `${name} 超限消息不变`);
    }
  } finally {
    await mounted.close();
  }
});

test('route() 对象不泄漏 mutating/parseBody，run 第三参收到解析后的对象', async () => {
  const wrapper = createRouteWrapper({ logger: { warn: () => {} }, statusOf });
  let seen = null;
  const route = wrapper.route({
    name: 'probe',
    path: '/probe',
    method: 'POST',
    mutating: true,
    parseBody: true,
    run: async (request, response, body) => {
      seen = body;
      response.end('{"code":"OK","data":null,"message":""}');
    },
  });
  assert.deepEqual(Object.keys(route).sort(), ['auth', 'handler', 'kind', 'path'], '只返回宿主认识的四个字段');
  assert.equal(route.kind, 'exact');
  assert.equal(route.auth, 'anonymous');
  const response = await callRoute(route, { method: 'POST', headers: LOOPBACK_HEADERS, body: '{"a":1}' });
  assert.equal(response.status, 200, 'handler 正常结束');
  assert.deepEqual(seen, { a: 1 }, 'run 的第三参是解析后的对象');

  const small = wrapper.route({
    name: 'small',
    path: '/small',
    method: 'POST',
    parseBody: { maxBytes: 16 },
    run: async () => {},
  });
  const rejected = await callRoute(small, { method: 'POST', headers: LOOPBACK_HEADERS, body: '{"a":"1234567890123456"}' });
  assert.equal(rejected.status, 400, 'parseBody 对象形式的 maxBytes 生效');
  assert.equal(rejected.json.message, 'body exceeds 16 bytes', '超限消息按传入的 maxBytes');
});
