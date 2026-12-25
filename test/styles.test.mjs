/**
 * `src/client/styles.js` — one class-name helper and one stylesheet string.
 *
 * Contract: AGENTS.md hard rule 4 (skc_ prefix, no `--dsw-*` declarations, no host
 * hashed class names) and docs/contracts/visual.md.
 *
 * Counting rules — the numbers below are pinned by the K136 / K148 cases, and a class or
 * a rule added anywhere else is invisible to them, so the number moves in the same round
 * as the thing it counts:
 *
 *   skc_ class names in the stylesheet   142
 *                                        （0.4 页头删掉 .skc_pageIntro / .skc_infoButton /
 *                                        .skc_status 三个旧类；`.skc_pluginIconImg` 仍在）
 *   per-hook rule counts                 .skc_addGroup 1 / .skc_addPrimary 5 /
 *                                        .skc_addMore 4 / .skc_detailDanger 4
 *                                        （0.2.3 起覆盖宿主 primitive 的规则一律双类
 *                                        `.skc_x.skc_x`，同一条规则里类名出现两次；
 *                                        类名总数不受影响）
 *   the four addMenu readings            K148: 320 / calc(100vw - 48px) / 72 /
 *                                        gap 2 / 12·18 with -webkit-line-clamp:2
 *
 * Pin a shorthand in full and fence it: `/margin: 0/` also matches `margin: 0 0 4px`, so
 * every component of a value is written out and the pattern ends in `(?!\d)`. A paired
 * type scale (`font-size` plus `line-height`) goes into one regex — split across two
 * assertions, a rule can drift by half a step and still satisfy both.
 *
 * `node --test` stops at the first failing `assert` inside a case, so a case with six
 * assertions proves one thing per run: fix one, run it again, read the next layer.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';

import {
  flattenDoubling,
  primitiveClassNames,
  ruleBlocks,
  specificityOf,
  subjectCompounds,
} from './helpers/skc-css.mjs';
import { ROOT } from './helpers/ssr.mjs';
import { cn, injectStyles } from '../src/client/styles.js';
// The stylesheet itself is not exported as text; it is asserted through the DOM hook
// and through the class names the components ask for, which is what the gate cares
// about.
import * as styles from '../src/client/styles.js';

test('cn 给每个名字加 skc_ 前缀，不泄漏宿主类名', () => {
  assert.equal(cn('page'), 'skc_page', '单个名字加前缀');
  assert.equal(cn('card', 'cardHead'), 'skc_card skc_cardHead', '多个名字逐个加前缀');
  assert.equal(cn(''), 'skc_', '空名字也会带前缀（不是宿主类名）');
});

test('styles.js 只导出 cn 与 injectStyles 两个口子', () => {
  assert.deepEqual(Object.keys(styles).sort(), ['cn', 'injectStyles'], '导出面就是这两个函数');
});

test('没有 DOM 时 injectStyles 静默返回（SSR 可渲染）', () => {
  assert.equal(typeof document, 'undefined', 'node 里没有 document');
  assert.equal(injectStyles(), undefined, 'injectStyles 在无 document 时不抛错');
});

test('有 DOM 时注入一个带 data-plugin-css 钩子的 style 标签，且不重复注入', () => {
  const appended = [];
  const created = [];
  globalThis.document = {
    querySelector: (selector) => created.find((tag) => selector.includes(tag.dataset.pluginCss)) ?? null,
    createElement: () => {
      const tag = { dataset: {}, textContent: '' };
      created.push(tag);
      return tag;
    },
    head: { appendChild: (tag) => appended.push(tag) },
  };
  try {
    injectStyles();
    injectStyles();
    assert.equal(appended.length, 1, '同一文档只注入一次样式表');
    assert.equal(appended[0].dataset.pluginCss, 'dsh-skill-panel/client.css', '样式钩子是插件自己的样式表 id');
    assert.ok(appended[0].textContent.includes('.skc_page'), '样式表里含有页面骨架规则');
  } finally {
    delete globalThis.document;
  }
});

test('样式表里没有同名 --dsw-* 变量声明，只用宿主令牌', () => {
  const css = capturedCss();
  assert.equal(/--dsw-[a-z-]+\s*:/.test(css), false, '没有声明任何 --dsw-* 变量');
  assert.ok(css.includes('var(--dsw-alias-label-primary)'), '页面颜色取自宿主令牌');
});

test('样式表只用 skc_ 前缀的类名，不出现宿主构建哈希类名', () => {
  const css = capturedCss();
  const classes = [...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]);
  const stray = classes.filter((name) => !name.startsWith('skc_'));
  assert.deepEqual(stray, [], '所有类选择器都以 skc_ 开头');
});

test('样式表覆盖设计里点名的每一个挂点类', () => {
  const css = capturedCss();
  for (const selector of [
    '.skc_page', '.skc_pageBody', '.skc_pageBar', '.skc_pageHead', '.skc_pageTitle',
    '.skc_group', '.skc_groupHead', '.skc_groupTitle', '.skc_cards', '.skc_card',
    '.skc_cardIcon', '.skc_cardTitle', '.skc_cardDesc', '.skc_cardEnd',
    '.skc_bundleToggle', '.skc_toggleProgress', '.skc_roTag',
    '.skc_skeletonBar', '.skc_skeletonFill', '.skc_empty', '.skc_failure',
    '.skc_toolbar', '.skc_reason', '.skc_footer', '.skc_addGroup', '.skc_addPrimary', '.skc_addMore',
  ]) {
    assert.ok(css.includes(`${selector}{`) || css.includes(`${selector} `) || css.includes(selector), `样式表里有 ${selector} 的规则`);
  }
});

test('A.5 图标：容器逐字回归宿主，内容层是 17/700 大写首字母', () => {
  const body = ruleBody(capturedCss(), '.skc_cardIcon');
  // 旧口径（至 2026-11-28）要求这里显式写 `box-sizing: border-box`，把外框压回 48；
  // 宿主 `.cardIcon` 的九条声明里**没有这一条**（默认 content-box），所以真机实测宿主是
  // 48 内容盒 + 两侧 `.5px` 边框 ⇒ 外框 50、卡片头行高 66。判据因此反过来：
  // 这一条出现即说明我们又自己压小了，与宿主不再逐字一致。
  assert.equal(
    /(?:^|;)\s*box-sizing\s*:/.test(body),
    false,
    '不写 box-sizing：宿主那九条声明里没有这一条，content-box（48 内容盒 + 外侧 .5px 边框）才是逐字回归',
  );
  assert.match(body, /(?:^|;)\s*width\s*:\s*48px/, '宽 48px（内容盒，渲染 50 / 49 按基线 DPR）');
  assert.match(body, /(?:^|;)\s*height\s*:\s*48px/, '高 48px（内容盒，渲染 50 / 49 按基线 DPR）');
  assert.match(
    body,
    /(?:^|;)\s*border\s*:\s*\.5px\s+solid\s+var\(--dsw-alias-border-l3\)/,
    '边框是宿主原样：.5px solid border-l3（头像不改变图标容器的边框）',
  );
  assert.match(
    body,
    /(?:^|;)\s*border-radius\s*:\s*var\(--dsw-radius-lg\)/,
    '圆角走宿主令牌 radius-lg（不硬编码 px，也不自造圆角）',
  );
  assert.equal(/border-radius\s*:\s*\d/.test(body), false, '圆角里没有硬编码的 px');
  assert.match(
    body,
    /(?:^|;)\s*background\s*:\s*var\(--skc-avatar-bg,\s*transparent\)/,
    '底色取行内变量 --skc-avatar-bg，带 transparent fallback（骨架复用同一个类）',
  );
  assert.match(
    body,
    /(?:^|;)\s*background-clip\s*:\s*padding-box/,
    'background-clip: padding-box —— 宿主的 .5px 边框是半透明的，不裁到 padding box 就会被粉彩底盖掉',
  );
  assert.match(
    body,
    /(?:^|;)\s*color\s*:\s*var\(--skc-avatar-ink,\s*var\(--dsw-alias-label-secondary\)\)/,
    '字母色取行内变量 --skc-avatar-ink，回落到宿主 secondary 色',
  );
  // R5：字号字重按站点 14/40 的比例投到 48px 盒（16.8 → 17）。容器那四条一个字节都没动，
  // 下面单独再把它们锁一遍，防止后人「顺手对齐圆角/尺寸」把宿主容器改坏。
  assert.match(body, /(?:^|;)\s*font-size\s*:\s*17px/, '字母 17px（站点 14/40 投到 48 的等比）');
  assert.match(body, /(?:^|;)\s*font-weight\s*:\s*700/, '字重 700');
  assert.equal(/font-size\s*:\s*(?:26|14)px/.test(body), false, '不是旧的 26px，也不是站点的 14px（盒子不同）');
  assert.equal(/font-family/.test(body), false, '不引入 Outfit 字体依赖，沿用系统字体栈');
  // 用户原话「除了圆角外，其他都对齐」——圆角 16px 与 48×48 的容器是本轮**不动**的部分。
  assert.match(body, /(?:^|;)\s*width\s*:\s*48px\s*;\s*height\s*:\s*48px/, '48×48 内容盒一字未动（外框由外侧 .5px 边框给：50 / 49）');
  assert.match(body, /(?:^|;)\s*border-radius\s*:\s*var\(--dsw-radius-lg\)/, '圆角仍是宿主 radius-lg（16px），没有跟着站点改成 8px');
  assert.match(body, /(?:^|;)\s*border\s*:\s*\.5px\s+solid\s+var\(--dsw-alias-border-l3\)/, '0.5px 描边仍在');
  assert.match(body, /(?:^|;)\s*background-clip\s*:\s*padding-box/, 'padding-box 裁切仍在（描边不被粉彩盖掉）');
  assert.match(body, /(?:^|;)\s*text-transform\s*:\s*uppercase/, '大写');
  assert.match(body, /(?:^|;)\s*line-height\s*:\s*1(?![\d.])/, '行高 1，字母在 48px 盒里垂直居中');
  assert.match(body, /(?:^|;)\s*display\s*:\s*inline-flex/, '盒模型是 inline-flex');
  assert.match(body, /(?:^|;)\s*justify-content\s*:\s*center/, '水平居中');
  assert.match(body, /(?:^|;)\s*align-items\s*:\s*center/, '垂直居中');
  assert.match(body, /(?:^|;)\s*flex\s*:\s*none/, '不参与伸缩');
});

test('A.5 详情图标给 48 内容盒走修饰类：.skc_cardIcon 也是 48（两处外框同为 50 / 49）', () => {
  // 2026-11-28 之前修饰类写的是 49：那是为了在 border-box 下把详情头凑成「48 外框 + 1」，
  // 宿主详情头真机读数是 content-box 48 内容盒 ⇒ 渲染 50。两边都改成内容盒 48 后，
  // 修饰类只剩「显式给宽高」这一件事，取值与基础类相同（不是 49 也不再靠 1px 补偿）。
  const base = ruleBody(capturedCss(), '.skc_cardIcon');
  assert.match(base, /(?:^|;)\s*width\s*:\s*48px/, '基础类 48 宽（内容盒，渲染 50 / 49 按基线 DPR）');
  assert.match(base, /(?:^|;)\s*height\s*:\s*48px/, '基础类 48 高（内容盒，渲染 50 / 49 按基线 DPR）');
  const detail = ruleBody(capturedCss(), '.skc_detailIcon');
  assert.match(detail, /(?:^|;)\s*width\s*:\s*48px(?!\d)/, '修饰类 48 宽（内容盒；旧的 49 已作废）');
  assert.match(detail, /(?:^|;)\s*height\s*:\s*48px(?!\d)/, '修饰类 48 高（内容盒；旧的 49 已作废）');
  assert.deepEqual(
    detail.split(';').map((part) => part.trim()).filter(Boolean),
    ['width: 48px', 'height: 48px'],
    '修饰类只有宽高两条：边框、圆角、裁切、居中全由 .skc_cardIcon 给，不复制第二套',
  );
});

test('A.5 插件页组件行按宿主刻度：padding 10 0 / 垂直居中 / 两段 + 发丝线', () => {
  const row = ruleBody(capturedCss(), '.skc_callRow');
  // 行高不写死，三档全由盒模型算出来（与宿主那一行的 74 逐项相等）：
  //   两行描述 74 = 10 + max(41 图标, 20 名称 + 2 + 32 描述) + 10 —— 撑起 74 的是文字块 54；
  //   一行描述的文字块只有 20 + 2 + 16 = 38，空描述只有 20，都矮于 41 图标，
  //   所以这两档都是 10 + 41 + 10 = 61（41 图标托底）。
  assert.match(row, /(?:^|;)\s*padding\s*:\s*10px 0(?!\d)/, '行高由 padding 10 撑起（74 = 10 + 54 + 10）');
  assert.equal(/(?:^|;)\s*height\s*:/.test(row), false, '行高不写死（内容 + 图标托底决定：两行 74 / 一行 61 / 空描述 61 三档）');
  assert.match(row, /(?:^|;)\s*align-items\s*:\s*center/, '垂直居中：图标中线与文字块中线同高（行内状态点已回退，顶对齐随之取消）');
  assert.equal(/(?:^|;)\s*align-items\s*:\s*flex-start/.test(row), false, '顶对齐那版已经不在');
  assert.match(row, /(?:^|;)\s*gap\s*:\s*12px/, '三段之间 gap 12');
  // 行间发丝线：只在第 2 行起（相邻兄弟选择器），最后一行之后天然没有。
  const sep = ruleBody(capturedCss(), '.skc_callRow + .skc_callRow');
  assert.match(sep, /border-top\s*:\s*\.5px\s+solid\s+var\(--dsw-alias-border-l2\)/, '相邻行之间 0.5px 发丝线（与事实表同族 l2）');
  // 三档行高按真实取值算一遍，算式就是刻度本身（改任何一项都会在这里露出来）：
  //   ｜两行描述｜ = 10 + max(41, 20 + 2 + 16×2) + 10 = 74
  //   ｜一行描述｜ = 10 + max(41, 20 + 2 + 16) + 10 = 61（38 矮于 41，图标托底）
  //   ｜空描述　｜ = 10 + max(41, 20) + 10        = 61（同样 41 托底）
  const px = (body, property) => Number(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`).exec(body)?.[1]);
  const pad = px(row, 'padding');
  const bodyGap = px(ruleBody(capturedCss(), '.skc_callBody'), 'gap');
  const nameLh = px(ruleBody(capturedCss(), '.skc_callName'), 'line-height');
  const descLh = px(ruleBody(capturedCss(), '.skc_callDesc'), 'line-height');
  const iconH = px(ruleBody(capturedCss(), '.skc_callIcon'), 'height');
  const rowHeightOf = (descLines) => pad * 2 + Math.max(iconH, nameLh + (descLines === 0 ? 0 : bodyGap + descLh * descLines));
  assert.equal(rowHeightOf(2), 74, `两行描述 74 = 10 + (${nameLh} 名称 + ${bodyGap} + ${descLh * 2} 描述) + 10`);
  assert.equal(rowHeightOf(1), 61, `一行描述 61：文字块 ${nameLh + bodyGap + descLh} 矮于 ${iconH} 图标，41 托底`);
  assert.equal(rowHeightOf(0), 61, `空描述 61：文字块只有 ${nameLh}，同样 41 图标托底`);
  // 行底那行等宽 kebab 已整条删除（.skc_callMeta 在样式表里零出场）。
  assert.equal(capturedCss().includes('.skc_callMeta'), false, '.skc_callMeta 已随行底 kebab 删除');
  // 行内状态：字 13/20 secondary、点 6×6 成功绿、停用时三级文字色（行是只读信息行，状态只在这里说）。
  const state = ruleBody(capturedCss(), '.skc_pluginState');
  assert.match(state, /font-size\s*:\s*13px/, '状态字 13px');
  assert.match(state, /line-height\s*:\s*20px/, '状态字行高 20px');
  assert.match(state, /color\s*:\s*var\(--dsw-alias-label-secondary\)/, '状态字二级文字色');
  assert.match(state, /align-items\s*:\s*center/, '点与字垂直居中');
  assert.match(state, /gap\s*:\s*6px/, '点与字 gap 6');
  const dot = ruleBody(capturedCss(), '.skc_pluginDot');
  assert.match(dot, /width\s*:\s*6px/, '点 6 宽');
  assert.match(dot, /height\s*:\s*6px/, '点 6 高');
  assert.match(dot, /background\s*:\s*var\(--dsw-alias-state-success-primary\)/, '运行中：成功绿');
  assert.match(ruleBody(capturedCss(), '.skc_pluginDotOff'), /background\s*:\s*var\(--dsw-alias-label-tertiary\)/, '已停用：三级文字色');
  // 复制入口与行底 kebab 都删了，命令行那套 flex 布局自然也没有了。
  assert.equal(capturedCss().includes('.skc_callCommand'), false, '.skc_callCommand 已随复制按钮删除');
  // 区块头：标题与计数基线对齐、gap 8（计数紧跟标题，不再贴右缘）。
  const head = ruleBody(capturedCss(), '.skc_sectionHead');
  assert.match(head, /align-items\s*:\s*baseline/, '标题与计数基线对齐');
  assert.match(head, /gap\s*:\s*8px/, '计数紧跟标题（gap 8）');
  assert.equal(/justify-content\s*:\s*space-between/.test(head), false, '不再左右分置');
  // 图标与名字/描述的刻度没变。
  const icon = ruleBody(capturedCss(), '.skc_callIcon');
  assert.match(icon, /width\s*:\s*41px/, '图标 41 宽');
  assert.match(icon, /border-radius\s*:\s*12px/, '图标圆角 12');
  const name = ruleBody(capturedCss(), '.skc_callName');
  assert.match(name, /font-size\s*:\s*13\.5px[^;]*;?/, '名字 13.5px');
  assert.match(name, /line-height\s*:\s*20px/, '名字行高 20px');
  const desc = ruleBody(capturedCss(), '.skc_callDesc');
  assert.match(desc, /font-size\s*:\s*11\.5px/, '描述 11.5px');
  assert.match(desc, /line-height\s*:\s*16px/, '描述行高 16px');
  assert.match(desc, /-webkit-line-clamp\s*:\s*2/, '描述两行裁切');
});

test('A.5 正文盒只有上下两条 .5px 发丝线：左右没有、无圆角（宿主 4% 黑 / 6% 白 的等价物）', () => {
  const body = ruleBody(capturedCss(), '.skc_detailBodyBox');
  const line = (side) => new RegExp(`border-${side}\\s*:\\s*\\.5px\\s+solid\\s+color-mix\\(in srgb, var\\(--dsw-alias-label-primary\\) 5%, transparent\\)`);
  assert.match(body, line('top'), '上有 .5px 发丝线（5% 混色，不是 12% 的 l3）');
  assert.match(body, line('bottom'), '下有 .5px 发丝线');
  assert.equal(/border-(left|right)\s*:/.test(body), false, '左右没有边（宿主也是 0）');
  assert.equal(/border\s*:/.test(body), false, '没有 border 简写把四条一起画上');
  assert.equal(/border-radius\s*:/.test(body), false, '没有圆角（宿主是 0）');
  assert.equal(/background(-color)?\s*:/.test(body), false, '背景保持透明（宿主也是透明）');
  assert.match(body, /max-height\s*:\s*60vh/, '盒高仍是 60vh');
  assert.match(body, /padding\s*:\s*12px 0/, '上下 padding 仍是 12px');
});

test('A.5/A.9 48px 是内容盒：外侧 .5px 边框 + padding-box 底色，三者缺一就变样', () => {
  // 旧口径（至 2026-11-28）写的是「48 是含边框的外框」，靠 `box-sizing: border-box` 把边框吃进盒里，
  // 于是绘画区只剩 47（DPR 2）/ 46（DPR 1）、外框比宿主小一圈。宿主 `.cardIcon` 是 content-box：
  // 48 是内容盒，`.5px` 边框画在盒外 ⇒ 外框 50（基线 DPR 1，边框取整成 1px）/ 49（基线 DPR 2，
  // 边框取整成 0.5px），绘画区恒 48。取整跟基线 DPR 走，口径见 `docs/contracts/market.md` 附录 F。
  const body = ruleBody(capturedCss(), '.skc_cardIcon');
  assert.equal(/(?:^|;)\s*box-sizing\s*:/.test(body), false, '不写 box-sizing ⇒ 48 是内容盒，边框画在盒外：外框 50（基线 DPR 1）/ 49（基线 DPR 2）');
  assert.match(body, /(?:^|;)\s*border\s*:\s*\.5px\s+solid\b/, '.5px 边框画在盒外（宿主原样，不是描边在外的 outline）');
  assert.match(body, /(?:^|;)\s*background-clip\s*:\s*padding-box/, '底色裁到 padding-box：绘画区 = 内容盒 48，半透明边框不被粉彩盖住');
  assert.equal(
    /(?:^|;)\s*border-(?:width|style|color|top|right|bottom|left)\s*:/.test(body),
    false,
    '没有 border-* 长写覆盖 border 简写（简写是唯一真源，否则 .5px / solid / 颜色可以被悄悄改掉）',
  );
  assert.equal(/outline\s*:/.test(body), false, '没有 outline：边框不是画在盒外的第二套几何');
});

test('A.5 容器逐字回归宿主：宿主那九条声明一条不少、一条没改值', () => {
  // The host rule (EX/dsh-client-ui-plugin-manager, .w6M7KW_cardIcon) has exactly these
  // nine declarations. Ours keeps all of them with the host's own values; the only
  // change is `color`, which becomes the fallback inside `--skc-avatar-ink`.
  const body = ruleBody(capturedCss(), '.skc_cardIcon');
  const host = {
    border: /(?:^|;)\s*border\s*:\s*\.5px\s+solid\s+var\(--dsw-alias-border-l3\)/,
    'border-radius': /(?:^|;)\s*border-radius\s*:\s*var\(--dsw-radius-lg\)/,
    width: /(?:^|;)\s*width\s*:\s*48px/,
    height: /(?:^|;)\s*height\s*:\s*48px/,
    color: /(?:^|;)\s*color\s*:\s*var\(--skc-avatar-ink,\s*var\(--dsw-alias-label-secondary\)\)/,
    flex: /(?:^|;)\s*flex\s*:\s*none/,
    'justify-content': /(?:^|;)\s*justify-content\s*:\s*center/,
    'align-items': /(?:^|;)\s*align-items\s*:\s*center/,
    display: /(?:^|;)\s*display\s*:\s*inline-flex/,
  };
  for (const [property, pattern] of Object.entries(host)) {
    assert.match(body, pattern, `宿主的 ${property} 声明还在、值没变`);
  }
  assert.equal((body.match(/(?:^|;)\s*color\s*:/g) ?? []).length, 1, 'color 只有一条（宿主值作 fallback，不是另起一条覆盖）');
});

test('A.5/A.6 样式表里没有调色板：唯一的颜色字面量是宿主原文的透明边框色', () => {
  const css = capturedCss();
  const literals = [...new Set([...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((match) => match[0].toLowerCase()))];
  assert.deepEqual(literals, ['#0000'], '12 组色板只在 src/client/avatar.js，样式表只有宿主那条 border-color:#0000');
  assert.equal(/#[0-9a-fA-F]{6}\b/.test(css), false, '样式表里没有任何六位 hex 色值');
  assert.equal(/rgb\(|hsl\(/.test(css), false, '也没有 rgb()/hsl() 颜色');
});

test('A.5 头像的两个颜色只由行内变量给，样式表不自己声明 --skc-avatar-*', () => {
  const css = capturedCss();
  assert.equal(/--skc-avatar-[a-z-]+\s*:/.test(css), false, '样式表只 var() 读取，赋值在 row.jsx 的行内 style');
  assert.equal(/--dsw-[a-z0-9-]+\s*:/.test(css), false, '也没有同名 --dsw-* 自造变量（宿主令牌由主题提供）');
  const body = ruleBody(css, '.skc_cardIcon');
  assert.equal(body.includes('--skc-avatar-'), true, '规则体确实用到行内变量');
});

test('A.6 骨架图标自带灰底：排在 .skc_cardIcon 与 .skc_skeletonFill 之后，且不读头像变量', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_skeletonIcon');
  assert.match(body, /(?:^|;)\s*background\s*:\s*var\(--dsw-alias-bg-skeleton\)/, '骨架图标自己的底色是灰的');
  assert.match(body, /(?:^|;)\s*background-clip\s*:\s*padding-box/, '灰底同样裁到 padding box（与头像同一条理由）');
  assert.match(body, /(?:^|;)\s*border-color\s*:\s*#0000/, '宿主原文的 border-color:#0000 仍在（透明度不靠改边框宽度实现）');
  assert.equal(body.includes('--skc-avatar-'), false, '骨架不读头像变量，加载态不会出现彩色块');
  const cardIcon = css.indexOf('.skc_cardIcon{');
  const skeletonFill = css.indexOf('.skc_skeletonFill{');
  const skeletonIcon = css.indexOf('.skc_skeletonIcon{');
  assert.ok(skeletonFill !== -1 && cardIcon !== -1, '两个来源规则都在');
  assert.ok(skeletonIcon > cardIcon, '.skc_skeletonIcon 排在 .skc_cardIcon 之后（同权重下后者胜出）');
  assert.ok(skeletonIcon > skeletonFill, '.skc_skeletonIcon 排在 .skc_skeletonFill 之后（顺序被改动也漏不出粉彩）');
});

test('样式表遵守 reduced-motion 与响应式断点', () => {
  const css = capturedCss();
  assert.ok(css.includes('prefers-reduced-motion'), '有 reduced-motion 分支');
  assert.ok(css.includes('width <= 767px'), '有窄屏断点（容器查询/媒体查询）');
});

test('K110 整行可点的三条刻度：relative 的容器 + inset:0 的点击层 + z-index:1 的动作位', () => {
  const css = capturedCss();
  const card = ruleBody(css, '.skc_card');
  assert.match(card, /position:\s*relative/, '.skc_card 是定位容器（否则 ::after 的 inset:0 没有参照）');
  assert.match(card, /margin:\s*0 -8px/, '「整行」是含负外距的那一层，行可点的范围与它一致');
  assert.match(card, /border-radius:\s*var\(--dsw-radius-xl\)/, '点击层的圆角与行一致');

  const open = ruleBody(css, '.skc_cardOpen');
  assert.match(open, /padding:\s*0/, '按钮原生内边距清零');
  assert.match(open, /border:\s*0/, '按钮原生边框清零');
  assert.match(open, /background:\s*0 0/, '按钮原生底色清零');
  assert.match(open, /cursor:\s*pointer/, '可点就有手型');
  assert.match(open, /text-overflow:\s*ellipsis/, '标题仍单行省略');
  assert.match(open, /white-space:\s*nowrap/, '标题不换行');

  const layer = ruleBody(css, '.skc_cardOpen::after');
  assert.match(layer, /position:\s*absolute/, '点击层是绝对定位');
  assert.match(layer, /inset:\s*0/, '点击层铺满整行（inset: 0）');
  assert.match(layer, /border-radius:\s*var\(--dsw-radius-xl\)/, '点击层的圆角与行一致');
  assert.match(layer, /content:\s*""/, '伪元素有内容才生成');

  const end = ruleBody(css, '.skc_cardEnd');
  assert.match(end, /z-index:\s*1/, '唯一动作位浮在点击层之上');
  assert.match(end, /position:\s*relative/, 'z-index 只对定位元素生效');
});

test('K110 行的 hover 只在真有悬停的设备上，:active 与 :focus-visible 都在', () => {
  const css = capturedCss();
  const hoverMedia = /@media \(hover: hover\)\{\s*\.skc_card:hover\{[^}]*\}\s*\}/.exec(css);
  assert.ok(hoverMedia !== null, 'hover 包在 @media (hover: hover) 里');
  assert.match(hoverMedia[0], /background:\s*var\(--dsw-alias-interactive-bg-hover\)/, 'hover 用的是宿主交互底色令牌');
  const outside = css.replace(hoverMedia[0], '');
  assert.equal(/\.skc_card:hover/.test(outside), false, '媒体查询之外没有第二处 .skc_card:hover');

  const active = ruleBody(css, '.skc_card:active');
  // 两个态是两个令牌，不是一个色的上下调：hover 用 hover、active 用 active（宿主也是这么分的，
  // 用户 2026-11-15 裁决跟改）。绑定写错方向就红——回退成 hover 令牌同样红。
  assert.match(active, /background:\s*var\(--dsw-alias-interactive-bg-active\)/, ':active 是触屏唯一可靠的按下证据，用宿主的 active 令牌（按下比悬停深一档）');

  assert.ok(css.includes('.skc_cardOpen:focus-visible{'), '键盘焦点先摘掉按钮原生描边');
  const ring = ruleBody(css, '.skc_cardOpen:focus-visible::after');
  assert.match(ring, /outline:\s*var\(--dsw-focus-ring-width\) solid/, '焦点环画在点击层上');
  assert.match(ring, /outline-offset:\s*2px/, '焦点环留 2px 偏移');
});

test('K110 hover / active 只跟着可点的东西走：开关位、只读标记、正文、事实表都没有底色', () => {
  const css = capturedCss();
  // 只列「不许有」的那一批：开关位与只读标记是整行点击层上面的动作位/静态标记，
  // 正文与事实表是详情页的内容，谁都不该有悬停或按下反馈（看着能点、点了没反应）。
  for (const inert of [
    '.skc_bundleToggle', '.skc_roTag', '.skc_detailBody', '.skc_callName', '.skc_marketFacts', '.skc_marketFiles',
    // 详情页的组件式行只有在插件页才可点（走 .skc_callRowOpen）；技能页那一行不可点，不许有反馈。
    '.skc_callRow',
  ]) {
    assert.equal(css.includes(`${inert}:hover`), false, `${inert} 没有 hover 底色`);
    assert.equal(css.includes(`${inert}:active`), false, `${inert} 没有按下底色`);
  }
  const actives = [...css.matchAll(/\.(skc_[\w-]+):active/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(actives)], ['skc_card'], ':active 只出现在列表行上（插件页的行已改成只读信息行，没有按下反馈）');
});

test('K110 插件页的行是只读信息行：没有 .skc_callRowOpen，也没有 hover / active 反馈', () => {
  const css = capturedCss();
  // 整族类名都不该存在（JSX 只挂基类 .skc_callRow），任何残留都意味着「看着能点」。
  assert.equal(css.includes('.skc_callRowOpen'), false, '.skc_callRowOpen 已随只读化删除');
  assert.equal(css.includes('.skc_callRow:hover'), false, '只读行没有 hover 底色');
  assert.equal(css.includes('.skc_callRow:active'), false, '只读行没有按下底色');
  const row = ruleBody(css, '.skc_callRow');
  assert.match(row, /position\s*:\s*relative/, '行仍是定位上下文');
  assert.equal(/background\s*:/.test(row), false, '基类自己不带底色');
});

test('K110 插件页副行两行裁切、技能页描述故意不裁', () => {
  const css = capturedCss();
  const clamp = ruleBody(css, '.skc_pluginDesc');
  assert.match(clamp, /display:\s*-webkit-box/, '副行靠 -webkit-box 才能裁');
  assert.match(clamp, /-webkit-line-clamp:\s*2\b/, '裁到两行');
  assert.match(clamp, /-webkit-box-orient:\s*vertical/, '纵向排列，缺这条裁切不生效');
  assert.match(clamp, /overflow:\s*hidden/, '溢出必须隐藏（只有 clamp 不配 overflow 会露出第三行）');
  const desc = ruleBody(css, '.skc_marketDetailDesc');
  assert.equal(/line-clamp/.test(desc), false, '技能页描述不裁：marketDetailDesc 上不许出现 line-clamp');
  assert.equal(/overflow:\s*hidden/.test(desc), false, 'marketDetailDesc 也不许 overflow:hidden');
});

test('K110 复制按钮类已整块删除：.skc_detailCopyInline 不存在', () => {
  const css = capturedCss();
  assert.equal(css.includes('.skc_detailCopyInline'), false, '.skc_detailCopyInline 已随 CopyName 组件删除');
  assert.ok(css.includes('.skc_progressAnnouncement'), '开关自己的播报位还留着（只是不再有复制那一份）');
});



test('K110 行尾座与两处文字兜底：.skc_cardEnd 58×28、标题可断行、事实表 dd 行高 22', () => {
  const css = capturedCss();
  const end = ruleBody(css, '.skc_cardEnd');
  assert.match(end, /min-width:\s*58px/, '行尾座最小宽 58');
  assert.match(end, /height:\s*28px/, '行尾座高 28（与技能页复制按钮同高）');
  assert.match(end, /justify-content:\s*flex-end/, '行尾靠右对齐');
  const title = ruleBody(css, '.skc_marketDetailTitle');
  assert.match(title, /min-width:\s*0/, '标题允许收缩');
  assert.match(title, /overflow-wrap:\s*anywhere/, '标题可在任意处断行（不加省略号）');
  assert.equal(/text-overflow|line-clamp/.test(title), false, '标题不裁切、不加省略号');
  assert.match(ruleBody(css, '.skc_marketFacts dd'), /line-height:\s*22px/, '事实表取值行高 22（芯片与纯文本同高）');
  // 行盒 22 = 芯片行高 18 + 上下 padding 各 2：改任一项都要同时改另外两项，否则两行又会差 1px。
  const chip = ruleBody(css, '.skc_marketFacts code');
  assert.match(chip, /line-height:\s*18px/, '芯片行高 18');
  assert.match(chip, /padding:\s*2px 6px/, '芯片上下 padding 2');
  assert.match(ruleBody(css, '.skc_marketFacts dd'), /line-height:\s*22px/, '18 + 2 + 2 = 22 才与纯文本行同高');
});

test('K110 滚动容器与 0.4 对齐：.skc_pageBody 不留 scrollbar-gutter，也不用 overflow-y: scroll', () => {
  const css = capturedCss();
  const body = ruleBody(css, '.skc_pageBody');
  // 0.4.0-alpha.1 的宿主 .pageBody 没有 scrollbar-gutter：旧版 0.3 的 stable 沟槽是冗余，移除后跟随宿主。
  assert.equal(/scrollbar-gutter\s*:/.test(body), false, '.skc_pageBody 不声明 scrollbar-gutter（0.4 宿主 .pageBody 无此声明）');
  assert.equal(css.includes('scrollbar-gutter'), false, '整张样式表不留 scrollbar-gutter: stable');
  assert.match(body, /position:\s*relative/, '滚动容器保留 position:relative（宿主同）');
  assert.match(body, /overflow:\s*hidden auto/, '仍由 overflow:hidden auto 承担两轴滚动（等价宿主 overflow-x:hidden / overflow-y:auto 的简写，不用常驻 scrollbar）');
  // 反向：不许用「常驻滚动条」的做法（观感更重，且会改掉右侧留白）。
  assert.equal(/overflow(-y)?:\s*[^;]*\bscroll\b/.test(css), false, '不得出现 overflow-y: scroll');
  assert.equal(css.includes('overflow-y: scroll'), false, '不得出现 overflow-y: scroll');
  // 页根与页头条保留 0.4.0-alpha.1 的实测结构值（容器查询、sticky、背景、底线）。
  const page = ruleBody(css, '.skc_page');
  assert.match(page, /container:\s*skc-page \/ size/, '.skc_page 建立尺寸容器（宿主 .page 的 container: plugin-page / size，名字按 skc 前缀改名）');
  const bar = ruleBody(css, '.skc_pageBar');
  assert.match(bar, /container:\s*plugin-page-bar \/ inline-size/, '页头条是 plugin-page-bar 查询容器');
  assert.match(bar, /position:\s*sticky; top:\s*0; z-index:\s*5/, '页头条 sticky top 0 / z-index 5');
  assert.match(bar, /background:\s*var\(--dsw-alias-bg-base\)/, '页头条是不透明 bg-base');
  assert.match(bar, /border-bottom:\s*\.5px solid var\(--dsw-alias-border-l3\)/, '页头条底线 .5px border-l3');
});

/**
 * The declaration body of one rule, by selector.
 * @param {string} css - the stylesheet text.
 * @param {string} selector - e.g. `.skc_cardIcon`.
 * @returns {string} the text between `{` and the first `}`.
 */
