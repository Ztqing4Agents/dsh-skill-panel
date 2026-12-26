/**
 * Read-side drift fallback: a namespace that upstream renamed.
 *
 * Contract: docs/contracts/market.md §7.8 (the single-origin mirror, and the one opening this
 * round makes: **only** `versions` and `icons` fall back), docs/contracts/market-routes.md
 * §3.7.1 #15 (`resolvedOwner`) and §3.7.2 (no 2s / 8s budget is raised for the second call);
 * case id K165.
 *
 * The two sources fail in different places, which is why the wrapper is read-level: ClawHub
 * throws inside its own `resolve` (the double match finds no row), SkillHub's `resolve` is pure
 * identity derivation and never fails - its read answers 404. Both shapes are exercised here
 * with a fake upstream, so nothing reaches the network.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { clawhubSource, resetIconCache as resetClawhub } from '../../lib/market/sources/clawhub.js';
import { resetSkillhubIconCache, skillhubSource } from '../../lib/market/sources/skillhub.js';

/**
 * The rename this whole round is about, taken from the 2026-11 sample: the namespace handle
 * moved from `user_2dc8a2f8` to `indiv-guipi` while `namespace.displayName` stayed put.
 */
const DRIFT = {
  slug: 'find-skills',
  oldOwner: 'user_2dc8a2f8',
  newOwner: 'indiv-guipi',
  newNamespace: 'indiv-guipi',
  namespaceId: 'user_2dc8a2f8',
};

/**
 * One row that carries **no usable stable id**: the namespace has a handle and nothing else.
 *
 * `pickRow`'s publisher-id tier reads `namespace.displayName`, so a row without it can only be
 * pinned by the unique tier - which is exactly what the ambiguity cases below need to exercise
 * (a fixture whose `displayName` equalled the record's owner would resolve on that tier and the
 * case would stop testing "拒绝" at all).
 * @param {string} handle - the current namespace handle.
 * @returns {object} the row.
 */
const anonymousRow = (handle) => ({
  slug: DRIFT.slug,
  source: 'community',
  name: 'Find Skills',
  namespace: { handle },
});

/** One SkillHub list row for the drifted skill. */
const driftedRow = (extra = {}) => ({
  slug: DRIFT.slug,
  source: 'community',
  name: 'Find Skills',
  namespace: { handle: DRIFT.newNamespace, displayName: DRIFT.namespaceId },
  ...extra,
});

/**
 * A fake mirror that answers one catalogue: the version list, the detail lookup and the
 * `keyword=` search that the fallback uses.
 * @param {{rows?: object[]|null, total?: number|null, versionsFor?: Record<string, object[]>}} [options] - fixtures.
 * @returns {{io: object, calls: object[]}} the client and its log.
 */
function fakeUpstream(options = {}) {
  const rows = options.rows === undefined ? [driftedRow()] : options.rows;
  const total = options.total === undefined ? (rows === null ? 0 : rows.length) : options.total;
  const versionsFor = options.versionsFor ?? {
    [DRIFT.newNamespace]: [{ version: '2.0.0', createdAt: '2026-11-20T00:00:00.000Z' }],
  };
  const calls = [];
  const io = {
    /**
     * Answer one GET, the way the real upstream does: unknown namespace ⇒ 404.
     * @param {URL|string} url - request URL.
     * @returns {Promise<object>} parsed body.
     */
    async getJson(url) {
      const parsed = new URL(String(url));
      const ns = parsed.searchParams.get('namespace');
      calls.push({ path: parsed.pathname, ns, keyword: parsed.searchParams.get('keyword'), source: parsed.searchParams.get('source') });
      if (parsed.pathname === '/api/skills') {
        return { data: { total, skills: rows ?? [] } };
      }
      if (parsed.pathname.endsWith('/versions')) {
        if (ns !== null && Object.hasOwn(versionsFor, ns)) return { versions: versionsFor[ns] };
        throw Object.assign(new Error('Skill not found'), { code: 'E_SOURCE_BAD_RESPONSE' });
      }
      if (ns !== null && ns === DRIFT.newNamespace) return { skill: { slug: DRIFT.slug, iconUrl: 'https://cdn.skillhub.cn/i.png', displayName: 'Find Skills' } };
      throw Object.assign(new Error('Skill not found'), { code: 'E_SOURCE_BAD_RESPONSE' });
    },
  };
  return { io, calls };
}

test('K165 skillhub：严格 404 ⇒ 兜底解析出 resolvedOwner，版本表来自新 namespace', async () => {
  resetSkillhubIconCache();
  const run = fakeUpstream();
  const answer = await skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, run.io);
  assert.equal(answer.resolvedOwner, DRIFT.newOwner, 'resolvedOwner 是上游现在的 handle（请求里的是旧的）');
  assert.equal(answer.namespace, DRIFT.newNamespace, 'namespace 也换到新的');
  assert.deepEqual(answer.versions, [{ version: '2.0.0', publishedAt: Date.parse('2026-11-20T00:00:00.000Z') }], '版本表就是新 namespace 的那份');
  assert.deepEqual(run.calls, [
    { path: `/api/v1/skills/${DRIFT.slug}/versions`, ns: DRIFT.oldOwner, keyword: null, source: null },
    { path: '/api/skills', ns: null, keyword: DRIFT.slug, source: null },
    { path: `/api/v1/skills/${DRIFT.slug}/versions`, ns: DRIFT.newOwner, keyword: null, source: null },
  ], '严格一次 → 兜底解析一次 → 用新 namespace 再读一次（正常情况下前两步之后就读到了）');
});

