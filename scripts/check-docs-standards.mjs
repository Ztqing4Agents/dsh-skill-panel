#!/usr/bin/env node
/**
 * check-docs.mjs —— dev-docs-standards 的文档门禁参考实现（G1–G14）。
 *
 * 零第三方依赖：只用 Node 18+ 内置模块（node:fs / node:path /
 * node:child_process），纯 ESM。运行时只在本文件；自测夹具与用例在仓库根
 * `tests/dev-docs-standards/check-docs.selftest.mjs`（不随技能包发布），由
 * `--selftest` 动态加载；业务仓只 vendored 本文件时 --selftest 提示并退出 1。
 *
 * CLI：
 *   node scripts/check-docs.mjs [--root <dir>] [--json] [--selftest] [--help]
 *
 *   --root <dir>   被检查的仓库根，默认 process.cwd()
 *   --json         输出 { red, warn, skip } 三个数组，元素为 {file,line,gate,message}
 *   --selftest     动态加载 tests/dev-docs-standards/check-docs.selftest.mjs 跑内置
 *                  自测（在 os.tmpdir() 建临时夹具），不检查任何真实仓库；兼容同目录旧布局
 *   --help         打印用法
 *
 * 退出码：有任何 red → 1；否则 0。参数错误 → 2。
 *
 * 本文件分四段：常量 / 解析 / 各闸 / 报告；自测在 check-docs.selftest.mjs。
 * 改门禁时先看 LIMITS 与 GATES。
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/* ============================================================================
 * 一、常量
 * ==========================================================================*/

/**
 * 所有「数字型判据」的唯一出处（文档里「阈值集中在 LIMITS」即指本节）。
 *
 * 行数阈值（agents / readme / boardTodo / boardTotal / boardDoneWindow）、
 * 字节阈值（agentsBytes / contractBytes / specBytes / referenceBytes）与单行长度阈值
 * （maxLineLength）可被仓库根 `.docs-standards.json` 的 `limits` 覆盖（非法值忽略、回退默认）；
 * `headerCap` 与 `referenceStaleDays` 是规范本身的固定档位，不可配置。
 */
const LIMITS = Object.freeze({
  /** AGENTS.md 行数上限（G10，warn）。 */
  agents: 100,
  /** AGENTS.md 字节数上限，UTF-8（G10，warn）。 */
  agentsBytes: 6144,
  /** README.md 行数上限（G13，warn）。 */
  readme: 120,
  /** 看板待办表行数上限（G12，warn）。 */
  boardTodo: 12,
  /** 看板全文行数上限（G12，warn）。 */
  boardTotal: 70,
  /** 看板活跃「已完成」表保留窗口，超出该归档（G12，warn）。 */
  boardDoneWindow: 12,
  /** 契约字节数上限，UTF-8（G11，warn）；对应 limits.contractBytes。 */
  contractBytes: 15360,
  /** 规范字节数上限，UTF-8（G11，warn）；对应 limits.specBytes。 */
  specBytes: 20480,
  /** 参考字节数上限，UTF-8（G11，warn）；对应 limits.referenceBytes。 */
  referenceBytes: 30720,
  /** 正文/表格单行长度上限（Unicode 码点，剥围栏与纯 URL 后计；G10/G11，warn）。 */
  maxLineLength: 400,
  /** 头注 `规模上限:` 的合法取值，按 `类型:` 分档（G3 判红 / G11 判超限，warn）。 */
  headerCap: Object.freeze({ 契约: 300, 规范: 400, 参考: 600 }),
  /** 参考类 `采集日期` 的保鲜天数，超过只告警（G5，warn）。 */
  referenceStaleDays: 180,
});

/**
 * 闸号与名称的唯一出处。闸号 G1–G14 是稳定契约（输出里只用这个号），
 * severity 标出该闸的主判据颜色：red / warn / mixed（同闸内两种都有）。
 */
const GATES = Object.freeze({
  G1: { title: '文件白名单', severity: 'red' },
  G2: { title: '头注完备', severity: 'red' },
  G3: { title: '头注取值', severity: 'red' },
  G4: { title: '必填章节', severity: 'red' },
  G5: { title: '参考类时效', severity: 'mixed' },
  G6: { title: 'CHANGELOG 结构', severity: 'red' },
  G7: { title: '指路坐标存活', severity: 'red' },
  G8: { title: '引用可达', severity: 'red' },
  G9: { title: '零行号', severity: 'red' },
  G10: { title: 'AGENTS 体量', severity: 'warn' },
  G11: { title: '文档体量', severity: 'warn' },
  G12: { title: '工作现场一致性', severity: 'mixed' },
  G13: { title: 'README 体量与描述', severity: 'warn' },
  G14: { title: '计数与承诺词', severity: 'mixed' },
});

/** 枚举与固定词表（不是阈值，但同样只能有一处真源）。 */
const ENUMS = Object.freeze({
  /** G2/G3/G4：头注 `类型:` 的合法取值。 */
  types: Object.freeze(['契约', '规范', '参考']),
  /** 头注豁免文件（按 basename 精确匹配）。 */
  headerExempt: Object.freeze(['README.md', 'AGENTS.md', 'CHANGELOG.md']),
  /** G2：头注必填键——规范正文是五键（类型 + 这四键）。 */
  headerRequired: Object.freeze(['读者', '真源', '更新触发', '规模上限']),
  /** G2：参考类额外必填键。 */
  headerReferenceRequired: Object.freeze(['采集日期', '来源版本']),
  /** G4：契约「范围说明」的二级标题前缀（`## 范围`）；否则要看首个 `##` 前的导语正文。 */
  contractScopePrefix: '范围',
  /** G4：契约「验收/验证入口」的二级标题前缀（`## 验收…` 或 `## 验证…`）。 */
  contractVerifyHeadingPrefixes: Object.freeze(['验收', '验证']),
  /** G4：`真源:` 头注里可证明「可执行验证」的命令名（行内代码开头，或后接 ASCII 参数）。 */
  contractVerifyCommands: Object.freeze(['npm', 'npx', 'pnpm', 'yarn', 'node', 'pytest', 'vitest', 'curl', 'go', 'cargo', 'make', 'just', 'python', 'python3', 'uv', 'bash', 'sh']),
  /** G4：`真源:` 里可证明「可执行验证」的校验/测试脚本文件名主干关键词（需搭配脚本扩展名）。 */
  contractVerifyScriptKeywords: Object.freeze(['verify', 'validate', 'check', 'test', 'spec', 'selftest', 'lint', 'audit', 'gate']),
  /** G12：待办 / 挂起表表头（列名固定，顺序固定）。 */
  boardTodoHeader: Object.freeze(['ID', 'P', '事项', '状态', '下一步', '依据', '最后动']),
  /** G12：已完成表表头（归档区沿用同一套）。 */
  boardDoneHeader: Object.freeze(['ID', '完成于', '一件事', 'commit']),
  /** G12：优先级取值。 */
  priority: Object.freeze(['P0', 'P1', 'P2']),
  /** G12：状态取值（「完成」不在其中——完成＝换表）。 */
  status: Object.freeze(['待开始', '进行中', '挂起', '待评审']),
  /** G12：`下一步` 禁用词——命中即不可执行。 */
  nextStepBanned: Object.freeze(['同上', '待定', '看情况', '继续优化']),
  /** G12：`依据` 禁用词——坐标不能是散文。 */
  basisBanned: Object.freeze(['见上文']),
  /** G6：CHANGELOG 的 `###` 类别白名单。 */
  changelogCategories: Object.freeze([
    'Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security',
  ]),
});

/**
 * 内置默认配置（`.docs-standards.json` 缺省时用）。
 * 注意 `whitelist` 没有默认值：白名单必须由仓库显式声明，否则 G1 记 skip 而不是瞎猜。
 */
const DEFAULT_CONFIG = Object.freeze({
  idPrefixes: Object.freeze(['U', 'M', 'V', 'D']),
  descriptionSource: 'package.json',
});

/** 配置文件名（仓库根）。 */
const CONFIG_NAME = '.docs-standards.json';

/** G2/G13 豁免的多语言 README 文件名（根平铺）。 */
const LOCALIZED_README_RE = /^README\.[A-Za-z0-9_-]+\.md$/;

/** 工作现场（不入库，存在即校验、不存在即跳过）。 */
const WORK_DIR = '.agents/work';
const BOARD_REL = `${WORK_DIR}/BOARD.md`;
const BOARD_ARCHIVE_REL = `${WORK_DIR}/BOARD-archive.md`;

/**
 * G11 字节阈值的配置键：按头注 `类型:` 取对应档位（`limits` 里的键名）。
 * 类型未知（无头注 / 非法取值）时不做字节判定，交给 G2 判红。
 */
const BYTE_LIMIT_KEYS = Object.freeze({
  契约: 'contractBytes',
  规范: 'specBytes',
  参考: 'referenceBytes',
});

/* ============================================================================
 * 二、解析
 * ==========================================================================*/

/**
 * 解析命令行参数。
 * @param {string[]} argv process.argv.slice(2)
 * @returns {{root: string, json: boolean, selftest: boolean, help: boolean}}
 */
function parseArgs(argv) {
  const opts = {
    root: process.cwd(), json: false, selftest: false, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--root 需要一个目录参数');
      opts.root = path.resolve(value);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      const value = arg.slice('--root='.length);
      if (!value) throw new Error('--root 需要一个目录参数');
      opts.root = path.resolve(value);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--selftest') {
      opts.selftest = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`未知参数：${arg}（见 --help）`);
    }
  }
  return opts;
}

/** 用法文本。 */
function usage() {
  return [
    '用法: node scripts/check-docs.mjs [--root <dir>] [--json] [--selftest] [--help]',
    '',
    '  --root <dir>   被检查的仓库根，默认当前目录',
    '  --json         机器可读输出 {red,warn,skip}',
    '  --selftest     动态加载自测文件跑内置自测（临时夹具仓库），不检查真实仓库；优先仓库根',
    '                 tests/dev-docs-standards/check-docs.selftest.mjs，兼容同目录旧布局；',
    '                 两处皆无（业务仓仅 vendored 本文件）时提示并退出 1',
    '  --help         打印本用法（含闸清单）',
    '',
    `闸清单: ${Object.keys(GATES).join(' ')}`,
    ...Object.entries(GATES).map(([id, meta]) => `  ${id} ${meta.title}（${meta.severity}）`),
    '  G0 环境与不可判定（git 不可用 → skip；文件读不到 / 配置解析失败 → red），skip 不计入 red/warn',
    '',
    '输出契约: <相对路径>:<行号> G<n> <red|warn> <一句话原因>',
    '          docs-standards: <red> red, <warn> warn, <skip> skip',
    '退出码:   有 red → 1，否则 0；参数错误 → 2',
    '文件组成: 源仓 scripts/check-docs.mjs（运行时门禁）+ tests/dev-docs-standards/check-docs.selftest.mjs（--selftest 夹具与用例）；业务仓只复制前者',
  ].join('\n');
}

/**
 * 带 `throwIfNoEntry: false` 的 stat，缺路径与异常都收敛成 null。
 * 关键：目录也返回 Stat，调用方必须自己看 isFile()——`wip/U1-x.md/` 这类
 * 「以 .md 结尾的目录」就是靠这里被挡在读取之前，绝不会 readFileSync 抛 EISDIR。
 * @param {string} absPath
 * @returns {fs.Stats|null}
 */
function statSafe(absPath) {
  try {
    return fs.statSync(absPath, { throwIfNoEntry: false }) || null;
  } catch {
    return null;
  }
}

/**
 * 同步执行 git（cwd = root，输出统一是 root 相对路径）。
 * git 不可用时返回 ok:false，调用方降级为文件系统遍历。
 * @param {string} root
 * @param {string[]} args
 * @param {string} [input]
 * @returns {{ok: boolean, status: number, stdout: string, stderr: string}}
 */
function runGit(root, args, input) {
  try {
    const res = spawnSync('git', ['-C', root, ...args], {
      input,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    });
    if (res.error) {
      return { ok: false, status: -1, stdout: '', stderr: String(res.error.message) };
    }
    return {
      ok: res.status === 0,
      status: typeof res.status === 'number' ? res.status : -1,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
    };
  } catch (err) {
    return { ok: false, status: -1, stdout: '', stderr: String(err && err.message) };
  }
}

/**
 * 读取仓库根配置。字段全部可选，缺省落内置默认值。
 * whitelist 例外：只有配置文件里真的写了 whitelist，G1 才可判；否则 G1 skip。
 * @param {string} root
 * @returns {object} 归一化后的配置信息
 */
