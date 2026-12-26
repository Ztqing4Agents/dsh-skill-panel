#!/usr/bin/env node
/**
 * 宿主漂移检查：把本机 `app.asar` 与 `docs/reference/host-baseline.json` 比一遍，
 * 自动给出 L1 / L2 / L3 分级与变化项清单。零依赖、只读、不联网（除非显式传 `--prev-asar`）。
 *
 * 基线里只存**元数据 / 指纹 / 导出名 / 关键刻度**（版本、字节数、sha256、导出键集合、
 * 9 个核心 UI 文件的字节数与 sha256、12 条 CSS 刻度），不存任何宿主源码或 CSS 原文。
 *
 * 对比面（与体检口径一致）：
 *   - `hostVersion` 与 asar 字节数；
 *   - 8 个宿主包：版本、各入口文件字节数/sha256、导出键集合（一个包可登记多个入口）：
 *       · cordis / dsh-host-webserver / dsh-skill / dsh-session：Node 入口 `lib/index.js` 的 ESM 导出；
 *       · dsh-client-locale / dsh-client-ui-layout / dsh-client-ui-sidebar：同时登记 Node 入口
 *         `lib/index.js` 与浏览器运行期入口 `lib/client.js` 的字节/sha256/导出集合（本插件
 *         client.js 在浏览器里 require 的是后者）；
 *       · dsh-client-ui-primitives：同时登记 Node 入口 `lib/index.js` 与浏览器入口
 *         `lib/client.js`（`./client` 子路径，371 个导出，重点）；primitives 的 client 导出
 *         基线只存 count + 排序名集合的 sha256 + `required`（本插件 `src/client/**` 实际 import
 *         的导出名，外加基线里登记过的 required），不把 371 个名字全塞进基线；
 *   - 9 个核心 UI 文件（manager 6 个、market 3 个）的字节数与 sha256；
 *   - 12 条关键 CSS 刻度（页头高、页面内缩、内容列宽、市场外盒、窄屏规则、图标盒、
 *     工作区 grid、侧栏宽、Hero grid、详情双栏、页签高/间距、市场卡片间距/负边距/内边距）。
 *     基线 schemaVersion 2 中 detailColumns / tabs / marketCard 是固定键序的复合对象
 *     （detailColumns: gridTemplateColumns/gap/marginTop；tabs: height/gap；
 *     marketCard: gap/margin/padding），其余 9 条仍是字符串；旧 v1 的 `a | key:b` 串在
 *     比较前按同一口径归一化，--update-baseline 会把 v1 基线迁成 v2。
 *   - 基线里的 sha256 一律取前 12 位（48 bit，与报告口径一致）以把文件压在约 6KB；报告/差异里同口径显示。
 *
 * 分级规则（写死在这里，不靠感觉）：
 *   L1 绿灯（exit 0）：接口/导出兼容、UI 无实质改动——无导出删除、required 导出齐全、
 *                      9 个核心文件 sha256 全同、12 条关键刻度全同。版本号、宿主包入口实现
 *                      字节（重建产物）变化、以及**新增导出**（兼容变化）都属 L1，变化项照列
 *                      （`[L1] 新增导出 X`）；基线未登记的新包/入口/核心文件也按兼容新增列 L1。
 *   L2 黄灯（exit 2）：任一核心 UI 文件 sha256 变化（细微 UI/样式调整），关键刻度未变；
 *                      记录 diff，本轮不改业务代码。
 *   L3 红灯（exit 1）：破坏性变化——导出被删、required 导出缺失、primitives 导出集合
 *                      同数量但哈希变化（无法排除删增相抵，保守判 L3）或数量减少、
 *                      关键 CSS 刻度值变化或无法提取、核心 UI 文件缺失、宿主包或入口缺失。
 *   缺 asar / 缺基线（默认模式）：打印「跳过」并 exit 3，不抛裸异常。
 *
 * 行级 diff 摘要：仅当核心 UI 文件变化、且显式传 `--prev-asar <旧 app.asar>`（或设
 * `DSH_PREV_ASAR`）时输出——把两侧文本按「CRLF→LF、剥 CSS Module 哈希类名前缀（6–8 位
 * 字母数字 + `_`）、去行尾空白」归一化后做行级 LCS，打印增删计数与前若干条变更行（限长）。
 * 基线不含旧源码，所以不传旧 asar 时只能给出字节/sha 变化并提示；不自动联网下载旧包。
 *
 * 用法：
 *   node scripts/host-drift.mjs                       # 默认检查（npm run check:host-drift）
 *   node scripts/host-drift.mjs --update-baseline     # 按当前本机 asar 重写基线
 *   node scripts/host-drift.mjs --prev-asar <path>    # 文件变化时附带行级 diff 摘要
 *
 * `--update-baseline` 无条件按当前 asar 重写基线；若当前与旧基线相比是 L3，会先打印警告
 * （是否升级宿主、是否改代码由人判断，脚本不代替决定）。
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HOST_ASAR, readAsarFile, readAsarJson } from './asar-read.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** 基线默认在仓库里；`DSH_HOST_BASELINE` 可指向别处（只读对照/临时实验用）。 */
const BASELINE_PATH = process.env.DSH_HOST_BASELINE ?? join(ROOT, 'docs', 'reference', 'host-baseline.json');
const EX_PREFIX = 'dsh/node_modules/@deepseek-ai/';
/** 当前写出的基线 schemaVersion；v1（旧基线）仍可读、可比较、可用 --update-baseline 迁移。 */
const SCHEMA_VERSION = 2;
const READABLE_SCHEMA_VERSIONS = Object.freeze([1, 2]);
const EXIT = Object.freeze({ L1: 0, L3: 1, L2: 2, SKIP: 3 });