test('K165 解析不到仍按失败：原样抛出严格那次的错，不降级成空列表', async () => {
  resetSkillhubIconCache();
  // 两条同 slug 的候选 ⇒ `pickRow` 的 unique 档拒绝（不猜是哪一条）。
  // 两条同 slug，且两行的 `namespace.displayName` 都给不出记录里的 owner（一行没有、一行是别人）
  // ⇒ 稳定 id / 同 handle 两档都不成立，只剩「候选集唯一」这一档可判。
  const ambiguous = fakeUpstream({
    rows: [anonymousRow('indiv-second'), driftedRow({ namespace: { handle: 'indiv-third', displayName: 'user_other' } })],
  });
  await assert.rejects(
    () => skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, ambiguous.io),
    (error) => {
      assert.equal(error.code, 'E_SOURCE_BAD_RESPONSE', '失败仍是失败（界面是「无法检查」，不是「没有新版本」）');
      assert.equal(error.message, 'Skill not found', '原样抛出严格那次的错，不换成兜底自己的话');
      return true;
    },
    '解析不到 ⇒ 抛错',
  );
  assert.deepEqual(ambiguous.calls.map((call) => call.path), [
    `/api/v1/skills/${DRIFT.slug}/versions`,
    '/api/skills',
  ], '只多一次兜底查找，之后不再读');

  // 不完整的一页也不是证据：total 大于这一页 ⇒ 拒绝唯一档。
  resetSkillhubIconCache();
  const partial = fakeUpstream({ rows: [anonymousRow(DRIFT.newNamespace)], total: 7 });
  await assert.rejects(
    () => skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, partial.io),
    (error) => error.code === 'E_SOURCE_BAD_RESPONSE',
    'data.total 说还有 6 条没看到 ⇒ 不当证据',
  );
});

test('K165 10 分钟内第二次调用零额外上游请求（成功与失败都记住）', async () => {
  resetSkillhubIconCache();
  const run = fakeUpstream();
  const first = await skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, run.io);
  assert.equal(first.resolvedOwner, DRIFT.newOwner, '第一次解析成功');
  const before = run.calls.length;
  const second = await skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, run.io);
  assert.equal(second.resolvedOwner, DRIFT.newOwner, '第二次答案一样');
  assert.deepEqual(second.versions, first.versions, '版本表也一样');
  assert.equal(run.calls.length, before + 1, '第二次只读一次版本表：解析与兜底都走缓存（不是又两三次）');

  // 负结果记住的是「兜底查过了、没查到」：第二次仍要读一次版本表（阅读者问的就是版本，
  // 不读没法回答），但**不再打那次兜底查找**。一次上游抖动因此不会让同一行在一轮里打三次。
  resetSkillhubIconCache();
  const miss = fakeUpstream({
    rows: [anonymousRow('indiv-second'), driftedRow({ namespace: { handle: 'indiv-third', displayName: 'user_other' } })],
  });
  await assert.rejects(() => skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, miss.io));
  assert.equal(miss.calls.length, 2, '第一次：严格一次 + 兜底一次');
  const missed = miss.calls.length;
  await assert.rejects(() => skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, miss.io));
  assert.equal(miss.calls.length, missed + 1, '第二次只读一次版本表：兜底查找走负缓存');
  assert.equal(miss.calls.at(-1).keyword, null, '最后那次是版本读取，不是 keyword 查找');
});

test('K165 market/icons 复用同一次解析：图标那趟只按新 namespace 读一次', async () => {
  resetSkillhubIconCache();
  const run = fakeUpstream();
  await skillhubSource.versions({ owner: DRIFT.oldOwner, slug: DRIFT.slug }, run.io);
  const before = run.calls.length;
  const answer = await skillhubSource.icons([{ owner: DRIFT.oldOwner, slug: DRIFT.slug }], run.io, { now: () => 0 });
  const key = `skillhub:${DRIFT.oldOwner}:${DRIFT.slug}`;
  assert.equal(answer.icons[key], 'https://cdn.skillhub.cn/i.png', '图标按请求键回填（浏览器就是按这个键查的）');
  assert.equal(answer.names[key], 'Find Skills', '标题同一次拿到');
  assert.deepEqual(run.calls.slice(before), [
    { path: `/api/v1/skills/${DRIFT.slug}`, ns: DRIFT.newOwner, keyword: null, source: null },
  ], '只用一次 detail，且直接问新 namespace —— 解析结果是复用来的，不是再查一遍');
});

