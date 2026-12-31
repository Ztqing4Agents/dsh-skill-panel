/**
 * `src/client/domains/market/model.ts` — every "what should the market tab draw" decision.
 *
 * Contract: docs/contracts/data-model.md (`mergeBatches` interleave / yield /
 * dedupe / stable order, the pure-function inventory) and docs/contracts/backend-api.md
 * (short pages, missing versions); case ids K37, K98 (scopes, sorts, and what a
 * scope change restarts), K214 (Phase 2: the first-visible fallback, source selection
 * membership, the built-in visibility floor and the new sources error keys).
 *
 * The one rule that earns its own test: "is there another page" is `next === null`,
 * never "did this page have fewer rows than I asked for". ClawHub answers one row to
 * a limit=12 request while its cursor still advances, so a count-based rule would
 * silently truncate the list.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../helpers/ssr.mjs';

import {
  MARKET_FALLBACK_SOURCES,
  MARKET_PAGE_SIZE,
  MARKET_SORTS,
  MARKET_STAT_SLOTS,
  MARKET_DEFAULT_SOURCE,
  canHideBuiltin,
  authorTextOf,
  categoryLabelOf,
  claimRecordOf,
  chipList,
  countText,
  detailFacts,
  emptyKindOf,
  firstVisibleSourceId,
  installViewOf,
  localeIsEnglish,
  marketKeyOf,
  mergeBatches,
  metaSegments,
  pagedSources,
  queriedSources,
  ratingOf,
  ratingTextOf,
  reasonKeyOf,
  sourceDescriptors,
  sourceLabelOf,
  sourceSelectable,
  sourcesErrorKeyOf,
  statSegments,
  updateFailKeyOf,
  visibleBuiltinCount,
  visibleCategories,
  visibleDescriptorsOf,
} from '../../src/client/domains/market/model.ts';
import { createStore } from '../../src/client/app/runtime.ts';

/**
 * One market item.
 * @param {{id?: string, sourceId?: string, updatedAt?: number|null, version?: string|null}} [options] - overrides.
 * @returns {object} the item.
 */
function item(options = {}) {
  const sourceId = options.sourceId ?? 'skillhub';
  const key = options.id ?? `${sourceId}:ake:${Math.random().toString(36).slice(2, 8)}`;
  return {
    sourceId,
    id: key,
    owner: 'ake',
    slug: key.split(':').at(-1),
    displayName: key,
    summary: 'A fixture skill.',
    author: 'Ake',
    version: options.version ?? '1.0.0',
    downloads: 3,
    updatedAt: options.updatedAt ?? null,
    category: null,
    packageKind: 'files',
  };
}

/** A `t()` that returns the key, so assertions read the lookup, not the copy. */
const t = (key) => key;

test('K37 mergeBatches：按来源顺序分块拼接，不做 1:1 交错', () => {
  // 用户要求「先独立排，暂时不混排」：每个源自成一块，块内保持上游顺序。
  const a1 = item({ id: 'skillhub:a:1' });
  const a2 = item({ id: 'skillhub:a:2' });
  const a3 = item({ id: 'skillhub:a:3' });
  const b1 = item({ sourceId: 'clawhub', id: 'clawhub:b:1', updatedAt: 999999 });
  const b2 = item({ sourceId: 'clawhub', id: 'clawhub:b:2', updatedAt: 1 });
  const b3 = item({ sourceId: 'clawhub', id: 'clawhub:b:3' });
  const first = mergeBatches([{ sourceId: 'skillhub', items: [a1, a2, a3] }, { sourceId: 'clawhub', items: [b1, b2, b3] }]);
  assert.deepEqual(
    first.map((entry) => entry.id),
    ['skillhub:a:1', 'skillhub:a:2', 'skillhub:a:3', 'clawhub:b:1', 'clawhub:b:2', 'clawhub:b:3'],
    'skillhub 整块在前、clawhub 整块在后（同源顺序原样）',
  );
  assert.equal(first[3].id, 'clawhub:b:1', '时间更新的 clawhub 项也不会被提到前面（客户端不再跨源重排）');

  // 第二轮：已有的六张不动，新一页按来源顺序接在后面。
  const a4 = item({ id: 'skillhub:a:4' });
  const a5 = item({ id: 'skillhub:a:5' });
  const b4 = item({ sourceId: 'clawhub', id: 'clawhub:b:4' });
  const second = mergeBatches(
    [{ sourceId: 'skillhub', items: [a4, a5] }, { sourceId: 'clawhub', items: [b4] }],
    { existing: first },
  );
  assert.deepEqual(
    second.map((entry) => entry.id),
    [
      'skillhub:a:1', 'skillhub:a:2', 'skillhub:a:3', 'clawhub:b:1', 'clawhub:b:2', 'clawhub:b:3',
      'skillhub:a:4', 'skillhub:a:5', 'clawhub:b:4',
    ],
    '追加的一轮：已有六张在前，新页按来源顺序接上（a4,a5,b4）',
  );
});

test('K37 mergeBatches：一源只有一张时另一源仍是整块（不再有「让位」这回事）', () => {
  const a = [item({ id: 'skillhub:a:1' })];
  const b = [item({ sourceId: 'clawhub', id: 'clawhub:b:1' }), item({ sourceId: 'clawhub', id: 'clawhub:b:2' }), item({ sourceId: 'clawhub', id: 'clawhub:b:3' })];
  const merged = mergeBatches([{ sourceId: 'skillhub', items: a }, { sourceId: 'clawhub', items: b }]);
  assert.deepEqual(merged.map((entry) => entry.id), [
    'skillhub:a:1', 'clawhub:b:1', 'clawhub:b:2', 'clawhub:b:3',
  ], '分块拼接下这是自然结果，不需要「谁先干涸」的规则');
});

test('K37 mergeBatches：按 id 去重，已有项在前且不重复，去重保留第一次出现', () => {
  const existing = [item({ id: 'skillhub:ake:x' })];
  const again = item({ id: 'skillhub:ake:x', version: '9.9.9' });
  const fresh = item({ id: 'clawhub:ake:y' });
  const merged = mergeBatches(
    [{ sourceId: 'skillhub', items: [again] }, { sourceId: 'clawhub', items: [fresh] }],
    { existing },
  );
  assert.deepEqual(merged.map((entry) => entry.id), ['skillhub:ake:x', 'clawhub:ake:y'], '重复项被跳过，新项追加在后');
  assert.equal(merged[0].version, '1.0.0', '重复项保留第一次出现的那条');
  assert.equal(merged.length, 2, '总共两条');
});

test('K37 mergeBatches：同一批里两源给出同 id 也只留一条（兜底）', () => {
  const dup = { id: 'skillhub:ake:z' };
  const merged = mergeBatches([
    { sourceId: 'skillhub', items: [item(dup)] },
    { sourceId: 'clawhub', items: [item(dup)] },
  ]);
  assert.equal(merged.length, 1, '同 id 只留一条');
});

test('K37 mergeBatches：sort 选项已删除——传了也不改变顺序（排序是 Host 的事）', () => {
  // 上一版这里断言「sort=updated 时整表按时间降序」。用户改为「先独立排、不混排」之后，
 // 客户端不再有跨源重排这一步：排序由路由按源实现（的 sort 映射），客户端只拼块。
  const older = item({ id: 'skillhub:a:old', updatedAt: 100 });
  const newer = item({ sourceId: 'clawhub', id: 'clawhub:b:new', updatedAt: 300 });
  const unknown = item({ id: 'skillhub:a:unknown', updatedAt: null });
  const pages = [
    { sourceId: 'skillhub', items: [older, unknown] },
    { sourceId: 'clawhub', items: [newer] },
  ];
  const plain = mergeBatches(pages);
  const withSort = mergeBatches(pages, { sort: 'updated' });
  const withOtherSort = mergeBatches(pages, { sort: 'downloads' });
  assert.deepEqual(
    plain.map((entry) => entry.id),
    ['skillhub:a:old', 'skillhub:a:unknown', 'clawhub:b:new'],
    '默认就是分块拼接（不做时间排序）',
  );
  assert.deepEqual(withSort.map((entry) => entry.id), plain.map((entry) => entry.id), '传 sort=updated 与不传逐字相同');
  assert.deepEqual(withOtherSort.map((entry) => entry.id), plain.map((entry) => entry.id), '传 sort=downloads 也不变');
});