function loadConfig(root) {
  const abs = path.join(root, CONFIG_NAME);
  const stat = statSafe(abs);
  const info = {
    present: Boolean(stat && stat.isFile()),
    path: CONFIG_NAME,
    error: null,
    hasWhitelist: false,
    whitelist: null,
    hasExclude: false,
    exclude: [],
    disabledGates: new Set(),
    workDir: WORK_DIR,
    agentFile: 'AGENTS.md',
    changelogFiles: ['CHANGELOG.md', 'changelogs/*.md'],
    lines: [],
    idPrefixes: [...DEFAULT_CONFIG.idPrefixes],
    limits: {
      agents: LIMITS.agents,
      agentsBytes: LIMITS.agentsBytes,
      readme: LIMITS.readme,
      boardTodo: LIMITS.boardTodo,
      boardTotal: LIMITS.boardTotal,
      boardDoneWindow: LIMITS.boardDoneWindow,
      contractBytes: LIMITS.contractBytes,
      specBytes: LIMITS.specBytes,
      referenceBytes: LIMITS.referenceBytes,
      maxLineLength: LIMITS.maxLineLength,
    },
    descriptionSource: DEFAULT_CONFIG.descriptionSource,
  };
  if (!info.present) return info;

  let text = '';
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (err) {
    info.error = `读不到 ${CONFIG_NAME}：${err && err.code ? err.code : err}`;
    return info;
  }
  info.lines = text.split('\n');

  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    info.error = `${CONFIG_NAME} 不是合法 JSON：${err && err.message}`;
    return info;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    info.error = `${CONFIG_NAME} 顶层必须是对象`;
    return info;
  }

  if (Array.isArray(raw.whitelist)) {
    const list = raw.whitelist.filter((x) => typeof x === 'string' && x.trim() !== '');
    if (list.length > 0) {
      info.hasWhitelist = true;
      info.whitelist = list.map((x) => x.trim());
    }
  }
  if (Array.isArray(raw.exclude)) {
    const list = raw.exclude.filter((x) => typeof x === 'string' && x.trim() !== '');
    if (list.length > 0) {
      info.hasExclude = true;
      info.exclude = list.map((x) => x.trim());
    }
  }
  if (Array.isArray(raw.idPrefixes)) {
    const list = raw.idPrefixes.filter((x) => typeof x === 'string' && /^[A-Z]+$/.test(x.trim()));
    if (list.length > 0) info.idPrefixes = list.map((x) => x.trim());
  }
  if (raw.limits && typeof raw.limits === 'object' && !Array.isArray(raw.limits)) {
    for (const key of Object.keys(info.limits)) {
      const value = raw.limits[key];
      // 只接受正的有限数字：字符串（哪怕是 "20"）、0 / 负数、null、布尔、NaN、Infinity 一律忽略，
      // 回退到已写入 info.limits 的内置默认值；向下取整后仍须 > 0（0.5 这类小数不会变成 0 的极限值）。
      if (Number.isFinite(value) && value > 0) {
        const floored = Math.floor(value);
        if (floored > 0) info.limits[key] = floored;
      }
    }
  }
  if (Array.isArray(raw.disabledGates)) {
    for (const item of raw.disabledGates) {
      if (typeof item === 'string' && /^G\d+$/i.test(item.trim())) {
        info.disabledGates.add(item.trim().toUpperCase());
      }
    }
  }
  if (Array.isArray(raw.changelogFiles)) {
    const list = raw.changelogFiles.filter((x) => typeof x === 'string' && x.trim() !== '');
    info.changelogFiles = list.map((x) => normalizeRelPath(x.trim()));
  }
  if (typeof raw.agentFile === 'string' && raw.agentFile.trim() !== '') {
    info.agentFile = normalizeRelPath(raw.agentFile);
  }
  if (raw.workDir === null || raw.workDir === '') {
    info.workDir = null;
  } else if (typeof raw.workDir === 'string' && raw.workDir.trim() !== '') {
    info.workDir = normalizeRelPath(raw.workDir).replace(/\/+$/, '');
  }
  if (raw.descriptionSource === null || raw.descriptionSource === '') {
    info.descriptionSource = null;
  } else if (typeof raw.descriptionSource === 'string' && raw.descriptionSource.trim() !== '') {
    info.descriptionSource = raw.descriptionSource.trim();
  }
  return info;
}

/**
 * 递归收集 markdown 文件（git 不可用时的降级路径）。
 * @param {string} root
 * @param {number} [depth]
 * @returns {string[]} root 相对 POSIX 路径
 */
function walkMarkdown(root, depth = 0) {
  if (depth > 12) return [];
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const abs = path.join(root, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      const st = statSafe(abs);
      isDir = Boolean(st && st.isDirectory());
      isFile = Boolean(st && st.isFile());
    }
    if (isDir) {
      out.push(...walkMarkdown(abs, depth + 1));
    } else if (isFile && entry.name.endsWith('.md')) {
      out.push(abs);
    }
  }
  return out;
}

/**
 * 批量问 git 哪些路径被 ignore（`.agents/**` 之外的第二道兜底）。
 * @param {string} root
 * @param {string[]} rels
 * @returns {Set<string>}
 */
function ignoredPaths(root, rels) {
  const set = new Set();
  if (rels.length === 0) return set;
  const res = runGit(root, ['check-ignore', '-z', '--stdin'], `${rels.join('\0')}\0`);
  // 退出码 1 = 一个都没被 ignore；128 = 不在 git 仓库 / 参数错 → 无法判定就不排除
  if (res.status !== 0 && res.status !== 1) return set;
  for (const item of res.stdout.split('\0')) {
    if (item) set.add(item);
  }
  return set;
}

/**
 * 建立上下文：配置 + 待检查文件清单 + 文档缓存。
 * @param {string} root 绝对路径
 * @returns {object}
 */
function buildContext(root) {
  const config = loadConfig(root);
  const ctx = {
    root,
    config,
    docs: new Map(),
    files: [],
    fileSource: 'walk',
    gitAvailable: false,
    scopeNote: null,
    report: createReport(),
  };

  // 仓库里的 md 都算（含未跟踪）：新建的坏文档不能因为「还没 git add」就对全闸隐形
  // （这正是「新建文档必须同批改白名单`」那条摩擦成立的前提）
  const tracked = runGit(root, ['ls-files', '-z', '--', '*.md']);
  const untracked = runGit(root, ['ls-files', '-z', '-o', '--exclude-standard', '--', '*.md']);
  let rels;
  if (tracked.ok) {
    ctx.gitAvailable = true;
    ctx.fileSource = 'git';
    rels = [
      ...tracked.stdout.split('\0').filter(Boolean),
      ...untracked.stdout.split('\0').filter(Boolean),
    ];
  } else {
    ctx.scopeNote = `git ls-files 不可用（${tracked.stderr.trim() || 'not a git repo'}），降级为文件系统遍历`;
    rels = walkMarkdown(root).map((abs) => toRel(ctx, abs));
  }

  const deduped = new Set();
  for (const rel of rels) {
    const norm = rel.split(path.sep).join('/');
    if (!norm.endsWith('.md')) continue;
    if (norm.startsWith('.agents/') || norm === '.agents') continue;
    if (config.workDir && (norm.startsWith(`${config.workDir}/`) || norm === config.workDir)) continue;
    if (norm.split('/').includes('.git')) continue;
    deduped.add(norm);
  }
  const candidate = [...deduped].sort();
  const ignored = ignoredPaths(root, candidate);
  // exclude：整组文件不进任何闸，用来放「仓库里夹带的产品内容」（如技能 bundle）。
  // 别用 whitelist 代替——whitelist 只回答「这份文档允不允许存在」，进白名单仍要过 G2–G14。
  const excludeRes = config.hasExclude ? config.exclude.map((raw) => globToRegExp(raw)) : [];
  ctx.files = candidate.filter(
    (rel) => !ignored.has(rel) && !excludeRes.some((re) => re.test(rel)),
  );
  return ctx;
}

/**
 * 绝对路径转 root 相对 POSIX 路径。
 * @param {object} ctx
 * @param {string} absPath
 * @returns {string}
 */
function toRel(ctx, absPath) {
  return path.relative(ctx.root, absPath).split(path.sep).join('/');
}

/**
 * 只读一次文件，缓存解析结果。非文件条目（目录 / 坏软链）不抛异常，标记 missing。
 * @param {object} ctx
 * @param {string} rel root 相对 POSIX 路径
 * @returns {object} doc
 */
function getDoc(ctx, rel) {
  const cached = ctx.docs.get(rel);
  if (cached) return cached;

  const abs = path.join(ctx.root, rel);
  const stat = statSafe(abs);
  if (!stat || !stat.isFile()) {
    const missingDoc = {
      rel,
      abs,
      missing: true,
      reason: stat ? 'not-a-file' : 'missing',
      text: '',
      lines: [],
      masked: [],
      headings: [],
      headerNote: new Map(),
      rawType: null,
      type: null,
      badType: null,
      lineCount: 0,
    };
    ctx.docs.set(rel, missingDoc);
    return missingDoc;
  }

  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch (err) {
    const code = (err && err.code) || 'read-error';
    // 读不到 ≠ 通过：不能让一个 chmod 000 的坏文档与干净仓库同形（必须留下 red）
    ctx.report.add('G0', 'red', rel, 0, `读不到（${code}），无法判定`);
    const badDoc = {
      rel,
      abs,
      missing: true,
      reason: code,
      text: '',
      lines: [],
      masked: [],
      headings: [],
      headerNote: new Map(),
      rawType: null,
      type: null,
      badType: null,
      lineCount: 0,
    };
    ctx.docs.set(rel, badDoc);
    return badDoc;
  }

  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const trailingNewline = lines.length > 1 && lines[lines.length - 1] === '';
  const lineCount = trailingNewline ? lines.length - 1 : lines.length;
  // 体量按 UTF-8 字节计（G10/G11 的字节阈值）：与磁盘上的磁盘占用无关，只看内容本身。
  const byteLength = Buffer.byteLength(normalized, 'utf8');
  const masked = maskFences(lines);
  const headerNote = parseHeaderNote(lines);
  const rawType = headerNote.has('类型') ? headerNote.get('类型').value : null;
  const type = detectType(rawType);

  const doc = {
    rel,
    abs,
    missing: false,
    reason: null,
    text: normalized,
    lines,
    masked,
    lineCount,
    byteLength,
    headings: parseHeadings(masked),
    headerNote,
    rawType,
    type,
    badType: rawType !== null && type === null ? rawType : null,
  };
  ctx.docs.set(rel, doc);
  return doc;
}

/** 按需加载全部在册文件。 */
function allDocs(ctx) {
  return ctx.files.map((rel) => getDoc(ctx, rel)).filter((doc) => !doc.missing);
}

/**
 * 把围栏代码块内容清空（行号 1:1 保留），避免把示例当正文。
 * @param {string[]} lines
 * @returns {string[]}
 */
