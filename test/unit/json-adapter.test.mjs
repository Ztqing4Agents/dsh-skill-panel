/**
 * `lib/market/sources/json-adapter.js` + `json-cache.js` + `json-fetch.js` — the JSON index
 * source engine: TTL, forced refetch, degrade, digest enforcement, redirects, size caps,
 * timeout, paging and the version list.
 *
 * Contract: docs/contracts/data-model.md (the `json-cache/<id>/index.json` snapshot, the
 * version algorithm) and docs/contracts/backend-api.md (the JSON source read/write path,
 * the redirect/size/timeout rules); case ids K205 (TTL, forced refetch, degrade), K206
 * (digest, plan/fetchFile byte identity), K207 (redirects, size, timeout), K208 (list /
 * search / detail / versions / publicUrlOf).
 *
 * The network is a route table: `getRaw(url, opts)` answers from `routes[url]` and throws
 * the way upstream does when a body exceeds `opts.maxBytes`. No local https server is
 * started; every hop is still validated by the real fetcher (https, credentials, host
 * guard).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createJsonSourceAdapter } from '../../lib/market/sources/json-adapter.js';
import { createJsonCache } from '../../lib/market/sources/json-cache.js';
import { createJsonFetcher } from '../../lib/market/sources/json-fetch.js';
import { createHostGuard } from '../../lib/market/sources/public-host.js';
import { JSON_INDEX_TTL_MS, jsonOwnerOf, jsonSourceIdOf } from '../../lib/market/sources/json-address.js';
import { marketError } from '../../lib/market/errors.js';
import { decodeCursor } from '../../lib/market/query.js';
import { tempDir } from '../helpers/tree.mjs';

/** The clock every JSON adapter test starts at. */
const START = Date.parse('2026-12-10T00:00:00.000Z');

/** The public host every lookup resolves to. */
const PUBLIC_IP = '93.184.216.34';

/** The index URL the standard fixture serves. */
const INDEX_URL = 'https://agentskills.io/.well-known/agent-skills/index.json';

/** The two skills the standard fixture lists. */
const ALPHA_MD = '---\nname: alpha\nversion: 1.2.3\ndescription: Alpha skill.\n---\n# Alpha\n\nAlpha body.\n';
const BETA_MD = '# Beta\n\nNo frontmatter at all.\n';

/**
 * One route table response.
 * @param {number} status - HTTP status.
 * @param {string|Buffer} body - the response body.
 * @param {Record<string, string>} [headers] - response headers.
 * @returns {{status: number, headers: Record<string, string>, body: Buffer}} the response.
 */
