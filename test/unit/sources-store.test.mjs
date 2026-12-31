/**
 * `lib/market/sources/store.js` — the index-source ledger at
 * `$DSH_HOME/dsh-skill-panel/sources.json`.
 *
 * Contract: docs/contracts/data-model.md (the `sources.json` schema, the limit and the
 * "corrupt file degrades to an empty list" rule) and docs/contracts/backend-api.md
 * (the add / remove chain); case ids K187 (schema, normalization, limits), K188 (atomic
 * writes and the no-credential rule), K199 (the hiddenBuiltins field) and K221 (the
 * read-only fallback that keeps at least one built-in source visible).
 *
 * The ledger is a hand-editable file, so the tests write it by hand as often as they
 * write it through the module: a hand-edited file must never be trusted further than
 * its own re-derived id and owner.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  MAX_CUSTOM_SOURCES,
  SOURCE_SCHEMA_VERSION,
  normalizeSourceRecord,
  readSources,
  sourceFile,
  writeSources,
} from '../../lib/market/sources/store.js';
import { parseSourceInput, sourceIdOf } from '../../lib/market/sources/git-address.js';
import { canonicalJsonUrl, jsonOwnerOf, jsonSourceIdOf } from '../../lib/market/sources/json-address.js';
import { tempDir } from '../helpers/tree.mjs';

/**
 * One valid stored record for an input, as `add` would build it.
 * @param {string} input - the source address.
 * @param {number} [addedAt] - the clock.
 * @returns {object} the record.
 */
function recordOf(input, addedAt = 1700000000000) {
  const spec = parseSourceInput(input);
  return {
    id: sourceIdOf(spec),
    kind: 'git',
    url: spec.url,
    ref: spec.ref,
    subdir: spec.subdir,
    owner: spec.owner,
    addedAt,
  };
}

/**
 * One valid stored JSON source record, as `addJson` would build it.
 * @param {string} indexUrl - final canonical index URL.
 * @param {number} [addedAt] - the clock.
 * @returns {object} the record.
 */
function jsonRecordOf(indexUrl, addedAt = 1700000000000) {
  return {
    id: jsonSourceIdOf(indexUrl),
    kind: 'json',
    url: canonicalJsonUrl(indexUrl),
    ref: '',
    subdir: '',
    owner: jsonOwnerOf(indexUrl),
    addedAt,
  };
}

/**
 * The parsed ledger document on disk.
 * @param {string} dshHome - DSH home.
 * @returns {Promise<any>} the JSON document.
 */
async function ledgerOnDisk(dshHome) {
  return JSON.parse(await readFile(sourceFile(dshHome), 'utf8'));
}

test('K187 空 home 读出一张可读的空表，且不创建文件', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const read = await readSources(dir);
    assert.deepEqual(read, { sources: [], hiddenBuiltins: [], readable: true }, '缺文件就是空表且可读');
    const entries = await readdir(dir);
    assert.deepEqual(entries, [], '读不落盘');
  } finally {
    await cleanup();
  }
});

test('K187 写读往返：只存七个字段、数组序即添加序、schemaVersion 1', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const first = recordOf('acme/skills', 1000);
    const second = recordOf('https://github.com/acme/skills/tree/dev', 2000);
    const third = recordOf('https://example.com/tools/repo.git', 3000);
    await writeSources(dir, { sources: [first, second, third] });

    const doc = await ledgerOnDisk(dir);
    assert.equal(doc.schemaVersion, SOURCE_SCHEMA_VERSION, '落盘 schemaVersion 是 1');
    assert.equal(SOURCE_SCHEMA_VERSION, 1, 'schemaVersion 值就是 1');
    assert.equal(doc.sources.length, 3, '三条都在');
    assert.deepEqual(doc.sources.map((entry) => entry.id), [first.id, second.id, third.id], '数组序即添加序');
    assert.equal(doc.sources[1].ref, 'dev', 'ref 入盘');
    for (const entry of doc.sources) {
      assert.deepEqual(
        Object.keys(entry).sort(),
        ['addedAt', 'id', 'kind', 'owner', 'ref', 'subdir', 'url'],
        '每条只存七键（kind 缺省 git 也显式落盘），label / address 不落盘',
      );
    }

    const back = await readSources(dir);
    assert.equal(back.readable, true, '写出的表可读');
    assert.deepEqual(back.sources, [first, second, third], '读回逐字段一致');
  } finally {
    await cleanup();
  }
});

