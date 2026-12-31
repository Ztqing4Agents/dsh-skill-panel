/**
 * `lib/market/sources/json-address.js` — JSON index source addresses: input dispatch,
 * probe candidates, canonical URL, deterministic id and owner handle.
 *
 * Contract: docs/contracts/data-model.md (the JSON spec normalization, the id vectors and
 * the owner handle) and docs/contracts/backend-api.md (the add chain's input dispatch);
 * case ids K200 (dispatch and spec), K201 (canonical URL, id vectors, owner handle).
 *
 * Every vector here is pinned to the data-model contract's deterministic id table:
 * two spellings of one site must collapse to one id, so the hash is taken over the
 * canonical *index* URL, never over the typed text.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  JSON_INDEX_PATH_V1,
  JSON_INDEX_PATH_V2,
  JSON_INDEX_TTL_MS,
  canonicalJsonUrl,
  jsonLabelOf,
  jsonOwnerOf,
  jsonSourceIdOf,
  parseJsonSource,
  parseSourceText,
} from '../../lib/market/sources/json-address.js';

/** Assert that one call throws a market error with the expected code. */
function assertCode(fn, code, hint) {
  assert.throws(fn, (error) => {
    assert.equal(error?.code, code, `${hint}: code ${code}（实际 ${error?.code}）`);
    return true;
  });
}

test('K201 常量：两条探测路径与 5 分钟 TTL 写死在契约取值上', () => {
  assert.equal(JSON_INDEX_PATH_V2, '/.well-known/agent-skills/index.json', 'v0.2.0 探测路径');
  assert.equal(JSON_INDEX_PATH_V1, '/.well-known/skills/index.json', 'v0.1.0 探测路径');
  assert.equal(JSON_INDEX_TTL_MS, 5 * 60 * 1000, '索引快照 TTL 是 5 分钟');
});

test('K201 确定性 ID 向量：同一站点的不同写法收敛到同一个 src-<12hex>', () => {
  const spec = (input) => parseJsonSource(input);
  // Root input: probe v0.2.0 first, so the id is the hash of the v0.2.0 index URL.
  const fromRoot = spec('https://agentskills.io');
  assert.deepEqual(fromRoot.candidates, [
    'https://agentskills.io/.well-known/agent-skills/index.json',
    'https://agentskills.io/.well-known/skills/index.json',
  ], '根输入探测两址，v0.2.0 在前');
  assert.equal(jsonSourceIdOf(fromRoot.candidates[0]), 'src-dc78d1200150', 'agentskills.io 的 v0.2.0 id');
  assert.equal(jsonSourceIdOf(fromRoot.candidates[1]), 'src-d095f524c815', 'agentskills.io 的 v0.1.0 id');

  // Trailing slash and the explicit path are the same site: one id.
  for (const input of [
    'https://agentskills.io/',
    'https://agentskills.io/.well-known/agent-skills/index.json',
  ]) {
    const parsed = parseJsonSource(input);
    assert.equal(parsed.direct, input.endsWith('.json'), `${input}: .json 结尾才直连`);
    assert.equal(jsonSourceIdOf(parsed.candidates[0]), 'src-dc78d1200150', `${input} 仍是同一个 id`);
  }
  // The v0.1.0 path is a direct index: its id is the v0.1.0 hash.
  assert.equal(
    jsonSourceIdOf('https://agentskills.io/.well-known/skills/index.json'),
    'src-d095f524c815',
    'v0.1.0 直连是第二个 id',
  );

  // The remaining vectors from the design table.
  assert.equal(jsonSourceIdOf('https://x.com/index.json'), 'src-c0488d687ada', 'x.com/index.json');
  assert.equal(
    jsonSourceIdOf(parseJsonSource('https://isitagentready.com').candidates[0]),
    'src-0e3e469c0e54',
    'isitagentready.com 的 v0.2.0 id',
  );
  assert.equal(jsonSourceIdOf('https://example.com/index.json'), 'src-f114d2e93cb1', 'example.com/index.json');

  // Host casing and a default port do not change the id.
  assert.equal(
    jsonSourceIdOf('https://AGENTSKILLS.IO/.well-known/agent-skills/index.json'),
    'src-dc78d1200150',
    'host 大小写归一',
  );
  assert.equal(
    jsonSourceIdOf('https://agentskills.io:443/.well-known/agent-skills/index.json'),
    'src-dc78d1200150',
    '443 默认端口归一（URL 解析会去掉它）',
  );
});