function reply(status, body, headers = {}) {
  return { status, headers, body: Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8') };
}

/**
 * Build a route-table `getRaw` and a call log.
 * @param {Record<string, Function|object>} routes - URL → response (or a function of opts).
 * @param {{log?: string[]}} [options] - call log to append to.
 * @returns {{getRaw: Function, calls: string[]}} the fake http client.
 */
function httpOf(routes, options = {}) {
  const calls = options.log ?? [];
  const getRaw = async (url, opts) => {
    calls.push(url);
    const route = routes[url];
    if (route === undefined) {
      throw Object.assign(new Error(`no route for ${url}`), { code: 'E_SOURCE_UNAVAILABLE' });
    }
    const answer = typeof route === 'function' ? await route(opts) : route;
    if (answer?.throw !== undefined) throw answer.throw;
    if (opts?.maxBytes !== undefined && answer.body.length > opts.maxBytes) {
      throw marketError('E_SOURCE_TOO_LARGE', `response exceeds ${opts.maxBytes} bytes`);
    }
    return answer;
  };
  return { getRaw, calls };
}

/**
 * Build the JSON engine (fetcher + cache + one adapter) over a route table.
 * @param {{routes: Record<string, any>, id?: string, url?: string, owner?: string,
 *   now?: () => number, lookup?: Function, root?: string}} options - fixture.
 * @returns {{adapter: object, fetcher: object, cache: object, calls: string[],
 *   lookupCalls: string[], advance: (ms: number) => void, now: () => number,
 *   handle: object}} the engine.
 */
async function engine(options) {
  const indexUrl = options.url ?? INDEX_URL;
  const id = options.id ?? jsonSourceIdOf(indexUrl);
  const owner = options.owner ?? jsonOwnerOf(indexUrl);
  let clock = START;
  const now = options.now ?? (() => clock);
  const { dir, cleanup } = options.root === undefined ? await tempDir() : { dir: options.root, cleanup: async () => {} };
  const lookupCalls = [];
  const lookup = options.lookup ?? (async (host) => {
    lookupCalls.push(host);
    return [{ address: PUBLIC_IP, family: 4 }];
  });
  const assertPublicHost = createHostGuard({ lookup });
  const { getRaw, calls } = httpOf(options.routes, { log: options.log });
  const fetcher = createJsonFetcher({ http: { getRaw }, assertPublicHost });
  const cache = createJsonCache({ root: join(dir, 'json-cache'), fetcher, now });
  const adapter = createJsonSourceAdapter({
    descriptor: { id, url: indexUrl, owner, label: owner },
    cache,
    fetcher,
    now,
  });
  return {
    adapter,
    fetcher,
    cache,
    handle: cache.forSource(id),
    calls,
    lookupCalls,
    now,
    dir,
    cleanup,
    advance: (ms) => { clock += ms; },
  };
}

/**
 * The standard fixture: an index listing alpha (with digest) and beta (no frontmatter),
 * both served from `https://agentskills.io/.well-known/agent-skills/`.
 * @param {{digest?: string, alphaMd?: string, betaMd?: string, alphaUrl?: string}} [options] -
 *   overrides.
 * @returns {Record<string, any>} the route table.
 */
function standardRoutes(options = {}) {
  const alphaBytes = Buffer.from(options.alphaMd ?? ALPHA_MD, 'utf8');
  const digest = options.digest ?? `sha256:${createHash('sha256').update(alphaBytes).digest('hex')}`;
  const alphaUrl = options.alphaUrl ?? 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md';
  const betaUrl = 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md';
  const index = {
    skills: [
      { name: 'alpha', type: 'skill-md', url: alphaUrl, description: 'Alpha skill.', digest },
      { name: 'beta', type: 'skill-md', url: betaUrl, description: 'Beta skill.' },
    ],
  };
  return {
    [INDEX_URL]: reply(200, JSON.stringify(index)),
    [alphaUrl]: reply(200, alphaBytes),
    [betaUrl]: reply(200, Buffer.from(options.betaMd ?? BETA_MD, 'utf8')),
  };
}

/**
 * Open one engine over the standard fixture; the guard is wired synchronously per call.
 * @param {Record<string, any>} routes - route table.
 * @param {{lookup?: Function, now?: () => number}} [options] - extras.
 * @returns {Promise<object>} the engine.
 */
async function standardEngine(routes, options = {}) {
  return engine({ routes, ...options });
}

test('K205 TTL 内读列表零 getRaw；过 TTL 后重拉一次索引与技能文件', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const first = await frame.adapter.list({ limit: 12 }, {});
    assert.equal(first.total, 2, '索引里两个技能');
    assert.equal(frame.calls.length > 0, true, '首次拉取有网络调用');
    const afterFirst = frame.calls.length;

    const again = await frame.adapter.list({ limit: 12 }, {});
    assert.equal(frame.calls.length, afterFirst, 'TTL 内一个 getRaw 都没有');
    assert.deepEqual(again.items.map((item) => item.slug), ['alpha', 'beta'], '同一份快照');

    frame.advance(JSON_INDEX_TTL_MS);
    await frame.adapter.list({ limit: 12 }, {});
    assert.equal(frame.calls.length > afterFirst, true, '过 TTL 会重拉');
    assert.equal(frame.calls.includes(INDEX_URL), true, '重拉了索引本身');
  } finally {
    await frame.cleanup();
  }
});

test('K205 refresh=1 与 versions 都绕开 TTL 强制重拉（即使快照新鲜）', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    await frame.adapter.list({ limit: 12 }, {});
    const fresh = frame.calls.length;

    await frame.adapter.list({ limit: 12 }, {}, { refresh: true });
    assert.equal(frame.calls.length > fresh, true, 'refresh=1 强制重拉');
    assert.equal(frame.calls.includes(INDEX_URL), true, '索引被重取');

    const afterRefresh = frame.calls.length;
    await frame.adapter.versions({ owner: 'agentskills.io', slug: 'alpha' }, {});
    assert.equal(frame.calls.length > afterRefresh, true, 'versions 强制重拉');
    assert.equal(frame.calls.slice(afterRefresh).includes(INDEX_URL), true, 'versions 也重取索引');
  } finally {
    await frame.cleanup();
  }
});

