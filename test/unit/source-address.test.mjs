/**
 * `lib/market/sources/git-address.js` — the one place user text becomes a Git source spec.
 *
 * Contract: docs/contracts/data-model.md (the `sources.json` schema and the source id
 * vectors) and docs/contracts/backend-api.md (the index-source add chain); case ids
 * K185 (normalization and deterministic ids), K186 (safety refusals).
 *
 * The rules are narrow on purpose: only https, no credentials, no `-` segment, no
 * private or loopback host, and one canonical spelling per target so the id hashes a
 * stable string. Every refusal is asserted by code, not by message.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_SOURCE_URL,
  SOURCE_ID_PATTERN,
  addressOf,
  canonicalUrlOf,
  isPrivateAddress,
  isPrivateHostLiteral,
  isValidRef,
  isValidSubdir,
  labelOf,
  ownerOf,
  parseSourceInput,
  sourceIdOf,
} from '../../lib/market/sources/git-address.js';
import { UPSTREAM_SOURCE_ID } from '../../lib/names.js';

/**
 * Parse one input and fail the test with its code when it is refused.
 * @param {string} text - user input.
 * @returns {{url: string, ref: string, subdir: string, owner: string}} the spec.
 */
function parse(text) {
  return parseSourceInput(text);
}

/**
 * The error code one input is refused with.
 * @param {unknown} text - user input.
 * @returns {string} the `E_*` code, or `''` when the input was accepted.
 */
function codeOf(text) {
  try {
    parseSourceInput(text);
    return '';
  } catch (error) {
    return typeof error?.code === 'string' ? error.code : `not-a-market-error:${String(error)}`;
  }
}

test('K185 同一目标的多种拼法是同一份规范地址与同一个 id（大小写 / .git / 尾斜杠 / owner-repo 简写）', () => {
  const spellings = [
    'acme/skills',
    'acme/skills.git',
    'https://github.com/acme/skills',
    'https://github.com/acme/skills/',
    'https://github.com/acme/skills.git',
    'https://GitHub.com/Acme/Skills',
    'https://github.com/ACME/skills.git/',
    '  acme/skills  ',
  ];
  for (const spelling of spellings) {
    const spec = parse(spelling);
    assert.deepEqual(spec, {
      url: 'https://github.com/acme/skills',
      ref: '',
      subdir: '',
      owner: 'acme',
    }, `${spelling} 规范化成 https://github.com/acme/skills`);
    assert.equal(canonicalUrlOf(spec), 'https://github.com/acme/skills', 'canonical URL 不带尾斜杠与 .git');
    assert.equal(sourceIdOf(spec), 'src-9ae16c8da8a5', '同一目标同一个 id 向量');
  }
});

test('K185 GitHub /tree/ref[/subdir]：ref 与 subdir 写作规范地址，逐段保真到 id 向量', () => {
  const dev = parse('https://github.com/acme/skills/tree/dev');
  assert.deepEqual(dev, { url: 'https://github.com/acme/skills', ref: 'dev', subdir: '', owner: 'acme' });
  assert.equal(canonicalUrlOf(dev), 'https://github.com/acme/skills/tree/dev');
  assert.equal(sourceIdOf(dev), 'src-eb0ec0b343da', '/tree/dev 向量');

  const sub = parse('https://github.com/acme/skills/tree/dev/skills/pdf/');
  assert.deepEqual(sub, { url: 'https://github.com/acme/skills', ref: 'dev', subdir: 'skills/pdf', owner: 'acme' });
  assert.equal(canonicalUrlOf(sub), 'https://github.com/acme/skills/tree/dev/skills/pdf');
  assert.equal(sourceIdOf(sub), 'src-b3dcc8116028', '/tree/dev/skills/pdf 向量');

  const main = parse('https://github.com/acme/skills/tree/main');
  assert.equal(sourceIdOf(main), 'src-204a276b9524', '/tree/main 向量');

  // The same holdout ref may be spelled without the trailing slash and with mixed-case hosts.
  assert.equal(sourceIdOf(parse('https://GITHUB.com/Acme/Skills/tree/main/')), 'src-204a276b9524', '大小写与尾斜杠不改 id');
  // Ref case is preserved: `dev` and `Dev` are two refs (two ids).
  assert.notEqual(sourceIdOf(parse('https://github.com/acme/skills/tree/Dev')), sourceIdOf(dev), 'ref 大小写不同即两个源');
});