function maskFences(lines) {
  const out = [];
  let fence = null;
  for (const line of lines) {
    const match = /^\s*(`{3,}|~{3,})/.exec(line);
    if (match) {
      const char = match[1][0];
      const len = match[1].length;
      if (fence === null) {
        fence = { char, len };
        out.push('');
        continue;
      }
      if (char === fence.char && len >= fence.len) {
        const closeRe = new RegExp(`^\\s*${char}{${len},}\\s*$`);
        if (closeRe.test(line)) {
          fence = null;
          out.push('');
          continue;
        }
      }
    }
    out.push(fence === null ? line : '');
  }
  return out;
}

/**
 * 剥掉行内代码（`` `x` ``），保留其余正文。
 *
 * 规则文件必须能**引用**它禁止的模式：规范里写「禁 `file.ext:123`」时，
 * 那段是被反引号包住的示例，不是真正的行号引用。G9 / G14 都先过这一层。
 * @param {string} text
 * @returns {string}
 */
function stripInlineCode(text) {
  return String(text).replace(/(`+)([^`]*?)\1/g, ' ');
}

/**
 * 去掉行内代码的**反引号但保留内容**（`` `1d93c1b` `` → `1d93c1b`）。
 *
 * 与 stripInlineCode 的分工：G9/G14 要「看不见」被引用的模式，所以整段清空；
 * 看板的 `依据` / `commit` 要**读到内容**再判真伪，所以只脱壳、不删内容。
 * @param {string} text
 * @returns {string}
 */
function unwrapInlineCode(text) {
  return String(text).replace(/(`+)([^`]*?)\1/g, '$2');
}

/**
 * 抹掉「编号引用」，只留下真正的计数。
 *
 * 「顺手看第 1、4、5 条」里的 `5 条` 是交叉引用的编号，不是「有 5 条」；
 * `§2.3` 同理。G14 的计数判据先抹掉这两类形态再匹配。
 * @param {string} text
 * @returns {string}
 */
function maskNumberingRefs(text) {
  return String(text)
    .replace(/第\s*\d+(?:\s*[、,，和及]\s*\d+)*\s*[条行节章项篇]/g, ' ')
    .replace(/§\s*\d+(?:\.\d+)*/g, ' ');
}

/**
 * 归一化相对路径：去 `./` 前缀、反斜杠转 `/`。
 * @param {string} value
 * @returns {string}
 */
function normalizeRelPath(value) {
  return String(value).trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * 解析标题（只在围栏外的行上认 #）。
 * @param {string[]} masked
 * @returns {Array<{level: number, text: string, line: number}>}
 */
function parseHeadings(masked) {
  const out = [];
  for (let i = 0; i < masked.length; i += 1) {
    const match = /^(#{1,6})\s+(.*\S)\s*$/.exec(masked[i]);
    if (match) {
      out.push({ level: match[1].length, text: match[2].trim(), line: i + 1 });
    }
  }
  return out;
}

/**
 * 解析文件头注（`>` 引用块里的 `键：值`）。
 *
 * 顺序：可跳过 YAML frontmatter，然后允许 H1 在前或在后，取紧邻的 `>` 块。
 * 键值分隔符半角/全角冒号都认（规范正文里写的是全角 `：`）。
 * @param {string[]} lines
 * @returns {Map<string, {value: string, line: number}>}
 */
function parseHeaderNote(lines) {
  const keys = new Map();
  let index = 0;
  if (lines.length > 0 && lines[0].trim() === '---') {
    let cursor = 1;
    while (cursor < lines.length && lines[cursor].trim() !== '---') cursor += 1;
    if (cursor < lines.length) index = cursor + 1;
  }

  let inNote = false;
  for (; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === '') {
      if (inNote) break;
      continue;
    }
    if (/^#{1,6}\s/.test(trimmed)) {
      if (inNote) break;
      continue;
    }
    if (trimmed.startsWith('>')) {
      inNote = true;
      const match = /^>\s*([^\s:：]+)\s*[:：]\s*(.*)$/.exec(trimmed);
      if (match) {
        const key = match[1].trim();
        if (!keys.has(key)) {
          keys.set(key, { value: match[2].trim(), line: index + 1 });
        }
      }
      continue;
    }
    // 头注块之外的第一段正文：头注到此结束（头注必须在文件头部）
    if (inNote) break;
    break;
  }
  return keys;
}

/**
 * `类型:` 取值归一化：允许「契约」「契约（reference 型）」这类写法。
 * @param {string|null} raw
 * @returns {string|null}
 */
function detectType(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  for (const type of ENUMS.types) {
    if (trimmed.startsWith(type)) return type;
  }
  for (const type of ENUMS.types) {
    if (trimmed.includes(type)) return type;
  }
  return null;
}

/**
 * 按未转义的 `|` 切表单元格。
 *
 * - 去掉行首/行尾的装订竖线；
 * - 单元格里的 `\|` 是转义，还原成 `|` 且**不切格**（切格与转义只在这里实现一次）。
 * @param {string} line
 * @returns {string[]}
 */
function splitCells(line) {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  const cells = [];
  let buffer = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      buffer += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(buffer.trim());
      buffer = '';
      continue;
    }
    buffer += ch;
  }
  cells.push(buffer.trim());
  return cells;
}

/**
 * 是否是 markdown 表格的分隔行（`|---|:--:|`）。
 * @param {string[]} cells
 * @returns {boolean}
 */
function isSeparatorRow(cells) {
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

/**
 * 解析所有表格。
 *
 * 铁律：**第 1 行永远是表头**；只有第 2 行确实是分隔行时才跳过它。
 * 缺分隔行时把第 2 行当数据照常校验——否则首行数据会被当分隔行吞掉，
 * 那一行不经任何规则却 exit 0（典型的静默洞）。
 * @param {string[]} maskedLines
 * @returns {Array<{header: object, rows: object[], hasSeparator: boolean, startLine: number, endLine: number}>}
 */
function parseTables(maskedLines) {
  const tables = [];
  let index = 0;
  const isRowLine = (line) => /^\s*\|/.test(line) && line.includes('|');
  while (index < maskedLines.length) {
    if (!isRowLine(maskedLines[index])) {
      index += 1;
      continue;
    }
    const block = [];
    while (index < maskedLines.length && isRowLine(maskedLines[index])) {
      block.push({
        line: index + 1,
        raw: maskedLines[index],
        cells: splitCells(maskedLines[index]),
      });
      index += 1;
    }
    if (block.length === 0) continue;
    const hasSeparator = block.length > 1 && isSeparatorRow(block[1].cells);
    const header = block[0];
    const rows = hasSeparator ? block.slice(2) : block.slice(1);
    tables.push({
      header,
      rows,
      hasSeparator,
      startLine: header.line,
      endLine: block[block.length - 1].line,
    });
  }
  return tables;
}

/** 表头单元格归一化（去反引号 / 加粗 / 全角空格）。 */
function normCell(cell) {
  return String(cell)
    .replace(/[`*]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim();
}

/**
 * 表头是否逐列等于期望列名。
 * @param {string[]} cells
 * @param {readonly string[]} expected
 * @returns {boolean}
 */
function headersEqual(cells, expected) {
  const got = cells.map(normCell);
  if (got.length !== expected.length) return false;
  return got.every((cell, index) => cell === expected[index]);
}

/**
 * 是否是合法 ISO 日期 `YYYY-MM-DD`。
 * @param {string} value
 * @returns {boolean}
 */
function isIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

/**
 * 两个 ISO 日期相差天数（b - a）。
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function daysBetween(a, b) {
  const first = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const second = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round((second - first) / 86400000);
}

/**
 * 通配符转正则：`**` 跨目录、`*` 单段、`?` 单字符。
 * @param {string} glob
 * @returns {RegExp}
 */
function globToRegExp(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        i += 1;
        if (glob[i + 1] === '/') {
          i += 1;
          source += '(?:.*/)?';
        } else {
          source += '.*';
        }
      } else {
        source += '[^/]*';
      }
      continue;
    }
    if (ch === '?') {
      source += '[^/]';
      continue;
    }
    source += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

/** 白名单条目里含通配符吗。 */
function hasWildcard(pattern) {
  return pattern.includes('*') || pattern.includes('?');
}

/* ============================================================================
 * 三、各闸（G1–G14）
 * ==========================================================================*/

/**
 * G1 文件白名单：仓库里的 `*.md`（含未跟踪）⊆ whitelist 通配；`.agents/**` 与 gitignored 一律排除。
 * 反向也查：白名单里的**具体文件**（无通配）没命中任何文件 → 缺失或改名。
 * @param {object} ctx
 */
function gateG1(ctx) {
  const { report, config } = ctx;
  if (!config.present || !config.hasWhitelist) {
    const reason = config.error
      ? `${CONFIG_NAME} 无法读取（${config.error}），白名单不可判`
      : `未配置 ${CONFIG_NAME} 的 whitelist，白名单不可判`;
    report.addSkip('G1', reason);
    return;
  }

  const patterns = config.whitelist.map((raw) => ({ raw, re: globToRegExp(raw) }));
  const matched = new Set();

  for (const rel of ctx.files) {
    const hit = patterns.find((item) => item.re.test(rel));
    if (hit) {
      matched.add(hit.raw);
    } else {
      report.add('G1', 'red', rel, 1, `不在白名单：${rel}（新建文档必须同批改 ${CONFIG_NAME} 的 whitelist）`);
    }
  }

  for (const item of patterns) {
    if (matched.has(item.raw)) continue;
    if (hasWildcard(item.raw)) continue; // 通配条目允许暂时不命中（例如还没建 docs/）
    const line = configLineOf(config, item.raw);
    report.add(
      'G1',
      'red',
      CONFIG_NAME,
      line,
      `白名单条目缺失或改名：${item.raw} 未命中仓库里的任何 md`,
    );
  }
}

/**
 * 白名单条目在配置文件里的行号（找不到就 1）。
 * @param {object} config
 * @param {string} raw
 * @returns {number}
 */
function configLineOf(config, raw) {
  for (let i = 0; i < config.lines.length; i += 1) {
    if (config.lines[i].includes(`"${raw}"`)) return i + 1;
  }
  return 1;
}

/**
 * G2 头注完备：`类型:` ∈ 三类的文件必须有 `读者 / 更新触发 / 规模上限`，
 * 参考类另需 `采集日期 / 来源版本`。README / AGENTS / CHANGELOG 豁免。
 * @param {object} ctx
 */
function gateG2(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    if (isHeaderExempt(rel, ctx.config.agentFile, ctx.config.changelogFiles)) continue;
    if (isArchivePath(rel)) continue; // archive/ 用「归档于 <日期>」头，不用类型头注

    const doc = getDoc(ctx, rel);
    if (doc.missing) continue; // 目录 / 坏软链：不崩，交给 G1 的白名单判定

    if (doc.rawType === null) {
      report.add('G2', 'red', rel, 1, '无头注：未找到「> 类型：契约 | 规范 | 参考」');
      continue;
    }
    if (doc.type === null) {
      report.add(
        'G2',
        'red',
        rel,
        doc.headerNote.get('类型').line,
        `头注 类型 取值不合法：${doc.badType}（只允许 ${ENUMS.types.join(' / ')}）`,
      );
      continue;
    }

    const required = [...ENUMS.headerRequired];
    if (doc.type === '参考') required.push(...ENUMS.headerReferenceRequired);
    for (const key of required) {
      if (doc.headerNote.has(key)) continue;
      report.add('G2', 'red', rel, doc.headerNote.get('类型').line, `头注缺键：${key}`);
    }
  }
}

/** 是否豁免内部类型头注：根级固定文档、多语言 README.<lang>.md 与面向用户的 docs/releases/**。 */
function isHeaderExempt(rel, agentFile = 'AGENTS.md', changelogFiles = ['CHANGELOG.md', 'changelogs/*.md']) {
  const base = path.posix.basename(rel);
  if (ENUMS.headerExempt.includes(base)) return true;
  if (agentFile && (rel === agentFile || base === agentFile)) return true;
  if (/^README\.[A-Za-z0-9_-]+\.md$/.test(base)) return true;
  if (rel.startsWith('docs/releases/') || rel.startsWith('releases/') || rel.startsWith('changelogs/')) return true;
  if (changelogFiles.some((pat) => globToRegExp(pat).test(rel))) return true;
  return false;
}

/** 是否在 archive 目录（归档件另有头部约定）。 */
function isArchivePath(rel) {
  return rel.split('/').includes('archive');
}

/**
 * G3 头注取值：`规模上限:` 必须等于类型对应档位（契约 300 / 规范 400 / 参考 600）。
 * @param {object} ctx
 */
function gateG3(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing || !doc.type) continue;
    const entry = doc.headerNote.get('规模上限');
    if (!entry) continue; // 缺键已由 G2 判红，这里不重复

    const expected = LIMITS.headerCap[doc.type];
    const digits = entry.value.replace(/[^\d]/g, '');
    if (digits === '') {
      report.add('G3', 'red', rel, entry.line, `规模上限 取值无法解析：${entry.value || '(空)'}（应为 ${expected}）`);
      continue;
    }
    const actual = Number(digits);
    if (actual !== expected) {
      report.add('G3', 'red', rel, entry.line, `规模上限 应为 ${expected}（${doc.type}），实为 ${actual}`);
    }
  }
}

/** 脚本类扩展名（G4 判断「真源」里的校验/测试脚本路径用）。 */
const VERIFICATION_SCRIPT_EXT = 'mjs|cjs|js|jsx|ts|tsx|mts|cts|sh|bash|zsh|py|rb|go|ps1|bat|cmd';
/** 以脚本扩展名结尾的文件名（不区分大小写）。 */
const VERIFICATION_SCRIPT_RE = new RegExp(`\\.(?:${VERIFICATION_SCRIPT_EXT})$`, 'i');
/** 去掉扩展名后的文件名主干里，校验/测试关键词要出现在边界（开头或 `-_.` 之后）。 */
const VERIFICATION_STEM_RE = new RegExp(
  `(?:^|[-_.])(?:${ENUMS.contractVerifyScriptKeywords.join('|')})(?:$|[-_.])`,
  'i',
);
/** 测试目录名（路径的目录段）。 */
const TEST_DIR_NAMES = Object.freeze(['test', 'tests', '__tests__']);

/**
 * G4「验收/验证入口」判据之一：`真源:` 头注值里是否真的指向可执行验证。
 *
 * 命中任一条即可：
 * 1. **命令**：`npm / npx / pnpm / yarn / node / pytest / vitest / curl / go / cargo / make / just / python / python3 / uv / bash / sh`（小写）后接参数。
 *    - 行内代码里的命令（`` `npm test` ``、`` `$ node scripts/check-docs.mjs --root .` ``，
 *      允许 `&&` / `||` / `;` / `|` 串联多段，逐段判）；
 *    - 裸文本里的命令须后接一个「像参数」的 token（flag `-x` / 路径 `./a` / ASCII 子命令 `test`），
 *      避免把中文散文里的「node 版本」「npm 安装」误当命令。
 * 2. **测试文件 / 校验脚本路径**（反引号内外均可）：
 *    - 以脚本扩展名结尾，且去掉扩展名后的文件名主干在边界处含关键词
 *      `verify / validate / check / test / spec / selftest / lint / audit / gate`
 *      （如 `scripts/check-docs.mjs`、`demo.test.js`、`test_demo.py`、`verify.sh`）；
 *    - 或路径的目录段含 `test` / `tests` / `__tests__`（如 `tests/unit.mjs`、`src/__tests__/a.js`）。
 * 含占位符（`<` `{` `*` `…`）的示例路径不算；只提文档、符号名（如 `` `demo.js` 里的 `demo()` ``）不算。
 * @param {string} rawValue `真源:` 头注的值
 * @returns {boolean}
 */
function truthHasExecutableVerification(rawValue) {
  const value = String(rawValue || '');
  if (value.trim() === '') return false;

  // 1) 命令
  const commands = ENUMS.contractVerifyCommands.join('|');
  const inlineCommandRe = new RegExp(`^(?:\\$\\s*)?(?:${commands})\\s+\\S`);
  const spanRe = /`([^`]+)`/g;
  let match;
  while ((match = spanRe.exec(value)) !== null) {
    for (const part of match[1].split(/\s*(?:&&|\|\||;|\|)\s*/)) {
      if (inlineCommandRe.test(part.trim())) return true;
    }
  }
  // 裸文本：先抹掉行内代码，避免把已判过的或符号名当命令
  const plain = value.replace(/`[^`]*`/g, ' ');
  const plainCommandRe = new RegExp(`(?:^|[\\s（(、，,；;：:])(?:${commands})\\s+([^\\s，。；;）)】]+)`, 'g');
  while ((match = plainCommandRe.exec(plain)) !== null) {
    if (/^(?:-{1,2}[\w-]+|[@\w][\w./@:@-]*)$/.test(match[1])) return true;
  }

  // 2) 测试文件 / 校验脚本路径
  const tokens = value.split(/[`\s、，,；;：（()）\[\]【】"'<>]+/);
  for (const rawToken of tokens) {
    const token = rawToken.replace(/[。.!！?？:：]+$/u, '').replace(/\\/g, '/');
    if (!token || /[<>{}*…]/.test(token)) continue; // 占位示例（`scripts/check-*.mjs`）不算
    if (!VERIFICATION_SCRIPT_RE.test(token)) continue;
    const segments = token.split('/').filter(Boolean);
    const base = segments[segments.length - 1];
    const stem = base.replace(VERIFICATION_SCRIPT_RE, '');
    if (VERIFICATION_STEM_RE.test(stem)) return true;
    if (segments.slice(0, -1).some((seg) => TEST_DIR_NAMES.includes(seg.toLowerCase()))) return true;
  }
  return false;
}

/**
 * G4「范围说明」判据之一：头注与 `#` 标题之后、第一个 `##` 之前是否有非空导语。
 *
 * 计入导语：围栏代码块与 HTML 注释之外、不是标题、不是 `>` 头注引用行的第一个非空行。
 * 不算导语：YAML frontmatter、`#` 标题、`>` 头注/引用块、`###` 及更深的子标题、空行、HTML 注释。
 * @param {object} doc
 * @returns {boolean}
 */
function contractHasLeadParagraph(doc) {
  const lines = proseLines(doc);
  let index = 0;
  if (lines.length > 0 && lines[0].trim() === '---') {
    let cursor = 1;
    while (cursor < lines.length && lines[cursor].trim() !== '---') cursor += 1;
    if (cursor < lines.length) index = cursor + 1;
  }
  for (; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === '') continue;
    if (/^#{1,2}\s/.test(trimmed) && !/^#\s/.test(trimmed)) return false; // 遇到第一个 `##`：导语窗口结束
    if (/^#{1,6}\s/.test(trimmed)) continue; // `#` 标题 / 子标题
    if (trimmed.startsWith('>')) continue; // 头注引用块不是导语
    return true;
  }
  return false;
}

/**
 * G4 必填章节：
 * - 契约：`##` 章节可按领域自由划分（不再强制 `## 条款`），但必须同时具备：
 *   1) 范围说明：存在以「范围」开头的 `##` 章节，或头注/`#` 标题之后、第一个 `##` 之前有非空导语；
 *   2) 验收/验证入口：存在以「验收」或「验证」开头的 `##` 章节，或 `真源:` 头注指向可执行验证
 *      （判据见 truthHasExecutableVerification）。
 * - 规范：至少一个含「验收」的 `##` 章节。
 * - 参考：不强制章节。
 * @param {object} ctx
 */
function gateG4(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing || !doc.type) continue;

    if (doc.type === '契约') {
      const level2 = doc.headings.filter((h) => h.level === 2);
      const hasScopeHeading = level2.some((h) => h.text.startsWith(ENUMS.contractScopePrefix));
      if (!hasScopeHeading && !contractHasLeadParagraph(doc)) {
        report.add(
          'G4',
          'red',
          rel,
          1,
          '契约缺范围说明：既没有「## 范围」章节，也没有头注之后、第一个 ## 之前的非空导语',
        );
      }
      const hasVerifyHeading = level2.some(
        (h) => ENUMS.contractVerifyHeadingPrefixes.some((prefix) => h.text.startsWith(prefix)),
      );
      const truthEntry = doc.headerNote.get('真源');
      const hasTruthEntry = Boolean(truthEntry && truthHasExecutableVerification(truthEntry.value));
      if (!hasVerifyHeading && !hasTruthEntry) {
        report.add(
          'G4',
          'red',
          rel,
          1,
          '契约缺验收/验证入口：需「## 验收」或「## 验证」章节，或「真源:」头注指向可重跑命令、测试文件或校验脚本',
        );
      }
      continue;
    }

    if (doc.type === '规范') {
      const found = doc.headings.some((h) => h.level === 2 && h.text.includes('验收'));
      if (!found) report.add('G4', 'red', rel, 1, '规范缺必填章节：没有任何含「验收」的 ## 章节');
    }
  }
}

/**
 * G5 参考类时效：`采集日期` 必须是 YYYY-MM-DD；距今天 > 180 天只告警。
 * @param {object} ctx
 * @param {Date} [today]
 */
function gateG5(ctx, today = new Date()) {
  const { report } = ctx;
  const nowIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing || doc.type !== '参考') continue;

    const entry = doc.headerNote.get('采集日期');
    if (!entry) {
      report.add('G5', 'red', rel, doc.headerNote.get('类型').line, '参考类缺 采集日期（YYYY-MM-DD），时效无从判断');
      continue;
    }
    if (!isIsoDate(entry.value)) {
      report.add('G5', 'red', rel, entry.line, `采集日期 不是 YYYY-MM-DD：${entry.value || '(空)'}`);
      continue;
    }
    const age = daysBetween(entry.value, nowIso);
    if (age > LIMITS.referenceStaleDays) {
      report.add(
        'G5',
        'warn',
        rel,
        entry.line,
        `采集日期 距今 ${age} 天 > ${LIMITS.referenceStaleDays} 天，该整份重采了`,
      );
    }
  }
}

