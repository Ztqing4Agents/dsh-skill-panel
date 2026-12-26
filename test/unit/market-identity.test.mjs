/**
 * `lib/market/identity.js` — the one definition of "the same skill".
 *
 * Contract: docs/contracts/market-routes.md §3.7.1 #8 and #15 (the two new out-params),
 * §3.7.7 P5 (the write fence) and docs/contracts/market-data.md §3.8.2 (the pure-function
 * table); case id K167.
 *
 * Three callers feed this module three different candidate sets - the ledger (card claim),
 * `_meta.json` (the update fence), one upstream page (the read-side fallback) - and the whole
 * point of the module is that they cannot answer differently about one pair of rows. So the
 * relation is tested here directly, and the callers' use of it is tested where they live.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { identityKeyOf, pickRow, sameSkill, slugKeyOf, stableKeyOf } from '../../lib/market/identity.js';
import { marketId, namespaceIdOf, publisherIdOf } from '../../lib/market/normalize.js';
import { claimKeyOf, stableClaimKeyOf } from '../../src/client/domains/market/model.ts';

/** One upstream list row, SkillHub-shaped. */
const row = (slug, extra = {}) => ({ slug, source: 'community', ...extra });

test('K167 identityKeyOf / slugKeyOf：形状就是两个已知公式，source 或 sourceId 都收', () => {
  assert.equal(identityKeyOf({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }), 'skillhub:ake:dev-god', '三段冒号相连');
  assert.equal(
    identityKeyOf({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }),
    marketId('skillhub', 'ake', 'dev-god'),
    '与 normalize.js 的 marketId 逐字同源（同一个 identity 只能有一种拼法）',
  );
  // 扫描行与路由用 `sourceId`，台账用 `source`：两种拼法都收，产出的键相同。
  assert.equal(identityKeyOf({ sourceId: 'clawhub', owner: 'ake', slug: 'x' }), 'clawhub:ake:x', 'sourceId 也收');
  assert.equal(identityKeyOf({ source: 'skillhub', owner: null, slug: 'x' }), 'skillhub::x', 'null owner 落空段');
  assert.equal(identityKeyOf({ source: 'skillhub', owner: 42, slug: 'x' }), 'skillhub::x', '非字符串不是身份（不许偷偷变成 42）');
  assert.equal(identityKeyOf({}), '::', '什么都没有也不抛，只是一串空段');

  assert.equal(slugKeyOf({ source: 'skillhub', slug: 'dev-god' }), 'skillhub:dev-god', 'claims 的键：source + slug');
  assert.equal(slugKeyOf({ sourceId: 'clawhub', slug: 'dev-god' }), 'clawhub:dev-god', 'sourceId 也收');
  assert.equal(
    slugKeyOf({ source: 'skillhub', owner: 'somebody', slug: 'dev-god' }),
    slugKeyOf({ source: 'skillhub', owner: 'nobody', slug: 'dev-god' }),
    'owner 不参与（这正是认领能活过改名原因）',
  );
});

test('K167 跨半部一致：浏览器的 claimKeyOf 与 Host 的 slugKeyOf 是同一串', () => {
  // esbuild 把两半打成两个产物，这条字符串只能靠用例钉住（设计 §2.4）。顺序、分隔符、
  // 不编码、不加前缀都在这里。
  for (const item of [
    { sourceId: 'skillhub', slug: 'dev-god' },
    { sourceId: 'clawhub', slug: 'find skills' },
    { sourceId: 'skillhub', slug: 'a:b' },
  ]) {
    assert.equal(claimKeyOf(item), slugKeyOf(item), `${item.sourceId}/${item.slug} 两侧逐字相同`);
  }
});