test('K185 通用主机：仅 https 的 host/path.git，去 .git 后入规范地址；owner 取首段', () => {
  const generic = parse('https://example.com/tools/repo.git');
  assert.deepEqual(generic, { url: 'https://example.com/tools/repo', ref: '', subdir: '', owner: 'tools' });
  assert.equal(canonicalUrlOf(generic), 'https://example.com/tools/repo');
  assert.equal(sourceIdOf(generic), 'src-5055544a1739', '通用主机向量');
  assert.equal(ownerOf(generic), 'tools', 'owner 是首段');
  assert.equal(labelOf(generic), 'example.com/tools/repo', '通用主机 label 带 host');

  const nested = parse('https://example.com/a/b/c/repo.git');
  assert.equal(canonicalUrlOf(nested), 'https://example.com/a/b/c/repo');
  assert.equal(ownerOf(nested), 'a', 'owner 取首段而不是末段');
});

test('K185 id 形状：src- 加 12 位小写十六进制，且是某个合法上游来源 id', () => {
  for (const input of ['acme/skills', 'https://github.com/acme/skills/tree/dev', 'https://example.com/tools/repo.git']) {
    const id = sourceIdOf(parse(input));
    assert.match(id, SOURCE_ID_PATTERN, `${input} 的 id 是 src-<12hex>`);
    assert.match(id, UPSTREAM_SOURCE_ID, `${input} 的 id 满足 UPSTREAM_SOURCE_ID`);
  }
  assert.equal(SOURCE_ID_PATTERN.test('src-9AE16C8DA8A5'), false, '大写十六进制不是合法 id');
  assert.equal(SOURCE_ID_PATTERN.test('src-9ae16c8da8a'), false, '11 位不是合法 id');
});

test('K185 label / address / owner：一个源两种展示都由描述现算，不落盘', () => {
  const withRef = parse('https://github.com/acme/skills/tree/dev/skills/pdf');
  assert.equal(labelOf(withRef), 'acme/skills@dev#skills/pdf', 'GitHub label 是 owner/repo@ref#subdir');
  assert.equal(addressOf(withRef), canonicalUrlOf(withRef), 'address 就是 canonical URL');
  assert.equal(ownerOf(withRef), 'acme', 'GitHub owner 是 owner 段');
  assert.equal(ownerOf(parse('acme/skills')), 'acme', '简写同样给 owner');
  assert.equal(ownerOf({ url: 'not a url' }), 'repo', '解析不了时兜底 repo');
  assert.equal(labelOf({ url: 'not a url' }), 'not a url', '解析不了时原样回地址');
  assert.equal(ownerOf({ url: 'https://github.com/acme/skills', owner: 'HandWritten' }), 'HandWritten', '记录里给好的合法 owner 原样用');
  assert.equal(ownerOf({ url: 'https://github.com/acme/skills', owner: '-bad' }), 'acme', '非法 owner 从地址重算');
});

test('K186 只收 https 与 owner/repo：http / ssh / git@ / file / 凭据 / 行内空格全部拒', () => {
  assert.equal(codeOf('http://github.com/acme/skills'), 'E_SOURCE_SCHEME_FORBIDDEN', 'http 拒绝');
  assert.equal(codeOf('ssh://git@github.com/acme/skills'), 'E_SOURCE_SCHEME_FORBIDDEN', 'ssh 拒绝');
  assert.equal(codeOf('git://github.com/acme/skills'), 'E_SOURCE_SCHEME_FORBIDDEN', 'git 协议拒绝');
  assert.equal(codeOf('git@github.com:acme/skills.git'), 'E_SOURCE_SCHEME_FORBIDDEN', 'scp 形态拒绝');
  assert.equal(codeOf('file:///tmp/skills.git'), 'E_SOURCE_SCHEME_FORBIDDEN', 'file 拒绝');
  assert.equal(codeOf('https://user:pass@github.com/acme/skills'), 'E_SOURCE_SCHEME_FORBIDDEN', '凭据拒绝');
  assert.equal(codeOf('https://user@github.com/acme/skills'), 'E_SOURCE_SCHEME_FORBIDDEN', '用户名也拒绝');
  assert.equal(codeOf('acme/skills@x'), 'E_SOURCE_SCHEME_FORBIDDEN', '含 @ 的简写当凭据拒');
  assert.equal(codeOf('acme /skills'), 'E_SOURCE_INPUT_INVALID', '空格拒绝');
  assert.equal(codeOf(' acme / skills '), 'E_SOURCE_INPUT_INVALID', '首尾空白剥完仍有空格拒绝');
});