/**
 * G6 CHANGELOG 结构：必须有 `## [Unreleased]`；版本标题必须是
 * `## [x.y.z] - YYYY-MM-DD`（可选 `[YANKED]`）；`###` 类别只允许官方六类。
 * @param {object} ctx
 */
function gateG6(ctx) {
  const { report } = ctx;
  const patterns = ctx.config.changelogFiles || ['CHANGELOG.md', 'changelogs/*.md'];
  if (patterns.length === 0) {
    report.addSkip('G6', 'changelogFiles 为空，CHANGELOG 结构跳过');
    return;
  }
  const regexes = patterns.map((pat) => globToRegExp(pat));
  const targets = ctx.files.filter((rel) => regexes.some((re) => re.test(rel)));
  if (targets.length === 0) {
    report.addSkip('G6', `未找到变更日志（${patterns.join(' / ')}），CHANGELOG 结构跳过`);
    return;
  }

  const versionRe = /^##\s*\[\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?\]\s*-\s*(\d{4}-\d{2}-\d{2})(\s*\[YANKED\])?$/;
  for (const rel of targets) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;

    const hasUnreleased = doc.masked.some((line) => /^##\s*\[Unreleased\]\s*$/.test(line.trim()));
    if (!hasUnreleased) {
      report.add('G6', 'red', rel, 1, '缺 `## [Unreleased]`（未发版改动必须有落点）');
    }

    for (let i = 0; i < doc.masked.length; i += 1) {
      const line = doc.masked[i].trim();
      if (!/^##\s/.test(line)) continue;
      if (/^##\s*\[Unreleased\]/.test(line)) continue;
      const looksLikeVersion = /^##\s*(\[)?\s*v?\d+\.\d+/.test(line);
      if (!/^##\s*\[/.test(line) && !looksLikeVersion) continue;
      const versionMatch = versionRe.exec(line);
      if (!versionMatch) {
        report.add(
          'G6',
          'red',
          rel,
          i + 1,
          `版本标题不合规：${line}（应为 ## [x.y.z] - YYYY-MM-DD，可选 -预发布/+构建标签与 [YANKED]）`,
        );
      } else if (!isIsoDate(versionMatch[1])) {
        report.add('G6', 'red', rel, i + 1, `版本标题日期不合法：${line}（${versionMatch[1]} 不是合法 YYYY-MM-DD）`);
      }
    }

    for (let i = 0; i < doc.masked.length; i += 1) {
      const match = /^###\s+(.+?)\s*$/.exec(doc.masked[i].trim());
      if (!match) continue;
      const category = match[1].trim();
      if (!ENUMS.changelogCategories.includes(category)) {
        report.add(
          'G6',
          'red',
          rel,
          i + 1,
          `类别不在白名单：### ${category}（只允许 ${ENUMS.changelogCategories.join(' / ')}）`,
        );
      }
    }
  }
}

/**
 * G7 指路坐标存活：契约正文里的 `§x.y` / `附录 X.n` 要能 grep 到对应标题编号；
 * 任何文档里的 `AGENTS.md 硬约束 N` 要能在 AGENTS.md 命中 `^N. **`。
 * @param {object} ctx
 */
function gateG7(ctx) {
  const { report } = ctx;
  const docs = allDocs(ctx);
  const index = buildHeadingIndex(ctx); // 编号 → 文件集合，G12 的依据校验也用它

  for (const doc of docs) {
    if (doc.type === '契约') {
      const own = index.byFile.get(doc.rel) || new Set();
      const lines = proseLines(doc);
      for (let i = 0; i < lines.length; i += 1) {
        const line = stripInlineCode(lines[i]);
        if (!line || !line.includes('§') && !line.includes('附录')) continue;

        const sectionRe = /§\s*(\d+(?:\.\d+)*)/g;
        let match;
        while ((match = sectionRe.exec(line)) !== null) {
          const ref = match[1];
          if (own.has(ref) || index.global.has(ref)) continue;
          report.add('G7', 'red', doc.rel, i + 1, `指路坐标 §${ref} 找不到对应标题编号`);
        }

        const appendixRe = /附录\s*([A-Z]\.\d+(?:\.\d+)*)/g;
        while ((match = appendixRe.exec(line)) !== null) {
          const ref = match[1];
          if (own.has(ref) || index.global.has(ref)) continue;
          report.add('G7', 'red', doc.rel, i + 1, `指路坐标 附录 ${ref} 找不到对应标题`);
        }
      }
    }
  }

  // `<agentFile> 硬约束 N` 全仓校验（默认 AGENTS.md）
  const agentFile = ctx.config.agentFile || 'AGENTS.md';
  const agentsDoc = getDoc(ctx, agentFile);
  const agentEsc = agentFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const doc of docs) {
    const lines = proseLines(doc);
    for (let i = 0; i < lines.length; i += 1) {
      const line = stripInlineCode(lines[i]);
      if (!line || !line.includes('硬约束')) continue;
      const re = new RegExp(`${agentEsc}\\s*硬约束\\s*(\\d+)`, 'g');
      let match;
      while ((match = re.exec(line)) !== null) {
        const number = match[1];
        if (agentsDoc.missing) {
          report.add('G7', 'red', doc.rel, i + 1, `引用了 ${agentFile} 硬约束 ${number}，但 ${agentFile} 不存在`);
          continue;
        }
        if (!hasHardConstraint(agentsDoc, number)) {
          report.add('G7', 'red', doc.rel, i + 1, `${agentFile} 硬约束 ${number} 命中不到（${agentFile} 无「${number}. **」开头条目）`);
        }
      }
    }
  }
}

/**
 * 收集一份文档里的标题编号（3.2 / 1 / A.1 都要）。
 * @param {object} doc
 * @returns {Set<string>}
 */
function headingNumbers(doc) {
  const set = new Set();
  for (const heading of doc.headings) {
    const text = heading.text;
    const leading = /^\s*(\d+(?:\.\d+)*)(?=[\s.、:：]|$)/.exec(text);
    if (leading) set.add(leading[1]);
    const dotted = text.match(/\d+(?:\.\d+)+/g) || [];
    for (const item of dotted) set.add(item);
    const appendix = text.match(/[A-Z]\.\d+(?:\.\d+)*/g) || [];
    for (const item of appendix) set.add(item);
  }
  return set;
}

/**
 * 建立标题编号索引（G7 的指路坐标校验与 G12 的依据坐标校验共用，只算一次）。
 * @param {object} ctx
 * @returns {{byFile: Map<string, Set<string>>, global: Map<string, Set<string>>}}
 */
function buildHeadingIndex(ctx) {
  if (ctx.headingIndex) return ctx.headingIndex;
  const byFile = new Map();
  const global = new Map();
  for (const doc of allDocs(ctx)) {
    const numbers = headingNumbers(doc);
    byFile.set(doc.rel, numbers);
    for (const number of numbers) {
      if (!global.has(number)) global.set(number, new Set());
      global.get(number).add(doc.rel);
    }
  }
  ctx.headingIndex = { byFile, global };
  return ctx.headingIndex;
}

/**
 * AGENTS.md 里是否存在 `N. **` 形态的硬约束条目（`N、**` 也认）。
 * @param {object} agentsDoc
 * @param {string} number
 * @returns {boolean}
 */
function hasHardConstraint(agentsDoc, number) {
  const re = new RegExp(`^${number}[.、]\\s*\\*\\*`);
  return agentsDoc.masked.some((row) => re.test(row.trim()));
}

/**
 * G8 引用可达：markdown 相对链接、以及正文里点名的仓库内路径（`docs/…`、`.agents/…`）都必须存在。
 * 外部 http(s) 链接跳过；含占位符（`<`、`{`、`*`、`…`）的示例路径跳过。
 * @param {object} ctx
 */
function gateG8(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;
    const dir = path.posix.dirname(rel);
    const checked = new Set(); // 本文件内已判定过的目标（同一目标不重复解析）
    const reported = new Set(); // 本文件内已报过的目标：同一目标只报一条，优先级 链接 > 文档地图 > 正文路径

    const claim = (key) => {
      if (reported.has(key)) return false;
      reported.add(key);
      return true;
    };

    /** 文件存在且可读后，继续校验 `#fragment` 是否命中目标 Markdown 的标题 slug。 */
    const checkFragment = (target, fragment, relPath, line, label) => {
      let decoded;
      try {
        decoded = decodeURIComponent(fragment);
      } catch {
        decoded = fragment;
      }
      decoded = decoded.replace(/^#/, '').trim().replace(/\s+/g, '-');
      if (!decoded || /[<>{}*…]/.test(decoded)) return;
      const targetDoc = getDoc(ctx, relPath);
      if (targetDoc.missing) return;
      const slugs = headingSlugs(targetDoc.headings);
      if (slugs.has(decoded.toLowerCase())) return;
      if (!claim(`anchor:${relPath}#${decoded}`)) return;
      report.add('G8', 'red', rel, line, `${label}里的标题锚点不存在：${target}#${fragment}`);
    };

    // 第一趟：markdown 链接（最高优先——它是最明确的引用意图）
    const lines = proseLines(doc);
    for (let i = 0; i < lines.length; i += 1) {
      const line = stripInlineCode(lines[i]);
      if (!line) continue;
      const linkRe = /\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
      let match;
      while ((match = linkRe.exec(line)) !== null) {
        const raw = match[1].replace(/^<|>$/g, '').trim();
        const hashIndex = raw.indexOf('#');
        const fragment = hashIndex === -1 ? '' : raw.slice(hashIndex + 1).split('?')[0];
        const rawPath = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
        const target = cleanLinkTarget(raw);
        if (rawPath === '' && fragment !== '') {
          // 同文件锚点链接（#heading）：目标即当前文档
          const key = `#${fragment}`;
          const checkedKey = `link:${key}`;
          if (checked.has(checkedKey)) continue;
          checked.add(checkedKey);
          checkFragment('', fragment, rel, i + 1, '同文件链接');
          continue;
        }
        if (!target) continue;
        const key = normalizeRelPath(target);
        // 去重键含锚点：同一文件先链合法锚点、再链坏锚点时不能被跳过；
        // 文件不存在时仍按目标路径去重（无锚点），同一不存在文件只报一条。
        const checkedKey = fragment ? `link:${key}#${fragment}` : `link:${key}`;
        if (checked.has(checkedKey)) continue;
        checked.add(checkedKey);
        const candidates = target.startsWith('/')
          ? [path.join(ctx.root, target.slice(1))]
          : [path.join(ctx.root, dir, target), path.join(ctx.root, target)];
        const existing = candidates.find((abs) => Boolean(statSafe(abs)));
        if (existing) {
          const st = statSafe(existing);
          if (fragment && st && st.isFile() && existing.toLowerCase().endsWith('.md')) {
            const relPath = path.relative(ctx.root, existing).split(path.sep).join('/');
            checkFragment(target, fragment, relPath, i + 1, '链接');
          }
          continue;
        }
        if (!claim(key)) continue;
        report.add('G8', 'red', rel, i + 1, `链接目标不存在：${target}`);
      }
    }
    // 第二趟：`## 文档地图` 小节里的表格，逐格逐 token 按仓库根解析
    for (const section of docMapSections(doc)) {
      for (const table of section.tables) {
        for (const row of [table.header, ...table.rows]) {
          for (const cell of row.cells) {
            for (const token of extractPathTokens(cell)) {
              const key = normalizeRelPath(token);
              if (checked.has(`map:${key}`)) continue;
              checked.add(`map:${key}`);
              if (Boolean(statSafe(path.join(ctx.root, token)))) continue;
              if (!claim(key)) continue;
              report.add('G8', 'red', rel, row.line, `文档地图里的路径不存在：${token}`);
            }
          }
        }
      }
    }

    // 第三趟：正文里点名的 `docs/…` / `.agents/…`
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;
      for (const token of repoPathTokens(line)) {
        const key = normalizeRelPath(token);
        if (checked.has(`path:${key}`)) continue;
        checked.add(`path:${key}`);
        if (Boolean(statSafe(path.join(ctx.root, token)))) continue;
        if (!claim(key)) continue; // 链接或文档地图已经报过同一目标
        report.add('G8', 'red', rel, i + 1, `正文提到的路径不存在：${token}`);
      }
    }
  }
}

/**
 * 找出一份文档里所有标题含「文档地图」的 `##` 小节，并解析其下的表格。
 *
 * 判据来自规范闸表：「`AGENTS.md` 文档地图里的路径、md 相对链接都存在」。
 * 地图表格里的路径是**按仓库根写的裸路径**（`spec.md`、`reference.md`），
 * 不会带 `docs/` 前缀，所以 G8 的正文路径正则抓不到——必须单独扫一遍。
 * @param {object} doc
 * @returns {Array<{heading: object, tables: object[]}>}
 */
function docMapSections(doc) {
  const tables = parseTables(doc.masked);
  const out = [];
  for (let i = 0; i < doc.headings.length; i += 1) {
    const heading = doc.headings[i];
    if (heading.level !== 2 || !heading.text.includes('文档地图')) continue;
    let end = doc.masked.length + 1;
    for (let j = i + 1; j < doc.headings.length; j += 1) {
      if (doc.headings[j].level <= 2) {
        end = doc.headings[j].line;
        break;
      }
    }
    out.push({
      heading,
      tables: tables.filter((table) => table.startLine > heading.line && table.startLine < end),
    });
  }
  return out;
}

/**
 * 从表格单元格里抽出「路径式」token（`a/b.md`、`a/b/`），反引号内的也算。
 *
 * 一格塞多个路径（`` `reference.md` / `docs/reference/` ``）时逐个返回，
 * 绝不把整格当一条路径——否则并列表述会被判成一条不存在的怪路径。
 * @param {string} cell
 * @returns {string[]}
 */
function extractPathTokens(cell) {
  const source = String(cell);
  const tokens = [];
  const seen = new Set();
  const push = (candidate, allowSpaces) => {
    const token = shapePathToken(candidate, allowSpaces);
    if (!token || seen.has(token)) return;
    seen.add(token);
    tokens.push(token);
  };

  // 第一步：反引号 / 角括号里是**整段**路径，先整体取出，
  // 否则 `docs/reference/api 2024.md` 会被空白切成 `2024.md` 与 `docs/reference/api` 两条假路径。
  const spanRe = /`([^`]+)`|<([^<>]+)>/g;
  let match;
  while ((match = spanRe.exec(source)) !== null) {
    push(match[1] !== undefined ? match[1] : match[2], true);
  }

  // 第二步：剩下的裸文本按空白与标点切
  for (const piece of source.replace(spanRe, ' ').split(/[\s、，,；;：:（）()\[\]【】|]+/)) {
    push(piece, false);
  }
  return tokens;
}

/**
 * 把一个候选片段收成路径 token；不是路径就返回 null。
 * @param {string} raw
 * @param {boolean} allowSpaces 是否允许内部含空格（反引号 / 角括号里的整段路径）
 * @returns {string|null}
 */
function shapePathToken(raw, allowSpaces) {
  const piece = String(raw).trim();
  if (piece === '') return null;
  if (/[<>{}*…]/.test(piece)) return null; // 占位符示例不判
  let token;
  if (allowSpaces && /\.md$/.test(piece)) {
    token = piece; // 允许 `api 2024.md` 这种带空格的真实文件名
  } else {
    const head = /^\.?[\w][\w.\/-]*/.exec(piece);
    if (!head) return null; // 中文开头（「团队编码规范」）不是路径
    token = head[0].replace(/[.,;:]+$/, '');
  }
  if (token === '' || token === '/') return null;
  if (!token.endsWith('.md') && !token.endsWith('/')) return null;
  // 单段目录（`wip/`）在多上下文里是相对说法（「回来读 wip/」指 .agents/work/wip/），
  // 按仓库根解析必然不存在——只判带父级的目录（`docs/reference/`）与 .md 文件。
  if (token.endsWith('/') && !token.slice(0, -1).includes('/')) return null;
  return token;
}

/**
 * 从一行正文里抽「仓库内路径」（`docs/…` / `.agents/…`）。
 *
 * 反引号与角括号里是整段路径，先整体取出——否则 `docs/reference/api 2024.md`
 * 会被空白切成 `docs/reference/api` 这条不存在的假路径。
 * @param {string} line
 * @returns {string[]}
 */
function repoPathTokens(line) {
  const source = String(line);
  const out = [];
  const spanRe = /`([^`]+)`|<([^<>]+)>/g;
  let match;
  while ((match = spanRe.exec(source)) !== null) {
    const inner = (match[1] !== undefined ? match[1] : match[2]).split('§')[0].trim();
    if (/^(docs|\.agents)\//.test(inner)) out.push(inner.replace(/[.,;:!?]+$/, ''));
  }
  for (const piece of source.replace(spanRe, ' ').split(/[\s、，,；;：:（）()\[\]【】|]+/)) {
    let cleaned = piece
      .replace(/^[（(]+/, '')
      .replace(/[.,;:!?、。，；：）)】」』"']+$/u, '');
    try {
      cleaned = decodeURIComponent(cleaned); // 与链接判据一致：%20 与空格是同一个文件
    } catch {
      /* 非法百分号编码：按字面判 */
    }
    if (/^(docs|\.agents)\//.test(cleaned)) out.push(cleaned);
  }
  // 正文里的目录只是「放哪」的说法（「参考类 ≥2 份放 docs/reference/」），
  // 不按仓库根当引用判；目录存在性由文档地图那一趟负责。
  // 占位符与通配（`docs/…`、`docs/**`、`.agents/*`、`docs/x.md §3.2`）也不是路径。
  return out.filter((token) => !token.endsWith('/') && !/[<>{}*…§]/.test(token));
}

/**
 * 清洗 markdown 链接目标：去掉锚点/查询串，过滤外部协议与占位符示例，并解码 `%20`。
 * @param {string} raw
 * @returns {string|null}
 */
function cleanLinkTarget(raw) {
  let target = String(raw).trim();
  if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1).trim();
  if (target === '') return null;
  if (/^(https?:|mailto:|tel:|data:|ftp:|\/\/)/i.test(target)) return null;
  if (target.startsWith('#')) return null;
  if (/[<>{}*…]/.test(target)) return null;
  target = target.split('#')[0].split('?')[0].trim();
  if (target === '') return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  // `docs/a%20b.md` 与 `docs/a b.md` 是同一个文件：解码后再判存在性
  try {
    target = decodeURIComponent(target);
  } catch {
    /* 非法百分号编码：保留原样，按字面判 */
  }
  return target;
}

/**
 * GitHub 通用规则把 Markdown 标题转成 anchor slug：去行内代码/加粗/链接语法、
 * `.trim()` 后转小写，保留 Unicode 字母数字、下划线、连字符与空格（空格→`-`），
 * 去标点但**不压缩内部连续连字符**（如 `## [1.4.1] - 2026-12-27` → `141---2026-12-27`，
 * `## A & B` → `a--b`）；同时收录压缩单连字符变体以兼容宽松链接。
 * 同名标题按严格 GitHub slug 出现顺序追加 `-1`、`-2`，两个变体同步带后缀。
 * @param {Array<{level: number, text: string}>} headings
 * @returns {Set<string>} 小写 slug 集合
 */
function headingSlugs(headings) {
  const seen = new Map();
  const slugs = new Set();
  for (const heading of headings) {
    let text = heading.text;
    try {
      text = decodeURIComponent(text);
    } catch {
      /* 非法百分号编码：保留原样 */
    }
    text = text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, '$1$2')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/<[^>]+>/g, '')
      .trim()
      .toLowerCase();
    let slug = '';
    for (const ch of text) {
      if (/[\p{L}\p{N}\s_-]/u.test(ch)) slug += /\s/u.test(ch) ? '-' : ch;
    }
    slug = slug.replace(/^-+|-+$/g, '');
    if (!slug) continue;
    const count = seen.get(slug) || 0;
    seen.set(slug, count + 1);
    const finalSlug = count === 0 ? slug : `${slug}-${count}`;
    const compact = finalSlug.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
    slugs.add(finalSlug.toLowerCase());
    if (compact) slugs.add(compact.toLowerCase());
  }
  return slugs;
}

/**
 * 清洗正文里的裸路径 token：去尾随标点、过滤占位符与目录写法。
 * @param {string} raw
 * @returns {string|null}
 */
function trimPathToken(raw) {
  let token = String(raw).trim();
  token = token.replace(/[.,;:!?、。，；：）)】」』"']+$/u, '');
  if (token.endsWith('/')) return null;
  if (/[<>{}*…]/.test(token)) return null;
  if (token === 'docs' || token === '.agents') return null;
  return token;
}

/**
 * G9 零行号：禁止 `file.ext:123` 与「第 N 行」。
 * @param {object} ctx
 */
function gateG9(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;
    const lines = proseLines(doc);
    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i];
      if (!raw) continue;
      // 围栏代码块与 HTML 注释已清空；这里再剥行内代码——规范自己能写「禁 `x.ts:12`」
      const line = stripInlineCode(raw).replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ');
      const fileLine = /\b[\w-]+\.[A-Za-z][\w-]*:\d+/.exec(line);
      if (fileLine) {
        report.add('G9', 'red', rel, i + 1, `出现行号引用：${fileLine[0]}（改成标题 / 符号名，行号必腐）`);
      }
      const chinese = /第\s*\d+\s*行/.exec(line);
      if (chinese) {
        report.add('G9', 'red', rel, i + 1, `出现行号引用：${chinese[0]}（改成标题 / 符号名，行号必腐）`);
      }
    }
  }
}