test('K167 sameSkill 三档：source+slug 逐字相等才算同一技能，owner 不等是 drifted', () => {
  const base = { source: 'skillhub', owner: 'user_old', slug: 'find-skills' };
  assert.equal(sameSkill(base, { ...base }), 'exact', '三件套全等 ⇒ exact');
  assert.equal(sameSkill(base, { ...base, owner: 'indiv-new' }), 'drifted', '只是 owner 变了 ⇒ drifted');
  assert.equal(sameSkill(base, { ...base, source: 'clawhub' }), 'none', 'source 不同 ⇒ none（同名也不算）');
  assert.equal(sameSkill(base, { ...base, slug: 'other' }), 'none', 'slug 不同 ⇒ none');
  assert.equal(sameSkill(base, { ...base, owner: '' }), 'drifted', '空 owner 也是「不等」（缺字段不许当成相等）');
  // 行形状（sourceId）与请求形状（source）混用时同样成立。
  assert.equal(
    sameSkill({ sourceId: 'skillhub', owner: 'ake', slug: 'x' }, { source: 'skillhub', owner: 'ake', slug: 'x' }),
    'exact',
    'source 与 sourceId 是同一个字段',
  );
  assert.equal(sameSkill(null, base), 'none', '缺一侧 ⇒ none');
  assert.equal(sameSkill({ source: 'skillhub', slug: '' }, base), 'none', 'slug 为空 ⇒ none（空串不是技能）');
  assert.equal(sameSkill({ source: '', owner: 'a', slug: 'x' }, { source: '', owner: 'a', slug: 'x' }), 'none', 'source 为空 ⇒ none');
});

test('K167 namespaceIdOf 的四种空值与一次修白：只收非空字符串，其余一律 null', () => {
  assert.equal(namespaceIdOf({ namespace: { displayName: '  user_2dc8a2f8  ' } }), 'user_2dc8a2f8', '两端空白被修掉');
  assert.equal(namespaceIdOf({ namespace: {} }), null, '没有 displayName ⇒ null');
  assert.equal(namespaceIdOf({}), null, '没有 namespace ⇒ null');
  assert.equal(namespaceIdOf({ namespace: { displayName: 42 } }), null, '非字符串不是 id');
  assert.equal(namespaceIdOf({ namespace: { displayName: '   ' } }), null, '只有空白 ⇒ null');
  assert.equal(namespaceIdOf(null), null, 'null ⇒ null（不抛）');
});

