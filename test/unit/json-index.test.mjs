/**
 * `lib/market/sources/json-fetch.js` (index parsing),
 * `lib/market/sources/json-adapter.js` (frontmatter synthesis, version grammar) and
 * `lib/market/sources/json-cache.js` (snapshot reuse and the multi-file content hash).
 *
 * Contract: docs/contracts/data-model.md (the v0.2.0 / v0.1.0 index shapes, the digest
 * rule, the frontmatter synthesis and the version grammar); case ids K202 (index parsing),
 * K203 (frontmatter synthesis), K204 (version grammar), K219 (unchanged digest-pinned
 * skills are reused without refetching on a TTL/forced refresh) and K220 (a multi-file
 * v0.1.0 skill hashes every file and reports the total size).
 *
 * Both RFC shapes are accepted side by side in one index when they parse; anything the
 * RFC does not define (an archive, a bad name, an unsafe path) is dropped rather than
 * failing the whole source, and a document left with zero usable entries is EMPTY.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { parseIndexDocument } from '../../lib/market/sources/json-fetch.js';
import {
  declaredVersionOf,
  ensureSkillFrontmatter,
  hash8Of,
  jsonVersionOf,
} from '../../lib/market/sources/json-adapter.js';
import { createJsonCache } from '../../lib/market/sources/json-cache.js';
import { JSON_INDEX_TTL_MS, jsonSourceIdOf } from '../../lib/market/sources/json-address.js';
import { parseFrontmatter } from '../../lib/frontmatter.js';
import { isSkillName } from '../../lib/names.js';
import { tempDir } from '../helpers/tree.mjs';

/** The v0.2.0 index URL every parsing test uses as its base. */
const IDX_V2 = 'https://agentskills.io/.well-known/agent-skills/index.json';
/** The v0.1.0 index URL every parsing test uses as its base. */
const IDX_V1 = 'https://agentskills.io/.well-known/skills/index.json';

/** Assert that one call throws a market error with the expected code. */
function assertCode(fn, code, hint) {
  assert.throws(fn, (error) => {
    assert.equal(error?.code, code, `${hint}: code ${code}（实际 ${error?.code}）`);
    return true;
  });
}

test('K202 v0.2.0：取 skill-md 条目、相对 url 解析到索引目录、description 缺省空串', () => {
  const parsed = parseIndexDocument({
    skills: [
      { name: 'alpha', type: 'skill-md', url: './alpha/skill.md', description: 'Alpha.' },
      { name: 'beta', type: 'skill-md', url: 'https://other.example/beta/SKILL.md' },
      { name: 'gamma', type: 'skill-md', url: 'gamma/skill.md', description: 42 },
    ],
  }, IDX_V2);
  assert.equal(parsed.indexUrl, IDX_V2, 'indexUrl 是规范化后的索引 URL');
  assert.deepEqual(parsed.skills.map((skill) => skill.name), ['alpha', 'beta', 'gamma'], '顺序即索引顺序');
  assert.equal(
    parsed.skills[0].url,
    'https://agentskills.io/.well-known/agent-skills/alpha/skill.md',
    '相对 url 解析到索引所在目录',
  );
  assert.equal(parsed.skills[1].url, 'https://other.example/beta/SKILL.md', '绝对 url 可跨主机（每请求仍逐跳校验）');
  assert.equal(parsed.skills[0].description, 'Alpha.', 'description 原样');
  assert.equal(parsed.skills[1].description, '', '没有 description ⇒ 空串');
  assert.equal(parsed.skills[2].description, '', '非字符串 description ⇒ 空串');
  for (const skill of parsed.skills) {
    assert.deepEqual(skill.files, ['SKILL.md'], 'v0.2.0 的 files 恒是 SKILL.md');
    assert.equal(skill.digest, null, '没声明 digest ⇒ null');
  }
});