test('K37 mergeBatches：existing 永远在前，重复项保留第一次出现的那条，短页照样收下', () => {
  const existing = [item({ id: 'skillhub:ake:x', version: '1.0.0' })];
  const duplicate = item({ id: 'skillhub:ake:x', version: '9.9.9' });
  const fresh = item({ sourceId: 'clawhub', id: 'clawhub:ake:y' });
  const merged = mergeBatches(
    // 短页：clawhub 这一轮只回了一条，也照收（「还有没有下一页」只看 next，不看条数）
    [{ sourceId: 'skillhub', items: [duplicate] }, { sourceId: 'clawhub', items: [fresh] }],
    { existing },
  );
  assert.deepEqual(merged.map((entry) => entry.id), ['skillhub:ake:x', 'clawhub:ake:y'], 'existing 在前，新项追加在后');
  assert.equal(merged[0].version, '1.0.0', '重复项保留第一次出现的那条（不刷新已显示的卡片）');
  assert.equal(merged.length, 2, '总共两条');
  assert.notEqual(merged, existing, '返回新数组（不改调用方的 items）');
  assert.deepEqual(existing.map((entry) => entry.id), ['skillhub:ake:x'], '入参未被就地修改');
});

test('K37 mergeBatches：页为空 / 参数缺失都不抛，已有项原样保留', () => {
  const existing = [item({ id: 'skillhub:ake:k' })];
  assert.deepEqual(mergeBatches([], { existing }).map((entry) => entry.id), ['skillhub:ake:k'], '没有新页时只留已有项');
  assert.deepEqual(mergeBatches(undefined, {}), [], '非数组入参当空处理');
  assert.deepEqual(mergeBatches([{ sourceId: 'x' }], {}), [], '页里没有 items 也不报错');
});

test('K54 countText：紧凑格式跟随界面语言 + 四态（万 / M / 0 / null）', () => {
 // 契约（client.md 第 6 条）：后缀跟**界面**语言，不跟浏览器语言——`locale` 是 `apply`
  // 写进 store 的宿主 active locale。所以中文界面恒 `254万`、英文界面恒 `2.5M`，与跑测试的
  // 机器语言无关（这台上是 en-US，早先的版本会因此出 2.5M）。
  assert.equal(countText(2540000, 'zh'), '254万', '中文界面：254万');
  assert.equal(countText(2540000, 'en'), '2.5M', '英文界面：2.5M');
  assert.equal(countText(137000, 'zh'), '14万', '中文界面的四位以上单位（`万`，整数位）');
  assert.equal(countText(137000, 'en'), '137K', '英文界面：137K');
  // 没被告知语言时退回运行时默认（行为与 M14 之前逐字相同）：这是首帧不跳字的保证。
  const compact = (value) => new Intl.NumberFormat(undefined, { notation: 'compact' }).format(value);
  for (const empty of ['', '   ', undefined, null, 42]) {
    assert.equal(countText(2540000, empty), compact(2540000), `${JSON.stringify(empty)} ⇒ 仍按运行时默认语言格式化`);
  }
  // 区域写法照旧能用；坏标签兜底成原数字而不是让整行消失。
  // 区域写法照样透传：CLDR 的 en-GB 用窄式小写 `k`，这条断言同时证明标签是**原样**交给 Intl 的。
  assert.equal(countText(137000, 'en-GB'), '137k', 'en-GB 按它自己的写法（小写 k）');
  assert.equal(countText(2540000, 'not a locale'), '2540000', '坏标签 ⇒ 原数字（try/catch 的老约定）');
  assert.equal(countText(0, 'en'), '0', '真实的 0 照常显示（不是 null，也不是空）');
  assert.equal(countText(7, 'zh'), '7', '小数字原样');
  for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1, '12', {}, []]) {
    assert.equal(countText(value, 'en'), null, `${JSON.stringify(value)} ⇒ null（不渲染任何数字）`);
  }
});

test('K54 chipList 带数量：total 挂在「全部」上，每类自己的 count，countsOk:false 时整段不渲染', () => {
  const categories = [
    { key: 'dev-tools', name: '开发工具', count: 137000 },
    { key: 'writing', name: '内容创作', count: 0 },
    { key: 'other', name: '其他', count: null },
  ];
  const chips = chipList(categories, { total: 2540000, countsOk: true });
  assert.equal(chips.length, 4, '「全部」+ 三个分类');
  assert.equal(chips[0].count, 2540000, '「全部」显示 total');
  assert.deepEqual(chips.slice(1).map((chip) => chip.count), [137000, 0, null], '每类自己的 count；0 保留，null 表示没数');
  assert.equal(countText(chips[1].count, 'zh'), '14万', '137000 在中文界面是「14万」');
  assert.equal(countText(chips[1].count, 'en'), '137K', '同一个数字在英文界面是「137K」');

  const degraded = chipList(categories, { total: 2540000, countsOk: false });
  assert.deepEqual(degraded.map((chip) => chip.count), [null, null, null, null], 'countsOk:false 时一个数字都不给');
  assert.deepEqual(degraded.map((chip) => chip.label), chips.map((chip) => chip.label), '文案不受影响（chips 照常可用）');

  const bare = chipList(categories);
  assert.deepEqual(bare.map((chip) => chip.count), [null, 137000, 0, null], '不传 countsOk 视为可渲染；没传 total 时「全部」不带数字，各类自己的 count 照常');

  // 上游回了字符串（或 total 是字符串）一律当成「没数」，不猜。这里只守 `Number.isFinite`：
  // 整数性由上游保证——适配器 `readTotal` 做 `Math.trunc`，路由再要求 `Number.isInteger`，
  // 到 model 这一层的 count 不可能是小数。
  const dirty = chipList([{ key: 'a', count: '12' }, { key: 'b', count: null }], { total: '9', countsOk: true });
  assert.deepEqual(dirty.map((chip) => chip.count), [null, null, null], '字符串计数不进 chips');
});

test('K37 短页不等于耗尽：next 非 null 时 pagedSources 仍要这个源（短页 + 游标前进）', () => {
  // ClawHub 实际会这样：limit=12 只回 1 条，但 nextCursor 非空。改成单源之后这条规则
  // 更要紧——页里只有 1 条卡，唯一能说明「后面还有」的就是 next。
  const store = createStore();
  store.actions.marketSetFilter({ source: 'clawhub' });
  store.actions.marketListLoading();
  const only = item({ sourceId: 'clawhub', id: 'clawhub:ake:only' });
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'clawhub', page: { items: [only], next: 'cursor-2' } }],
    merged: [only],
  });
  const market = store.getSnapshot().market;
  assert.equal(market.page.status, 'more', '短页 + next 非空 ⇒ 还有下一页');
  assert.equal(market.exhausted.clawhub, false, '短页没有判成耗尽');
  assert.deepEqual(pagedSources(market), ['clawhub'], '下一次追加仍问这个源');

  // 同一个源 next=null 才是真的到底。
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'clawhub', page: { items: [], next: null } }],
    merged: [only],
  });
  const done = store.getSnapshot().market;
  assert.equal(done.exhausted.clawhub, true, 'next=null 才算耗尽');
  assert.equal(done.page.status, 'done', '没有游标 ⇒ done');
  assert.deepEqual(pagedSources(done), [], '到底之后不再问');
  assert.equal(MARKET_PAGE_SIZE, 12, '单源每页 12 条');
});

