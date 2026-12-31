/**
 * `lib/routes.js` — the sixteen exact routes plus one prefix route, one shared guard,
 * one identity check.
 *
 * Contracts: docs/contracts/backend-api.md (route table), (path identity) and
 * (local codes); docs/contracts/backend-api.md (the market routes) and (market codes);
 * case ids K14 (the one status table the write face has), K18, K19, K20, K21, K29–K31.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, lstat, mkdir, readdir, readFile, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { WRITE_STATUS, ROUTES, makeRoutes, statusOf } from '../../lib/routes.js';
import { asLocalError } from '../../lib/local/errors.js';
import { LOOPBACK_HEADERS, callRoute } from '../helpers/http.mjs';
import { ROOT } from '../helpers/ssr.mjs';
import { customTree, skillFile } from '../helpers/tree.mjs';

/** The field the toggle route rewrites. */
const FIELD = 'disable-model-invocation';

/**
 * Mount the routes over one temporary DSH home.
 * @param {{registry?: object, sessions?: object, entries?: Record<string, Buffer|string>}} [options] - host service stubs and tree.
 * @returns {Promise<{byPath: Record<string, object>, prefixByPath: Record<string, object>,
 *   routes: object[], tree: object, targetRepo: string, linkedPath: string,
 *   close: () => Promise<void>}>} the mounted routes.
 */
async function mount(options = {}) {
  const tree = await customTree(options.entries ?? {
    'hand-made': skillFile({ name: 'hand-made' }),
    'commented': skillFile({ name: 'commented', extra: [`${FIELD}: true  # turned off`] }),
  });
  const targetRepo = join(tree.dshHome, 'target-repo');
  await mkdir(targetRepo, { recursive: true });
  await writeFile(join(targetRepo, 'SKILL.md'), skillFile({ name: 'linked-skill' }));
  await symlink('../target-repo', join(tree.skillsRoot, 'linked-skill'), 'dir');
  const routes = makeRoutes({}, {
    dshHome: tree.dshHome,
    skillsRoot: tree.skillsRoot,
    version: '9.9.9-test',
    registry: options.registry,
    sessions: options.sessions,
    logger: { warn: () => {} },
  });
  return {
    // `market/sources` is registered twice (an exact GET and a prefix POST/DELETE on the
    // same path); `byPath` keeps the exact route so a path-keyed lookup still reaches the
    // read half, and `prefixByPath` holds the prefix half.
    byPath: Object.fromEntries(routes.filter((route) => route.kind === 'exact').map((route) => [route.path, route])),
    prefixByPath: Object.fromEntries(routes.filter((route) => route.kind === 'prefix').map((route) => [route.path, route])),
    routes,
    tree,
    targetRepo,
    linkedPath: join(tree.skillsRoot, 'linked-skill', 'SKILL.md'),
    close: tree.cleanup,
  };
}

test('路由表就是设计里的十六条路径：十五条 exact + 一条 market/sources prefix（本地面 7 + 市场面 9 路径）', () => {
  assert.deepEqual(ROUTES, {
    list: '/api/dsh-skill-panel/list',
    detail: '/api/dsh-skill-panel/detail',
    toggle: '/api/dsh-skill-panel/toggle',
    providerToggle: '/api/dsh-skill-panel/provider-toggle',
    health: '/api/dsh-skill-panel/health',
    marketBootstrap: '/api/dsh-skill-panel/market/bootstrap',
    marketList: '/api/dsh-skill-panel/market/list',
    marketDetail: '/api/dsh-skill-panel/market/detail',
    marketInstalled: '/api/dsh-skill-panel/market/installed',
    marketInstall: '/api/dsh-skill-panel/market/install',
    marketVersions: '/api/dsh-skill-panel/market/versions',
    marketUpdate: '/api/dsh-skill-panel/market/update',
    marketIcons: '/api/dsh-skill-panel/market/icons',
    marketSources: '/api/dsh-skill-panel/market/sources',
    add: '/api/dsh-skill-panel/add',
    remove: '/api/dsh-skill-panel/remove',
  }, '十六条路径与设计逐字一致（本地面 7 条 + 市场面 9 条，见 backend-api.md 路由清单）');
});

test('路由表 16 条 = 15 条 exact + 1 条 prefix（market/sources 整条 path 一条 prefix，按方法分派）', async () => {
  const mounted = await mount();
  try {
    const routes = mounted.routes;
    assert.equal(routes.length, 16, '一共注册十六条路由');
    assert.equal(routes.filter((route) => route.kind === 'exact').length, 15, '十五条 exact 路由');
    assert.deepEqual(
      routes.filter((route) => route.kind === 'prefix').map((route) => route.path),
      [ROUTES.marketSources],
      '唯一一条 prefix 路由是 market/sources（GET 列表 / POST 添加 / DELETE 删除）',
    );
    assert.equal(
      routes.filter((route) => route.path.includes('/market/')).length,
      9,
      '市场面恰好九条（bootstrap/list/detail/installed/install/versions/update/icons/sources prefix）',
    );
  } finally {
    await mounted.close();
  }
});

test('K21 list 返回三分区、计数与账本诊断，形状与 ListPayload 一致', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'list 返回 200');
    assert.equal(response.json.code, 'OK', '信封 code 是 OK');
    const data = response.json.data;
    assert.deepEqual(data.groups.map((group) => group.key), ['builtin', 'local', 'installed'], '三分区顺序恒为内置/本地/已安装');
    assert.equal(data.counts.total, 3, '计数等于三行');
    assert.equal(data.counts.disabled, 1, '只有 commented 一行是停用');
    assert.equal(data.counts.excluded, 0, '本树没有被排除的根');
    assert.equal(data.complete, false, '没有注册表时 complete 为 false');
    assert.equal(Array.isArray(data.diagnostics), true, 'diagnostics 是数组');
    assert.equal(typeof data.cwd, 'string', 'cwd 是字符串');
  } finally {
    await mounted.close();
  }
});

test('list 里软链行的 path 为 null、realPath 指向目标（三层拦截的第一层）', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    const rows = response.json.data.groups.flatMap((group) => group.skills);
    const linked = rows.find((row) => row.name === 'linked-skill');
    assert.equal(linked.symlink, true, '行上带 symlink 事实');
    assert.equal(linked.path, null, '软链行没有可写路径');
    assert.equal(linked.realPath, await realpath(join(mounted.targetRepo, 'SKILL.md')), 'realPath 指向链接目标（realpath 归一化后）');
    assert.equal(linked.writable, false, '软链行不可写');
    assert.equal(linked.readonlyReason, 'symlink', '只读原因是 symlink');
    assert.equal(linked.partition, 'local', '软链技能归入本地');
  } finally {
    await mounted.close();
  }
});

test('K19 非 loopback 请求 403，且没有发生任何写入', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const before = await readFile(file);
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'hand-made', path: file, enabled: false }),
      remoteAddress: '10.0.0.2',
    });
    assert.equal(response.status, 403, '非回环来源被拒绝为 403');
    assert.equal(response.json.code, 'E_FORBIDDEN', '错误码是 E_FORBIDDEN');
    const after = await readFile(file);
    assert.equal(after.equals(before), true, '被拒绝的请求没有改动技能文件');
  } finally {
    await mounted.close();
  }
});

test('K19 带 x-forwarded-for 的请求 403', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.list], {
      headers: { ...LOOPBACK_HEADERS, 'x-forwarded-for': '127.0.0.1' },
    });
    assert.equal(response.status, 403, '带转发头的请求被拒绝');
    assert.equal(response.json.code, 'E_FORBIDDEN', '错误码是 E_FORBIDDEN');
  } finally {
    await mounted.close();
  }
});

test('K19 cross-site 请求 403', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.list], {
      headers: { ...LOOPBACK_HEADERS, 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(response.status, 403, 'cross-site 请求被拒绝');
    assert.equal(response.json.code, 'E_FORBIDDEN', '错误码是 E_FORBIDDEN');
  } finally {
    await mounted.close();
  }
});