test('K187 坏条目与坏 id 丢弃：手改过的表只留能自证的记录', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const good = recordOf('acme/skills', 1000);
    const other = recordOf('https://github.com/acme/other', 2000);
    await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1,
      sources: [
        good,
        { ...other, id: 'src-000000000000' }, // id 与地址不符（手改 widening）
        { ...other, url: '' }, // 没有地址
        { ...other, url: 'https://127.0.0.1/x.git' }, // 私网地址
        { ...other, id: 'not-an-id' }, // id 形状不对
        { ...other, id: 'src-XYZ000000000' }, // 大写十六进制
        null,
        'str',
        [other],
        { ...other, addedAt: 'yesterday' }, // addedAt 不是数字
        { ...other, ref: 'dev' }, // GitHub 记录带 ref 但 url 未写 /tree/…（规范不一致）
      ],
    }), 'utf8');

    const read = await readSources(dir);
    assert.equal(read.readable, true, '整份 JSON 可解析就还是可读');
    assert.equal(read.sources.length, 2, '只留 good 与 addedAt 归一后的 other');
    assert.equal(read.sources[0].id, good.id, '好记录原样');
    assert.equal(read.sources[1].id, other.id, 'bad addedAt 不妨碍 id 自证');
    assert.equal(read.sources[1].addedAt, 0, 'addedAt 不是数字降级 0');
    assert.equal(read.sources.some((entry) => entry.id === 'src-000000000000'), false, '伪造 id 被丢');
  } finally {
    await cleanup();
  }
});

test('K187 手改 owner 不能放宽身份：owner 从地址重算', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const good = recordOf('acme/skills');
    await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1,
      sources: [{ ...good, owner: 'someone-else' }],
    }), 'utf8');
    const read = await readSources(dir);
    assert.equal(read.sources.length, 1, 'id 自证通过');
    assert.equal(read.sources[0].owner, 'acme', 'owner 由地址重算，不采信文件里的值');
  } finally {
    await cleanup();
  }
});

test('K187 未知 schemaVersion / 坏 JSON / 非对象文档：降级空表并标不可读，绝不抛', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
    const good = recordOf('acme/skills');
    const cases = [
      ['未知 schemaVersion', JSON.stringify({ schemaVersion: 2, sources: [good] })],
      ['缺 schemaVersion', JSON.stringify({ sources: [good] })],
      ['坏 JSON', '{not json'],
      ['数组顶层', JSON.stringify([good])],
      ['字符串顶层', '"hello"'],
    ];
    for (const [label, text] of cases) {
      await writeFile(sourceFile(dir), text, 'utf8');
      const read = await readSources(dir);
      assert.deepEqual(read, { sources: [], hiddenBuiltins: [], readable: false }, `${label} 降级空表并标不可读`);
    }
    // 可解析且 schemaVersion 对、但 sources 不是数组：仍是可读的空表。
    await writeFile(sourceFile(dir), JSON.stringify({ schemaVersion: 1, sources: 'nope' }), 'utf8');
    assert.deepEqual(await readSources(dir), { sources: [], hiddenBuiltins: [], readable: true }, 'sources 不是数组按空表读');
  } finally {
    await cleanup();
  }
});

test('K187 上限 20：读侧截断、写侧截断、重复 id 只留首条', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const many = [];
    for (let index = 0; index < MAX_CUSTOM_SOURCES + 5; index += 1) {
      many.push(recordOf(`https://github.com/acme/skill-repo-${index}`, index));
    }
    const written = await writeSources(dir, { sources: many });
    assert.equal(MAX_CUSTOM_SOURCES, 20, '上限是 20');
    assert.equal(written.length, 20, '写侧截到 20');
    const read = await readSources(dir);
    assert.equal(read.sources.length, 20, '读侧也是 20');
    assert.equal(read.sources[19].id, many[19].id, '留下的是前 20 条');

    // 手改文件塞 25 条：读侧同样截到 20。
    await writeFile(sourceFile(dir), JSON.stringify({ schemaVersion: 1, sources: many }), 'utf8');
    assert.equal((await readSources(dir)).sources.length, 20, '读侧对超限文件也截断');

    // 同一个 id 出现两次：只留第一条（首条 addedAt 胜出）。
    const dup = recordOf('acme/skills', 111);
    const dupLater = { ...dup, addedAt: 999 };
    await writeFile(sourceFile(dir), JSON.stringify({ schemaVersion: 1, sources: [dup, dupLater] }), 'utf8');
    const deduped = await readSources(dir);
    assert.equal(deduped.sources.length, 1, '重复 id 只留一条');
    assert.equal(deduped.sources[0].addedAt, 111, '留首条');
  } finally {
    await cleanup();
  }
});