test('K37 next=null 就是到底：page.status 变 done，pagedSources 为空', () => {
  const store = createStore();
  store.actions.marketListLoading();
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [item({ id: 'skillhub:ake:a' })], next: null } }],
    merged: [item({ id: 'skillhub:ake:a' })],
  });
  const market = store.getSnapshot().market;
  assert.equal(market.page.status, 'done', '一页 next=null 就是到底（一次请求一页）');
  assert.deepEqual(pagedSources(market), [], '到底之后不再请求任何源');
});

test('K37 installViewOf 四态：ready / installing / installed / failed，运行时状态优先于台账', () => {
  const id = 'skillhub:ake:dev-god';
  assert.deepEqual(installViewOf({ installs: {}, installed: {} }, id), { state: 'ready' }, '都没记录时是可装');
  assert.deepEqual(installViewOf({ installs: { [id]: { state: 'installing' } }, installed: {} }, id), { state: 'installing' }, '运行中');
  assert.deepEqual(
    installViewOf({ installs: { [id]: { state: 'installed', path: '/tmp/x' } }, installed: {} }, id),
    { state: 'installed', path: '/tmp/x' },
    '刚装完（运行时）',
  );
  assert.deepEqual(
    installViewOf({ installs: { [id]: { state: 'failed', reason: '磁盘满了' } }, installed: {} }, id),
    { state: 'failed', reason: '磁盘满了' },
    '失败带原因',
  );
  // M2：台账命中还要求路由给出 `skillFile`（没有它就没有可覆盖的文件），且卡片没有版本号、
  // 台账有 ⇒ 「已安装」而不是「可更新」——这一档不许猜版本。
  const ledger = { name: 'dev-god', version: '1.0.0', path: '/tmp/y', skillFile: '/tmp/y/SKILL.md', exists: true };
  assert.deepEqual(
    installViewOf({ installs: {}, installed: { [id]: ledger } }, id),
    { state: 'installed', path: '/tmp/y' },
    '台账说装过',
  );
  assert.deepEqual(
    installViewOf({ installs: {}, installed: { [id]: { ...ledger, exists: false } } }, id),
    { state: 'ready' },
    '台账有记录但目录不见了 ⇒ 可再装（exists:false）',
  );
  assert.deepEqual(
    installViewOf({ installs: {}, installed: { [id]: { ...ledger, skillFile: undefined } } }, id),
    { state: 'ready' },
    '台账没有 skillFile ⇒ 没有可覆盖的文件，仍可装（M2 的三条判据缺一不可）',
  );
  assert.deepEqual(
    installViewOf({ installs: { [id]: { state: 'failed', reason: 'r' } }, installed: { [id]: ledger } }, id),
    { state: 'failed', reason: 'r' },
    '运行时失败优先于台账（否则重试按钮会消失）',
  );
});

test('K161 卡面七态：台账三条判据 + 版本只比相等，失败码分档', () => {
  // The pure half of the market page's "already installed ⇒ update" entry (docs/contracts/
  // test/ D.16). The panel half - one request, the write-back order, the reload set -
  // is driven through a fake `api` in the component layer.
  const id = 'skillhub:ake:dev-god';
  const ledger = { name: 'dev-god', version: '1.0.0', path: '/tmp/y', skillFile: '/tmp/y/SKILL.md', exists: true };
  const view = (record, version) => installViewOf({ installs: {}, installed: { [id]: record } }, id, { id, version });

  // ① A ledger hit needs all three: the entry, the directory, and the file inside it.
  assert.deepEqual(view({ ...ledger, skillFile: '' }, '2.0.0'), { state: 'ready' }, '没有 skillFile ⇒ 无文件可覆盖，仍可装');
  assert.deepEqual(view({ ...ledger, exists: false }, '2.0.0'), { state: 'ready' }, '目录已不在 ⇒ 仍可装');
  assert.deepEqual(
    installViewOf({ installs: {}, installed: {} }, id, { id, version: '2.0.0' }),
    { state: 'ready' },
    '台账没有这一条 ⇒ 可装',
  );

  // ② Versions: equality only, no ordering, and "unknown on the card" never guesses a target.
  assert.deepEqual(view(ledger, '1.0.0'), { state: 'latest', path: '/tmp/y' }, '两侧逐字相等 ⇒ 已是最新');
  assert.deepEqual(
    view(ledger, '2.0.0'),
    { state: 'update', path: '/tmp/y', from: '1.0.0', to: '2.0.0' },
    '版本不同 ⇒ 可更新',
  );
  assert.deepEqual(
    view(ledger, '0.9.0'),
    { state: 'update', path: '/tmp/y', from: '1.0.0', to: '0.9.0' },
    '降级不拦：只比相等、不排序，方向交给弹窗',
  );
  assert.deepEqual(view(ledger, ''), { state: 'installed', path: '/tmp/y' }, '卡上无版本、台账有 ⇒ 已安装（不猜版本）');
  assert.deepEqual(view(ledger, null), { state: 'installed', path: '/tmp/y' }, '卡上版本是 null 同「无版本」');
  assert.deepEqual(
    view({ ...ledger, version: '' }, '2.0.0'),
    { state: 'update', path: '/tmp/y', from: '', to: '2.0.0' },
    '台账无版本但卡上有 ⇒ 仍可更新（目标版本已知，`{from}` 写「未知」）',
  );
  // 收口裁决（2026-11-28）：卡上无版本一律「已安装」，两侧都未知也一样 —— 空 `version` 发给
  // #16 必被 `parseUpdateBody` 的白名单拒成 `400 E_BAD_QUERY`，一条注定失败的请求不该接在按钮上。
  assert.deepEqual(
    view({ ...ledger, version: '' }, ''),
    { state: 'installed', path: '/tmp/y' },
    '两侧都无版本 ⇒ 已安装（零请求；旧口径「任一方未知即 update」已作废）',
  );

  // ③ The runtime seat wins over the ledger, and a failed update keeps its verb.
  assert.deepEqual(
    installViewOf({ installs: { [id]: { state: 'updating' } }, installed: { [id]: ledger } }, id, { id, version: '2.0.0' }),
    { state: 'updating' },
    '在途时运行时优先（台账还是上一读的答案）',
  );
  assert.deepEqual(
    installViewOf(
      { installs: { [id]: { state: 'failed', reason: 'r', mode: 'update' } }, installed: { [id]: ledger } },
      id,
      { id, version: '2.0.0' },
    ),
    { state: 'failed', reason: 'r', mode: 'update' },
    '更新失败带 mode，重试回到更新弹窗（不落成「安装」）',
  );

  // ④ The failure vocabulary: three conclusions, one silence, four defensive unknowns, and the
  // market codes that already have a sentence of their own.
  assert.equal(updateFailKeyOf('E_UPDATE_RESTORED'), 'detail.updateRolledBack', '已回滚');
  assert.equal(updateFailKeyOf('E_UPDATE_LOST'), 'detail.updateLost', '目录已不在');
  assert.equal(updateFailKeyOf('E_UPDATE_UNCONFIRMED'), 'detail.updateUnknown', '无法确认');
  assert.equal(updateFailKeyOf('E_ALREADY_UP_TO_DATE'), null, '不是错误：无文案，卡面转「已是最新版本」');
 // 三档（PM 裁定，理由见 backend-api.md 的前端表现栏）：读者真会遇到、有下一步的两个
  // 码各有自己的句子；只在面板与 Host 不一致时出现的两个码继续走兜底模板。
  assert.equal(updateFailKeyOf('E_NOT_MARKET_INSTALLED'), 'error.E_NOT_MARKET_INSTALLED', '不是市场装的 ⇒ 自己的句子');
  assert.equal(updateFailKeyOf('E_BAD_QUERY'), 'error.E_BAD_QUERY', '参数不合规 ⇒ 自己的句子（刷新页面再看这张卡）');
  for (const code of ['E_BAD_REQUEST', 'E_INTERNAL']) {
    assert.equal(updateFailKeyOf(code), 'error.E_UNKNOWN', `${code} 只给兜底文案`);
  }
  // `E_SKILL_NAME_MISMATCH` 在表里：包名合规却不是本机这一份时，读者要知道该重装而不是去查包。
  for (const code of ['E_STALE_PATH', 'E_NOT_FOUND', 'E_SYMLINK_READONLY', 'E_NOT_WRITABLE', 'E_INSTALL_BUSY', 'E_SKILL_NAME_MISMATCH']) {
    assert.equal(updateFailKeyOf(code), `error.${code}`, `${code} 有自己的句子`);
  }

  // 跨路一致（机制层）：安装路走 `reasonKeyOf`，更新路走 `updateFailKeyOf`；四个防御码两张表必须
  // 落在同一个键上，否则同一个失败在两条路上会有两种说法。`E_ALREADY_UP_TO_DATE` 是唯一的例外
  // （更新路说「什么都不用说」，安装路根本遇不到这个码）。
  for (const code of ['E_NOT_MARKET_INSTALLED', 'E_BAD_QUERY', 'E_BAD_REQUEST', 'E_INTERNAL']) {
    assert.equal(updateFailKeyOf(code), reasonKeyOf(code), `${code}：两条路取同一个键`);
  }
  assert.notEqual(
    updateFailKeyOf('E_ALREADY_UP_TO_DATE'),
    reasonKeyOf('E_ALREADY_UP_TO_DATE'),
    '「已是最新」只对更新路有意义：这里必须是两张表唯一分叉的地方',
  );
});

