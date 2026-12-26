/**
 * Self-test for the documentation gate (`scripts/check-docs.mjs`).
 *
 * A gate that is only ever seen green rots: every check here breaks the tree on
 * purpose and asserts the gate turns red, so a silently no-op rule cannot survive.
 * The lint logic under test is structural only — no real repo files are touched.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tempDir } from '../helpers/tree.mjs';

const GATE = fileURLToPath(new URL('../../scripts/check-docs.mjs', import.meta.url));

/** One case-table row, in the shape the gate anchors: `| **K1** | … |`. */
const caseRow = (id) => `**${id}** | 某事 | 断言 | L1`;

/**
 * The numbers the gate exempts (retired / real-machine). R14 asserts *both* directions:
 * every exempt number must still own a case row somewhere under `docs/contracts/` (or the
 * exemption is stale and must go), and no test title may land on it. Since 2026-11-29 the
 * rule scans the whole `docs/contracts/` tree instead of `acceptance.md` alone, so the
 * baseline tree has to carry these rows itself — otherwise every case that mounts
 * `BASELINE` inherits eleven "豁免集里的 Kn 没有用例行" reds that say nothing about it.
 * They live in the example contract here purely because that is the one contract the
 * baseline owns; in the repository they sit in `acceptance-cases.md`.
 */
const EXEMPT_ROWS = ['K33', 'K58', 'K60', 'K80', 'K75', 'K76', 'K77', 'K85', 'K50', 'K51', 'K109'].map((id) => caseRow(id));

const CONTRACT = `# 示例契约

> 类型：规范
> 读者：改代码的人
> 真源：代码本身
> 更新触发：改代码时同步改本节
> 规模上限：400

## 3.2.4 读侧契约

条款正文。

## 验收

\`npm test\` 全绿。

| ID | 目标 | 断言 | 层 |
| --- | --- | --- | --- |
${EXEMPT_ROWS.map((row) => `| ${row} |`).join('\n')}
`;

const REFERENCE = `# 示例参考

> 类型：参考
> 读者：要复刻外部形状的人
> 真源：外部产物本身
> 更新触发：外部升级后整份重采
> 规模上限：600
> 采集日期：2026-11-01
> 来源版本：demo/1.0.0

正文。
`;

/**
 * The baseline CHANGELOG keeps the compare-link block: since 2026-11-28 R6 asserts a
 * `[Unreleased]:` definition unconditionally (`docs/standards/changelog-standard.md`
 * §10.2 item 5), so a fixture without one would red every case that mounts this tree.
 */
const CHANGELOG = `# Changelog

## [Unreleased]

## [0.1.0] - 2026-11-09

### Added

- 某功能。

[Unreleased]: https://github.com/Ztqing4Agents/dsh-skill-panel/compare/v0.1.0...HEAD
`;

/**
 * Broken anchors are built at run time: this file lives under `test/`, and the docs gate
 * scans test headers for `§x.y` references — a literal broken ref here would make the gate
 * red on its own self-test.
 */
const badRef = (major, minor) => `§${major}.${minor}`;

const BASELINE = {
  'AGENTS.md': '# AGENTS\n\n命令见下。\n',
  'CHANGELOG.md': CHANGELOG,
  'docs/contracts/example.md': CONTRACT,
  'docs/reference/example.md': REFERENCE,
};

/** Materialise a temp tree. @param {Record<string,string>} files path → content */
async function tree(files) {
  const { dir, cleanup } = await tempDir();
  for (const [path, content] of Object.entries(files)) {
    const abs = join(dir, path);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
  return { dir, cleanup };
}

/**
 * Run the gate against a temp tree.
 *
 * `env` lets a case take tools out of the child's reach: pointing `PATH` at a directory that
 * does not exist makes the gate's `execFileSync('git', &#8230;)` fail with ENOENT, which is how
 * the git-less fallback branch gets exercised (K155). The gate itself is started by absolute
 * path, so node does not need `PATH`.
 *
 * @param {string} dir - the tree to check (`--root`).
 * @param {NodeJS.ProcessEnv} [env] - child environment; defaults to this process's.
 * @returns {{status: number, out: string}} exit status and combined output.
 */
function runGate(dir, env = process.env) {
  try {
    const out = execFileSync(process.execPath, [GATE, '--root', dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env });
    return { status: 0, out };
  } catch (error) {
    return { status: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

test('基线树：干净的文档体系应当全绿', async () => {
  const { dir, cleanup } = await tree(BASELINE);
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
    assert.match(out, /check-docs: OK/);
  } finally {
    await cleanup();
  }
});

test('R1 白名单：根目录多出一份没人登记过的 md 必须红', async () => {
  const { dir, cleanup } = await tree({ ...BASELINE, 'notes.md': '# 随手记\n' });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R1 notes\.md/);
  } finally {
    await cleanup();
  }
});

test('R1 白名单：test/ 下的数据夹具不算文档（新增 SKILL.md 不该红）', async () => {
  const { dir, cleanup } = await tree({
    ...BASELINE,
    'test/fixtures/some-skill/SKILL.md': '---\nname: some-skill\ndescription: fixture\n---\n',
  });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
  } finally {
    await cleanup();
  }
});

