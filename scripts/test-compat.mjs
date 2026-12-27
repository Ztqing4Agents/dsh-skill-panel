#!/usr/bin/env node
/**
 * 真机冒烟：把 2026-11-19 的 rc.5 手工复核固化成一条命令，0.2.3 起扩到七条判据，
 * 0.3.0 起为「provides 模型」再加一条 H8。
 *
 * 判据（缺一不可）：
 *   H1 本机 `app.asar` 里的宿主版本 = `--host`（不给就比 `hosts.mjs` 的 `developmentHost`）
 *      —— 这条防「拿错宿主验」，不一致直接停，别让后面半天的读数作废；
 *   H2 `/api/dsh-skill-panel/health` 返回 `OK` 且 `complete: true`；
 *   H3 页面出现 `[data-skc-panel]`（面板真的挂载了，不是白屏）；
 *   H4 宿主「插件」页侧栏里本包条目 `data-plugin-status` 不是 `disabled`
 *      （0.4 把已安装插件收进左侧分组栏；条目被默认 10 项折叠时先经侧栏搜索框筛出）
 *      —— `inject` 与 `ctx.*` 对不上时整页 boot 失败、entry 被打成 disabled；
 *   H5 控制台没有 error 级日志，且四条「模块表出事」的负判据原文一条都别出现：
 *      `cannot get property "…" without inject`（读到未声明的服务）、
 *      `client-modules: require("…") missed the module table`（同步 require 落空）、
 *      `client-modules: cannot resolve "…"`（动态 import 落空）、
 *      `loaded without registering "…" via __ModuleLoader__.load`（产物没注册自己）；
 *   H6 shell 的静态种子表仍是 0.3.0 起的那 3 项（`@deepseek-ai/cordis` / `zod` /
 *      `@deepseek-ai/dsh-client-store`）—— 0.2.3 的 11 项大表在 0.3.0 被拆开：
 *      React 四件套与 `@tanstack/react-virtual` 改由 next 包 provides，primitives 靠它自己的
 *      `dsh.client.immediately` 进 client 图；这一条守「表没变样」，掉项就是整页白屏；
 *   H8 `@deepseek-ai/dsh-client-ui-react` 的 `provides` 覆盖那 5 个模块 id
 *      —— H6 只说「seed 表里没有它」，H8 说「它由谁给」；两半合起来才是完整的模块表事实
 *      （只改 H6 的期望值会让「react 到底从哪来」无人守）；
 *   H7 十五条路由在**无凭据**下仍可达：宿主自 0.2.3 起把缺省的 `auth` 当 `required`，
 *      没有 Peer 就由鉴权层回 401（宿主没有任何鉴权提供方时 503）；这里逐条发一个
 *      「只读要 200、写路由必然 4xx」的请求并带 `credentials: 'omit'`，要求状态码不是
 *      401 / 403 / 503 —— 写路由用必然被拒的坏参数（空 body / 非法枚举）判「不是被鉴权层
 *      挡的」，不写盘、不联网。
 *   H9  顶栏与侧栏左缘贴齐：`[data-skc-bar]` 与 `.skc_navigationShell` 的左缘相对
 *      `[data-skc-panel]` 左缘偏差各 <= 1px；
 *   H10 切换零水平抖动：欢迎态 → 点击 fixture 技能 → 重复点击同一技能，三态下
 *      `[data-skc-bar]`、`.skc_detailPane` 与 `.skc_workspaceContent` 的宽度变化为 0px；
 *      前置：选中 fixture 的稳定状态下 `.skc_detailPane` 必须纵向溢出
 *      （`scrollHeight > clientHeight`），否则滚动容器未成形、本判据直接 FAIL；
 *   H11 版本栏垂直对齐：隔离 home 里带 `_meta.json` 的 fixture 技能让上游版本块出现，
 *      「版本信息」标题与「重新检查」按钮的垂直中线偏差 <= 2px；
 *   H12 暗色主题无硬编码溢出：CDP 模拟 `prefers-color-scheme: dark` 后，`[data-skc-panel]`、
 *      `.skc_pageBody`、`.skc_workspace` 等主要容器的**有效背景**（自身沿祖先链向上找第一个
 *      非透明 background-color 并做 alpha 合成，兜底宿主基座）必须等于宿主基座
 *      `var(--dsw-alias-bg-base)` 的暗色值且不得为白色；同时保留透明直读读数；
 *   H13 窄屏切换（700px <= 740px）：视口缩窄后 `.skc_workspace[data-compact]` 自动切单列、
 *      隐藏侧栏、显示返回栏 `.skc_mobileBar`，详情区出现 `SegmentedTabs`（>= 2 个 tab）。
 *
 * 隔离：自建 `DSH_HOME`（`mkdtemp`）+ 一个只装本包的 profile（`node_modules/<包名>` 软链到仓库根），
 * 用宿主自带的 `dsh web --no-open --port 0` 起实例，从 stdout 取带 token 的 URL。
 * **绝不触碰真实 `~/.dsh`，也不连正在运行的 GUI**（端口由系统分配，永远取 0 号端口的实际值）。
 * 隔离 home 的 `skills/` 里会写一个最小 fixture 技能（`compat-fixture`，带 market 形态
 * `_meta.json`），正文是 60 行列表项（真实 MarkdownText 产出 60 个块，让详情滚动容器在
 * 1440×920 下纵向溢出），供 H9–H13 选中并让 H11 的版本块真实出现；它的自动版本检查在浏览器侧用
 * CDP `Fetch` 拦截并回 200（不联网、不产生 4xx 控制台日志），H7 前关闭拦截。
 *
 * 收尾：实例与浏览器都以 `detached` 起、按**进程组**杀；临时目录无论成败都删。
 * Ctrl-C / `kill -TERM` 也走同一套收尾（幂等），收尾完以 130 / 143 退出，
 * 不留孤儿进程、不留临时目录；`--keep` 只保留隔离目录（实例与浏览器照杀）。
 *
 * 退出码：0 全绿；1 判据失败或参数错误；2 环境缺件（缺 Chrome / 缺宿主，打印「跳过」并说明怎么补）；
 *        130 / 143 被 SIGINT / SIGTERM 中断。
 *
 * 用法：node scripts/test-compat.mjs [--host <version>] [--keep]
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HOST_ASAR, listAsarEntries, readAsarFile, readAsarJson } from './asar-read.mjs';
import { CHROME, killTree, launch } from './cdp.mjs';
import { developmentHost, supportedHosts } from './hosts.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/* ------------------------------------------------------------------ 参数（严格） */