test('K188 写入是原子替换：目录里不留临时文件、旧内容在写失败时原样保留', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const first = recordOf('acme/skills', 1000);
    const second = recordOf('https://github.com/acme/other', 2000);
    await writeSources(dir, { sources: [first] });
    const before = await readFile(sourceFile(dir), 'utf8');

    await writeSources(dir, { sources: [first, second] });
    const names = await readdir(join(dir, 'dsh-skill-panel'));
    assert.deepEqual(names, ['sources.json'], '临时文件写后即消失，目录只剩 sources.json');

    // Make the directory read-only: the temp file cannot be created, so the old ledger must
    // survive byte for byte and the failure must be the market's own save code.
    await chmod(join(dir, 'dsh-skill-panel'), 0o500);
    try {
      await assert.rejects(
        writeSources(dir, { sources: [second] }),
        (error) => error?.code === 'E_SOURCE_SAVE_FAILED',
        '写不进去时抛 E_SOURCE_SAVE_FAILED',
      );
      const after = await readFile(sourceFile(dir), 'utf8');
      assert.notEqual(after, before, '前置：第二次写确实落盘过');
      assert.deepEqual(
        JSON.parse(after).sources.map((entry) => entry.id),
        [first.id, second.id],
        '失败的写没有破坏已有文件',
      );
      assert.deepEqual(await readdir(join(dir, 'dsh-skill-panel')), ['sources.json'], '失败的写不留临时文件');
    } finally {
      await chmod(join(dir, 'dsh-skill-panel'), 0o755);
    }
  } finally {
    await cleanup();
  }
});

test('K188 无凭据字段：记录与整份文件都不带任何凭据形状的键或值', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const record = recordOf('https://github.com/acme/skills/tree/dev/skills/pdf');
    // A hand-edited record carrying extra fields: only the seven schema keys survive.
    await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1,
      sources: [{ ...record, token: 'ghp_secret', password: 'hunter2', username: 'acme', credential: 'x' }],
    }), 'utf8');
    const read = await readSources(dir);
    assert.deepEqual(
      Object.keys(read.sources[0]).sort(),
      ['addedAt', 'id', 'kind', 'owner', 'ref', 'subdir', 'url'],
      '读侧只保留七键（含 kind）',
    );

    await writeSources(dir, { sources: [{ ...record, token: 'ghp_secret', auth: 'Bearer x' }] });
    const text = await readFile(sourceFile(dir), 'utf8');
    for (const word of ['token', 'password', 'username', 'credential', 'auth', 'ghp_secret', 'hunter2', 'Bearer']) {
      assert.equal(text.includes(word), false, `落盘文本不含 ${word}`);
    }
    assert.equal(/https:\/\/[^"]*@/.test(text), false, '没有 https://user@host 形态');
  } finally {
    await cleanup();
  }
});

test('K187 writeSources 收原始数组与 {sources} 两种入参；非数组按空表写', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const first = recordOf('acme/skills', 1000);
    await writeSources(dir, [first]);
    assert.deepEqual((await readSources(dir)).sources, [first], '原始数组入参可写');

    await writeSources(dir, { schemaVersion: 1, sources: [first] });
    assert.deepEqual((await readSources(dir)).sources, [first], '{sources} 文档入参可写');

    await writeSources(dir, { nope: true });
    assert.deepEqual((await readSources(dir)).sources, [], '既非数组也非 {sources} 时写空表');
    await writeSources(dir, null);
    assert.deepEqual((await ledgerOnDisk(dir)).sources, [], 'null 同样写空表');
  } finally {
    await cleanup();
  }
});