test('R2/R3 头注：缺「规模上限」或取值与类型不符都必须红', async () => {
  const noLimit = CONTRACT.replace('> 规模上限：400\n', '');
  const wrongLimit = CONTRACT.replace('> 规模上限：400', '> 规模上限：600');

  for (const [variant, pattern] of [
    [{ 'docs/contracts/example.md': noLimit }, /R(2|3) docs\/contracts\/example\.md/],
    [{ 'docs/contracts/example.md': wrongLimit }, /R3 docs\/contracts\/example\.md/],
  ]) {
    const { dir, cleanup } = await tree({ ...BASELINE, ...variant });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, out);
      assert.match(out, pattern);
    } finally {
      await cleanup();
    }
  }
});

test('R4 章节：类型 规范 必须有一个含「验收」的二级章节', async () => {
  const files = { ...BASELINE, 'docs/contracts/example.md': CONTRACT.replace('## 验收\n\n`npm test` 全绿。\n', '') };
  const { dir, cleanup } = await tree(files);
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R4 docs\/contracts\/example\.md/);
  } finally {
    await cleanup();
  }
});

test('R5 时效：参考类缺采集日期红；超过 180 天只告警', async () => {
  const noDate = REFERENCE.replace('> 采集日期：2026-11-01\n', '');
  {
    const { dir, cleanup } = await tree({ ...BASELINE, 'docs/reference/example.md': noDate });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, out);
      assert.match(out, /R5 docs\/reference\/example\.md/);
    } finally {
      await cleanup();
    }
  }

  const stale = REFERENCE.replace('> 采集日期：2026-11-01', '> 采集日期：2024-01-01');
  {
    const { dir, cleanup } = await tree({ ...BASELINE, 'docs/reference/example.md': stale });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 0, out);
      assert.match(out, /warn R5 .*已 \d+ 天/);
    } finally {
      await cleanup();
    }
  }
});

/**
 * `docs/releases/` 是发布产物：文件正文就是 GitHub Release 页面上的那段话，仓库侧的五行头注与
 * `## 验收` 章节不该出现在里面（体例见 `docs/standards/release-doc-standard.md`）。豁免只覆盖
 * R2–R5，下面两个用例把「放行哪一侧、仍然拦哪一侧」一起钉住。
 */
const RELEASE_NOTE = `# v9.9.9

## 新增

- 某个用户可感知的新能力。

**完整变更**：[v9.9.8...v9.9.9](https://github.com/Ztqing4Agents/dsh-skill-panel/compare/v9.9.8...v9.9.9) · [CHANGELOG](https://github.com/Ztqing4Agents/dsh-skill-panel/blob/main/CHANGELOG.md#999---2026-11-28)
`;

test('R2–R5 豁免：docs/releases 的正文不带五行头注、也没有「## 验收」也不红', async () => {
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/releases/v9.9.9.md': RELEASE_NOTE });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
    assert.match(out, /check-docs: OK/);
  } finally {
    await cleanup();
  }
});

test('R2–R5 豁免不外溢：同一段无头注正文放进 docs/contracts 仍须红', async () => {
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/contracts/example.md': RELEASE_NOTE });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R2 docs\/contracts\/example\.md: missing head note/);
  } finally {
    await cleanup();
  }
});

test('R7 锚点：指向不存在的 §编号 / 附录 必须红', async () => {
  const dangling = CONTRACT.replace('条款正文。', `条款正文（见 ${badRef(9, 9)}）。`);
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/contracts/example.md': dangling });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R7 .*§9\.9/);
  } finally {
    await cleanup();
  }
});