function ruleBody(css, selector) {
  const start = css.indexOf(`${selector}{`);
  assert.notEqual(start, -1, `样式表里有 ${selector} 的规则`);
  const end = css.indexOf('}', start);
  assert.notEqual(end, -1, `${selector} 的规则体闭合`);
  return css.slice(start + selector.length + 1, end);
}

/**
 * Capture the stylesheet text by letting `injectStyles` write into a fake document.
 * @returns {string} the CSS text.
 */
function capturedCss() {
  let captured = '';
  globalThis.document = {
    querySelector: () => null,
    createElement: () => ({
      dataset: {},
      set textContent(value) {
        captured = value;
      },
      get textContent() {
        return captured;
      },
    }),
    head: { appendChild: () => {} },
  };
  try {
    injectStyles();
  } finally {
    delete globalThis.document;
  }
  return captured;
}

test('A.9 插件位内容 36：`.skc_pluginIconImg` 只两条声明，且靠声明顺序压过 `.skc_marketIconImg` 的 100%', () => {
  const css = capturedCss();
  // 宿主 `PackageArtwork` 的图与 `PluginArtworkDefault` 都是 36，所以插件位那颗 48 的框里
  // 内容只能占 36（列表卡与详情头同值）；技能行 / 市场卡继续填满内容盒 —— 全局那五条不动，
  // 插件位只加一个覆盖类。
  const body = ruleBody(css, '.skc_pluginIconImg');
  assert.deepEqual(
    body.split(';').map((part) => part.trim()).filter(Boolean),
    ['width: 36px', 'height: 36px'],
    '只两条声明：宽高各 36（多一条就是有人顺手改了别的）',
  );
  assert.match(css, /\.skc_pluginIconImg\{[^}]*width: 36px(?!\d)/, '宽钉成 36px（`36` 不许跟数字，否则 36.5 也能过）');
  assert.match(css, /\.skc_pluginIconImg\{[^}]*height: 36px(?!\d)/, '高钉成 36px');
  // 覆盖靠同权重后声明：`.skc_pluginIconImg` 必须排在 `.skc_marketIconImg` 之后，否则两条
  // 同权重规则里先来的那条会被后者盖回 100%。
  const base = css.indexOf('.skc_marketIconImg{');
  const plugin = css.indexOf('.skc_pluginIconImg{');
  assert.notEqual(base, -1, '.skc_marketIconImg 规则仍在');
  assert.ok(plugin > base, `覆盖类排在基类之后（基类 ${base} / 插件位 ${plugin}）`);
  // 基类仍是「填满内容盒」，没有被顺手改成 36。
  const baseBody = ruleBody(css, '.skc_marketIconImg');
  assert.match(baseBody, /(?:^|;)\s*width\s*:\s*100%(?!\d)/, '.skc_marketIconImg 的宽仍是 100%');
  assert.match(baseBody, /(?:^|;)\s*height\s*:\s*100%(?!\d)/, '.skc_marketIconImg 的高仍是 100%');
  // 36 只加在图片上，容器几何不是这条类负责的。
  assert.equal(/\.skc_pluginIconImg\{[^}]*(?:border|padding|margin|position|background)/.test(css), false, '覆盖类不碰容器几何与底色');
});