test('K202 v0.2.0：digest 非法一律忽略；合法 digest 原样保留（小写）', () => {
  const good = `sha256:${'a'.repeat(64)}`;
  const parsed = parseIndexDocument({
    skills: [
      { name: 'good', type: 'skill-md', url: 'good/skill.md', digest: good },
      { name: 'upper', type: 'skill-md', url: 'upper/skill.md', digest: `SHA256:${'A'.repeat(64)}` },
      { name: 'short', type: 'skill-md', url: 'short/skill.md', digest: 'sha256:abc' },
      { name: 'plain', type: 'skill-md', url: 'plain/skill.md', digest: 'not-a-digest' },
      { name: 'number', type: 'skill-md', url: 'number/skill.md', digest: 12345 },
      { name: 'spaced', type: 'skill-md', url: 'spaced/skill.md', digest: `  ${good}  ` },
    ],
  }, IDX_V2);
  const byName = Object.fromEntries(parsed.skills.map((skill) => [skill.name, skill]));
  assert.equal(byName.good.digest, good, '合法 digest 采信（小写十六进制）');
  assert.equal(byName.upper.digest, null, '大写十六进制不匹配 DIGEST ⇒ 视为无 digest（不猜大小写）');
  assert.equal(byName.short.digest, null, '长度不对的 digest 被忽略');
  assert.equal(byName.plain.digest, null, '非 sha256: 形态被忽略');
  assert.equal(byName.number.digest, null, '非字符串被忽略');
  assert.equal(byName.spaced.digest, good, '两端空白被裁掉');
});

test('K202 archive / 非法 name / 非法 url 条目跳过，其余照留', () => {
  const parsed = parseIndexDocument({
    skills: [
      { name: 'good', type: 'skill-md', url: 'good/skill.md' },
      { name: 'archive-skill', type: 'archive', url: 'https://agentskills.io/a.zip' },
      { name: 'Bad Name', type: 'skill-md', url: 'x/skill.md' },
      { name: 'UPPER', type: 'skill-md', url: 'x/skill.md' },
      { name: 'emptyname', type: 'skill-md', url: '' },
      { name: 'dashurl', type: 'skill-md', url: '-relative/skill.md' },
      { name: 'httpurl', type: 'skill-md', url: 'http://agentskills.io/x/skill.md' },
      { name: 'privateurl', type: 'skill-md', url: 'https://127.0.0.1/x/skill.md' },
      { name: 'credsurl', type: 'skill-md', url: 'https://user@agentskills.io/x/skill.md' },
      { name: 'nofiles', description: 'no files and no url' },
      { name: 'badfiles', files: ['README.md'] },
      { name: 'emptyfiles', files: [] },
      'not an object',
      null,
    ],
  }, IDX_V2);
  assert.deepEqual(parsed.skills.map((skill) => skill.name), ['good'], '只留合法的那一条');
  assert.equal(isSkillName('Bad Name'), false, '前置：大写 + 空格不是合法技能名');
});

test('K202 v0.1.0：files 含 SKILL.md 才收；路径解析到 基地址+name/；越界丢弃', () => {
  const parsed = parseIndexDocument({
    skills: [
      { name: 'alpha', files: ['SKILL.md', 'references/guide.md'], description: 'Alpha.' },
      { name: 'beta', files: ['SKILL.md'] },
      { name: 'noentry', files: ['references/guide.md'] },
      { name: 'escape', files: ['SKILL.md', '../other/x.md'] },
      { name: 'absolute', files: ['SKILL.md', '/etc/passwd'] },
      { name: 'dupfile', files: ['SKILL.md', 'SKILL.md'] },
      { name: 'backslash', files: ['SKILL.md', '..\\x'] },
    ],
  }, IDX_V1);
  assert.deepEqual(parsed.skills.map((skill) => skill.name), ['alpha', 'beta'], '越界 / 无 SKILL.md / 重复路径都丢弃');
  const [alpha, beta] = parsed.skills;
  assert.deepEqual(alpha.files, ['SKILL.md', 'references/guide.md'], 'files 原样保留');
  assert.equal(
    alpha.url,
    'https://agentskills.io/.well-known/skills/alpha/SKILL.md',
    'SKILL.md 解析到 基地址 + <name>/SKILL.md',
  );
  assert.equal(beta.url, 'https://agentskills.io/.well-known/skills/beta/SKILL.md', '基地址保留索引目录');
  assert.equal(alpha.digest, null, 'v0.1.0 没有 digest');
  assert.equal(alpha.description, 'Alpha.', 'v0.1.0 的 description 照收');
  assert.deepEqual(
    parseIndexDocument({ skills: [{ name: 'gamma', files: ['docs/a.md', 'SKILL.md'] }] }, IDX_V1).skills[0].files,
    ['docs/a.md', 'SKILL.md'],
    'files 顺序原样（SKILL.md 不必第一个）',
  );
});

