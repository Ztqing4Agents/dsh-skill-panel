/**
 * `index.js` — the host entry: config resolution, one-shot apply, route registration.
 *
 * Contract: docs/contracts/architecture.md , docs/contracts/client.md (initialisation) and docs/contracts/backend-api.md (routes).
 *
 * `apply` carries a module-level guard against a second apply while the first is still
 * mounted (registering an exact route twice throws and would take the boot down). The
 * guard resets when the host runs the effect cleanup, so a plugin disposed and applied
 * again in the same process gets its routes back. The guard is module state, shared by
 * every case in this file: each case that applies the plugin owns the order of its
 * apply / re-apply / cleanup. The first case cleans up at its end; the "second apply is
 * a no-op" case then applies while its own guard is active and cleans up after itself;
 * the re-apply-after-dispose cases each start from a cleared guard.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { apply, inject, name } from '../../index.js';
import { ROUTES } from '../../lib/routes.js';
import { LOOPBACK_HEADERS, callRoute } from '../helpers/http.mjs';
import { customTree, skillFile } from '../helpers/tree.mjs';

const exec = promisify(execFile);

/**
 * A host context that records what the plugin does to it. Registrations are removed when
 * their disposer runs, as the host's exact-route table does.
 * @param {{throwOnDispose?: boolean}} [options] - make a disposer throw.
 * @returns {{ctx: object, registrations: object[], cleanups: Function[]}} the fake context.
 */
function fakeContext(options = {}) {
  const registrations = [];
  const cleanups = [];
  const ctx = {
    logger: { warn: () => {} },
    webServer: {
      register: (route) => {
        registrations.push(route);
        return () => {
          if (options.throwOnDispose === true) throw new Error('disposer failed');
          const at = registrations.indexOf(route);
          if (at !== -1) registrations.splice(at, 1);
        };
      },
    },
    skills: undefined,
    sessions: undefined,
    effect: (callback) => {
      const dispose = callback();
      cleanups.push(dispose);
      return () => {};
    },
  };
  return { ctx, registrations, cleanups };
}

test('插件自报的名字与必需服务与设计一致', () => {
  assert.equal(name, 'dsh-skill-panel', '插件名是内部短 id（与路由前缀、状态目录、patch 的 insert[].id 同源），不等于 scoped 包名');
  assert.deepEqual(inject, ['webServer', 'skills', 'sessions'], '必需服务是 webServer/skills/sessions');
});

