/**
 * `lib/scan.js` — the only module that reads the skills directory.
 *
 * Contract: docs/contracts/routes.md §3.3.1 (symlink facts) and AGENTS.md rule 5;
 * case ids K11 (noise skipped) and K12 (symlink facts).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readSkillCandidate, readSkillContent, scanUserSkills } from '../../lib/scan.js';
import { FIXTURES, countBareLf, tempDir } from '../helpers/tree.mjs';

/** Fixture tree helper. */
const fixture = (tree) => join(FIXTURES, tree);

test('K11 扫描跳过点文件、点目录、.system 与没有 SKILL.md 的目录', async () => {
  const rows = await scanUserSkills(fixture('skills-messy'));
  const dirNames = rows.map((row) => row.dirName);
  assert.equal(dirNames.includes('.DS_Store'), false, '.DS_Store 不是一行');
  assert.equal(dirNames.includes('.hidden-dir'), false, '点目录不是一行');
  assert.equal(dirNames.includes('.system'), false, '.system 子目录被跳过');
  assert.equal(dirNames.includes('empty-dir'), false, '没有 SKILL.md 的目录不是一行');
});

test('K11 扫描跳过没有 frontmatter、没有 description 与非法 name 的条目', async () => {
  const rows = await scanUserSkills(fixture('skills-messy'));
  const dirNames = rows.map((row) => row.dirName);
  assert.equal(dirNames.includes('no-frontmatter'), false, '没有 frontmatter 的目录不是一行');
  assert.equal(dirNames.includes('no-description'), false, '没有 description 的目录不是一行');
  assert.equal(dirNames.includes('Bad_Name'), false, '声明名不合文法时整条跳过');
});

test('K11 合法条目一条不少：长描述、带注释的停用、BOM、手写目录都在', async () => {
  const rows = await scanUserSkills(fixture('skills-messy'));
  const dirNames = rows.map((row) => row.dirName).sort();
  assert.deepEqual(dirNames, ['bom-skill', 'commented', 'folded-desc', 'hand-written', 'long-desc'], '五个合法条目全部保留');
  const commented = rows.find((row) => row.dirName === 'commented');
  assert.equal(commented.disableModelInvocation, true, '带行尾注释的 true 仍被读成停用');
  const bom = rows.find((row) => row.dirName === 'bom-skill');
  assert.equal(bom.declaredName, 'bom-skill', 'BOM 之后的 frontmatter 仍被解析');
});

test('K12 软链条目给出 symlink 事实、realPath 与真实文件路径', async () => {
  const rows = await scanUserSkills(fixture('skills-symlink'));
  assert.equal(rows.length, 1, '软链树里只有一条技能');
  const linked = rows[0];
  assert.equal(linked.symlink, true, 'lstat 认出这是软链');
  assert.equal(linked.dirName, 'dev-docs-standards', '条目名是链接名');
  assert.ok(linked.instructionPath.endsWith(join('target-repo', 'SKILL.md')), '指令文件路径解析到链接目标');
  assert.equal(linked.realPath, linked.instructionPath, '软链的 realPath 等于解析后的 SKILL.md 路径');
});

test('非软链条目的 realPath 为 null', async () => {
  const rows = await scanUserSkills(fixture('skills-plain'));
  assert.equal(rows.every((row) => row.realPath === null), true, '普通目录的 realPath 都是 null');
  assert.equal(rows.every((row) => row.symlink === false), true, '普通目录都不是软链');
});

test('扫描读出 CRLF 样本的 frontmatter，而不改动它的字节', async () => {
  const root = fixture('skills-crlf');
  const file = join(root, 'indiv-guipi--find-skills', 'SKILL.md');
  const before = await readFile(file);
  const rows = await scanUserSkills(root);
  const after = await readFile(file);
  assert.equal(rows.length, 1, 'CRLF 树里有一条技能');
  assert.equal(rows[0].declaredName, 'find-skills', 'CRLF frontmatter 被正确解析');
  assert.equal(countBareLf(before), 0, '样本文件本身没有裸换行');
  assert.equal(after.equals(before), true, '扫描不修改文件字节');
});