test('A.9 插件位：两处同图同尺寸，框内 36', () => {
  const css = capturedCss();
  // 定稿口径：内置插件块与插件页头**同图同尺寸** —— 两张都是 `PluginArtworkDefault`、都 36；
  // 框各按各的座位（列表块用我们自己的 `.skc_cardIcon`，详情头用 `.skc_detailIcon`，两者都是
  // 48 内容盒 ⇒ 渲染 50 / 49），所以插件位只剩**一条**样式规则：把内容从 `.skc_marketIconImg`
  // 的 100% 收到 36。块本身不加类、不改宽高圆角，也没有行高补偿（50 + 8×2 天然是 66，
  // 基线 DPR 2 下 49 + 8×2 = 65）。

  // 1) 唯一那条插件位规则：只两条声明，36/36。
  assert.equal(/\.skc_pluginIconImg\{[^}]*width: 100%/.test(css), false, '内容不是 100% 填充（那是技能行与市场卡）');
  assert.match(css, /\.skc_pluginIconImg\{ width: 36px; height: 36px \}/, '插件位内容逐字是 `width: 36px; height: 36px`');
  assert.match(css, /\.skc_pluginIconImg\{[^}]*width: 36px(?!\d)/, '内容宽钉成 36px（`36` 不许跟数字）');
  assert.match(css, /\.skc_pluginIconImg\{[^}]*height: 36px(?!\d)/, '内容高钉成 36px');
  const body = ruleBody(css, '.skc_pluginIconImg');
  assert.deepEqual(
    body.split(';').map((part) => part.trim()).filter(Boolean),
    ['width: 36px', 'height: 36px'],
    '插件位只覆盖尺寸（圆角、描边、底色、flex 居中全由基类给）',
  );
  // 覆盖靠同权重后声明：必须排在 `.skc_marketIconImg` 之后。
  assert.ok(css.indexOf('.skc_pluginIconImg{') > css.indexOf('.skc_marketIconImg{'), '排在基类之后（否则 100% 会盖回 36）');
  assert.match(ruleBody(css, '.skc_marketIconImg'), /(?:^|;)\s*width\s*:\s*100%(?!\d)/, '技能行与市场卡仍是 100% 填满');

  // 2) 框是 `.skc_cardIcon` 的：48 / 48 / radius-lg，插件位没有自己的框规则。
  const icon = ruleBody(css, '.skc_cardIcon');
  assert.match(icon, /(?:^|;)\s*width\s*:\s*48px(?!\d)/, '列表块的框仍是 48 内容盒（渲染 50 / 49，与宿主同）');
  assert.match(icon, /(?:^|;)\s*height\s*:\s*48px(?!\d)/, '高仍是 48 内容盒（渲染 50 / 49）');
  assert.match(icon, /(?:^|;)\s*border-radius\s*:\s*var\(--dsw-radius-lg\)/, '圆角仍是 radius-lg 16');

  // 3) 防回潮：撤掉的四样一个都不许回来。
  assert.equal(css.includes('skc_pluginBlockIcon'), false, '没有 `.skc_pluginBlockIcon`（40/30 那一档已撤）');
  // 这条禁令管的是插件位：11px 行高补偿用的是 padding-block，已撤。0.3.0 起 `.skc_failureText`
  // 逐字转写宿主失败卡片，那里合法地有 `padding-block: 4px`，所以按规则体问，不问整张样式表。
  assert.equal(/padding-block/.test(ruleBody(css, '.skc_pluginIconImg')), false, '插件位那条规则没有 `padding-block`（11px 行高补偿已撤）');
  assert.equal(/padding-block/.test(icon), false, '框规则（.skc_cardIcon）也没有 `padding-block`');
  assert.equal(css.includes('data-skc-plugin'), false, '没有 `data-skc-plugin` 选择器（属性补偿已撤）');
  // `radius-md` 在别处仍有正当用法（按钮、warn 块、骨架动作），所以只钉「插件位那条规则不碰圆角」。
  assert.equal(/border-radius/.test(body), false, '插件位那条规则不碰圆角（圆角由 .skc_cardIcon 的 radius-lg 给）');
  assert.match(ruleBody(css, '.skc_cardHead'), /(?:^|;)\s*padding\s*:\s*8px(?!\d)/, '.skc_cardHead 仍是 padding: 8px（行高 66 = 50 + 8×2；基线 DPR 2 下 65 = 49 + 8×2）');
});