/**
 * 8 个宿主包与各自要读的入口。一个包可登记多个入口（`node` = `lib/index.js`，
 * `client` = `lib/client.js` 浏览器运行期）；primitives 的 `client` 入口带 `required`。
 */
const PACKAGES = Object.freeze([
  { name: 'cordis', entries: [{ id: 'node', file: 'lib/index.js', kind: 'esm' }] },
  { name: 'dsh-host-webserver', entries: [{ id: 'node', file: 'lib/index.js', kind: 'esm' }] },
  { name: 'dsh-skill', entries: [{ id: 'node', file: 'lib/index.js', kind: 'esm' }] },
  { name: 'dsh-session', entries: [{ id: 'node', file: 'lib/index.js', kind: 'esm' }] },
  {
    name: 'dsh-client-locale',
    entries: [
      { id: 'node', file: 'lib/index.js', kind: 'esm' },
      { id: 'client', file: 'lib/client.js', kind: 'client' },
    ],
  },
  {
    name: 'dsh-client-ui-layout',
    entries: [
      { id: 'node', file: 'lib/index.js', kind: 'esm' },
      { id: 'client', file: 'lib/client.js', kind: 'client' },
    ],
  },
  {
    name: 'dsh-client-ui-sidebar',
    entries: [
      { id: 'node', file: 'lib/index.js', kind: 'esm' },
      { id: 'client', file: 'lib/client.js', kind: 'client' },
    ],
  },
  {
    name: 'dsh-client-ui-primitives',
    entries: [
      { id: 'node', file: 'lib/index.js', kind: 'esm' },
      { id: 'client', file: 'lib/client.js', kind: 'client', required: true },
    ],
  },
]);

/** 9 个核心 UI 文件（相对 `dsh/node_modules/@deepseek-ai/`）。 */
const CORE_FILES = Object.freeze([
  'dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx',
  'dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css',
  'dsh-client-ui-plugin-manager/src/client/MyPluginsWorkspace.tsx',
  'dsh-client-ui-plugin-manager/src/client/MyPluginsWorkspace.module.css',
  'dsh-client-ui-plugin-manager/src/client/PluginDetailShell.tsx',
  'dsh-client-ui-plugin-manager/src/client/UnifiedPluginDetail.module.css',
  'dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx',
  'dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css',
  'dsh-client-ui-plugin-market/src/client/PluginDetailSection.tsx',
]);

/** 12 条关键 CSS 刻度的固定键序（输出与基线都按这个顺序）。 */
const SCALE_KEYS = Object.freeze([
  'headerCompactHeight',
  'pageInset',
  'pageContentMax',
  'marketOuterMax',
  'mobileRule',
  'cardIconSize',
  'workspaceGridColumns',
  'mineSidebarWidth',
  'heroGridColumns',
  'detailColumns',
  'tabs',
  'marketCard',
]);

/** 三个复合刻度的固定子键序；其余 9 条刻度仍是字符串。 */
const COMPOSITE_SCALES = Object.freeze({
  detailColumns: Object.freeze(['gridTemplateColumns', 'gap', 'marginTop']),
  tabs: Object.freeze(['height', 'gap']),
  marketCard: Object.freeze(['gap', 'margin', 'padding']),
});

/** v1 串里每个子键的前缀（detailColumns 首项无前缀，其余全带键名）。 */
const V1_FIELD_PREFIX = Object.freeze({
  gridTemplateColumns: null,
  gap: 'gap:',
  marginTop: 'margin-top:',
  height: 'height:',
  margin: 'margin:',
  padding: 'padding:',
});

/** 基线指纹：sha256 前 12 位（48 bit）；足够识别漂移，同时把基线体积压在约 6KB。 */
const sha256 = (value) => createHash('sha256').update(value).digest('hex').slice(0, 12);
const short = (hash) => (typeof hash === 'string' ? hash.slice(0, 12) : String(hash));
const normalizeSpace = (value) => value.replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------------ 导出键 */

/**
 * 从 ESM 入口（`lib/index.js`）文本里取导出键集合。
 *
 * 只认 `export { … }`（含 `X as Y` 与 `as default`）、`export const/let/var/function/class X`
 * 与 `export default`；不执行宿主代码。
 *
 * @param {string} text - 入口文件全文。
 * @returns {string[]} 排序后的导出键名。
 */
function esmExports(text) {
  const keys = new Set();
  for (const match of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of match[1].split(',')) {
      const piece = part.trim();
      if (piece === '') continue;
      const parsed = /^(?:[A-Za-z0-9_$]+\s+as\s+)?([A-Za-z0-9_$]+)$/.exec(piece);
      if (parsed !== null) keys.add(parsed[1]);
    }
  }
  for (const match of text.matchAll(/^export\s+(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)) {
    keys.add(match[1]);
  }
  if (/^export\s+default\b/m.test(text)) keys.add('default');
  return [...keys].sort();
}

/**
 * 从 client 产物（`lib/client.js`）文本里取运行时导出键集合。
 *
 * 宿主的 client 产物把导出写成 `exports.<Name>=…` 的连续块（primitives 的 371 个全在末尾
 * 同一块里），不认 `Object.defineProperty(exports, "n", …)`——那是打包器内部子模块的
 * 局部 exports，不是模块顶层导出（primitives 里会多出 n/r/t 等假名字）。
 *
 * @param {string} text - client 产物全文。
 * @returns {string[]} 排序后的导出键名。
 */