test('技能根不存在时返回空数组而不是抛错', async () => {
  assert.deepEqual(await scanUserSkills(join(FIXTURES, 'no-such-tree')), [], '根目录不存在时没有条目');
});

test('两种 _meta.json 写法给出对应的证据标记', async () => {
  const plain = await scanUserSkills(fixture('skills-plain'));
  const release = plain.find((row) => row.dirName === 'clawhub-wpank--ui-design');
  assert.equal(release.metaRelease, false, '纯上游文档没有我们的 publisherId ⇒ 不命中发布记录口径');
  assert.equal(release.metaSource, false, '没有 source 字段时不命中来源口径');
  const directoryOnly = plain.find((row) => row.dirName === 'indiv-guipi--find-skills');
  assert.equal(directoryOnly.metaRelease, false, '没有 _meta.json 时没有发布记录');
  assert.equal(directoryOnly.metaSource, false, '没有 _meta.json 时没有来源记录');
});

test('只有 _skillhub_meta.json 带 source 时命中来源口径', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const skillDir = join(dir, 'skills');
    await mkdir(join(skillDir, 'hub-skill'), { recursive: true });
    await writeFile(join(skillDir, 'hub-skill', 'SKILL.md'), '---\nname: hub-skill\ndescription: From the hub.\n---\n', 'utf8');
    await writeFile(join(skillDir, 'hub-skill', '_skillhub_meta.json'), '{"source":"github:deepseek-ai/skills"}', 'utf8');
    const rows = await scanUserSkills(skillDir);
    assert.equal(rows.length, 1, '技能被扫描到');
    assert.equal(rows[0].metaSource, true, 'source 字段命中来源口径');
    assert.equal(rows[0].metaEvidence, 'evidence.metaSource', '证据键指向 metaSource');
  } finally {
    await cleanup();
  }
});

test('K11 噪声口径不依赖被 .gitignore 的夹具：运行时造的点文件与 .system 同样被跳过', async () => {
  // `test/fixtures/skills-messy/.DS_Store` 是真实存在的夹具，但 `.gitignore` 里有
  // `.DS_Store`，新克隆里它会消失（那时上一组断言会变成空真）。这里在临时目录里重新造一份噪声，
  // 无论夹具在不在，这条判据都成立。
  const { dir, cleanup } = await tempDir();
  try {
    const root = join(dir, 'skills');
    await mkdir(join(root, '.system'), { recursive: true });
    await writeFile(join(root, '.DS_Store'), Buffer.from([0, 0, 0, 1]));
    await writeFile(join(root, 'README.md'), '# a stray file in the skills root\n');
    await mkdir(join(root, '.hidden-dir'), { recursive: true });
    await writeFile(join(root, '.hidden-dir', 'SKILL.md'), '---\nname: hidden-dir\ndescription: dot dir\n---\n');
    await writeFile(join(root, '.system', 'SKILL.md'), '---\nname: system-skill\ndescription: system\n---\n');
    await mkdir(join(root, 'real-skill'), { recursive: true });
    await writeFile(join(root, 'real-skill', 'SKILL.md'), '---\nname: real-skill\ndescription: A real one.\n---\n');

    const rows = await scanUserSkills(root);
    assert.deepEqual(rows.map((row) => row.dirName), ['real-skill'], '只有真技能被扫描到');
  } finally {
    await cleanup();
  }
});

test('KI-2 回归：扫描层把折叠标量折成一句话（不是 ">"）', async () => {
  const rows = await scanUserSkills(fixture('skills-messy'));
  const folded = rows.find((row) => row.dirName === 'folded-desc');
  assert.ok(folded !== undefined, '带折叠描述的技能被扫描到');
  assert.equal(
    folded.description,
    'Folded first sentence. Folded second sentence. Folded third sentence.\n',
    '行描述是三句以空格连接、末尾一个换行的正文，而不是一个 ">"',
  );
  assert.notEqual(folded.description, '>', '指示符本身没有被当成值');
});