test('首次 apply 注册十六条路由，且扫描的是 config 指定的目录', async () => {
  const tree = await customTree({ 'configured-skill': skillFile({ name: 'configured-skill' }) });
  try {
    const { ctx, registrations, cleanups } = fakeContext();
    apply(ctx, { dshHome: tree.dshHome, skillsRoot: tree.skillsRoot });
    assert.equal(registrations.length, 16, '一次 apply 注册十六条路由（本地面 7 + 市场面 7 条旧 exact + sources 一条 prefix）');
    assert.deepEqual(registrations.map((route) => route.path).sort(), [
      '/api/dsh-skill-panel/add',
      '/api/dsh-skill-panel/detail',
      '/api/dsh-skill-panel/health',
      '/api/dsh-skill-panel/list',
      '/api/dsh-skill-panel/market/bootstrap',
      '/api/dsh-skill-panel/market/detail',
      '/api/dsh-skill-panel/market/icons',
      '/api/dsh-skill-panel/market/install',
      '/api/dsh-skill-panel/market/installed',
      '/api/dsh-skill-panel/market/list',
      '/api/dsh-skill-panel/market/sources',
      '/api/dsh-skill-panel/market/update',
      '/api/dsh-skill-panel/market/versions',
      '/api/dsh-skill-panel/provider-toggle',
      '/api/dsh-skill-panel/remove',
      '/api/dsh-skill-panel/toggle',
    ], '十六条注册与设计一致（market/sources 只注册一条 prefix：GET 列表 / POST 添加 / DELETE 删除）');
    assert.equal(registrations.every((route) => typeof route.handler === 'function'), true, '每条路由都有 handler');
    assert.equal(registrations.filter((route) => route.kind === 'exact').length, 15, '十五条 exact 路由');
    assert.deepEqual(
      registrations.filter((route) => route.kind === 'prefix').map((route) => route.path),
      [ROUTES.marketSources],
      '唯一一条 prefix 路由是 market/sources',
    );

    const list = registrations.find((route) => route.path === ROUTES.list);
    const response = await callRoute(list, { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, '注册出来的 list 路由可调用');
    const rows = response.json.data.groups.flatMap((group) => group.skills);
    assert.deepEqual(rows.map((row) => row.name), ['configured-skill'], 'config 指定的技能根被扫描');
    assert.equal(response.json.data.cwd, process.cwd(), '没有会话时 cwd 回落到进程工作目录');

    const health = registrations.find((route) => route.path === ROUTES.health);
    const healthResponse = await callRoute(health, { headers: LOOPBACK_HEADERS });
    assert.equal(healthResponse.json.data.dshHome, tree.dshHome, 'health 报出 config 指定的 dshHome');
    assert.equal(healthResponse.json.data.skillsRoot, tree.skillsRoot, 'health 报出 config 指定的 skillsRoot');

    assert.equal(cleanups.length, 1, 'apply 通过 ctx.effect 登记了路由清理函数');
    assert.equal(typeof cleanups[0], 'function', '清理函数可调用');
    // Leave the guard reset for the cases below; cleanup itself is asserted here once.
    cleanups[0]();
    assert.equal(registrations.length, 0, '清理之后宿主的路由表里一条也不剩');
  } finally {
    await tree.cleanup();
  }
});

test('第二次 apply 是空操作（重复注册 exact 路由会让宿主抛错）', () => {
  const { ctx, registrations, cleanups } = fakeContext();
  apply(ctx, {});
  assert.equal(registrations.length, 16, '本轮第一条 apply 在活跃状态下注册了十六条路由');
  apply(ctx, {});
  assert.equal(registrations.length, 16, '活跃状态下第二次 apply 不再注册任何路由');
  // Hand the guard back to a clean state so the apply-after-dispose case below starts fresh.
  cleanups[0]();
});

test('清理后再 apply：同一进程里路由能重新挂载', async () => {
  const tree = await customTree({ 'configured-skill': skillFile({ name: 'configured-skill' }) });
  try {
    const { ctx, registrations, cleanups } = fakeContext();
    apply(ctx, { dshHome: tree.dshHome, skillsRoot: tree.skillsRoot });
    assert.equal(registrations.length, 16, '第一条 apply 注册十六条路由');
    cleanups[0]();
    assert.equal(registrations.length, 0, '清理之后宿主的路由表里一条也不剩');
    const again = fakeContext();
    apply({ ...ctx, webServer: again.ctx.webServer, effect: again.ctx.effect }, { dshHome: tree.dshHome, skillsRoot: tree.skillsRoot });
    assert.equal(again.registrations.length, 16, '清理之后再 apply 重新注册十六条路由');
    assert.equal(again.registrations.filter((route) => route.kind === 'exact').length, 15, '重新挂载的路由里十五条 exact');
    assert.equal(again.registrations.filter((route) => route.kind === 'prefix').length, 1, '重新挂载的路由里一条 prefix');
    const health = again.registrations.find((route) => route.path === ROUTES.health);
    const response = await callRoute(health, { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, '重新挂载后的 health 路由可调用');
    again.cleanups[0]();
  } finally {
    await tree.cleanup();
  }
});

test('清理抛错（disposer 失败）也会复位守卫：同进程仍能重新 apply', () => {
  const { ctx, registrations, cleanups } = fakeContext({ throwOnDispose: true });
  apply(ctx, {});
  assert.equal(registrations.length, 16, '第一条 apply 注册十六条');
  assert.throws(() => cleanups[0](), /disposer failed/, 'disposer 抛错原样传出');
  const again = fakeContext();
  apply(again.ctx, {});
  assert.equal(again.registrations.length, 16, 'disposer 抛错之后守卫仍已复位');
  again.cleanups[0]();
});

test('没有 config 时回落到 $DSH_HOME，再回落到 ~/.dsh', async () => {
  const home = await mkdtemp(join(tmpdir(), 'skc-dshhome-'));
  try {
    const indexPath = new URL('../../index.js', import.meta.url).href;
    // 以前这里用「最后注册的那条路由」当 health 使。市场面把 install 排在 health 之后，
    // 于是它拿到的是 POST 路由、返回 E_METHOD —— 脆弱断言，与 health 本身无关。
    // 现在按 ROUTES.health 的路径挑，路由表怎么排序都不影响这条用例。
    const script = `
      import { Readable } from 'node:stream';
      import { apply } from ${JSON.stringify(indexPath)};
      const registered = [];
      const ctx = {
        logger: { warn: () => {} },
        webServer: { register: (route) => { registered.push(route); return () => {}; } },
        effect: (callback) => {
          callback();
        },
      };
      apply(ctx, undefined);
      const health = registered.find((route) => route.path === ${JSON.stringify(ROUTES.health)});
      if (health === undefined) throw new Error('apply registered no health route');
      await health.handler(
        Object.assign(Readable.from([]), {
          method: 'GET',
          url: '/',
          headers: { host: '127.0.0.1:5173' },
          socket: { remoteAddress: '127.0.0.1' },
        }),
        { statusCode: 0, setHeader: () => {}, end: (payload) => console.log(payload) },
      );
    `;
    const { stdout } = await exec(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, DSH_HOME: home },
    });
    const payload = JSON.parse(stdout.trim().split('\n').at(-1));
    assert.equal(payload.code, 'OK', '子进程里的 health 调用成功');
    assert.equal(payload.data.dshHome, home, '$DSH_HOME 决定 dshHome');
    assert.equal(payload.data.skillsRoot, join(home, 'skills'), '$DSH_HOME/skills 是默认技能根');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});


test('防重入守卫按 ctx 实例化：不同 ctx 各自挂载、同 ctx 幂等、dispose 后可重挂', () => {
  const first = fakeContext();
  const second = fakeContext();
  try {
    apply(first.ctx, {});
    apply(second.ctx, {});
    assert.equal(first.registrations.length, 16, '第一个 ctx 挂载十六条');
    assert.equal(second.registrations.length, 16, '第二个 ctx 各自挂载十六条');
    apply(first.ctx, {});
    assert.equal(first.registrations.length, 16, '同一个 ctx 二次 apply 是空操作');
    assert.equal(first.cleanups.length, 1, '二次 apply 没有新增 effect');
    first.cleanups[0]();
    assert.equal(first.registrations.length, 0, '第一个 ctx 清理后路由清空');
    assert.equal(second.registrations.length, 16, '第二个 ctx 不受影响');
    apply(first.ctx, {});
    assert.equal(first.registrations.length, 16, '第一个 ctx dispose 后可以重挂');
  } finally {
    if (first.cleanups.length > 0) first.cleanups.at(-1)();
    if (second.cleanups.length > 0) second.cleanups.at(-1)();
  }
});