test('K205 不可达：有缓存降级返回旧快照；无缓存原码上抛；versions 绝不降级', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const first = await frame.adapter.list({ limit: 12 }, {});
    assert.equal(first.total, 2, '前置：先拿到一份好快照');

    // The remote goes away: every index fetch answers 503.
    const broken = {
      ...routes,
      [INDEX_URL]: () => ({ throw: marketError('E_SOURCE_UNAVAILABLE', 'upstream down') }),
    };
    const frameBroken = await standardEngine(broken, { root: frame.dir });
    // Reuse the same cache dir: the snapshot is still there.
    const degraded = await frameBroken.adapter.list({ limit: 12 }, {});
    assert.equal(degraded.total, 2, '有缓存 ⇒ 降级返回旧快照');
    assert.deepEqual(degraded.items.map((item) => item.slug), ['alpha', 'beta'], '旧快照条目原样');

    await frameBroken.advance(JSON_INDEX_TTL_MS + 1);
    const afterExpiry = await frameBroken.adapter.list({ limit: 12 }, {});
    assert.equal(afterExpiry.total, 2, '过 TTL 重拉失败仍有旧快照兜底');

    await frameBroken.advance(JSON_INDEX_TTL_MS + 1);
    await assert.rejects(
      frameBroken.adapter.versions({ owner: 'agentskills.io', slug: 'alpha' }, {}),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      'versions strict：不可达直接抛，不假装已是最新',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K205 无缓存且不可达：列表直接抛 E_SOURCE_UNAVAILABLE（不吞错）', async () => {
  const broken = { [INDEX_URL]: () => ({ throw: marketError('E_SOURCE_UNAVAILABLE', 'upstream down') }) };
  const frame = await standardEngine(broken);
  try {
    await assert.rejects(
      frame.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      '没有缓存时上抛原码',
    );
    await assert.rejects(
      frame.adapter.detail({ owner: 'agentskills.io', slug: 'alpha' }, {}),
      (error) => error?.code === 'E_SOURCE_UNAVAILABLE',
      'detail 同样上抛',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K206 digest 一致：plan 与 fetchFile 成功且字节逐字相同；plan 的 size/sha256 对得上', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    await frame.adapter.list({ limit: 12 }, {});
    const plan = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha' }, {}, { update: false });
    assert.equal(plan.sourceId, jsonSourceIdOf(INDEX_URL), 'sourceId 是源 id');
    assert.equal(plan.owner, 'agentskills.io', 'owner 是域名 ownerHandle');
    assert.equal(plan.publisherId, '', 'publisherId 恒空');
    assert.equal(plan.packageKind, 'files', '包形态 files');
    assert.equal(plan.meta, null, 'JSON 源没有 _meta.json');
    assert.match(plan.version, /^1\.2\.3\+[0-9a-f]{8}$/, '版本是 <v>+<8hex>');
    assert.deepEqual(plan.files.map((file) => file.path), ['SKILL.md'], '清单只有 SKILL.md');

    const file = plan.files[0];
    const fetched = await frame.adapter.fetchFile(plan, 'SKILL.md', {});
    assert.equal(fetched.length, file.size, 'plan 的 size 就是 fetchFile 字节数');
    assert.equal(
      createHash('sha256').update(fetched).digest('hex'),
      file.sha256,
      'plan 的 sha256 就是 fetchFile 字节的哈希',
    );
    assert.equal(fetched.toString('utf8'), ALPHA_MD, '有 frontmatter 的文件原样返回');
  } finally {
    await frame.cleanup();
  }
});

test('K206 digest 不一致：plan 与 fetchFile 都抛 E_PACKAGE_INVALID {path, digestMismatch:true}', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    // A good index first: the snapshot caches the declared digest, so a later fetch can be
    // exercised against the same cache.
    const alphaUrl = 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md';
    await frame.adapter.list({ limit: 12 }, {});
    const plan = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha' }, {}, { update: false });
    assert.equal((await frame.adapter.fetchFile(plan, 'SKILL.md', {})).toString('utf8'), ALPHA_MD, '前置：digest 一致时成功');

    // Tamper with the served bytes: fetchFile re-verifies the digest and refuses.
    const tampered = Buffer.from(ALPHA_MD.replace('1.2.3', '9.9.9'), 'utf8');
    routes[alphaUrl] = reply(200, tampered);
    const fetchError = await frame.adapter.fetchFile(plan, 'SKILL.md', {}).catch((error) => error);
    assert.equal(fetchError?.code, 'E_PACKAGE_INVALID', 'fetchFile 也抛 E_PACKAGE_INVALID');
    assert.deepEqual(fetchError.detail, { path: 'SKILL.md', digestMismatch: true }, 'detail 带 path 与 digestMismatch');

    const planError = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha' }, {}, { update: false })
      .catch((error) => error);
    assert.equal(planError?.code, 'E_PACKAGE_INVALID', 'plan 也抛 E_PACKAGE_INVALID');
    assert.deepEqual(planError.detail, { path: 'SKILL.md', digestMismatch: true }, 'plan 的 detail 同形');
  } finally {
    await frame.cleanup();
  }
});