/* ---------------------------------------------------- K114 · `_meta.json` 的 version */

/**
 * Build a one-skill tree whose `_meta.json` carries the given value.
 * @param {Record<string, unknown>|null} meta - the metadata object, or null for no file.
 * @returns {Promise<{root: string, cleanup: Function}>} the tree.
 */
async function metaTree(meta) {
  const { dir, cleanup } = await tempDir();
  const root = join(dir, 'skills');
  await mkdir(join(root, 'versioned'), { recursive: true });
  await writeFile(join(root, 'versioned', 'SKILL.md'), '---\nname: versioned\ndescription: A versioned skill.\n---\n\n# body\n');
  if (meta !== null) await writeFile(join(root, 'versioned', '_meta.json'), JSON.stringify(meta));
  return { root, cleanup };
}

test('K114 version：1–64 字符的字符串原样透出，其余一律 null', async () => {
  const cases = [
    [{ version: '1.2.3' }, '1.2.3', '正常版本原样'],
    [{ version: 'x'.repeat(64) }, 'x'.repeat(64), '恰好 64 字符仍算版本'],
    [{ version: 'x'.repeat(65) }, null, '65 字符视为 null'],
    [{ version: '' }, null, '空串是 null'],
    [{ version: 42 }, null, '数字不是版本（不是字符串）'],
    [{ version: null }, null, '显式 null 是 null'],
    [{ version: { major: 1 } }, null, '对象不是版本'],
    [{}, null, '没有 version 字段是 null'],
    [null, null, '没有 _meta.json 是 null'],
  ];
  for (const [meta, expected, label] of cases) {
    const tree = await metaTree(meta);
    try {
      const rows = await scanUserSkills(tree.root);
      assert.equal(rows.length, 1, `${label}：条目仍然是一行`);
      assert.equal(rows[0].version, expected, label);
    } finally {
      await tree.cleanup();
    }
  }
});

test('K114 version 不影响任何判定：同一个技能加不加版本，扫描事实只差这一项', async () => {
  const bare = await metaTree({});
  const versioned = await metaTree({ version: '9.9.9' });
  try {
    const [withoutVersion] = await scanUserSkills(bare.root);
    const [withVersion] = await scanUserSkills(versioned.root);
    assert.equal(withVersion.version, '9.9.9', '有版本的读到版本');
    assert.equal(withoutVersion.version, null, '没有版本（同一个 _meta.json 少一行）读到 null');
    // 两棵树在不同临时目录里，路径本来就不同：比的是「除 version 与路径外」的事实。
    const stripVersion = (row) => {
      const { version, instructionPath, ...rest } = row;
      return rest;
    };
    assert.deepEqual(stripVersion(withVersion), stripVersion(withoutVersion), '除 version 外，两条的每一项事实都相同');
    assert.equal(withVersion.upstream, null, '只写 version 的 _meta.json 不产生 upstream 身份');
  } finally {
    await bare.cleanup();
    await versioned.cleanup();
  }
});

test('扫描结果顺序与目录项 readdir 原序一致（并发读条目也不乱序）', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    // Names deliberately chosen so readdir order is unlikely to equal sorted order.
    const names = ['zulu', 'alpha', 'mike', 'charlie', 'bravo', 'hotel', 'echo', 'delta', 'foxtrot', 'golf'];
    for (const name of names) {
      const skillDir = join(dir, name);
      await mkdir(skillDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: A skill for ${name}.\n---\n\n# ${name}\n`, 'utf8');
    }
    const fromReaddir = (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const rows = await scanUserSkills(dir);
    assert.deepEqual(rows.map((row) => row.dirName), fromReaddir, '行的顺序 = readdir 原序（不排序、不漂移）');
    assert.equal(rows.length, names.length, '十个目录十行，一条不少');
    // Running it again gives the identical order.
    const again = await scanUserSkills(dir);
    assert.deepEqual(again.map((row) => row.dirName), fromReaddir, '重复扫描顺序稳定');
  } finally {
    await cleanup();
  }
});