test('K202 同 name 重复保首条；条目非对象 / 数组顶层 / 缺 skills 都是 INVALID', () => {
  const dup = parseIndexDocument({
    skills: [
      { name: 'alpha', type: 'skill-md', url: 'first/skill.md', description: 'First.' },
      { name: 'alpha', type: 'skill-md', url: 'second/skill.md', description: 'Second.' },
    ],
  }, IDX_V2);
  assert.equal(dup.skills.length, 1, '同名只留一条');
  assert.equal(dup.skills[0].description, 'First.', '留首条');
  assert.match(dup.skills[0].url, /first\/skill\.md$/, '首条的 url 胜出');

  for (const [doc, hint] of [
    [{}, '缺 skills'],
    [{ skills: 'nope' }, 'skills 不是数组'],
    [null, 'null 文档'],
    ['just a string', '字符串文档'],
    [42, '数字文档'],
    [[], '数组顶层'],
  ]) {
    assertCode(() => parseIndexDocument(doc, IDX_V2), 'E_SOURCE_INDEX_INVALID', hint);
  }
  assertCode(() => parseIndexDocument('{not json', IDX_V2), 'E_SOURCE_INDEX_INVALID', '坏 JSON 字符串');
  const jsonString = JSON.stringify({ skills: [{ name: 'alpha', type: 'skill-md', url: 'a/skill.md' }] });
  assert.equal(parseIndexDocument(jsonString, IDX_V2).skills.length, 1, '合法 JSON 字符串也被接受');
});

test('K202 上限：超过 200 个条目 ⇒ E_SOURCE_TOO_LARGE；过滤后 0 条 ⇒ E_SOURCE_INDEX_EMPTY', () => {
  const many = Array.from({ length: 201 }, (_, index) => ({
    name: `skill-${index}`, type: 'skill-md', url: `skill-${index}/skill.md`,
  }));
  assertCode(() => parseIndexDocument({ skills: many }, IDX_V2), 'E_SOURCE_TOO_LARGE', '201 条超上限');
  assert.equal(parseIndexDocument({ skills: many.slice(0, 200) }, IDX_V2).skills.length, 200, '200 条刚好合法');

  assertCode(() => parseIndexDocument({ skills: [] }, IDX_V2), 'E_SOURCE_INDEX_EMPTY', '空 skills 数组');
  assertCode(
    () => parseIndexDocument({ skills: [{ name: 'arch', type: 'archive', url: 'a.zip' }] }, IDX_V2),
    'E_SOURCE_INDEX_EMPTY',
    '全是 archive ⇒ 过滤后为空',
  );
  assertCode(
    () => parseIndexDocument({ skills: [{ name: 'Bad Name', type: 'skill-md', url: 'x.md' }] }, IDX_V2),
    'E_SOURCE_INDEX_EMPTY',
    '全是非法 name ⇒ 过滤后为空',
  );
});

test('K202 描述截到 400 字符：索引里的超长描述不无限进缓存', () => {
  const long = 'x'.repeat(600);
  const parsed = parseIndexDocument({
    skills: [{ name: 'alpha', type: 'skill-md', url: 'a/skill.md', description: long }],
  }, IDX_V2);
  assert.equal(parsed.skills[0].description.length, 400, 'description 截到 400');
});