/**
 * 剥掉「纯 URL」后再计单行长度（反压行判据，G10/G11 共用）。
 *
 * - 输入必须是已经过 `maskFences` 的正文行（围栏代码块已清空、行号 1:1 保留）；
 *   调用方用 `proseLines(doc)` 取行（已在 masked 基础上清空 HTML 注释）。
 * - `https?://\S+` 整段去掉（或替换为占位）：纯 URL 行、只含 URL 的验证列剥完为空/极短，不会误报；
 * - 但只剥 URL 本身，正文与 Markdown 链接的**文字**、表格其余单元格照常计长——
 *   `[很长很长的链接文字](https://…)` 里的中文长文不会被豁免。
 * - 长度按 Unicode 码点计（`[...text].length`），CJK 与 emoji 各算 1 个字符。
 * @param {string} line
 * @returns {number}
 */
function visibleLineLength(line) {
  const stripped = String(line).replace(/https?:\/\/\S+/gi, ' ');
  return [...stripped].length;
}

/**
 * 逐行找「疑似压行绕门禁」的超长正文/表格行：单行可读字符数 > maxLen 就告警（warn，逐行带行号）。
 * 只查正文/表格（围栏代码块与 HTML 注释已清空），纯 URL 不参与计长。
 * @param {object} ctx
 * @param {object} report
 * @param {'G10'|'G11'} gate
 * @param {object} doc
 * @param {string} rel 报错里的文件路径
 * @returns {number} 命中条数
 */
function reportLongLines(ctx, report, gate, doc, rel) {
  const maxLen = ctx.config.limits.maxLineLength;
  const lines = proseLines(doc);
  let hits = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i]) continue;
    const length = visibleLineLength(lines[i]);
    if (length <= maxLen) continue;
    hits += 1;
    report.add(
      gate,
      'warn',
      rel,
      i + 1,
      `${rel} 单行长度 ${length} 字符 > 反压行上限 ${maxLen} 字符（剥离围栏代码块与纯 URL 后按码点计，疑似压行绕门禁，请拆行）`,
    );
  }
  return hits;
}

/**
 * G10 AGENTS 体量（warn，三项独立判定，可同时命中）：
 * 1. 行数 > limits.agents；
 * 2. UTF-8 字节数 > limits.agentsBytes；
 * 3. 正文/表格单行长度 > limits.maxLineLength（剥围栏代码块、HTML 注释与纯 URL 后按码点计，逐行告警）。
 * @param {object} ctx
 */
function gateG10(ctx) {
  const { report } = ctx;
  const agentFile = ctx.config.agentFile || 'AGENTS.md';
  const doc = getDoc(ctx, agentFile);
  if (doc.missing) {
    report.addSkip('G10', `${agentFile} 不存在，体量跳过`);
    return;
  }
  if (doc.lineCount > ctx.config.limits.agents) {
    report.add('G10', 'warn', agentFile, 1, `${agentFile} ${doc.lineCount} 行 > 上限 ${ctx.config.limits.agents} 行（该把内容拆到契约了）`);
  }
  if (doc.byteLength > ctx.config.limits.agentsBytes) {
    report.add(
      'G10',
      'warn',
      agentFile,
      1,
      `${agentFile} ${doc.byteLength} 字节（UTF-8）> 字节上限 ${ctx.config.limits.agentsBytes} 字节（该把内容拆到契约了）`,
    );
  }
  reportLongLines(ctx, report, 'G10', doc, agentFile);
}

/**
 * G11 文档体量（warn，三项独立判定，可同时命中）：带 `规模上限:` 的文件
 * 1. 行数超过头注声明的档位（语义不变）；
 * 2. 按头注 `类型:` 取字节上限（契约 contractBytes / 规范 specBytes / 参考 referenceBytes），
 *    UTF-8 字节数超限 → warn；类型未知时不做字节判定（G2 判红）；
 * 3. 正文/表格单行长度 > limits.maxLineLength（同 G10 口径，逐行告警）。
 * @param {object} ctx
 */
function gateG11(ctx) {
  const { report } = ctx;
  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;
    const entry = doc.headerNote.get('规模上限');
    if (!entry) continue;
    const digits = entry.value.replace(/[^\d]/g, '');
    const cap = digits === '' ? (doc.type ? LIMITS.headerCap[doc.type] : null) : Number(digits);
    if (cap && doc.lineCount > cap) {
      report.add('G11', 'warn', rel, entry.line, `${rel} ${doc.lineCount} 行 > 声明的规模上限 ${cap} 行`);
    }

    const byteKey = doc.type ? BYTE_LIMIT_KEYS[doc.type] : null;
    const byteLimit = byteKey ? ctx.config.limits[byteKey] : null;
    if (byteKey && doc.byteLength > byteLimit) {
      report.add(
        'G11',
        'warn',
        rel,
        1,
        `${rel} ${doc.byteLength} 字节（UTF-8）> ${doc.type}字节上限 ${byteLimit} 字节`,
      );
    }

    reportLongLines(ctx, report, 'G11', doc, rel);
  }
}