function clientExports(text) {
  const keys = new Set();
  for (const match of text.matchAll(/exports\.([A-Za-z0-9_$]+)\s*=/g)) keys.add(match[1]);
  return [...keys].sort();
}

/**
 * 导出键集合的摘要。
 *
 * @param {string[]} names - 导出键名（任意顺序）。
 * @param {boolean} withNames - 是否把完整名字写进结果（primitives 不写）。
 * @returns {{count: number, names?: string[], sha256?: string}} 摘要；
 *   写了完整名字时不再重复存集合哈希（基线省体积）。
 */
function exportSummary(names, withNames) {
  const sorted = [...new Set(names)].sort();
  const summary = withNames
    ? { count: sorted.length, names: sorted }
    : { count: sorted.length, sha256: sha256(sorted.join('\n')) };
  return summary;
}

/**
 * 扫本插件 `src/client/**` 里从 primitives `/client` 导入的导出名。
 *
 * 这是 `required` 的活水：插件新增一个 primitives import，下一次检查就会要求宿主仍有它；
 * 基线里登记过的 required 也会被保留（并集）。读不到 `src/client` 时返回空数组。
 *
 * @returns {string[]} 排序去重后的导出名。
 */
function scanRequiredPrimitives() {
  const names = new Set();
  const root = join(ROOT, 'src', 'client');
  if (!existsSync(root)) return [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const abs = join(dir, entry);
      let info;
      try {
        info = statSync(abs);
      } catch {
        continue;
      }
      if (info.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!/\.(?:jsx?|tsx?)$/.test(entry)) continue;
      const text = readFileSync(abs, 'utf8');
      // 同时认 `import { … } from` 与 `export { … } from`（转出口同样把名字钉进 required）。
      // `import type` / `export type` 与 `{ type X }` 是纯类型引用，不计入运行时 required；
      // `X as Y` 取宿主名 X。已知边界：`export * from '…/client'` 不解析（静态拿不到名字）。
      const pattern = /\b(?:import|export)\s+(?!type\b)\{([^}]*)\}\s*from\s*['"]@deepseek-ai\/dsh-client-ui-primitives\/client['"]/g;
      for (const match of text.matchAll(pattern)) {
        for (const part of match[1].split(',')) {
          const piece = part.trim();
          if (piece === '' || /^type\s/.test(piece)) continue;
          const name = piece.split(/\s+as\s+/)[0].trim();
          if (name !== '') names.add(name);
        }
      }
    }
  };
  walk(root);
  return [...names].sort();
}

/* ------------------------------------------------------------------ 快照 */

/**
 * 读一个宿主包：版本与每个登记入口（`node` / `client`）的字节、sha256、导出摘要。
 *
 * @param {string} asarPath - app.asar 路径。
 * @param {{name: string, entries: Array<{id: string, file: string, kind: 'esm'|'client', required?: boolean}>}} pkg - 包描述。
 * @param {string[]} required - primitives 的 required 名单（仅 required 包使用）。
 * 每个入口只读一次、只解析一次导出：快照进基线，导出名集合留给 compareSnapshots 的
 * 增删导出比对（不写进基线）。
 *
 * @returns {{snapshot: {version: string, entries: Record<string, object>}, exportNames: Record<string, string[]>}|null}
 *   包或任一登记入口缺失时返回 `null`。
 */
function snapshotPackage(asarPath, pkg, required) {
  const base = `${EX_PREFIX}${pkg.name}/`;
  const manifest = readAsarJson(asarPath, `${base}package.json`);
  if (manifest === null || typeof manifest.version !== 'string') return null;
  const entries = {};
  const exportNames = {};
  for (const spec of pkg.entries) {
    const entryBuffer = readAsarFile(asarPath, `${base}${spec.file}`);
    if (entryBuffer === null) return null;
    const text = entryBuffer.toString('utf8');
    const names = spec.kind === 'client' ? clientExports(text) : esmExports(text);
    exportNames[spec.id] = names;
    const exports = exportSummary(names, spec.required !== true);
    if (spec.required === true) exports.required = required;
    entries[spec.id] = {
      entry: spec.file,
      bytes: entryBuffer.length,
      sha256: sha256(entryBuffer),
      exports,
    };
  }
  return { snapshot: { version: manifest.version, entries }, exportNames };
}

/* -------------------------------------------------------------- CSS 刻度 */

/** 去掉 CSS 注释，避免注释里的选择器/声明干扰提取。 */
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * 从 `{` 处向后做花括号配对，返回块体（不含外层花括号）。
 *
 * @param {string} css - 文本。
 * @param {number} braceIndex - `{` 的下标。
 * @returns {{start: number, end: number}|null} 块体起止下标。
 */
function blockAfter(css, braceIndex) {
  let depth = 0;
  for (let index = braceIndex; index < css.length; index += 1) {
    const ch = css[index];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return { start: braceIndex + 1, end: index };
    }
  }
  return null;
}

/**
 * 按行首锚定的选择器正则找第一条规则并返回块体。
 *
 * @param {string} css - 已去注释的 CSS。
 * @param {RegExp} regex - 命中选择器（末尾可带 `{`）的正则，不要带 g。
 * @returns {string|null} 块体；找不到返回 `null`。
 */
function ruleBody(css, regex) {
  const match = regex.exec(css);
  if (match === null) return null;
  const brace = css.indexOf('{', match.index);
  if (brace < 0) return null;
  const block = blockAfter(css, brace);
  return block === null ? null : css.slice(block.start, block.end);
}