test('R7 锚点：跨文件引用必须落到目标文件里真实存在的编号', async () => {
  const other = CONTRACT.replace('# 示例契约', '# 另一份契约').replace('条款正文。', `见 \`docs/contracts/example.md\` ${badRef(7, 7)}。`);
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/contracts/other.md': other });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R7 .*§7\.7/);
  } finally {
    await cleanup();
  }
});

test('R8 引用可达：反引号里的仓库路径不存在必须红', async () => {
  const broken = CONTRACT.replace('条款正文。', '实现在 `lib/nope.js` 里。');
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/contracts/example.md': broken });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R8 .*lib\/nope\.js/);
  } finally {
    await cleanup();
  }
});

test('R13 禁引瞬态产物：docs 里指向 .agents/work/{scratch,wip} 的文件必须红', async () => {
  for (const [path, base, ref] of [
    ['docs/contracts/example.md', CONTRACT, '.agents/work/scratch/host-detail-metrics.md'],
    ['docs/reference/example.md', REFERENCE, '.agents/work/wip/u19-update-design.md'],
  ]) {
    const { dir, cleanup } = await tree({ ...BASELINE, [path]: `${base}\n读数见 \`${ref}\`。\n` });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, out);
      // 报错必须点名文件与命中片段，否则拿到红也定位不到那一行。
      assert.ok(
        out.split('\n').some((row) => row.includes(`R13 ${path}:`) && row.includes(`→ ${ref}`)),
        `R13 要点名文件与命中片段：\n${out}`,
      );
    } finally {
      await cleanup();
    }
  }
});

test('R13 放行工作现场：AGENTS 的看板行、BOARD-archive 与裸目录名都不红', async () => {
  const { dir, cleanup } = await tree({
    ...BASELINE,
    // AGENTS.md 的两处合法指路：命令块里的目录名本身 + 文档地图里的看板入口。
    'AGENTS.md': '# AGENTS\n\n```bash\nnpm run check:board  # 无 .agents/work/ 时跳过\n```\n\n| 看板 | `.agents/work/BOARD.md` | 不入库 |\n',
    'docs/contracts/example.md': `${CONTRACT}\n归档见 \`.agents/work/BOARD-archive.md\`。\n`,
  });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
  } finally {
    await cleanup();
  }
});

/* ---------------------------------------------------------------- R14 fixtures */

/** A cases table the R14 cases below can grow: one numbered row per entry. */
const CASES_DOC = (rows) => `# 验收

> 类型：规范
> 读者：验收人
> 真源：npm test
> 更新触发：改用例编号时同步改本节
> 规模上限：400

## 验收口径

| # | 目标 | 断言 | 层 |
| --- | --- | --- | --- |
${rows.map((row) => `| ${row} |`).join('\n')}
`;

/** A test module whose titles carry the given numbers. */
const titles = (...ids) => ids.map((id) => `test('${id} 某事', () => {});\n`).join('');

test('R14 用例挂载：acceptance 的 K 行在测试标题里查不到就红，并点名号与该行的行号', async () => {
  const { dir, cleanup } = await tree({
    ...BASELINE,
    'docs/contracts/acceptance.md': CASES_DOC([caseRow('K1'), caseRow('K2'), caseRow('K3')]),
    'test/case-a.test.mjs': titles('K1', 'K3'),
  });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R14 docs\/contracts\/acceptance\.md:\d+: 用例 K2 没有测试落点/, out);
  } finally {
    await cleanup();
  }
});

test('R14 编号双向：测试标题里出现 docs/contracts 没有的 K 号也要红', async () => {
  const { dir, cleanup } = await tree({
    ...BASELINE,
    'docs/contracts/acceptance.md': CASES_DOC([caseRow('K1')]),
    'test/case-b.test.mjs': titles('K1', 'K9'),
  });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /R14 test\/case-b\.test\.mjs: 测试标题里 K9 在 docs\/contracts\/ 没有对应的用例行/, out);
  } finally {
    await cleanup();
  }
});

test('R14 豁免会自己失效：K109 缺落点时绿，标题一带上 K109 就红', async () => {
  const exempt = {
    ...BASELINE,
    'docs/contracts/acceptance.md': CASES_DOC([caseRow('K1')]),
    'test/case-c.test.mjs': titles('K1'),
  };
  const first = await tree(exempt);
  try {
    const { status, out } = runGate(first.dir);
    assert.equal(status, 0, out);
  } finally {
    await first.cleanup();
  }

  const landed = await tree({ ...exempt, 'test/case-c.test.mjs': titles('K1', 'K109') });
  try {
    const { status, out } = runGate(landed.dir);
    assert.equal(status, 1, out);
    assert.match(out, /R14 docs\/contracts\/example\.md: 豁免已失效——K109 已经有测试落点/, out);
  } finally {
    await landed.cleanup();
  }
});