test('K37 emptyKindOf：只有 ready 且真的空才判空态，且区分为搜索 / 分类 / 来源', () => {
  const base = { listStatus: 'ready', items: [], page: { status: 'idle' }, keyword: '', filters: { source: 'clawhub', category: null } };
  assert.equal(emptyKindOf({ ...base, keyword: 'ui' }), 'search', '有关键词 ⇒ 搜索无结果');
  assert.equal(emptyKindOf({ ...base, filters: { source: 'clawhub', category: 'dev-tools' } }), 'category', '筛了分类 ⇒ 该分类为空');
  assert.equal(emptyKindOf(base), 'source', '选了某个来源且什么都没筛 ⇒ 该来源为空');
  assert.equal(emptyKindOf({ ...base, items: [item()] }), null, '有条目就没有空态');
  assert.equal(emptyKindOf({ ...base, listStatus: 'loading' }), null, '加载中不判空');
  assert.equal(emptyKindOf({ ...base, page: { status: 'loading' } }), null, '追加加载中不判空');
  assert.equal(emptyKindOf({ ...base, listStatus: 'error' }), null, '失败态不判空');
  assert.equal(emptyKindOf({ ...base, keyword: '  ' }), 'source', '纯空白的关键词不算搜索');
  // Phase 2 removed the "all sources" scope: every empty list without a filter is one
  // source's emptiness - there is no longer a scope where "empty" means something else.
  assert.equal(
    emptyKindOf({ ...base, filters: { source: 'skillhub', category: null } }),
    'source',
    'skillhub 档空列表也报「该来源为空」（all 档已下线）',
  );
  assert.equal(
    emptyKindOf({ ...base, filters: { source: 'src-0123456789ab', category: null } }),
    'source',
    '自定义源的空列表同样是「该来源为空」',
  );
});

test('K37 metaSegments：作者行只剩 handle 与版本，缺一项就少一段', () => {
  assert.deepEqual(
    metaSegments({ owner: 'ake', slug: 'dev-god', author: 'Ake', version: '1.0.0', downloads: 12 })
      .map((segment) => [segment.key, segment.value]),
    [['market.metaAuthor', 'ake/dev-god'], ['market.metaVersion', '1.0.0']],
    '作者行 = @owner/slug + 版本；下载数搬去 statSegments（不在这一行了）',
  );
  assert.deepEqual(
    metaSegments({ owner: 'ake', slug: 'dev-god', version: null }).map((segment) => segment.key),
    ['market.metaAuthor'],
    '缺版本时只剩作者段',
  );
  assert.deepEqual(metaSegments({}), [], '什么都没有时整行不渲染');
  assert.deepEqual(metaSegments(null), [], '非对象也不抛');
  assert.deepEqual(
    metaSegments({ downloads: 0 }).map((segment) => segment.key),
    [],
    '只有下载数不再是「有一段」：数字不在作者行（不会渲染成 @0 之类的假作者）',
  );
  assert.deepEqual(
    metaSegments({ author: 'Ake Studio', version: '2.0.0' }).map((segment) => segment.value),
    ['Ake Studio', '2.0.0'],
    '两段分别是 author / version（插值名与 locale 占位符一致）',
  );
  assert.deepEqual(
    metaSegments({ author: 'Ake Studio', version: '2.0.0' }).map((segment) => segment.param),
    ['author', 'version'],
    '插值名逐个对齐字典里的占位符',
  );
});

test('K79 authorTextOf 三级回落：@owner/slug → @owner → author → null', () => {
  assert.equal(authorTextOf({ owner: 'ake', slug: 'dev-god', author: 'Ake Studio' }), 'ake/dev-god', '两段齐全时用 handle 路径');
  assert.equal(authorTextOf({ owner: 'ake', slug: null, author: 'Ake Studio' }), 'ake', '缺 slug 时只剩 owner');
  assert.equal(authorTextOf({ owner: '', slug: '', author: 'Ake Studio' }), 'Ake Studio', '两段都缺时回落 publisher 名');
  assert.equal(authorTextOf({ owner: '', slug: '', author: '' }), null, '什么都没有 ⇒ null（整段不渲染）');
  assert.equal(authorTextOf({}), null, '非对象字段也给出 null');
  assert.equal(authorTextOf(null), null, 'null 不抛');
});

test('K79 statSegments：三格恒在，present 只由数值是否有限决定', () => {
  assert.deepEqual([...MARKET_STAT_SLOTS], ['rating', 'downloads', 'saves'], '槽位顺序写死：评分 / 下载 / 收藏（用户草图）');

  const full = statSegments({ downloads: 12, saves: 99, score: 100000 });
  assert.deepEqual(full.map((slot) => slot.slot), ['rating', 'downloads', 'saves'], '恒三元素，顺序与 MARKET_STAT_SLOTS 一致');
  assert.deepEqual(full.map((slot) => slot.present), [true, true, true], '三项齐全时三格都有内容');
  assert.deepEqual(full.map((slot) => slot.value), ['5.0', '12', '99'], '评分恒一位小数、计数走 compact');

  // 语言只作用在两格计数上：同一个条目，zh 与 en 的下载 / 收藏写法不同，评分一字不变。
  const zh = statSegments({ downloads: 137000, saves: 2540000, score: 55385 }, 'zh');
  const en = statSegments({ downloads: 137000, saves: 2540000, score: 55385 }, 'en');
  assert.deepEqual(zh.map((slot) => slot.value), ['4.6', '14万', '254万'], '中文界面：两格计数用万');
  assert.deepEqual(en.map((slot) => slot.value), ['4.6', '137K', '2.5M'], '英文界面：两格计数用 K / M');
  assert.equal(zh[0].value, en[0].value, '评分格不受语言影响（ratingTextOf 的 toFixed 口径）');

  const bare = statSegments({});
  assert.deepEqual(bare.map((slot) => slot.present), [false, false, false], '什么都没有时三格都 absent（页面据此整行不渲染）');
  assert.deepEqual(bare.map((slot) => slot.value), [null, null, null], 'absent 的格没有值（不是 0、不是破折号）');

  const partial = statSegments({ downloads: 0, saves: null, score: null });
  assert.deepEqual(partial.map((slot) => slot.present), [false, true, false], '上游真给 0 的下载是 present');
  assert.equal(partial[1].value, '0', '真 0 显示 0');
  assert.equal(partial[0].labelKey, 'market.metaRating', '评分格用 market.metaRating');
  assert.equal(partial[1].labelKey, 'market.metaDownloads', '下载格用 market.metaDownloads');
  assert.equal(partial[2].labelKey, 'market.metaSaves', '收藏格用 market.metaSaves');
  assert.deepEqual(partial.map((slot) => slot.param), ['rating', 'count', 'count'], '插值名与字典占位符一致');
});