test('K136 类名总数与既有挂点的规则条数（U20 起；U22 添加菜单 +3；插件位 +1）', () => {
  const css = capturedCss();
  // 用两件事一起钉：几个挂点仍各有规则（名称没被改名/删掉），以及**类名总数**恰好是
  // 实测值 —— 多一个，就是有人顺手加了新类。
  // 注：不能要求「每个挂点只出现一次」：`.skc_addPrimary` 本来就有三条规则
  // （基础形状 / 圆角修正 / 页头内的修正），`skc_addMore` 两条，`skc_detailDanger` 三条
  // （基础 / `:disabled` / hover 红雾，全走双类）。
  const counts = (selector) => (css.match(new RegExp(`\\.${selector}(?![A-Za-z0-9_])`, 'g')) ?? []).length;
  const expected = { skc_addGroup: 1, skc_addPrimary: 5, skc_addMore: 4, skc_detailDanger: 6 };
  for (const [selector, want] of Object.entries(expected)) {
    assert.equal(counts(selector), want, `.${selector} 的出现次数是 ${want}（实际 ${counts(selector)}）`);
  }
  const classes = [...new Set([...css.matchAll(/\.(skc_[A-Za-z0-9_]+)/g)].map((match) => match[1]))];
  assert.equal(classes.length, 142, `skc_ 类名总数是 142（实际 ${classes.length}）：0.4.0-alpha.1 的 52px 单行页头删掉了 .skc_pageIntro / .skc_infoButton / .skc_status 三个旧类，其余既有挂点不变（.skc_addMenu / .skc_addMenuItem / .skc_addMenuDescription、.skc_pluginIconImg、.skc_statusTag、5 个 .skc_failure* 与 .skc_refreshCount 都在）`);
  // 弹窗与确认框用的是市场面那套（skc_marketDialog / skc_marketConfirmBody / skc_detailActions）：
  // 它们已经在表里，U20 只是复用。
  for (const reused of ['.skc_marketDialog', '.skc_marketConfirmBody', '.skc_detailActions']) {
    assert.ok(css.includes(reused), `${reused} 已有规则（复用它，不另造一套）`);
  }
});