test('K203 ensureSkillFrontmatter 三态：有 fm 有 name 原样 / 有 fm 缺 name 注入 / 无 fm 前缀', () => {
  // ① A complete block with a matching name and a description is returned byte for byte.
  const complete = '---\nname: alpha\ndescription: Alpha skill.\n---\n# Alpha\n\nBody text.\n';
  assert.equal(
    ensureSkillFrontmatter(complete, { name: 'alpha', description: 'From index.' }),
    complete,
    '有合法 name 与 description ⇒ 逐字原样',
  );

  // ② A block with a valid name but no description gets one inserted before the closing fence.
  const noDesc = '---\nname: alpha\n---\n# Alpha\n\nBody text.\n';
  const filled = ensureSkillFrontmatter(noDesc, { name: 'alpha', description: 'From index.' });
  assert.equal(filled.includes('description: "From index."'), true, '补一行 description');
  assert.equal(filled.startsWith('---\nname: alpha\ndescription: "From index."\n---\n'), true, '插在闭合 --- 前');
  assert.equal(filled.includes('# Alpha\n\nBody text.\n'), true, '# Skill: 原文逐字保留');

  // ③ A block with a different valid name means this index entry is dropped.
  const otherName = '---\nname: beta\ndescription: Beta.\n---\n# Beta\n';
  assert.equal(
    ensureSkillFrontmatter(otherName, { name: 'alpha', description: 'Alpha.' }),
    null,
    '声明名与索引条目名不同 ⇒ 丢弃（返回 null）',
  );

  // ④ A block missing the name gets `name: <entry>` inserted before the closing fence.
  const nameless = '---\ndescription: From fm.\n---\n# Body\n';
  const named = ensureSkillFrontmatter(nameless, { name: 'alpha', description: 'From index.' });
  assert.equal(named.includes('name: alpha'), true, '缺 name ⇒ 注入索引名');
  assert.equal(named.includes('description: From fm.'), true, '已有 description 不动');
  assert.equal(named.includes('"From index."'), false, '已有 description 时不重复补一行');
  assert.match(named, /^---\ndescription: From fm\.\nname: alpha\n---\n# Body\n$/, '其余行逐字保留');

  // ⑤ No frontmatter at all: prefix the block, keep the body byte for byte.
  const bare = '# Alpha\n\nJust a body.\n';
  const prefixed = ensureSkillFrontmatter(bare, { name: 'alpha', description: 'From index.' });
  assert.equal(prefixed.startsWith('---\nname: alpha\ndescription: "From index."\n---\n'), true, '前缀合成 frontmatter');
  assert.equal(prefixed.endsWith(bare), true, '正文逐字节保留（不改原文）');
  assert.equal(parseFrontmatter(prefixed).name, 'alpha', '合成后可被 parseFrontmatter 读出');
});

test('K203 ensureSkillFrontmatter：空描述回落 name、非法 name 返回 null、CRLF 与 BOM 不破坏', () => {
  const noDescription = ensureSkillFrontmatter('# Body\n', { name: 'alpha' });
  assert.equal(noDescription.includes('description: "alpha"'), true, '条目没有描述时补成 name（scan.js 不把无描述当技能）');
  assert.equal(ensureSkillFrontmatter('x', { name: 'Bad Name' }), null, '条目 name 非法 ⇒ null');
  assert.equal(ensureSkillFrontmatter('x', { name: '' }), null, '空 name ⇒ null');
  assert.equal(ensureSkillFrontmatter('x', {}), null, '缺 name ⇒ null');

  // A quoted description is JSON-escaped so it stays a valid YAML double-quoted scalar.
  const quoted = ensureSkillFrontmatter('# Body\n', { name: 'alpha', description: 'He said "hi"\nnext line' });
  const line = quoted.split('\n').find((part) => part.startsWith('description: '));
  assert.equal(line, 'description: "He said \\"hi\\"\\nnext line"', '描述按 JSON 转义成双引号标量');

  // CRLF block: inserted lines use the file's own EOL.
  const crlf = '---\r\nname: alpha\r\n---\r\n# Body\r\n';
  const fixed = ensureSkillFrontmatter(crlf, { name: 'alpha', description: 'Alpha.' });
  assert.equal(fixed.includes('\r\ndescription: "Alpha."\r\n---'), true, '插入行沿用 CRLF');
  assert.equal(fixed.includes('\n\n'), false, '没有混入裸 LF');

  // BOM before the fence still counts as a frontmatter block.
  const bom = '\ufeff---\ndescription: X.\n---\n# Body\n';
  const bomFixed = ensureSkillFrontmatter(bom, { name: 'alpha', description: 'Alpha.' });
  assert.equal(bomFixed.startsWith('\ufeff---\n'), true, 'BOM 原样保留');
  assert.equal(bomFixed.includes('name: alpha'), true, 'BOM 下的块仍被认作 frontmatter');
});

test('K204 jsonVersionOf：严格 SemVer ⇒ <v>+<8hex>；无 version / 非 SemVer ⇒ sha-<8hex>', () => {
  assert.equal(jsonVersionOf('1.2.3', 'a1b2c3d4'), '1.2.3+a1b2c3d4', 'SemVer 拼 +8hex');
  assert.equal(jsonVersionOf('0.1.0', 'deadbeef'), '0.1.0+deadbeef', '0.x.y 也是 SemVer');
  assert.equal(jsonVersionOf('2.0.0-beta.1', '01234567'), '2.0.0-beta.1+01234567', '带 pre-release 的 SemVer');
  assert.equal(jsonVersionOf('', 'a1b2c3d4'), 'sha-a1b2c3d4', '没有 version ⇒ sha-<8hex>');
  assert.equal(jsonVersionOf(null, 'a1b2c3d4'), 'sha-a1b2c3d4', 'null ⇒ sha-<8hex>');
  assert.equal(jsonVersionOf('v1.2.3', 'a1b2c3d4'), 'sha-a1b2c3d4', 'v 前缀不是 SemVer ⇒ sha');
  assert.equal(jsonVersionOf('1.2', 'a1b2c3d4'), 'sha-a1b2c3d4', '两段版本 ⇒ sha');
  assert.equal(jsonVersionOf('1.2.3.4', 'a1b2c3d4'), 'sha-a1b2c3d4', '四段版本 ⇒ sha');
  assert.equal(jsonVersionOf('1.2.3+build', 'a1b2c3d4'), 'sha-a1b2c3d4', '自带 build metadata 不拼第二个 +');

  // The result always passes the route's VERSION grammar.
  const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
  for (const [declared, hash] of [
    ['1.2.3', 'a1b2c3d4'],
    ['', 'a1b2c3d4'],
    ['9.9.9-alpha.1', 'ffffffff'],
    ['1.2.3', 'not-hex'],
  ]) {
    const version = jsonVersionOf(declared, hash);
    assert.equal(VERSION.test(version), true, `${JSON.stringify(declared)} ⇒ ${version} 过 VERSION`);
  }
  // A bad hash8 becomes 00000000 rather than poisoning the version string.
  assert.equal(jsonVersionOf('1.2.3', 'zz'), '1.2.3+00000000', '非 8 位十六进制哈希归一为 00000000');
  assert.equal(jsonVersionOf('', undefined), 'sha-00000000', '缺哈希同样归一');
  // A declared version longer than 23 characters falls back to sha (keeps the result ≤ 32).
  assert.equal(jsonVersionOf('1.2.3-' + 'a'.repeat(20), 'a1b2c3d4'), 'sha-a1b2c3d4', '超长声明版本 ⇒ sha');
});

test('K204 hash8Of / declaredVersionOf：digest 前缀优先，无 digest 用内容 sha 前 8 位', () => {
  const bytes = Buffer.from('---\nname: alpha\nversion: 1.2.3\n---\n# Body\n', 'utf8');
  const sha8 = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  assert.equal(hash8Of(null, bytes), sha8, '无 digest ⇒ 内容 sha256 前 8 位');
  assert.equal(
    hash8Of(`sha256:${'a'.repeat(64)}`, bytes),
    'aaaaaaaa',
    '有 digest ⇒ 取 digest 前 8 位（不重算内容）',
  );
  assert.equal(hash8Of('not-a-digest', bytes), sha8, 'digest 非法 ⇒ 退回内容 sha');
  assert.equal(hash8Of(`sha256:${'A'.repeat(64)}`, bytes), sha8, '大写 digest 不采信（索引侧已归一）');

  assert.equal(declaredVersionOf('---\nname: alpha\nversion: 1.2.3\n---\n# Body\n'), '1.2.3', '裸标量');
  assert.equal(declaredVersionOf('---\nname: alpha\nversion: "1.2.3"\n---\n'), '1.2.3', '双引号');
  assert.equal(declaredVersionOf("---\nname: alpha\nversion: '1.2.3'\n---\n"), '1.2.3', '单引号');
  assert.equal(declaredVersionOf('---\nname: alpha\nversion: 1.2.3 # release\n---\n'), '1.2.3', '行内注释');
  assert.equal(declaredVersionOf('---\nname: alpha\n---\n'), '', '没有 version ⇒ 空串');
  assert.equal(declaredVersionOf('# Body only\n'), '', '没有 frontmatter ⇒ 空串');
  assert.equal(declaredVersionOf(null), '', '非字符串 ⇒ 空串');
  assert.equal(declaredVersionOf('---\r\nname: alpha\r\nversion: 2.0.0\r\n---\r\n'), '2.0.0', 'CRLF 也能读');
});

/** The v0.2.0 index URL the cache-refresh tests use as their source. */
const CACHE_V2 = 'https://agentskills.io/.well-known/agent-skills/index.json';
/** The v0.1.0 index URL the multi-file hash test uses as its source. */
const CACHE_V1 = 'https://agentskills.io/.well-known/skills/index.json';

/**
 * A route-table fetcher for the cache tests: `fetchIndex` answers one parsed index,
 * `fetchFile` answers the bytes registered for a URL, and every call is logged as
 * `index <url>` / `file <url>` so a test can assert which URLs were actually fetched.
 * @param {{index: () => object, files: Record<string, Buffer>}} routes - the fixture.
 * @returns {{fetcher: object, calls: string[]}} the fetcher and its call log.
 */
function routeFetcher(routes) {
  const calls = [];
  return {
    calls,
    fetcher: {
      fetchIndex: async (url) => {
        calls.push(`index ${url}`);
        return parseIndexDocument(routes.index(), url);
      },
      fetchFile: async (url) => {
        calls.push(`file ${url}`);
        const bytes = routes.files[url];
        if (bytes === undefined) {
          throw Object.assign(new Error(`no route for ${url}`), { code: 'E_SOURCE_UNAVAILABLE' });
        }
        return bytes;
      },
    },
  };
}

test('K219 v0.2.0 刷新：digest/url/description 未变的技能复用旧快照、只重拉 index.json；digest 变更才重拉', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const alphaUrl = 'https://agentskills.io/.well-known/agent-skills/alpha/SKILL.md';
    const betaUrl = 'https://agentskills.io/.well-known/agent-skills/beta/SKILL.md';
    const digestA = `sha256:${'a'.repeat(64)}`;
    const digestB = `sha256:${'b'.repeat(64)}`;
    const entry = {
      alphaDigest: digestA,
      alphaDescription: 'Alpha.',
      alphaText: '---\nname: alpha\nversion: 1.2.3\ndescription: Alpha.\n---\n# Alpha\n\nBody.\n',
    };
    const routes = {
      index: () => ({
        skills: [
          { name: 'alpha', type: 'skill-md', url: 'alpha/SKILL.md', digest: entry.alphaDigest, description: entry.alphaDescription },
          { name: 'beta', type: 'skill-md', url: 'beta/SKILL.md', digest: digestB, description: 'Beta.' },
        ],
      }),
      files: {
        [alphaUrl]: Buffer.from(entry.alphaText, 'utf8'),
        [betaUrl]: Buffer.from('---\nname: beta\nversion: 2.0.0\ndescription: Beta.\n---\n# Beta\n', 'utf8'),
      },
    };
    const { fetcher, calls } = routeFetcher(routes);
    let clock = 1_700_000_000_000;
    const cache = createJsonCache({ root: join(dir, 'json-cache'), fetcher, now: () => clock });
    const handle = cache.forSource(jsonSourceIdOf(CACHE_V2));

    const first = await handle.ensureFresh(CACHE_V2);
    assert.deepEqual(first.skills.map((skill) => skill.name), ['alpha', 'beta'], '前置：首次刷新拿到两个技能');
    assert.deepEqual(
      calls.filter((call) => call.startsWith('file ')).sort(),
      [`file ${alphaUrl}`, `file ${betaUrl}`].sort(),
      '前置：首次刷新两份 SKILL.md 都拉',
    );

    // TTL expires: the index is fetched again, the unchanged digest-pinned skills are not.
    clock += JSON_INDEX_TTL_MS;
    calls.length = 0;
    const afterTtl = await handle.ensureFresh(CACHE_V2);
    assert.deepEqual(calls, [`index ${CACHE_V2}`], '过 TTL 刷新只重拉 index.json，未变的技能一个 fetchFile 都不发');
    assert.deepEqual(
      afterTtl.skills.map((skill) => skill.version),
      first.skills.map((skill) => skill.version),
      '复用的旧条目版本原样',
    );
    assert.equal(afterTtl.skills[0].size, first.skills[0].size, '复用的旧条目 size 原样');

    // A forced refresh inside the TTL behaves the same way.
    calls.length = 0;
    await handle.ensureFresh(CACHE_V2, { force: true });
    assert.deepEqual(calls, [`index ${CACHE_V2}`], 'force:true 也只重拉 index.json，未变技能不重拉文件');

    // Only the digest-changed skill is refetched; the untouched one is still reused.
    entry.alphaDigest = `sha256:${'c'.repeat(64)}`;
    entry.alphaText = '---\nname: alpha\nversion: 1.3.0\ndescription: Alpha.\n---\n# Alpha\n\nNew body.\n';
    routes.files[alphaUrl] = Buffer.from(entry.alphaText, 'utf8');
    calls.length = 0;
    const afterDigest = await handle.ensureFresh(CACHE_V2, { force: true });
    assert.deepEqual(calls, [`index ${CACHE_V2}`, `file ${alphaUrl}`], '只有 digest 变更的 alpha 被重拉，beta 仍复用');
    assert.equal(
      afterDigest.skills[0].version,
      `1.3.0+${'c'.repeat(8)}`,
      'digest 变 ⇒ 版本换成新 digest 的前 8 位',
    );
    assert.equal(afterDigest.skills[1].version, first.skills[1].version, 'beta 版本不变（未重拉）');

    // A description change alone also invalidates the reuse (the old overview is stale).
    entry.alphaDescription = 'Alpha, renamed.';
    calls.length = 0;
    await handle.ensureFresh(CACHE_V2, { force: true });
    assert.deepEqual(calls, [`index ${CACHE_V2}`, `file ${alphaUrl}`], 'description 变 ⇒ 该技能重拉，其余继续复用');
  } finally {
    await cleanup();
  }
});