test('K79 ratingOf：score 折到 4.0–5.0，score<=0 与缺值都是 null', () => {
  assert.equal(ratingOf({ score: 100000 }), 5.0, '满分 ⇒ 5.0');
  assert.equal(ratingOf({ score: 95757.41562195931 }), 5.0, '实测高分四舍五入到 5.0');
  assert.equal(ratingOf({ score: 55385 }), 4.6, '实测中段 ⇒ 4.6');
  assert.equal(ratingOf({ score: 1 }), 4.0, '极小正分 ⇒ 4.0');
  assert.equal(ratingOf({ score: 500000 }), 5.0, '超过满分也夹到 5.0（min(1, …)）');
  assert.equal(ratingOf({ score: 0 }), null, '0 分 ⇒ null：4.0 是缺值伪装成的分数，绝不显示');
  assert.equal(ratingOf({ score: -5 }), null, '负分同理');
  assert.equal(ratingOf({ score: null }), null, '缺值 ⇒ null');
  assert.equal(ratingOf({}), null, '没有 score ⇒ null');
  assert.equal(ratingOf(null), null, 'null 不抛');
});

test('K79 ratingTextOf：恒一位小数、恒用点，不依赖 locale', () => {
  assert.equal(ratingTextOf(5), '5.0', '整数也要一位小数');
  assert.equal(ratingTextOf(4.6), '4.6', '小数照写');
  assert.equal(ratingTextOf(4.66), '4.7', 'toFixed 按一位小数四舍五入');
  assert.equal(ratingTextOf(null), null, '没有评分 ⇒ null（不写 0.0）');
  assert.equal(ratingTextOf(NaN), null, '非有限数 ⇒ null');
  // The one property that matters in a fixed-width slot: the separator never becomes a comma.
  assert.equal(ratingTextOf(4.6).includes(','), false, '分隔符恒为点（Intl 在 de/fr 会给出 4,6）');
  const previous = process.env.LANG;
  process.env.LANG = 'de_DE.UTF-8';
  try {
    assert.equal(ratingTextOf(4.6), '4.6', '改环境语言也不影响（toFixed 与 locale 无关）');
    assert.equal(statSegments({ score: 55385 }, 'de')[0].value, '4.6', '评分格连传进的 locale 都不看（只有两格计数走它）');
  } finally {
    process.env.LANG = previous;
  }
});

test('K37 visibleCategories：三个 scope 都有 chips，bootstrap 失败时给说明，空表静默隐藏', () => {
  const categories = [{ key: 'dev-tools', name: '开发工具', nameEn: 'Dev tools' }];
  const sources = [
    { id: 'skillhub', hasCategories: true },
    { id: 'clawhub', hasCategories: true },
  ];
  for (const scope of ['skillhub', 'clawhub']) {
    assert.deepEqual(
      visibleCategories({ filters: { source: scope }, sources, categories, categoriesOk: true }),
      { visible: true, unavailable: false, items: categories },
      `${scope} 也有分类行（U8 起 ClawHub 顶部终于有类别）`,
    );
  }
  assert.deepEqual(
    visibleCategories({ filters: { source: 'skillhub' }, sources, categories, categoriesOk: true }),
    { visible: true, unavailable: false, items: categories },
    '选 SkillHub 时分类行可用',
  );
  assert.deepEqual(
    visibleCategories({ filters: { source: MARKET_DEFAULT_SOURCE }, sources, categories: [], categoriesOk: false }),
    { visible: false, unavailable: true, items: [] },
    'bootstrap 失败时隐藏并提示不可用',
  );
  assert.deepEqual(
    visibleCategories({ filters: { source: MARKET_DEFAULT_SOURCE }, sources, categories: [], categoriesOk: true }),
    { visible: false, unavailable: false, items: [] },
    '空分类表静默隐藏',
  );
  assert.deepEqual(
    visibleCategories({ filters: {}, sources, categories, categoriesOk: true }),
    { visible: true, unavailable: false, items: categories },
    '缺省 scope（skillhub）也有分类行',
  );
  assert.deepEqual(
    visibleCategories({ filters: { source: 'a-third-source' }, sources: [], categories, categoriesOk: true }),
    { visible: true, unavailable: false, items: categories },
    '未登记的第四个 scope 默认有分类（没有「已知无分类」名单了）',
  );
  assert.deepEqual(
    visibleCategories({ filters: { source: 'clawhub' }, sources: [], categories, categoriesOk: true }),
    { visible: true, unavailable: false, items: categories },
    '没有描述符时 ClawHub 也有分类行（U8 起它就有）',
  );
});

test('K37 chipList：第一个是「全部」空值 chip，其余用中文名，缺 name 回落 nameEn / key', () => {
  const chips = chipList([
    { key: 'dev-tools', name: '开发工具', nameEn: 'Dev tools' },
    { key: 'writing', nameEn: 'Writing' },
    { key: 'other' },
  ]);
  assert.equal(chips[0].value, null, '第一个 chip 的机器值是 null（「全部」）');
  assert.equal(chips[0].label, '', '「全部」的文案由字典提供，不在数据里');
  assert.deepEqual(chips.slice(1).map((chip) => [chip.value, chip.label]), [
    ['dev-tools', '开发工具'],
    ['writing', 'Writing'],
    ['other', 'other'],
  ], 'name → nameEn → key 三级回落');
  const empty = chipList(null);
  assert.equal(empty.length, 1, '非数组时只有「全部」一个 chip');
  assert.equal(empty[0].value, null, '仍然是空值 chip');
  assert.equal(empty[0].label, '', '文案由字典给');
  assert.equal(empty[0].count, null, '没有 total 时不带数字');
});

test('K156 分类名的语言槽位：en 取 nameEn / 其余取 name / nameEn 空 ⇒ name / name 也空 ⇒ key', () => {
  // The table is the upstream's own: every one of the thirteen entries carries a real English
  // title in `nameEn` next to the Chinese `name` (`office-efficiency` is `Office Efficiency`),
  // and our `bootstrap` passes both columns through. The site reads `name` only, so reading
  // `nameEn` on an English UI is a deliberate, documented deviation - not an upstream rule.
  const table = [
    { key: 'office-efficiency', name: '办公效率', nameEn: 'Office Efficiency' },
    { key: 'dev', name: '开发编程', nameEn: 'Development' },
  ];
  const labels = (locale) => chipList(table, { locale }).slice(1).map((chip) => chip.label);

  assert.deepEqual(labels('en'), ['Office Efficiency', 'Development'], 'en：nameEn 胜出');
  assert.deepEqual(labels('zh'), ['办公效率', '开发编程'], 'zh：name（站点那一列）');
  assert.deepEqual(labels(''), ['办公效率', '开发编程'], '还没被告知语言时按站点那一列读（首帧不跳字）');
  assert.deepEqual(labels('ja'), ['办公效率', '开发编程'], '别的语言包也读 name（上游没有第三列）');
  assert.deepEqual(labels('en-GB'), ['Office Efficiency', 'Development'], '区域写法的 en 也算英文');

  // The two tails, both languages: `nameEn` missing falls to `name`, and both missing falls
  // to the key - a chip is never blank.
  const tails = [
    { key: 'zh-only', name: '仅中文' },
    { key: 'bare' },
    { key: 'empty', name: '', nameEn: '' },
  ];
  assert.deepEqual(
    chipList(tails, { locale: 'en' }).slice(1).map((chip) => chip.label),
    ['仅中文', 'bare', 'empty'],
    'en：nameEn 空 ⇒ name，name 也空 ⇒ key（空串的 key 也在场，所以落 key）',
  );
  assert.deepEqual(
    chipList(tails, { locale: 'zh' }).slice(1).map((chip) => chip.label),
    ['仅中文', 'bare', 'empty'],
    'zh：同一条链，只是前两格顺序相反',
  );
  assert.equal(categoryLabelOf({ key: 'bare' }, 'en'), 'bare', '三格全空只剩 key');
  assert.equal(categoryLabelOf({}, 'en'), '', '连 key 都没有 ⇒ 空串（渲染侧不会画出空白 chip 文案）');
  assert.equal(categoryLabelOf(null, 'en'), '', '非对象不抛');

  // The two locales decide, not the value's shape.
  assert.equal(localeIsEnglish('en'), true, 'en 是英文');
  assert.equal(localeIsEnglish('EN'), true, '大小写不敏感');
  assert.equal(localeIsEnglish('zh'), false, 'zh 不是');
  assert.equal(localeIsEnglish(''), false, '未知不是');
  assert.equal(localeIsEnglish(null), false, '非字符串不是');

  // The detail fact table reads the same column, so one skill cannot be named twice.
  const facts = detailFacts(
    { item: { category: 'office-efficiency' }, installTo: '/tmp/skills/x' },
    { categories: table },
    (key) => key,
    'en',
  );
  assert.equal(facts[4].value, 'Office Efficiency', '详情事实表的分类名跟着语言走');
  assert.equal(
    detailFacts({ item: { category: 'office-efficiency' } }, { categories: table }, (key) => key).at(4).value,
    '办公效率',
    '不传 locale 时仍是站点那一列（既有调用不受影响）',
  );
});