/**
 * 取一条声明的值（到分号为止），空白归一化。
 *
 * @param {string|null} body - 规则块体。
 * @param {string} property - CSS 属性名（含 `--` 自定义属性）。
 * @returns {string|null} 归一化后的值；缺失返回 `null`。
 */
function declaration(body, property) {
  if (body === null) return null;
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[;{\\s])${escaped}\\s*:\\s*([^;]+);`).exec(body);
  return match === null ? null : normalizeSpace(match[1]);
}

/** 取整份 CSS 里某属性的第一次声明（自定义属性定义处）。 */
function firstDeclaration(css, property) {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*:\\s*([^;]+);`).exec(css);
  return match === null ? null : normalizeSpace(match[1]);
}

/** 复合刻度的子项齐了才返回对象（键序即传入顺序）；任一子项缺失整体记 `null`。 */
function structured(parts) {
  if (Object.values(parts).some((part) => part === null || part === undefined)) return null;
  return parts;
}

/**
 * 从四个宿主 CSS 源码里提取 12 条关键刻度（按 `SCALE_KEYS` 顺序）。
 *
 * @param {{pm: string, my: string, ud: string, ds: string}} sources - 四份 CSS 文本。
 * @returns {Record<string, string|null>} 刻度表。
 */
function extractCssScales(sources) {
  const pm = stripCssComments(sources.pm);
  const my = stripCssComments(sources.my);
  const ud = stripCssComments(sources.ud);
  const ds = stripCssComments(sources.ds);

  const tabPanel = ruleBody(pm, /(?:^|\n)\s*\.pageBody\s*>\s*\.tabPanel\s*,\s*\.pageBody\s*>\s*\.tabPage\s*\{/);
  const workspace = ruleBody(my, /(?:^|\n)\s*\.workspace\s*\{/);
  const hero = ruleBody(ud, /(?:^|\n)\s*\.hero\s*\{/);
  const columns = ruleBody(ud, /(?:^|\n)\s*\.columns\s*\{/);
  const tabs = ruleBody(ud, /(?:^|\n)\s*\.tabs\s*\{/);
  const card = ruleBody(ds, /(?:^|\n)\s*\.card\s*\{/);

  let mobileRule = null;
  for (const match of pm.matchAll(/@media\s*\(\s*max-width\s*:\s*([0-9.]+px)\s*\)\s*\{/g)) {
    const brace = pm.indexOf('{', match.index);
    const block = blockAfter(pm, brace);
    if (block === null) continue;
    const inset = declaration(pm.slice(block.start, block.end), '--plugin-page-inset');
    if (inset !== null) {
      mobileRule = `max-width:${match[1]};--plugin-page-inset:${inset}`;
      break;
    }
  }

  const values = {
    headerCompactHeight: firstDeclaration(pm, '--plugin-header-compact-height'),
    pageInset: firstDeclaration(pm, '--plugin-page-inset'),
    pageContentMax: firstDeclaration(pm, '--plugin-page-content-max'),
    marketOuterMax: declaration(tabPanel, 'max-width'),
    mobileRule,
    cardIconSize: firstDeclaration(pm, '--card-icon-size'),
    workspaceGridColumns: declaration(workspace, 'grid-template-columns'),
    mineSidebarWidth: firstDeclaration(my, '--mine-sidebar-width'),
    heroGridColumns: declaration(hero, 'grid-template-columns'),
    detailColumns: structured({
      gridTemplateColumns: declaration(columns, 'grid-template-columns'),
      gap: declaration(columns, 'gap'),
      marginTop: declaration(columns, 'margin-top'),
    }),
    tabs: structured({
      height: declaration(tabs, 'height'),
      gap: declaration(tabs, 'gap'),
    }),
    marketCard: structured({
      gap: declaration(card, 'gap'),
      margin: declaration(card, 'margin'),
      padding: declaration(card, 'padding'),
    }),
  };
  const ordered = {};
  for (const key of SCALE_KEYS) ordered[key] = values[key] ?? null;
  return ordered;
}

/**
 * 把一个刻度值归一化成用于比较的形态。
 * - 复合刻度：v2 对象取固定子键（缺失记 null）；旧 v1 的 `a | key:b` 串按固定键序还原成
 *   同形对象，任一子键缺失整体记 null（与提取失败同口径）。
 * - 其余 9 条字符串刻度原样返回。
 *
 * @param {string} key - 刻度键名。
 * @param {unknown} value - 基线或快照里的刻度值。
 * @returns {unknown} 归一化后的值。
 */
function normalizeScaleValue(key, value) {
  const fields = COMPOSITE_SCALES[key];
  if (fields === undefined) return value;
  if (typeof value === 'string') {
    const parts = value.split(' | ').map((part) => part.trim());
    const restored = {};
    for (const field of fields) {
      const prefix = V1_FIELD_PREFIX[field];
      let found;
      if (prefix === null) {
        found = parts[0];
      } else {
        const hit = parts.find((part) => part.startsWith(prefix));
        found = hit === undefined ? null : hit.slice(prefix.length).trim();
      }
      restored[field] = found === undefined || found === '' ? null : found;
    }
    return fields.some((field) => restored[field] === null) ? null : restored;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const restored = {};
    for (const field of fields) {
      const child = value[field];
      restored[field] = typeof child === 'string' && child !== '' ? child : null;
    }
    return restored;
  }
  return value;
}

/* ---------------------------------------------------------------- 读快照 */

/**
 * 读一份 asar，产出与基线同形的快照。
 *
 * @param {string} asarPath - app.asar 路径。
 * @returns {{hostVersion: string, asarBytes: number, packages: Record<string, object|null>,
 *   files: Record<string, object|null>, cssScales: Record<string, string|null>}|null}
 *   读不到 dsh/package.json 时返回 `null`。
 */
function snapshotHost(asarPath) {
  const manifest = readAsarJson(asarPath, 'dsh/package.json');
  if (manifest === null || typeof manifest.version !== 'string') return null;
  let asarBytes = 0;
  try {
    asarBytes = statSync(asarPath).size;
  } catch {
    return null;
  }

  const required = [...new Set([...scanRequiredPrimitives(), ...baselineRequired()])].sort();
  const packages = {};
  const exportNames = {};
  for (const pkg of PACKAGES) {
    const built = snapshotPackage(asarPath, pkg, required);
    packages[pkg.name] = built === null ? null : built.snapshot;
    if (built !== null) exportNames[pkg.name] = built.exportNames;
  }

  const files = {};
  for (const rel of CORE_FILES) {
    const buffer = readAsarFile(asarPath, `${EX_PREFIX}${rel}`);
    files[rel] = buffer === null ? null : { bytes: buffer.length, sha256: sha256(buffer) };
  }

  const readCss = (rel) => readAsarFile(asarPath, `${EX_PREFIX}${rel}`)?.toString('utf8') ?? '';
  const cssScales = extractCssScales({
    pm: readCss('dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css'),
    my: readCss('dsh-client-ui-plugin-manager/src/client/MyPluginsWorkspace.module.css'),
    ud: readCss('dsh-client-ui-plugin-manager/src/client/UnifiedPluginDetail.module.css'),
    ds: readCss('dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css'),
  });

  return { hostVersion: manifest.version, asarBytes, packages, exportNames, files, cssScales };
}

/** 读基线里 primitives 已登记的 required（基线缺失/坏掉时返回空数组）。 */
function baselineRequired() {
  try {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
    const required = baseline?.packages?.['dsh-client-ui-primitives']?.entries?.client?.exports?.required;
    return Array.isArray(required) ? required.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

/* -------------------------------------------------------------- 行级 diff */

/**
 * 剥 CSS Module 构建哈希前缀：`.yO5RqG_selector` → `.selector`（6–8 位字母数字 + 下划线）。
 * 源码 CSS 通常没有哈希前缀，这一步为构建产物/未来变化兜底。
 */
function stripCssModuleHashes(text) {
  return text.replace(/(^|[^A-Za-z0-9_-])\.([A-Za-z0-9]{6,8})_([A-Za-z][A-Za-z0-9_-]*)/g, '$1.$3');
}

/** 归一化宿主源码文本：CRLF→LF、剥哈希前缀、去行尾空白。 */
function normalizeHostText(text) {
  return stripCssModuleHashes(text.replace(/\r\n?/g, '\n'))
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n');
}

/**
 * 行级 diff 摘要：先裁公共前后缀，中间段小就做 LCS，大则退回多重集计数。
 *
 * @param {string[]} oldLines - 旧行。
 * @param {string[]} newLines - 新行。
 * @param {number} [maxSamples] - 最多返回的变更行样本数。
 * @returns {{added: number, removed: number, samples: Array<{sign: '+'|'-', line: string}>}} 摘要。
 */
function diffLines(oldLines, newLines, maxSamples = 8) {
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const a = oldLines.slice(start, oldEnd);
  const b = newLines.slice(start, newEnd);
  if (a.length === 0 && b.length === 0) return { added: 0, removed: 0, samples: [] };

  const clip = (line) => (line.length > 140 ? `${line.slice(0, 137)}…` : line);

  if (a.length * b.length <= 4_000_000) {
    const n = a.length;
    const m = b.length;
    const width = m + 1;
    const dp = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i * width + j] = a[i] === b[j]
          ? dp[(i + 1) * width + j + 1] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    let added = 0;
    let removed = 0;
    const samples = [];
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        i += 1;
        j += 1;
      } else if (j >= m || (i < n && dp[(i + 1) * width + j] >= dp[i * width + j + 1])) {
        removed += 1;
        if (samples.length < maxSamples) samples.push({ sign: '-', line: clip(a[i]) });
        i += 1;
      } else {
        added += 1;
        if (samples.length < maxSamples) samples.push({ sign: '+', line: clip(b[j]) });
        j += 1;
      }
    }
    return { added, removed, samples };
  }

  // 大文件兜底：多重集差（不保证顺序），只用于计数与样本。
  const pool = new Map();
  for (const line of a) pool.set(line, (pool.get(line) ?? 0) + 1);
  const addedLines = [];
  for (const line of b) {
    const count = pool.get(line) ?? 0;
    if (count > 0) pool.set(line, count - 1);
    else addedLines.push(line);
  }
  const removedLines = [];
  for (const [line, count] of pool) for (let k = 0; k < count; k += 1) removedLines.push(line);
  const samples = [
    ...removedLines.slice(0, Math.ceil(maxSamples / 2)).map((line) => ({ sign: '-', line: clip(line) })),
    ...addedLines.slice(0, Math.ceil(maxSamples / 2)).map((line) => ({ sign: '+', line: clip(line) })),
  ].slice(0, maxSamples);
  return { added: addedLines.length, removed: removedLines.length, samples };
}

/* ------------------------------------------------------------------ 对比 */

/**
 * 比较一个导出摘要与当前值。
 *
 * @param {object} args - 比较上下文。
 * @returns {string[]} 该导出面的变化项文本（已按等级前缀 `[L3]`/`[L1]`；新增导出是兼容变化，留 L1）。
 */
function compareExports({ label, baseline, current, currentNames, required }) {
  const notes = [];
  if (!baseline || !current) {
    notes.push(`[L3] ${label}：基线或当前快照缺导出摘要`);
    return notes;
  }
  const baseNames = Array.isArray(baseline.names) ? baseline.names : null;
  const names = Array.isArray(current.names) ? current.names : currentNames;
  if (baseNames !== null && Array.isArray(names)) {
    const removed = baseNames.filter((name) => !names.includes(name));
    const added = names.filter((name) => !baseNames.includes(name));
    for (const name of removed) notes.push(`[L3] ${label}：导出被删除 ${name}`);
    for (const name of added) notes.push(`[L1] ${label}：新增导出 ${name}`);
  } else {
    // primitives：基线只有 count + 排序集合哈希，没有完整名字。
    if (baseline.count !== current.count || baseline.sha256 !== current.sha256) {
      if (current.count < baseline.count) {
        notes.push(`[L3] ${label}：导出数量减少 ${baseline.count} → ${current.count}`);
      } else if (current.count === baseline.count) {
        notes.push(`[L3] ${label}：导出集合哈希变化且数量不变（${baseline.count}），无法排除删增相抵，保守判 L3`);
      } else {
        notes.push(`[L1] ${label}：导出数量增加 ${baseline.count} → ${current.count}（兼容新增，哈希 ${short(baseline.sha256)} → ${short(current.sha256)}）`);
      }
    }
  }
  const requiredList = [...new Set([...(baseline.required ?? []), ...(required ?? [])])];
  if (requiredList.length > 0 && Array.isArray(names)) {
    for (const name of requiredList) {
      if (!names.includes(name)) notes.push(`[L3] ${label}：required 导出缺失 ${name}`);
    }
  }
  return notes;
}

/**
 * 把快照与基线比一遍，产出分级与变化项。
 *
 * @param {object} baseline - 基线 JSON。
 * @param {object} current - 当前快照。
 * @param {{prevAsar?: string|null}} options - 可选旧 asar（用于行级 diff）。
 * @returns {{grade: 'L1'|'L2'|'L3', changes: string[], notes: string[]}} 分级、变化项与附加说明。
 */
function compareSnapshots(baseline, current, options = {}) {
  const order = { L1: 0, L2: 1, L3: 2 };
  let grade = 'L1';
  const changes = [];
  const notes = [];
  const raise = (level) => { if (order[level] > order[grade]) grade = level; };
  const add = (level, text) => {
    raise(level);
    changes.push(`[${level}] ${text}`);
  };
  const applyNote = (note) => {
    if (note.startsWith('[L3]')) add('L3', note.slice(4).trim());
    else if (note.startsWith('[L2]')) add('L2', note.slice(4).trim());
    else if (note.startsWith('[L1]')) add('L1', note.slice(4).trim());
    else changes.push(note);
  };

  if (baseline.hostVersion !== current.hostVersion) {
    changes.push(`[L1] 宿主版本 ${baseline.hostVersion} → ${current.hostVersion}`);
  }
  if (baseline.asarBytes !== current.asarBytes) {
    changes.push(`[L1] asar 字节 ${baseline.asarBytes} → ${current.asarBytes}`);
  }

  for (const pkg of PACKAGES) {
    const base = baseline.packages?.[pkg.name];
    const now = current.packages?.[pkg.name];
    if (now === null || now === undefined) {
      add('L3', `宿主包缺失或入口读不到：${pkg.name}`);
      continue;
    }
    if (base === undefined) {
      add('L1', `基线未登记的新宿主包：${pkg.name}（${now.version}，兼容新增，建议刷新基线）`);
      continue;
    }
    if (base.version !== now.version) {
      changes.push(`[L1] ${pkg.name} 版本 ${base.version} → ${now.version}`);
    }
    for (const spec of pkg.entries) {
      const label = `${pkg.name}/${spec.id}`;
      const baseEntry = base.entries?.[spec.id];
      const nowEntry = now.entries?.[spec.id];
      if (nowEntry === undefined || nowEntry === null) {
        add('L3', `宿主包入口缺失：${label}（${spec.file}）`);
        continue;
      }
      if (baseEntry === undefined || baseEntry === null) {
        add('L1', `基线未登记的新入口：${label}（${spec.file}，${nowEntry.bytes} B，兼容新增，建议刷新基线）`);
        continue;
      }
      if (baseEntry.bytes !== nowEntry.bytes || baseEntry.sha256 !== nowEntry.sha256) {
        changes.push(`[L1] ${label} 入口 ${spec.file} 字节 ${baseEntry.bytes} → ${nowEntry.bytes}、sha ${short(baseEntry.sha256)} → ${short(nowEntry.sha256)}（入口实现字节变化，导出集合未据此升级等级）`);
      }
      const required = spec.required === true
        ? [...new Set([...(baseEntry.exports?.required ?? []), ...(nowEntry.exports?.required ?? [])])]
        : [];
      for (const note of compareExports({
        label,
        baseline: baseEntry.exports,
        current: nowEntry.exports,
        currentNames: current.exportNames?.[pkg.name]?.[spec.id],
        required,
      })) applyNote(note);
    }
  }

  for (const rel of CORE_FILES) {
    const base = baseline.files?.[rel];
    const now = current.files?.[rel];
    if (now === null || now === undefined) {
      add('L3', `核心 UI 文件在 asar 中缺失：${rel}`);
      continue;
    }
    if (base === undefined) {
      add('L1', `基线未登记的核心 UI 文件：${rel}（兼容新增登记项，建议刷新基线）`);
      continue;
    }
    if (base.bytes === now.bytes && base.sha256 === now.sha256) continue;
    add('L2', `核心 UI 文件变化：${rel}（${base.bytes} → ${now.bytes} B，sha ${short(base.sha256)} → ${short(now.sha256)}）`);
    const prevAsar = options.prevAsar ?? process.env.DSH_PREV_ASAR ?? null;
    if (prevAsar === null || prevAsar === '') {
      notes.push(`  ${rel}: 未提供 --prev-asar，跳过行级 diff 摘要`);
      continue;
    }
    if (!existsSync(prevAsar)) {
      notes.push(`  ${rel}: --prev-asar 不存在（${prevAsar}），跳过行级 diff 摘要`);
      continue;
    }
    const oldBuffer = readAsarFile(prevAsar, `${EX_PREFIX}${rel}`);
    const newBuffer = readAsarFile(HOST_ASAR, `${EX_PREFIX}${rel}`);
    if (oldBuffer === null || newBuffer === null) {
      notes.push(`  ${rel}: 旧/新 asar 里读不到该文件，跳过行级 diff 摘要`);
      continue;
    }
    const summary = diffLines(
      normalizeHostText(oldBuffer.toString('utf8')).split('\n'),
      normalizeHostText(newBuffer.toString('utf8')).split('\n'),
    );
    notes.push(`  ${rel}: 归一化行 diff +${summary.added} / -${summary.removed}`);
    for (const sample of summary.samples) notes.push(`    ${sample.sign} ${sample.line}`);
  }

  const baseScales = baseline.cssScales ?? {};
  const nowScales = current.cssScales ?? {};
  for (const key of SCALE_KEYS) {
    if (!(key in baseScales)) continue;
    const expected = normalizeScaleValue(key, baseScales[key]);
    const actual = normalizeScaleValue(key, nowScales[key]);
    if (actual === null || actual === undefined) {
      add('L3', `关键 CSS 刻度无法提取：${key}（基线 ${JSON.stringify(baseScales[key])}）`);
    } else if (COMPOSITE_SCALES[key] !== undefined) {
      for (const field of COMPOSITE_SCALES[key]) {
        const before = expected === null || expected === undefined ? null : expected[field] ?? null;
        const after = actual[field] ?? null;
        if (before !== after) {
          add('L3', `关键 CSS 刻度变化：${key}.${field} ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
        }
      }
    } else if (actual !== expected) {
      add('L3', `关键 CSS 刻度变化：${key} ${JSON.stringify(expected)} → ${JSON.stringify(actual)}`);
    }
  }

  return { grade, changes, notes };
}

/* ------------------------------------------------------------------ 基线 */

/**
 * 把快照写成人类可读、diff 友好的基线文本：一行一个包 / 文件 / 刻度，紧凑 JSON 值。
 *
 * @param {object} snapshot - 当前快照。
 * @returns {string} 基线文件全文（末尾带换行）。
 */
function formatBaseline(snapshot) {
  const lines = [];
  lines.push('{');
  lines.push(`  "schemaVersion": ${SCHEMA_VERSION},`);
  lines.push(`  "hostVersion": ${JSON.stringify(snapshot.hostVersion)},`);
  lines.push(`  "asarBytes": ${snapshot.asarBytes},`);
  lines.push('  "sha256Prefix": 12,');
  lines.push('  "packages": {');
  PACKAGES.forEach((pkg, index) => {
    const value = snapshot.packages[pkg.name];
    const comma = index === PACKAGES.length - 1 ? '' : ',';
    lines.push(`    ${JSON.stringify(pkg.name)}: ${JSON.stringify(value)}${comma}`);
  });
  lines.push('  },');
  lines.push('  "files": {');
  CORE_FILES.forEach((rel, index) => {
    const comma = index === CORE_FILES.length - 1 ? '' : ',';
    lines.push(`    ${JSON.stringify(rel)}: ${JSON.stringify(snapshot.files[rel])}${comma}`);
  });
  lines.push('  },');
  lines.push('  "cssScales": {');
  SCALE_KEYS.forEach((key, index) => {
    const comma = index === SCALE_KEYS.length - 1 ? '' : ',';
    lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(snapshot.cssScales[key])}${comma}`);
  });
  lines.push('  }');
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

/**
 * 校验基线 JSON 的形状；坏基线直接给出可操作的报错（不抛裸异常）。
 *
 * @param {unknown} baseline - 解析后的 JSON。
 * @returns {string|null} 错误消息；形状合格返回 `null`。
 */
function validateBaseline(baseline) {
  if (typeof baseline !== 'object' || baseline === null || Array.isArray(baseline)) return '基线不是 JSON 对象';
  if (!READABLE_SCHEMA_VERSIONS.includes(baseline.schemaVersion)) {
    return `基线 schemaVersion=${JSON.stringify(baseline.schemaVersion)}，本脚本只认 1（旧 v1）与 ${SCHEMA_VERSION}（当前 v2）`;
  }
  if (typeof baseline.hostVersion !== 'string') return '基线缺 hostVersion';
  if (typeof baseline.packages !== 'object' || baseline.packages === null) return '基线缺 packages';
  if (typeof baseline.files !== 'object' || baseline.files === null) return '基线缺 files';
  if (typeof baseline.cssScales !== 'object' || baseline.cssScales === null) return '基线缺 cssScales';
  return null;
}

/* -------------------------------------------------------------------- CLI */

/**
 * 打印分级结论与变化项。
 *
 * @param {'L1'|'L2'|'L3'} grade - 分级。
 * @param {string[]} changes - 变化项。
 * @param {string[]} notes - 附加说明（如 diff 摘要）。
 * @returns {void}
 */
function printResult(grade, changes, notes) {
  console.log('变化项：');
  if (changes.length === 0) console.log('  无（版本、导出集合、核心 UI 文件与关键刻度均与基线一致）');
  for (const change of changes) console.log(`  ${change}`);
  for (const note of notes) console.log(note);
  if (grade === 'L1') {
    console.log('分级：L1 绿灯——接口/导出兼容、核心 UI 文件无实质改动、关键 CSS 刻度未变（可登记 supportedHosts 并刷新基线；不改 UI、不发版）');
  } else if (grade === 'L2') {
    console.log('分级：L2 黄灯——核心 UI 文件有细微 UI/样式调整，关键刻度未破坏（记录 diff，攒到 rc 或正式版统一收口；本轮不改业务代码）');
  } else {
    console.log('分级：L3 红灯——导出/接口/布局有破坏性变化（停止登记 supportedHosts，按上方清单定向修复后发 patch）');
  }
}

function main() {
  const argv = process.argv.slice(2);
  let update = false;
  let prevAsar = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--update-baseline') {
      update = true;
      continue;
    }
    if (arg === '--prev-asar') {
      const value = argv[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        console.error('host-drift: --prev-asar 后面要跟一个 app.asar 路径');
        process.exit(EXIT.L3);
      }
      prevAsar = value;
      index += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log('用法：node scripts/host-drift.mjs [--update-baseline] [--prev-asar <旧 app.asar>]');
      console.log('退出码：L1=0，L3=1，L2=2，缺 asar/基线跳过=3');
      process.exit(0);
    }
    console.error(`host-drift: 未知参数 ${JSON.stringify(arg)}`);
    process.exit(EXIT.L3);
  }

  if (!existsSync(HOST_ASAR)) {
    console.error(`host-drift: 跳过——未找到宿主 asar：${HOST_ASAR}`);
    console.error('  用 DSH_APP_ASAR 指向本机 app.asar 后重试。');
    process.exit(EXIT.SKIP);
  }

  let current;
  try {
    current = snapshotHost(HOST_ASAR);
  } catch (error) {
    console.error(`host-drift: 跳过——读取宿主 asar 失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(EXIT.SKIP);
  }
  if (current === null) {
    console.error(`host-drift: 跳过——读不到宿主 asar 里的 dsh/package.json：${HOST_ASAR}`);
    process.exit(EXIT.SKIP);
  }
  console.log(`host-drift: 宿主 ${current.hostVersion}（${HOST_ASAR}，${current.asarBytes} B）`);

  let baseline = null;
  if (existsSync(BASELINE_PATH)) {
    try {
      baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
    } catch (error) {
      console.error(`host-drift: 基线不是合法 JSON：${BASELINE_PATH}（${error instanceof Error ? error.message : String(error)}）`);
      process.exit(EXIT.L3);
    }
    const problem = validateBaseline(baseline);
    if (problem !== null) {
      console.error(`host-drift: 基线形状不合法：${problem}（${BASELINE_PATH}）`);
      process.exit(EXIT.L3);
    }
  }

  if (update) {
    if (baseline !== null) {
      const prior = compareSnapshots(baseline, current, { prevAsar });
      console.log(`host-drift: 旧基线 ${baseline.hostVersion}，当前对比分级 ${prior.grade}`);
      if (prior.grade === 'L3') {
        console.error('host-drift: 警告——当前宿主相对旧基线是 L3（破坏性变化）；--update-baseline 仍会按当前 asar 重写基线，请先确认是否真要升级宿主。');
      }
    } else {
      console.log('host-drift: 旧基线不存在，按当前 asar 生成首份基线');
    }
    for (const pkg of PACKAGES) {
      if (current.packages[pkg.name] === null) {
        console.error(`host-drift: 当前 asar 缺宿主包 ${pkg.name} 或其入口，无法生成完整基线`);
        process.exit(EXIT.L3);
      }
    }
    for (const rel of CORE_FILES) {
      if (current.files[rel] === null) {
        console.error(`host-drift: 当前 asar 缺核心 UI 文件 ${rel}，无法生成完整基线`);
        process.exit(EXIT.L3);
      }
    }
    const missingScales = SCALE_KEYS.filter((key) => current.cssScales[key] === null);
    if (missingScales.length > 0) {
      console.error(`host-drift: 当前 asar 里有刻度提取失败（${missingScales.join('、')}），无法生成完整基线`);
      process.exit(EXIT.L3);
    }
    const text = formatBaseline(current);
    writeFileSync(BASELINE_PATH, text);
    console.log(`host-drift: 已写入 docs/reference/host-baseline.json（${Buffer.byteLength(text, 'utf8')} B，宿主 ${current.hostVersion}）`);
    process.exit(0);
  }

  if (baseline === null) {
    console.error(`host-drift: 跳过——未找到基线 ${BASELINE_PATH}`);
    console.error('  先跑 npm run check:host-drift -- --update-baseline 生成基线。');
    process.exit(EXIT.SKIP);
  }

  console.log(`host-drift: 基线 ${baseline.hostVersion}（docs/reference/host-baseline.json）`);
  const result = compareSnapshots(baseline, current, { prevAsar });
  printResult(result.grade, result.changes, result.notes);
  process.exit(EXIT[result.grade]);
}

try {
  main();
} catch (error) {
  console.error(`host-drift: 失败——${error instanceof Error ? error.message : String(error)}`);
  process.exit(EXIT.L3);
}