test('K19 方法不对时 405，且先过围栏再判方法', async () => {
  const mounted = await mount();
  try {
    const wrongMethod = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'GET', headers: LOOPBACK_HEADERS });
    assert.equal(wrongMethod.status, 405, 'GET /toggle 返回 405');
    assert.equal(wrongMethod.json.code, 'E_METHOD', '错误码是 E_METHOD');
    const wrongList = await callRoute(mounted.byPath[ROUTES.list], { method: 'POST', headers: LOOPBACK_HEADERS, body: '{}' });
    assert.equal(wrongList.status, 405, 'POST /list 返回 405');
    const notLocalWrongMethod = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'GET', remoteAddress: '10.0.0.2' });
    assert.equal(notLocalWrongMethod.status, 403, '非回环即使方法也错，先报 403（围栏在前）');
  } finally {
    await mounted.close();
  }
});

test('坏 JSON、超限正文、非对象正文都返回 400 E_BAD_REQUEST', async () => {
  const mounted = await mount();
  try {
    const broken = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'POST', headers: LOOPBACK_HEADERS, body: '{oops' });
    assert.equal(broken.status, 400, '坏 JSON 返回 400');
    assert.equal(broken.json.code, 'E_BAD_REQUEST', '错误码是 E_BAD_REQUEST');

    const empty = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'POST', headers: LOOPBACK_HEADERS });
    assert.equal(empty.status, 400, '空正文返回 400');

    const array = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'POST', headers: LOOPBACK_HEADERS, body: '[]' });
    assert.equal(array.status, 400, '数组正文返回 400');
  } finally {
    await mounted.close();
  }
});

test('K20 70 KiB 正文返回 400 E_BAD_REQUEST', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: `{"pad":"${'x'.repeat(70 * 1024)}"}`,
    });
    assert.equal(response.status, 400, '超限正文返回 400');
    assert.equal(response.json.code, 'E_BAD_REQUEST', '错误码是 E_BAD_REQUEST');
  } finally {
    await mounted.close();
  }
});

test('名字不合文法返回 400 E_BAD_NAME', async () => {
  const mounted = await mount();
  try {
    for (const name of ['Bad_Name', 'a--b', '', 42]) {
      const response = await callRoute(mounted.byPath[ROUTES.toggle], {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: JSON.stringify({ name, path: join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md'), enabled: true }),
      });
      assert.equal(response.status, 400, `名字 ${JSON.stringify(name)} 返回 400`);
      assert.equal(response.json.code, 'E_BAD_NAME', '错误码是 E_BAD_NAME');
    }
  } finally {
    await mounted.close();
  }
});

test('路径不是绝对 SKILL.md 返回 400 E_BAD_PATH（任意路径一律拒绝）', async () => {
  const mounted = await mount();
  try {
    for (const path of ['skills/hand-made/SKILL.md', '/etc/passwd', '/skills/hand-made/README.md', '', 42]) {
      const response = await callRoute(mounted.byPath[ROUTES.toggle], {
        method: 'POST',
        headers: LOOPBACK_HEADERS,
        body: JSON.stringify({ name: 'hand-made', path, enabled: true }),
      });
      assert.equal(response.status, 400, `路径 ${JSON.stringify(path)} 返回 400`);
      assert.equal(response.json.code, 'E_BAD_PATH', '错误码是 E_BAD_PATH');
    }
  } finally {
    await mounted.close();
  }
});

test('enabled 不是布尔时返回 400 E_BAD_REQUEST', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'hand-made', path: join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md'), enabled: 'yes' }),
    });
    assert.equal(response.status, 400, '字符串 enabled 返回 400');
    assert.equal(response.json.code, 'E_BAD_REQUEST', '错误码是 E_BAD_REQUEST');
  } finally {
    await mounted.close();
  }
});

test('K18 重新扫描后该 name 不存在返回 404 E_NOT_FOUND', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'never-existed', path: join(mounted.tree.skillsRoot, 'never-existed', 'SKILL.md'), enabled: true }),
    });
    assert.equal(response.status, 404, '未知 name 返回 404');
    assert.equal(response.json.code, 'E_NOT_FOUND', '错误码是 E_NOT_FOUND');
  } finally {
    await mounted.close();
  }
});

test('K18 软链行返回 409 E_SYMLINK_READONLY，且目标文件字节前后完全相同', async () => {
  const mounted = await mount();
  try {
    const target = join(mounted.targetRepo, 'SKILL.md');
    const before = await readFile(target);
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'linked-skill', path: mounted.linkedPath, enabled: false }),
    });
    assert.equal(response.status, 409, '写软链技能返回 409');
    assert.equal(response.json.code, 'E_SYMLINK_READONLY', '错误码是 E_SYMLINK_READONLY');
    const after = await readFile(target);
    assert.equal(after.equals(before), true, '软链目标文件的字节完全没变');
  } finally {
    await mounted.close();
  }
});

test('K18 同名但路径不同返回 409 E_STALE_PATH，且不写任何文件', async () => {
  const mounted = await mount();
  try {
    const other = join(mounted.targetRepo, 'SKILL.md');
    const before = await readFile(other);
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'hand-made', path: other, enabled: false }),
    });
    assert.equal(response.status, 409, '同名换路径返回 409');
    assert.equal(response.json.code, 'E_STALE_PATH', '错误码是 E_STALE_PATH');
    const after = await readFile(other);
    assert.equal(after.equals(before), true, '被冒名的那个文件没有被写');
    const row = await readFile(join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md'), 'utf8');
    assert.equal(row.includes(FIELD), false, '真正的同名技能也没有被写');
  } finally {
    await mounted.close();
  }
});

test('K18 身份一致时写成功：200 + 文件里只多了那一个键', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const before = await readFile(file);
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'hand-made', path: file, enabled: false }),
    });
    assert.equal(response.status, 200, '身份一致的写请求返回 200');
    assert.deepEqual(response.json.data, { name: 'hand-made', enabled: false, modelInvocable: false, path: file }, '返回写后的身份与状态');
    const after = await readFile(file);
    assert.equal(after.toString('utf8').includes(`${FIELD}: true`), true, '文件里出现停用键');
    const delta = after.length - before.length;
    assert.equal(delta, `${FIELD}: true\n`.length, '只增加了一行（键 + 换行）');
  } finally {
    await mounted.close();
  }
});

test('写同一状态两次都成功，第二次不改字节（幂等）', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    const body = JSON.stringify({ name: 'hand-made', path: file, enabled: false });
    await callRoute(mounted.byPath[ROUTES.toggle], { method: 'POST', headers: LOOPBACK_HEADERS, body });
    const first = await readFile(file);
    const second = await callRoute(mounted.byPath[ROUTES.toggle], { method: 'POST', headers: LOOPBACK_HEADERS, body });
    const after = await readFile(file);
    assert.equal(second.status, 200, '第二次写入仍返回 200');
    assert.equal(after.equals(first), true, '第二次写入不变更任何字节');
  } finally {
    await mounted.close();
  }
});

test('写成功后 list 里该行变成停用，计数同步', async () => {
  const mounted = await mount();
  try {
    const file = join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md');
    await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'hand-made', path: file, enabled: false }),
    });
    const response = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    const rows = response.json.data.groups.flatMap((group) => group.skills);
    const row = rows.find((entry) => entry.name === 'hand-made');
    assert.equal(row.enabled, false, '再读时该行是停用');
    assert.equal(response.json.data.counts.disabled, 2, '停用计数从 1 变 2');
  } finally {
    await mounted.close();
  }
});