test('K201 canonicalJsonUrl：去尾斜杠、小写主机、拒非 https 与凭据、拒私网；根路径保留 /', () => {
  assert.equal(
    canonicalJsonUrl('https://agentskills.io/.well-known/agent-skills/index.json'),
    'https://agentskills.io/.well-known/agent-skills/index.json',
    '普通 URL 原样',
  );
  assert.equal(canonicalJsonUrl('https://agentskills.io/'), 'https://agentskills.io/', '根路径保留 /');
  assert.equal(canonicalJsonUrl('https://agentskills.io'), 'https://agentskills.io/', '无路径的 origin 归一为根路径');
  assert.equal(canonicalJsonUrl('https://AGENTSKILLS.io/x///'), 'https://agentskills.io/x', '大写 + 多条尾斜杠归一');
  assert.equal(canonicalJsonUrl('https://example.com:8443/index.json'), 'https://example.com:8443/index.json', '非默认端口保留');
  for (const [input, hint] of [
    ['http://example.com/index.json', '非 https'],
    ['https://user:pass@example.com/index.json', '带凭据'],
    ['https://127.0.0.1/index.json', '私网回环字面量'],
    ['https://localhost/index.json', 'localhost'],
    ['not a url', '不可解析'],
    ['', '空串'],
  ]) {
    assert.equal(canonicalJsonUrl(input), '', `${hint} ⇒ 空串`);
  }
  assert.equal(jsonSourceIdOf('https://127.0.0.1/index.json'), '', '不可用 URL 没有 id');
  assert.equal(jsonSourceIdOf('not a url'), '', '不可解析的 URL 没有 id');
});

test('K201 jsonOwnerOf / jsonLabelOf：小写域名去 www.，超长与非法字符回落 json-<12hex>', () => {
  assert.equal(jsonOwnerOf('https://agentskills.io/index.json'), 'agentskills.io', '正常域名就是 ownerHandle');
  assert.equal(jsonOwnerOf('https://www.agentskills.io/index.json'), 'agentskills.io', 'www. 前缀被去掉');
  assert.equal(jsonOwnerOf('https://AGENTSKILLS.IO/index.json'), 'agentskills.io', '小写归一');

  // The RFC host name bound is 64 characters: a longer host falls back to a hash.
  const longHost = `${'a'.repeat(60)}.example.com`;
  assert.equal(longHost.length > 64, true, '前置：构造的 host 超过 64');
  const fallback = jsonOwnerOf(`https://${longHost}/index.json`);
  assert.match(fallback, /^json-[0-9a-f]{12}$/, '超长 host 回落 json-<12hex>');
  assert.equal(fallback, jsonOwnerOf(`https://${longHost}/other.json`), '同一个 host 得到同一个兜底 owner');
  assert.notEqual(fallback, jsonOwnerOf('https://agentskills.io/index.json'), '兜底与正常域名不同');

  assert.match(jsonOwnerOf('not a url'), /^json-[0-9a-f]{12}$/, '不可解析的 URL 也回落兜底值');
  assert.equal(jsonLabelOf('https://agentskills.io/index.json'), 'agentskills.io', 'label 就是 ownerHandle');
});

test('K200 parseJsonSource：根输入探测两址、.json 直连、尾斜杠归一', () => {
  const root = parseJsonSource('https://agentskills.io');
  assert.equal(root.kind, 'json', 'kind 是 json');
  assert.equal(root.host, 'agentskills.io', 'host 小写');
  assert.equal(root.direct, false, '根输入不直连');
  assert.equal(root.inputUrl, 'https://agentskills.io', 'inputUrl 是 origin');

  const direct = parseJsonSource('https://x.com/a/index.json');
  assert.equal(direct.direct, true, '.json 输入直连');
  assert.deepEqual(direct.candidates, ['https://x.com/a/index.json'], '候选只有它自己');
  assert.equal(direct.inputUrl, 'https://x.com/a/index.json', 'inputUrl 就是该 URL');

  const trailing = parseJsonSource('https://x.com/index.json/');
  assert.equal(trailing.direct, true, '尾斜杠后仍以 .json 结尾 ⇒ 直连');
  assert.deepEqual(trailing.candidates, ['https://x.com/index.json'], '尾斜杠被去掉');

  const spaced = parseJsonSource('  https://agentskills.io  ');
  assert.equal(spaced.inputUrl, 'https://agentskills.io', '两端空白被裁掉');

  const fragment = parseJsonSource('https://agentskills.io/index.json#frag');
  assert.deepEqual(fragment.candidates, ['https://agentskills.io/index.json'], '#fragment 被丢弃');

  const port = parseJsonSource('https://example.com:8443');
  assert.deepEqual(port.candidates, [
    'https://example.com:8443/.well-known/agent-skills/index.json',
    'https://example.com:8443/.well-known/skills/index.json',
  ], '非默认端口带进候选');
});