test('K206 无 frontmatter 的 SKILL.md：合成字节就是 fetchFile 的字节，size/sha256 用最终字节', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    await frame.adapter.list({ limit: 12 }, {});
    const plan = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'beta' }, {}, { update: false });
    assert.match(plan.version, /^sha-[0-9a-f]{8}$/, '没有 version 的条目 ⇒ sha-<8hex>');
    const fetched = await frame.adapter.fetchFile(plan, 'SKILL.md', {});
    assert.equal(fetched.toString('utf8').startsWith('---\nname: beta\ndescription: "Beta skill."\n---\n'), true, '合成前缀');
    assert.equal(fetched.toString('utf8').endsWith(BETA_MD), true, '正文逐字保留');
    assert.equal(plan.files[0].size, fetched.length, 'size 是合成后的字节数');
    assert.equal(
      plan.files[0].sha256,
      createHash('sha256').update(fetched).digest('hex'),
      'sha256 也是合成后的字节',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K206 fetchFile 只认清单上的路径；旧版本请求在 update:true 时被拒、install 档忽略', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    await frame.adapter.list({ limit: 12 }, {});
    const plan = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha' }, {}, { update: false });
    for (const path of ['notes.md', '../alpha/SKILL.md', '', 'other/SKILL.md']) {
      await assert.rejects(
        frame.adapter.fetchFile(plan, path, {}),
        (error) => error?.code === 'E_PACKAGE_INVALID',
        `${JSON.stringify(path)} 不在清单里 ⇒ E_PACKAGE_INVALID`,
      );
    }
    const relaxed = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha', version: '9.9.9' }, {}, { update: false });
    assert.equal(relaxed.version, plan.version, 'install 档忽略请求版本，仍按缓存最新版');
    await assert.rejects(
      frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha', version: '9.9.9' }, {}, { update: true }),
      (error) => error?.code === 'E_PACKAGE_INVALID',
      'update:true 时版本不符 ⇒ E_PACKAGE_INVALID',
    );
    const strictSame = await frame.adapter.plan({ owner: 'agentskills.io', slug: 'alpha', version: plan.version }, {}, { update: true });
    assert.equal(strictSame.version, plan.version, 'update:true 且版本一致时放行');
  } finally {
    await frame.cleanup();
  }
});