test('R9 零行号：file:line 与「第 N 行」都必须红', async () => {
  for (const sentence of ['实现在 `lib/classify.js:12` 里。', '见 §3.2.4 的第 5 行。']) {
    const { dir, cleanup } = await tree({ ...BASELINE, 'docs/contracts/example.md': CONTRACT.replace('条款正文。', sentence) });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, out);
      assert.match(out, /R9/);
    } finally {
      await cleanup();
    }
  }
});

test('R6 CHANGELOG：非官方类目与坏版本号都必须红', async () => {
  for (const changelog of [CHANGELOG.replace('### Added', '### Misc'), CHANGELOG.replace('## [0.1.0] - 2026-11-09', '## [0.1.0] 2026-11-09')]) {
    const { dir, cleanup } = await tree({ ...BASELINE, 'CHANGELOG.md': changelog });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, out);
      assert.match(out, /R6 CHANGELOG\.md/);
    } finally {
      await cleanup();
    }
  }
});

/**
 * R6 的两条字面断言（2026-11-28 起，见 `docs/standards/changelog-standard.md` §10.2 第 1 / 5 条）：
 * 一级标题固定 `# Changelog`；文末必须有 `[Unreleased]:` 定义行。两条都是**无条件**的——
 * 一份从来没有对比链接的 CHANGELOG 恰恰是这两条要抓的腐化，所以下面第三个用例专门钉住
 * 「整块链接都没写」也照红，免得日后有人把它当成「历史遗留、不算数」而放行。
 */
test('R6 标题：首个一级标题不是 `# Changelog`（含完全没有一级标题）必须红', async () => {
  const variants = [
    ['把标题改掉', CHANGELOG.replace('# Changelog', '# 变更日志')],
    ['删掉标题行', CHANGELOG.replace('# Changelog\n\n', '')],
  ];
  for (const [what, changelog] of variants) {
    const { dir, cleanup } = await tree({ ...BASELINE, 'CHANGELOG.md': changelog });
    try {
      const { status, out } = runGate(dir);
      assert.equal(status, 1, `${what}之后该红：\n${out}`);
      assert.match(out, /R6 CHANGELOG\.md: 首个一级标题必须是/, out);
    } finally {
      await cleanup();
    }
  }
});

test('R6 对比链接：有链接块但缺 `[Unreleased]:` 必须红', async () => {
  const onlyVersions = CHANGELOG.replace(
    '[Unreleased]: https://github.com/Ztqing4Agents/dsh-skill-panel/compare/v0.1.0...HEAD\n',
    '',
  ).replace('### Added\n\n- 某功能。\n', '### Added\n\n- 某功能。\n\n[0.1.0]: https://github.com/Ztqing4Agents/dsh-skill-panel/releases/tag/v0.1.0\n');
  const { dir, cleanup } = await tree({ ...BASELINE, 'CHANGELOG.md': onlyVersions });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, `只剩版本链接、缺 [Unreleased]: 该红：\n${out}`);
    assert.match(out, /R6 CHANGELOG\.md: 缺 「\[Unreleased\]:」/, out);
  } finally {
    await cleanup();
  }
});

test('R6 对比链接：整块对比链接都没写也必须红（无条件，不因「历史遗留」放行）', async () => {
  const { dir, cleanup } = await tree({ ...BASELINE, 'CHANGELOG.md': CHANGELOG.replace(/\n\[Unreleased\]: \S+\n$/, '\n') });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, `一条链接都没有时该红：\n${out}`);
    assert.match(out, /R6 CHANGELOG\.md: 缺 「\[Unreleased\]:」/, out);
  } finally {
    await cleanup();
  }
});

test('R10 体量：AGENTS.md 超 100 行只告警，不判红', async () => {
  const long = `# AGENTS\n\n${Array.from({ length: 120 }, (_, i) => `- 行 ${i + 1}`).join('\n')}\n`;
  const { dir, cleanup } = await tree({ ...BASELINE, 'AGENTS.md': long });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
    assert.match(out, /warn R10 AGENTS\.md: \d+ lines/);
  } finally {
    await cleanup();
  }
});