test('K186 输入形状：空 / 非字符串 / 超长 / 段数不对 / 坏字符全部是 400 输入错误', () => {
  assert.equal(codeOf(''), 'E_SOURCE_INPUT_INVALID', '空输入');
  assert.equal(codeOf('   '), 'E_SOURCE_INPUT_INVALID', '纯空白');
  assert.equal(codeOf(undefined), 'E_SOURCE_INPUT_INVALID', '非字符串');
  assert.equal(codeOf(42), 'E_SOURCE_INPUT_INVALID', '数字');
  assert.equal(codeOf(`acme/${'a'.repeat(MAX_SOURCE_URL)}`), 'E_SOURCE_INPUT_INVALID', '超过 512 字符');
  assert.equal(codeOf('acme'), 'E_SOURCE_INPUT_INVALID', '没有仓库段');
  assert.equal(codeOf('acme/skills/extra'), 'E_SOURCE_INPUT_INVALID', '简写只能有两段');
  assert.equal(codeOf('acme/sk!lls'), 'E_SOURCE_INPUT_INVALID', '仓库段坏字符');
  assert.equal(codeOf('acme/skills/tree'), 'E_SOURCE_INPUT_INVALID', '非 https 的 /tree 简写不收');
  assert.equal(codeOf('https://github.com/acme'), 'E_SOURCE_INPUT_INVALID', 'GitHub 只有 owner');
  assert.equal(codeOf('https://github.com/acme/skills/blob/main/SKILL.md'), 'E_SOURCE_INPUT_INVALID', 'GitHub 子路径只收 /tree/');
  assert.equal(codeOf('https://github.com/'), 'E_SOURCE_INPUT_INVALID', 'GitHub 空路径');
});

test('K186 `-` 开头段与点段：任何段都不许像 git 选项，也不许点是 .git 的段', () => {
  assert.equal(codeOf('-acme/skills'), 'E_SOURCE_INPUT_INVALID', 'owner 以 - 开头');
  assert.equal(codeOf('acme/-skills'), 'E_SOURCE_INPUT_INVALID', '仓库以 - 开头');
  assert.equal(codeOf('https://github.com/-acme/skills'), 'E_SOURCE_INPUT_INVALID', 'URL 形态 owner 以 - 开头');
  assert.equal(codeOf('https://github.com/acme/skills/tree/-dev'), 'E_SOURCE_INPUT_INVALID', 'ref 以 - 开头');
  assert.equal(codeOf('https://example.com/-tools/repo.git'), 'E_SOURCE_INPUT_INVALID', '通用主机路径段以 - 开头');
  // `%2e%2e` is a dot segment to the URL parser, so it collapses into the next segment: the
  // result is the normalized target `tree/evil`, never a path that escaped a level.
  assert.deepEqual(parse('https://github.com/acme/skills/tree/dev/%2e%2e/evil'), parse('https://github.com/acme/skills/tree/evil'), '百分号编码的 .. 段被 URL 解析器折叠成规范目标');
  assert.equal(codeOf('https://github.com/acme/skills/tree/dev/skills//pdf'), 'E_SOURCE_INPUT_INVALID', '空段');
  assert.equal(codeOf('https://github.com/acme/skills/tree/dev/.git/config'), 'E_SOURCE_INPUT_INVALID', 'subdir 含 .git');
});