/**
 * G12 工作现场一致性：看板两表的表头 / 取值 / ID 词表 / 唯一性 / wip 双向绑定 / 归档衔接。
 *
 * skip 边界必须窄：只有 `.agents/work/` 整个不存在才跳过；
 * 目录在而 BOARD.md 不在＝板被删或被挪走，是事故，判红。
 * @param {object} ctx
 */
function gateG12(ctx) {
  const { report } = ctx;
  const workRel = ctx.config.workDir;
  if (!workRel) {
    report.addSkip('G12', 'workDir 已在配置中关闭，工作现场一致性跳过');
    return;
  }
  const boardRel = `${workRel}/BOARD.md`;
  const archiveRel = `${workRel}/BOARD-archive.md`;
  const workAbs = path.join(ctx.root, ...workRel.split('/'));
  const workStat = statSafe(workAbs);
  if (!workStat || !workStat.isDirectory()) {
    report.addSkip('G12', `\`${workRel}/\` 不存在（新克隆或未启用看板），工作现场一致性跳过`);
    return;
  }

  const boardStat = statSafe(path.join(workAbs, 'BOARD.md'));
  if (!boardStat || !boardStat.isFile()) {
    report.add('G12', 'red', boardRel, 1, `${workRel}/ 存在但 BOARD.md 缺失——板被删或被挪走，是事故不是干净`);
    return;
  }

  const board = getDoc(ctx, boardRel);
  if (board.missing) {
    report.add('G12', 'red', boardRel, 1, `BOARD.md 读取失败（${board.reason}）`);
    return;
  }

  const tables = parseTables(board.masked);
  const todoTable = tables.find((t) => t.header.cells.some((cell) => normCell(cell) === '依据'));
  const doneTable = tables.find((t) => t.header.cells.some((cell) => normCell(cell) === 'commit'));

  /** ID → 状态（待办表） */
  const statusById = new Map();
  /** ID → 首次出现的位置描述 */
  const seenIds = new Map();
  /** 已完成表 ID */
  const doneIds = new Set();
  const doneDates = [];

  if (!todoTable) {
    report.add('G12', 'red', boardRel, 1, `缺「待办 / 挂起」表（表头固定为 ${ENUMS.boardTodoHeader.join(' | ')}）`);
  } else {
    if (!todoTable.hasSeparator) {
      report.add(
        'G12',
        'red',
        boardRel,
        todoTable.header.line,
        '待办表缺分隔行：第一行数据会被当成表头吞掉（该行不经任何规则却显示通过）',
      );
    }
    if (!headersEqual(todoTable.header.cells, ENUMS.boardTodoHeader)) {
      report.add(
        'G12',
        'red',
        boardRel,
        todoTable.header.line,
        `待办表表头不符：实为 ${todoTable.header.cells.map(normCell).join(' | ')}，应为 ${ENUMS.boardTodoHeader.join(' | ')}`,
      );
    }

    for (const row of todoTable.rows) {
      const cells = row.cells;
      if (cells.every((cell) => cell.trim() === '')) continue;
      if (cells.length !== ENUMS.boardTodoHeader.length) {
        report.add('G12', 'red', boardRel, row.line, `待办行列数不符：表头 ${ENUMS.boardTodoHeader.length} 列，此行 ${cells.length} 列`);
        continue;
      }
      const [id, priority, , status, nextStep, basis, lastTouched] = cells.map((cell) => cell.trim());

      checkId(ctx, report, seenIds, doneIds, id, row.line, false);
      if (id) statusById.set(id, status);

      if (!ENUMS.priority.includes(priority)) {
        report.add('G12', 'red', boardRel, row.line, `P 取值非法：${priority || '(空)'}（只允许 ${ENUMS.priority.join(' / ')}）`);
      }
      if (!ENUMS.status.includes(status)) {
        report.add('G12', 'red', boardRel, row.line, `状态取值非法：${status || '(空)'}（只允许 ${ENUMS.status.join(' / ')}）`);
      }
      if (nextStep === '') {
        report.add('G12', 'red', boardRel, row.line, '下一步 为空（没它这行就不是可执行任务）');
      } else {
        const banned = ENUMS.nextStepBanned.find((word) => nextStep.includes(word));
        if (banned) report.add('G12', 'red', boardRel, row.line, `下一步 含禁用词「${banned}」`);
      }
      const basisBanned = ENUMS.basisBanned.find((word) => basis.includes(word));
      if (basisBanned) {
        report.add('G12', 'red', boardRel, row.line, `依据 含「${basisBanned}」（坐标必须可 grep）`);
      } else {
        // 依据必须是「能被机械核对的坐标」，逐个坐标核（文件+§x.y / 硬约束 N / 路径 / 短 sha / 用户原话）
        validateBasis(ctx, boardRel, row.line, basis);
      }
      if (!isIsoDate(lastTouched)) {
        report.add('G12', 'red', boardRel, row.line, `最后动 不是 YYYY-MM-DD：${lastTouched || '(空)'}`);
      }
    }

    const todoRows = todoTable.rows.filter((row) => row.cells.some((cell) => cell.trim() !== '')).length;
    if (todoRows > ctx.config.limits.boardTodo) {
      report.add('G12', 'warn', boardRel, todoTable.header.line, `待办表 ${todoRows} 行 > 上限 ${ctx.config.limits.boardTodo} 行（整批降级或搬 backlog）`);
    }
  }

  if (!doneTable) {
    report.add('G12', 'red', boardRel, 1, `缺「已完成」表（表头固定为 ${ENUMS.boardDoneHeader.join(' | ')}）`);
  } else {
    if (!doneTable.hasSeparator) {
      report.add(
        'G12',
        'red',
        boardRel,
        doneTable.header.line,
        '已完成表缺分隔行：第一行数据会被当成表头吞掉',
      );
    }
    if (!headersEqual(doneTable.header.cells, ENUMS.boardDoneHeader)) {
      report.add(
        'G12',
        'red',
        boardRel,
        doneTable.header.line,
        `已完成表表头不符：实为 ${doneTable.header.cells.map(normCell).join(' | ')}，应为 ${ENUMS.boardDoneHeader.join(' | ')}`,
      );
    }
    for (const row of doneTable.rows) {
      const cells = row.cells;
      if (cells.every((cell) => cell.trim() === '')) continue;
      if (cells.length !== ENUMS.boardDoneHeader.length) {
        report.add('G12', 'red', boardRel, row.line, `已完成行列数不符：表头 ${ENUMS.boardDoneHeader.length} 列，此行 ${cells.length} 列`);
        continue;
      }
      const [id, doneAt] = cells.map((cell) => cell.trim());
      validateCommitCell(ctx, boardRel, row.line, cells[3]);
      if (id && id !== '—' && id !== '-' && id !== '–') {
        doneIds.add(id);
        checkId(ctx, report, seenIds, doneIds, id, row.line, true);
      }
      const commit = unwrapInlineCode(String(cells[3] === undefined ? '' : cells[3])).trim();
      const ordered = commit !== '' && !/^[—–-]$/.test(commit);
      if (!isIsoDate(doneAt)) {
        report.add('G12', 'red', boardRel, row.line, `完成于 不是 YYYY-MM-DD：${doneAt || '(空)'}`);
      } else {
        doneDates.push({ date: doneAt, line: row.line, id, ordered });
      }
    }
    // 已完成表按时间倒序（从新到旧），与归档区的倒序判据一致；
    // 无代码变更的 `—` 占位行不参与排序，只比较带 commit 的相邻记录。
    let prevOrdered = null;
    for (const entry of doneDates) {
      if (!entry.ordered) continue;
      if (prevOrdered && entry.date > prevOrdered.date) {
        report.add(
          'G12',
          'red',
          boardRel,
          entry.line,
          `已完成表未按时间倒序：${entry.date} 排在 ${prevOrdered.date} 之后`,
        );
      }
      prevOrdered = entry;
    }
    const doneRows = doneTable.rows.filter((row) => row.cells.some((cell) => cell.trim() !== '')).length;
    if (doneRows > ctx.config.limits.boardDoneWindow) {
      report.add('G12', 'warn', boardRel, doneTable.header.line, `已完成表 ${doneRows} 行 > 活跃窗口 ${ctx.config.limits.boardDoneWindow} 行（该归档进 ${path.posix.basename(archiveRel)}）`);
    }
  }

  if (board.lineCount > ctx.config.limits.boardTotal) {
    report.add('G12', 'warn', boardRel, board.lineCount, `BOARD.md 全文 ${board.lineCount} 行 > 上限 ${ctx.config.limits.boardTotal} 行`);
  }

  // —— wip 双向绑定 ——
  const wipDirAbs = path.join(workAbs, 'wip');
  const wipNames = listWipFiles(wipDirAbs);
  const wipById = new Map();
  for (const name of wipNames) {
    const match = /^([A-Z]+\d+)-.+\.md$/.exec(name);
    if (!match) continue; // 例如 wip/backlog.md：不是 <ID>-<slug>.md，不算绑定条目
    if (wipById.has(match[1])) {
      report.add(
        'G12',
        'red',
        `${workRel}/wip/${name}`,
        1,
        `同一 ID 存在多个 WIP 文件：${wipById.get(match[1])} 与 ${name}`,
      );
      continue;
    }
    wipById.set(match[1], name);
  }

  for (const [id, status] of statusById.entries()) {
    if (status !== '进行中' && status !== '挂起') continue;
    if (wipById.has(id)) continue;
    report.add('G12', 'red', boardRel, 1, `板上「${status}」但 wip/ 下没有 ${id}-*.md（跨会话回来读不到现场）`);
  }

  for (const [id, name] of wipById.entries()) {
    const wipRel = `${workRel}/wip/${name}`;
    if (doneIds.has(id) && !statusById.has(id)) {
      report.add('G12', 'red', wipRel, 1, `wip/${name} 对应事项已在「已完成」表，WIP 该蒸馏后删`);
      continue;
    }
    if (!statusById.has(id)) {
      report.add('G12', 'red', wipRel, 1, `wip/${name} 在板上找不到同 ID 的行（孤儿 wip = 垃圾）`);
      continue;
    }
    const wipDoc = getDoc(ctx, wipRel);
    if (wipDoc.missing) continue; // 非文件条目（目录 / 坏软链）：不崩栈，跳过
    const statusEntry = wipDoc.headerNote.get('状态');
    const boardStatus = statusById.get(id);
    if (!statusEntry) {
      report.add('G12', 'red', wipRel, 1, `wip 头缺「> 状态：」（要与板上「${boardStatus}」逐字一致）`);
      continue;
    }
    if (statusEntry.value !== boardStatus) {
      report.add('G12', 'red', wipRel, statusEntry.line, `wip 状态「${statusEntry.value}」与板上「${boardStatus}」不一致`);
    }
  }

  // —— 归档区 ——
  const archiveStat = statSafe(path.join(workAbs, 'BOARD-archive.md'));
  if (!archiveStat || !archiveStat.isFile()) return;

  const archive = getDoc(ctx, archiveRel);
  if (archive.missing) {
    report.add('G12', 'red', archiveRel, 1, `BOARD-archive.md 读取失败（${archive.reason}）`);
    return;
  }
  const archiveTables = parseTables(archive.masked);
  const archiveTable = archiveTables.find((t) => t.header.cells.some((cell) => normCell(cell) === 'commit'));
  if (!archiveTable) {
    report.add('G12', 'red', archiveRel, 1, `归档区缺表（表头固定为 ${ENUMS.boardDoneHeader.join(' | ')}）`);
    return;
  }
  if (!archiveTable.hasSeparator) {
    report.add('G12', 'red', archiveRel, archiveTable.header.line, '归档区缺分隔行：第一行数据会被当成表头吞掉');
  }
  if (!headersEqual(archiveTable.header.cells, ENUMS.boardDoneHeader)) {
    report.add(
      'G12',
      'red',
      archiveRel,
      archiveTable.header.line,
      `归档区表头不符：实为 ${archiveTable.header.cells.map(normCell).join(' | ')}，应为 ${ENUMS.boardDoneHeader.join(' | ')}`,
    );
  }

  const archiveDates = [];
  for (const row of archiveTable.rows) {
    const cells = row.cells;
    if (cells.every((cell) => cell.trim() === '')) continue;
    if (cells.length !== ENUMS.boardDoneHeader.length) {
      report.add('G12', 'red', archiveRel, row.line, `归档行列数不符：表头 ${ENUMS.boardDoneHeader.length} 列，此行 ${cells.length} 列`);
      continue;
    }
    const [id, doneAt] = cells.map((cell) => cell.trim());
    validateCommitCell(ctx, archiveRel, row.line, cells[3]);
    if (!isIsoDate(doneAt)) {
      report.add('G12', 'red', archiveRel, row.line, `完成于 不是 YYYY-MM-DD：${doneAt || '(空)'}`);
      continue;
    }
    archiveDates.push({ date: doneAt, line: row.line, id });
  }

  for (let i = 1; i < archiveDates.length; i += 1) {
    if (archiveDates[i].date > archiveDates[i - 1].date) {
      report.add(
        'G12',
        'red',
        archiveRel,
        archiveDates[i].line,
        `归档区未按时间倒序：${archiveDates[i].date} 排在 ${archiveDates[i - 1].date} 之后`,
      );
    }
  }

  if (archiveDates.length > 0 && doneDates.length > 0) {
    const activeLast = doneDates[doneDates.length - 1].date;
    if (archiveDates[0].date > activeLast) {
      report.add(
        'G12',
        'red',
        archiveRel,
        archiveDates[0].line,
        `归档区首行 ${archiveDates[0].date} 新于活跃区末行 ${activeLast}（抽的不是尾部，历史顺序会错）`,
      );
    }
  }
}

/**
 * ID 校验：形态 `<前缀><数字>`、前缀在 idPrefixes、跨两表不重复。
 * @param {object} ctx
 * @param {object} report
 * @param {Map<string, string>} seenIds
 * @param {Set<string>} doneIds
 * @param {string} id
 * @param {number} line
 * @param {boolean} inDoneTable
 */