test('K169 .skc_detailDanger 与宿主 danger 等价：两条声明、几何不重复、hover 红雾在 @media 内', () => {
  const css = capturedCss();
  const selector = '.skc_detailDanger.skc_detailDanger';
  const body = ruleBody(css, selector);

  // ① 恰好两条声明：环色（宿主 `--dsh-button-outline-color` 的 30% error）+ 红字。
  //    几何一条都不许写 —— 宿主的 danger 只有这两条，尺寸全部来自 primitive 的 `sm`。
  const declarations = body.split(';').map((part) => part.trim()).filter((part) => part !== '');
  assert.equal(declarations.length, 2, `规则体恰好两条声明（实际 ${declarations.length}：${declarations.join(' | ')}）`);
  assert.match(declarations[0], /^--dsh-button-outline-color:\s*color-mix\(in srgb, var\(--dsw-alias-state-error-primary\) 30%, transparent\)$/,
    '第一条是环色 knob，取值 30% error + transparent');
  assert.equal(declarations[1], 'color: var(--dsw-alias-state-error-primary)', '第二条是红字');
  assert.equal(/(^|[\s;])border(?!-radius)(-[a-z]+)?\s*:/.test(body), false, '没有 border 声明（环不是 border 画的，border-radius 不算）');
  for (const declaration of ['--dsh-hairline-width', 'height', 'padding', 'line-height', 'font-size', 'border-radius', 'gap']) {
    assert.equal(new RegExp(`(^|[\\s;])${declaration}\\s*:`).test(body), false,
      `不写 ${declaration}（几何交给 primitive 的 sm，重复声明一次就与它脱钩）`);
  }

  // ② 禁用态只降透明度，不换色、不改尺寸。
  const disabled = /\.skc_detailDanger\.skc_detailDanger:disabled\{([^}]*)\}/.exec(css);
  assert.ok(disabled !== null, '有 :disabled 规则（双类）');
  assert.match(disabled[1], /opacity:\s*\.4/, ':disabled 仍是 opacity .4');

  // ③ hover 红雾：只在真 hover 环境里生效，选择器逐字双类 + :hover:not(:disabled)，背景 8% error。
  const hover = /@media \(hover: hover\)\{\s*\.skc_detailDanger\.skc_detailDanger:hover:not\(:disabled\)\{\s*background:\s*color-mix\(in srgb, var\(--dsw-alias-state-error-primary\) 8%, transparent\)\s*\}\s*\}/.exec(css);
  assert.ok(hover !== null, 'hover 红雾在 @media (hover: hover) 内，且背景是 8% error');
  assert.equal((css.match(/:hover:not\(:disabled\)/g) ?? []).length, 1, '只有这一处 hover 规则（没有第二个漏在 @media 外）');

  // ④ 整个样式表仍然不声明任何 --dsw-*（宿主令牌只读不写）。
  assert.equal(/--dsw-[a-z0-9-]+\s*:/.test(css), false, '没有 --dsw-* 声明');

  // ⑤ 出现次数：三条规则（基础 / :disabled / hover）× 双类 = 6。
  assert.equal((css.match(/\.skc_detailDanger(?![A-Za-z0-9_])/g) ?? []).length, 6, '.skc_detailDanger 出现 6 次');
});

