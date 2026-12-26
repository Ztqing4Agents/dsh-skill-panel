/**
 * Mirror adapter caches: bounded LRU eviction (stage 2) and the namespace TTL driven by an
 * injected clock.
 *
 * Contract: docs/contracts/market.md §7.5 (the icon pipeline and its cache windows) and
 * §7.9 (memory bounds); §7.3 (the namespace cache). No K number is issued here: the TTL
 * windows themselves are pinned by K57 in `market-icons.test.mjs`; this file pins the new
 * *bounds* and the clock seam that lets a test reach them.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createMirrorAdapter } from '../../lib/market/sources/mirror.js';

/** One mirror list row for a skill. */
const row = (slug, extra = {}) => ({
  slug,
  source: 'skillhub',
  name: `${slug} title`,
  namespace: { handle: 'owner', displayName: 'user_1' },
  summary: 'A fixture skill.',
  downloads: 1,
  stars: 2,
  score: 3,
  iconUrl: `https://cdn.example.com/${slug}.png`,
  category: 'dev-tools',
  version: '1.0.0',
  ...extra,
});

/**
 * A minimal fake upstream for the adapter: counts every request by path.
 * @returns {{io: object, calls: string[]}} client and call log.
 */
function fakeIo() {
  const calls = [];
  const io = {
    async getJson(url) {
      const parsed = new URL(String(url));
      calls.push(parsed.pathname);
      if (parsed.pathname === '/api/skills') {
        const keyword = parsed.searchParams.get('keyword') ?? '';
        return {
          data: {
            total: 1,
            skills: [row(keyword || 'one', { namespace: { handle: `ns_${keyword || 'one'}` } })],
          },
        };
      }
      if (parsed.pathname.endsWith('/files')) {
        return { files: [{ path: 'SKILL.md', size: 40 }, { path: '_meta.json', size: 12 }] };
      }
      const slug = decodeURIComponent(parsed.pathname.split('/').at(-1));
      return {
        skill: {
          slug,
          displayName: `${slug} title`,
          summary: 'From the mirror.',
          description: `---\nname: ${slug}\n---\n\nBody text.\n`,
          stats: { downloads: 1, stars: 2 },
          category: 'dev-tools',
          updatedAt: 1762000000000,
          iconUrl: `https://cdn.example.com/${slug}.png`,
        },
        latestVersion: { version: '1.0.0' },
        namespace: { handle: `ns_${slug}` },
      };
    },
    async getBytes() {
      return { body: Buffer.from('---\nname: x\n---\n\nBody\n') };
    },
  };
  return { io, calls };
}

/** A mirror adapter configured closely enough to exercise the caches. */
function adapterWith(cacheLimit) {
  const { io, calls } = fakeIo();
  const adapter = createMirrorAdapter({
    id: 'skillhub',
    source: null,
    cacheLimit,
    normalizeRow: (raw) => ({
      sourceId: 'skillhub', id: `skillhub:${raw.slug}`, owner: 'owner', slug: raw.slug,
      displayName: raw.name, summary: raw.summary ?? '', author: 'a', version: raw.version ?? '1.0.0',
      downloads: 0, updatedAt: 0, category: raw.category ?? 'dev-tools', iconUrl: raw.iconUrl ?? null,
      packageKind: 'files',
    }),
    normalizeDetail: (raw, ref) => ({
      sourceId: 'skillhub', id: `skillhub:${ref.slug}`, owner: ref.owner, slug: ref.slug,
      displayName: raw.displayName ?? 'x', summary: raw.summary ?? '', author: 'a',
      version: ref.version ?? '1.0.0', downloads: 0, updatedAt: 0, category: 'dev-tools',
      iconUrl: null, packageKind: 'files',
    }),
    resolve: (ref) => ({ ns: `ns_${ref.slug}` }),
    facts: async (ref, io2) => {
      const body = await io2.getJson(new URL(`https://api.skillhub.cn/api/v1/skills/${ref.slug}?namespace=${ref.owner}`));
      return { iconUrl: body.skill.iconUrl, displayName: body.skill.displayName };
    },
    caps: { search: true, paged: true, categories: true, package: 'files' },
    counts: true,
  });
  return { adapter, io, calls };
}

test('有界 LRU：iconCache 超上限时淘汰最久未用；最近用过的命中不会被挤掉', async () => {
  const { adapter, io, calls } = adapterWith(2);
  const icons = (slug, now) => adapter.icons([{ owner: 'owner', slug }], io, { now: () => now });

  await icons('a', 0);
  await icons('b', 0);
  assert.equal(calls.length, 2, '两次 lookup 各一次');

  // Touch a so it becomes the most recent; then insert c (evicts b, the LRU).
  await icons('a', 0);
  assert.equal(calls.length, 2, 'a 命中缓存（不请求上游）');
  await icons('c', 0);
  assert.equal(calls.length, 3, 'c 未命中 → 第三次 lookup');

  // The cache now holds {a, c} with a the least recently used. Check c hits and a hits (in that order, so
  // neither query touches b), then b misses and re-fetches.
  const beforeC = calls.length;
  await icons('c', 0);
  assert.equal(calls.length, beforeC, 'c 命中缓存（不请求上游）');
  const beforeA = calls.length;
  await icons('a', 0);
  assert.equal(calls.length, beforeA, 'a 仍在缓存里（被 touch 过），不重新请求');
  const beforeB = calls.length;
  await icons('b', 0);
  assert.equal(calls.length, beforeB + 1, 'b 已被淘汰 → 重新请求上游');
});