test('provider-toggle 对文件型行返回 404（不是内置行就没有面板存储）', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.providerToggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ provider: 'filesystem', name: 'hand-made', enabled: false }),
    });
    assert.equal(response.status, 404, '文件型行返回 404');
    assert.equal(response.json.code, 'E_NOT_FOUND', '错误码是 E_NOT_FOUND');
  } finally {
    await mounted.close();
  }
});

test('provider-toggle 的 provider 非法时返回 400', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.providerToggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ provider: 'x'.repeat(65), name: 'office', enabled: false }),
    });
    assert.equal(response.status, 400, '超长 provider 返回 400');
    assert.equal(response.json.code, 'E_BAD_REQUEST', '错误码是 E_BAD_REQUEST');
  } finally {
    await mounted.close();
  }
});

test('provider-toggle 对内建行写面板存储，随后的 list 反映停用', async () => {
  const registry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'office', provider: 'runtime', source: 'runtime', description: 'Built-in office skill.' }],
    }),
  };
  const mounted = await mount({ registry });
  try {
    const toggle = await callRoute(mounted.byPath[ROUTES.providerToggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ provider: 'runtime', name: 'office', enabled: false }),
    });
    assert.equal(toggle.status, 200, '内建行写面板存储返回 200');
    assert.deepEqual(toggle.json.data, { provider: 'runtime', name: 'office', disabled: true }, '返回停用结果');
    const store = JSON.parse(await readFile(join(mounted.tree.dshHome, 'dsh-skill-panel', 'provider-toggles.json'), 'utf8'));
    assert.deepEqual(store.disabled, [{ provider: 'runtime', name: 'office' }], '存储里登记了这条身份');

    const list = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    const builtin = list.json.data.groups[0].skills.find((row) => row.name === 'office');
    assert.equal(builtin.partition, 'builtin', '该行归入内置技能配置');
    assert.equal(builtin.enabled, false, '存储里的停用反映到列表');
    assert.equal(builtin.readonlyReason, 'provider-store', '内置行写明它写面板存储');
  } finally {
    await mounted.close();
  }
});

test('K21 health 的 counts.disabled 计入面板停用的内置行，与 list 口径一致', async () => {
  const registry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'office', provider: 'runtime', source: 'runtime', description: 'Built-in office skill.' }],
    }),
  };
  const mounted = await mount({ registry });
  try {
    const before = await callRoute(mounted.byPath[ROUTES.health], { headers: LOOPBACK_HEADERS });
    assert.equal(before.status, 200, 'health 200');
    assert.equal(before.json.data.providerToggles.disabled, 0, '初始没有停用项');
    const baseline = before.json.data.counts.disabled;
    assert.equal(typeof baseline, 'number', '初始 counts.disabled 是数字');

    const toggle = await callRoute(mounted.byPath[ROUTES.providerToggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ provider: 'runtime', name: 'office', enabled: false }),
    });
    assert.equal(toggle.status, 200, '停用内置行成功');

    const health = await callRoute(mounted.byPath[ROUTES.health], { headers: LOOPBACK_HEADERS });
    const list = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    assert.equal(health.json.data.providerToggles.disabled, 1, 'providerToggles 报出一条停用');
    assert.equal(health.json.data.counts.disabled, baseline + 1, 'health 的行计数也把内置停用行算进去（mergeCatalog 收到 providerDisabled）');
    assert.equal(health.json.data.counts.disabled, list.json.data.counts.disabled, 'health 与 list 的 counts.disabled 一致');
    assert.equal(health.json.data.counts.total, list.json.data.counts.total, '总行数也一致（同一棵目录树）');
  } finally {
    await mounted.close();
  }
});

test('provider-toggle 用另一个 provider 冒名内建行返回 404', async () => {
  const registry = {
    snapshot: async () => ({ complete: true, skills: [{ name: 'office', provider: 'runtime', source: 'runtime' }] }),
  };
  const mounted = await mount({ registry });
  try {
    const response = await callRoute(mounted.byPath[ROUTES.providerToggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ provider: 'other-provider', name: 'office', enabled: false }),
    });
    assert.equal(response.status, 404, 'provider 不匹配返回 404');
  } finally {
    await mounted.close();
  }
});

test('health 报出目录、计数、台账来源与存储可读性', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.health], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'health 返回 200');
    const data = response.json.data;
    assert.equal(data.ok, true, 'ok 为 true');
    assert.equal(data.version, '9.9.9-test', '版本来自 deps');
    assert.equal(data.dshHome, mounted.tree.dshHome, 'dshHome 透传配置值');
    assert.equal(data.skillsRoot, mounted.tree.skillsRoot, 'skillsRoot 透传配置值');
    assert.deepEqual(data.ledger.sources, [], '没有台账时 sources 为空');
    assert.deepEqual(data.providerToggles, { readable: true, disabled: 0 }, '存储可读且没有停用项');
    assert.equal(data.complete, false, '没有注册表时 complete 为 false');
  } finally {
    await mounted.close();
  }
});

test('health 只接受 GET', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.health], { method: 'POST', headers: LOOPBACK_HEADERS, body: '{}' });
    assert.equal(response.status, 405, 'POST /health 返回 405');
  } finally {
    await mounted.close();
  }
});

test('cwd 先取 ?cwd=，再取活跃会话的 cwd，最后回落到进程工作目录', async () => {
  const sessions = { list: () => [{ header: { cwd: '/work-from-session' } }, { header: { cwd: '/second' } }] };
  const mounted = await mount({ sessions });
  try {
    const fromSession = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    assert.equal(fromSession.json.data.cwd, '/work-from-session', '没有 ?cwd= 时取第一个活跃会话的目录');

    const fromQuery = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS, url: '/?cwd=%2Fwork-from-query' });
    assert.equal(fromQuery.json.data.cwd, '/work-from-query', '?cwd= 优先于会话');
  } finally {
    await mounted.close();
  }
});

test('会话服务抛错或 url 无法解析时 cwd 回落到进程工作目录', async () => {
  const mounted = await mount({ sessions: { list: () => { throw new Error('no sessions'); } } });
  try {
    const response = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS, url: ':::' });
    assert.equal(response.status, 200, '取不到 cwd 也照常返回列表');
    assert.equal(response.json.data.cwd, process.cwd(), 'cwd 回落到进程工作目录');
  } finally {
    await mounted.close();
  }
});

test('用文件路由去写一行内置技能：409 E_NOT_WRITABLE（内置行必须走 provider-toggle）', async () => {
  const registry = {
    snapshot: async () => ({ complete: true, skills: [{ name: 'office', provider: 'runtime', source: 'runtime' }] }),
  };
  const mounted = await mount({ registry });
  try {
    const response = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'office', path: join(mounted.tree.skillsRoot, 'office', 'SKILL.md'), enabled: false }),
    });
    assert.equal(response.status, 409, '内置行没有可写文件，返回 409');
    assert.equal(response.json.code, 'E_NOT_WRITABLE', '错误码是 E_NOT_WRITABLE');
  } finally {
    await mounted.close();
  }
});

test('KI-3 回归（路由层）：目录是真目录、仅 SKILL.md 是软链 → 409 E_SYMLINK_READONLY 且零写入', async () => {
  const tree = await customTree({ 'link-file': skillFile({ name: 'link-file', description: 'SKILL.md is a symlink.' }) });
  try {
    const shared = join(tree.dshHome, 'shared.md');
    const linkedFile = join(tree.skillsRoot, 'link-file', 'SKILL.md');
    const original = await readFile(linkedFile);
    await unlink(linkedFile);
    await writeFile(shared, original);
    await symlink(shared, linkedFile);
    const sharedBefore = await readFile(shared);

    const routes = makeRoutes({}, {
      dshHome: tree.dshHome,
      skillsRoot: tree.skillsRoot,
      version: '9.9.9-test',
      registry: undefined,
      sessions: undefined,
      logger: { warn: () => {} },
    });
    const byPath = Object.fromEntries(routes.map((route) => [route.path, route]));

    const response = await callRoute(byPath[ROUTES.toggle], {
      method: 'POST',
      headers: LOOPBACK_HEADERS,
      body: JSON.stringify({ name: 'link-file', path: linkedFile, enabled: false }),
    });
    assert.equal(response.status, 409, '写软链 SKILL.md 返回 409');
    assert.equal(response.json.code, 'E_SYMLINK_READONLY', '错误码是 E_SYMLINK_READONLY（不再是 E_FILE_CHANGED）');
    const sharedAfter = await readFile(shared);
    assert.equal(sharedAfter.equals(sharedBefore), true, '链接目标的字节没有被改');
    const info = await lstat(linkedFile);
    assert.equal(info.isSymbolicLink(), true, 'SKILL.md 仍是软链，没有被替换成普通文件');
  } finally {
    await tree.cleanup();
  }
});