test('K187 normalizeSourceRecord 逐条判：非对象 / 通用主机带 ref / GitHub 只写 ref 字段却不写 /tree', () => {
  assert.equal(normalizeSourceRecord(null), null, 'null');
  assert.equal(normalizeSourceRecord([]), null, '数组');
  assert.equal(normalizeSourceRecord('acme/skills'), null, '字符串');
  const generic = { ...recordOf('https://example.com/tools/repo.git'), ref: 'dev' };
  assert.equal(normalizeSourceRecord(generic), null, '通用主机记录不能带 ref');
  const mismatchedRef = {
    ...recordOf('acme/skills'),
    ref: 'dev',
  };
  assert.equal(normalizeSourceRecord(mismatchedRef), null, 'GitHub 记录的 url 未写 /tree 却带 ref，与规范不符');
  const ok = recordOf('https://github.com/acme/skills/tree/dev/skills/pdf');
  assert.deepEqual(normalizeSourceRecord(ok), ok, '规范记录原样归一');
});

test('K199 hiddenBuiltins：读侧缺省 []、去重、非法丢弃；写侧恒带该字段且只留两个内置 id', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    await writeSources(dir, { sources: [] });
    const bare = await ledgerOnDisk(dir);
    assert.deepEqual(bare.hiddenBuiltins, [], '缺省 []');
    assert.deepEqual((await readSources(dir)).hiddenBuiltins, [], '读回也是 []');

    await writeSources(dir, { sources: [], hiddenBuiltins: ['skillhub', 'skillhub', 'nope', 'clawhub', 7, null] });
    assert.deepEqual((await ledgerOnDisk(dir)).hiddenBuiltins, ['skillhub', 'clawhub'], '去重、非法丢弃、保输入序');
    // 写侧照写，读侧对「没有自定义源且两个内置源全隐藏」做只读兜底（K221）：skillhub 恢复可见。
    assert.deepEqual(
      (await readSources(dir)).hiddenBuiltins,
      ['clawhub'],
      '无自定义源时读回不含 skillhub（写盘仍是两份，兜底只在内存）',
    );
    // 有自定义源兜底时两个内置源可以同时隐藏，读回与写盘逐字一致。
    await writeSources(dir, { sources: [recordOf('acme/skills', 1000)], hiddenBuiltins: ['skillhub', 'clawhub'] });
    const withCustom = await readSources(dir);
    assert.equal(withCustom.sources.length, 1, '前置：有一条自定义源兜底');
    assert.deepEqual(withCustom.hiddenBuiltins, ['skillhub', 'clawhub'], '有自定义源时两内置可同时隐藏、读回一致');

    // 手改文件：非数组 / 非法值 一律降级为 []。
    await writeFile(sourceFile(dir), JSON.stringify({ schemaVersion: 1, hiddenBuiltins: 'skillhub', sources: [] }), 'utf8');
    assert.deepEqual((await readSources(dir)).hiddenBuiltins, [], '非数组降级 []');
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1, hiddenBuiltins: ['unknown', 'clawhub', 'clawhub', 1], sources: [],
    }), 'utf8');
    assert.deepEqual((await readSources(dir)).hiddenBuiltins, ['clawhub'], '只留合法内置 id 且去重');

    // Phase 1 文件（无 hiddenBuiltins / 无 kind）：照读，kind 归一为 git。
    const p1 = recordOf('acme/skills', 1000);
    delete p1.kind;
    await writeFile(sourceFile(dir), JSON.stringify({ schemaVersion: 1, sources: [p1] }), 'utf8');
    const fromPhase1 = await readSources(dir);
    assert.equal(fromPhase1.readable, true, 'Phase 1 文件可读');
    assert.equal(fromPhase1.sources[0].kind, 'git', '缺 kind 归一为 git');
    assert.equal(fromPhase1.sources[0].id, p1.id, 'id 不变');
    assert.deepEqual(fromPhase1.hiddenBuiltins, [], '缺 hiddenBuiltins 归一为 []');
  } finally {
    await cleanup();
  }
});