test('K165 clawhub：解析在 resolve 里就抛，兜底去掉 owner 一半，resolvedOwner 是原生 handle', async () => {
  resetClawhub();
  const rows = [{
    slug: 'find-skills',
    source: 'clawhub',
    name: 'Find Skills',
    // 镜像的 namespace 是改名后的 handle，原生 owner 也是改名后的值；两者不再相等。
    namespace: { handle: 'indiv-guipi' },
    upstream_owner_login: 'guipi888',
  }];
  const calls = [];
  const io = {
    async getJson(url) {
      const parsed = new URL(String(url));
      calls.push({ path: parsed.pathname, ns: parsed.searchParams.get('namespace'), keyword: parsed.searchParams.get('keyword') });
      if (parsed.pathname === '/api/skills') return { data: { total: rows.length, skills: rows } };
      if (parsed.searchParams.get('namespace') === 'indiv-guipi') {
        return { versions: [{ version: '3.0.0', createdAt: '2026-11-21T00:00:00.000Z' }] };
      }
      throw Object.assign(new Error('Skill not found'), { code: 'E_SOURCE_BAD_RESPONSE' });
    },
  };
  const answer = await clawhubSource.versions({ owner: 'old-guy', slug: 'find-skills' }, io);
  assert.equal(answer.resolvedOwner, 'guipi888', 'resolvedOwner 取原生 handle（更新请求要送的就是它）');
  assert.equal(answer.namespace, 'indiv-guipi', '读的是镜像的 namespace');
  assert.deepEqual(calls, [
    { path: '/api/skills', ns: null, keyword: 'find-skills' },
    { path: '/api/skills', ns: null, keyword: 'find-skills' },
    { path: '/api/v1/skills/find-skills/versions', ns: 'indiv-guipi', keyword: null },
  ], '严格双匹配 miss → 去掉 owner 的兜底 → 用新 namespace 读版本');

  // 写路径不放宽：`plan` 仍是严格双匹配，旧 owner 照样 E_SOURCE_BAD_RESPONSE。
  resetClawhub();
  await assert.rejects(
    () => clawhubSource.plan({ owner: 'old-guy', slug: 'find-skills', version: '3.0.0' }, io),
    (error) => error.code === 'E_SOURCE_BAD_RESPONSE',
    'plan 没有兜底（写路径不猜 namespace）',
  );
});

test('K170 clawhub 真实形状：displayName 仍是旧自动 id ⇒ 稳定 id 档救回，resolvedOwner 是原生 handle', async () => {
  // 用户样本的真实形状（2026-11 实测）：关键词页上两条同 slug —— 企业版同名词条 + 真身
  // （镜像把 `community` 重贴标成 `clawhub`，`namespace.handle` 已改成 `indiv-guipi`，
  // 但 `namespace.displayName` 至今仍是当初自动发的 `user_2dc8a2f8`）。上游 `total` 是 232，
  // 所以唯一档永远拿不到 `complete` —— 救回这一条只能靠稳定 id 档。
  resetClawhub();
  const rows = [
    { slug: 'find-skills', source: 'enterprise', name: 'Find Skills', namespace: { handle: 'org-b6kzcl68', displayName: 'org-b6kzcl68' } },
    {
      slug: 'find-skills',
      source: 'clawhub',
      name: 'Find Skills',
      namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8' },
      upstream_owner_login: 'guipi888',
    },
  ];
  const calls = [];
  const io = {
    /**
     * 答一次 GET：关键词页给两行 + 大 total；版本表只认镜像的 namespace。
     * @param {URL|string} url - 请求地址。
     * @returns {Promise<object>} 解析后的 body。
     */
    async getJson(url) {
      const parsed = new URL(String(url));
      calls.push({ path: parsed.pathname, ns: parsed.searchParams.get('namespace'), keyword: parsed.searchParams.get('keyword') });
      if (parsed.pathname === '/api/skills') return { data: { total: 232, skills: rows } };
      if (parsed.searchParams.get('namespace') === 'indiv-guipi') {
        return { versions: [{ version: '1.7.0', createdAt: '2026-11-20T00:00:00.000Z' }] };
      }
      throw Object.assign(new Error('Skill not found'), { code: 'E_SOURCE_BAD_RESPONSE' });
    },
  };

  const answer = await clawhubSource.versions({ owner: 'user_2dc8a2f8', slug: 'find-skills' }, io);
  assert.equal(answer.resolvedOwner, 'guipi888', 'resolvedOwner 是原生 handle（原生 login 变了）');
  assert.equal(answer.namespace, 'indiv-guipi', '读版本用的是镜像的 namespace（不是原生 handle）');
  assert.equal(answer.latest, '1.7.0', '最新版就是上游那条');
  assert.deepEqual(answer.versions, [{ version: '1.7.0', publishedAt: Date.parse('2026-11-20T00:00:00.000Z') }], '版本表来自真身那一行');
  assert.deepEqual(calls, [
    { path: '/api/skills', ns: null, keyword: 'find-skills' },
    { path: '/api/skills', ns: null, keyword: 'find-skills' },
    { path: '/api/v1/skills/find-skills/versions', ns: 'indiv-guipi', keyword: null },
  ], '严格双匹配 miss（原生 login 已是 guipi888）⇒ 兜底一次 ⇒ 用镜像 namespace 读版本');
});