test('已知边界（记录现状）：目录是真目录、SKILL.md 是软链时，该行仍带开关（点击才 409）', async () => {
  // 扫描层只看目录条目的 lstat，所以这种形态的行 symlink=false、writable=true → 面板渲染开关；
  // 真正拦住写入的是路由/写入层的 lstat(file)。行为安全（零写入），只是「不渲染开关」那一档
  // 没覆盖到这种构造场景。报告 KI-6 记录此现状，等队长裁决是否首版接受。
  const tree = await customTree({ 'link-file': skillFile({ name: 'link-file' }) });
  try {
    const linkedFile = join(tree.skillsRoot, 'link-file', 'SKILL.md');
    const original = await readFile(linkedFile);
    await unlink(linkedFile);
    await writeFile(join(tree.dshHome, 'shared.md'), original);
    await symlink(join(tree.dshHome, 'shared.md'), linkedFile);

    const routes = makeRoutes({}, {
      dshHome: tree.dshHome,
      skillsRoot: tree.skillsRoot,
      version: '9.9.9-test',
      registry: undefined,
      sessions: undefined,
      logger: { warn: () => {} },
    });
    const list = routes.find((route) => route.path === ROUTES.list);
    const response = await callRoute(list, { headers: LOOPBACK_HEADERS });
    const row = response.json.data.groups.flatMap((group) => group.skills).find((entry) => entry.name === 'link-file');
    assert.equal(row.symlink, false, '扫描层按目录条目判定，因此 symlink 为 false');
    assert.equal(row.writable, true, '因此该行被标成可写（面板会渲染开关）');
    assert.equal(row.readonlyReason, null, '没有只读原因，故不渲染只读标记');
  } finally {
    await tree.cleanup();
  }
});

/* ------------------------------------ K112 · 第 12 条路由 `detail`：围栏与出参 */

/** The `_meta.json`-free fixture the detail tests re-read on every request. */
const DETAIL_ENTRIES = {
  'hand-made': skillFile({ name: 'hand-made', description: 'Hand written.', body: '# 标题\n\n正文一段。\n' }),
};

/**
 * One `detail` request.
 * @param {object} mounted - the mounted routes.
 * @param {string} query - the query string, e.g. `?name=hand-made`.
 * @param {object} [options] - request overrides.
 * @returns {Promise<{status: number, headers: object, body: string, json: unknown}>} the response.
 */
const detailOf = (mounted, query, options = {}) => callRoute(mounted.byPath[ROUTES.detail], {
  url: `${ROUTES.detail}${query}`,
  headers: LOOPBACK_HEADERS,
  ...options,
});

test('K112 detail 在表里，正常行 200：出参形状 + 已去 frontmatter 的正文 + 相对路径清单', async () => {
  const mounted = await mount({ entries: DETAIL_ENTRIES });
  try {
    assert.equal(ROUTES.detail, '/api/dsh-skill-panel/detail', '路径就是契约里那一条');
    assert.equal(Object.keys(ROUTES).length, 16, 'route 表恰好 16 个路径（本地面 7 + 市场面 9）');

    const response = await detailOf(mounted, '?name=hand-made');
    assert.equal(response.status, 200, '正常行 200');
    const data = response.json.data;
    assert.deepEqual(Object.keys(data).sort(), [
      'body', 'files', 'filesTruncated', 'name', 'path', 'repoUrl', 'size', 'truncated',
    ], '出参是 SkillContent 的八个字段（本轮加 repoUrl）');
    // URL 由宿主拼：客户端不许造（硬约束 13），所以这里钉住「路由给、客户端只透传」。
    assert.equal(data.repoUrl, null, '没有 upstream 的行没有仓库地址（null 而不是空串）');
    const detailSource = await readFile(join(ROOT, 'src', 'client', 'domains', 'installed', 'detail.tsx'), 'utf8');
    assert.equal(/https?:\/\//.test(detailSource), false, '客户端源码里零字面量 URL（仓库地址只从 data.repoUrl 取）');
    assert.match(detailSource, /href=\{repoUrl\}/, '链接只吃 safeExternalUrl 校验后的 repoUrl');
    assert.match(detailSource, /rel="noopener noreferrer"/, '外链带 noopener noreferrer');
    assert.equal(data.name, 'hand-made', 'name 原样回传');
    assert.equal(data.path, join(mounted.tree.skillsRoot, 'hand-made', 'SKILL.md'), 'path 是本次实际读的那个文件');
    assert.equal(data.body, '# 标题\n\n正文一段。\n', '正文已去 frontmatter（不是手写正则切的）');
    assert.equal(data.body.includes('---'), false, '正文里没有 frontmatter 分隔符');
    assert.equal(data.truncated, false, '小文件不截断');
    assert.equal(data.filesTruncated, false, '清单不截断');
    assert.equal(data.size, (await lstat(data.path)).size, 'size 是文件字节数');
    assert.deepEqual(data.files, [{ path: 'SKILL.md', size: data.size }], '清单是相对技能目录的 / 分隔串');
    assert.equal(data.files[0].path.startsWith('/'), false, '清单里没有绝对路径');
  } finally {
    await mounted.close();
  }
});

test('K112 detail 软链行读 realPath；内置行 200 且 body / files 都是 null（不是错误）', async () => {
  const registry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'office', provider: 'runtime', source: 'runtime', description: 'Built-in office skill.' }],
    }),
  };
  const mounted = await mount({ entries: DETAIL_ENTRIES, registry });
  try {
    const linked = await detailOf(mounted, '?name=linked-skill');
    assert.equal(linked.status, 200, '软链行照样 200');
    const real = await realpath(join(mounted.targetRepo, 'SKILL.md'));
    assert.equal(linked.json.data.path, real, 'path 是 realPath（链路末端），不是软链自己那条');
    assert.notEqual(linked.json.data.path, mounted.linkedPath, 'path 不是软链自己那条（扫描层给的是 realPath）');
    assert.equal(linked.json.data.path.includes('target-repo'), true, 'path 指向软链解析出来的目标目录');
    assert.ok(linked.json.data.body.includes('linked-skill') === false, '正文里没有 frontmatter 的 name 行');
    assert.equal(linked.json.data.body.startsWith('# body'), true, '正文是目标文件的 body');

    const builtin = await detailOf(mounted, '?name=office');
    assert.equal(builtin.status, 200, '内置行也是 200（没有可读文件不是错误）');
    assert.deepEqual(
      [builtin.json.data.path, builtin.json.data.size, builtin.json.data.body, builtin.json.data.files],
      [null, null, null, null],
      '内置行四项都是 null',
    );
    assert.equal(builtin.json.data.truncated, false, '内置行 truncated 是 false');
    assert.equal(builtin.json.data.filesTruncated, false, '内置行 filesTruncated 是 false');
  } finally {
    await mounted.close();
  }
});