const USAGE = [
  '用法：node scripts/test-compat.mjs [--host <version>] [--keep]',
  `  --host <version>  要验的宿主版本，必须是 supportedHosts 之一（默认 ${developmentHost}）`,
  '  --keep            保留隔离用的临时 DSH_HOME 并打印路径（实例与浏览器照杀）',
  `可用宿主：${supportedHosts.join('、')}`,
].join('\n');

/**
 * 参数不对就立刻停下并打印用法：绝不静默回退到默认值，否则「拼错的参数」会变成
 * 一次看似通过的 13 秒验收。
 *
 * @param {string} message - 哪里不对。
 * @returns {never} 总是退出（exit 1）。
 */
function usageError(message) {
  console.error(`test-compat: ${message}`);
  console.error('');
  console.error(USAGE);
  process.exit(1);
}

const argv = process.argv.slice(2);
let hostArg;
let KEEP = false;
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index];
  if (arg === '--keep') {
    KEEP = true;
    continue;
  }
  if (arg === '--host') {
    const value = argv[index + 1];
    if (value === undefined || value === '' || value.startsWith('--')) {
      usageError('--host 后面要跟一个宿主版本');
    }
    hostArg = value;
    index += 1;
    continue;
  }
  usageError(`未知参数 ${JSON.stringify(arg)}`);
}
if (hostArg !== undefined && !supportedHosts.includes(hostArg)) {
  usageError(`--host ${hostArg} 不在 supportedHosts 里`);
}
const declaredHost = hostArg ?? developmentHost;

/* --------------------------------------------------- 环境（缺件走独立分支：跳过） */

const APP_BIN = process.env.DSH_APP_BIN ?? '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
const DSH_BIN = `${HOST_ASAR}/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js`;
/** 隔离 profile 必须挂的宿主基础包，与真机复核用的 profile 一致。 */
const BASE_BUNDLES = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'];
const pkgName = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).name;

/** H9–H13 选中的最小 fixture 技能：market 形态 `_meta.json` 让上游版本块（H11）真实出现。 */
const FIXTURE_SKILL = 'compat-fixture';
const FIXTURE_OWNER = 'compat-owner';
const FIXTURE_VERSION = '1.0.0';

/** H6 要读的 shell 产物所在的 asar 目录（`index-<hash>.js` 是 shell 本体）。 */
const SHELL_DIR = 'dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/';

/** H8 要读的包目录（`EX/` 记号的字面形态，见 `docs/reference/host-plugin-page.md`「证据记号与 asar 读法」）。 */
const EX_DIR = 'dsh/node_modules/@deepseek-ai/';

/**
 * H6 的期望值：0.3.0 起（0.4.0-alpha.1 实测不变）宿主 shell 里 `staticModules` 返回的平台种子模块（3 项）。
 *
 * 与 `test/contracts/bundle-contract.test.mjs` 的 `SEED_MODULES` 逐项相同——那边守「产物只 require
 * 平台给得到的模块」，这边守「宿主真的还给这些」。两处各存一份是故意的：一边读不到对方的
 * 存在理由（一个是产物契约、一个是宿主读数），改一处就得同时改另一处，改漏了这边会红着说话。
 *
 * 0.2.3 的 11 项大表为什么要拆：0.3.0 把 React 与 primitives 移出静态链接，
 * React 改由 `@deepseek-ai/dsh-client-ui-react` 的 `provides` 提供（H8 守），
 * primitives 靠自己的 `dsh.client.immediately` 进 client 图（不在任何一张表里）。
 */
const SEED_MODULES = Object.freeze([
  '@deepseek-ai/cordis',
  'zod',
  '@deepseek-ai/dsh-client-store',
]);

/**
 * H8 的期望值：`@deepseek-ai/dsh-client-ui-react` 的 `provides` 交给 client 图的模块 id。
 *
 * 这是一张**映射表**而不是「多几个种子」：值是一个 `require => require('./client.react.js')`
 * 的转发器，React 自己仍在那个包的另一份 chunk 里。所以断言对象是键集合（谁被提供），
 * 不是「react 是否已链接进 shell」。
 */
const PROVIDED_MODULES = Object.freeze([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@tanstack/react-virtual',
]);

/** 提供 `PROVIDED_MODULES` 的那个包（**不带 scope**：`EX_DIR` 已经以 `@deepseek-ai/` 结尾）。 */
const PROVIDES_PACKAGE = 'dsh-client-ui-react';

/**
 * 从 shell 产物里取出静态种子表的条目名。
 *
 * 不认标识符名（`UV` 这类压缩名每次构建都换），只顺着「`staticModules:` 后面那个零参调用」
 * 找到它的定义，再读 `Object.values({…})` 的对象字面量：取不到的键名一律按「形状变了」处理，
 * 让判据红着说话，而不是静默当成「没有种子表」。
 *
 * **工厂名不许写死**：每条目的值是一个 `工厂("id", chunk)` 调用，而工厂是每个模块各自的压缩名
 * （0.2.3 恰好只有 `Ji(` / `e1(` 两种，0.3.0 变成 `Nl(` / `nw(` 这种一模块一个）。曾经把这两个
 * 名字写进正则，结果 0.3.0 上整表解析成 `[]`——判据红着，但红的原因是探针腐化而不是表变了。
 * 现在只认「键名 + 冒号 + 任意标识符 + 左括号」这个形状。
 *
 * @param {string} text - shell 产物全文。
 * @returns {string[]|null} 条目名，顺序即登记顺序；定位失败返回 `null`。
 */
function seedModulesOf(text) {
  const callAt = text.indexOf('staticModules:');
  if (callAt < 0) return null;
  const ref = /staticModules:\s*([A-Za-z_$][\w$]*)\s*\(\s*\)/.exec(text.slice(callAt, callAt + 200));
  if (ref === null) return null;
  const marker = `function ${ref[1]}(){return Object.values({`;
  const at = text.indexOf(marker);
  if (at < 0) return null;
  const bodyAt = at + marker.length;
  const endAt = text.indexOf('})}', bodyAt);
  const body = text.slice(bodyAt, endAt < 0 ? bodyAt + 4096 : endAt);
  const ids = [];
  for (const match of body.matchAll(/(?:"([^"]+)"|([A-Za-z_$][\w$]*)):\s*[A-Za-z_$][\w$]*\s*\(/g)) {
    ids.push(match[1] ?? match[2]);
    if (ids.length > 64) break;
  }
  return ids;
}