test('K186 query 与 hash 一律拒绝（它们会改变目标却不是地址的一部分）', () => {
  assert.equal(codeOf('https://github.com/acme/skills?tab=readme'), 'E_SOURCE_INPUT_INVALID', 'query');
  assert.equal(codeOf('https://github.com/acme/skills#readme'), 'E_SOURCE_INPUT_INVALID', 'hash');
  assert.equal(codeOf('https://example.com/tools/repo.git?x=1'), 'E_SOURCE_INPUT_INVALID', '通用主机 query');
  assert.equal(codeOf('https://example.com/tools/repo.git#frag'), 'E_SOURCE_INPUT_INVALID', '通用主机 hash');
});

test('K186 私网与回环字面量：127 / 10 / 172.16-31 / 192.168 / 169.254 / ::1 / fc00 / fe80 / localhost 全拒', () => {
  const refused = [
    'https://127.0.0.1/tools/repo.git',
    'https://10.1.2.3/tools/repo.git',
    'https://172.16.0.1/tools/repo.git',
    'https://172.31.255.255/tools/repo.git',
    'https://192.168.1.1/tools/repo.git',
    'https://169.254.169.254/tools/repo.git',
    'https://localhost/tools/repo.git',
    'https://api.localhost/tools/repo.git',
    'https://box.local/tools/repo.git',
    'https://[::1]/tools/repo.git',
    'https://[::]/tools/repo.git',
    'https://[fc00::1]/tools/repo.git',
    'https://[fd12:3456::1]/tools/repo.git',
    'https://[fe80::1]/tools/repo.git',
  ];
  for (const url of refused) {
    assert.equal(codeOf(url), 'E_SOURCE_PRIVATE_ADDRESS', `${url} 是私网或回环字面量`);
  }
  // Public neighbours of the refused ranges are not refused as literals.
  for (const host of ['8.8.8.8', '93.184.216.34', '172.15.0.1', '172.32.0.1', '192.169.0.1', '2606:2800:220:1:248:1893:25c8:1946']) {
    assert.equal(isPrivateHostLiteral(host), false, `${host} 是公网地址`);
  }
  assert.equal(isPrivateAddress('0.0.0.0'), true, '0.0.0.0 也拒');
  assert.equal(isPrivateAddress('100.64.0.1'), true, 'CGNAT 段也拒');
  assert.equal(isPrivateHostLiteral('docs.example.com'), false, '普通域名不是私网字面量');
});

test('K186 非 GitHub 主机必须的 .git 后缀：JSON 站点地址 / 裸路径 / 裸仓库名都不收', () => {
  assert.equal(codeOf('https://example.com/tools/repo'), 'E_SOURCE_NOT_GIT', '无 .git 后缀的通用主机');
  assert.equal(codeOf('https://cdn.example.com/market/index.json'), 'E_SOURCE_NOT_GIT', 'JSON 站点地址');
  assert.equal(codeOf('https://example.com/'), 'E_SOURCE_NOT_GIT', '只有 host');
  assert.equal(codeOf('https://example.com/.git'), 'E_SOURCE_INPUT_INVALID', '仓库名为空');
  assert.equal(codeOf('https://example.com/a/.git'), 'E_SOURCE_INPUT_INVALID', '末段只剩 .git');
});

test('K186 ref 与 subdir 的语法谓词：ref 是安全分支名，subdir 是无 .git 段的安全相对路径', () => {
  for (const ref of ['main', 'dev', 'release/v1.2.3', 'feature-x_1', 'v1.0.0-rc.1', 'a'.repeat(200)]) {
    assert.equal(isValidRef(ref), true, `${ref} 是合法 ref`);
  }
  for (const ref of ['', 'a..b', 'a//b', 'refs/', 'x.lock', '-x', 'x y', 'a~1', 'a^', 'a:b', 'a?b', 'a'.repeat(201)]) {
    assert.equal(isValidRef(ref), false, `${JSON.stringify(ref)} 不是合法 ref`);
  }
  assert.equal(isValidRef(undefined), false, '非字符串不是 ref');

  for (const subdir of ['skills', 'skills/pdf', 'a/b/c', '.hidden/x']) {
    assert.equal(isValidSubdir(subdir), true, `${subdir} 是安全 subdir`);
  }
  for (const subdir of ['', '/abs', '../x', 'a/../b', 'a\\b', '.git', 'a/.git/b', 'node_modules/..', null]) {
    assert.equal(isValidSubdir(subdir), false, `${JSON.stringify(subdir)} 不是安全 subdir`);
  }
});