function checkId(ctx, report, seenIds, doneIds, id, line, inDoneTable) {
  const rel = `${ctx.config.workDir || WORK_DIR}/BOARD.md`;
  if (!id) {
    report.add('G12', 'red', rel, line, 'ID 为空');
    return;
  }
  const match = /^([A-Z]+)(\d+)$/.exec(id);
  if (!match) {
    report.add('G12', 'red', rel, line, `ID 形态不合法：${id}（应为 <前缀><数字>，如 U12）`);
    return;
  }
  if (!ctx.config.idPrefixes.includes(match[1])) {
    report.add('G12', 'red', rel, line, `ID 前缀不在 idPrefixes：${id}（允许 ${ctx.config.idPrefixes.join('/')}）`);
  }
  if (seenIds.has(id)) {
    report.add('G12', 'red', rel, line, `ID 重复：${id} 已在 ${seenIds.get(id)} 出现过（只增不复用）`);
    return;
  }
  seenIds.set(id, inDoneTable ? '「已完成」表' : '「待办」表');
  if (!inDoneTable && doneIds.has(id)) {
    report.add('G12', 'red', rel, line, `ID 重复：${id} 同时出现在待办表与已完成表`);
  }
}

/**
 * 校验看板「依据」单元格里的坐标（gates.md「工作现场门禁」的判据）：
 *
 * - `docs/x.md §3.2`：文件存在，且**该文件**真有 3.2 这个标题编号；
 * - 裸 `§3.2`：仓库里任何一个在册文档有该编号即可；
 * - `AGENTS.md 硬约束 N`：命中 `^N. **`；
 * - `.agents/…` 与其余 `.md` 路径：必须存在；`.md` 路径支持 `#heading` 锚点，
 *   文件存在且可读时复用 headingSlugs 校验标题锚点；
 * - 7–40 位 sha：`git cat-file -e`（非 git 环境降级 warn）；
 * - `用户原话(YYYY-MM-DD)`：日期必须合法。
 *
 * 一个坐标都识别不出来 → warn：散文式依据不可机械校验，正是看板腐化的入口。
 * @param {object} ctx
 * @param {string} rel 看板相对路径
 * @param {number} line 行号
 * @param {string} cell 依据 单元格原文
 */