test('K207 重定向：3 跳成功；第 4 跳 ⇒ E_SOURCE_REDIRECT；跳 http / 私网 / 凭据 / 无 location 都拒', async () => {
  const betaUrl = 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md';
  // Absolute URL: the final redirect target is not under the index's directory.
  const indexBody = JSON.stringify({
    skills: [{ name: 'beta', type: 'skill-md', url: betaUrl, description: 'Beta skill.' }],
  });
  const tail = { [betaUrl]: reply(200, BETA_MD) };
  /** An index fetch that answers after `redirects` hops. */
  const chain = (redirects) => {
    let current = INDEX_URL;
    const routes = {};
    for (let index = 0; index < redirects; index += 1) {
      const next = `https://agentskills.io/hop-${index + 1}/index.json`;
      routes[current] = reply(302, '', { location: next });
      current = next;
    }
    routes[current] = reply(200, indexBody);
    return { ...routes, ...tail };
  };

  const three = await standardEngine(chain(3));
  try {
    const page = await three.adapter.list({ limit: 12 }, {});
    assert.deepEqual(page.items.map((item) => item.slug), ['beta'], '3 跳后取到索引并解析');
    assert.equal(three.calls.filter((url) => url.includes('/hop-')).length, 3, '恰好跟了 3 跳');
  } finally {
    await three.cleanup();
  }

  const four = await standardEngine(chain(4));
  try {
    await assert.rejects(
      four.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_REDIRECT',
      '4 跳超过上限 ⇒ E_SOURCE_REDIRECT',
    );
    assert.equal(four.calls.filter((url) => url.includes('/hop-')).length, 3, '只跟到第 3 跳就停手');
  } finally {
    await four.cleanup();
  }

  for (const [location, hint] of [
    ['http://agentskills.io/hop/index.json', '跳向 http'],
    ['https://127.0.0.1/hop/index.json', '跳向回环地址'],
    ['https://10.1.2.3/hop/index.json', '跳向私网地址'],
    ['https://user@agentskills.io/hop/index.json', '跳向带凭据的地址'],
  ]) {
    const frame = await standardEngine({ [INDEX_URL]: reply(302, '', { location }) });
    try {
      await assert.rejects(
        frame.adapter.list({ limit: 12 }, {}),
        (error) => error?.code === 'E_SOURCE_REDIRECT',
        `${hint} ⇒ E_SOURCE_REDIRECT`,
      );
    } finally {
      await frame.cleanup();
    }
  }
  // A redirect without a location is refused too.
  const noLocation = await standardEngine({ [INDEX_URL]: reply(302, '') });
  try {
    await assert.rejects(
      noLocation.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_REDIRECT',
      '302 没有 location ⇒ E_SOURCE_REDIRECT',
    );
  } finally {
    await noLocation.cleanup();
  }
});

test('K207 文件级重定向同样受控：fetchFile 3 跳成功、4 跳 E_SOURCE_REDIRECT', async () => {
  const base = {
    [INDEX_URL]: reply(200, JSON.stringify({
      skills: [{ name: 'beta', type: 'skill-md', url: './beta/SKILL.md', description: 'Beta skill.' }],
    })),
    'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md': reply(200, BETA_MD),
  };
  const frame = await standardEngine(base);
  try {
    await frame.adapter.list({ limit: 12 }, {});

    // 3 hops on the file fetch succeed.
    const hops3 = {};
    let current = 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md';
    for (let index = 0; index < 3; index += 1) {
      const next = `https://agentskills.io/file-hop-${index + 1}/SKILL.md`;
      hops3[current] = reply(302, '', { location: next });
      current = next;
    }
    hops3[current] = reply(200, BETA_MD);
    const okFrame = await standardEngine({ ...base, ...hops3 }, { root: frame.dir });
    try {
      const bytes = await okFrame.fetcher.fetchFile('https://agentskills.io/.well-known/agent-skills/beta/SKILL.md', {});
      assert.equal(bytes.toString('utf8'), BETA_MD, '文件 3 跳后拿到正文');
    } finally {
      await okFrame.cleanup();
    }

    // 4 hops exceed the limit.
    const hops4 = {};
    current = 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md';
    for (let index = 0; index < 4; index += 1) {
      const next = `https://agentskills.io/file-hop-${index + 1}/SKILL.md`;
      hops4[current] = reply(302, '', { location: next });
      current = next;
    }
    hops4[current] = reply(200, BETA_MD);
    const badFrame = await standardEngine({ ...base, ...hops4 }, { root: frame.dir });
    try {
      await assert.rejects(
        badFrame.fetcher.fetchFile('https://agentskills.io/.well-known/agent-skills/beta/SKILL.md', {}),
        (error) => error?.code === 'E_SOURCE_REDIRECT',
        '文件 4 跳 ⇒ E_SOURCE_REDIRECT',
      );
    } finally {
      await badFrame.cleanup();
    }
  } finally {
    await frame.cleanup();
  }
});