test('K55 单源语义：市场一次只问一个源，缺省就是 MARKET_DEFAULT_SOURCE', () => {
  // 用户去掉了「全部来源」：菜单里只有真实源，默认停在 SkillHub。于是 queriedSources
  // 永远只有一个元素——扇出、部分失败提示条这些「多源」概念随之消失。
  const sources = [
    { id: 'skillhub', hasCategories: true },
    { id: 'clawhub', hasCategories: false },
  ];
  assert.equal(MARKET_DEFAULT_SOURCE, 'skillhub', '默认是第一档内置源 SkillHub（all 已下线）');
  assert.deepEqual(queriedSources({ sources, filters: {} }), ['skillhub'], '缺省 ⇒ 问 SkillHub');
  assert.deepEqual(queriedSources({ sources, filters: { source: 'clawhub' } }), ['clawhub'], '选中哪个就只问哪个');
  assert.deepEqual(queriedSources({ sources: [], filters: { source: 'clawhub' } }), ['clawhub'], 'bootstrap 未答时也照用户选的问');
  assert.deepEqual(
    queriedSources({ sources, filters: { source: 'src-0123456789ab' } }),
    ['src-0123456789ab'],
    '自定义源也是一个 scope，一次请求，不是扇出',
  );
  assert.deepEqual(
    pagedSources({ sources, filters: { source: 'skillhub' }, cursors: { skillhub: 'c2', clawhub: null } }),
    ['skillhub'],
    '有游标才翻页',
  );
  assert.deepEqual(
    pagedSources({ sources, filters: { source: 'skillhub' }, cursors: { skillhub: null } }),
    [],
    '游标为 null 表示该源已耗尽',
  );
  assert.deepEqual(
    pagedSources({ sources, filters: { source: 'clawhub' }, cursors: {} }),
    ['clawhub'],
    '还没有游标记录时（首屏）也算有下一页',
  );
});

test('K37 sourceDescriptors / sourceLabelOf / reasonKeyOf / marketKeyOf 的口径', () => {
  assert.deepEqual(
    sourceDescriptors({ sources: [] }).map((source) => source.id),
    ['skillhub', 'clawhub'],
    'bootstrap 未答时回落到内置两个 scope',
  );
  assert.equal(MARKET_FALLBACK_SOURCES.length, 2, '内置兜底恰好两个 scope');
  assert.deepEqual(
    MARKET_FALLBACK_SOURCES.map((source) => source.labelKey),
    ['market.source.skillhub', 'market.source.clawhub'],
    '兜底描述符也带 i18n 键（文案不在代码里）',
  );
  assert.deepEqual(
    MARKET_FALLBACK_SOURCES.map((source) => source.hasCategories),
    [true, true],
    '两个 scope 都有分类表，兜底时不闪',
  );
  assert.equal(MARKET_FALLBACK_SOURCES.some((source) => source.id === 'all'), false, '兜底里没有 all（已下线）');
  assert.equal(sourceLabelOf('clawhub', t), 'market.source.clawhub', '来源名走字典键');
  assert.deepEqual(MARKET_SORTS, ['recommended', 'updated', 'downloads', 'stars'], '四档排序与路由白名单一致');
  assert.equal(reasonKeyOf('E_ALREADY_INSTALLED'), 'error.E_ALREADY_INSTALLED', '市场错误码有自己的文案键');
  assert.equal(reasonKeyOf('E_WHATEVER'), 'error.E_UNKNOWN', '陌生态回落 E_UNKNOWN');
  assert.equal(marketKeyOf({ id: 'skillhub:ake:x' }), 'skillhub:ake:x', '有 id 时用 id');
  assert.equal(marketKeyOf({ sourceId: 'clawhub', owner: 'o', slug: 's' }), 'clawhub:o:s', '没有 id 时按三元组拼');
  assert.equal(marketKeyOf(null), '::', '非对象也不抛（每个字段按空串）');
});

test('K37 detailFacts：六行固定顺序，未知就说未知，installTo 用等宽体', () => {
  const market = { categories: [{ key: 'dev-tools', name: '开发工具' }] };
  const rows = detailFacts({
    item: { sourceId: 'skillhub', author: 'Ake', version: '1.0.0', downloads: 12, category: 'dev-tools' },
    installTo: '/Users/me/.dsh/skills/dev-god',
  }, market, t);
  assert.deepEqual(rows.map((row) => row.label), [
    'market.factSource', 'market.factAuthor', 'market.factVersion',
    'market.factDownloads', 'market.factCategory', 'market.factInstallTo',
  ], '六行顺序固定');
  assert.equal(rows[0].value, 'market.source.skillhub', '来源显示成人类可读的名字');
  assert.equal(rows[4].value, '开发工具', '分类显示成名字而不是 key');
  assert.equal(rows[5].code, true, '安装路径用 code 样式');
  assert.equal(rows.every((row) => row.value !== ''), true, '没有空白单元格');

  const unknownRows = detailFacts({ item: {}, installTo: null }, { categories: [] }, t);
  for (const row of unknownRows) {
    assert.equal(row.value, 'market.factUnknown', `${row.label} 未知时显示「未知」，不是空串`);
  }
});