test('R12 体量：README.md 超 120 行只告警，不判红', async () => {
  // 124 行：标题行 + 空行 + 121 条 + 尾部空行，稳稳越过 120 的预算线。
  const long = `# README\n\n${Array.from({ length: 121 }, (_, i) => `- 行 ${i + 1}`).join('\n')}\n`;
  const { dir, cleanup } = await tree({ ...BASELINE, 'README.md': long });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
    assert.match(out, /warn R12 README\.md: \d+ lines/);
  } finally {
    await cleanup();
  }
});


test('R1/R2 白名单与头注：README.en.md 是第二份根级使用者文档，不带头注也不该红', async () => {
  const { dir, cleanup } = await tree({ ...BASELINE, 'README.en.md': '# README (en)\n' });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
  } finally {
    await cleanup();
  }
});

test('R12 体量：README.en.md 超 120 行同样只告警，且不误报到 README.md', async () => {
  // 与中文版同口径：124 行，越过 120 的预算线但只告警。
  const long = `# README (en)\n\n${Array.from({ length: 121 }, (_, i) => `- line ${i + 1}`).join('\n')}\n`;
  const { dir, cleanup } = await tree({
    ...BASELINE,
    'README.md': '# README\n\n短正文。\n',
    'README.en.md': long,
  });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 0, out);
    assert.match(out, /warn R12 README\.en\.md: \d+ lines/, out);
    // 告警要点名真正超长的那一版，不能两版串成一条。
    assert.doesNotMatch(out, /warn R12 README\.md:/, out);
  } finally {
    await cleanup();
  }
});


test('R5 参考类：缺「来源版本」必须红（外部升级是第一过期触发器，不能只有采集日期）', async () => {
  const noVersion = REFERENCE.replace('> 来源版本：demo/1.0.0\n', '');
  assert.notEqual(noVersion, REFERENCE, 'R5 用例没有删到来源版本');
  const { dir, cleanup } = await tree({ ...BASELINE, 'docs/reference/example.md': noVersion });
  try {
    const { status, out } = runGate(dir);
    assert.equal(status, 1, out);
    assert.match(out, /RED\s+R5 .*来源版本/);
  } finally {
    await cleanup();
  }
});

test('K155 git-less 兜底分支：不读 test/.build/，但也没有变成全盲', async () => {
  // 没有 git 时 `testModules` 走 `walkFiles(test, '.mjs')` 兜底。`test/.build` 与 `test/.tmp` 是
  // .gitignore 的临时区：`test/helpers/ssr.mjs` 在并行用例里建一个 bundle 目录又立刻删掉，把它们
  // 算进「测试模块」会让门禁去读别人正在删的文件——2026-11-23 的冷装复核里 K125 就是这么偶发红的。
  // 两条断言咬住这件事的两端：临时区不许进兜底（①），豁免也不许把兜底变成全盲（②）。
  // 环境：把 PATH 指到一个不存在的目录，`git` 必定不可见 ⇒ 兜底分支是唯一能走的路。
  const EXAMPLE = ['docs', 'contracts', 'example.md'].join('/');
  const GOOD = ['§', '3.', '2.4'].join('');   // 运行期拼：本文件自己也被门禁按 R7 扫，别留字面锚点
  const header = (ref) => `/**\n * 示例测试：${EXAMPLE} ${ref}\n */\nimport test from 'node:test';\ntest('示例', () => {});\n`;
  const noGit = (dir) => ({ ...process.env, PATH: join(dir, 'no-such-bin-dir') });

  const hidden = {
    ...BASELINE,
    'test/a.test.mjs': header(GOOD),
    'test/.build/bundle-x/entry.mjs': header(badRef(99, 9)),
  };
  {
    const { dir, cleanup } = await tree(hidden);
    try {
      const { status, out } = runGate(dir, noGit(dir));
      assert.equal(status, 0, out);
      assert.match(out, /check-docs: OK/, out);
      assert.equal(out.includes(badRef(99, 9)), false, '临时区里的假锚点没有被读');
    } finally {
      await cleanup();
    }
  }

  {
    const visible = { ...hidden, 'test/b.test.mjs': header(badRef(99, 9)) };
    const { dir, cleanup } = await tree(visible);
    try {
      const { status, out } = runGate(dir, noGit(dir));
      assert.equal(status, 1, out);
      assert.ok(out.includes('test/b.test.mjs'), `兜底分支必须汇报合法位置的坏锚点：${out}`);
      assert.ok(out.includes(badRef(99, 9)), `报错要点名那个悬空编号：${out}`);
    } finally {
      await cleanup();
    }
  }
});