/**
 * 从某个 client 包的产物里取出 `__ModuleLoader__.load({ …, provides: { … } })` 的键集合。
 *
 * `provides` 是 0.3.0 起的新形状：值是一枚转发器（`"react": require => require("./client.react.js")`），
 * 所以读的是**键**——「谁被这一包提供给整个 client 图」。用括号配对切对象体，不靠字符串截断：
 * 转发器里还有 `(`、`)`，按字符扫深度才稳。
 *
 * @param {string} packageName - `EX_DIR` 之下的包名（不带 scope，如 `dsh-client-ui-react`）。
 * @returns {string[]|null} 提供的模块 id（登记顺序）；包缺失或没有 `provides` 时返回 `null`。
 */
function providesOf(packageName) {
  const text = readAsarFile(HOST_ASAR, `${EX_DIR}${packageName}/lib/client.js`)?.toString('utf8') ?? null;
  if (text === null) return null;
  const at = text.indexOf('provides:');
  if (at < 0) return null;
  const open = text.indexOf('{', at);
  if (open < 0) return null;
  let depth = 0;
  let close = -1;
  for (let index = open; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { close = index; break; }
    }
  }
  if (close < 0) return null;
  const body = text.slice(open + 1, close);
  return [...body.matchAll(/"([^"]+)"\s*:\s*[A-Za-z_$][\w$]*\s*=>/g)].map((match) => match[1]);
}

/**
 * H5 的负判据原文：这几句出现即「模块表 / 服务声明出问题」，逐条列出好定位。
 * 第一句来自 shell 的 `ctx` 严格代理，后三句来自宿主 `dsh-client-modules` 的 throw 文本。
 */
const NEGATIVE_PATTERNS = Object.freeze([
  { id: 'inject', text: 'cannot get property', hint: '读到 inject 未声明的服务（整页 boot 会失败）' },
  { id: 'module-table', text: 'missed the module table', hint: '同步 require 没落在静态种子表里' },
  { id: 'resolve', text: 'cannot resolve', hint: '动态 import 解析不到模块' },
  { id: 'registering', text: 'loaded without registering', hint: '产物执行了却没注册自己的模块行' },
]);

/**
 * H7 的十五条探针（三条只读要 200、十二条写路由要 4xx）：每条都不写盘、不联网。
 *
 * 写路由一律发空 body：它们在读到第一个字段时就返回 `400`，永远走不到落盘；只读路由挑
 * 不需要上游的那些（`list` / `health` / `market/installed`），其余带一个非法枚举值让它
 * 在参数白名单处就停。`expected` 是「这条路由自己给出的答案」，不是鉴权层给出的。
 */
const ANONYMOUS_PROBES = Object.freeze([
  { route: 'list', method: 'GET', path: '/api/dsh-skill-panel/list', expected: 200 },
  { route: 'toggle', method: 'POST', path: '/api/dsh-skill-panel/toggle', body: {}, expected: 400 },
  { route: 'providerToggle', method: 'POST', path: '/api/dsh-skill-panel/provider-toggle', body: {}, expected: 400 },
  { route: 'health', method: 'GET', path: '/api/dsh-skill-panel/health', expected: 200 },
  { route: 'detail', method: 'GET', path: '/api/dsh-skill-panel/detail?name=NOT_A_NAME', expected: 400 },
  { route: 'marketBootstrap', method: 'GET', path: '/api/dsh-skill-panel/market/bootstrap?source=bogus', expected: 400 },
  { route: 'marketList', method: 'GET', path: '/api/dsh-skill-panel/market/list?sort=bogus', expected: 400 },
  { route: 'marketDetail', method: 'GET', path: '/api/dsh-skill-panel/market/detail?source=all&owner=x&slug=y', expected: 400 },
  { route: 'marketInstalled', method: 'GET', path: '/api/dsh-skill-panel/market/installed', expected: 200 },
  { route: 'marketInstall', method: 'POST', path: '/api/dsh-skill-panel/market/install', body: {}, expected: 400 },
  { route: 'marketVersions', method: 'GET', path: '/api/dsh-skill-panel/market/versions?source=all&owner=x&slug=y', expected: 400 },
  { route: 'marketUpdate', method: 'POST', path: '/api/dsh-skill-panel/market/update', body: {}, expected: 400 },
  { route: 'marketIcons', method: 'POST', path: '/api/dsh-skill-panel/market/icons', body: {}, expected: 400 },
  { route: 'add', method: 'POST', path: '/api/dsh-skill-panel/add', body: {}, expected: 400 },
  { route: 'remove', method: 'POST', path: '/api/dsh-skill-panel/remove', body: {}, expected: 400 },
]);

/**
 * 环境缺件：这不是「判据没通过」，单独一条分支，打印「跳过」并 exit 2，不混进 N/M 的计数。
 *
 * @param {string} what - 缺什么。
 * @param {string} detail - 具体路径 / 现象。
 * @param {string} howTo - 怎么补。
 * @returns {never} 总是退出（exit 2）。
 */
function missingEnvironment(what, detail, howTo) {
  console.error(`test-compat: 跳过——${what}`);
  console.error(`  ${detail}`);
  console.error(`  ${howTo}`);
  process.exit(2);
}