test('K200 parseJsonSource 拒绝：非 https / 凭据 / query / 私网 / 非法形态', () => {
  for (const [input, code, hint] of [
    ['http://agentskills.io', 'E_SOURCE_SCHEME_FORBIDDEN', '非 https'],
    ['file:///etc/passwd', 'E_SOURCE_SCHEME_FORBIDDEN', 'file:'],
    ['ssh://github.com/x/y.git', 'E_SOURCE_SCHEME_FORBIDDEN', 'ssh:'],
    ['https://user@agentskills.io/index.json', 'E_SOURCE_SCHEME_FORBIDDEN', 'userinfo'],
    ['https://user:pass@agentskills.io/index.json', 'E_SOURCE_SCHEME_FORBIDDEN', '凭据'],
    ['https://127.0.0.1/index.json', 'E_SOURCE_PRIVATE_ADDRESS', '回环 IP'],
    ['https://10.1.2.3/index.json', 'E_SOURCE_PRIVATE_ADDRESS', '10/8'],
    ['https://localhost/index.json', 'E_SOURCE_PRIVATE_ADDRESS', 'localhost'],
    ['https://foo.localhost/index.json', 'E_SOURCE_PRIVATE_ADDRESS', '*.localhost'],
    ['https://example.com/index.json?x=1', 'E_SOURCE_INPUT_INVALID', 'query 拒绝'],
    ['https://example.com/../x/index.json', 'E_SOURCE_INPUT_INVALID', '或归一后仍是坏路径'], // see next assertion
    ['https://github.com/acme/skills', 'E_SOURCE_INPUT_INVALID', 'GitHub 走 Git 分支'],
    ['https://example.com/a//b/index.json', 'E_SOURCE_INPUT_INVALID', '空段'],
    ['https://example.com/-x/index.json', 'E_SOURCE_INPUT_INVALID', '段以 - 开头'],
    ['https://example.com/%zz/index.json', 'E_SOURCE_INPUT_INVALID', '坏的百分号转义'],
    ['', 'E_SOURCE_INPUT_INVALID', '空串'],
    ['   ', 'E_SOURCE_INPUT_INVALID', '纯空白'],
    ['https://example.com/has space/index.json', 'E_SOURCE_INPUT_INVALID', '空白'],
    [`https://example.com/${'a'.repeat(520)}.json`, 'E_SOURCE_INPUT_INVALID', '超长'],
    ['not a url', 'E_SOURCE_INPUT_INVALID', '不可解析'],
  ]) {
    if (input === 'https://example.com/../x/index.json') {
      // This one is NOT a refusal: URL parsing normalizes `..` away before the segment checks.
      assert.equal(parseJsonSource(input).direct, true, '.. 被 URL 解析归一为合法路径');
      continue;
    }
    assertCode(() => parseJsonSource(input), code, `${hint}（${input}）`);
  }
  assertCode(() => parseJsonSource(42), 'E_SOURCE_INPUT_INVALID', '非字符串入参');
  assertCode(() => parseJsonSource(null), 'E_SOURCE_INPUT_INVALID', 'null 入参');
});

test('K200 parseSourceText 分派：Git 先判、Git 拒才走 JSON；非 https 与私网错误原样抛', () => {
  const gitRepo = parseSourceText('acme/skills');
  assert.equal(gitRepo.kind, 'git', 'owner/repo 是 Git');
  assert.equal(gitRepo.spec.url, 'https://github.com/acme/skills', 'Git spec 未变');

  const gitUrl = parseSourceText('https://github.com/acme/skills/tree/dev/skills');
  assert.equal(gitUrl.kind, 'git', 'GitHub URL 是 Git');
  assert.equal(gitUrl.spec.ref, 'dev', 'Git spec 带 ref');

  const genericGit = parseSourceText('https://example.com/tools/repo.git');
  assert.equal(genericGit.kind, 'git', '.git 结尾是 Git');

  const jsonRoot = parseSourceText('https://agentskills.io');
  assert.equal(jsonRoot.kind, 'json', '非 Git 的 https ⇒ JSON');
  assert.equal(jsonRoot.spec.candidates.length, 2, 'JSON spec 带两条候选');

  const jsonDirect = parseSourceText('https://example.com/index.json');
  assert.equal(jsonDirect.kind, 'json', '.json 直连走 JSON');
  assert.equal(jsonDirect.spec.direct, true, 'direct=true');

  // A fragment makes the Git parser refuse E_SOURCE_INPUT_INVALID; the JSON reading then
  // applies and silently discards the fragment.
  const frag = parseSourceText('https://agentskills.io/index.json#section');
  assert.equal(frag.kind, 'json', '带 fragment 的 JSON 地址走 JSON');
  assert.equal(frag.spec.direct, true, 'fragment 被丢弃后仍直连');

  // Errors the Git parser raises for *other* reasons stay as they are.
  assertCode(() => parseSourceText('http://agentskills.io'), 'E_SOURCE_SCHEME_FORBIDDEN', '非 https 原样抛');
  assertCode(() => parseSourceText('https://127.0.0.1/x'), 'E_SOURCE_PRIVATE_ADDRESS', '私网原样抛');
  assertCode(() => parseSourceText('https://user:pass@agentskills.io/x.json'), 'E_SOURCE_SCHEME_FORBIDDEN', '凭据原样抛');
  assertCode(() => parseSourceText('not a url'), 'E_SOURCE_INPUT_INVALID', '不可解析');
  assertCode(() => parseSourceText('https://example.com/index.json?x=1'), 'E_SOURCE_INPUT_INVALID', 'query 拒绝');

  // A GitHub address is a Git repository candidate even when it is not a valid owner/repo
  // shape: it is refused as invalid input, never reinterpreted as a JSON index.
  assertCode(() => parseSourceText('https://github.com/acme'), 'E_SOURCE_INPUT_INVALID', '缺 repo 的 GitHub 地址是输入错误，不落 JSON');
});