test('K112 detail 未知名 404、坏名 400，且坏名不触盘', async () => {
  const mounted = await mount({ entries: DETAIL_ENTRIES });
  try {
    const unknown = await detailOf(mounted, '?name=no-such-skill');
    assert.equal(unknown.status, 404, '没这条技能 404');
    assert.equal(unknown.json.code, 'E_NOT_FOUND', '错误码 E_NOT_FOUND');

    for (const bad of ['', '../..%2Fx', 'Bad-Name', 'UPPER', 'a..b', 'a/b', '%2e%2e%2f%2e%2e']) {
      const response = await detailOf(mounted, `?name=${bad}`);
      assert.equal(response.status, 400, `name=${bad} 是坏名 400（实际 ${response.status}）`);
      assert.equal(response.json.code, 'E_BAD_NAME', `name=${bad} 的错误码是 E_BAD_NAME`);
    }
    const missing = await detailOf(mounted, '');
    assert.equal(missing.status, 400, '不带 name 也按坏名处理');
  } finally {
    await mounted.close();
  }

  // 「不触盘」的证据：目录整个不在时，坏名仍然 400（先校验名字），好名字才走到扫描。
  const gone = await mount({ entries: DETAIL_ENTRIES });
  try {
    await rm(gone.tree.skillsRoot, { recursive: true, force: true });
    const bad = await detailOf(gone, '?name=Bad');
    assert.equal(bad.status, 400, '目录都不在时坏名照样 400（校验在扫描之前）');
    assert.equal(bad.json.code, 'E_BAD_NAME', '仍是 E_BAD_NAME');
    const good = await detailOf(gone, '?name=hand-made');
    assert.equal(good.status, 404, '同一个目录里好名字回落成「没这条技能」');
  } finally {
    await gone.close();
  }
});

test('K112 detail 只认 name：请求里的 path / dir / cwd 一律被忽略', async () => {
  const mounted = await mount({ entries: DETAIL_ENTRIES });
  try {
    const plain = await detailOf(mounted, '?name=hand-made');
    const spiked = await detailOf(mounted, '?name=hand-made&path=/etc/passwd&dir=/etc&cwd=/etc');
    assert.equal(spiked.status, plain.status, '状态码一模一样');
    assert.equal(spiked.body, plain.body, '响应逐字节相同（多余参数没有参与任何决策）');
    assert.equal(spiked.json.data.path.startsWith(mounted.tree.skillsRoot), true, '读的仍是技能根里的文件');
    assert.equal(spiked.body.includes('/etc/passwd'), false, '响应里没有出现那个路径');
  } finally {
    await mounted.close();
  }
});

test('K112 detail 超 256 KiB：truncated true，size 仍是截断前的原大小', async () => {
  const bytes = skillFile({ name: 'big-skill', description: 'A big one.', body: `${'x'.repeat(300_000)}\n` });
  const mounted = await mount({ entries: { 'big-skill': bytes } });
  try {
    const response = await detailOf(mounted, '?name=big-skill');
    assert.equal(response.status, 200, '大文件也是 200');
    const data = response.json.data;
    assert.equal(data.truncated, true, 'truncated 是 true');
    assert.equal(data.size, bytes.length, `size 是原大小 ${bytes.length}（不是 256 KiB）`);
    assert.equal(data.size > 262_144, true, '原大小确实超过上限');
    assert.equal(Buffer.byteLength(data.body, 'utf8') <= 262_144, true, '正文不超过 256 KiB');
    assert.equal(data.body.startsWith('x'.repeat(64)), true, '读到的是文件开头');
    assert.equal(data.filesTruncated, false, '清单不受正文上限影响');
  } finally {
    await mounted.close();
  }
});

test('K112 detail 文件清单：跳过点开头 / node_modules / 包内软链；超 200 条置 filesTruncated', async () => {
  const mounted = await mount({ entries: DETAIL_ENTRIES });
  try {
    const dir = join(mounted.tree.skillsRoot, 'hand-made');
    await writeFile(join(dir, 'a.md'), 'a');
    await writeFile(join(dir, '.hidden.md'), 'hidden');
    await mkdir(join(dir, 'node_modules'), { recursive: true });
    await writeFile(join(dir, 'node_modules', 'dep.js'), 'dep');
    await mkdir(join(dir, 'sub'), { recursive: true });
    await writeFile(join(dir, 'sub', 'b.md'), 'b');
    await symlink('/etc/hosts', join(dir, 'outside.md'), 'file');

    const listed = await detailOf(mounted, '?name=hand-made');
    const paths = listed.json.data.files.map((file) => file.path);
    assert.deepEqual(paths, ['SKILL.md', 'a.md', 'sub/b.md'], `清单只留普通文件并按路径排序（实测 ${paths.join(',')}）`);
    assert.equal(listed.json.data.filesTruncated, false, '条目不多，不算截断');

    // 201 个普通文件 ⇒ 停在 200 并置标志。
    await mkdir(join(dir, 'many'), { recursive: true });
    for (let index = 0; index < 201; index += 1) {
      await writeFile(join(dir, 'many', `f${String(index).padStart(3, '0')}.txt`), 'x');
    }
    const truncated = await detailOf(mounted, '?name=hand-made');
    assert.equal(truncated.status, 200, '超限是 200，不是错误');
    assert.equal(truncated.json.data.files.length, 200, '恰好停在 200 条');
    assert.equal(truncated.json.data.filesTruncated, true, 'filesTruncated 是 true');
    assert.equal(truncated.json.data.files.some((file) => file.path.includes('.hidden')), false, '点开头的始终不在清单里');
    assert.equal(truncated.json.data.files.some((file) => file.path.startsWith('node_modules/')), false, 'node_modules 始终不在清单里');
    assert.equal(truncated.json.data.files.some((file) => file.path === 'outside.md'), false, '包内软链不跟随');
  } finally {
    await mounted.close();
  }
});

test('K112 detail 只答 loopback 的 GET：非本机 403、POST 405', async () => {
  const mounted = await mount({ entries: DETAIL_ENTRIES });
  try {
    const foreign = await detailOf(mounted, '?name=hand-made', {
      headers: { host: '10.0.0.9:5173' },
      remoteAddress: '10.0.0.9',
    });
    assert.equal(foreign.status, 403, '非 loopback 请求 403');
    assert.equal(foreign.json.code, 'E_FORBIDDEN', '错误码 E_FORBIDDEN');

    const post = await detailOf(mounted, '?name=hand-made', { method: 'POST' });
    assert.equal(post.status, 405, 'POST 405');
    assert.equal(post.json.code, 'E_METHOD', '错误码 E_METHOD');
  } finally {
    await mounted.close();
  }
});

/* -------------------- K14 · 写路由的状态码只有一张表（WRITE_STATUS / statusOf） -------------------- */

/**
 * The write face's status table, transcribed from `docs/contracts/backend-api.md` .
 *
 * Typed out here rather than read off `WRITE_STATUS`: an expectation that is the same
 * object as the implementation cannot fail, and a test that cannot fail is not evidence.
 *
 * `via` says which lane carries the code out of the route. Three of them are also in
 * `asLocalError`'s known set (`FACE_STATUS`), three are raised by the writer after the
 * route has already decided everything - those three never pass through `asLocalError`
 * (it would turn them into `500 E_INTERNAL`) and leave only through `statusOf`.
 * `envelope` is what `fail()` must put in `error.code`: the code itself, not a stand-in.
 */
const WRITE_ROWS = [
  { code: 'E_SYMLINK_READONLY', status: 409, via: 'statusOf + asLocalError', envelope: 'E_SYMLINK_READONLY', lane: 'soft-linked row' },
  { code: 'E_STALE_PATH', status: 409, via: 'statusOf + asLocalError', envelope: 'E_STALE_PATH', lane: 'row moved since the page loaded' },
  { code: 'E_NOT_WRITABLE', status: 409, via: 'statusOf + asLocalError', envelope: 'E_NOT_WRITABLE', lane: 'no writable file / outside the root' },
  { code: 'E_FILE_CHANGED', status: 409, via: 'statusOf', envelope: 'E_FILE_CHANGED', lane: 'writer: fingerprint moved mid-write' },
  { code: 'E_VERIFY_FAILED', status: 500, via: 'statusOf', envelope: 'E_VERIFY_FAILED', lane: 'writer: read-back disagreed' },
  { code: 'E_WRITE_FAILED', status: 500, via: 'statusOf', envelope: 'E_WRITE_FAILED', lane: 'writer: the disk refused' },
];