if (typeof WebSocket !== 'function') {
  missingEnvironment('这个 Node 没有全局 WebSocket', `node ${process.version}`, '用 Node 22+ 跑本脚本（CDP 走内置 WebSocket）');
}
if (!existsSync(APP_BIN)) {
  missingEnvironment('未找到宿主可执行文件', `路径：${APP_BIN}`, '装 DeepSeek Harness 桌面端，或用 DSH_APP_BIN 指向它的可执行文件');
}
const manifest = readAsarJson(HOST_ASAR, 'dsh/package.json');
if (manifest === null || typeof manifest.version !== 'string') {
  missingEnvironment('读不到宿主 asar 里的 dsh/package.json', `路径：${HOST_ASAR}`, '确认宿主装完整，或用 DSH_APP_ASAR 指向它的 app.asar');
}
if (!existsSync(CHROME)) {
  missingEnvironment('未找到 Chrome', `路径：${CHROME}`, '装 Google Chrome，或用 CHROME_BIN 指向它的可执行文件');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** 只留最后若干行，避免把宿主的整段启动日志倒进终端。 */
const tail = (text, lines = 20) => text.split('\n').filter((line) => line.trim() !== '').slice(-lines).join('\n');

/* --------------------------------------------------------------- 判据收集 */

const results = [];
const consoleErrors = [];
/** H7 开始前记下的条数：它之后进来的 4xx 网络日志是探针自己故意打出来的，不该混进 H5 的读数与报表。 */
let probeNoiseFrom = null;

/**
 * 记一条判据。
 *
 * @param {string} id - 判据编号（H1–H13）。
 * @param {string} name - 判据内容。
 * @param {boolean} ok - 是否通过。
 * @param {unknown} actual - 实测值。
 * @param {unknown} expected - 期望值。
 * @param {unknown} [brief] - 通过时也打印的关键读数（几何/主题/窄屏探针用）。
 * @returns {boolean} 是否通过。
 */
const judge = (id, name, ok, actual, expected, brief) => {
  results.push({ id, name, ok: ok === true, actual, expected, brief });
  return ok === true;
};

/** 打印判据清单与结论。 */
function report() {
  console.log('\n=== 真机冒烟判据 ===');
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.id} ${result.name}`);
    if (result.brief !== undefined) console.log(`  readings=${JSON.stringify(result.brief).slice(0, 1200)}`);
    if (!result.ok) {
      console.log(`  actual=${JSON.stringify(result.actual).slice(0, 800)}`);
      console.log(`  expected=${JSON.stringify(result.expected)}`);
    }
  }
  const passed = results.filter((result) => result.ok).length;
  console.log(`\n${passed}/${results.length} 通过`);
  const own = probeNoiseFrom === null ? consoleErrors : consoleErrors.slice(0, probeNoiseFrom);
  const noise = probeNoiseFrom === null ? 0 : consoleErrors.length - probeNoiseFrom;
  if (own.length > 0) {
    console.log(`\n控制台 error 级日志（${own.length} 条）：`);
    for (const line of own.slice(0, 12)) console.log(`  ${line}`);
  }
  if (noise > 0) {
    console.log(`\n另有 ${noise} 条 4xx 网络日志来自 H7 的无凭据探针（预期内，不是回归）。`);
  }
}

/* ---------------------------------------------------------- H1 宿主版本 */

const hostVersion = manifest.version;
console.log(`test-compat: 宿主 ${hostVersion}（${HOST_ASAR}）`);
if (!judge('H1', `本机宿主 = 声明的开发基线 ${declaredHost}`, hostVersion === declaredHost, hostVersion, declaredHost)) {
  console.error(`test-compat: 本机宿主 ${hostVersion}，声明的开发基线 ${declaredHost}`);
  console.error('  要么把宿主升/降到你声明的那一版，要么用 --host 显式说明这次验的是哪一版。');
  report();
  process.exit(1);
}

/* ------------------------------------------------ H6 shell 静态种子表 */

const shellNames = listAsarEntries(HOST_ASAR)
  .filter((path) => path.startsWith(SHELL_DIR) && /^index-[^/]+\.js$/.test(path.slice(SHELL_DIR.length)));
const shellName = shellNames.length === 1 ? shellNames[0] : null;
const shellText = shellName === null ? null : readAsarFile(HOST_ASAR, shellName)?.toString('utf8') ?? null;
const seedIds = shellText === null ? null : seedModulesOf(shellText);
const missingSeeds = seedIds === null ? SEED_MODULES : SEED_MODULES.filter((id) => !seedIds.includes(id));
judge('H6', 'shell 静态种子表是 3 项（cordis / zod / dsh-client-store；0.4.0-alpha.1 同）',
  shellName !== null && seedIds !== null && seedIds.length === SEED_MODULES.length && missingSeeds.length === 0,
  {
    shell: shellName ?? `期望恰好一份 ${SHELL_DIR}index-<hash>.js，实际 ${shellNames.length} 份`,
    seeds: seedIds,
    missing: missingSeeds,
  },
  { seeds: SEED_MODULES });

/* -------------------------------------- H8 provides（React 从哪来） */

const providedIds = providesOf(PROVIDES_PACKAGE);
const missingProvided = providedIds === null ? PROVIDED_MODULES : PROVIDED_MODULES.filter((id) => !providedIds.includes(id));
const extraProvided = providedIds === null ? [] : providedIds.filter((id) => !PROVIDED_MODULES.includes(id));
judge('H8', `@deepseek-ai/dsh-client-ui-react 的 provides 覆盖 ${PROVIDED_MODULES.length} 个模块 id`,
  providedIds !== null && missingProvided.length === 0 && extraProvided.length === 0,
  {
    package: `${EX_DIR}${PROVIDES_PACKAGE}/lib/client.js`,
    provides: providedIds,
    missing: missingProvided,
    extra: extraProvided,
  },
  { provides: PROVIDED_MODULES });

/* --------------------------------------------------------- 隔离环境与实例 */

let host = null;
let browser = null;
let home = null;

/** 收尾只跑一次；信号与正常路径共用同一个 promise，重复触发不会报错。 */
let teardownStarted = null;

/**
 * 收尾：关浏览器（按进程组）、杀宿主实例（按进程组）、删临时目录。
 *
 * @returns {Promise<void>} 收尾完成。
 */
function teardown() {
  if (teardownStarted === null) teardownStarted = runTeardown();
  return teardownStarted;
}

/** teardown 的实现体；每一步都吞掉自己的错误，保证后面的清理照跑。 */
async function runTeardown() {
  if (browser !== null) {
    const current = browser;
    browser = null;
    try {
      await current.close();
    } catch {
      // 浏览器已经没了；进程清理交给 killTree。
    }
  }
  if (host !== null) {
    const current = host;
    host = null;
    try {
      killTree(current.child);
    } catch {
      // 已退出。
    }
  }
  await sleep(400);
  if (home !== null) {
    const current = home;
    home = null;
    if (KEEP) {
      console.log(`test-compat: --keep 保留了隔离目录 ${current}`);
    } else {
      try {
        rmSync(current, { recursive: true, force: true });
      } catch (error) {
        console.error(`test-compat: 删临时目录失败 ${current}：${error.message}`);
      }
    }
  }
}

/** Ctrl-C / kill 也必须收干净：否则端口还听着、临时目录还在（这就是上一代脚本的坑）。 */
let interrupted = false;
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.on(signal, () => {
    if (interrupted) {
      // 已在收尾：再按一次不再重入（重入会把没收完的删目录打断），等它跑完即可。
      console.error(`test-compat: 已在收尾，等它跑完（再按也不会更快）`);
      return;
    }
    interrupted = true;
    console.error(`\ntest-compat: 收到 ${signal}，正在收尾（杀实例 / 关浏览器 / 删临时目录）`);
    teardown().finally(() => process.exit(code));
  });
}

/**
 * 建一个只装本包的隔离 DSH_HOME。
 *
 * @returns {{home: string, profile: string}} 隔离目录与 profile 目录。
 */
function provisionHome() {
  const created = mkdtempSync(join(tmpdir(), 'skc-compat-'));
  const profile = join(created, 'profiles', 'web');
  const modules = join(profile, 'node_modules');
  const scopeDir = join(modules, ...pkgName.split('/').slice(0, -1));
  mkdirSync(scopeDir, { recursive: true });
  symlinkSync(ROOT, join(modules, pkgName));
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify({
    name: 'dsh-profile-web',
    private: true,
    dependencies: { [pkgName]: `link:${ROOT}` },
    dsh: { profile: { bundles: [...BASE_BUNDLES, pkgName] } },
  }, null, 2)}\n`);
  // 最小 fixture 技能：H9–H13 需要一条可选中的条目；market 形态 `_meta.json` 让 H11 的版本块出现。
  const fixtureDir = join(created, 'skills', FIXTURE_SKILL);
  mkdirSync(fixtureDir, { recursive: true });
  writeFileSync(join(fixtureDir, 'SKILL.md'), [
    '---',
    `name: ${FIXTURE_SKILL}`,
    'description: Isolated compatibility fixture skill.',
    '---',
    '',
    ...Array.from({ length: 60 }, (_, index) => `- Line ${String(index + 1).padStart(2, '0')}: isolated compatibility body.`),
    '',
  ].join('\n'));
  writeFileSync(join(fixtureDir, '_meta.json'), `${JSON.stringify({
    schemaVersion: 2,
    source: 'skillhub',
    publisherId: 'user_fixture',
    ownerHandle: FIXTURE_OWNER,
    slug: FIXTURE_SKILL,
    version: FIXTURE_VERSION,
    name: FIXTURE_SKILL,
    installedAt: 1766764800000,
  }, null, 2)}\n`);
  return { home: created, profile };
}