test('K167 pickRow 最强档：同 owner 的那一行，或同 namespaceId 的那一行', () => {
  const rows = [
    row('dev-god', { namespace: { handle: 'ake' } }),
    row('dev-god', { namespace: { handle: 'someone-else' } }),
  ];
  assert.deepEqual(
    pickRow({ source: 'skillhub', owner: 'ake', slug: 'dev-god' }, rows),
    { owner: 'ake', namespaceId: null, tier: 'exact' },
    'owner 对得上 ⇒ exact（两条同 slug 也不碍事，证据是 handle 而不是数量）',
  );
  // ClawHub 行：原生 handle 优先于镜像 namespace（图标缓存与 _meta 用的都是它）。
  assert.deepEqual(
    pickRow({ source: 'clawhub', owner: 'guipi888', slug: 'find-skills' }, [
      row('find-skills', { source: 'clawhub', upstream_owner_login: 'guipi888', namespace: { handle: 'indiv-guipi' } }),
    ]),
    { owner: 'guipi888', namespaceId: null, tier: 'exact' },
    'upstream_owner_login 是原生 handle',
  );
  // id 档（U29）：行侧读 `namespace.displayName`（`rowIdsOf` 同时认扁平 `namespaceId`，
  // 那是调用方拍平的等价写法），记录侧要**两个字段都在**（B 态）才允许走这一档。
  const raw = row('find-skills', { namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8' } });
  assert.equal(namespaceIdOf(raw), 'user_2dc8a2f8', 'namespaceIdOf 取 namespace.displayName');
  const bState = { source: 'skillhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'indiv-guipi', slug: 'find-skills' };
  assert.deepEqual(
    pickRow(bState, [raw, row('find-skills', { namespace: { handle: 'indiv-other', displayName: 'someone' } })], { complete: false }),
    { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    'B 态：行 displayName 对上记录 id ⇒ 命中（不需要完整页，也不怕同 slug 有多条）',
  );
  assert.deepEqual(
    pickRow(bState, [{ ...raw, namespaceId: namespaceIdOf(raw) }], { complete: false }),
    { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    '调用方把 id 拍平到行上也一样（同一个值，不是第二条取值链）',
  );
  // 反向：行的两个 id 都不等于记录的任何一侧 ⇒ 三档都不成立，`complete: false` 时拒绝。
  const stranger = row('find-skills', { namespace: { handle: 'indiv-other', displayName: 'someone' } });
  assert.equal(
    pickRow({ source: 'skillhub', owner: 'user_old', slug: 'find-skills', namespaceId: 'user_2dc8a2f8' }, [stranger], { complete: false }),
    null,
    '行上两个 id 都不等 ⇒ 没有证据，拒绝（不是「id 档不生效」，是这一轮确实认不出来）',
  );
});

test('K167 pickRow 唯一档：只有「恰好一条 + 完整证据」才认，缺一样就 null', () => {
  const renamed = [row('find-skills', { namespace: { handle: 'indiv-guipi' } })];
  const record = { source: 'skillhub', owner: 'user_old', slug: 'find-skills' };
  assert.deepEqual(
    pickRow(record, renamed, { complete: true }),
    { owner: 'indiv-guipi', namespaceId: null, tier: 'unique' },
    '同 slug 恰好一条且这一页就是全部 ⇒ 认（漂移的唯一可依赖证据）',
  );
  assert.equal(pickRow(record, renamed), null, '不传 complete ⇒ 拒绝（第一页只有一行不是证据）');
  assert.equal(pickRow(record, renamed, { complete: false }), null, 'complete:false ⇒ 拒绝');
  // 反例：同一个 slug 两条候选 ⇒ 宁可 null，也不按顺序/名字挑一条。
  assert.equal(
    pickRow(record, [...renamed, row('find-skills', { namespace: { handle: 'indiv-second' } })], { complete: true }),
    null,
    '两条同 slug ⇒ null（不猜）',
  );
  // 反例：重复的 exact 命中也不算（两条都叫这名字，仍然不知道是哪一条）。
  assert.equal(
    pickRow({ source: 'skillhub', owner: 'ake', slug: 'x' }, [row('x', { namespace: { handle: 'ake' } }), row('x', { namespace: { handle: 'ake' } })]),
    null,
    'exact 档命中两条 ⇒ 落到下档，最终 null',
  );
  // 命中行没有可用的 handle ⇒ null（空串不是身份）。
  assert.equal(pickRow(record, [row('find-skills', { namespace: {} })], { complete: true }), null, '行上没有 handle ⇒ null');
  assert.equal(pickRow(record, [], { complete: true }), null, '没有候选 ⇒ null');
  assert.equal(pickRow(record, null, { complete: true }), null, 'rows 不是数组 ⇒ null（不抛）');
  assert.equal(pickRow({ source: 'skillhub', owner: 'ake', slug: '' }, renamed, { complete: true }), null, 'record 没有 slug ⇒ null');
});

test('K167 pickRow 只看行、不看来源：不同 source 的行由调用方先滤掉', () => {
  // 这是模块的分工边界，写成用例而不是注释：同一份 keyword 应答里 ClawHub 行与 SkillHub 行
  // 会混在一起，滤不滤属于各源自己的事（`skillhub.js` 的 `resolveDrifted` 就是这么做的）。
  const rows = [
    row('dev-god', { source: 'clawhub', upstream_owner_login: 'claw-guy', namespace: { handle: 'clawhub_claw-guy' } }),
    row('dev-god', { source: 'community', namespace: { handle: 'indiv-new' } }),
  ];
  assert.equal(
    pickRow({ source: 'skillhub', owner: 'user_old', slug: 'dev-god' }, rows, { complete: true }),
    null,
    '两条同 slug（跨源）⇒ 拒绝：调用方必须先滤掉别人的行',
  );
  assert.deepEqual(
    pickRow({ source: 'skillhub', owner: 'user_old', slug: 'dev-god' }, [rows[1]], { complete: true }),
    { owner: 'indiv-new', namespaceId: null, tier: 'unique' },
    '滤过之后只剩一条 ⇒ 认',
  );
});

/* ------------- K170 · 稳定 id 档：拿「发布者 id」认出改名后的同一技能 ------------- */

/** 真实样本的两行：企业版（同名词条）+ 真身（社区行，displayName 仍是旧自动 id）。 */
const renamedRows = () => [
  { slug: 'find-skills', source: 'enterprise', namespace: { handle: 'org-b6kzcl68', displayName: 'org-b6kzcl68' } },
  { slug: 'find-skills', source: 'community', namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8' } },
];

test('K170 稳定 id 档：namespace.displayName == 记录 owner ⇒ 命中真身，tier=exact，不需要 complete', () => {
  const record = { source: 'skillhub', owner: 'user_2dc8a2f8', slug: 'find-skills' };
  const rows = renamedRows();
  // 关键词查到的是一条不完整页（上游 `total` 232）：唯一档因此永不可达，这一档必须自己站得住。
  const picked = pickRow(record, rows, { complete: false });
  assert.deepEqual(picked, { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    '命中 displayName 那一行：owner 报当前的 handle，namespaceId 报记录的 id');
  assert.equal(picked.owner, rows[1].namespace.handle, 'owner 是那一行的 handle（更新请求要送它）');
  assert.equal(picked.owner === rows[0].namespace.handle, false, '没有落到排在前面的企业版同名词条');

  // 与顺序无关：把真身放前面，答案一样。
  assert.deepEqual(pickRow(record, [...rows].reverse(), { complete: false }), picked, '行序不影响结论');
  // 缺 `complete` 也命中（这一档的证据不是计数）。
  assert.deepEqual(pickRow(record, rows), picked, '不传 options 也命中');
});

test('K170 稳定 id 档允许跨 source：记录写 clawhub、候选行是 community/enterprise 也认', () => {
  // 认领会把同一个发布重新贴标（community ⇒ clawhub），记录里的 source 是「装的时候它在哪个货架」，
  // 所以这一档的判据只能是「同发布者 + 同 slug」——比数候选条数强。
  const rows = renamedRows();
  const asClawhub = pickRow({ source: 'clawhub', owner: 'user_2dc8a2f8', slug: 'find-skills' }, rows, { complete: false });
  assert.deepEqual(asClawhub, { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    '记录写 clawhub、真身在 community 行也认');
  assert.deepEqual(
    asClawhub,
    pickRow({ source: 'skillhub', owner: 'user_2dc8a2f8', slug: 'find-skills' }, rows, { complete: false }),
    '只换记录里的 source，答案逐字相同',
  );

  // 反面：两条同 slug 且都没有可用稳定 id 时，跨 source 这件事本身不是证据。
  const anonymous = [
    { slug: 'find-skills', source: 'enterprise', namespace: { handle: 'org-b6kzcl68' } },
    { slug: 'find-skills', source: 'community', namespace: { handle: 'indiv-guipi' } },
  ];
  assert.equal(pickRow({ source: 'clawhub', owner: 'user_2dc8a2f8', slug: 'find-skills' }, anonymous, { complete: true }), null,
    '两条候选、没有稳定 id ⇒ 仍然是 null（跨 source 不能替代证据）');
});

test('K170 反向：候选行的稳定 id 都不等于记录 owner ⇒ 只剩唯一档，complete:false 时拒绝', () => {
  const record = { source: 'skillhub', owner: 'user_2dc8a2f8', slug: 'find-skills' };
  const others = [
    { slug: 'find-skills', source: 'community', namespace: { handle: 'indiv-guipi', displayName: 'user_other' } },
  ];
  assert.equal(pickRow(record, others, { complete: false }), null, 'displayName 是别人 ⇒ 稳定 id 档不成立，也不许猜');
  assert.equal(pickRow(record, others, {}), null, '缺 complete ⇒ 唯一档也不接');
  assert.deepEqual(pickRow(record, others, { complete: true }), { owner: 'indiv-guipi', namespaceId: 'user_other', tier: 'unique' },
    '完整的单候选页 ⇒ 唯一档命中（旧路径仍然在）');

  // 两条都没有稳定 id ⇒ 唯一档也拒绝（唯一性要求「候选集内恰好一条」）。
  const two = [
    { slug: 'find-skills', source: 'community', namespace: { handle: 'indiv-guipi' } },
    { slug: 'find-skills', source: 'enterprise', namespace: { handle: 'org-b6kzcl68' } },
  ];
  assert.equal(pickRow(record, two, { complete: true }), null, '两条候选 ⇒ null');
});

/* ------------- K171 · `(publisherId, slug)` 身份与三态（A 老 / B 新 / C 半） ------------- */

test('K171 publisherIdOf：SkillHub 取 displayName，ClawHub 取原生 login（缺才回落 displayName）', () => {
  // ① SkillHub 行（社区 / 企业同形）：`displayName` 是命名空间内部 id，改名不变。
  assert.equal(
    publisherIdOf({ source: 'community', namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8', publicSlug: 'find-skills' } }),
    'user_2dc8a2f8',
    'SkillHub 行 ⇒ namespace.displayName',
  );
  assert.equal(
    publisherIdOf({ source: 'enterprise', namespace: { handle: 'org-b6kzcl68', displayName: 'org-b6kzcl68' } }),
    'org-b6kzcl68',
    '企业行的组织 id 同样取自 displayName',
  );
  // ② ClawHub 未认领行：`displayName` 逐字等于原生 login，两边同值。
  assert.equal(
    publisherIdOf({ source: 'clawhub', namespace: { handle: 'clawhub_rumengkai', displayName: 'rumengkai' }, upstream_owner_login: 'rumengkai' }),
    'rumengkai',
    '未认领：原生 login',
  );
  // ③ ClawHub 已认领行：`displayName` 换成平台用户 id，但上游给的原生 login 才是 id 的来源。
  assert.equal(
    publisherIdOf({ source: 'clawhub', namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8' }, upstream_owner_login: 'guipi888' }),
    'guipi888',
    '已认领：仍是原生 login（它才是 ClawHub 的发布者 id）',
  );
  // ④ 兜底：没有 login 时才回落 displayName；什么都没有 ⇒ null（不许拿 handle 冒充）。
  assert.equal(publisherIdOf({ source: 'clawhub', namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8' } }), 'user_2dc8a2f8',
    '缺 upstream_owner_login ⇒ 回落 displayName');
  assert.equal(publisherIdOf({ source: 'clawhub', namespace: { handle: 'indiv-guipi' } }), null, '两处都没有 ⇒ null（不拿 handle 顶替）');
  assert.equal(publisherIdOf({}), null, '没有 namespace ⇒ null');
  assert.equal(publisherIdOf(null), null, 'null ⇒ null（不抛）');
});

test('K171 pickRow 四档矩阵：id 档 / 别名×displayName / 别名×handle / 唯一档', () => {
  const realRow = (extra = {}) => row('find-skills', {
    namespace: { handle: 'indiv-guipi', displayName: 'user_2dc8a2f8', ...extra },
  });
  const enterprise = row('find-skills', { source: 'enterprise', namespace: { handle: 'org-b6kzcl68', displayName: 'org-b6kzcl68' } });

  // ① B 态 id 档：行的 displayName 对上记录的 id ⇒ 命中，答案为该行的当前 handle。
  assert.deepEqual(
    pickRow({ source: 'clawhub', publisherId: 'user_2dc8a2f8', ownerHandle: 'indiv-old', slug: 'find-skills' }, [enterprise, realRow()], { complete: false }),
    { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    'B 态：id 档先跑，同 slug 的企业版条目不会抢走',
  );
  // ② ClawHub 认领后 id 会变一次：id 档落空，但原生 login 没变 ⇒ 别名×handle 档命中。
  assert.deepEqual(
    pickRow({ source: 'clawhub', publisherId: 'rumengkai', ownerHandle: 'rumengkai', slug: 'find-skills' }, [
      row('find-skills', { source: 'clawhub', namespace: { handle: 'indiv-guipi', displayName: 'user_abc' }, upstream_owner_login: 'rumengkai' }),
    ], { complete: false }),
    { owner: 'rumengkai', namespaceId: 'user_abc', tier: 'exact' },
    '认领让 id 变了一次 —— 不做否决，靠「handle 没变」认回',
  );
  // ③ A 态（老记录）：`publisherId` 槽里装的其实是 id 的那一种 ⇒ 别名×displayName 档。
  assert.deepEqual(
    pickRow({ source: 'skillhub', owner: 'user_2dc8a2f8', slug: 'find-skills' }, [realRow()], { complete: false }),
    { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    'A 态 + 旧值是 id ⇒ 别名×displayName 档',
  );
  // ④ A 态（老记录）：`publisherId` 槽里装的是 handle 的那一种 ⇒ 别名×handle 档。
  assert.deepEqual(
    pickRow({ source: 'skillhub', owner: 'indiv-guipi', slug: 'find-skills' }, [realRow()], { complete: false }),
    { owner: 'indiv-guipi', namespaceId: 'user_2dc8a2f8', tier: 'exact' },
    'A 态 + 旧值是 handle ⇒ 别名×handle 档',
  );
  // ⑤ 三档全落空 + 没有完整页证据 ⇒ null（fail-closed，不猜）。
  assert.equal(
    pickRow({ source: 'skillhub', publisherId: 'user_zzz', ownerHandle: 'indiv-zzz', slug: 'find-skills' }, [enterprise, realRow()], { complete: false }),
    null,
    '三档全落空 + 页不完整 ⇒ null',
  );
  // ⑥ 同 slug 多条、其中恰一行对上 ⇒ 只认那一行（不靠数量）。
  assert.deepEqual(
    pickRow({ source: 'skillhub', publisherId: 'user_721d5c8e', ownerHandle: 'indiv-x', slug: 'dev-expert' }, [
      row('dev-expert', { namespace: { handle: 'indiv-a', displayName: 'user_28275a78' } }),
      row('dev-expert', { namespace: { handle: 'indiv-b', displayName: 'user_721d5c8e' } }),
      row('dev-expert', { namespace: { handle: 'indiv-c', displayName: 'user_741dc82b' } }),
    ], { complete: false }),
    { owner: 'indiv-b', namespaceId: 'user_721d5c8e', tier: 'exact' },
    '四条同 slug 的常态下也只有一个答案',
  );
});

test('K171 stableKeyOf 与浏览器 stableClaimKeyOf 逐字同形：`publisherId:slug`', () => {
  for (const item of [
    { publisherId: 'user_2dc8a2f8', slug: 'find-skills' },
    { publisherId: 'rumengkai', slug: 'pdf' },
    { publisherId: 'org-b6kzcl68', slug: 'dev-god' },
  ]) {
    assert.equal(stableKeyOf(item), stableClaimKeyOf(item), `两半部同一串（${JSON.stringify(item)}）`);
    assert.equal(stableKeyOf(item), `${item.publisherId}:${item.slug}`, '形状就是 id + 冒号 + slug（不含 source）');
  }
  for (const empty of [{ publisherId: '', slug: 'x' }, { publisherId: 'x', slug: '' }, { slug: 'x' }, {}]) {
    assert.equal(stableKeyOf(empty), '', `缺一半 ⇒ 空串（${JSON.stringify(empty)}）`);
    assert.equal(stableClaimKeyOf(empty), '', '浏览器侧同样给空串');
  }
});

test('K171 partsOf 不再认 ownerId / namespaceId 别名（身份字段只认 publisherId）', () => {
  assert.equal(stableKeyOf({ ownerId: 'user_2dc8a2f8', slug: 's' }), '', 'ownerId 不算 publisherId');
  assert.equal(stableKeyOf({ namespaceId: 'user_2dc8a2f8', slug: 's' }), '', 'namespaceId 不算 publisherId');
  assert.equal(stableKeyOf({ publisherId: 'user_2dc8a2f8', slug: 's' }), 'user_2dc8a2f8:s', '只认 publisherId');
});