function validateBasis(ctx, rel, line, cell) {
  const { report } = ctx;
  // 整格先脱掉反引号（文档推荐的写法是 `docs/x.md §3.2`）：反引号不进路径，但内容要照判
  const text = unwrapInlineCode(String(cell));
  const claimed = new Set(); // 已报过的路径：同一坐标只报一次
  let recognized = 0;
  let rest = text;

  // 1) `文件.md §x.y` 组合坐标
  const pairRe = /([^\s、，,；;·|（(]+?\.md)\s*§\s*(\d+(?:\.\d+)*)/g;
  let match;
  while ((match = pairRe.exec(text)) !== null) {
    recognized += 1;
    const file = normalizeRelPath(match[1]).replace(/^[<>]+|[<>]+$/g, '');
    const number = match[2];
    rest = rest.replace(match[0], ' '.repeat(match[0].length));
    if (!statSafe(path.join(ctx.root, file))) {
      if (!claimed.has(file)) {
        claimed.add(file);
        report.add('G12', 'red', rel, line, `依据 里的文件不存在：${file}`);
      }
      continue;
    }
    let numbers = buildHeadingIndex(ctx).byFile.get(file);
    if (!numbers) numbers = headingNumbers(getDoc(ctx, file));
    if (!numbers || !numbers.has(number)) {
      report.add('G12', 'red', rel, line, `依据 的坐标 ${file} §${number} 在该文件里找不到标题编号`);
    }
  }

  // 2) 裸 §x.y（没点名文件）：仓库级兜底
  const bareRe = /§\s*(\d+(?:\.\d+)*)/g;
  while ((match = bareRe.exec(rest)) !== null) {
    recognized += 1;
    if (!buildHeadingIndex(ctx).global.has(match[1])) {
      report.add('G12', 'red', rel, line, `依据 的坐标 §${match[1]} 在仓库里找不到标题编号`);
    }
  }

  // 3) <agentFile> 硬约束 N（默认 AGENTS.md）
  const agentFile = ctx.config.agentFile || 'AGENTS.md';
  const agentEsc = agentFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hardRe = new RegExp(`${agentEsc}\\s*硬约束\\s*(\\d+)`, 'g');
  while ((match = hardRe.exec(text)) !== null) {
    recognized += 1;
    claimed.add(agentFile);
    const number = match[1];
    const agentsDoc = getDoc(ctx, agentFile);
    if (agentsDoc.missing) {
      report.add('G12', 'red', rel, line, `依据 引用 ${agentFile} 硬约束 ${number}，但 ${agentFile} 不存在`);
    } else if (!hasHardConstraint(agentsDoc, number)) {
      report.add('G12', 'red', rel, line, `依据 的 ${agentFile} 硬约束 ${number} 命中不到（${agentFile} 无「${number}. **」条目）`);
    }
  }

  // 4) `.agents/…` 路径
  const agentsPathRe = /(?:^|[\s（(`"'、，,；;·])(\.agents\/[^\s、，,；;）)`"']*)/g;
  while ((match = agentsPathRe.exec(text)) !== null) {
    const token = trimPathToken(match[1]);
    if (!token) continue;
    recognized += 1;
    if (!statSafe(path.join(ctx.root, token))) {
      report.add('G12', 'red', rel, line, `依据 里的路径不存在：${token}`);
    }
  }

  // 5) 其余 `.md` 路径（按仓库根解析，支持可选 `#heading` 锚点）
  const mdPathRe = /(?:^|[\s（(`"'、，,；;·|])([\w.\-/]+\.md)(?:#([^\s、，,；;·|)）`"']+))?(?![.\w])/g;
  const checkedAnchors = new Set(); // 同格内按 token#fragment 分别校验，不漏报
  while ((match = mdPathRe.exec(text)) !== null) {
    const token = normalizeRelPath(match[1]);
    const fragment = match[2] || '';
    const anchorKey = `${token}#${fragment}`;
    if (checkedAnchors.has(anchorKey)) continue;
    checkedAnchors.add(anchorKey);
    recognized += 1;
    const st = statSafe(path.join(ctx.root, token));
    if (!st || !st.isFile()) {
      if (!claimed.has(token)) {
        claimed.add(token);
        report.add('G12', 'red', rel, line, `依据 里的文件不存在：${token}`);
      }
      continue;
    }
    if (fragment && !/[<>{}*…]/.test(fragment) && token.toLowerCase().endsWith('.md')) {
      let decoded;
      try {
        decoded = decodeURIComponent(fragment);
      } catch {
        decoded = fragment;
      }
      decoded = decoded.replace(/^#/, '').trim().replace(/\s+/g, '-');
      if (decoded) {
        const slugs = headingSlugs(getDoc(ctx, token).headings);
        if (!slugs.has(decoded.toLowerCase())) {
          report.add('G12', 'red', rel, line, `依据 的标题锚点不存在：${token}#${fragment}`);
        }
      }
    }
  }

  // 6) 短 sha（纯数字更像日期，不当 sha）
  const shaRe = /(?<![\w.])([0-9a-f]{7,40})(?![\w.])/g;
  while ((match = shaRe.exec(text)) !== null) {
    if (!/[a-f]/.test(match[1])) continue;
    recognized += 1;
    checkGitObject(ctx, rel, line, match[1], '依据里的 sha');
  }

  // 7) 用户原话(日期)
  const quoteRe = /用户原话\s*[（(]\s*([^)）]*?)\s*[)）]/g;
  while ((match = quoteRe.exec(text)) !== null) {
    recognized += 1;
    if (!isIsoDate(match[1])) {
      report.add('G12', 'red', rel, line, `依据 的「用户原话」日期不是 YYYY-MM-DD：${match[1] || '(空)'}`);
    }
  }

  if (recognized === 0) {
    report.add(
      'G12',
      'warn',
      rel,
      line,
      '依据 里没有可校验的坐标（文件+§x.y / AGENTS.md 硬约束 N / .agents 路径 / 短 sha / 用户原话(日期)）',
    );
  }
}

/**
 * 校验已完成表 / 归档区的 `commit` 列：短 sha / tag / ref 都要在 git 里能解析；
 * 无代码变更写 `—`。依据里的 sha 查、commit 列也查，否则 `deadbeef` 是绿的而依据却查，前后不对称。
 * @param {object} ctx
 * @param {string} rel
 * @param {number} line
 * @param {string} cell
 */
function validateCommitCell(ctx, rel, line, cell) {
  // 出厂模板把 sha 写成 `1d93c1b`、无变更写 `—`：反引号在这一层就得脱掉，
  // 否则 `cat-file -e` 拿到的是带反引号的串，永远判红。
  const text = unwrapInlineCode(String(cell === undefined ? '' : cell)).trim();
  if (text === '') {
    ctx.report.add('G12', 'red', rel, line, 'commit 为空（无代码变更写 —）');
    return;
  }
  for (const token of text.split(/[·、,，\s]+/).filter(Boolean)) {
    if (/^[—–-]$/.test(token)) continue;
    checkGitObject(ctx, rel, line, token, 'commit');
  }
}

/**
 * 校验 sha / tag / ref 在 git 里存在（`git cat-file -e`）。
 * 非 git 环境（拿不到 git）降级为 warn——不能因为环境缺 git 就把看板判红。
 * @param {object} ctx
 * @param {string} rel
 * @param {number} line
 * @param {string} name
 * @param {string} label 报错时的名词
 */
function checkGitObject(ctx, rel, line, name, label) {
  const { report } = ctx;
  if (!ctx.gitAvailable) {
    report.add('G12', 'warn', rel, line, `非 git 环境，无法校验 ${label} ${name}`);
    return;
  }
  if (!ctx.gitObjectCache) ctx.gitObjectCache = new Map();
  const cache = ctx.gitObjectCache;
  if (!cache.has(name)) cache.set(name, runGit(ctx.root, ['cat-file', '-e', name]).ok);
  if (!cache.get(name)) {
    report.add('G12', 'red', rel, line, `${label} ${name} 在 git 里找不到（cat-file -e 失败）`);
  }
}

/**
 * 列出 wip/ 下的**文件**。
 *
 * `readdir` 会同时给出目录；`U1-x.md/` 这种「以 .md 结尾的目录」若只按后缀筛，
 * 后续 readFileSync 会抛 EISDIR、整条门禁只剩栈。这里只放行真文件（含指向文件的软链）。
 * @param {string} absDir
 * @returns {string[]}
 */
function listWipFiles(absDir) {
  const dirStat = statSafe(absDir);
  if (!dirStat || !dirStat.isDirectory()) return [];
  let entries;
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const names = [];
  for (const entry of entries) {
    const abs = path.join(absDir, entry.name);
    let isFile = entry.isFile();
    if (!isFile && entry.isSymbolicLink()) {
      const st = statSafe(abs);
      isFile = Boolean(st && st.isFile());
    }
    if (isFile) names.push(entry.name);
  }
  return names.sort();
}

/**
 * G13 README：行数 > limits.readme → warn；简短描述与 descriptionSource 不一致 → warn。
 * 取不到简短描述（徽章、列表、代码块开头）就跳过该子检查，不误报。
 *
 * 跨语种兜底（只针对「英文 description + 中文 README」这一种情况）：
 * descriptionSource 的 description 为纯 ASCII（英文），而 README.md 首段含中文
 * （CJK 汉字）时，不做字面比对——否则会逼着中文 README 首段硬贴英文描述去凑门禁。
 * - 同级存在 README.en.md：改为校验 README.en.md 的首段描述；
 * - 不存在 README.en.md：记录 G13 skip（跨语种跳过，可显式配置 descriptionSource: null）；
 * - 其余情况（description 含非 ASCII、或 README 首段是 ASCII）行为不变，不扩大豁免。
 * @param {object} ctx
 */
function gateG13(ctx) {
  const { report } = ctx;
  const mainDoc = getDoc(ctx, 'README.md');
  if (mainDoc.missing) {
    report.addSkip('G13', 'README.md 不存在，README 体量与描述跳过');
    return;
  }
  // 主 README 与根级多语言版 README.<lang>.md 共用行数上限，不查字节与反压行
  for (const rel of ['README.md', ...ctx.files.filter((name) => !name.includes('/') && LOCALIZED_README_RE.test(name))]) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;
    if (doc.lineCount > ctx.config.limits.readme) {
      report.add('G13', 'warn', rel, ctx.config.limits.readme + 1, `README ${doc.lineCount} 行 > 上限 ${ctx.config.limits.readme} 行`);
    }
  }

  const paragraph = firstParagraphAfterTitle(mainDoc);
  if (!paragraph) {
    report.addSkip('G13', 'README 取不到「# 标题」后的第一个普通段落，描述一致性跳过');
    return;
  }
  if (!ctx.config.descriptionSource) {
    report.addSkip('G13', 'descriptionSource 已在配置中关闭，描述一致性跳过');
    return;
  }
  const description = readDescription(ctx, ctx.config.descriptionSource);
  if (!description) {
    report.addSkip('G13', `${ctx.config.descriptionSource} 不存在或没有 description，描述一致性跳过`);
    return;
  }

  // 跨语种兜底：英文（纯 ASCII）description 不去比对含中文的 README.md 首段。
  if (isAscii(description) && hasCjk(paragraph.text)) {
    const enRel = 'README.en.md';
    const enDoc = getDoc(ctx, enRel);
    const enParagraph = enDoc.missing ? null : firstParagraphAfterTitle(enDoc);
    if (!enParagraph) {
      report.addSkip(
        'G13',
        `${ctx.config.descriptionSource} 的 description 为英文而 README.md 首段为中文，跨语种跳过字面比对（可显式配置 descriptionSource: null，或提供 README.en.md 对齐）`,
      );
      return;
    }
    compareFirstSentence(ctx, report, enRel, enParagraph, description);
    return;
  }

  compareFirstSentence(ctx, report, 'README.md', paragraph, description);
}

/** 纯 ASCII 字符串（英文）；空串不算。 */
function isAscii(text) {
  return text.length > 0 && !/[^\x00-\x7F]/.test(text);
}

/** 是否含中文（CJK 统一表意文字；含扩展 A 与兼容表意文字）。 */
function hasCjk(text) {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text);
}

/**
 * G13 描述一致性比对：首句与 description 归一化后相等或以其开头即通过，否则 warn。
 * @param {object} ctx
 * @param {object} report
 * @param {string} rel 被校验的 README 相对路径（README.md 或 README.en.md）
 * @param {{text: string, line: number}} paragraph
 * @param {string} description
 */
function compareFirstSentence(ctx, report, rel, paragraph, description) {
  const firstSentence = firstSentenceOf(paragraph.text);
  const got = normalizeProse(firstSentence);
  const want = normalizeProse(description);
  if (got === want || got.startsWith(want)) return;
  report.add(
    'G13',
    'warn',
    rel,
    paragraph.line,
    `${rel} 的简短描述与 ${ctx.config.descriptionSource} 的 description 不一致：「${clip(firstSentence)}」≠「${clip(description)}」`,
  );
}

/**
 * 一份文档的「正文行」：围栏代码块与 HTML 注释都清空，行号 1:1 保留。
 *
 * 注释是写给维护者的说明（模板把「怎么填」写在 `<!-- -->` 里），
 * 把它当正文扫会得到「模板引用了不存在的文件」这类假红。
 * @param {object} doc
 * @returns {string[]}
 */
function proseLines(doc) {
  if (!doc.proseCache) doc.proseCache = blankHtmlComments(doc.masked);
  return doc.proseCache;
}

/**
 * 把 HTML 注释块（`<!-- … -->`）清空，行号 1:1 保留。
 * 模板把「怎么填」写在注释里，注释不是正文，G13 不能把 `<!--` 当简短描述。
 * @param {string[]} lines
 * @returns {string[]}
 */
function blankHtmlComments(lines) {
  const out = [];
  let inComment = false;
  for (const line of lines) {
    let rest = line;
    let cleaned = '';
    while (rest !== '') {
      if (inComment) {
        const end = rest.indexOf('-->');
        if (end === -1) {
          rest = '';
          break;
        }
        rest = rest.slice(end + 3);
        inComment = false;
        continue;
      }
      const start = rest.indexOf('<!--');
      if (start === -1) {
        cleaned += rest;
        break;
      }
      cleaned += rest.slice(0, start);
      const end = rest.indexOf('-->', start + 4);
      if (end === -1) {
        rest = '';
        inComment = true;
        break;
      }
      rest = rest.slice(end + 3);
    }
    out.push(cleaned);
  }
  return out;
}

/**
 * 取 `# 标题` 后第一个非空普通段落。
 * @param {object} doc
 * @returns {{text: string, line: number}|null}
 */
function firstParagraphAfterTitle(doc) {
  const lines = proseLines(doc);
  let index = 0;
  while (index < lines.length && !/^#\s+\S/.test(lines[index])) index += 1;
  if (index >= lines.length) return null;
  index += 1;
  while (index < lines.length) {
    const trimmed = lines[index].trim();
    if (trimmed === '') {
      index += 1;
      continue;
    }
    // 跳过顶部徽标行（![...] / [![...]）与语言/导航切换行（如 **简体中文** | [English](README.en.md) | [Changelog](CHANGELOG.md)）
    const isBadgeLine = /^(?:!\[|\[!\[)/.test(trimmed);
    const isNavLine = (trimmed.includes('|') && /\[[^\]]+\]\([^)]+\)/.test(trimmed))
      || /^\[[^\]]+\]\([^)]+\)$/.test(trimmed);
    if (isBadgeLine || isNavLine) {
      index += 1;
      continue;
    }
    const isSpecial = /^#{1,6}\s/.test(trimmed)
      || trimmed.startsWith('>')
      || trimmed.startsWith('|')
      || trimmed.startsWith('- ')
      || trimmed.startsWith('* ')
      || trimmed.startsWith('+ ')
      || trimmed.startsWith('```')
      || trimmed.startsWith('~~~')
      || /^\d+[.)]\s/.test(trimmed)
      || trimmed.startsWith('![')
      || /^\[[^\]]*\]:/.test(trimmed);
    if (isSpecial) return null;
    const parts = [];
    let line = index + 1;
    while (index < lines.length) {
      const current = lines[index].trim();
      if (current === '' || /^#{1,6}\s/.test(current)) break;
      parts.push(current);
      index += 1;
    }
    const text = parts.join(' ').trim();
    if (text === '') return null;
    return { text, line };
  }
  return null;
}

/** 取第一句（中英文句末标点都算）。 */
function firstSentenceOf(text) {
  const match = /^(.+?(?:\.(?=\s|$)|[。！？!?]))/.exec(text);
  return match ? match[1] : text;
}

/** 描述归一化：去掉行内标记与句末标点、折叠空白。 */
function normalizeProse(text) {
  return String(text)
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。.!！?？；;：:，,、]+$/u, '');
}

/** 截断长文本用于报错信息。 */
function clip(text, max = 40) {
  const value = String(text).trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/**
 * 读 descriptionSource 里的 `description` 字段（默认 package.json）。
 * @param {string} sourceRel
 * @returns {string|null}
 */
function readDescription(ctx, sourceRel) {
  const abs = path.join(ctx.root, sourceRel);
  const stat = statSafe(abs);
  if (!stat || !stat.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (parsed && typeof parsed.description === 'string' && parsed.description.trim() !== '') {
      return parsed.description.trim();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * G14 计数与承诺词：手写的会变计数 → warn；无主体的将来时（后续版本/以后会/即将）未带看板 ID → red。
 * @param {object} ctx
 */
function gateG14(ctx) {
  const { report } = ctx;
  // 只认真正的计数：共 N 例 / 共 N 行 / N 条<名词> / N 个文件。
  // 「第 1、4、5 条」这类编号引用由 maskNumberingRefs 先抹掉——否则规则文件写不出交叉引用。
  const countRules = [
    /共\s*\d+\s*[例行条项]/,
    /\d+\s*条(?=\s*[\u4e00-\u9fa5])/,
    /\d+\s*个(?:文件|用例|条目|模块|脚本|接口)/,
  ];
  const promiseRe = /后续版本|以后会|即将/;
  const prefixes = ctx.config.idPrefixes || [];
  const boardIdRe = prefixes.length > 0
    ? new RegExp(`(?<![A-Za-z0-9_])(?:${prefixes.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\d+(?![A-Za-z0-9_])`)
    : null;

  for (const rel of ctx.files) {
    const doc = getDoc(ctx, rel);
    if (doc.missing) continue;
    const lines = proseLines(doc);
    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i];
      if (!raw) continue;
      // 同上：围栏与注释已清空，行内代码里引用被禁模式不算正文；编号引用不算计数
      const line = maskNumberingRefs(stripInlineCode(raw));
      if (line.trim() === '') continue;
      for (const rule of countRules) {
        const match = rule.exec(line);
        if (!match) continue;
        report.add('G14', 'warn', rel, i + 1, `手写会变计数：${match[0].trim()}（交给脚本或门禁回读）`);
        break;
      }
      const promise = promiseRe.exec(line);
      if (promise && !(boardIdRe && boardIdRe.test(line))) {
        report.add('G14', 'red', rel, i + 1, `无主体的将来时「${promise[0]}」未带看板 ID（补 ID 或删）`);
      }
    }
  }
}

/** 闸号 → 实现。新增闸只需在这里加一行（并同步 LIMITS / GATES）。 */
const GATE_IMPLS = Object.freeze({
  G1: gateG1,
  G2: gateG2,
  G3: gateG3,
  G4: gateG4,
  G5: gateG5,
  G6: gateG6,
  G7: gateG7,
  G8: gateG8,
  G9: gateG9,
  G10: gateG10,
  G11: gateG11,
  G12: gateG12,
  G13: gateG13,
  G14: gateG14,
});

/**
 * 跑全部门禁。
 * @param {{root: string}} opts
 * @returns {object} report
 */
function runChecks(opts) {
  const root = path.resolve(opts.root);
  const rootStat = statSafe(root);
  if (!rootStat || !rootStat.isDirectory()) {
    throw new Error(`--root 不是目录：${root}`);
  }
  const ctx = buildContext(root);
  if (ctx.config.error) {
    ctx.report.add('G0', 'red', CONFIG_NAME, 1, ctx.config.error);
  }
  if (ctx.scopeNote) ctx.report.addSkip('G0', ctx.scopeNote);

  for (const gate of Object.keys(GATES)) {
    if (ctx.config.disabledGates.has(gate)) {
      ctx.report.addSkip(gate, '已在 .docs-standards.json 的 disabledGates 中关闭');
      continue;
    }
    try {
      GATE_IMPLS[gate](ctx);
    } catch (err) {
      ctx.report.add(gate, 'red', '.', 0, `门禁执行异常：${err && err.message ? err.message : err}`);
    }
  }
  return ctx.report;
}

/* ============================================================================
 * 四、报告
 * ==========================================================================*/

/** 新建报告收集器。 */
function createReport() {
  const report = { red: [], warn: [], skip: [] };
  /**
   * 记一条问题。
   * @param {string} gate G1–G14
   * @param {'red'|'warn'} severity
   * @param {string} file 相对路径
   * @param {number} line 1 基行号；无法定位用 0
   * @param {string} message 一句话原因
   */
  report.add = (gate, severity, file, line, message) => {
    const entry = {
      file, line: Number.isFinite(line) ? line : 0, gate, message: String(message),
    };
    if (severity === 'red') report.red.push(entry);
    else report.warn.push(entry);
  };
  /**
   * 记一条 skip（闸无法判定，不是通过也不是失败）。
   * @param {string} gate
   * @param {string} reason
   */
  report.addSkip = (gate, reason) => {
    report.skip.push({ file: '', line: 0, gate, message: String(reason) });
  };
  return report;
}

/** 按 闸号 → 文件 → 行号 排序，输出稳定可 diff。 */
function sortIssues(issues) {
  return [...issues].sort((a, b) => {
    const ga = Number(a.gate.replace(/\D/g, ''));
    const gb = Number(b.gate.replace(/\D/g, ''));
    if (ga !== gb) return ga - gb;
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.line - b.line;
  });
}

/**
 * 文本报告：每个问题一行 `<相对路径>:<行号> G<n> <red|warn> <原因>`，
 * skip 行用 `- G<n> skip <原因>`，末尾一行汇总。
 * @param {object} report
 * @returns {string}
 */
function formatText(report) {
  const lines = [];
  for (const issue of sortIssues(report.red)) {
    lines.push(`${issue.file}:${issue.line} ${issue.gate} red ${issue.message}`);
  }
  for (const issue of sortIssues(report.warn)) {
    lines.push(`${issue.file}:${issue.line} ${issue.gate} warn ${issue.message}`);
  }
  for (const issue of sortIssues(report.skip)) {
    lines.push(`- ${issue.gate} skip ${issue.message}`);
  }
  lines.push(`docs-standards: ${report.red.length} red, ${report.warn.length} warn, ${report.skip.length} skip`);
  return lines.join('\n');
}

/**
 * JSON 报告：严格 `{red,warn,skip}`，元素 `{file,line,gate,message}`。
 * @param {object} report
 * @returns {string}
 */
function formatJson(report) {
  const pick = (issue) => ({
    file: issue.file, line: issue.line, gate: issue.gate, message: issue.message,
  });
  return JSON.stringify(
    {
      red: sortIssues(report.red).map(pick),
      warn: sortIssues(report.warn).map(pick),
      skip: sortIssues(report.skip).map(pick),
    },
    null,
    2,
  );
}

/**
 * CLI 入口。`--selftest` 需要动态加载自测模块，所以整个入口是 async：
 * 所有分支都 resolve 成数字退出码（参数错 2 / 自测失败或自测文件缺失 1 / 正常 0 或 1）。
 * @param {string[]} argv
 * @returns {Promise<number>} 退出码
 */
async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`check-docs: ${err.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  if (opts.selftest) {
    return await runSelftest();
  }

  let report;
  try {
    report = runChecks(opts);
  } catch (err) {
    process.stderr.write(`check-docs: ${err.message}\n`);
    return 2;
  }
  process.stdout.write(`${opts.json ? formatJson(report) : formatText(report)}\n`);
  return report.red.length > 0 ? 1 : 0;
}


/**
 * 跑内置自测：动态加载自测模块并调用其 runSelftest()。
 * 源仓自测固定在仓库根 tests/dev-docs-standards/check-docs.selftest.mjs（相对本文件上溯三级），
 * 兼容旧布局的同目录文件；两处都没有（业务仓只 vendored 本文件）时提示并返回 1。
 * @returns {Promise<number>} 退出码
 */
async function runSelftest() {
  const candidates = [
    new URL('../../../tests/dev-docs-standards/check-docs.selftest.mjs', import.meta.url),
    new URL('./check-docs.selftest.mjs', import.meta.url),
  ];
  const found = candidates.find((url) => fs.existsSync(url));
  if (!found) {
    process.stderr.write(
      `check-docs: --selftest 未找到自测文件，已依次尝试：\n`
      + candidates.map((url) => `  - ${fileURLToPath(url)}`).join('\n')
      + `\n源仓自测固定在 tests/dev-docs-standards/check-docs.selftest.mjs`
        + `（node tests/dev-docs-standards/check-docs.selftest.mjs 可直接运行）；`
        + `业务仓只 vendored check-docs.mjs，不带自测文件。\n`,
    );
    return 1;
  }
  let mod;
  try {
    mod = await import(found.href);
  } catch (err) {
    process.stderr.write(
      `check-docs: 加载自测文件失败（${fileURLToPath(found)}）：${err && err.message ? err.message : err}\n`,
    );
    return 1;
  }
  if (!mod || typeof mod.runSelftest !== 'function') {
    process.stderr.write('check-docs: 自测文件未导出 runSelftest()，无法运行自测\n');
    return 1;
  }
  return mod.runSelftest();
}
/**
 * 是否作为 CLI 直接执行。
 * 被 `import` 时只暴露函数、不跑检查（方便外部写测试或复用单道闸）。
 * @returns {boolean}
 */
function isEntrypoint() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => {
      process.stderr.write(`check-docs: ${err && err.message ? err.message : err}\n`);
      process.exitCode = 2;
    },
  );
}

/**
 * 供外部复用（写测试、复用单道闸、读阈值）：
 *   import { runChecks, LIMITS } from './check-docs.mjs';
 * CLI 行为不受影响。
 *
 * CONFIG_NAME / WORK_DIR / BOARD_REL / runGit 不是公共 API，只供
 * tests/dev-docs-standards/check-docs.selftest.mjs 夹具与断言复用（拆分前它们本就同处一文件）。
 */
export {
  LIMITS,
  GATES,
  ENUMS,
  runChecks,
  formatText,
  formatJson,
  splitCells,
  parseTables,
  parseHeaderNote,
  CONFIG_NAME,
  WORK_DIR,
  BOARD_REL,
  runGit,
};