/**
 * 起宿主实例（`web --no-open --port 0`）。`detached` 让它自成进程组，收尾时整组杀掉。
 *
 * @param {string} homeDir - 隔离的 `DSH_HOME`。
 * @returns {{child: import('node:child_process').ChildProcess, output: () => string}} 进程与输出读取器。
 */
function startHost(homeDir) {
  const child = spawn(APP_BIN, [DSH_BIN, 'web', '--no-open', '--port', '0'], {
    env: { ...process.env, DSH_HOME: homeDir, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  return { child, output: () => output };
}

/**
 * 等宿主打印出带 token 的访问地址。
 *
 * @param {{child: object, output: () => string}} instance - 宿主实例。
 * @returns {Promise<{base: string, token: string}>} 基地址与 token。
 */
async function waitForUrl(instance) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const match = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9_-]+)/.exec(instance.output());
    if (match !== null) return { base: `http://127.0.0.1:${match[1]}`, token: match[2] };
    if (instance.child.exitCode !== null) {
      throw new Error(`宿主进程提前退出（code ${instance.child.exitCode}）：\n${tail(instance.output())}`);
    }
    await sleep(400);
  }
  throw new Error(`宿主 60 秒内没有打印访问地址：\n${tail(instance.output())}`);
}

/**
 * 按可见文本点一个按钮（宿主界面没有稳定 id，只能按文案找，与真机复核的写法一致）。
 *
 * @param {object} page - CDP 客户端。
 * @param {string} label - 可见文案。
 * @returns {Promise<string>} `clicked` / `no-label`。
 */
async function clickText(page, label) {
  return page.evaluate(`(() => {
    const leaf = [...document.querySelectorAll('*')].filter((element) => (element.innerText || '').trim() === ${JSON.stringify(label)} && element.children.length === 0);
    if (leaf.length === 0) return 'no-label';
    const element = leaf.find((candidate) => candidate.offsetParent !== null) ?? leaf[0];
    let target = element;
    for (let step = 0; step < 5 && target.parentElement !== null; step += 1) {
      const role = target.getAttribute('role');
      if (target.tagName === 'BUTTON' || target.tagName === 'A' || role === 'button' || role === 'menuitem' || role === 'tab') break;
      target = target.parentElement;
    }
    target.click();
    return 'clicked';
  })()`);
}

/* -------------------------------------------------------------------- 主流程 */

let exitCode = 0;