/** POST one toggle request. @param {object} mounted - mount() result. @param {object} body - JSON body. @returns {Promise<object>} the response. */
function toggleOf(mounted, body) {
  return callRoute(mounted.byPath[ROUTES.toggle], {
    method: 'POST',
    headers: LOOPBACK_HEADERS,
    body: JSON.stringify(body),
  });
}

test('K14 状态表：六个码逐条对表、表是冻结的、表内没有 2xx、表外一律兜底 500', () => {
  assert.deepEqual(
    Object.keys(WRITE_STATUS).sort(),
    WRITE_ROWS.map((row) => row.code).sort(),
    '表里恰好是契约列的那六个码（多一个少一个都算改了契约）',
  );
  assert.equal(Object.isFrozen(WRITE_STATUS), true, '导出的是冻结表：读的人改不动它');
  for (const row of WRITE_ROWS) {
    assert.equal(statusOf(row.code), row.status, `statusOf(${row.code}) ⇒ ${row.status}`);
    assert.equal(WRITE_STATUS[row.code], row.status, `表里 ${row.code} ⇒ ${row.status}（${row.lane}）`);
    assert.ok(row.status >= 400 && row.status < 600, `${row.code} 的状态不是成功码`);
  }
  assert.equal(
    Object.values(WRITE_STATUS).some((status) => status < 400),
    false,
    '整张表没有一个 2xx：这张表只回答「失败是什么状态」',
  );

  // 表外：认不出的码、空值、以及从原型链继承来的键（`Object.hasOwn` 才拦得住后一类——
  // 写成 `WRITE_STATUS[code] ?? 500` 会把 `toString` 这个函数原样吐给 writeJson）。
  for (const code of ['E_NOPE', 'E_UNKNOWN', '', undefined, null, 'toString', 'constructor']) {
    assert.equal(statusOf(code), 500, `${String(code)} 不在表里 ⇒ 500`);
    assert.equal(Object.hasOwn(WRITE_STATUS, code), false, `${String(code)} 确实不是表里的键`);
  }

  // 403 是共享 guard 的围栏，不是写失败的一种：它不走这张表，也不该被这里改成 500 以外的值。
  assert.equal('E_FORBIDDEN' in WRITE_STATUS, false, 'E_FORBIDDEN 不进表（围栏在 guard 里，先于写路由）');
  assert.equal(statusOf('E_FORBIDDEN'), 500, '围栏码不经这张表：这里给的是兜底值，不是它的真实状态');
});

test('K14 真打四条路：status 与信封 code 成对（软链 / 路径漂移 / 越界 / 写失败）', async () => {
  // 越界需要一个「扫描得到、但文件在 skillsRoot 之外」的行：注册表提供 filesystem 源的行，
  // 它的 rank 落在 user-dsh（400）上，因此既不是 builtin（那档 path 恒为 null），也不会
  // 被扫描收进来。真实机器上这就是「项目级 skills 目录」那类行。临时树由 mount() 建，
  // 所以这一行的 path 在 mount 之后才填（snapshot 是每次请求现取的，晚填不会错过）。
  let outsideFile = '';
  const mounted = await mount({
    registry: {
      snapshot: async () => ({
        complete: true,
        skills: [{
          name: 'elsewhere',
          provider: 'filesystem',
          source: 'user-dsh',
          path: outsideFile,
          description: 'A row whose file sits outside the root.',
        }],
      }),
    },
  });
  try {
    const outsideDir = join(mounted.tree.dshHome, 'elsewhere', 'elsewhere');
    await mkdir(outsideDir, { recursive: true });
    await writeFile(join(outsideDir, 'SKILL.md'), skillFile({ name: 'elsewhere' }));
    outsideFile = join(outsideDir, 'SKILL.md');
    // The registry row names the file that now exists, so the request below is the one the
    // browser would send for that row (and the refusal is about the root, not the path).
    const rows = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    const row = rows.json.data.groups.flatMap((group) => group.skills).find((entry) => entry.name === 'elsewhere');
    assert.equal(row?.path, outsideFile, '注册表给的那一行的 path 就是 roots 之外那个文件');

    const foreign = await toggleOf(mounted, { name: 'elsewhere', path: outsideFile, enabled: false });
    assert.equal(foreign.status, 409, '越界 ⇒ 409');
    assert.equal(foreign.json.code, 'E_NOT_WRITABLE', '越界用的是 E_NOT_WRITABLE');
    assert.ok(foreign.json.message.includes('outside the skills root'), '是「越界」那一支，不是「没有可写文件」那一支');

    const symlinked = await toggleOf(mounted, { name: 'linked-skill', path: mounted.linkedPath, enabled: false });
    assert.equal(symlinked.status, 409, '软链 ⇒ 409');
    assert.equal(symlinked.json.code, 'E_SYMLINK_READONLY', '软链用的是 E_SYMLINK_READONLY');

    const drifted = await toggleOf(mounted, {
      name: 'hand-made',
      path: join(mounted.tree.skillsRoot, 'commented', 'SKILL.md'),
      enabled: false,
    });
    assert.equal(drifted.status, 409, '路径漂移 ⇒ 409');
    assert.equal(drifted.json.code, 'E_STALE_PATH', '路径漂移用的是 E_STALE_PATH');

    // 写失败：目录不可写 ⇒ 写入层抛 E_WRITE_FAILED，走的是路由 catch 里的 `statusOf(code)` 那一行，
    // 也就是 E_FILE_CHANGED / E_VERIFY_FAILED 出站时的同一条通道。
    const dir = join(mounted.tree.skillsRoot, 'hand-made');
    const file = join(dir, 'SKILL.md');
    const before = await readFile(file);
    await chmod(dir, 0o555);
    let failed;
    try {
      failed = await toggleOf(mounted, { name: 'hand-made', path: file, enabled: false });
    } finally {
      await chmod(dir, 0o755);
    }
    assert.equal(failed.status, 500, '写盘失败 ⇒ 500');
    assert.equal(failed.json.code, 'E_WRITE_FAILED', '信封里是写入层抛的那个码，不是 E_INTERNAL');
    assert.equal((await readFile(file)).equals(before), true, '失败的写没有动过原文件');

    // 成对：四条的 status 都等于表里给那个码的值，信封里的 code 就是那个码本身。
    for (const [response, row2] of [
      [symlinked, WRITE_ROWS.find((entry) => entry.code === 'E_SYMLINK_READONLY')],
      [drifted, WRITE_ROWS.find((entry) => entry.code === 'E_STALE_PATH')],
      [foreign, WRITE_ROWS.find((entry) => entry.code === 'E_NOT_WRITABLE')],
      [failed, WRITE_ROWS.find((entry) => entry.code === 'E_WRITE_FAILED')],
    ]) {
      assert.equal(response.json.code, row2.envelope, '信封里的 code 就是表里那个码');
      assert.equal(response.status, row2.status, `${row2.code} 的状态与表一致（不出「${row2.status} 配 E_INTERNAL」）`);
    }
  } finally {
    await mounted.close();
  }
});

