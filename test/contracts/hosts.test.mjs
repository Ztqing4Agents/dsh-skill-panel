/**
 * `scripts/hosts.mjs` —— 宿主支持面的唯一真源，这里给它的四个常量与一个函数配同源单测。
 *
 * 为什么有这个文件：`supportedHosts` / `peerRange` / `developmentHost` / `requiredHostPeers`
 * 此前只由 `npm run check` 的 `check:hosts` 门（`scripts/sync-hosts.mjs`）守着。谁把那一门从句链里摘掉，
 * 这组不变量就会无声消失 —— 门禁只在自己被调用时说话，`npm test` 却每轮都被调用。
 *
 * 依据：`AGENTS.md` 硬约束 18（区间只有 `>=0.4.0-0 <0.5.0-0` 一个写法、`-0` 不许省、改区间只改
 * `scripts/hosts.mjs` 一处、宿主与 npm 是两套规则）＋ `scripts/hosts.mjs` 自己的注释（声明面
 * `peerRange` 与验证面 `supportedHosts` 两层不可混、预发布门槛、以及「`supportedHosts` 是人工
 * 信用记录而非被门禁证明过的事实」）。
 *
 * 不进契约用例表：这里钉的是声明文件的内部一致性，不是用户可感知的行为，所以用例标题不带 `K` 号
 * —— 验收用例号只在 `docs/contracts/` 的用例表里发（发号另开一轮）。
 *
 * 刻意保持自足：只 import `scripts/hosts.mjs`、`scripts/semver-lite.mjs`，并把 `package.json`
 * 当文件读；不碰宿主 `app.asar`、不起实例。「本机宿主就是 `developmentHost`」那条判据属于
 * `scripts/test-compat.mjs` 的 H1，同一个事实不在单测里再判一次。
 *
 * 覆盖分工：区间匹配器 `satisfiesLite()` 只对一处负责，另一处用 `compareVersions()` 直接对
 * `peerRange` 的两条边界独立复算 —— 判区间的那条用例不借它正在检验的匹配器。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertHostPeers,
  developmentHost,
  peerRange,
  requiredHostPeers,
  supportedHosts,
} from '../../scripts/hosts.mjs';
import { compareVersions, parseVersion, satisfiesLite } from '../../scripts/semver-lite.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const peers = pkg.peerDependencies ?? {};

/** 声明里所有 `@deepseek-ai/dsh-*` 的 peer 名（宿主部分），按 package.json 的书写顺序。 */
const declaredHostPeers = Object.keys(peers).filter((name) => name.startsWith('@deepseek-ai/dsh-'));

/** `peerRange` 拆成两条边界（`>=0.4.0-0` / `<0.5.0-0`），版本部分去掉操作符。 */
const rangeTokens = peerRange.trim().split(/\s+/);
const [lowerToken, upperToken] = rangeTokens;
const LOWER = String(lowerToken).replace(/^>=?/, '');
const UPPER = String(upperToken).replace(/^</, '');

/** 相邻两项，用来做升序表。 */
const neighbours = supportedHosts.slice(1).map((version, index) => [supportedHosts[index], version]);

/** 从真实 `peerDependencies` 里删掉一条，造「集合缺项」的夹具。 */
const peersWithout = (name) => Object.fromEntries(Object.entries(peers).filter(([key]) => key !== name));

/* ------------------------------------------------ supportedHosts：结构、升序、可冻结 */

test('supportedHosts 非空，且被冻结（真源不许被调用方改写）', () => {
  assert.ok(supportedHosts.length > 0, 'supportedHosts 是空数组');
  assert.equal(Object.isFrozen(supportedHosts), true, 'supportedHosts 应被 Object.freeze');
  assert.equal(Object.isFrozen(requiredHostPeers), true, 'requiredHostPeers 应被 Object.freeze');
});

test('supportedHosts 每一项都是合法的 x.y.z（允许预发布后缀）', () => {
  for (const version of supportedHosts) {
    assert.notEqual(parseVersion(version), null, `supportedHosts 里 ${JSON.stringify(version)} 不是合法版本号`);
  }
});

for (const [lower, upper] of neighbours) {
  test(`supportedHosts 升序：${lower} 严格小于 ${upper}`, () => {
    assert.equal(compareVersions(lower, upper), -1, `${lower} 不严格小于 ${upper}`);
  });
}

/* ------------------------------------------------------------ developmentHost */

test('developmentHost 是 supportedHosts 之一（开发基线必须待在验证面里）', () => {
  assert.ok(
    supportedHosts.includes(developmentHost),
    `developmentHost=${developmentHost} 不在 supportedHosts（${supportedHosts.join('、')}）里`,
  );
});

/* -------------------------------------------------- peerRange 与 package.json 声明 */

test('peerRange 与 package.json 的 engines.dsh 是同一个字符串', () => {
  assert.equal(pkg.engines?.dsh, peerRange);
});

for (const name of requiredHostPeers) {
  test(`宿主 peer ${name} 逐字等于 peerRange`, () => {
    assert.equal(peers[name], peerRange, `peerDependencies[${JSON.stringify(name)}]`);
  });
}