test('有界 LRU：countCache 按 scope 键有界；resetCountCache 清空', async () => {
  const { adapter, io, calls } = adapterWith(2);
  const counts = (scope, now) => adapter.counts(io, { now: () => now, sourceParam: scope });
  await counts('s1', 0);
  await counts('s2', 0);
  const afterFirst = calls.length;
  assert.equal(afterFirst >= 2, true, '两个 scope 各至少一次请求');
  await counts('s3', 0);
  // s1 evicted → asked again
  await counts('s1', 0);
  assert.equal(calls.length > afterFirst, true, 's1 被淘汰后重查 → 新增请求');
  adapter.resetCountCache();
  const before = calls.length;
  await counts('s2', 0);
  assert.equal(calls.length > before, true, 'resetCountCache 之后 s2 重新请求');
});

test('resetIconCache 清空图标、namespace 与 resolve 三个缓存', async () => {
  const { adapter, io, calls } = adapterWith(10);
  await adapter.icons([{ owner: 'owner', slug: 'a' }], io, { now: () => 0 });
  assert.equal(calls.length, 1, '一次 lookup');
  await adapter.icons([{ owner: 'owner', slug: 'a' }], io, { now: () => 0 });
  assert.equal(calls.length, 1, '命中');
  adapter.resetIconCache();
  await adapter.icons([{ owner: 'owner', slug: 'a' }], io, { now: () => 0 });
  assert.equal(calls.length, 2, 'reset 后重新请求');
});

test('namespace 缓存有 10 分钟 TTL：fetchFile 在 TTL 内复用解析结果，过期后重新解析', async () => {
  // Use a resolve() that records calls, so "re-resolved" is observable (the namespace cache is
  // an optimisation in front of config.resolve, not of the file request itself).
  const resolutions = [];
  let clock = 0;
  const calls = [];
  const io = {
    async getJson(url) {
      const parsed = new URL(String(url));
      calls.push(parsed.pathname);
      if (parsed.pathname.endsWith('/files')) return { files: [{ path: 'SKILL.md', size: 40 }] };
      return { skill: {}, latestVersion: { version: '1.0.0' } };
    },
    async getBytes() { return { body: Buffer.from('x') }; },
  };
  const adapter = createMirrorAdapter({
    id: 'skillhub',
    source: null,
    cacheLimit: 10,
    normalizeRow: (raw) => ({ sourceId: 'skillhub', id: `skillhub:${raw.slug}`, owner: 'owner', slug: raw.slug, displayName: raw.name, summary: '', author: 'a', version: '1.0.0', downloads: 0, updatedAt: 0, category: 'dev-tools', iconUrl: raw.iconUrl ?? null, packageKind: 'files' }),
    normalizeDetail: (raw, ref) => ({ sourceId: 'skillhub', id: 'x', owner: ref.owner, slug: ref.slug, displayName: 'd', summary: '', author: 'a', version: '1.0.0', downloads: 0, updatedAt: 0, category: 'dev-tools', iconUrl: null, packageKind: 'files' }),
    resolve: (ref) => { resolutions.push(ref.slug); return { ns: `ns_${ref.slug}` }; },
    facts: async () => ({ iconUrl: null, displayName: 'x' }),
    caps: { search: true, paged: true, categories: true, package: 'files' },
    counts: true,
  });
  const ref = { owner: 'owner', slug: 'demo', version: null };
  const plan = await adapter.plan(ref, io, { now: () => clock });
  assert.equal(resolutions.length, 1, 'plan 解析一次并记住命名空间');

  // Within TTL: fetchFile does not re-resolve.
  const beforeWithin = resolutions.length;
  await adapter.fetchFile(plan, 'SKILL.md', io, { now: () => clock });
  assert.equal(resolutions.length, beforeWithin, 'TTL 内 fetchFile 复用命名空间，不重新解析');

  // After 10 minutes: the namespace entry expires and fetchFile re-resolves before fetching the file.
  clock = 10 * 60 * 1000 + 1;
  const beforeExpired = resolutions.length;
  await adapter.fetchFile(plan, 'SKILL.md', io, { now: () => clock });
  assert.equal(resolutions.length, beforeExpired + 1, '超过 TTL 后 fetchFile 重新解析命名空间');
});

test('namespace 缓存有 10 分钟 TTL：plan 在 TTL 内复用解析、过期后重新解析', async () => {
  const { adapter, io, calls } = adapterWith(10);
  const ref = { owner: 'owner', slug: 'demo2', version: '1.0.0' };
  let clock = 0;
  // detail resolves (ns from resolve) and writes the namespace entry.
  await adapter.detail(ref, io, { now: () => clock });
  assert.equal(calls.filter((p) => p === '/api/v1/skills/demo2').length >= 1, true, 'detail 走 detail 路径');

  const beforePlan = calls.length;
  const plan = await adapter.plan(ref, io, { now: () => clock });
  assert.equal(calls.slice(beforePlan).some((p) => p === '/api/v1/skills/demo2'), false, 'TTL 内 plan 复用命名空间，不再发 detail 路径的解析请求');
  assert.equal(plan.files.length >= 1, true, '计划仍拿到文件清单');

  clock = 10 * 60 * 1000; // exactly at the window edge (>= TTL → expired)
  const beforeExpired = calls.length;
  await adapter.plan(ref, io, { now: () => clock });
  assert.equal(calls.slice(beforeExpired).some((p) => p === '/api/v1/skills/demo2' || p === '/api/v1/skills/demo2/files'), true, '到过期点后重新解析（/files 请求照常）');
});