test('K207 每跳都过主机校验（含 DNS 私网）与大小上限：索引 >1MB、文件 >5MB ⇒ E_SOURCE_TOO_LARGE', async () => {
  const big = 'x'.repeat(1024 * 1024 + 10);
  const hugeFile = Buffer.alloc(5 * 1024 * 1024 + 10, 0x61);
  const routes = {
    [INDEX_URL]: reply(200, big),
  };
  const frame = await standardEngine(routes);
  try {
    await assert.rejects(
      frame.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_TOO_LARGE',
      '索引超过 1MB ⇒ E_SOURCE_TOO_LARGE',
    );
  } finally {
    await frame.cleanup();
  }

  const fileRoutes = {
    [INDEX_URL]: reply(200, JSON.stringify({
      skills: [{ name: 'beta', type: 'skill-md', url: './beta/SKILL.md', description: 'x' }],
    })),
    'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md': reply(200, hugeFile),
  };
  const fileFrame = await standardEngine(fileRoutes);
  try {
    await assert.rejects(
      fileFrame.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_TOO_LARGE',
      '单个技能文件超 5MB ⇒ 整次刷新报 E_SOURCE_TOO_LARGE（所有技能都被剔除）',
    );
  } finally {
    await fileFrame.cleanup();
  }
});