test('K221 可见来源不空：sources 为空且两个内置源都隐藏时，readSources 自动恢复 skillhub 可见', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    // ① 手改 / 旧文件：sources 为空数组、hiddenBuiltins 写了两个内置源。
    await mkdir(join(dir, 'dsh-skill-panel'), { recursive: true });
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1,
      sources: [],
      hiddenBuiltins: ['skillhub', 'clawhub'],
    }), 'utf8');
    const emptyList = await readSources(dir);
    assert.equal(emptyList.readable, true, '文件仍可读');
    assert.deepEqual(emptyList.sources, [], '自定义源列表不变');
    assert.deepEqual(
      emptyList.hiddenBuiltins,
      ['clawhub'],
      '自动恢复首个内置源 skillhub 可见（返回的 hiddenBuiltins 不含 skillhub）',
    );

    // ② 唯一一条自定义源记录损坏被丢弃 ⇒ 等同于没有自定义源，同样恢复 skillhub。
    const good = recordOf('acme/skills', 1000);
    const handEdited = JSON.stringify({
      schemaVersion: 1,
      sources: [{ ...good, id: 'src-000000000000' }],
      hiddenBuiltins: ['skillhub', 'clawhub'],
    });
    await writeFile(sourceFile(dir), handEdited, 'utf8');
    const droppedOne = await readSources(dir);
    assert.deepEqual(droppedOne.sources, [], '损坏的自定义源被丢弃');
    assert.deepEqual(droppedOne.hiddenBuiltins, ['clawhub'], '唯一自定义源不可用 ⇒ 同样恢复 skillhub 可见');

    // ③ 兜底只在内存：读完之后磁盘文本逐字节不变（两份 hiddenBuiltins 与那条记录都原样留着）。
    assert.equal(await readFile(sourceFile(dir), 'utf8'), handEdited, '兜底不反向写盘：文件文本逐字节不变');

    // ④ 有任意一条可用的自定义源时不兜底，两个内置源保持隐藏。
    await writeSources(dir, { sources: [good], hiddenBuiltins: ['skillhub', 'clawhub'] });
    const withCustom = await readSources(dir);
    assert.deepEqual(withCustom.sources, [good], '自定义源可用');
    assert.deepEqual(withCustom.hiddenBuiltins, ['skillhub', 'clawhub'], '有自定义源兜底时两内置保持隐藏');

    // ⑤ 只隐藏一个内置源时不兜底（可见列表本来就非空）。
    await writeSources(dir, { sources: [], hiddenBuiltins: ['clawhub'] });
    assert.deepEqual((await readSources(dir)).hiddenBuiltins, ['clawhub'], '只隐藏 clawhub ⇒ 原样返回');
    await writeSources(dir, { sources: [], hiddenBuiltins: ['skillhub'] });
    assert.deepEqual((await readSources(dir)).hiddenBuiltins, ['skillhub'], '只隐藏 skillhub ⇒ 原样返回');
  } finally {
    await cleanup();
  }
});

test('K199 kind:json 记录 round-trip：id 由索引 URL 重算、ref/subdir 恒空、非法 kind 丢弃', async () => {
  const { dir, cleanup } = await tempDir();
  try {
    const jsonUrl = 'https://agentskills.io/.well-known/agent-skills/index.json';
    const jsonRecord = jsonRecordOf(jsonUrl, 1500);
    const gitRecord = recordOf('acme/skills', 1000);
    await writeSources(dir, { sources: [gitRecord, jsonRecord], hiddenBuiltins: ['clawhub'] });
    const doc = await ledgerOnDisk(dir);
    assert.equal(doc.sources.length, 2, '两种 kind 共存');
    assert.deepEqual(doc.sources[1], jsonRecord, 'json 记录逐字段落盘（id/url/owner/ref/subdir/addedAt）');
    const back = await readSources(dir);
    assert.deepEqual(back.sources, [gitRecord, jsonRecord], '读回逐字段一致');
    assert.deepEqual(back.hiddenBuiltins, ['clawhub'], 'hiddenBuiltins 同时往返');

    // 手改：kind 非法整条丢弃；json 记录带 ref 丢弃；id 与 url 不符丢弃。
    await writeFile(sourceFile(dir), JSON.stringify({
      schemaVersion: 1,
      sources: [
        { ...jsonRecord, kind: 'zip' },
        { ...jsonRecord, ref: 'dev' },
        { ...jsonRecord, id: 'src-000000000000' },
        { ...jsonRecord, url: 'https://agentskills.io/index.json', id: jsonSourceIdOf('https://agentskills.io/index.json') },
      ],
    }), 'utf8');
    const filtered = await readSources(dir);
    assert.equal(filtered.sources.length, 1, '只有最后一条自洽');
    assert.equal(filtered.sources[0].url, 'https://agentskills.io/index.json', '保留下来的就是那条自洽记录');
    assert.equal(filtered.sources[0].owner, 'agentskills.io', 'owner 由 url 主机重算');
  } finally {
    await cleanup();
  }
});