test('K14 asLocalError 只在它认识的那三个 409 上等于表；三个写盘码只能经 statusOf 出站', () => {
  const carried = WRITE_ROWS.filter((row) => row.via === 'statusOf + asLocalError');
  const writerOnly = WRITE_ROWS.filter((row) => row.via === 'statusOf');
  assert.equal(carried.length, 3, '交集恰好三个 409 码');
  assert.equal(writerOnly.length, 3, '剩下三个只走 statusOf');

  for (const row of carried) {
    const failure = asLocalError(Object.assign(new Error('x'), { code: row.code }));
    assert.equal(failure.code, row.code, `${row.code} 在 asLocalError 的已知集里，码原样保留`);
    assert.equal(failure.status, row.status, `${row.code} 经 asLocalError ⇒ ${row.status}`);
    assert.equal(failure.status, WRITE_STATUS[row.code], `${row.code} 两条通道给同一个状态`);
  }

  for (const row of writerOnly) {
    const failure = asLocalError(Object.assign(new Error('x'), { code: row.code }));
    assert.equal(failure.code, 'E_INTERNAL', `${row.code} 不在已知集，经 asLocalError 会丢码`);
    assert.equal(failure.status, 500, `${row.code} 经 asLocalError 一律 500`);
  }

  // 反向：`E_FILE_CHANGED` 的 409 只有 statusOf 说得出来——经 asLocalError 会变成 500/`E_INTERNAL`，
  // 也就是「409 配 E_INTERNAL」那个正是要避免的组合。这一条是「它只经 statusOf 出站」的证明。
  const changed = asLocalError(Object.assign(new Error('x'), { code: 'E_FILE_CHANGED' }));
  assert.equal(changed.code, 'E_INTERNAL', 'asLocalError 认不出 E_FILE_CHANGED');
  assert.equal(changed.status, 500, 'asLocalError 会给它 500');
  assert.notEqual(changed.status, WRITE_STATUS.E_FILE_CHANGED, '而表里它是 409：所以它只能走 statusOf');
});

/* -------------------- 阶段 2 · 结构化失败日志：{route, code}，E_INTERNAL 才附 error -------------------- */

/**
 * Mount the fifteen routes with a spy logger and optional dependency overrides.
 * @param {{registry?: object, sessions?: object, market?: object, logger?: object}} [options]
 * @returns {Promise<{byPath: Record<string, object>, entries: object[], tree: object, close: () => Promise<void>}>}
 */
async function mountWithLog(options = {}) {
  const tree = await customTree({ 'hand-made': skillFile({ name: 'hand-made' }) });
  const entries = [];
  const logger = options.logger ?? { warn: (entry) => { entries.push(entry); } };
  const routes = makeRoutes({}, {
    dshHome: tree.dshHome,
    skillsRoot: tree.skillsRoot,
    version: '9.9.9-test',
    registry: options.registry,
    sessions: options.sessions,
    logger,
    ...(options.market === undefined ? {} : { market: options.market }),
  });
  return {
    byPath: Object.fromEntries(routes.map((route) => [route.path, route])),
    entries,
    tree,
    close: tree.cleanup,
  };
}

test('结构化日志：已知码只记 { route, code }，不带 error（add 的 E_GIT_SPEC_INVALID）', async () => {
  const mounted = await mountWithLog();
  try {
    const reply = await callRoute(mounted.byPath[ROUTES.add], { method: 'POST', body: JSON.stringify({ spec: 'x' }) });
    assert.equal(reply.status, 400, '非法 spec 仍是 400');
    assert.equal(reply.json.code, 'E_GIT_SPEC_INVALID', '码不变');
    assert.equal(mounted.entries.length, 1, '只记一行日志');
    const entry = mounted.entries[0];
    assert.deepEqual(Object.keys(entry).sort(), ['code', 'route'], '已知码的日志只有 route 与 code 两个键');
    assert.equal(entry.route, 'add', 'route 名是 add');
    assert.equal(entry.code, 'E_GIT_SPEC_INVALID', 'code 原样');
    assert.equal('error' in entry, false, '已知码不带 error');
  } finally {
    await mounted.close();
  }
});

test('结构化日志：E_INTERNAL 附 error 对象（market kind 的意外错误 → 三键）', async () => {
  const boom = new Error('market exploded');
  const mounted = await mountWithLog({
    market: {
      io: {},
      now: () => Date.parse('2026-11-09T06:00:00.000Z'),
      sources: [{ id: 'skillhub', labelKey: 'market.source.skillhub' }],
      sourceById(id) {
        if (id !== 'skillhub') return undefined;
        return {
          id: 'skillhub',
          detail() { throw boom; },
        };
      },
    },
  });
  try {
    const reply = await callRoute(mounted.byPath[ROUTES.marketDetail], { url: '/api/x?source=skillhub&owner=a&slug=b' });
    assert.equal(reply.status, 500, '未知异常 → 500');
    assert.equal(reply.json.code, 'E_INTERNAL', '未知异常 → E_INTERNAL');
    const entry = mounted.entries.at(-1);
    assert.deepEqual(Object.keys(entry).sort(), ['code', 'error', 'route'], 'E_INTERNAL 三键 { route, code, error }');
    assert.equal(entry.route, 'market/detail', 'route 名是 market/detail');
    assert.equal(entry.code, 'E_INTERNAL', 'code 是 E_INTERNAL');
    assert.equal(entry.error, boom, 'error 是抛出的那个对象本身');
  } finally {
    await mounted.close();
  }
});

test('结构化日志：write kind（toggle）已知码 { route, code } 与未知错误 E_INTERNAL 附 error 两种形态', async () => {
  const mounted = await mountWithLog();
  try {
    // Known code: a validation failure now throws and logs exactly one structured line.
    const stale = await callRoute(mounted.byPath[ROUTES.toggle], {
      method: 'POST',
      body: JSON.stringify({ name: 'hand-made', path: '/nope/SKILL.md', enabled: false }),
    });
    assert.equal(stale.status, 409, '路径过期 409');
    assert.equal(stale.json.code, 'E_STALE_PATH', '码不变');
    assert.equal(mounted.entries.length, 1, '校验抛错的 409 也恰好记一行');
    assert.deepEqual(Object.keys(mounted.entries[0]).sort(), ['code', 'route'], '已知码的日志只有 route 与 code');
    assert.equal(mounted.entries[0].route, 'toggle', 'route 名是 toggle');
    assert.equal(mounted.entries[0].code, 'E_STALE_PATH', 'code 原样');
    // Unknown throw without a code → E_INTERNAL with error: a registry whose snapshot getter throws
    // (snapshotRegistry catches failures, so make the getter itself throw mid-call via a proxy).
    const mountedBroken = await mountWithLog({
      registry: {
        get snapshot() { throw new Error('registry exploded'); },
      },
    });
    try {
      const reply = await callRoute(mountedBroken.byPath[ROUTES.toggle], {
        method: 'POST',
        body: JSON.stringify({ name: 'hand-made', path: join(mountedBroken.tree.skillsRoot, 'hand-made', 'SKILL.md'), enabled: false }),
      });
      assert.equal(reply.status, 500, '未知错误 → 500');
      assert.equal(reply.json.code, 'E_INTERNAL', '未知错误 → E_INTERNAL');
      const entry = mountedBroken.entries.at(-1);
      assert.equal(entry.route, 'toggle', 'route 名是 toggle');
      assert.equal(entry.code, 'E_INTERNAL', 'code 是 E_INTERNAL');
      assert.equal(entry.error instanceof Error, true, '附 error');
    } finally {
      await mountedBroken.close();
    }
  } finally {
    await mounted.close();
  }
});