test('K148 添加菜单的四条宿主刻度（逐字取宿主「插件」页那个菜单）', () => {
  // 双类写法只提特异性：折叠回单类再读规则，别依赖 `.skc_addMenu{` 恰好是复合选择器的尾巴。
  const css = flattenDoubling(capturedCss());
  // 卡片宽：宿主 320，窄屏夹到视口减 48（两边各 24 的页边距）。
  assert.match(css, /\.skc_addMenu\{[^}]*width: 320px/, '菜单卡片宽 320px');
  assert.match(css, /\.skc_addMenu\{[^}]*max-width: calc\(100vw - 48px\)/, '窄屏时 max-width 是 calc(100vw - 48px)');
  // 行：高 72、border-box、图标与文字 gap 10、内边距 6px 12px（简写写全，别让 6px 单独过）。
  assert.match(css, /\.skc_addMenu \[role='menuitem'\]\{[^}]*height: 72px(?![0-9])/, '行高 72px');
  assert.match(css, /\.skc_addMenu \[role='menuitem'\]\{[^}]*box-sizing: border-box/, '行是 border-box（72 含内边距）');
  assert.match(css, /\.skc_addMenu \[role='menuitem'\]\{[^}]*gap: 10px(?![0-9])/, '图标与文字 gap 10px');
  assert.match(css, /\.skc_addMenu \[role='menuitem'\]\{[^}]*padding: 6px 12px(?![0-9])/, '行内边距 6px 12px（两个值都钉）');
  // 两项的标题 + 副行竖排 gap 2。
  assert.match(css, /\.skc_addMenuItem\{[^}]*flex-direction: column/, '标题与副行竖排');
  assert.match(css, /\.skc_addMenuItem\{[^}]*gap: 2px(?![0-9])/, '两块之间 gap 2px');
  // 副行：12/18 成对钉，两行截断（-webkit-line-clamp 与 -webkit-box-orient 一起才有效）。
  assert.match(css, /\.skc_addMenuDescription\{[^}]*font-size: 12px; line-height: 18px/, '副行字号与行高成对钉在 12/18');
  assert.match(css, /\.skc_addMenuDescription\{[^}]*-webkit-line-clamp: 2(?![0-9])/, '副行最多两行');
  assert.match(css, /\.skc_addMenuDescription\{[^}]*-webkit-box-orient: vertical/, '-webkit-box 方向是 vertical（否则没有截断）');
});

