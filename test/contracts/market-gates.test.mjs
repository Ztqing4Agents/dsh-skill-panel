/**
 * The gates that must stay green for the market round: the three scripts, the new
 * contract numbers, and the two "never again" rules that only a grep can hold.
 *
 * Contracts: AGENTS.md rules 2 / 4 / 9 / 13 (no CJK in sources, no host hash class
 * names, click affordance boundaries, the browser never calls an upstream), and
 * Contract anchors under docs/contracts/*.md; case ids K40, K41, K81, K83, K84, K89, K181.
 * K75/K76/K77/K85 are retired (stage A, 2026-12-20) and never reused; K181 is their negative gate.
 *
 * The three scripts are executed as subprocesses, exactly as `npm run check` runs
 * them: importing them would skip their `process.exitCode` handling, which is the
 * part that decides whether a red gate stops a release.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { flattenDoubling, readClientCss } from '../helpers/skc-css.mjs';
import { ROOT } from '../helpers/ssr.mjs';

const exec = promisify(execFile);

/**
 * Run one gate script in the repository root.
 * @param {string} script - file name under scripts/.
 * @returns {Promise<{code: number, stdout: string, stderr: string}>} the outcome.
 */
async function runGate(script) {
  try {
    const { stdout, stderr } = await exec(process.execPath, [join(ROOT, 'scripts', script)], { cwd: ROOT });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

/**
 * Every markdown file under docs/contracts.
 * @returns {Promise<string[]>} absolute paths.
 */
async function contractFiles() {
  const dir = join(ROOT, 'docs', 'contracts');
  return (await readdir(dir)).filter((name) => name.endsWith('.md')).sort().map((name) => join(dir, name));
}

test('K40 check:i18n 绿：两语键集一致、无 CJK 字面量、入口键存在', async () => {
  const gate = await runGate('check-i18n.mjs');
  assert.equal(gate.code, 0, `check:i18n 必须 exit 0（实际 ${gate.code}）：${gate.stdout}${gate.stderr}`);
  assert.match(gate.stdout, /check-i18n: OK/, '门禁自报 OK');
  assert.match(gate.stdout, /\d+ keys in both dictionaries/, '报出双向键集一致');
  assert.match(gate.stdout, /no CJK literals/, '报出 lib/ 与 src/ 无 CJK');
});

test('K40 check:client 绿：重打一次与 client.js 逐字节相同', async () => {
  const gate = await runGate('check-client.mjs');
  assert.equal(gate.code, 0, `check:client 必须 exit 0（实际 ${gate.code}）：${gate.stdout}${gate.stderr}`);
  assert.match(gate.stdout, /check-client: OK/, '门禁自报 OK');
  assert.match(gate.stdout, /matches src\/client/, '报出与源码一致');
});

test('K40 check:docs:standards 绿：单轨文档门禁 0 red', async () => {
  const gate = await runGate('check-docs-standards.mjs');
  assert.equal(gate.code, 0, `check:docs:standards 必须 exit 0（实际 ${gate.code}）：${gate.stdout}${gate.stderr}`);
  assert.match(gate.stdout, /docs-standards: 0 red, \d+ warn, \d+ skip/, '门禁自报 0 red');
});

test('K40 新契约语义锚点各自唯一，不依赖旧编号', async () => {
  const files = await contractFiles();
  const all = await Promise.all(files.map(async (file) => ({ file, text: await readFile(file, 'utf8') })));
  const headings = all.flatMap(({ file, text }) => text
    .split('\n')
    .filter((line) => /^#{2,6} /.test(line))
    .map((line) => ({ file, line })));

  const required = [
    ['本地面路由表', /^#{2,6} 本地面路由表$/],
    ['市场路由表', /^#{2,6} 市场路由表$/],
    ['本地面错误码', /^#{2,6} 本地面错误码$/],
    ['市场错误码', /^#{2,6} 市场错误码$/],
    ['MarketSource 契约与四条铁律', /^#{2,6} MarketSource 契约与四条铁律$/],
    ['MarketItem 与三个返回类型', /^#{2,6} MarketItem 与三个返回类型$/],
  ];
  for (const [label, pattern] of required) {
    const hits = headings.filter(({ line }) => pattern.test(line));
    assert.equal(hits.length, 1, `${label} 的语义标题恰好一处（实际 ${hits.length} 处：${hits.map((hit) => hit.line).join(' | ')}）`);
  }
});

test('K40 styles.ts 里没有宿主构建哈希类名（形如 abc123_）', async () => {
  const text = readClientCss(ROOT);
  const hashLike = [...text.matchAll(/[A-Za-z0-9]{6}_/g)].map((match) => match[0]);
  assert.deepEqual(hashLike, [], `样式表里没有 xxxxxx_ 形式的宿主哈希类名（发现：${hashLike.join(', ')}）`);
  assert.equal(/^\.(?!skc_)/m.test(text), false, '没有不带 skc_ 前缀的类选择器');
});

test('K40 市场刻度逐条落地：默认 list + grid 保留、cardOpen 铺满、cardEnd 浮起', async () => {
  // 读「某条规则的声明」：先把双类（`.skc_x.skc_x`，A.9 的特异性写法）折叠回单类，再找规则，
  // 否则匹配到的是复合选择器的**后半截**——加一个类或一个属性选择器就会静默读错块。
  const css = flattenDoubling(readClientCss(ROOT));
  const ruleOf = (selector) => {
    const index = css.indexOf(`${selector}{`);
    return index === -1 ? '' : css.slice(index, css.indexOf('}', index) + 1);
  };

  const listGrid = ruleOf('.skc_marketGrid');
  assert.match(listGrid, /flex-direction: column/, '默认 list：容器竖排（阶段 3）');
  assert.match(listGrid, /gap: 2px/, '默认 list：行距 2px');
  assert.match(listGrid, /list-style: none/, '网格 / 列表是 ul，去掉项目符号');
  const grid = ruleOf(".skc_marketGrid[data-view='grid']");
  assert.match(grid, /minmax\(280px, 1fr\)/, 'grid 视图列宽 280px 起（保留旧网格刻度）');
  assert.match(grid, /gap: 12px/, 'grid 视图间距 12px');
  const row = ruleOf('.skc_marketRow');
  assert.match(row, /flex-direction: row/, 'list 行横向排布');
  assert.match(row, /gap: var\(--skc-host-market-card-gap\)/, 'list 行间距取宿主令牌（14px）');
  assert.match(row, /padding: var\(--skc-host-market-card-padding\)/, 'list 行内边距取宿主令牌（8px）');
  assert.match(row, /margin: var\(--skc-host-market-card-margin\)/, 'list 行外扩取宿主令牌（0 -8px）');
  assert.equal(/border:/.test(row), false, 'list 行无边框');

  const card = ruleOf('.skc_marketCard');
  assert.match(card, /padding: 14px/, '卡片内边距 14（新刻度 ②）');
  assert.match(card, /flex-direction: column/, '卡片改竖向排布');
  assert.match(card, /align-items: stretch/, 'column 下必须 stretch（否则骨架收缩包裹）');
  // The head → body separator (①). U15 took it 14 → 12, U16 12 → 8. It is the card's own gap
  // and deliberately *not* the body rhythm below: ① and ③ are two different numbers now
 // (client.md ⑪), so neither may be relaxed into a range.
  assert.match(card, /gap: 8px(?!\d)/, '卡片 gap 8：头部 → 正文 ①（U16 由 12 收到 8）');
  assert.equal(/border:/.test(card), false, '卡面无描边（附录 E 决策 E-1）');

  const open = ruleOf('.skc_marketCardOpen::after');
  assert.match(open, /position: absolute/, '整卡可点层的定位');
  assert.match(open, /inset: 0/, '整卡可点层铺满卡片（AGENTS.md 规则 9 的唯一手段）');
  assert.match(open, /border-radius: var\(--dsw-radius-xl\)/, '可点层跟随卡片圆角');

  const end = ruleOf('.skc_marketCardEnd');
  assert.match(end, /z-index: 1/, '动作位浮在可点层之上（不可省）');
  assert.equal(/align-self/.test(end), false, 'U5 起动作位坐在头部行里，不再自己贴边（新刻度 ③ 作废）');
  const head = ruleOf('.skc_marketHead');
  assert.match(head, /align-items: center/, '头部三件垂直居中（与已安装行同配方）');
  assert.match(head, /gap: 12px/, '头部间距 12px');
  assert.match(head, /display: flex/, '头部是一行 flex');
  assert.equal(/z-index/.test(head), false, '头部不带 z-index（只有动作位浮起）');
  const body = ruleOf('.skc_marketBody');
  assert.match(body, /flex-direction: column/, '正文竖排');
  // U18 定稿: one rhythm inside the card - the body gap is the same 8px the card uses between
  // head and body, so description -> tags and tags -> figures each have a single source
 // (client.md ⑪). U15 had it at 6, U16 at 4 + a 4px description margin; that pair is gone.
  assert.match(body, /gap: 8px(?!\d)/, '正文三块共用 8px 节奏（U18 定稿，与卡片 `gap` 同值）');
  assert.match(ruleOf('.skc_marketMeta'), /white-space: nowrap/, '作者行单行（换行会让头部高度抖动）');
  assert.match(ruleOf('.skc_marketMeta'), /text-overflow: ellipsis/, '作者行超出省略');

  // U2: the figures row and the two new seats are new ticks of the same table.
  const stats = ruleOf('.skc_marketStats');
  assert.match(stats, /grid-template-columns: repeat\(3, minmax\(0, 72px\)\)/, '三段是三格等宽轨道（新刻度 ⑥）');
  assert.match(stats, /font-variant-numeric: tabular-nums/, '等宽数字（1 与 8 同宽）');
  assert.match(stats, /justify-content: start/, '三段左对齐');
  assert.equal(/z-index/.test(stats), false, '三段不带 z-index：它在点击层下面（点数字 = 进详情）');
  assert.match(ruleOf('.skc_marketStat > svg'), /width: 13px; height: 13px/, '字形 13px');
  assert.match(ruleOf('.skc_marketSourceMark'), /width: 16px; height: 16px/, '来源图形 16×16（新刻度 ⑦）');
  assert.match(ruleOf('.skc_marketSourceMark'), /border-radius: var\(--dsw-radius-sm\)/, '来源图形用 radius-sm');
  assert.match(ruleOf('.skc_marketSkeletonStat'), /width: 56px; height: 12px/, '骨架三段 56×12（新刻度 ⑨）');
  assert.match(ruleOf('.skc_marketSkeletonStat'), /border-radius: var\(--dsw-radius-xs\)/, '骨架三段用 radius-xs');
  // The placeholder keeps the fixed 19px box; the real chip's `19` is only the Retina reading
  // (its `.5px` hairline computes to 0.5px at DPR 2 and to 1px at DPR 1, so the same chip measures
  // 19 or 20 and the card 197 or 198 — real-host readings, DPR forced at launch).
  assert.match(ruleOf('.skc_marketSkeletonTag'), /width: 48px; height: 19px/,
    '骨架标签固定 48×19（新刻度 ⑬）：19 是 Retina（DPR 2）与真件同盒，DPR 1 下真件 20');
 // U14: the clamp is a *value* change, not a new tick (client.md: `.skc_marketDesc` 由
  // 1 行 → 2 行（U5）→ 3 行（U14）). The number stays pinned: 3 lines × 18px = the 54px box the
  // real-machine check measures, so a "just check that line-clamp exists" assertion would let a
  // silent 2-line regression through.
  const desc = ruleOf('.skc_marketDesc');
  // The margin must be exactly zero, on every side, and it must be declared:
  //   - this is a <p>, so omitting the declaration falls back to the UA's `margin: 1em`, which at
  //     13px silently adds 13px above and below (that was U15; the tags row and the figures row
  //     both carry their own `margin: 0`, only this one was missing);
  //   - U16 tried a 4px bottom margin as "half of ②"; U18 撤掉它 - all three gaps are gaps now,
  //     so any non-zero margin here is a regression, whichever side it is on.
  // Exact match rather than a pattern: `/margin: 0/` (and `/margin: 0 0 4px/`) are substring
  // tests that a longer shorthand slips through, which is exactly how the 4px survived review.
  const descMargin = (ruleOf('.skc_marketDesc').match(/margin:\s*[^;]*/) ?? ['margin:<missing>'])[0]
    .replace(/\s+/g, ' ')
    .trim();
  assert.equal(descMargin, 'margin: 0', '描述 margin 必须恰好是 0（上下都为 0）：UA `1em` 会多给 13px，间距只由 `gap` 给');
  assert.equal(/margin-(top|right|bottom|left)\s*:/.test(desc), false, '不用 margin-* 长写绕过（间距只由 gap 给，别把 4px 藏成 margin-bottom）');
  assert.match(desc, /-webkit-line-clamp: 3(?!\d)/, '描述三行（U14 取值变更；不算新刻度）');
  // U17: 13/18 (leading 1.38) read tight; the card's type scale is {16, 18, 20} and 20 is
  // already on it (the title is 14/20), so the body paragraph moved to 13/20 - three lines
  // ⇒ a 60px box, and the card grew 187 → 193. Both halves stay pinned: the size and the
  // line-height are one scale decision, and dropping the size to a bare line-height check
  // would let 12/20 or 14/20 through.
  assert.match(desc, /font-size: 13px; line-height: 20px/, '描述刻度 13/20（U17；三行 ⇒ 描述盒 60px）');
  assert.match(desc, /display: -webkit-box/, '多行截断走 -webkit-box（不是单行 nowrap）');
  assert.match(desc, /overflow: hidden/, '超出隐藏（第三行末尾省略号）');
  assert.match(desc, /-webkit-box-orient: vertical/, '竖排方向，配合 clamp');
  // The title keeps its own width (grow 0) and still shrinks (shrink 1 + min-width:0), so
  // the source mark stays right after it and a long title ellipsises instead of wrapping.
  const openRule = ruleOf('.skc_marketCardOpen');
  assert.match(openRule, /flex: 0 1 auto/, '标题按内容宽、可收缩（U5 后的写法）');
  assert.match(openRule, /min-width: 0/, '标题可以缩到比内容窄（省略号的前提）');
  const titleRow = ruleOf('.skc_marketTitleRow');
  assert.match(titleRow, /align-self: flex-start/, '标题行不被 column 父级拉满（品牌图紧跟标题）');
  assert.match(titleRow, /max-width: 100%/, '标题行仍关在卡片内');
  assert.match(titleRow, /flex-wrap: nowrap/, '标题行不换行（换行容器会先把长标题换行、把品牌图挤到第二行）');
  // M17: the skeleton's title bar is a percentage width, so its row must give it something to
  // resolve against — a row sized by content (the base rule's `flex-start`) leaves
  // `min(144px, 60%)` at 0 and the bar is invisible. The exception is keyed on the skeleton
  // title, so the real card's row keeps the `flex-start` asserted above; the two declarations
  // it leans on stay verbatim. The width itself is not measurable here (it needs a real
 // engine) — the real-host judgement is in test/ 第 7/8 条: at 1440 with three
  // columns min(144px, 60% x 148px) = 88.8, and the A.6 144 cap only bites once the main
  // column reaches 240px (144 / 0.6).
  const skeletonRow = ruleOf('.skc_marketTitleRow:has(> .skc_skeletonTitle)');
  assert.match(skeletonRow, /align-self: stretch/, '骨架标题行撑满：百分比宽的骨架条要有确定的父宽（M17）');
  const skeletonRowBody = skeletonRow.slice(skeletonRow.indexOf('{') + 1, skeletonRow.lastIndexOf('}'));
  assert.deepEqual(
    skeletonRowBody.split(';').map((part) => part.trim()).filter((part) => part !== ''),
    ['align-self: stretch'],
    '骨架例外只声明 align-self: stretch（不顺手改宽度 / display / position）',
  );
  assert.equal((titleRow.match(/align-self:/g) ?? []).length, 1,
    '基规则里只有一处 align-self：真卡那行不许被这条例外顺带拉满');
  assert.match(ruleOf('.skc_skeletonTitle'), /width: min\(144px, 60%\)/,
    '骨架标题宽仍是 min(144px, 60%)——撑满父级后才有量可解析（M17 的另一半）');

  assert.match(ruleOf('.skc_marketInstallDialog'), /min\(560px, 100%\)/, '安装弹窗宽度用 min()');
  assert.match(ruleOf('.skc_marketConfirmDialog'), /min\(460px, 100%\)/, '确认弹窗宽度用 min()');
  assert.match(ruleOf('.skc_marketSkeletonChip'), /width: 64px; height: 26px/, 'chip 骨架 64×26');
  assert.match(ruleOf('.skc_marketSkeletonAction'), /width: 64px; height: 24px/, '动作骨架 64×24');
  assert.match(ruleOf('.skc_marketFiles li'), /min-height: 32px/, '文件行 32px（新刻度）');
});

test('K41 市场块不新增颜色字面量：色值只来自宿主令牌与 avatar.js', async () => {
  const css = readClientCss(ROOT);
  const marketBlock = css.slice(css.indexOf('/* market: toolbar and chips'));
  assert.notEqual(marketBlock, '', '样式表里有市场块');
  const literals = [...marketBlock.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)].map((match) => match[0]);
  assert.deepEqual(literals, [], `市场块里没有颜色字面量（发现：${literals.join(', ')}）`);
  const tokenUses = [...marketBlock.matchAll(/var\(--dsw-[a-z-]+\)/g)].length;
  assert.ok(tokenUses > 20, `市场块用的宿主令牌足够多（实际 ${tokenUses} 处）`);
});

/**
 * Drop block and line comments, so a rule about *code* is not tripped by a doc sentence.
 * @param {string} text - source text.
 * @returns {string} the same text without comments.
 */
const codeOnly = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

test('K41 上游 origin 的边界：市场面只有一个 origin，浏览器半部零 URL', async () => {
  // U7 之后 `clawhub.ai` 整条退场：目录、详情与安装包都来自 SkillHub 的镜像接口，所以
  //   · `src/client/**` **一个 URL 都没有**（浏览器半部零直连）；
  //   · `lib/market/**` 里认上游主机的文件恰好两个、常量恰好两条：`mirror.js` 的 `ORIGIN`
  //     （唯一出口）与 `upstream.js` 的 `REDIRECT_HOST`（COS 桶白名单，302 用）；
  //   · `normalize.js` **零 origin**，两个适配器只 import 那份 `ORIGIN`，不各写一份。
  const dir = join(ROOT, 'src', 'client');
  const files = [];
  const walkClient = async (walkDir, prefix = '') => {
    for (const entry of await readdir(walkDir, { withFileTypes: true })) {
      const full = join(walkDir, entry.name);
      if (entry.isDirectory()) await walkClient(full, `${prefix}${entry.name}/`);
      else if (/\.(js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) files.push(`${prefix}${entry.name}`);
    }
  };
  await walkClient(dir);
  assert.equal(files.length > 10, true, '确实扫到了客户端源码');
  const sources = new Map();
  for (const name of files) sources.set(name, codeOnly(await readFile(join(dir, name), 'utf8')));
  const offenders = [...sources].filter(([, text]) => /https?:\/\//.test(text)).map(([name]) => name);
  assert.deepEqual(offenders, [], `客户端源码里一个 URL 都没有（发现：${offenders.join(', ')}）`);
  for (const host of ['clawhub.ai', 'skillhub.cn', 'jsdelivr', 'cloudcache', 'myqcloud']) {
    const hits = [...sources].filter(([, text]) => text.includes(host)).map(([name]) => name);
    assert.deepEqual(hits, [], `客户端代码不提 ${host}`);
  }

  // Host half: walk lib/market and list every file that knows an upstream host.
  const libDir = join(ROOT, 'lib', 'market');
  const HOSTS = /api\.skillhub\.cn|clawhub\.ai|jsdelivr|myqcloud/;
  const withOrigin = [];
  const originLines = [];
  const walk = async (walkDir, prefix) => {
    for (const entry of await readdir(walkDir, { withFileTypes: true })) {
      const full = join(walkDir, entry.name);
      if (entry.isDirectory()) await walk(full, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith('.js')) {
        // Strip comments first: a doc sentence may name a host as an example.
        const text = codeOnly(await readFile(full, 'utf8'));
        if (!HOSTS.test(text)) continue;
        withOrigin.push(`${prefix}${entry.name}`);
        for (const line of text.split('\n')) if (HOSTS.test(line)) originLines.push(`${prefix}${entry.name}`);
      }
    }
  };
  await walk(libDir, '');
  assert.deepEqual(
    withOrigin.sort(),
    ['sources/mirror.js', 'upstream.js'],
    '认上游主机的地方恰好两个文件（多一个就是越界）',
  );
  for (const name of ['normalize.js', 'sources/skillhub.js', 'sources/clawhub.js', 'sources/index.js']) {
    assert.equal(withOrigin.includes(name), false, `${name} 自己不写 origin（只 import mirror.js 的）`);
  }
  // Two: the one ORIGIN and the redirect whitelist. A third appears ⇒ red.
  assert.equal(originLines.length, 2, `认上游主机的常量恰好两条，实测 ${originLines.join(', ')}`);

  const mirrorText = await readFile(join(libDir, 'sources', 'mirror.js'), 'utf8');
  const upstreamText = await readFile(join(libDir, 'upstream.js'), 'utf8');
  const normalizeText = await readFile(join(libDir, 'normalize.js'), 'utf8');
  assert.match(mirrorText, /export const ORIGIN = 'https:\/\/api\.skillhub\.cn'/, '唯一的 origin 是导出常量');
  assert.match(upstreamText, /REDIRECT_HOST = \/\^\[a-z0-9-\]\+\\\.cos\\\.accelerate\\\.myqcloud\\\.com\$\//, '下载重定向白名单仍在（COS 桶后缀）');
  assert.equal(/https?:\/\//.test(normalizeText), false, 'normalize.js 里连一个 URL 都没有');
  assert.equal(/getJson|getBytes|fetch\(/.test(normalizeText), false, '归一化自己不发任何请求');
  // The retired half must be gone from the code, not just unused.
  for (const gone of ['lucide', 'skill-icons', 'jsdelivr', 'clawhub.ai']) {
    assert.equal(upstreamText.includes(gone), false, `upstream.js 里不再有 ${gone}`);
  }
  const { lucideProxyUrl } = await import('../../lib/market/normalize.js').catch(() => ({}));
  assert.equal(lucideProxyUrl, undefined, '图标代理 URL 构造器已随路由删除');
});

test('K41 包依赖仍然是空的：市场面没有引入第三方库', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dependencies ?? {}, {}, 'dependencies 为空（zip/https/crypto 全用内置）');
  assert.deepEqual(pkg.exports['./client'], './client.js', 'exports["./client"] 仍是字符串');
});

test('K41 点击边界按页签划：市场页有 cardOpen 手段，已安装行没有', async () => {
  /**
   * Strip comments before grepping, so a comment that *mentions* `<a href>` (the one
   * explaining why it is not used) cannot satisfy a "no anchor" assertion.
   * @param {string} text - source file.
   * @returns {string} the same file without block and line comments.
   */
  const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  const client = join(ROOT, 'src', 'client');
  const card = code(await readFile(join(client, 'domains', 'market', 'card.tsx'), 'utf8'));
  const sidebar = code(await readFile(join(client, 'domains', 'installed', 'sidebar.tsx'), 'utf8'));
  const controls = code(await readFile(join(client, 'domains', 'installed', 'detail.tsx'), 'utf8'));
  const detail = code(await readFile(join(client, 'domains', 'market', 'detail.tsx'), 'utf8'));
  assert.match(card, /marketCardOpen/, '市场卡片用 cardOpen 作为整卡点击锚点');
  assert.equal(/<a[\s>]/.test(card), false, '市场卡片不是链接（实现手段只有 ::after 一层）');
  assert.equal(/<a[\s>]/.test(detail), false, '详情视图也没有链接');
  assert.equal(/marketCardOpen/.test(sidebar), false, '已安装侧栏没有引入市场的可点锚点');
  assert.equal(/marketCardOpen/.test(controls), false, '详情控件没有引入市场的可点锚点');
  assert.equal(/role="button"/.test(sidebar), false, '侧栏条目是原生 button，不写 role=button');
});

test('K81 点击层级：一个动作位，其余都在点击层之下', async () => {
  // 读「某条规则的声明」：先把双类（`.skc_x.skc_x`，A.9 的特异性写法）折叠回单类，再找规则，
  // 否则匹配到的是复合选择器的**后半截**——加一个类或一个属性选择器就会静默读错块。
  const css = flattenDoubling(readClientCss(ROOT));
  const ruleOf = (selector) => {
    const index = css.indexOf(`${selector}{`);
    return index === -1 ? '' : css.slice(index, css.indexOf('}', index) + 1);
  };

  // Layer 0: the card-wide click target. Layer 1: the one action seat, now in the head.
  assert.match(ruleOf('.skc_marketCardOpen::after'), /inset: 0/, '点击层铺满整卡');
  assert.match(ruleOf('.skc_marketCardEnd'), /z-index: 1/, '安装位是唯一的浮起层');
  assert.equal(ruleOf('.skc_marketCardEnd').includes('align-self'), false, '动作位不再自己贴边（它在头部行里）');
  assert.equal(css.includes('.skc_marketFavorite'), false, '收藏控件整块从样式表里消失（U5）');
  const marketBlock = css.slice(css.indexOf('/* market: toolbar and chips'));
  assert.equal(marketBlock.includes('z-index: 2'), false, '市场块里没有第 2 层（唯一的动作位是安装；页头的 z-index:2 与它无关）');
  assert.match(ruleOf('.skc_marketCard'), /position: relative/, '卡片是定位参照（但自己不建 stacking context）');
  assert.equal(/z-index/.test(ruleOf('.skc_marketCard')), false, '卡片不声明 z-index（否则动作位的层级被关进新上下文）');
  // Tap targets that must fall through to the click layer.
  for (const selector of ['.skc_marketHead', '.skc_marketBody', '.skc_marketTags', '.skc_marketStats']) {
    assert.equal(/z-index/.test(ruleOf(selector)), false, `${selector} 不带 z-index（点它 = 点空白 = 进详情）`);
    assert.equal(/position: absolute/.test(ruleOf(selector)), false, `${selector} 不脱离文档流`);
  }

  const card = await readFile(join(ROOT, 'src', 'client', 'domains', 'market', 'card.tsx'), 'utf8');
  const code = card.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/<a[\s>]/.test(code), false, '卡片里没有 <a>（不是链接）');
  assert.equal(/role="button"/.test(code), false, '卡片本身不是按钮');
  assert.equal(/stopPropagation/.test(code), false, '不用 JS 拦冒泡代替层级');
  const literalButtons = [...code.matchAll(/<button/g)].length;
  assert.equal(literalButtons, 1, `源码里只有一个字面 <button>：标题锚点（实际 ${literalButtons}）`);
  const primitiveButtons = [...code.matchAll(/<Button/g)].length;
  assert.equal(primitiveButtons, 3, '安装位是唯一的 primitives Button（忙碌 / 已安装跳转 / 普通动作三个分支）');
  const shell = await readFile(join(ROOT, 'src', 'client', 'host-shell', 'discover-shell.tsx'), 'utf8');
  const shellCode = shell.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const listItem = /<li className=\{cn\('marketCard'[^\n]*\}([^>]*)>/.exec(shellCode);
  assert.ok(listItem !== null, '找得到卡片的 <li>');
  assert.equal(/onClick|tabIndex|role=/.test(listItem[1]), false, '<li> 上没有 onClick / tabIndex / role');
});

test('K83 标签 chip 的刻度逐字落地（描边、无颜色字面量、可省略）', async () => {
  // 读「某条规则的声明」：先把双类（`.skc_x.skc_x`，A.9 的特异性写法）折叠回单类，再找规则，
  // 否则匹配到的是复合选择器的**后半截**——加一个类或一个属性选择器就会静默读错块。
  const css = flattenDoubling(readClientCss(ROOT));
  const ruleOf = (selector) => {
    const index = css.indexOf(`${selector}{`);
    return index === -1 ? '' : css.slice(index, css.indexOf('}', index) + 1);
  };
  const list = ruleOf('.skc_marketTags');
  assert.match(list, /flex-wrap: wrap/, '标签行允许折行（三枚也可能超宽）');
  assert.match(list, /gap: 6px/, 'chip 间距 6px');
  assert.match(list, /list-style: none/, '标签行是 ul，去掉项目符号');
  const tag = ruleOf('.skc_marketTag');
  assert.match(tag, /border: \.5px solid var\(--dsw-alias-border-l2\)/, '描边 chip，且只用宿主令牌');
  // M18: the chip is 19px high only while that hairline is allowed to round down — at DPR 2 the
  // `.5px` computes to 0.5px (chip 19, card 197), at DPR 1 Chrome computes 1px (chip 20, card 198).
  // So the declaration is the datum: rewriting it to `1px` to "match the number" would push the
  // Retina chip to 20 as well, and a `border-*` longhand could override the shorthand silently.
  assert.match(tag, /border: \.5px solid /, '.5px 描边仍是 .5px（改成 1px 会让 DPR 2 的 chip 也变 20）');
  assert.equal(/border:\s*1px/.test(tag), false, '描边没有被改成 1px');
  assert.equal(/border-(?:width|top|right|bottom|left)(?:-width)?\s*:/.test(tag), false,
    '没有 border-* 长写覆盖 .5px 简写（简写是唯一真源）');
  assert.match(tag, /border-radius: var\(--dsw-radius-sm\)/, '圆角 radius-sm');
  assert.match(tag, /padding: 1px 6px/, '内边距 1×6（19@DPR 2 / 20@DPR 1）');
  assert.match(tag, /font-size: 11px; line-height: 16px/, '11/16 一档小字');
  assert.match(tag, /white-space: nowrap/, '单枚不折行');
  assert.match(tag, /text-overflow: ellipsis/, '超长单枚省略');
  assert.match(tag, /max-width: 100%/, '单枚不得宽过卡片');
  const marketBlock = css.slice(css.indexOf('/* market: toolbar and chips'));
  const literals = [...marketBlock.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)].map((m) => m[0]);
  assert.deepEqual(literals, [], `市场块仍然零颜色字面量（发现：${literals.join(', ')}）`);
});

test('K181 收藏全链路下线：模块、路由、状态、文案与旧用例一个不剩（负向门禁）', async () => {
  const libDir = join(ROOT, 'lib');
  const clientDir = join(ROOT, 'src', 'client');

  /** Every .js/.jsx/.ts/.tsx file under one directory, recursively. */
  const collect = async (dir, prefix = '') => {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...await collect(full, `${prefix}${entry.name}/`));
      else if (/\.(js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push([`${prefix}${entry.name}`, await readFile(full, 'utf8')]);
    }
    return out;
  };
  // 只看代码：注释里叙述历史（为什么不再有收藏）不算标识符。
  const strip = (text) => text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  const hostFiles = await collect(libDir);
  const clientFiles = await collect(clientDir);
  const entryText = await readFile(join(ROOT, 'index.js'), 'utf8');
  const sources = [...hostFiles, ...clientFiles, ['index.js', entryText]];

  // 1) The module itself is gone.
  assert.equal(existsSync(join(libDir, 'market', 'favorites.js')), false, 'lib/market/favorites.js 已删除');

  // 2) The route is gone; the tables count 16 keys / 9 market paths.
  const { ROUTES } = await import('../../lib/routes.js');
  assert.equal(ROUTES.marketFavorite, undefined, 'ROUTES 里没有 marketFavorite');
  assert.equal('marketFavorite' in ROUTES, false, 'ROUTES 连键名都不再有 marketFavorite');
  assert.equal(Object.keys(ROUTES).length, 16, 'ROUTES 16 个键（本地面 7 + 市场面 9）');
  assert.equal(Object.values(ROUTES).filter((path) => path.includes('/market/')).length, 9, '市场面恰好 9 条路径');

  // 3) Host + client sources carry no favorites identifier or route literal.
  const GONE = [
    'market/favorite', 'marketFavorite', 'marketFavoritesLoaded', 'favoritesOk', 'favoritesGen',
    'favorited', 'createFavoritesStore', 'favoritesFile', 'serializeFavorites',
    'E_FAVORITE_FULL', 'E_FAVORITE_IO',
  ];
  for (const [name, raw] of sources) {
    const text = strip(raw);
    for (const gone of GONE) {
      assert.equal(text.includes(gone), false, `${name} 的代码里不再有 ${gone}`);
    }
    assert.equal(/\bfavorites\b/.test(text), false, `${name} 的代码里不再有 favorites 字段或导入`);
    assert.equal(/\bfavorite\b/i.test(text), false, `${name} 的代码里不再有 favorite 标识`);
  }

  // 4) Locale dictionaries: no favorites-specific key in either language; upstream
  //    saves/star labels (market.sort.stars, market.metaSaves) stay put.
  for (const lang of ['zh', 'en']) {
    const dict = JSON.parse(await readFile(join(ROOT, 'locale', `${lang}.json`), 'utf8'));
    for (const key of Object.keys(dict)) {
      assert.equal(/favorite/i.test(key), false, `${lang} 字典不再有收藏专属键 ${key}`);
    }
    assert.equal(typeof dict['market.sort.stars'], 'string', `${lang} 仍保留上游收藏量排序文案（market.sort.stars）`);
    assert.equal(typeof dict['market.metaSaves'], 'string', `${lang} 仍保留上游星标计数文案（market.metaSaves）`);
  }

  // 5) State: no favorites fields, no dead actions/round tokens. The composed store is
  //    three slice stores behind app/runtime.ts; scan all three for the retired names.
  const storeFiles = ['domains/installed/store.ts', 'domains/market/store.ts', 'domains/updates/store.ts'];
  const storeTexts = storeFiles.map((name) => {
    const found = clientFiles.find(([entryName]) => entryName === name);
    assert.notEqual(found, undefined, `${name} 在扫描结果里`);
    return strip(found[1]);
  });
  const stateText = storeTexts.join('\n');
  for (const gone of ['marketFavoritesLoaded', 'versionsReplace', 'refreshStage', 'checkStart', 'checkFinish']) {
    assert.equal(stateText.includes(gone), false, `三个 store 的代码里不再有 ${gone}`);
  }
  assert.equal(/\bfavoritesOk\b/.test(stateText), false, '三个 store 的代码里不再有 favoritesOk');
  assert.equal(/\bfavorites\b/.test(stateText), false, '三个 store 的代码里不再有 favorites 字段');
  const { createStore } = await import('../../src/client/app/runtime.ts');
  const store = createStore();
  const snapshot = store.getSnapshot();
  assert.equal('favorites' in snapshot.market, false, 'initialMarket 不再有 favorites 字段');
  assert.equal('favoritesOk' in snapshot.market, false, 'initialMarket 不再有 favoritesOk 字段');
  for (const gone of ['marketFavoritesLoaded', 'versionsReplace', 'refreshStage', 'checkStart', 'checkFinish']) {
    assert.equal(gone in store.actions, false, `store.actions 不再有 ${gone}`);
  }
  assert.equal('checkRun' in snapshot, false, 'state 不再有 checkRun 轮次令牌');

  // 6) Error table, compat smoke probe, and the dedicated test file are all clean.
  const { MARKET_STATUS } = await import('../../lib/market/errors.js');
  assert.equal('E_FAVORITE_FULL' in MARKET_STATUS, false, 'MARKET_STATUS 不再有 E_FAVORITE_FULL');
  assert.equal('E_FAVORITE_IO' in MARKET_STATUS, false, 'MARKET_STATUS 不再有 E_FAVORITE_IO');
  const compat = await readFile(join(ROOT, 'scripts', 'test-compat.mjs'), 'utf8');
  assert.equal(/marketFavorite|market\/favorite/.test(compat), false, 'scripts/test-compat.mjs 不再探测收藏路由');
  assert.equal(existsSync(join(ROOT, 'test', 'client', 'market-favorites.test.mjs')), false, 'test/client/market-favorites.test.mjs 已删除');
});

test('K81 包装层不得掉下点击层：头部/正文/标签/三段都没有 position，动作位必须自带 position', async () => {
  // The click layer is one absolutely positioned `::after` owned by the title button. Any
  // `position` on a sibling wrapper paints that wrapper in the positioned layer, i.e. above
  // the layer - clicks on it would then land on a node with no handler ("looks clickable,
  // does nothing"). `position: relative` is as fatal here as `position: absolute`.
  // 读「某条规则的声明」：先把双类（`.skc_x.skc_x`，A.9 的特异性写法）折叠回单类，再找规则，
  // 否则匹配到的是复合选择器的**后半截**——加一个类或一个属性选择器就会静默读错块。
  const css = flattenDoubling(readClientCss(ROOT));
  const ruleOf = (selector) => {
    const index = css.indexOf(`${selector}{`);
    return index === -1 ? '' : css.slice(index, css.indexOf('}', index) + 1);
  };

  for (const selector of ['.skc_marketHead', '.skc_marketBody', '.skc_marketTags', '.skc_marketStats', '.skc_marketMeta']) {
    assert.equal(/position\s*:/.test(ruleOf(selector)), false, `${selector} 不声明 position（否则它盖在点击层上面）`);
  }
  // The one seat must be positioned, or its z-index is inert and the button sits under
  // the layer it is supposed to float above.
  const end = ruleOf('.skc_marketCardEnd');
  assert.match(end, /position: relative/, '动作位自己是定位元素（z-index 才有意义）');
  assert.match(end, /z-index: 1/, '动作位在第 1 层');
  assert.match(end, /flex: none/, '动作位不参与收缩（标题先缩）');

  // nowrap is the flex default: the seat must not be pushed to a second line by state copy.
  for (const selector of ['.skc_marketHead', '.skc_marketCardEnd']) {
    assert.equal(/flex-wrap/.test(ruleOf(selector)), false, `${selector} 不写 flex-wrap（保持 nowrap）`);
  }
  // The title row is the exception that has to say it out loud: it *was* `wrap` once, and a
  // wrapping row breaks on the flex base size before any shrinking, so the mark dropped to a
  // second line on the two longest titles (row height 20px -> 44px on the real machine).
  const titleRowRule = ruleOf('.skc_marketTitleRow');
  assert.match(titleRowRule, /flex-wrap: nowrap/, '标题行显式 nowrap：品牌图永远留在第一行');
  assert.equal(/flex-wrap:\s*wrap/.test(titleRowRule), false, '标题行不允许换行（含 wrap-reverse 一类）');
  const main = ruleOf('.skc_marketMain');
  assert.match(main, /flex: 1(?![\d])/, '两行块吃掉头部剩余宽度（唯一可收缩项）');
  assert.match(main, /min-width: 0/, '两行块可以缩到比内容窄（否则标题的省略号不生效）');
  const title = ruleOf('.skc_marketCardOpen');
  const flexOf = (rule) => {
    const value = /flex:\s*([^;]+);/.exec(rule);
    return value === null ? [] : value[1].trim().split(/\s+/);
  };
  const titleFlex = flexOf(title);
  assert.equal(titleFlex.length >= 2, true, `标题用 flex 简写（实际 ${titleFlex.join(' ')}）`);
  assert.equal(titleFlex[0], '0', 'flex-grow 为 0：标题只占内容宽，品牌图不会被打到最右端');
  assert.notEqual(titleFlex[1], '0', 'flex-shrink 不为 0：长标题必须让位给省略号');
  assert.equal(titleFlex[2], 'auto', 'flex-basis 为 auto：标题按自身内容宽排版（`flex:0 1 100%` 会把块撑满）');
  assert.match(title, /min-width: 0/, '标题可收缩成省略号（min-width:auto 会卡住内容宽）');
  const titleRow = ruleOf('.skc_marketTitleRow');
  assert.match(titleRow, /align-self: flex-start/, '标题行按内容宽排版（不被 column 父级拉满）');
  assert.match(titleRow, /max-width: 100%/, '标题行不超过卡片内容宽');
  assert.match(titleRow, /min-width: 0/, '标题行本身也可以被压窄（它在 column 的 main 里）');
  assert.match(titleRow, /gap: 8px/, '标题与品牌图之间只有一个 8px 的 gap');
});

test('K89 图标管道与分类开关不回归：market/icons、icons()、caps、计数各就各位', async () => {
  // U7 deleted the two image-proxy routes; `market/icons` and `icons()` stay, because an
  // installed row still has an identity and nothing else - they are the only way its tile
  // and upstream title exist at all.
  const { clawhubSource } = await import('../../lib/market/sources/clawhub.js');
  assert.equal(typeof clawhubSource.icons, 'function', 'clawhubSource.icons 仍是函数');

  const { ROUTES } = await import('../../lib/routes.js');
  assert.equal(typeof ROUTES.marketIcons, 'string', 'market/icons 这条路由仍在');
  assert.equal(ROUTES.marketLucide, undefined, 'market/lucide 已删除（U7）');
  assert.equal(ROUTES.marketClawhubIcon, undefined, 'market/clawhub-icon 已删除（U7）');
  assert.equal(Object.keys(ROUTES).length, 16, '路由 16 条（7 本地 + 9 市场）');
  const indexText = await readFile(join(ROOT, 'index.js'), 'utf8');
  assert.match(indexText, /import \{ makeRoutes \} from '\.\/lib\/routes\.js'/, 'index.js 仍从 routes.js 取路由表');
  assert.match(indexText, /makeRoutes\(ctx, \{/, '仍然一次装配、逐条 register');
  const { makeRoutes } = await import('../../lib/routes.js');
  assert.equal(typeof makeRoutes, 'function', '装配函数导出着（路由条数由 routes.test 逐条断言）');

  // Caps: categories stays OFF for ClawHub; the package shape is now 'files' for both.
  const { descriptors } = await import('../../lib/market/sources/index.js');
  const clawhub = descriptors().find((entry) => entry.id === 'clawhub');
  assert.equal(clawhub.hasCategories, true, 'U8 起 ClawHub 也有分类表（镜像的同一张）');
  assert.equal(clawhub.packageKind, 'files', '包形态是逐文件清单（U7）');
  const skillhub = descriptors().find((entry) => entry.id === 'skillhub');
  assert.equal(skillhub.hasCategories, true, 'SkillHub 的分类表不受影响');
  // The scope list is a different axis: two entries (skillhub, clawhub) - there is no `all`.
  const { SCOPES, scopesFor } = await import('../../lib/market/sources/index.js');
  assert.deepEqual(SCOPES.map((scope) => scope.id), ['skillhub', 'clawhub'], '范围轴两项（all 已下线）');
  assert.deepEqual(scopesFor().map((scope) => scope.hasCategories), [true, true], '两个 scope 都有分类表');
  assert.equal(SCOPES.some((scope) => scope.id === 'all'), false, 'SCOPES 没有 all 这一档');

  // Bootstrap counts one scope at a time, and maps the scope to its adapter.
  const routesText = await readFile(join(ROOT, 'lib', 'routes', 'market.js'), 'utf8');
  assert.match(routesText, /scopeById/, 'bootstrap 用 scope 解析适配器');
  assert.match(routesText, /sourceParam: scope\.sourceParam/, '计数的 source 参数来自 scope（不串号）');
  assert.match(routesText, /sources: scopesOf\(\)/, 'bootstrap 回 scope 描述符（内置三档 + 自定义源，运行时快照）');
  assert.match(routesText, /countsOk: counted\.ok === true/, 'countsOk 语义未变');
});


test('K93 单源退场：lib 与 client 里没有 clawhub.ai，契约里没有带 scheme 的端点，退役的模块与路由全为零引用', async () => {
  const libDir = join(ROOT, 'lib');
  const clientDir = join(ROOT, 'src', 'client');

  /** Every .js/.jsx/.ts/.tsx file under one directory, recursively. */
  const collect = async (dir, prefix = '') => {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...await collect(full, `${prefix}${entry.name}/`));
      else if (/\.(js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push([`${prefix}${entry.name}`, await readFile(full, 'utf8')]);
    }
    return out;
  };

  const hostFiles = await collect(libDir);
  const clientFiles = await collect(clientDir);
  // `index.js` is the entry, not under lib/: the rule covers the whole Host half.
  const entryText = await readFile(join(ROOT, 'index.js'), 'utf8');
  for (const [name, text] of [...hostFiles, ...clientFiles, ['index.js', entryText]]) {
    assert.equal(text.includes('clawhub.ai'), false, `${name} 里没有 clawhub.ai（U7 之后只有一个上游）`);
  }

  // 契约面是同一条闸的另一半（2026-11-29 用户拍板）：退役域名只许当**历史叙述**出现，而叙述用的是
 // 裸名 `clawhub.ai`（「不再出现在任何代码路径上」、decisions 的退役登记都靠它讲清来龙去脉）。
  // 一旦带上 scheme，它就从「讲过去的事」变回「一个可请求的端点」——那正是单源退场要收掉的东西。
  // 所以这里只禁「scheme + 退役域名」这一种形态，**不做裸名零出现**：那会把合法的历史叙述判红。
  const proseOffenders = [];
  for (const file of await contractFiles()) {
    if ((await readFile(file, 'utf8')).includes('https://clawhub.ai')) proseOffenders.push(file.slice(ROOT.length + 1));
  }
  assert.deepEqual(
    proseOffenders,
    [],
    `契约里不许出现 https://clawhub.ai —— 退役域名只许作历史叙述（裸名 clawhub.ai），带 scheme 即等于又把它写成端点；违规文件：${proseOffenders.join(', ') || '（无）'}`,
  );

  // Retired modules and factories: nothing may reference them any more.
  const all = [...hostFiles, ...clientFiles].map(([, text]) => text).join('\n');
  for (const gone of [
    'readZipEntries', 'readZipEntry', 'ZIP_LIMITS',
    'createLucideIcons', 'createClawhubIconProxy', 'isLucideName', 'isClawhubIconHash',
    'LUCIDE_CDN', 'CLAWHUB_ICON_ORIGIN', 'lucideProxyUrl', 'lucideNameOf', 'clawhubIconUrl',
    'fromClawhubDetail',
  ]) {
    assert.equal(all.includes(gone), false, `${gone} 已随 U7 删除，不能还有引用`);
  }
  assert.equal(existsSync(join(libDir, 'market', 'zip.js')), false, 'zip 读取模块已删除');

  // Routes: fifteen, and neither proxy is among them. The table is lib/routes.js plus
  // lib/routes/** - the aggregate is what is checked, never the entry file alone.
  const indexText = await readFile(join(ROOT, 'index.js'), 'utf8');
  const routesParts = [await readFile(join(ROOT, 'lib', 'routes.js'), 'utf8')];
  const collectRoutes = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await collectRoutes(full);
      else if (entry.name.endsWith('.js')) routesParts.push(await readFile(full, 'utf8'));
    }
  };
  await collectRoutes(join(ROOT, 'lib', 'routes'));
  const routesText = routesParts.join('\n');
  assert.equal(routesParts.length >= 2, true, `lib/routes.js 与 lib/routes/ 下的文件都被读到（实际 ${routesParts.length} 个）`);
  assert.equal(routesText.includes('market/lucide'), false, '路由表里没有 lucide 代理');
  assert.equal(routesText.includes('market/clawhub-icon'), false, '路由表里没有 clawhub-icon 代理');
  assert.match(indexText, /market routes/, 'index.js 的头注仍说明市场路由');
  const { ROUTES } = await import('../../lib/routes.js');
  assert.equal(Object.keys(ROUTES).length, 16, '路由 16 条（本地面 7 + 市场面 9）');

  // Both sources report the same package shape.
  const { descriptors } = await import('../../lib/market/sources/index.js');
  assert.deepEqual(descriptors().map((entry) => entry.packageKind), ['files', 'files'], '两源都是逐文件清单');

  // `all` is a scope, never an identity: it must not reach detail/install/icons.
  const { SOURCE_IDS, SCOPES_OF_LIST } = await import('../../lib/market/query.js');
  assert.deepEqual([...SOURCE_IDS].sort(), ['clawhub', 'skillhub'], '身份白名单仍只有两个 id');
  assert.equal(SOURCE_IDS.has('all'), false, 'all 不在身份白名单里');
  assert.deepEqual([...SCOPES_OF_LIST].sort(), ['clawhub', 'skillhub'], '范围白名单是两项（all 已下线）');
  assert.equal(SCOPES_OF_LIST.has('all'), false, 'all 不在范围白名单里');
});

/* --------------------------------------------- K115 · 契约自洽门禁（U1 详情页） */

/**
 * A heading line, matched by its text instead of by its `#` depth.
 * @param {string} title - heading text without the `#`s, e.g. `3.3`.
 * @returns {RegExp} `^(#{2,6})\s+<title>(?=\s|$)`.
 */
function headingOf(title) {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^(#{2,6})\\s+${escaped}(?=\\s|$)`);
}

/**
 * One section of one contract file, anchored on the heading's text.
 *
 * 2026-11-29 的重构把每份契约切成「`## 范围` / `## 条款` / `## 验收`」，原有章节整体降一级
 * （`## 3.3` → `### 3.3`、`#### 3.3.1` → `##### 3.3.1`），写死 `## 3.3 ` 的切片当场读成空串。
 * 切片钉在层级上，下一次调层级还会以同样的方式静默失准，所以这里只认编号：层级是文档自己的事，
 * 断言只关心「这一节里写了什么」。编号既是一节的起点也是另一节的终点，`3.3` 与 `3.3.1` 不会互撞
 * （终点判定要求编号后紧跟空白或行尾）。
 *
 * @param {string} text - file contents.
 * @param {string} title - heading text without the `#`s, e.g. `3.3` or ``.
 * @param {string} [end] - heading that closes it; defaults to the next heading of the same or higher level.
 * @returns {string} the slice, from the opening heading up to (not including) the closing one.
 */
function sectionOf(text, title, end) {
  const lines = text.split('\n');
  const at = (name, from) => {
    const pattern = headingOf(name);
    for (let i = from; i < lines.length; i += 1) {
      const hit = pattern.exec(lines[i]);
      if (hit !== null) return { index: i, level: hit[1].length };
    }
    return null;
  };
  const open = at(title, 0);
  assert.notEqual(open, null, `契约里有 ${title} 这一节`);
  if (end !== undefined) {
    const close = at(end, open.index + 1);
    assert.notEqual(close, null, `${title} 一直延伸到 ${end}`);
    return lines.slice(open.index, close.index).join('\n');
  }
  const close = lines.findIndex((line, i) => {
    if (i <= open.index) return false;
    const hit = /^(#{2,6}) /.exec(line);
    return hit !== null && hit[1].length <= open.level;
  });
  return lines.slice(open.index, close === -1 ? lines.length : close).join('\n');
}

/**
 * The first cell (method + path) of each data row in one route table slice.
 * @param {string} slice - section text.
 * @returns {string[]} the first cell of each data row.
 */
function routeCellsOf(slice) {
  return slice.split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'))
    .filter((line) => !/^\|\s*方法 \+ 路径\s*\|/.test(line) && !/^\|\s*-+/.test(line))
    .map((line) => line.split('|')[1].trim());
}

test('K115 契约自洽：ROUTES、本地面与市场面两张路由表说的是同一个十六条路径', async () => {
  const { ROUTES } = await import('../../lib/routes.js');
  assert.equal(Object.keys(ROUTES).length, 16, 'ROUTES 恰好 16 个路径');

  const text = await readFile(join(ROOT, 'docs', 'contracts', 'backend-api.md'), 'utf8');
  assert.match(text, /本地面七条与市场面九条共用同一个 `guard\(\)`/, '范围说明写本地面七条与市场面九条');
  const local = routeCellsOf(sectionOf(text, '本地面路由表', '市场路由表'));
  const market = routeCellsOf(sectionOf(text, '市场路由表', '守卫与访问策略'));
  assert.equal(local.length, 7, '本地面路由表七条');
  assert.equal(market.length, 9, '市场面路由表九条路径（一条路径一行）');
  const routeSet = new Set(Object.values(ROUTES));
  for (const cell of [...local, ...market]) {
    const parsed = /^`(GET|POST|PUT|DELETE) ([^`]+)`$/.exec(cell);
    assert.ok(parsed !== null, `路由表单元格是「方法 + 路径」形态：${cell}`);
    assert.ok(routeSet.has(parsed[2]), `路由表路径在 ROUTES 里：${parsed[2]}`);
  }
  assert.equal(local.length + market.length, 16, '两张表的条数合计就是 16 条路径');
  assert.equal(/#(?:10|12|13|14|17|18)\b/.test(text), false, '不再有历史跳号墓碑（直接按路径分组）');
  assert.match(text, /\| `GET \/api\/dsh-skill-panel\/detail` \| `\?name=<kebab>`（必填，过 `isSkillName`；只收 name，没有任何路径 \/ 目录参数） \|/, 'detail 入参白名单写在表里');
  assert.match(text, /\| `POST \/api\/dsh-skill-panel\/add` \|/, 'add 在路由表里');
  assert.match(text, /\| `POST \/api\/dsh-skill-panel\/remove` \|/, 'remove 在路由表里');
  const guards = sectionOf(text, '添加与卸载的守卫与不变式', '开关写入实现');
  for (const step of ['S0', 'S7', 'S12', 'D1', 'D6', 'D9']) {
    assert.ok(guards.includes(`${step} `), `守卫节逐条编号到 ${step}`);
  }
  assert.match(guards, /fail ⇔ ∄ <skillsRoot>\/<name>/, '守卫节写清添加侧的不变式');
  const { LOCAL_STATUS } = await import('../../lib/local/errors.js');
  for (const code of ['E_ADD_NOT_FOUND', 'E_ADD_NOT_SKILL_DIR', 'E_ADD_SHADOWED', 'E_DELETE_IO']) {
    assert.ok(Object.hasOwn(LOCAL_STATUS, code), `LOCAL_STATUS 有 ${code}`);
    assert.ok(text.includes(code), `契约提到 ${code}`);
  }
  const localCodes = sectionOf(text, '本地面错误码', '市场错误码');
  assert.match(localCodes, /lib\/local\/errors\.js/, '本地面错误码指向源码真源');
  assert.match(localCodes, /LOCAL_STATUS/, '本地面错误码点名 LOCAL_STATUS');
});

test('K115 详情直读的围栏与出参都在契约里', async () => {
  const text = await readFile(join(ROOT, 'docs', 'contracts', 'backend-api.md'), 'utf8');
  const detail = sectionOf(text, '详情直读的围栏与出参', '添加与卸载');
  for (const fact of [
    'MAX_TEXT_BYTES = 262144',
    'filesTruncated: true',
    'truncated: true',
    'lstat',
    'realPath',
    'node_modules',
  ]) {
    assert.ok(detail.includes(fact), `详情直读节写了 ${fact}`);
  }
  assert.match(detail, /条目 ≤200|≤200/, '清单上限 200 条写在详情直读节');
  assert.match(detail, /深度 ≤4/, '遍历深度 ≤4 写在详情直读节');
  assert.match(detail, /src\/client\/shared\/types\.ts/, '出参字段指向类型真源');
  assert.match(detail, /readSkillContent/, '出参指向读取真源');
  assert.equal(detail.includes('"filesTruncated": false'), false, '不再手抄完整出参示例');
});

test('K115 宿主详情页确有：采集纪律与 px 待真机取色保留在参考文档', async () => {
  const text = await readFile(join(ROOT, 'docs', 'reference', 'host-plugin-page.md'), 'utf8');
  assert.match(text, /crumbRoot/, '宿主详情页的实际键（crumbRoot 等）有记录');
  assert.match(text, /uninstallLabel/, '宿主详情页记录卸载键');
  assert.match(text, /versionTag/, '宿主详情页记录版本 Tag 形态');
  assert.match(text, /grep -a/, '点名 grep 假阴性');
  assert.match(text, /假阴性|静默漏检/, '写明这是假阴性而不是宿主没有');
  assert.match(text, /中文内容一律用 node 读 asar/, '给出正确采集方式');
  assert.match(text, /待真机取色/, '记下仍未采到的 px / hover 刻度');
  assert.match(text, /px 与 hover 色值未逐值真机采集/, '明确 px 未逐值采');
});

test('K115 host-plugin-page.md 对齐 0.4.0-rc.1：DOM/交互/组件映射，字节与导出在基线 JSON', async () => {
  const file = join(ROOT, 'docs', 'reference', 'host-plugin-page.md');
  const text = await readFile(file, 'utf8');
  const baseline = JSON.parse(await readFile(join(ROOT, 'docs', 'reference', 'host-baseline.json'), 'utf8'));
  assert.equal(baseline.hostVersion, '0.4.0-rc.1', 'baseline hostVersion is 0.4.0-rc.1');
  assert.equal(baseline.asarBytes, 249792627, 'baseline asarBytes recorded');
  assert.equal(baseline.sha256Prefix, 12, 'baseline sha256Prefix recorded');
  assert.ok(Object.keys(baseline.files).length >= 9, 'baseline files listed');
  assert.ok(Object.keys(baseline.cssScales).length >= 12, 'baseline cssScales listed');
  assert.match(text, /采集日期：2026-12-27/, 'reference collected on 2026-12-27');
  assert.match(text, /来源版本：DeepSeek Harness `0\.4\.0-rc\.1`/, 'source version is 0.4.0-rc.1');
  assert.match(text, /docs\/reference\/host-baseline\.json/, 'machine-readable baseline referenced');
  assert.doesNotMatch(text, /248 513 279 B|500 032 B|98 000 B|1 665 986 B|246 219 346 B|421 131 B|438 450/, 'no hand-copied byte/sha tables');
  assert.match(text, /假阴性/, 'grep Chinese false-negative warning kept');
  assert.match(text, /### 1\.1 证据记号与 asar 读法/, 'asar geometry anchor kept');
  assert.match(text, /8 \+ headerSize/, 'asar data start documented');
  const shell = sectionOf(text, '2 页面骨架（单行吸顶页头 + 双栏工作区）', '3 稳定钩子与源码位置');
  assert.match(shell, /--plugin-header-compact-height: 52px/, '52px single-row page bar');
  assert.match(shell, /position: sticky; top: 0; z-index: 5/, 'page bar sticky');
  assert.match(shell, /960px \+ 2 \* 20px/, 'market tab panel 1000px outer width');
  assert.match(shell, /grid-template-columns: var\(--mine-sidebar-width\) minmax\(0, 1fr\)/, 'two-column workspace');
  const metrics = sectionOf(text, '4 度量刻度（机器真源）', '5 交互与状态形状');
  assert.match(metrics, /host-baseline\.json/, 'scale readings point at the machine baseline');
  assert.match(metrics, /cssScales/, 'scale readings point at cssScales');
  assert.equal(/\|\s*项\s*\|\s*值\s*\|/.test(metrics), false, 'no hand-copied scale table remains');
  assert.equal(metrics.includes('MINE_SIDEBAR_MIN'), false, 'sidebar constants no longer hand-copied in Markdown');
  const scales = baseline.cssScales;
  assert.equal(scales.headerCompactHeight, '52px', 'header compact height in machine scales');
  assert.equal(scales.pageContentMax, '960px', 'content max width in machine scales');
  assert.equal(scales.cardIconSize, '48px', 'card icon size in machine scales');
  assert.match(scales.heroGridColumns, /minmax\(260px, 0\.9fr\) minmax\(0, 1\.6fr\)/, 'unified detail hero grid in machine scales');
  assert.equal(scales.marketCard.gap, '14px', 'market card gap in machine scales');
  assert.equal(scales.tabs.height, '38px', 'tabs height in machine scales');
  const interaction = sectionOf(text, '5 交互与状态形状', '6 控件来源与模块映射');
  assert.match(interaction, /\.cards` 单列 flex（gap 2px）/, 'Discover list container');
  assert.match(interaction, /\.card` 横向、gap 14px、margin `0 -8px`、padding 8px/, 'Discover list row');
  assert.match(interaction, /48×48/, 'Discover icon slot 48');
  assert.match(interaction, /36×36 `object-fit:contain`/, 'Discover inner image 36');
  assert.match(interaction, /max-height:min\(560px,60vh\)/, 'host DetailDocument scroll reading');
  assert.match(text, /统一详情正文/, 'unified detail section present');
  assert.match(text, /PluginDetailSection/, 'market detail document section present');
  assert.match(text, /FailureNotice/, 'failure notice primitive reading');
  assert.ok(text.includes('Button variant="outline" size="sm" className={css.addButton}'), 'PM refresh is outline/sm addButton');
  assert.match(text, /高 \*\*32px\*\*/, 'PM refresh addButton is 32px high');
  assert.match(text, /span\.toolbarLabel/, 'PM refresh keeps visible toolbarLabel text/count');
  assert.equal(text.includes('工具条的刷新是 `ghost/sm`'), false, 'PM refresh is not the host market ghost icon');
  assert.match(text, /固定 \*\*4 行\*\*[^\n]*没有网格列/, 'market skeleton is 4 host list rows, not a grid');
  assert.equal(/网格 6 张卡/.test(text), false, 'old 6-card host skeleton reading is gone');
  assert.ok(text.includes('`data-plugin-header-part="title\\|toolbar\\|tabs"`'), 'current header hook list has no intro');
  assert.match(text, /现役页头三段（0\.4 TSX 无 `intro`）/, 'header hook row names the three live parts');
  assert.ok(text.includes('在已安装中查看 {name}'), 'openInstalled uses the zh host copy');
  assert.equal(text.includes('查看 {name} 已安装的条目'), false, 'old openInstalled paraphrase is gone');
  assert.match(text, /「已安装」工作区[^\n]*\.myWorkspace[^\n]*\.navigationShell/, 'current Installed workspace rows document myWorkspace/navigationShell');
  const readings = sectionOf(text, '7 市场 Discover 详情与安装弹窗', '8 采集边界');
  assert.ok(readings.includes('### 7.1') && readings.includes('### 7.2'), 'detail section keeps consecutive numbered subsections');
  assert.equal(readings.includes('### 7.3'), false, 'no skipped 7.3 subsection');
  for (const word of ['skc_detail', 'skc_marketDetail', 'MAX_TEXT_BYTES']) {
    assert.equal(readings.includes(word), false, `host-plugin-page.md readings do not leak our implementation vocabulary ${word}`);
  }
});

test('K115 视觉硬不变量：选中底色、6×6 更新圆点与工具栏顺序落在 client.md 与真实 CSS', async () => {
  const text = await readFile(join(ROOT, 'docs', 'contracts', 'client.md'), 'utf8');
  const invariants = sectionOf(text, '视觉硬不变量', '命名、i18n 与纯逻辑');
  assert.match(invariants, /--dsw-\*/, '令牌单源写进契约');
  assert.match(invariants, /skc_/, 'skc_ 前缀写进契约');
  assert.match(invariants, /来源 → 搜索 → 排序 → 视图切换 → 刷新/, '发现页工具栏顺序写进契约');
  assert.match(invariants, /corner-shape: round/, '正圆机制写进契约');
  assert.match(invariants, /\.skc_marketSelect` 无字重/, '排序下拉无字重写进契约（来源下拉的 500 由 styles.test 守）');
  assert.match(text, /LOADED_ICONS|图标已加载集合|图标瓦片/, '图标相关不变量写进契约');
  assert.equal(invariants.includes('```css'), false, '不再手抄 CSS 代码块');
  assert.equal(invariants.includes('关键度量速查'), false, '不再保留像素速查表');
  const layout = await readFile(join(ROOT, 'src', 'client', 'host-shell', 'layout.css'), 'utf8');
  assert.match(layout, /\.skc_entry\[aria-current='page'\]\{[^}]*--dsw-alias-interactive-bg-hover/, '选中行的 hover 令牌底色在 layout.css');
  assert.match(layout, /@media \(hover: hover\)/, '把 hover 限定在有悬停的设备上');
  assert.match(layout, /\.skc_updateDot\{[^}]*width: 6px; height: 6px/, '6×6 更新圆点在 layout.css');
  const feature = await readFile(join(ROOT, 'src', 'client', 'shared', 'feature.css'), 'utf8');
  for (const rule of ['.skc_roTag', '.skc_detailDanger']) {
    assert.ok(feature.includes(rule), `记下 ${rule}`);
  }
  const stylesTest = await readFile(join(ROOT, 'test', 'client', 'styles.test.mjs'), 'utf8');
  assert.match(stylesTest, /css\.includes\('\.skc_marketViewSwitch'\),\s*false/, 'styles.test 反向守视图切换槽规则已删');
  assert.match(stylesTest, /css\.includes\('\.skc_marketViewButton'\),\s*false/, 'styles.test 反向守视图切换按钮规则已删');
  assert.match(stylesTest, /skc_marketSelect/, 'styles.test 守工具栏字重刻度');
});

test('K115 体积门禁抬到 295000，locale 恰好 273 键（含 6 个 markdown.* chrome 标签）', async () => {
  const bundleTest = await readFile(join(ROOT, 'test', 'contracts', 'bundle-contract.test.mjs'), 'utf8');
  assert.match(bundleTest, /size < 295_000/, '产物上限是 295000 B');
  assert.equal(/size < 275_000/.test(bundleTest), false, '旧上限 275000 已经不在（不能两个都在）');
  assert.equal(/size < 225_000/.test(bundleTest), false, '旧上限 225000 已经不在（不能两个都在）');
  assert.equal(/size < 215_000/.test(bundleTest), false, '旧上限 215000 已经不在（不能两个都在）');
  assert.equal(/size < 200_000/.test(bundleTest), false, '旧上限 200000 已经不在（不能两个都在）');
  assert.equal(/size < 190_000/.test(bundleTest), false, '旧上限 190000 已经不在（不能两个都在）');
  assert.equal(/size < 180_000/.test(bundleTest), false, '旧上限 180000 已经不在（不能两个都在）');
  assert.equal(/size < 175_000/.test(bundleTest), false, '旧上限 175000 已经不在（不能两个都在）');
  assert.equal(/size < 165_000/.test(bundleTest), false, '旧上限 165000 已经不在（不能两个都在）');
  assert.equal(/size < 150_000/.test(bundleTest), false, '旧上限 150000 已经不在（不能两个都在）');
  assert.equal(/size < 145_000/.test(bundleTest), false, '旧上限 145000 已经不在（不能两个都在）');
  assert.equal(/size < 142_000/.test(bundleTest), false, '旧上限 142000 已经不在（不能两个都在）');
  assert.equal(/size < 128_000/.test(bundleTest), false, '旧上限 128000 已经不在（不能两个都在）');

  const gate = await runGate('check-i18n.mjs');
  assert.equal(gate.code, 0, `check:i18n 必须 exit 0：${gate.stdout}${gate.stderr}`);
  const summary = /check-i18n: OK \((\d+) keys in both dictionaries/.exec(gate.stdout);
  assert.ok(summary !== null, '门禁输出里带键数');
  assert.equal(Number(summary[1]), 273, `locale 恰好 273 键（实际 ${summary[1]}）`);

  // 口径自查：271 个扁平键 + meta 的两项 = 273（嵌套字典会让界面显示原始键名）。
  const [zh, en] = await Promise.all(['zh', 'en'].map(async (language) => (
    JSON.parse(await readFile(join(ROOT, 'locale', `${language}.json`), 'utf8'))
  )));
  const flat = (dictionary) => Object.keys(dictionary).filter((key) => key !== 'meta');
  assert.equal(flat(zh).length + Object.keys(zh.meta).length, 273, 'zh：271 扁平 + meta 两项');
  assert.deepEqual(flat(zh).sort(), flat(en).sort(), 'zh/en 键集一致');
  assert.deepEqual(
    flat(zh).filter((key) => key.startsWith('detail.')).sort(),
    ['detail.alreadyUpToDate', 'detail.alreadyUpToDateDetail', 'detail.checkAgain', 'detail.checkFailed', 'detail.checkOffline', 'detail.checkedAt', 'detail.checking', 'detail.collapse', 'detail.disableAction', 'detail.documentTitle', 'detail.enableAction', 'detail.error', 'detail.factCheckedAt', 'detail.factCodeSource', 'detail.factInstallPath', 'detail.factPackage', 'detail.factRegistry', 'detail.factRepo', 'detail.factSource', 'detail.factVersion', 'detail.latestTag', 'detail.loading', 'detail.moreActions', 'detail.moreNewVersions', 'detail.newVersionCount', 'detail.newVersionCountOne', 'detail.newerVersion', 'detail.noBody', 'detail.publishedAt', 'detail.retry', 'detail.sectionInfo', 'detail.sectionVersion', 'detail.sourceBuiltin', 'detail.sourceLocal', 'detail.sourceRemoved', 'detail.tabOverview', 'detail.tabsLabel', 'detail.truncated', 'detail.uninstall', 'detail.upToDate', 'detail.update', 'detail.updateClose', 'detail.updateDescription', 'detail.updateDoneDetail', 'detail.updateFailed', 'detail.updateFinish', 'detail.updateKeptDetail', 'detail.updateLost', 'detail.updateLostDetail', 'detail.updateNamespaceChanged', 'detail.updateOk', 'detail.updateRemoveFailed', 'detail.updateRestoredDetail', 'detail.updateRetry', 'detail.updateRolledBack', 'detail.updateRunning', 'detail.updateSource', 'detail.updateStepChecking', 'detail.updateStepInstalling', 'detail.updateStepRemoving', 'detail.updateStepRestoring', 'detail.updateTitle', 'detail.updateUnconfirmedDetail', 'detail.updateUnknown', 'detail.updating', 'detail.upgradeTo'],
    'detail.* 恰好 66 个键（版本卡页脚与四步更新文案入字典；v2.1.0 加 detail.sourceRemoved）',
  );

  // 内置区折块 + 插件页：五个键（列表块副行、区块标题、计数行、行内状态两态；复制命令已删）。
  assert.deepEqual(
    flat(zh).filter((key) => key.startsWith('plugin.')).sort(),
    ['plugin.countRunning', 'plugin.running', 'plugin.skills', 'plugin.stopped'],
    'plugin.* 恰好 4 个键（plugin.skillsCount 随旧列表块退场）',
  );

  // 136 → 142 的那 6 个键不是文案需求，是宿主渲染器的 chrome：`MarkdownText` 的代码块读
  // `labels.code.{copyLabel,copiedLabel,toolbarLabels.{codeLabel,wrapLabel,unwrapLabel}}`，
  // 脚注读 `labels.footnotes`——少一个就是在第一个代码围栏上抛错、整段回落成纯文本（U1 真机
  // 踩过）。键集与 `markdown.jsx` 的 `labelsOf()` 一一对应，改名必须两边一起改。
  assert.deepEqual(
    flat(zh).filter((key) => key.startsWith('markdown.')).sort(),
    [
      'markdown.codeCopied', 'markdown.codeCopy', 'markdown.codePlain', 'markdown.codeUnwrap',
      'markdown.codeWrap', 'markdown.footnotes',
    ],
    'markdown.* 恰好 6 个键：宿主 MarkdownText 的 labels（代码卡三处 + 换行两处 + 脚注一处）',
  );
  const markdownSource = await readFile(join(ROOT, 'src', 'client', 'shared', 'markdown.tsx'), 'utf8');
  const used = [...markdownSource.matchAll(/t\('(markdown\.[a-zA-Z]+)'\)/g)].map((match) => match[1]);
  assert.deepEqual(
    [...new Set(used)].sort(),
    flat(zh).filter((key) => key.startsWith('markdown.')).sort(),
    'labelsOf() 取的键与字典里的 markdown.* 键集逐字相同（不许多取、不许少取）',
  );
  const markdownShell = await readFile(join(ROOT, 'src', 'client', 'host-shell', 'discover-shell.tsx'), 'utf8');
  const labelsCall = /<MarkdownText[^>]*\/>/.exec(markdownShell);
  assert.ok(labelsCall !== null, 'discover-shell 里有一处 MarkdownText 调用');
  assert.match(labelsCall[0], /\slabels=\{/, 'MarkdownText 收到 labels（缺了就在第一个围栏上抛错）');
});

test('K115 契约不手写会腐化的 detail.* 键数（真源是 locale 字典与 check:i18n）', async () => {
  const files = await contractFiles();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /\d+ 个文案键/, `${file} 不手抄文案键数`);
    assert.doesNotMatch(text, /\d+ 个 `detail\.\*`/, `${file} 不手抄 detail.* 键数`);
  }
});

test('K115 check:docs:standards 认全部契约：头注齐全且 0 red', async () => {
  const files = await contractFiles();
  assert.equal(files.length, 6, '契约收敛到 6 份');
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const field of ['> 类型：', '> 读者：', '> 真源：', '> 更新触发：', '> 规模上限：']) {
      assert.ok(text.includes(field), `${file} 头注有 ${field}`);
    }
  }
  const gate = await runGate('check-docs-standards.mjs');
  assert.equal(gate.code, 0, `check:docs:standards 必须 exit 0：${gate.stdout}${gate.stderr}`);
  assert.match(gate.stdout, /docs-standards: 0 red/, '文档门禁 0 red');
});

test('K115 契约自洽：市场面九条路径、16 条注册与共用 guard 的说明一致', async () => {
  const text = await readFile(join(ROOT, 'docs', 'contracts', 'backend-api.md'), 'utf8');
  const intro = sectionOf(text, '市场路由表', '守卫与访问策略');
  assert.match(intro, /市场面九条与本地七条共用同一个 `guard\(\)`/, '市场路由表导语写市场面九条');
  assert.match(intro, /市场面九条路径注册为 16 条（15 exact \+ 1 prefix）/, '导语写明九条路径注册成 16 条（15 exact + 1 prefix）');
  assert.match(intro, /market\/sources 整条路径是一条 prefix 路由，GET 列表 \/ POST 添加 \/ PATCH 显隐 \/ DELETE 删除按方法分派/, '导语写明 market/sources 由一条 prefix 按方法分派');
});

/* ---------------------- K125 · 门禁同步（16 路径 / 273 键 / 36 码 / 295000） ---------------------- */

test('K125 门禁同步：16 条路径（16 条注册）、273 键、MARKET_STATUS 三十六个码、产物 ≤ 295000、文档门禁 0 red', async () => {
  const { ROUTES } = await import('../../lib/routes.js');
  assert.equal(Object.keys(ROUTES).length, 16, '十六条路径（本地面 7 + 市场面 9）');
  assert.deepEqual(
    Object.values(ROUTES).filter((path) => path.includes('/market/')).length,
    9,
    '市场面九条路径',
  );

  const i18n = await runGate('check-i18n.mjs');
  assert.equal(i18n.code, 0, `check:i18n 必须 exit 0：${i18n.stdout}${i18n.stderr}`);
  const keys = /check-i18n: OK \((\d+) keys in both dictionaries/.exec(i18n.stdout);
  assert.ok(keys !== null, '门禁输出里带键数');
  assert.equal(Number(keys[1]), 273, `locale 恰好 273 键（实际 ${keys[1]}）`);

  const { MARKET_STATUS } = await import('../../lib/market/errors.js');
  const codes = Object.keys(MARKET_STATUS);
  assert.equal(codes.length, 36, `MARKET_STATUS 有 36 个码（实际 ${codes.length}）`);
  for (const code of ['E_NOT_MARKET_INSTALLED', 'E_ALREADY_UP_TO_DATE', 'E_UPDATE_RESTORED', 'E_UPDATE_LOST', 'E_UPDATE_UNCONFIRMED', 'E_SKILL_NAME_MISMATCH']) {
    assert.ok(codes.includes(code), `MARKET_STATUS 有 ${code}`);
  }
  const routesDoc = await readFile(join(ROOT, 'docs', 'contracts', 'backend-api.md'), 'utf8');
  assert.match(routesDoc, /lib\/market\/errors\.js/, '市场错误码分组指向源码真源');
  assert.match(routesDoc, /MARKET_STATUS/, '市场错误码分组点名 MARKET_STATUS');

  const bundleTest = await readFile(join(ROOT, 'test', 'contracts', 'bundle-contract.test.mjs'), 'utf8');
  assert.match(bundleTest, /size < 295_000/, '体积门禁是 295000');
  const artifact = await readFile(join(ROOT, 'client.js'), 'utf8');
  const size = Buffer.byteLength(artifact);
  assert.equal(size < 295_000, true, `产物 ${size} B 在 295000 以内`);
  assert.equal(size > 40_000, true, `产物 ${size} B 不是空壳`);

  const docs = await runGate('check-docs-standards.mjs');
  assert.equal(docs.code, 0, `check:docs:standards 必须 exit 0：${docs.stdout}${docs.stderr}`);
  assert.match(docs.stdout, /docs-standards: 0 red/, '文档门禁 0 red（看板 G12 已并入）');
});