test('K220 v0.1.0 多文件技能（无 digest）：SKILL.md 不变、仅附属文件变化时 version 随之变化，size 是所有文件字节总和', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const base = 'https://agentskills.io/.well-known/skills/alpha/';
    const skillMd = '---\nname: alpha\nversion: 1.0.0\ndescription: Alpha.\n---\n# Alpha\n\nBody.\n';
    const guideUrl = `${base}references/guide.md`;
    const skillBytes = Buffer.from(skillMd, 'utf8');
    let guideBytes = Buffer.from('# Guide\n\nOriginal.\n', 'utf8');
    const routes = {
      index: () => ({
        skills: [{ name: 'alpha', files: ['SKILL.md', 'references/guide.md'], description: 'Alpha.' }],
      }),
      files: { [`${base}SKILL.md`]: skillBytes, [guideUrl]: guideBytes },
    };
    const { fetcher, calls } = routeFetcher(routes);
    let clock = 1_700_000_000_000;
    const cache = createJsonCache({ root: join(dir, 'json-cache'), fetcher, now: () => clock });
    const handle = cache.forSource(jsonSourceIdOf(CACHE_V1));

    /** The 8 hex a multi-file v0.1.0 package hashes: sorted paths + NUL-separated bytes. */
    const expectedHash = (skill, attachment) => {
      const hash = createHash('sha256');
      for (const [path, bytes] of [['SKILL.md', skill], ['references/guide.md', attachment]]) {
        hash.update(path, 'utf8');
        hash.update('\0');
        hash.update(bytes);
        hash.update('\0');
      }
      return hash.digest('hex').slice(0, 8);
    };

    const first = await handle.ensureFresh(CACHE_V1);
    const alpha = first.skills[0];
    assert.equal(alpha.digest, null, 'v0.1.0 条目没有 digest');
    assert.equal(alpha.version, `1.0.0+${expectedHash(skillBytes, guideBytes)}`, 'version 按全部文件内容哈希');
    assert.equal(alpha.size, skillBytes.length + guideBytes.length, 'size 是所有文件字节总和');

    // Only the attachment's bytes change; SKILL.md stays byte for byte.
    guideBytes = Buffer.from('# Guide\n\nRewritten with new guidance.\n', 'utf8');
    routes.files[guideUrl] = guideBytes;
    clock += JSON_INDEX_TTL_MS;
    calls.length = 0;
    const second = await handle.ensureFresh(CACHE_V1);
    const renamed = second.skills[0];
    assert.equal(
      calls.includes(`file ${base}SKILL.md`) && calls.includes(`file ${guideUrl}`),
      true,
      '无 digest 条目每次都重拉全部文件',
    );
    assert.notEqual(renamed.version, alpha.version, 'SKILL.md 不变、附属文件变 ⇒ version 变');
    assert.equal(
      renamed.version,
      `1.0.0+${expectedHash(skillBytes, guideBytes)}`,
      '新 version 用新附属文件字节算',
    );
    assert.equal(renamed.size, skillBytes.length + guideBytes.length, 'size 仍是所有文件字节总和（随附属文件更新）');
    assert.equal(renamed.version.startsWith('1.0.0+'), true, '声明的 SemVer 仍保留为前缀');
  } finally {
    await cleanup();
  }
});