test('结构化日志：market kind（market/detail）已知码只记 { route, code }，不带 error', async () => {
  const mounted = await mountWithLog({
    market: {
      io: {},
      now: () => Date.parse('2026-11-09T06:00:00.000Z'),
      sources: [],
      sourceById: () => undefined,
      store: { installed: async () => ({ items: [], claims: {}, claimsById: {}, readable: true }) },
      installer: {},
    },
  });
  try {
    const reply = await callRoute(mounted.byPath[ROUTES.marketDetail], { url: '/api/x?source=skillhub&owner=a&slug=b' });
    assert.equal(reply.status, 400, '未知源 → 400 E_BAD_QUERY（市场面码表）');
    assert.equal(reply.json.code, 'E_BAD_QUERY', '码不变');
    const entry = mounted.entries.at(-1);
    assert.equal(entry.route, 'market/detail', 'route 名是 market/detail');
    assert.equal(entry.code, 'E_BAD_QUERY', 'code 原样');
    assert.deepEqual(Object.keys(entry).sort(), ['code', 'route'], '已知码不带 error');
  } finally {
    await mounted.close();
  }
});

test('结构化日志：看板的日志入参从不带路径/关键词等用户输入以外的字段（已知码只有两个键）', async () => {
  const mounted = await mountWithLog();
  try {
    await callRoute(mounted.byPath[ROUTES.detail], { url: '/api/x?name=Bad_Name' });
    for (const entry of mounted.entries) {
      for (const key of Object.keys(entry)) {
        assert.equal(['route', 'code', 'error'].includes(key), true, `日志键只允许 route/code/error，实际 ${key}`);
      }
    }
  } finally {
    await mounted.close();
  }
});

test('结构化日志：lib/routes/** 没有裸 logger.warn(error)；所有 logger.warn 都是结构化对象', async () => {
  // The route table is split into lib/routes.js plus lib/routes/** domain modules: scan the
  // whole aggregate, not just the entry file. Reading a missing directory/file throws on
  // purpose - a silently empty set would make every regex below vacuously pass.
  const parts = [await readFile(join(ROOT, 'lib', 'routes.js'), 'utf8')];
  const collect = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await collect(full);
      else if (entry.name.endsWith('.js')) parts.push(await readFile(full, 'utf8'));
    }
  };
  await collect(join(ROOT, 'lib', 'routes'));
  const source = parts.join('\n');
  assert.equal(parts.length >= 2, true, `lib/routes.js 与 lib/routes/ 下的文件都被读到（实际 ${parts.length} 个）`);
  assert.equal(/logger\.warn\(error\)/.test(source), false, '不得出现裸 logger.warn(error)');
  const warns = source.match(/logger\.warn\(/g) ?? [];
  const structured = source.match(/logger\.warn\(\{/g) ?? [];
  assert.equal(warns.length, structured.length, '所有 logger.warn 都是对象入参');
  assert.equal(structured.length, 3, '两处在 logFailure（E_INTERNAL 与已知码），一处是 E_BACKFILL_WRITE');
  assert.match(source, /if \(code === 'E_INTERNAL'\) logger\.warn\(\{ route, code, error \}\);/);
  assert.match(source, /else logger\.warn\(\{ route, code \}\);/);
});


test('detail repoUrl：带 upstream 的 fixture 目录，两个来源给同一公共页 URL', async () => {
  const mounted = await mount();
  try {
    for (const [dirName, sourceId] of [['up-skillhub', 'skillhub'], ['up-clawhub', 'clawhub']]) {
      const dir = join(mounted.tree.skillsRoot, dirName);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'SKILL.md'), skillFile({ name: dirName }));
      await writeFile(join(dir, '_meta.json'), JSON.stringify({
        schemaVersion: 2, source: sourceId, publisherId: 'user_x', ownerHandle: 'ake', slug: 'dev-god',
        version: '1.0.0', name: dirName, installedAt: 1,
      }));
      const response = await detailOf(mounted, `?name=${dirName}`);
      assert.equal(response.status, 200, `${sourceId} 目录 detail 200`);
      assert.equal(response.json.data.repoUrl, 'https://skillhub.cn/skills/ake/dev-god', `${sourceId} 与另一来源同 URL`);
    }
  } finally {
    await mounted.close();
  }
});

test('detail 直查：registry 低 rank 的 excluded 压过同名用户目录 ⇒ 404；高 rank 不压过目录', async () => {
  const excludedRegistry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'shadow', provider: 'filesystem', source: 'project-dsh', description: 'Excluded.' }],
    }),
  };
  const shadowed = await mount({ entries: { shadow: skillFile({ name: 'shadow' }) }, registry: excludedRegistry });
  try {
    const response = await detailOf(shadowed, '?name=shadow');
    assert.equal(response.status, 404, 'excluded 同名 404');
    assert.equal(response.json.code, 'E_NOT_FOUND', '码是 E_NOT_FOUND');
  } finally {
    await shadowed.close();
  }
  const highRegistry = {
    snapshot: async () => ({
      complete: true,
      skills: [{ name: 'shadow', provider: 'filesystem', source: 'bundled', description: 'Bundled.' }],
    }),
  };
  const scanned = await mount({
    entries: { shadow: skillFile({ name: 'shadow', body: '# scanned body\n' }) },
    registry: highRegistry,
  });
  try {
    const response = await detailOf(scanned, '?name=shadow');
    assert.equal(response.status, 200, '高 rank 不压过同名目录');
    assert.equal(response.json.data.body.includes('# scanned body'), true, '读的是用户目录里的正文');
  } finally {
    await scanned.close();
  }
});

test('QA 回归：detail 直查必须按「列表行的名字」（声明名）找到目录名不同的技能', async () => {
  const mounted = await mount({ entries: { 'indiv-guipi--find-skills': skillFile({ name: 'find-skills', body: '# find\n' }) } });
  try {
    const list = await callRoute(mounted.byPath[ROUTES.list], { headers: LOOPBACK_HEADERS });
    const names = list.json.data.groups.flatMap((group) => group.skills.map((row) => row.name));
    assert.equal(names.includes('find-skills'), true, 'list 行名是声明名 find-skills（目录名 indiv-guipi--find-skills）');
    const detail = await detailOf(mounted, '?name=find-skills');
    assert.equal(detail.status, 200, 'detail 按列表行名可达（与整盘合并结果一致）');
    assert.equal(detail.json.data.name, 'find-skills');
    assert.equal(detail.json.data.path.endsWith('indiv-guipi--find-skills/SKILL.md'), true, '读到的是那个目录的 SKILL.md');
  } finally {
    await mounted.close();
  }
});

test('QA 回归：detail 直查不把「目录名」当成列表里不存在的技能名返回 200', async () => {
  const mounted = await mount({ entries: { 'dir-name': skillFile({ name: 'declared-other', body: '# body\n' }) } });
  try {
    const byDeclared = await detailOf(mounted, '?name=declared-other');
    assert.equal(byDeclared.status, 200, '按声明名可达');
    assert.equal(byDeclared.json.data.name, 'declared-other');
    const byDir = await detailOf(mounted, '?name=dir-name');
    assert.equal(byDir.status, 404, '目录名不在列表行里 ⇒ 404（与旧全盘扫描一致）');
    assert.equal(byDir.json.code, 'E_NOT_FOUND');
  } finally {
    await mounted.close();
  }
});

test('health 键集不变且复用 collect(cwd, { icons: false })（源码级）', async () => {
  const mounted = await mount();
  try {
    const response = await callRoute(mounted.byPath[ROUTES.health], { headers: LOOPBACK_HEADERS });
    assert.equal(response.status, 200, 'health 200');
    assert.deepEqual(Object.keys(response.json.data).sort(), [
      'complete', 'counts', 'dshHome', 'ledger', 'ok', 'providerToggles', 'skillsRoot', 'version',
    ], 'health 出参键集不变');
    const source = await readFile(join(ROOT, 'lib', 'routes', 'skills.js'), 'utf8');
    const health = source.slice(source.indexOf("name: 'health'"), source.indexOf("name: 'detail'"));
    assert.match(health, /collect\(cwd, \{ icons: false \}\)/, 'health 复用 collect 并跳过图标');
    assert.equal(/scanUserSkills|mergeCatalog|snapshotRegistry/.test(health), false, 'health 不再自己拼四路读取');
  } finally {
    await mounted.close();
  }
});