test('K207 超时：getRaw 抛 E_SOURCE_TIMEOUT 时原码透出', async () => {
  const routes = {
    [INDEX_URL]: () => ({ throw: marketError('E_SOURCE_TIMEOUT', 'upstream timed out') }),
  };
  const frame = await standardEngine(routes);
  try {
    await assert.rejects(
      frame.adapter.list({ limit: 12 }, {}),
      (error) => error?.code === 'E_SOURCE_TIMEOUT',
      '超时原码透出',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K207 每个请求都经 assertPublicHost：DNS 返回私网 ⇒ E_SOURCE_PRIVATE_ADDRESS，一个 getRaw 都不发', async () => {
  const routes = standardRoutes();
  const lookup = async () => [{ address: '10.0.0.5', family: 4 }];
  const frame = await standardEngine(routes, { lookup });
  try {
    const error = await frame.adapter.list({ limit: 12 }, {}).then(() => null, (caught) => caught);
    assert.equal(error?.code, 'E_SOURCE_PRIVATE_ADDRESS', '私网解析被拒');
    assert.equal(frame.calls.length, 0, '被拒后没有任何 getRaw');
  } finally {
    await frame.cleanup();
  }
});

test('K208 list 分页稳定：索引顺序、游标前进、next=null 到底；category 非空 ⇒ 空页', async () => {
  const skills = Array.from({ length: 5 }, (_, index) => ({
    name: `skill-${index}`, type: 'skill-md', url: `https://agentskills.io/.well-known/agent-skills/${index}/SKILL.md`, description: `Skill ${index}.`,
  }));
  const routes = {
    [INDEX_URL]: reply(200, JSON.stringify({ skills })),
  };
  for (let index = 0; index < 5; index += 1) {
    routes[`https://agentskills.io/.well-known/agent-skills/${index}/SKILL.md`] =
      reply(200, `---\nname: skill-${index}\ndescription: Skill ${index}.\n---\n# Body\n`);
  }
  const frame = await standardEngine(routes);
  try {
    const first = await frame.adapter.list({ limit: 2 }, {});
    assert.equal(first.total, 5, 'total 是全量匹配数');
    assert.equal(first.items.length, 2, 'limit 生效');
    assert.equal(typeof first.next, 'string', '还有下一页时给游标');
    assert.deepEqual(first.items.map((item) => item.slug), ['skill-0', 'skill-1'], '列表顺序即索引顺序');

    const second = await frame.adapter.list({ limit: 2, cursor: decodeCursor(first.next) }, {});
    assert.deepEqual(second.items.map((item) => item.slug), ['skill-2', 'skill-3'], '第二页接着排');
    assert.equal(typeof second.next, 'string', '还有第三页');

    const third = await frame.adapter.list({ limit: 2, cursor: decodeCursor(second.next) }, {});
    assert.deepEqual(third.items.map((item) => item.slug), ['skill-4'], '最后一页只剩一条');
    assert.equal(third.next, null, '末页 next 为 null');

    const row = first.items[0];
    assert.equal(row.id, `${jsonSourceIdOf(INDEX_URL)}:agentskills.io:skill-0`, 'item id 是 sourceId:owner:slug');
    assert.equal(row.sourceId, jsonSourceIdOf(INDEX_URL), 'sourceId 是源 id');
    assert.equal(row.owner, 'agentskills.io', 'owner 是域名 ownerHandle');
    assert.equal(row.slug, 'skill-0', 'slug 是条目 name');
    assert.equal(row.displayName, 'skill-0', 'displayName 是条目 name');
    assert.equal(row.summary, 'Skill 0.', '摘要来自条目 description');
    assert.equal(row.author, 'agentskills.io', 'author 是 ownerHandle');
    assert.equal(row.category, null, 'JSON 行没有分类');
    assert.equal(row.iconUrl, null, 'JSON 行没有图标');
    assert.equal(row.publisherId, '', 'publisherId 恒空');
    assert.equal(row.packageKind, 'files', '包形态 files');
    assert.match(row.version, /^1\.0\.0|^sha-[0-9a-f]{8}$/, '行带版本');

    const byCategory = await frame.adapter.list({ limit: 2, category: 'dev-tools' }, {});
    assert.deepEqual(byCategory.items, [], 'category 非空 ⇒ 空页');
    assert.equal(byCategory.total, 0, '分类过滤后 total 0');
    assert.equal(byCategory.next, null, '空页没有下一页');
  } finally {
    await frame.cleanup();
  }
});

test('K208 search：关键词匹配 name/description（大小写不敏感）；空关键词 ⇒ E_BAD_QUERY', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const byName = await frame.adapter.search({ keyword: 'ALPHA', limit: 12 }, {});
    assert.deepEqual(byName.items.map((item) => item.slug), ['alpha'], '关键词命中 name（大小写不敏感）');
    const byDescription = await frame.adapter.search({ keyword: 'beta skill', limit: 12 }, {});
    assert.deepEqual(byDescription.items.map((item) => item.slug), ['beta'], '关键词命中 description');
    const none = await frame.adapter.search({ keyword: 'zzz-nothing', limit: 12 }, {});
    assert.deepEqual(none.items, [], '无命中是空页而不是错误');
    assert.equal(none.total, 0, 'total 0');

    await assert.rejects(
      frame.adapter.search({ keyword: '   ' }, {}),
      (error) => error?.code === 'E_BAD_QUERY',
      '空关键词不是一次搜索',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K208 detail：item 是行形状、overview 来自 SKILL.md、files 只列清单（size 为 null 或实数）', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const detail = await frame.adapter.detail({ owner: 'agentskills.io', slug: 'alpha' }, {});
    assert.equal(detail.item.slug, 'alpha', 'item 是行形状');
    assert.equal(detail.item.sourceId, jsonSourceIdOf(INDEX_URL), 'item 带 sourceId');
    assert.equal(detail.declaredName, 'alpha', 'declaredName');
    assert.equal(detail.nameValid, true, 'nameValid');
    assert.match(detail.overview, /Alpha/, 'overview 来自 SKILL.md');
    assert.deepEqual(detail.files, [{ path: 'SKILL.md', size: Buffer.byteLength(ALPHA_MD, 'utf8') }], 'files 只有 SKILL.md 且带真实长度');
    assert.equal(detail.filesComplete, true, 'filesComplete');

    const beta = await frame.adapter.detail({ owner: 'agentskills.io', slug: 'beta' }, {});
    assert.equal(beta.declaredName, 'beta', '无 frontmatter 的条目按索引名合成');
    assert.equal(beta.nameValid, true, '合成后 nameValid');

    await assert.rejects(
      frame.adapter.detail({ owner: 'agentskills.io', slug: 'missing' }, {}),
      (error) => error?.code === 'E_NOT_FOUND',
      '索引里没有的技能 ⇒ E_NOT_FOUND',
    );
    await assert.rejects(
      frame.adapter.detail({ owner: 'other.example', slug: 'alpha' }, {}),
      (error) => error?.code === 'E_NOT_FOUND',
      'owner 与本源不符 ⇒ E_NOT_FOUND',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K208 versions：每次强制重拉，返回单版本 {namespace, latest, versions, total:1}', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const versions = await frame.adapter.versions({ owner: 'agentskills.io', slug: 'alpha' }, {});
    assert.equal(versions.namespace, 'agentskills.io', 'namespace 是 ownerHandle');
    assert.equal(versions.resolvedOwner, 'agentskills.io', 'resolvedOwner 同 owner');
    assert.equal(versions.total, 1, 'JSON 源只有一个版本');
    assert.equal(versions.publisherId, '', 'publisherId 恒空');
    assert.deepEqual(versions.versions, [{ version: versions.latest, publishedAt: null }], '版本行只有 version');
    assert.match(versions.latest, /^1\.2\.3\+[0-9a-f]{8}$/, 'latest 是 <v>+<8hex>');
    await assert.rejects(
      frame.adapter.versions({ owner: 'agentskills.io', slug: 'missing' }, {}),
      (error) => error?.code === 'E_NOT_FOUND',
      '不存在的技能 ⇒ E_NOT_FOUND',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K208 版本随内容变化：改 alpha 不影响 beta；digest 变则 8hex 变', async () => {
  const routeOf = (md, digest) => standardRoutes({ alphaMd: md, digest });
  const frame = await standardEngine(routeOf(ALPHA_MD, undefined));
  try {
    const before = await frame.adapter.versions({ owner: 'agentskills.io', slug: 'alpha' }, {});
    const betaBefore = await frame.adapter.versions({ owner: 'agentskills.io', slug: 'beta' }, {});
    assert.match(before.latest, /^1\.2\.3\+[0-9a-f]{8}$/, '前置：SemVer 版本');

    // Only alpha changes (v1.2.3 → v1.3.0).
    const changed = routeOf(ALPHA_MD.replace('1.2.3', '1.3.0'), undefined);
    // Re-point the shared route table by rebuilding the engine over the same cache dir.
    const next = await standardEngine(changed, { root: frame.dir });
    try {
      const after = await next.adapter.versions({ owner: 'agentskills.io', slug: 'alpha' }, {});
      const betaAfter = await next.adapter.versions({ owner: 'agentskills.io', slug: 'beta' }, {});
      assert.notEqual(after.latest, before.latest, '改过的 alpha 版本变了');
      assert.match(after.latest, /^1\.3\.0\+[0-9a-f]{8}$/, '新版本用新内容哈希');
      assert.equal(betaAfter.latest, betaBefore.latest, '没改的 beta 版本不变');
    } finally {
      await next.cleanup();
    }
  } finally {
    await frame.cleanup();
  }
});

test('K208 publicUrlOf：有缓存给 SKILL.md 绝对 URL；无缓存 / 陌生身份 / 缺 slug ⇒ null', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    const before = await frame.adapter.publicUrlOf({ ownerHandle: 'agentskills.io', slug: 'alpha' });
    assert.equal(before, null, '没有缓存 ⇒ null');

    await frame.adapter.list({ limit: 12 }, {});
    const url = await frame.adapter.publicUrlOf({ ownerHandle: 'agentskills.io', slug: 'alpha' });
    assert.equal(url, 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md', '有缓存 ⇒ SKILL.md 绝对 URL');
    assert.equal(
      await frame.adapter.publicUrlOf({ ownerHandle: 'other.example', slug: 'alpha' }),
      null,
      'ownerHandle 与本源不符 ⇒ null',
    );
    assert.equal(await frame.adapter.publicUrlOf({ ownerHandle: 'agentskills.io', slug: '' }), null, '缺 slug ⇒ null');
    assert.equal(await frame.adapter.publicUrlOf(null), null, 'null 身份 ⇒ null');
    // A slug that is not in the snapshot falls back to the index URL.
    assert.equal(
      await frame.adapter.publicUrlOf({ ownerHandle: 'agentskills.io', slug: 'gone' }),
      INDEX_URL,
      '索引里已没有该技能 ⇒ 回落索引 URL',
    );
  } finally {
    await frame.cleanup();
  }
});

test('K205 缓存文件落盘：json-cache/<id>/index.json 含 schemaVersion / indexUrl / fetchedAt / skills', async () => {
  const routes = standardRoutes();
  const frame = await standardEngine(routes);
  try {
    await frame.adapter.list({ limit: 12 }, {});
    const id = jsonSourceIdOf(INDEX_URL);
    const onDisk = JSON.parse(await readFile(join(frame.dir, 'json-cache', id, 'index.json'), 'utf8'));
    assert.equal(onDisk.schemaVersion, 1, 'schemaVersion 1');
    assert.equal(onDisk.indexUrl, INDEX_URL, 'indexUrl 落盘');
    assert.equal(onDisk.fetchedAt, START, 'fetchedAt 用注入时钟');
    assert.deepEqual(onDisk.skills.map((skill) => skill.name), ['alpha', 'beta'], '技能按索引顺序');
    assert.match(onDisk.skills[0].version, /^1\.2\.3\+[0-9a-f]{8}$/, '版本随快照落盘');
    assert.equal(typeof onDisk.skills[0].overview, 'string', 'overview 预计算进快照');
  } finally {
    await frame.cleanup();
  }
});