test('K98 客户端两 scope + 四排序：默认 skillhub，两个 scope 都有 chips，切 scope 只清分页并等计数', () => {
  assert.equal(MARKET_DEFAULT_SOURCE, 'skillhub', '默认 scope 是第一档内置源');
  assert.deepEqual(MARKET_SORTS, ['recommended', 'updated', 'downloads', 'stars'], '四档排序');
  assert.deepEqual(
    MARKET_FALLBACK_SOURCES.map((source) => [source.id, source.hasCategories]),
    [['skillhub', true], ['clawhub', true]],
    '两个 scope 都有分类表（ClawHub 不再是例外）',
  );

  const categories = [{ key: 'ai-agent', name: 'AI Agent', count: 23193 }];
  const sources = MARKET_FALLBACK_SOURCES.map((source) => ({ ...source }));
  for (const scope of ['skillhub', 'clawhub']) {
    const row = visibleCategories({ filters: { source: scope }, sources, categories, categoriesOk: true });
    assert.equal(row.visible, true, `${scope} 下 chips 行在`);
    assert.equal(row.items.length, 1, `${scope} 下拿到分类表`);
  }

  // A scope change restarts paging and keeps the cards on screen (M10): the list is only
  // replaced when the new scope's answer lands.
  const store = createStore();
  store.actions.marketPageAppended({
    pages: [{ sourceId: 'skillhub', page: { items: [item({ id: 'skillhub:ake:a' })], next: 'c2' } }],
    merged: [item({ id: 'skillhub:ake:a' })],
  });
  store.actions.marketBootReady({ source: 'skillhub', sources, categories, categoriesOk: true, total: 23193, countsOk: true });
  assert.equal(store.getSnapshot().market.bootScope, 'skillhub', '记下这份数字属于哪一档');
  store.actions.marketDetailOpen(item({ id: 'skillhub:ake:a' }));
  const beforeFilter = store.getSnapshot().market;
  store.actions.marketSetFilter({ source: 'clawhub' });
  const after = store.getSnapshot().market;
  // U13/M10：不再是「消失—骨架—重来」，重取期间旧卡直出（这是与旧断言唯一的分歧点）。
  assert.deepEqual(after.items, [item({ id: 'skillhub:ake:a' })], '切 scope 保留列表（旧卡直出）');
  assert.equal(after.items, beforeFilter.items, '同一个数组引用：卡片不重挂、不换骨架');
  assert.equal(after.listStatus, 'ready', '列表状态仍是 ready（整页骨架的判据是 loading + 空列表）');
  // 「从头再来」仍只落在分页与详情上——这三条不许被放宽掉。
  assert.deepEqual(after.cursors, {}, '切 scope 清游标');
  assert.deepEqual(after.exhausted, {}, '切 scope 清耗尽标记');
  assert.equal(after.pages, 0, '切 scope 分页归零');
  assert.equal(after.detail, null, '切 scope 关详情');
  assert.equal(after.categoriesLoading, true, '切 scope 补拉计数（面板据此换一份 chips 数字）');
  assert.equal(after.bootScope, 'skillhub', '新数字还没到，bootScope 仍是旧的（面板据此补一次 bootstrap）');
  store.actions.marketBootReady({ source: 'clawhub', sources, categories, categoriesOk: true, total: 13048, countsOk: true });
  assert.equal(store.getSnapshot().market.bootScope, 'clawhub', '新 scope 的数字到了就换 bootScope');
  assert.equal(store.getSnapshot().market.categoriesLoading, false, '计数到位后停下');
  assert.equal(store.getSnapshot().market.total, 13048, 'total 也跟着换');
});

test('K98 去 all 档后的空态语义与换 scope 的过渡：空列表恒「来源为空」，卡片留在屏上', () => {
  const base = {
    listStatus: 'ready',
    items: [],
    page: { status: 'done' },
    keyword: '',
    filters: { source: 'skillhub', category: null, sort: 'recommended' },
  };
  assert.equal(emptyKindOf(base), 'source', '每一档空列表都报「这个来源没有技能」（all 档已下线）');
  assert.equal(emptyKindOf({ ...base, filters: { ...base.filters, source: 'clawhub' } }), 'source', '换一档也是一样');
  assert.equal(
    emptyKindOf({ ...base, keyword: 'nothing' }),
    'search',
    '关键词优先于来源',
  );
  assert.equal(
    emptyKindOf({ ...base, filters: { ...base.filters, category: 'dev-tools' } }),
    'category',
    '分类优先于来源',
  );
  assert.equal(emptyKindOf({ ...base, listStatus: 'loading' }), null, '还在加载就不是空态');

  // A scope change while cards are on screen: the cards stay, only the chips go to skeleton.
  const store = createStore();
  const seeded = [item({ id: 'skillhub:ake:a' }), item({ id: 'clawhub:ivangdavila:design' })];
  store.actions.marketPageAppended({ pages: [{ sourceId: 'skillhub', page: { items: seeded, next: 'c2' } }], merged: seeded });
  store.actions.marketBootReady({ source: 'skillhub', sources: MARKET_FALLBACK_SOURCES.map((s) => ({ ...s })), categories: [], categoriesOk: true, total: 224219, countsOk: true });
  store.actions.marketBootLoading();
  assert.equal(store.getSnapshot().market.boot, 'ready', '换 scope 的 bootstrap 不把整页打回骨架');
  assert.equal(store.getSnapshot().market.categoriesLoading, true, '只有 chips 进骨架');
  assert.equal(store.getSnapshot().market.items.length, 2, '卡片原地不动（M10 起切 scope 也不再清列表）');

  // A late answer for the scope the user already left is detectable: bootScope stops
  // matching filters.source, and the panel's effect re-boots on that mismatch.
  store.actions.marketSetFilter({ source: 'clawhub' });
  store.actions.marketBootReady({ source: 'skillhub', sources: [], categories: [], categoriesOk: true, total: 224219, countsOk: true });
  const stale = store.getSnapshot().market;
  assert.equal(stale.bootScope, 'skillhub', '这份数字属于 skillhub');
  assert.notEqual(stale.bootScope, stale.filters.source, '与当前 scope 不一致（面板据此再补一次 bootstrap）');
  store.actions.marketBootReady({ source: 'clawhub', sources: [], categories: [], categoriesOk: true, total: 63381, countsOk: true });
  assert.equal(store.getSnapshot().market.bootScope, 'clawhub', '正确那一档到了就对齐');
  assert.equal(store.getSnapshot().market.categoriesLoading, false, '骨架收起');
});

/* ------------- K171 · 卡片的离线认领：id 表优先，护栏挡掉同 slug 的别人 ------------- */

test('K171 claimRecordOf：同 slug 不同命名空间不再互认（claims 的护栏，与 Host 第三档同构）', () => {
  const record = {
    name: 'find-skills',
    version: '1.7.0',
    path: '/s/find-skills',
    skillFile: '/s/find-skills/SKILL.md',
    exists: true,
    owner: 'guipi888',
    publisherId: 'user_2dc8a2f8',
    ownerHandle: 'guipi888',
    identity: 'clawhub:guipi888:find-skills',
  };
  const market = {
    installed: {},
    claims: { 'clawhub:find-skills': record },
    claimsById: { 'user_2dc8a2f8:find-skills': record },
  };
  // ① 同一发布者（id 相等）⇒ claimsById 直接命中，跨 source 也认。
  const same = { sourceId: 'clawhub', owner: 'guipi888', publisherId: 'user_2dc8a2f8', slug: 'find-skills' };
  assert.equal(claimRecordOf(market, same), record, 'id:slug 命中');
  // ② 同 slug、另一个命名空间：id 与 handle 都对不上 ⇒ null（旧代码会把它也认成「已安装」）。
  const other = { sourceId: 'clawhub', owner: 'someone-else', publisherId: 'user_other', slug: 'find-skills' };
  assert.equal(claimRecordOf(market, other), null, '别人的同名词条不算已安装');
  // ③ 认领漂移：id 变了、handle 没变 ⇒ 认（就是 ClawHub 认领那一刻的形状）。
  const renamed = { sourceId: 'clawhub', owner: 'guipi888', publisherId: 'user_new', slug: 'find-skills' };
  assert.equal(claimRecordOf({ installed: {}, claims: { 'clawhub:find-skills': record }, claimsById: {} }, renamed), record,
    'id 变了但 handle 一致 ⇒ 认回');
  // ④ 老记录（id 位空）⇒ fail-open：与今天逐字等价，不因为「不知道」就否认。
  const legacy = { ...record, publisherId: '', ownerHandle: 'guipi888' };
  assert.equal(claimRecordOf({ installed: {}, claims: { 'clawhub:find-skills': legacy }, claimsById: {} }, other), legacy,
    '老记录没有 id ⇒ 不拦（fail-open）');
  // ⑤ 精确键永远优先（键公式没变的那一张）。
  const exactOnly = { installed: { 'clawhub:someone-else:find-skills': record }, claims: {}, claimsById: {} };
  assert.equal(claimRecordOf(exactOnly, other), record, '精确键命中时不再看两张表');
});