test('K154 传给 primitive 的 skc_ 类：碰上宿主的属性就必须双类（A.9 的可 grep 断言）', () => {
  // 0.2.3 起 primitives 的 CSS 由 renderer 在挂载时装进 <style>，可能落在我们的 <style> 之后：
  // 同特异性下宿主胜，声明静默丢失（1.1.4 的 ⓘ 就是 20px 盒被 10px×2 的 padding 吃空内容宽）。
  // 判据取 `visual.md` A.9 的那条：**给 primitive 的类**，只要规则里出现宿主也会声明的属性
  // （padding / height / width / border-radius / font-size / color / background），这条规则就
  // 不许停在 (0,1,0)——要么 `.skc_x.skc_x` 双类，要么靠祖先再带一个类。裸单类即红，唯一的口子
  // 是下面那张**带证据且会自动过期**的例外表（宿主的规则不在本仓库，`npm test` 也不许依赖宿主）。
  //
  // 类集合是**推导**来的（`className={cn('x')}` 出现在从 primitives 导入的标签上），不是手抄
  // 清单：手抄的清单会和代码一起腐化。推导为空时这里直接红，免得「一个类都没扫到」被读成全绿。
  const css = capturedCss();
  const classes = primitiveClassNames(join(ROOT, 'src', 'client'));
  assert.ok(classes.length >= 8, `扫到 ${classes.length} 个传给 primitive 的类（太少 ⇒ 推导坏了，不是合规）`);
  assert.ok(classes.includes('skc_pageTabList'), '推导里必须有带页签的宿主 primitive 类（SegmentedTabs 的根）');

  /** A.9 点名的七个属性，带连字符的派生（padding-right / background-color …）也算。 */
  const HOST_TOUCHED = /(?:^|;)\s*(?:padding|height|width|border-radius|font-size|color|background)(?:-[\w-]+)?\s*:/;
  const declarations = (body) => body.split(';').map((one) => one.trim()).filter((one) => one !== '');

  // 例外必须有证据：A.9 的判据是「这条声明会不会和宿主 primitive 撞同一属性」，撞了才必须双类；
  // 宿主的规则不在本仓库（`npm test` 不依赖宿主），所以「查过、确认不撞」这件事只能写成带日期
  // 的豁免，并且照 `check-docs` 的体例**自动过期**：谁把它改成双类，这条豁免立刻变红要求删除。
  // 0.4 的页签条覆写宿主 SegmentedTabs 的每一项属性，全部走双类，不再有豁免项。
  const HOST_NEUTRAL = new Map([]);
  for (const [name, reason] of HOST_NEUTRAL) {
    assert.ok(classes.includes(name), `${name} 不再传给 primitive ⇒ 删掉这条豁免（当初的理由：${reason}）`);
    assert.equal(new RegExp(`\\.${name}\\.${name}`).test(css), false,
      `${name} 已经双类化 ⇒ 删掉这条豁免（当初的理由：${reason}）`);
  }

  const violations = [];
  for (const { selector, body } of ruleBlocks(css)) {
    if (!HOST_TOUCHED.test(body)) continue;
    for (const member of selector.split(',')) {
      const one = member.trim();
      const compound = subjectCompounds(one)[0] ?? '';
      for (const name of classes) {
        if (HOST_NEUTRAL.has(name)) continue;
        if (new RegExp(`\\.${name}(?![\\w-])`).test(compound) === false) continue;
        const [ids, weight] = specificityOf(one);
        if (ids > 0 || weight >= 2) continue;
        const touched = declarations(body).filter((line) => HOST_TOUCHED.test(`;${line}`));
        violations.push({ className: name, selector: one, touched });
      }
    }
  }

  assert.deepEqual(violations, [],
    `单类规则碰了宿主也会声明的属性（改成 .skc_x.skc_x，取值不变）：\n${violations
      .map((one) => `  ${one.className} ← \`${one.selector}\` 设了 ${one.touched.join(' / ')}`)
      .join('\n')}`);
});

/* ------------------- K162 · 行内「可更新」标的样式（U27；硬约束 4 与 9） ------------------- */

test('K162 .skc_statusTag：四个读数逐字取宿主 statusTag，flex:none 是行高不变的唯一保证', () => {
  const css = capturedCss();
  // 双类写法：宿主 primitive 的读数在这里被重述，特异性必须提到 (0,2,0)，不许靠加载顺序取胜。
  const body = ruleBody(css, '.skc_statusTag.skc_statusTag');
  for (const declaration of ['flex: none', 'height: 18px', 'padding: 0 7px', 'font-size: 10px', 'line-height: 1']) {
    assert.ok(body.includes(declaration), `.skc_statusTag 写了 ${declaration}`);
  }
  // flex:none 是「行高恒 66 / 65」的唯一保证：.skc_titleRow 是 flex-wrap，默认 flex:0 1 auto
  // 会让标被标题挤窄、窄屏换行，行高从 66 / 65 变成 84 / 83。
  assert.match(body, /(?:^|;)\s*flex\s*:\s*none(?![a-z])/, 'flex: none 写成简写（不是 flex-shrink:0 之类的替身）');
  // 硬约束 9：标不是第二个可点区，也不许自己造层。
  assert.equal(/z-index/.test(body), false, '标不带 z-index');
  assert.equal(/position\s*:/.test(body), false, '标不带 position');
  assert.equal(/pointer-events/.test(body), false, '标不带 pointer-events');
  assert.equal(/cursor\s*:/.test(body), false, '标不画手型');
  // 反向：除那一条双类规则之外，这个类名不出现第二种选择器形态（否则「特异性不变、只靠
  // 顺序取胜」的口子又开了；注释里提到类名不算）。
  const withoutDoubled = css.replace(/\.skc_statusTag\.skc_statusTag\{/g, '');
  assert.equal(/\.skc_statusTag[^\s,{]/.test(withoutDoubled), false, '没有第二种选择器形态');
  assert.equal((css.match(/\.skc_statusTag\.skc_statusTag\{/g) ?? []).length, 1, '双类规则恰好一条');
});

/* ---------- A.7 失败卡片（0.3.0 形状）：卡体与正文的两条行为，别只靠人工审查 ---------- */

test('A.7 失败卡片：卡体 flex-start + gap 8 + padding 12/14，正文竖排', () => {
  const css = capturedCss();
  // 宿主 `.failure` 的卡体声明。`align-items` 这条尤其要有牙齿：改成 center 后眼睛几乎看不出来
  // （高度只差几像素），但卡片就不再是宿主那张——图标会掉到中间、重试按钮跟着漂。
  const box = ruleBody(css, '.skc_failure');
  assert.match(box, /(?:^|;)\s*display\s*:\s*flex(?![\w-])/, '.skc_failure 是 flex 容器');
  assert.match(box, /(?:^|;)\s*align-items\s*:\s*flex-start(?![\w-])/, '.skc_failure 顶部对齐（改 center 即返工）');
  assert.match(box, /(?:^|;)\s*gap\s*:\s*8px(?!\d)/, '.skc_failure 的图标与正文 gap 8');
  assert.match(box, /(?:^|;)\s*padding\s*:\s*12px\s+14px(?!\d)/, '.skc_failure 的 padding 逐字 12px 14px');
  assert.match(box, /(?:^|;)\s*box-sizing\s*:\s*border-box(?![\w-])/, '.skc_failure 带 border-box（宿主原文就有）');

  const body = ruleBody(css, '.skc_failureBody');
  assert.match(body, /(?:^|;)\s*flex-direction\s*:\s*column(?![\w-])/, '正文竖排：文案 / 失败行列表自上而下');
  assert.match(body, /(?:^|;)\s*min-width\s*:\s*0(?![\w.])/, '正文允许收缩（中文长句换行而不是撑破卡片）');
});

/* ---------------- A.3 窄窗（<600px 容器）：工具条只留 32px 纯图标按钮 ---------------- */

test('A.3 窄窗（<600px）：@container plugin-page-bar 隐藏 toolbarLabel（含刷新计数），按钮退成 32px 纯图标', () => {
  const css = capturedCss();
  const block = css.indexOf('@container plugin-page-bar (width < 600px)');
  assert.notEqual(block, -1, '容器名与阈值逐字是宿主的 plugin-page-bar + width < 600px');
  const inside = css.slice(block);
  assert.ok(inside.includes('.skc_toolbarLabel{ display: none }'), '窄窗隐藏按钮文字（刷新计数 span 同挂 toolbarLabel，一并隐藏）');
  assert.ok(inside.includes('.skc_pageHead .skc_addButton, .skc_pageHead .skc_addPrimary{'), '窄窗规则限定页头里的两枚文字按钮');
  assert.match(inside, /width:\s*32px; min-width:\s*32px; padding-inline:\s*0/, '两枚按钮退成 32px 纯图标（padding-inline 0）');
  assert.ok(inside.includes('.skc_toolbar{ flex-shrink: 0; max-width: 100% }'), '工具条在窄窗不收缩');
  assert.equal(/(?:^|\n)\.skc_toolbarLabel\{[^}]*display:\s*none/.test(css.slice(0, block)), false, '隐藏 toolbarLabel 只发生在容器查询内，不是全局');
  assert.equal(css.includes('@container skc-page-bar'), false, '旧容器名 skc-page-bar 已删除');
});

test('0.4 页头：52px sticky 单行、下划线页签、旧滚动停靠规则零残留', () => {
  const css = capturedCss();
  const bar = ruleBody(css, '.skc_pageBar');
  for (const declaration of ['position: sticky', 'top: 0', 'z-index: 5', 'background: var(--dsw-alias-bg-base)', 'border-bottom: .5px solid var(--dsw-alias-border-l3)', 'container: plugin-page-bar / inline-size']) {
    assert.ok(bar.includes(declaration), `页头条写了 ${declaration}`);
  }
  const head = ruleBody(css, '\n.skc_pageHead');
  for (const declaration of ['min-height: 52px', 'padding-block: 8px', 'display: grid', 'grid-template-columns: minmax(0, 1fr) auto', 'align-items: center', 'gap: 12px']) {
    assert.ok(head.includes(declaration), `页头行写了 ${declaration}`);
  }
  const title = ruleBody(css, '.skc_pageTitle');
  for (const declaration of ['min-height: 36px', 'height: 36px', 'font-size: 16px', 'font-weight: 500', 'line-height: 24px']) {
    assert.ok(title.includes(declaration), `标题写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_pageBarWithTabs .skc_pageHeading'), /clip-path:\s*inset\(50%\)/, '有页签时 h1 用 clip-path inset(50%) 视觉隐藏');
  const tabs = ruleBody(css, '.skc_pageTabList.skc_pageTabList');
  for (const declaration of ['height: 36px', 'gap: 22px', 'background: transparent', 'border-radius: 0']) {
    assert.ok(tabs.includes(declaration), `页签条写了 ${declaration}`);
  }
  assert.match(ruleBody(css, '.skc_pageTabList > span[aria-hidden=\'true\']'), /display:\s*none/, '宿主 SegmentedTabs 的滑块被隐藏');
  const tab = ruleBody(css, ".skc_pageTabList.skc_pageTabList [role='tab']");
  for (const declaration of ['height: 36px', 'min-width: 44px', 'font-size: 15px', 'font-weight: 400', 'color: var(--dsw-alias-label-tertiary)']) {
    assert.ok(tab.includes(declaration), `页签按钮写了 ${declaration}`);
  }
  assert.match(ruleBody(css, ".skc_pageTabList.skc_pageTabList [role='tab'][aria-selected='true']::after"), /height:\s*2px/, '选中态是 2px 下划线');
  assert.ok(css.includes('@media (width <= 767px)'), '窄屏媒体查询仍在');
  assert.ok(css.includes('@media (width <= 767px){\n.skc_pageHead{ gap: 12px }\n.skc_pageTabList.skc_pageTabList{ gap: 18px }'), '≤767 页签 gap 18');
  for (const gone of ['data-natural', 'data-measuring', 'data-compact', '--skc-header-', '--skc-part-', 'skc_pageIntro', 'skc_infoButton', '.skc_status{']) {
    assert.equal(css.includes(gone), false, `${gone} 旧滚动页头残留已清零`);
  }
});