test('readSkillContent：文件清单 200 条截断由目录遍历顺序决定（并发 lstat 不改变截断判据）', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const skillDir = join(dir, 'bulk');
    await mkdir(skillDir, { recursive: true });
    await writeFile(join(skillDir, 'SKILL.md'), '---\nname: bulk\ndescription: Many files.\n---\n\n# bulk\n', 'utf8');
    // 205 regular files, names chosen so lexical order is a permutation of creation order.
    const created = [];
    for (let index = 0; index < 205; index += 1) {
      const name = `f-${String((index * 37) % 205).padStart(3, '0')}.txt`;
      created.push(name);
      await writeFile(join(skillDir, name), `content ${index}\n`, 'utf8');
    }
    const row = { name: 'bulk', path: join(skillDir, 'SKILL.md'), symlink: false, realPath: null };
    const content = await readSkillContent(row);
    assert.equal(content.filesTruncated, true, '超过 200 条 → filesTruncated 为 true');
    assert.equal(content.files.length, 200, '最多 200 条普通文件');
    const listed = content.files.map((entry) => entry.path);
    assert.deepEqual(listed, [...listed].sort(), '返回按 path 排序');
    assert.equal(listed.includes('SKILL.md'), true, 'SKILL.md 在内');
    assert.equal(new Set(listed).size, listed.length, '无重复');
    // Determinism: running twice gives the same list/truncation verdict.
    const second = await readSkillContent(row);
    assert.deepEqual(second.files, content.files, '重复读得到同一份清单（确定性）');
    assert.equal(second.filesTruncated, true, '重复读截断判据一致');
    const everyFile = (await readdir(skillDir)).sort();
    // The walk is over the sorted directory; the cutoff keeps the first 200 non-directory regular files.
    const first200 = everyFile.slice(0, 200);
    assert.deepEqual(listed, first200, '留下的正好是排序后的前 200 个普通文件');
  } finally {
    await cleanup();
  }
});

test('readSkillContent：恰好 200 条普通文件不算截断，201 条才置 filesTruncated', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const make = async (sub, total) => {
      const skillDir = join(dir, sub);
      await mkdir(skillDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), `---\nname: ${sub}\ndescription: ${sub}.\n---\n\n# ${sub}\n`, 'utf8');
      for (let index = 1; index < total; index += 1) {
        await writeFile(join(skillDir, `p-${String(index).padStart(3, '0')}.txt`), 'x\n', 'utf8');
      }
      return { name: sub, path: join(skillDir, 'SKILL.md'), symlink: false, realPath: null };
    };
    const exact = await readSkillContent(await make('exact', 200));
    assert.equal(exact.filesTruncated, false, '恰好 200 条 → 不截断');
    assert.equal(exact.files.length, 200, '200 条全列出');
    const over = await readSkillContent(await make('over', 201));
    assert.equal(over.filesTruncated, true, '201 条 → 截断');
    assert.equal(over.files.length, 200, '只列 200 条');
  } finally {
    await cleanup();
  }
});


test('readSkillCandidate：按安全技能名直查单个候选，坏名不触盘', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const skillDir = join(dir, 'solo');
    await mkdir(skillDir, { recursive: true });
    await writeFile(join(skillDir, 'SKILL.md'), '---\nname: solo\ndescription: Solo skill.\n---\n\n# solo\n', 'utf8');
    const found = await readSkillCandidate(dir, 'solo');
    assert.equal(found?.dirName, 'solo', '直查到该目录的候选');
    assert.equal(found?.declaredName, 'solo', '候选带着声明的名字');
    assert.equal(found?.instructionPath, join(skillDir, 'SKILL.md'), '候选指向 SKILL.md');
    assert.equal(await readSkillCandidate(dir, 'missing'), undefined, '不存在的目录 undefined');
    for (const bad of ['Bad_Name', '../solo', 'a/b', '', 42, null]) {
      assert.equal(await readSkillCandidate(dir, bad), undefined, `坏名 ${String(bad)} 不触盘`);
    }
  } finally {
    await cleanup();
  }
});