try {
  const provisioned = provisionHome();
  home = provisioned.home;
  console.log(`test-compat: DSH_HOME=${home}`);

  host = startHost(home);
  const { base, token } = await waitForUrl(host);
  console.log(`test-compat: 实例 ${base}`);

  browser = await launch({ width: 1440, height: 920 });
  browser.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error') return;
    const text = params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' ');
    consoleErrors.push(`[console.error] ${String(text).slice(0, 400)}`);
  });
  browser.on('Runtime.exceptionThrown', (params) => {
    const text = params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text;
    consoleErrors.push(`[exception] ${String(text).slice(0, 400)}`);
  });
  browser.on('Log.entryAdded', (params) => {
    if (params.entry.level === 'error') consoleErrors.push(`[log.error] ${params.entry.text.slice(0, 300)}`);
  });
  await browser.send('Log.enable');

  // H9–H13 的 fixture 带 market 身份，面板挂载后会自动查一次 market/versions。用 CDP Fetch
  // 在浏览器侧直接回 200（不联网、不产生 4xx 网络日志），避免污染 H5；H7 无凭据探针前关闭。
  let stubVersions = true;
  browser.on('Fetch.requestPaused', (params) => {
    if (!stubVersions) return;
    const body = Buffer.from(JSON.stringify({
      code: 'OK',
      message: '',
      data: {
        source: 'skillhub',
        owner: FIXTURE_OWNER,
        slug: FIXTURE_SKILL,
        resolvedOwner: FIXTURE_OWNER,
        namespace: FIXTURE_OWNER,
        publisherId: 'user_fixture',
        latest: FIXTURE_VERSION,
        versions: [{ version: FIXTURE_VERSION, publishedAt: null }],
        total: 1,
      },
    })).toString('base64');
    void browser.send('Fetch.fulfillRequest', {
      requestId: params.requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body,
    }).catch(() => {});
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*market/versions*', requestStage: 'Request' }] });

  await browser.goto(`${base}/?token=${token}`);
  await sleep(7000);
  // 登录 / 预览弹窗必须真的点掉：留着它整页被遮罩压灰，后面按文案找按钮会全落空。
  await clickText(browser, '继续');
  await sleep(1000);
  await browser.evaluate(`(() => {
    const dialog = [...document.querySelectorAll('*')].find((element) => (element.innerText || '').trim().startsWith('开始使用') && element.querySelector('button') !== null);
    if (dialog === undefined) return 'none';
    const button = [...dialog.querySelectorAll('button')].find((candidate) => /关闭|close/i.test(candidate.getAttribute('aria-label') ?? ''))
      ?? [...dialog.querySelectorAll('button')].find((candidate) => (candidate.innerText || '').trim() === '');
    button?.click();
    return 'closed';
  })()`);
  await sleep(1500);

  /* H2 health：同源 fetch，走的是插件自己的路由与围栏 */
  const health = await browser.evaluate(`fetch('api/dsh-skill-panel/health')
    .then((response) => response.json())
    .then((body) => ({ code: body.code, complete: body.data?.complete, version: body.data?.version }))`);
  judge('H2', 'health 路由 code=OK 且 complete=true', health?.code === 'OK' && health?.complete === true, health, { code: 'OK', complete: true });

  /* H3 面板挂载 */
  await clickText(browser, '技能');
  const panelReady = await browser.waitFor(`document.querySelector('[data-skc-panel]') !== null`, { timeoutMs: 30000 });
  const panel = await browser.evaluate(`(() => ({
    found: document.querySelector('[data-skc-panel]') !== null,
    nodes: document.querySelectorAll('[class*=skc_]').length,
  }))()`);
  judge('H3', '面板挂载：页面出现 [data-skc-panel]', panelReady === true && panel.found === true, panel, { found: true });

  /* H4 宿主插件侧栏条目未被 disabled（0.4：左侧分组栏；被折叠时用侧栏搜索框定位） */
  await clickText(browser, '插件');
  const entrySelector = `[data-plugin-package="${pkgName}"]`;
  let cardReady = await browser.waitFor(`document.querySelector(${JSON.stringify(entrySelector)}) !== null`, { timeoutMs: 5000 });
  if (!cardReady) {
    // 已安装组初始只展开前 10 项，本包可能落在折叠区；搜索会临时展开全部组并把命中项筛出来。
    await browser.evaluate(`(() => {
      const box = document.querySelector('[data-plugin-panel] input[role="searchbox"]')
        ?? document.querySelector('input[role="searchbox"]');
      if (box === null) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(box, ${JSON.stringify(pkgName)});
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    cardReady = await browser.waitFor(`document.querySelector(${JSON.stringify(entrySelector)}) !== null`, { timeoutMs: 30000 });
  }
  const card = await browser.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(entrySelector)});
    if (element === null) return null;
    return {
      status: element.getAttribute('data-plugin-status'),
      title: (element.querySelector('button')?.innerText ?? '').trim().split('\\n')[0],
    };
  })()`);
  judge('H4', '宿主插件侧栏条目 data-plugin-status 不是 disabled',
    cardReady === true && typeof card?.status === 'string' && card.status !== 'disabled', card, { status: 'running（不是 disabled）' });

  /* ------------------------------------------- H9–H13 DOM 几何 / 主题 / 窄屏探针 */

  // 回到本插件的「技能」面板（H4 后停在宿主插件页）；H9–H13 全部在同一个隔离实例里量。
  await clickText(browser, '技能');
  const panelBack = await browser.waitFor(`document.querySelector('[data-skc-panel]') !== null && document.querySelector('.skc_navigationShell') !== null && document.querySelector('.skc_entry') !== null`, { timeoutMs: 30000 });
  const welcomeReady = panelBack === true
    && await browser.waitFor(`document.querySelector('.skc_workspaceContent[data-empty]') !== null`, { timeoutMs: 15000 });

  /* H9 顶栏与侧栏左缘贴齐 */
  const geometry = await browser.evaluate(`(() => {
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    return { panel: box('[data-skc-panel]'), bar: box('[data-skc-bar]'), shell: box('.skc_navigationShell') };
  })()`);
  const barDelta = geometry.bar !== null && geometry.panel !== null ? Math.abs(geometry.bar.left - geometry.panel.left) : null;
  const shellDelta = geometry.shell !== null && geometry.panel !== null ? Math.abs(geometry.shell.left - geometry.panel.left) : null;
  judge('H9', '顶栏与侧栏左缘贴齐：[data-skc-bar] 与 .skc_navigationShell 左缘相对 [data-skc-panel] 偏差 <= 1px',
    barDelta !== null && shellDelta !== null && barDelta <= 1 && shellDelta <= 1,
    { panelLeft: geometry.panel?.left ?? null, barLeft: geometry.bar?.left ?? null, shellLeft: geometry.shell?.left ?? null, barDelta, shellDelta },
    { barDelta: '<= 1px', shellDelta: '<= 1px' },
    { panelLeft: geometry.panel?.left ?? null, barLeft: geometry.bar?.left ?? null, shellLeft: geometry.shell?.left ?? null, barDelta, shellDelta });

  /* H10 切换零水平抖动（欢迎态 → 选中 fixture → 重复点击同一技能） */
  const measureWidths = () => browser.evaluate(`(() => {
    const widthOf = (selector) => {
      const element = document.querySelector(selector);
      return element === null ? null : element.getBoundingClientRect().width;
    };
    return { bar: widthOf('[data-skc-bar]'), detailPane: widthOf('.skc_detailPane'), content: widthOf('.skc_workspaceContent') };
  })()`);
  const clickFixture = () => browser.evaluate(`(() => {
    const label = ${JSON.stringify(FIXTURE_SKILL)};
    const entries = [...document.querySelectorAll('.skc_entry')];
    const target = entries.find((element) => (element.getAttribute('aria-label') ?? '') === label)
      ?? entries.find((element) => (element.innerText ?? '').includes(label))
      ?? entries.find((element) => (element.getAttribute('aria-label') ?? '').toLowerCase().includes(label));
    if (target === undefined) return { clicked: false, labels: entries.map((element) => element.getAttribute('aria-label')) };
    target.click();
    return { clicked: true, label: target.getAttribute('aria-label'), total: entries.length };
  })()`);
  const widths = [];
  const welcomeWidths = await measureWidths();
  widths.push({ state: 'welcome', ...welcomeWidths });
  const clickOne = await clickFixture();
  const detailReady = await browser.waitFor(`document.querySelector('[data-skc-installed-detail]') !== null && document.querySelector('.skc_detailVersionHead') !== null`, { timeoutMs: 15000 });
  await sleep(500);
  const selectedWidths = await measureWidths();
  widths.push({ state: 'selected', ...selectedWidths });
  // H10 的前置断言：稳定选中态下详情滚动容器必须真的纵向溢出（60 个 markdown 块），
  // 否则「宽度为 0 变化」可能只是详情内容太短、滚动容器尚未撑开造成的假绿。
  const selectedScroll = await browser.evaluate(`(() => {
    const pane = document.querySelector('.skc_detailPane');
    if (pane === null) return { found: false, scrollHeight: null, clientHeight: null, overflows: false };
    return { found: true, scrollHeight: pane.scrollHeight, clientHeight: pane.clientHeight, overflows: pane.scrollHeight > pane.clientHeight };
  })()`);
  const hasVerticalOverflow = selectedScroll.found === true && selectedScroll.overflows === true;
  const clickTwo = await clickFixture();
  await sleep(500);
  const againWidths = await measureWidths();
  widths.push({ state: 'reselected', ...againWidths });
  const spreadOf = (key) => {
    const values = widths.map((entry) => entry[key]).filter((value) => typeof value === 'number');
    return values.length === widths.length ? Math.max(...values) - Math.min(...values) : null;
  };
  const spreads = { bar: spreadOf('bar'), detailPane: spreadOf('detailPane'), content: spreadOf('content') };
  judge('H10', '切换零水平抖动（前置：.skc_detailPane 纵向溢出 scrollHeight > clientHeight）：欢迎态 → 点击技能 → 重复点击同一技能，三态下 [data-skc-bar] 与右侧内容容器宽度变化为 0px',
    hasVerticalOverflow === true && welcomeReady === true && clickOne.clicked === true && clickTwo.clicked === true && detailReady === true
      && spreads.bar !== null && spreads.detailPane !== null && spreads.content !== null
      && spreads.bar <= 0.01 && spreads.detailPane <= 0.01 && spreads.content <= 0.01,
    { clickOne, clickTwo, detailReady, widths, spreads, scroll: selectedScroll },
    { spreads: { bar: '0px', detailPane: '0px', content: '0px' }, scroll: 'scrollHeight > clientHeight' },
    { spreads, widths, scroll: selectedScroll });

  /* H11 版本栏垂直对齐（fixture 带 _meta.json，上游版本块应真实出现） */
  const recheckReady = await browser.waitFor(`(() => {
    const button = document.querySelector('.skc_detailVersionHead .skc_detailRecheck');
    return button !== null && (button.innerText || '').trim() === '重新检查';
  })()`, { timeoutMs: 10000 });
  const alignment = await browser.evaluate(`(() => {
    const head = document.querySelector('.skc_detailVersionHead');
    if (head === null) return { found: false };
    const title = head.querySelector('.skc_detailRailTitle');
    const button = head.querySelector('.skc_detailRecheck');
    if (title === null || button === null) return { found: true, title: title !== null, button: button !== null };
    const titleRect = title.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const titleMid = titleRect.top + titleRect.height / 2;
    const buttonMid = buttonRect.top + buttonRect.height / 2;
    return {
      found: true,
      titleText: (title.innerText || '').trim(),
      buttonText: (button.innerText || '').trim(),
      titleMid, buttonMid,
      delta: Math.abs(titleMid - buttonMid),
      titleHeight: titleRect.height, buttonHeight: buttonRect.height,
    };
  })()`);
  judge('H11', '版本栏垂直对齐：「版本信息」标题与「重新检查」按钮垂直中线偏差 <= 2px（上游版本块存在）',
    recheckReady === true && alignment.found === true && alignment.titleText === '版本信息' && alignment.buttonText === '重新检查'
      && typeof alignment.delta === 'number' && alignment.delta <= 2,
    alignment, { delta: '<= 2px', titleText: '版本信息', buttonText: '重新检查' },
    { titleText: alignment.titleText, buttonText: alignment.buttonText, titleMid: alignment.titleMid, buttonMid: alignment.buttonMid, delta: alignment.delta });

  /* H12 暗色主题无硬编码溢出 */
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(800);
  const theme = await browser.evaluate(`(() => {
    const probe = document.createElement('div');
    probe.setAttribute('data-skc-probe', '');
    probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;background-color:var(--dsw-alias-bg-base);';
    document.body.appendChild(probe);
    const base = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const parse = (color) => {
      const match = /^rgba?\\(([^)]+)\\)$/.exec(color);
      if (match === null) return null;
      const parts = match[1].split(',').map((part) => parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] };
    };
    const baseRgb = parse(base);
    const composite = (top, bottom) => {
      const alpha = top.a + bottom.a * (1 - top.a);
      if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
        g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
        b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
        a: alpha,
      };
    };
    const effectiveBackground = (element) => {
      const layers = [];
      let node = element;
      while (node !== null && node.nodeType === 1) {
        const rgba = parse(getComputedStyle(node).backgroundColor);
        if (rgba !== null && rgba.a > 0) {
          layers.push(rgba);
          if (rgba.a >= 0.999) break;
        }
        node = node.parentElement;
      }
      let result = baseRgb;
      for (let index = layers.length - 1; index >= 0; index -= 1) result = composite(layers[index], result);
      return result;
    };
    const css = (color) => color === null || color === undefined
      ? null
      : 'rgb(' + Math.round(color.r) + ', ' + Math.round(color.g) + ', ' + Math.round(color.b) + ')';
    const selectors = ['[data-skc-panel]', '.skc_pageBody', '.skc_workspace', '[data-skc-bar]', '.skc_navigationShell', '.skc_detailPane', '.skc_workspaceContent'];
    const items = selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (element === null) return { selector, missing: true };
      const bg = getComputedStyle(element).backgroundColor;
      const rgba = parse(bg);
      const effective = effectiveBackground(element);
      const effectiveMatchesBase = baseRgb !== null && effective !== null
        && Math.abs(effective.r - baseRgb.r) <= 1
        && Math.abs(effective.g - baseRgb.g) <= 1
        && Math.abs(effective.b - baseRgb.b) <= 1;
      return {
        selector,
        bg,
        transparent: rgba !== null && rgba.a === 0,
        white: rgba !== null && rgba.a > 0 && rgba.r === 255 && rgba.g === 255 && rgba.b === 255,
        effective: css(effective),
        effectiveMatchesBase,
        effectiveWhite: effective !== null
          && Math.round(effective.r) >= 250 && Math.round(effective.g) >= 250 && Math.round(effective.b) >= 250,
      };
    });
    return { base, baseRgb, items };
  })()`);
  const darkBase = theme.baseRgb !== null && theme.baseRgb !== undefined
    && (theme.baseRgb.r * 0.299 + theme.baseRgb.g * 0.587 + theme.baseRgb.b * 0.114) < 128;
  const themeOk = darkBase && theme.items.every((item) => item.missing !== true
    && item.effectiveMatchesBase === true && item.effectiveWhite !== true && item.white !== true);
  judge('H12', '暗色主题无硬编码溢出：[data-skc-panel]、.skc_pageBody、.skc_workspace 等有效背景（沿祖先链合成）等于宿主基座 var(--dsw-alias-bg-base) 暗色值，无 #fff 溢出',
    themeOk, { base: theme.base, darkBase, items: theme.items }, { base: 'dark（宿主 --dsw-alias-bg-base）', effective: 'equals base, not white' },
    { base: theme.base, darkBase, items: theme.items.map((item) => ({ selector: item.selector, bg: item.bg ?? null, effective: item.effective ?? null, matchesBase: item.effectiveMatchesBase === true })) });
  await browser.send('Emulation.setEmulatedMedia', { features: [] });

  /* H13 窄屏切换（700px <= 740px） */
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 920, deviceScaleFactor: 2, mobile: false });
  const narrowReady = await browser.waitFor(`document.querySelector('.skc_workspace[data-compact]') !== null && document.querySelector('.skc_mobileBar') !== null && document.querySelector('.skc_detailTabs') !== null`, { timeoutMs: 5000 });
  await sleep(500);
  const narrow = await browser.evaluate(`(() => {
    const workspace = document.querySelector('.skc_workspace');
    const shell = document.querySelector('.skc_navigationShell');
    const pane = document.querySelector('.skc_detailPane');
    const mobileBar = document.querySelector('.skc_mobileBar');
    const tabs = document.querySelector('.skc_detailTabs');
    const box = (element) => {
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, width: rect.width, height: rect.height, top: rect.top };
    };
    const visible = (element) => {
      if (element === null) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    return {
      viewport: window.innerWidth,
      compact: workspace !== null && workspace.hasAttribute('data-compact'),
      columns: workspace === null ? null : getComputedStyle(workspace).gridTemplateColumns,
      shellVisible: visible(shell),
      mobileBarVisible: visible(mobileBar),
      tabsVisible: visible(tabs),
      tabCount: tabs === null ? 0 : tabs.querySelectorAll('[role="tab"]').length,
      workspace: box(workspace),
      pane: box(pane),
    };
  })()`);
  const singleColumn = narrow.workspace !== null && narrow.pane !== null
    && Math.abs(narrow.pane.left - narrow.workspace.left) <= 1
    && Math.abs(narrow.pane.width - narrow.workspace.width) <= 1;
  judge('H13', '窄屏切换（700px <= 740px）：自动切单列、隐藏侧栏、显示返回栏，详情区出现 SegmentedTabs',
    narrowReady === true && narrow.viewport <= 740 && narrow.compact === true && singleColumn === true
      && narrow.shellVisible === false && narrow.mobileBarVisible === true && narrow.tabsVisible === true && narrow.tabCount >= 2,
    narrow, { viewport: 700, compact: true, singleColumn: true, shellVisible: false, mobileBarVisible: true, tabsVisible: true, tabCount: '>= 2' },
    { viewport: narrow.viewport, compact: narrow.compact, columns: narrow.columns, shellVisible: narrow.shellVisible, mobileBarVisible: narrow.mobileBarVisible, tabsVisible: narrow.tabsVisible, tabCount: narrow.tabCount, workspace: narrow.workspace, pane: narrow.pane });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 2, mobile: false });
  await sleep(400);

  /* H5 控制台：任一 error 级日志即红，另把四条「模块表出事」的原文单独列出来 */
  const negativeHits = NEGATIVE_PATTERNS
    .map((pattern) => ({
      id: pattern.id,
      hint: pattern.hint,
      lines: consoleErrors.filter((line) => line.toLowerCase().includes(pattern.text.toLowerCase())),
    }))
    .filter((hit) => hit.lines.length > 0);
  judge('H5', '控制台无 error 级日志（without inject / missed the module table / cannot resolve / loaded without registering）',
    consoleErrors.length === 0, {
      count: consoleErrors.length,
      negative: negativeHits,
      sample: consoleErrors.slice(0, 5),
    }, { count: 0 });

  /* H7 前关闭 market/versions 拦截：H7 要真打十五条路由（含 market/versions 期望 400）。 */
  await browser.send('Fetch.disable');
  stubVersions = false;

  /* H7 十五条路由在无凭据下仍可达（不带 cookie，所以 required 会回 401） */
  probeNoiseFrom = consoleErrors.length;
  const probes = await browser.evaluate(`(async () => {
    const probes = ${JSON.stringify(ANONYMOUS_PROBES.map(({ route, method, path, body }) => ({ route, method, path, body })))};
    const answers = [];
    for (const probe of probes) {
      try {
        const init = { method: probe.method, credentials: 'omit' };
        if (probe.body !== undefined) {
          init.headers = { 'content-type': 'application/json' };
          init.body = JSON.stringify(probe.body);
        }
        const response = await fetch(probe.path, init);
        let code = null;
        try {
          code = (await response.json())?.code ?? null;
        } catch {
          code = null;
        }
        answers.push({ route: probe.route, status: response.status, code });
      } catch (error) {
        answers.push({ route: probe.route, status: -1, code: String(error) });
      }
    }
    return answers;
  })()`);
  const authBlocked = probes.filter((answer) => answer.status === 401 || answer.status === 403 || answer.status === 503);
  const wrongStatus = probes.filter((answer, index) => {
    const { expected } = ANONYMOUS_PROBES[index];
    return expected === 200 ? answer.status !== 200 : !(answer.status >= 400 && answer.status < 500);
  });
  const brokenEnvelope = probes.filter((answer) => typeof answer.code !== 'string'
    || (answer.code !== 'OK' && !answer.code.startsWith('E_')));
  judge('H7', '十五条路由在无凭据（auth: anonymous）下逐条可达：只读 200、写路由 4xx，没有 401/403/503',
    probes.length === ANONYMOUS_PROBES.length && authBlocked.length === 0
      && wrongStatus.length === 0 && brokenEnvelope.length === 0,
    {
      blocked: authBlocked,
      wrongStatus: wrongStatus.map((answer) => ({
        route: answer.route,
        status: answer.status,
        expected: ANONYMOUS_PROBES.find((probe) => probe.route === answer.route)?.expected,
      })),
      envelope: brokenEnvelope,
      answers: probes,
    },
    { routes: ANONYMOUS_PROBES.length, blocked: 0 });

  report();
  exitCode = results.every((result) => result.ok) ? 0 : 1;
} catch (error) {
  console.error(`test-compat: 中断 —— ${error.message}`);
  report();
  exitCode = 1;
} finally {
  await teardown();
}

process.exit(exitCode);