/* ------------------------------- v2.1.0 Phase 2 · 去 all / 内置源可见性（K214） */

test('K214 firstVisibleSourceId：取首个可用 id，空表回落到 fallback', () => {
  const sources = [{ id: 'clawhub' }, { id: 'src-0123456789ab' }];
  assert.equal(firstVisibleSourceId(sources), 'clawhub', '取首个 id');
  assert.equal(firstVisibleSourceId([], 'clawhub'), 'clawhub', '空表回落到 fallback');
  assert.equal(firstVisibleSourceId(null), MARKET_DEFAULT_SOURCE, 'null 用默认 fallback（skillhub）');
  assert.equal(firstVisibleSourceId([{ id: '' }, { id: 'clawhub' }]), 'clawhub', '空 id 跳过');
  assert.equal(firstVisibleSourceId([{ label: 'no id' }]), MARKET_DEFAULT_SOURCE, '没有 id 的项被跳过');
});

test('K214 sourceSelectable：只认可见描述符里出现过的 id', () => {
  const sources = [{ id: 'skillhub' }, { id: 'src-0123456789ab' }];
  assert.equal(sourceSelectable('skillhub', sources), true, '在列表里 ⇒ true');
  assert.equal(sourceSelectable('src-0123456789ab', sources), true, '自定义源同样可选');
  assert.equal(sourceSelectable('clawhub', sources), false, '被隐藏/删掉的源不可选');
  for (const [id, hint] of [['', '空串'], [null, 'null'], [undefined, 'undefined'], [42, '数字']]) {
    assert.equal(sourceSelectable(id, sources), false, `${hint} ⇒ false`);
  }
  assert.equal(sourceSelectable('skillhub', null), false, '非数组来源 ⇒ false');
});

test('K214 visibleBuiltinCount / canHideBuiltin：可见内置源数与「至少保留一个」的地板', () => {
  const both = [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }];
  const one = [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: true }];
  const none = [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: true }];
  assert.equal(visibleBuiltinCount(both), 2, '两个都可见 ⇒ 2');
  assert.equal(visibleBuiltinCount(one), 1, '一个隐藏 ⇒ 1');
  assert.equal(visibleBuiltinCount(none), 0, '全隐藏 ⇒ 0');
  assert.equal(visibleBuiltinCount(null), 0, '非数组 ⇒ 0');

  assert.equal(canHideBuiltin(both, 0, 'skillhub'), true, '两个都可见、无自定义源 ⇒ 还能隐藏一个');
  assert.equal(canHideBuiltin(one, 0, 'skillhub'), false, '只剩它一个可见 ⇒ 不可隐藏');
  assert.equal(canHideBuiltin(one, 0, 'clawhub'), true, '已经隐藏的那只 ⇒ 恒可点（显示允许）');
  assert.equal(canHideBuiltin(one, 1, 'skillhub'), true, '有自定义源兜底 ⇒ 可以隐藏最后一个内置源');
  assert.equal(canHideBuiltin(none, 1, 'skillhub'), true, '已隐藏的源永远可点');
  assert.equal(canHideBuiltin(both, -3, 'skillhub'), false, '负数自定义源不成立 ⇒ 按 0 算，不可隐藏');
});

test('K214 visibleDescriptorsOf：隐藏内置源从列表移除、显示回到固定槽、自定义源保持添加序', () => {
  const sources = [
    { id: 'skillhub', labelKey: 'market.source.skillhub', hasCategories: true, packageKind: 'files' },
    { id: 'clawhub', labelKey: 'market.source.clawhub', hasCategories: true, packageKind: 'files' },
    { id: 'src-0123456789ab', label: 'acme/skills', custom: true, hasCategories: false, packageKind: 'files' },
  ];
  assert.deepEqual(
    visibleDescriptorsOf(sources, [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }]).map((source) => source.id),
    ['skillhub', 'clawhub', 'src-0123456789ab'],
    '两个都可见：内置在前、自定义在后',
  );
  assert.deepEqual(
    visibleDescriptorsOf(sources, [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: false }]).map((source) => source.id),
    ['clawhub', 'src-0123456789ab'],
    '隐藏 skillhub：它从列表里消失',
  );
  assert.deepEqual(
    visibleDescriptorsOf(sources, [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: true }]).map((source) => source.id),
    ['src-0123456789ab'],
    '全隐藏内置源：只剩自定义源',
  );
  // Showing a built-in again puts it back in its fixed first slot.
  assert.deepEqual(
    visibleDescriptorsOf(
      visibleDescriptorsOf(sources, [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: false }]),
      [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }],
    ).map((source) => source.id),
    ['skillhub', 'clawhub', 'src-0123456789ab'],
    '再显示 skillhub ⇒ 回到第一个槽位',
  );
  assert.deepEqual(visibleDescriptorsOf(null, null).map((source) => source.id), [...MARKET_FALLBACK_SOURCES].map((source) => source.id), '没有输入 ⇒ 两个内置兜底');
});

test('K214 sourcesErrorKeyOf：五个新码与两个 JSON 复用码各有自己的文案键', () => {
  for (const [code, key] of [
    ['E_SOURCE_LAST_VISIBLE', 'market.sources.errorLastVisible'],
    ['E_SOURCE_INDEX_INVALID', 'market.sources.errorJsonIndex'],
    ['E_SOURCE_INDEX_EMPTY', 'market.sources.errorJsonArchive'],
    ['E_SOURCE_TOO_LARGE', 'market.sources.errorJsonTooLarge'],
    ['E_SOURCE_REDIRECT', 'market.sources.errorJsonRedirect'],
    ['E_SOURCE_TIMEOUT', 'market.sources.errorJsonTimeout'],
    ['E_PACKAGE_INVALID', 'market.sources.errorJsonSha'],
    ['E_SOURCE_PRIVATE_ADDRESS', 'market.sources.errorPrivate'],
    ['E_SOURCE_INPUT_INVALID', 'market.sources.errorInvalid'],
    ['E_SOURCE_DUPLICATE', 'market.sources.errorDuplicate'],
    ['E_SOURCE_LIMIT', 'market.sources.errorLimit'],
  ]) {
    assert.equal(sourcesErrorKeyOf(code), key, `${code} ⇒ ${key}`);
  }
  assert.equal(sourcesErrorKeyOf('E_WHATEVER'), 'market.sources.errorSave', '陌生态落到通用保存失败键');
  assert.equal(sourcesErrorKeyOf(null), 'market.sources.errorSave', '非字符串同样落通用键');

  // Every key the mapper can return must exist in both dictionaries.
  const zh = JSON.parse(readFileSync(join(ROOT, 'locale', 'zh.json'), 'utf8'));
  const en = JSON.parse(readFileSync(join(ROOT, 'locale', 'en.json'), 'utf8'));
  for (const code of [
    'E_SOURCE_INPUT_INVALID', 'E_SOURCE_SCHEME_FORBIDDEN', 'E_SOURCE_PRIVATE_ADDRESS', 'E_SOURCE_NOT_GIT',
    'E_SOURCE_DUPLICATE', 'E_SOURCE_LIMIT', 'E_SOURCE_UNREACHABLE', 'E_SOURCE_EMPTY', 'E_SOURCE_NOT_FOUND',
    'E_SOURCE_GONE', 'E_SOURCE_SAVE_FAILED', 'E_SOURCE_LAST_VISIBLE', 'E_SOURCE_INDEX_INVALID',
    'E_SOURCE_INDEX_EMPTY', 'E_SOURCE_TOO_LARGE', 'E_SOURCE_REDIRECT', 'E_SOURCE_TIMEOUT', 'E_PACKAGE_INVALID',
  ]) {
    const key = sourcesErrorKeyOf(code);
    assert.equal(typeof zh[key], 'string', `zh 有 ${key}`);
    assert.equal(typeof en[key], 'string', `en 有 ${key}`);
  }
});