test('requiredHostPeers 与 package.json 里实际出现的宿主 peer 集合一致（不多不少）', () => {
  const missing = requiredHostPeers.filter((name) => !declaredHostPeers.includes(name));
  const extra = declaredHostPeers.filter((name) => !requiredHostPeers.includes(name));
  assert.deepEqual(missing, [], `package.json 缺这些宿主 peer：${missing.join('、')}`);
  assert.deepEqual(extra, [], `package.json 多出这些宿主 peer：${extra.join('、')}`);
});

/* ---------------------------------------- assertHostPeers()：真实声明通过、坏集合要炸 */

test('assertHostPeers() 在本仓库真实的 peerDependencies 上静默通过', () => {
  assert.doesNotThrow(() => assertHostPeers(peers));
});

const peerSetCases = [
  {
    title: '少一条宿主 peer ⇒ 抛错并点名「缺少」哪一条',
    fixture: () => peersWithout('@deepseek-ai/dsh-client-ui-sidebar'),
    expected: /缺少 @deepseek-ai\/dsh-client-ui-sidebar/,
  },
  {
    title: '多一条宿主 peer ⇒ 抛错并点名「多出」哪一条',
    fixture: () => ({ ...peers, '@deepseek-ai/dsh-client-ui-toast': peerRange }),
    expected: /多出 @deepseek-ai\/dsh-client-ui-toast/,
  },
  {
    title: '非宿主前缀的 peer 顶不上缺项：少了宿主 peer 照样抛错',
    fixture: () => ({ ...peersWithout('@deepseek-ai/dsh-skill'), react: '^19.3.1' }),
    expected: /缺少 @deepseek-ai\/dsh-skill/,
  },
  {
    // 夹具从 `requiredHostPeers` 而不是真实 `peers` 造：这条只论「集合齐全时值写错不抛」，
    // 若借真实声明，`package.json` 少一条 peer 时它会跟着红，读起来就像区间值出了问题。
    title: '只比集合不比区间值：集合齐全但每条区间都写错 ⇒ 不抛错（值由逐条 peer 用例管）',
    fixture: () => Object.fromEntries(requiredHostPeers.map((name) => [name, '>=0.2.0-0'])),
    expected: null,
  },
];

for (const { title, fixture, expected } of peerSetCases) {
  test(title, () => {
    if (expected === null) {
      assert.doesNotThrow(() => assertHostPeers(fixture()));
      return;
    }
    assert.throws(() => assertHostPeers(fixture()), expected);
  });
}

/* ------------------------------------------------------- peerRange 的写法与语义 */

test('peerRange 只有一段、恰好两条完整版本边界（semver-lite 只认这种写法）', () => {
  assert.equal(peerRange.split('||').length, 1, 'peerRange 不应含 || 备选段');
  assert.equal(rangeTokens.length, 2, `peerRange 应是「下限 上界」两条，实际 ${rangeTokens.length} 条`);
  assert.match(lowerToken, /^>=/, `下限必须带 >=，实际 ${lowerToken}`);
  assert.match(upperToken, /^</, `上界必须带 <，实际 ${upperToken}`);
  assert.notEqual(parseVersion(LOWER), null, `下限 ${LOWER} 不是完整版本`);
  assert.notEqual(parseVersion(UPPER), null, `上界 ${UPPER} 不是完整版本`);
});

for (const version of supportedHosts) {
  test(`peerRange 覆盖验证面里的 ${version}`, () => {
    assert.equal(satisfiesLite(version, peerRange), true, `${version} 应满足 ${peerRange}`);
  });
}

const rangeCases = [
  ['0.4.0-0', true, '下限本身（含 -0）'],
  ['0.4.0-alpha.1', true, '验证面里的首个预发布'],
  ['0.4.0', true, '首个正式版'],
  ['0.4.9', true, '上界前一格'],
  ['0.5.0-0', false, '上界是严格小于，等于上界不算'],
  ['0.5.0', false, '下一大版正式版'],
  ['0.5.0-rc.1', false, '下一大版的预发布'],
  ['0.3.0-rc.4', false, '上一代际的预发布'],
  ['0.3.9', false, '上一代际的正式版'],
];

for (const [version, expected, why] of rangeCases) {
  const verdict = expected ? '覆盖' : '不覆盖';
  test(`peerRange ${verdict} ${version}（${why}）`, () => {
    assert.equal(satisfiesLite(version, peerRange), expected, `${version} 对 ${peerRange} 的判定应当是 ${expected}`);
  });
}

test('每个 supportedHosts 都夹在 peerRange 的两条边界之间（compareVersions 独立复算）', () => {
  for (const version of supportedHosts) {
    assert.ok(compareVersions(version, LOWER) >= 0, `${version} 低于下限 ${LOWER}`);
    assert.ok(compareVersions(version, UPPER) < 0, `${version} 不低于上界 ${UPPER}`);
  }
});

test('下限的 -0 不是笔误：写成 >=0.4.0 会把最早的验证版本挡在门外', () => {
  const earliest = supportedHosts[0];
  assert.equal(parseVersion(earliest).prerelease.length > 0, true, `${earliest} 应当是预发布版，否则这条用例失去意义`);
  assert.equal(satisfiesLite(earliest, peerRange), true, `${earliest} 应满足真实区间`);
  assert.equal(satisfiesLite(earliest, '>=0.4.0 <0.5.0-0'), false, `去掉 -0 后 ${earliest} 应被判 false`);
});
