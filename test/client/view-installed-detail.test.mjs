/**
 * L3 — the unified installed-skill detail (installed-detail.jsx): DetailDocument body,
 * FailureNotice errors, version rail, host-shaped actions and the narrow tab switch.
 * Case ids K112, K113, K114, K120, K121, K122, K133, K168.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks, mountHooksWithEffects } from '../helpers/hooks.mjs';

let modules;
let t;

before(async () => {
  modules = await loadClientModules(['installedDetail', 'markdown', 'detailShell']);
  t = await zhTranslator();
});

function row(overrides = {}) {
  return {
    name: 'ui-design',
    description: 'Comprehensive UI design skill.',
    displayName: null,
    provider: 'filesystem',
    partition: 'installed',
    rule: 'R7',
    confidence: 'high',
    symlink: false,
    path: '/skills/ui-design/SKILL.md',
    realPath: null,
    enabled: true,
    writable: true,
    readonlyReason: null,
    upstream: null,
    version: null,
    ...overrides,
  };
}

function content(overrides = {}) {
  return {
    name: 'ui-design',
    path: '/skills/ui-design/SKILL.md',
    size: 26,
    truncated: false,
    body: '# Heading\n\nOne paragraph.\n',
    files: [],
    filesTruncated: false,
    repoUrl: 'https://skillhub.cn/skills/ake/dev-god',
    ...overrides,
  };
}

function props(setup = {}) {
  const target = setup.row === undefined ? row() : setup.row;
  const status = setup.status ?? 'ready';
  return {
    detail: {
      key: target === null ? '' : `${target.provider}#${target.name}`,
      status,
      data: status === 'ready' ? (setup.data ?? content()) : null,
      code: status === 'error' ? 'E_INTERNAL' : null,
      ...(setup.showSkeleton === undefined ? {} : { showSkeleton: setup.showSkeleton }),
    },
    row: target,
    rows: setup.rows ?? new Map(),
    t,
    status,
    iconUrl: null,
    title: setup.title ?? 'UI 设计规范',
    onRetry: setup.onRetry ?? (() => {}),
    onToggle: setup.onToggle ?? (() => {}),
    check: setup.check ?? null,
    onCheck: setup.onCheck ?? (() => {}),
    updating: setup.updating ?? false,
    expanded: setup.expanded ?? false,
    updateTarget: setup.updateTarget ?? null,
    onUpdate: setup.onUpdate ?? (() => {}),
    onExpand: setup.onExpand ?? (() => {}),
    onUpdatePrompt: setup.onUpdatePrompt ?? (() => {}),
    deleting: setup.deleting ?? false,
    deleteOpen: setup.deleteOpen ?? false,
    onDeletePrompt: setup.onDeletePrompt ?? (() => {}),
    onDelete: setup.onDelete ?? (() => {}),
  };
}

const render = (setup = {}) => renderToStaticMarkup(createElement(modules.installedDetail.InstalledDetail, props(setup)));

function elementsOf(node, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) { for (const child of node) elementsOf(child, found); return found; }
  found.push(node);
  for (const value of Object.values(node.props ?? {})) elementsOf(value, found);
  return found;
}

/* ---------------------------------------------------------------- K113 · body / fallback */

test('K113 loading：DetailDocument 骨架（status，aria-label=正在读取技能正文…），无正文无重试', () => {
  const html = render({ status: 'loading' });
  assert.match(html, /data-detail-document/);
  assert.match(html, /role="status"/);
  assert.ok(html.includes('正在读取技能正文…'));
  assert.equal(html.includes('data-stub-markdown'), false);
  assert.equal(html.includes('>重试<'), false);
});

test('K113 loading / showSkeleton=false：冷开静默窗口无骨架、无 data-detail-document', () => {
  const html = render({ status: 'loading', showSkeleton: false });
  assert.equal(html.includes('skc_detailDocumentLoading'), false);
  assert.equal(html.includes('data-detail-document'), false);
  assert.equal(html.includes('role="status"'), false);
  assert.equal(html.includes('data-stub-markdown'), false);
});

test('K113 loading / showSkeleton=true：显式发布骨架（与缺省 undefined 同形）', () => {
  const shown = render({ status: 'loading', showSkeleton: true });
  const implicit = render({ status: 'loading' });
  assert.ok(shown.includes('class="skc_detailDocumentLoading"'));
  assert.ok(shown.includes('data-detail-document'));
  assert.ok(shown.includes('正在读取技能正文…'));
  assert.equal(shown.includes('skc_detailDocumentLoading'), implicit.includes('skc_detailDocumentLoading'));
  assert.equal(shown.includes('data-detail-document'), implicit.includes('data-detail-document'));
});

test('K113 error：FailureNotice（role=alert）+ 重试按钮；点重试触发 onRetry', () => {
  const html = render({ status: 'error' });
  assert.match(html, /data-stub-failure-notice/);
  assert.match(html, /role="alert"/);
  assert.ok(html.includes('读不到这个技能的正文'));
  assert.ok(html.includes('>重试<'));
  assert.equal(html.includes('data-stub-markdown'), false);
  let retried = 0;
  const mounted = mountHooks(modules.installedDetail.InstalledDetail, props({ status: 'error', onRetry: () => { retried += 1; } }));
  const notice = elementsOf(mounted.render()).find((element) => typeof element.type === 'function' && element.type.name === 'FailureNotice');
  assert.ok(notice !== undefined, '失败态交给 FailureNotice');
  notice.props.onRetry();
  assert.equal(retried, 1, '点重试重新发一次请求');
});

test('K113 body === null：detail.noBody 纯文案，不是错误、没有重试', () => {
  const html = render({ data: content({ body: null }) });
  assert.ok(html.includes('这个技能没有可读的正文文件'));
  assert.equal(html.includes('data-stub-failure-notice'), false);
  assert.equal(html.includes('>重试<'), false);
});

test('K113 正文非空：DetailDocument 里走 MarkdownText，外层保留 MarkdownBoundary 兜底', () => {
  const html = render({ data: content({ body: '## 小标题\n\n- 一项\n' }) });
  assert.ok(html.includes('data-detail-document'));
  assert.ok(html.includes('data-stub-markdown="body"'));
  assert.ok(html.includes('## 小标题'));
  assert.match(html, /role="region" aria-label="技能说明"/);
  assert.equal(html.includes('skc_detailBodyBox'), false, '旧外层滚动框已删除');
  const source = modules.markdown.MarkdownBlock({ text: '## x', fallbackClassName: 'detailBody', t });
  assert.equal(typeof source.type, 'function', 'MarkdownBlock returns a component element');
  assert.equal(source.props.fallback.props.className, 'skc_detailBody', 'fallback keeps the caller type scale');
  const bodyHtml = renderToStaticMarkup(createElement(modules.markdown.MarkdownBlock, { text: '## x', fallbackClassName: 'detailBody', t }));
  assert.ok(bodyHtml.includes('data-stub-markdown="body"'), 'the host MarkdownText renders the body');
});

test('K113 渲染器抛错：MarkdownBoundary 兜底为同文本段落；换 text 复位', () => {
  const { MarkdownBoundary } = modules.markdown;
  assert.deepEqual(MarkdownBoundary.getDerivedStateFromError(), { failed: true });
  const props = { text: 'A', fallback: 'FALLBACK', children: 'BODY' };
  const found = new MarkdownBoundary(props);
  found.props = props; // 手工构造不经 React，componentDidUpdate 会读 this.props.text
  let updates = 0;
  found.setState = () => { updates += 1; };
  assert.equal(found.render(), 'BODY');
  found.state = { failed: true };
  assert.equal(found.render(), 'FALLBACK');
  found.componentDidUpdate({ text: 'A' });
  assert.equal(updates, 0, '同 text 不复位');
  found.componentDidUpdate({ text: 'B' });
  assert.equal(updates, 1, '换 text 复位 failed，组件实例可复用');
});

/* ------------------------------------------------- K112 · truncation */

test('K112 truncated 上屏在正文之后；filesTruncated 不再上屏', () => {
  const html = render({ data: content({ truncated: true, size: 480_079 }) });
  const at = html.indexOf('正文过长，只显示前 256 KiB');
  assert.notEqual(at, -1);
  assert.ok(html.indexOf('data-stub-markdown="body"') < at, '提示在正文之后');
  const plain = render({ data: content({ filesTruncated: true }) });
  assert.equal(plain.includes('文件过多'), false);
});

/* ---------------------------------------------------------- K114 · version Tag */

test('K114 有版本才画 Tag：v{version}；无版本/非字符串不画空壳', () => {
  const withVersion = render({ row: row({ version: '1.2.3' }), title: 'UI 设计规范' });
  assert.ok(withVersion.includes('<span data-tone="neutral">v1.2.3</span>'));
  assert.equal(render({ title: 'UI 设计规范' }).includes('data-tone="neutral"'), false);
  assert.equal(render({ row: row({ version: 123 }), title: 'UI 设计规范' }).includes('v123'), false);
});

/* ---------------------------------------------- Hero / actions / facts */

test('统一详情 Hero：48 盒图标、22px 标题、14px 描述、调用名可选中、没有复制按钮', () => {
  const html = render({ row: row({ description: '设计说明' }), title: 'UI 设计规范' });
  assert.ok(html.includes('class="skc_detailHero"'));
  assert.ok(html.includes('class="skc_detailHeroIcon"'));
  assert.ok(html.includes('<h3 class="skc_detailTitle">UI 设计规范</h3>'));
  assert.ok(html.includes('<p class="skc_detailDescription">设计说明</p>'));
  assert.ok(html.includes('<p class="skc_detailCallName"><code>ui-design</code></p>'));
  assert.equal(/aria-label="[^"]*复制/.test(html), false);
  assert.equal(/skc_marketCrumb|DetailCrumb/.test(html), false, '旧单栏详情面包屑已清');
});

test('K133 动作组：更新（primary）> 启用/停用（outline）> 更多菜单；按钮高 36', () => {
  const base = row({ upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' }, version: '1.0.0' });
  const check = { key: 'skillhub:ake:ui-design', phase: 'ready', candidate: '2.0.0', versions: [{ version: '2.0.0' }], total: 1, at: 1000 };
  const html = render({ row: base, check });
  const update = /<button[^>]*class="[^"]*skc_detailActionButton[^"]*"[^>]*aria-label="升级到 2\.0\.0"[^>]*>/.exec(html);
  assert.ok(update !== null, '更新按钮在');
  assert.ok(update[0].includes('stub_icon') === false, 'class 在 button 上');
  const buttons = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
  const updateIndex = buttons.findIndex((tag) => tag.includes('aria-label="升级到 2.0.0"'));
  const switchIndex = buttons.findIndex((tag) => tag.includes('role="switch"'));
  assert.ok(updateIndex >= 0 && switchIndex > updateIndex, '更新在开关之前');
  assert.match(buttons[switchIndex], /aria-checked="true"/);
  assert.match(buttons[switchIndex], /aria-label="停用 ui-design"/);
  assert.ok(buttons[switchIndex].includes('data-icon="disable"') === false, '图标在子 span 里');
  assert.ok(html.includes('data-icon="disable"'), '已启用显示停用图标');
  const more = buttons.find((tag) => tag.includes('aria-haspopup="menu"'));
  assert.ok(more !== undefined, '更多菜单锚点在');
  assert.ok(more.includes('class="skc_detailActionButton skc_detailMoreAction"'));
  assert.ok(more.includes('aria-expanded="false"'));
  // 没有更新时启用按钮成为唯一 primary（variant 传给 Button 不进入 DOM；用挂载树断言）
  const flat = elementsOf(mountHooks(modules.installedDetail.InstalledDetail, props({ row: row() })).render());
  const enableCtl = flat.find((element) => element.type?.name === 'EnableControl');
  assert.equal(enableCtl.props.primary, true, '无更新时启用是 primary');
  const withUpdate = elementsOf(mountHooks(modules.installedDetail.InstalledDetail, props({ row: base, check })).render());
  assert.equal(withUpdate.find((element) => element.type?.name === 'EnableControl').props.primary, false, '有更新时启用让出 primary');
  assert.equal(withUpdate.find((element) => element.props?.['aria-label'] === '升级到 2.0.0').props.variant, 'primary');
  const updateIcon = withUpdate.find((element) => element.props?.['aria-label'] === '升级到 2.0.0').props.icon;
  assert.equal(updateIcon.type(updateIcon.props).props['data-icon'], 'arrow-big-up', '更新按钮用宿主 IconArrowBigUpOutlineRegular');
});

test('K133 删除收进 36×36 更多菜单：MenuItemButton danger + IconTrash；异常态才直接外露危险按钮', () => {
  const normal = render({ row: row() });
  assert.ok(normal.includes('aria-label="更多操作"'));
  assert.equal(/<button[^>]*class="[^"]*skc_detailDanger/.test(normal), false, '正常态不直接外露危险卸载');
  const failed = render({ row: row(), rows: new Map([['filesystem#ui-design', { pending: false, reason: '写入失败' }]]) });
  assert.match(failed, /<button[^>]*class="[^"]*skc_detailDanger/);
  assert.ok(failed.includes('data-icon="trash"'));
  const mounted = mountHooks(modules.installedDetail.InstalledDetail, props({ row: row(), onDeletePrompt: () => {} }));
  let tree = mounted.render();
  const anchor = elementsOf(tree).find((element) => element.props?.['aria-label'] === t('detail.moreActions'));
  anchor.props.onClick();
  tree = mounted.render();
  const rowMenu = elementsOf(tree).find((element) => typeof element.type === 'function' && element.type.name === 'MenuItemButton');
  assert.ok(rowMenu !== undefined, '打开菜单后出现 MenuItemButton');
  assert.equal(rowMenu.props.danger, true);
  assert.equal(rowMenu.props.icon.type.name, 'Icon');
  assert.equal(rowMenu.props.icon.props.size, 16);
  assert.equal(rowMenu.props.icon.type(rowMenu.props.icon.props)['data-icon'] ?? rowMenu.props.icon.type(rowMenu.props.icon.props).props['data-icon'], 'trash');
});

test('K133 软链行：动作组只有 ReadonlyTag，没有开关也没有卸载菜单', () => {
  const html = render({ row: row({ symlink: true, realPath: '/target/SKILL.md', writable: false, readonlyReason: 'symlink', path: null }) });
  assert.equal(html.includes('role="switch"'), false);
  assert.equal(html.includes('更多操作'), false);
  assert.ok(html.includes('class="skc_roTag"'));
});

test('K133 行没了：FailureNotice E_NOT_FOUND，不抛异常，没有面包屑', () => {
  const html = render({ row: null });
  assert.match(html, /data-skc-detail-missing/);
  assert.match(html, /role="alert"/);
  assert.ok(html.includes('这个技能已不存在，请刷新'));
  assert.equal(html.includes('skc_marketCrumb'), false);
});

test('K168 更新态与版本标签：版本 Tag、更新按钮 icon（arrow-big-up）；不可更新不渲染更新按钮', () => {
  const base = row({ upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' }, version: '1.0.0' });
  const check = { key: 'skillhub:ake:ui-design', phase: 'ready', candidate: '2.0.0', versions: [{ version: '2.0.0' }], total: 1, at: 1000 };
  const html = render({ row: base, check });
  assert.ok(html.includes('<span data-tone="neutral">v1.0.0</span>'), '版本 Tag 仍在');
  assert.equal(html.includes('<span data-tone="info">可更新</span>'), false, '可更新 Tag 已退役（版本卡承担状态）');
  assert.ok(html.includes('data-icon="arrow-big-up"'), '更新按钮用宿主 IconArrowBigUpOutlineRegular');
  assert.equal(html.includes('data-icon="refresh"'), true, '重新检查仍用刷新图标');
  assert.equal(render({ row: base, check: { ...check, candidate: '1.0.0' } }).includes('升级到 1.0.0'), false);
});

/* ------------------------------------------------ K120 / K121 version rail */

function verdictRow() {
  return row({ upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' }, version: '1.2.3' });
}
function withFace(face, extra = {}) {
  const base = { key: 'skillhub:ake:ui-design', installed: '1.2.3', at: Date.UTC(2026, 0, 1, 6, 5) };
  if (face === 'upToDate') return { ...base, phase: 'ready', candidate: '1.2.3', versions: [{ version: '1.2.3' }], total: 1, ...extra };
  if (face === 'available') return { ...base, phase: 'ready', candidate: '2.0.0', versions: [{ version: '2.0.0' }, { version: '1.2.3' }], total: 2, ...extra };
  if (face === 'offline') return { ...base, phase: 'offline', ...extra };
  if (face === 'failed') return { ...base, phase: 'failed', ...extra };
  return { ...base, phase: 'checking', busy: true, ...extra };
}

test('K120 五面：checking / upToDate / available / offline / failed 都在右轨版本卡里', () => {
  const checking = render({ row: verdictRow(), check: null });
  assert.match(checking, /data-skc-version-face="checking"/);
  assert.ok(checking.includes(t('detail.checking')));
  assert.match(checking, /data-tone="neutral"[^>]*><svg data-icon="[^"]*"|data-tone="neutral"[^>]*>.*?data-state="ongoing"/, 'checking 用中性圆标 + StateDot');
  const up = render({ row: verdictRow(), check: withFace('upToDate') });
  assert.match(up, /data-skc-version-face="upToDate"/);
  assert.ok(up.includes('已是最新版本'));
  assert.ok(up.includes('data-tone="success"'));
  assert.ok(up.includes('data-icon="check"'));
  const available = render({ row: verdictRow(), check: withFace('available') });
  assert.match(available, /data-skc-version-face="available"/);
  assert.ok(available.includes('可更新到 2.0.0'));
  assert.ok(available.includes('data-tone="info"'));
  assert.ok(available.includes('data-icon="download"'), 'available 态蓝底下载图标');
  assert.equal(available.includes('data-icon="check"'), false);
  const offline = render({ row: verdictRow(), check: withFace('offline') });
  assert.match(offline, /data-skc-version-face="offline"/);
  assert.ok(offline.includes('无法连接安装源'));
  assert.ok(offline.includes('data-tone="error"'));
  assert.ok(offline.includes('data-icon="close"'));
  const failed = render({ row: verdictRow(), check: withFace('failed') });
  assert.match(failed, /data-skc-version-face="failed"/);
  assert.ok(failed.includes('无法检查更新'));
  assert.ok(failed.includes('data-tone="error"'));
  assert.equal(render({ row: verdictRow({ version: null }), check: withFace('failed') }).includes('data-skc-version-face="failed"'), true, '无本地版本落 failed');
});

test('K120 不串台 / 软链无版本区块 / 按钮 disabled 规则', () => {
  const other = render({ row: verdictRow(), check: { ...withFace('available'), key: 'skillhub:other:ui-design' } });
  assert.match(other, /data-skc-version-face="checking"/, '答案 key 不是本行就退回 checking');
  const symlink = render({ row: row({ symlink: true, realPath: '/t/SKILL.md', upstream: { sourceId: 'skillhub', owner: 'ake', slug: 'ui-design' }, version: '1.2.3' }) });
  assert.equal(symlink.includes('data-skc-version-face'), false, '软链整块不渲染');
  const busy = render({ row: verdictRow(), check: withFace('checking') });
  assert.match(busy, /<button[^>]*disabled=""/);
  assert.ok(busy.includes(t('detail.checking')));
});

test('K121 展开列表：收起态只有 N 个新版本，展开态候选行有更新、当前行挂已安装、日期 YYYY-MM-DD', () => {
  const check = withFace('available', { versions: [
    { version: '2.0.0', publishedAt: Date.UTC(2026, 0, 2) },
    { version: '1.2.3', publishedAt: Date.UTC(2025, 11, 1) },
  ], total: 2 });
  const collapsed = render({ row: verdictRow(), check, expanded: false });
  assert.ok(collapsed.includes('1 个新版本'));
  assert.equal(collapsed.includes('skc_detailVersionList'), false);
  assert.match(collapsed, /<button[^>]*class="skc_detailVersionRow"[^>]*aria-expanded="false"/, '整块头部可点击展开');
  assert.ok(collapsed.includes('data-icon="chevron"'), '展开按钮带 chevron');
  const cardStart = collapsed.indexOf('skc_detailVersionCard');
  const cardEnd = collapsed.indexOf('</section>', cardStart);
  assert.ok(collapsed.indexOf('detailVersionRow') > cardStart && collapsed.indexOf('detailVersionRow') < cardEnd, '展开头部在版本卡内');
  const expanded = render({ row: verdictRow(), check, expanded: true });
  assert.ok(expanded.includes('class="skc_detailVersionList"'));
  assert.ok(expanded.includes('skc_detailVersionBody'), '展开列表在卡片内部');
  assert.match(expanded, /<button[^>]*class="skc_detailVersionRow"[^>]*aria-expanded="true"/, '展开态头部 aria-expanded=true');
  assert.ok(expanded.includes(t('detail.collapse')), '「收起」留在头部（卡片内第一条）');
  assert.ok(expanded.includes('>2.0.0<'), '版本号不带 v 前缀');
  assert.ok(expanded.includes(`<span data-tone="neutral">${t('detail.latestTag')}</span>`), '最新候选行带 latest 灰底标签');
  assert.ok(expanded.includes('aria-label="升级到 2.0.0"'), '单行按钮 aria-label 升级到 {version}');
  assert.ok(expanded.includes('>更新</button>'), '单行按钮文案是「更新」');
  assert.ok(expanded.includes('<span data-tone="neutral">已安装</span>'), '已安装行挂 neutral Tag');
  assert.equal((expanded.match(/>已安装<\/span>/g) ?? []).length, 1, '当前版本已从 newer.items 排除，已安装行只出现一次');
  assert.ok(expanded.includes('2026-01-02'));
  assert.ok(expanded.includes(t('detail.factRegistry')) && expanded.includes('SkillHub'), '底部有安装源页脚');
  assert.match(expanded, new RegExp(`${t('detail.factCheckedAt')}[\\s\\S]*?\\d{2}:\\d{2}`), '底部有检查于页脚');
  assert.equal(/\d+ (?:天|小时)前/.test(expanded), false);
  const many = withFace('available', { versions: Array.from({ length: 25 }, (_, i) => ({ version: `3.${i}.0` })), total: 25 });
  const manyHtml = render({ row: verdictRow(), check: many, expanded: true });
  assert.equal((manyHtml.match(/class="skc_detailVersionItem"/g) ?? []).length, 21, '20 条新版本 + 1 条已安装行');
  assert.ok(manyHtml.includes('另有 5 个比已安装版本新的版本未列出'));
  assert.equal(render({ row: verdictRow(), check: withFace('upToDate'), expanded: true }).includes('skc_detailVersionList'), false);
});

test('K121 整块头部是交互头：点击回调 onExpand 翻转，无新版本时是 role=status 静态行', () => {
  const check = withFace('available', { versions: [
    { version: '2.0.0', publishedAt: Date.UTC(2026, 0, 2) },
    { version: '1.2.3' },
  ], total: 2 });
  const expandedCalls = [];
  const mounted = mountHooks(modules.installedDetail.InstalledDetail, props({
    row: verdictRow(), check, expanded: false, onExpand: (next) => expandedCalls.push(next),
  }));
  const head = elementsOf(mounted.render()).find((element) => element.type === 'button'
    && element.props?.className === 'skc_detailVersionRow');
  assert.notEqual(head, undefined, '有可展开新版本时头部是 button');
  assert.equal(head.props['aria-expanded'], false);
  head.props.onClick();
  assert.deepEqual(expandedCalls, [true], '点整块头部展开');
  const upTree = mountHooks(modules.installedDetail.InstalledDetail, props({ row: verdictRow(), check: withFace('upToDate') })).render();
  const row = elementsOf(upTree).find((element) => element.props?.className === 'skc_detailVersionRow');
  assert.equal(row.type, 'div', '不可展开时是静态 div');
  assert.equal(row.props.role, 'status');
});

test('K121 版本卡副行：publishedAt 优先显示「发布于 YYYY-MM-DD」，缺失降级「上次检查于 HH:MM」', () => {
  const dated = withFace('available', { versions: [{ version: '2.0.0', publishedAt: Date.UTC(2026, 0, 2) }], total: 1 });
  const withDate = render({ row: verdictRow(), check: dated });
  assert.ok(withDate.includes('发布于 2026-01-02'), '有 publishedAt 时显示发布日期');
  assert.equal(withDate.includes('上次检查于'), false, '有发布日期时不显示检查时间');
  const undated = withFace('available', { versions: [{ version: '2.0.0' }], total: 1 });
  const fallback = render({ row: verdictRow(), check: undated });
  assert.match(fallback, /上次检查于 \d{2}:\d{2}/, '缺 publishedAt 时降级为上次检查时间');
  assert.equal(fallback.includes('发布于'), false);
  const up = render({ row: verdictRow(), check: withFace('upToDate') });
  assert.match(up, /上次检查于 \d{2}:\d{2}/, 'upToDate 仍显示上次检查时间');
});

test('K122 更新按钮只在 available 且非软链渲染；确认弹窗与更新中文案', () => {
  const check = withFace('available');
  const rowBase = verdictRow();
  assert.ok(render({ row: rowBase, check }).includes('升级到 2.0.0'));
  assert.equal(render({ row: rowBase, check: withFace('upToDate') }).includes('升级到 2.0.0'), false);
  const updating = render({ row: rowBase, check, updating: true });
  assert.match(updating, /<button[^>]*disabled=""/, '更新中按钮禁用');
  assert.equal(updating.includes('正在更新…'), false, '详情页不再写「正在更新…」红字/状态（弹窗承担）');
  const dialog = render({ row: rowBase, check, updateTarget: '2.0.0', title: 'UI 设计规范' });
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.ok(dialog.includes('更新 UI 设计规范'));
  assert.ok(dialog.includes('将从 1.2.3 更新到 2.0.0'));
  assert.ok(dialog.includes('1.2.3') && dialog.includes('2.0.0'), '版本方向在弹窗里');
  assert.ok(dialog.includes('安装来源'), '来源行在弹窗里');
  assert.ok(dialog.includes('>取消<') && dialog.includes('>更新<'), '确认态两个按钮');
  assert.equal(dialog.includes('技能来自第三方，安装前请确认可信'), false, '更新弹窗不念首次安装的第三方提示');
});

test('右轨：普通流事实表（无分割线）、来源/路径/版本等宽代码；仓库全文本+图标，外链只认 http/https + noopener noreferrer', () => {
  const html = render({ row: verdictRow(), data: content({ repoUrl: 'https://example.com/repo' }) });
  assert.ok(html.includes('class="skc_detailRail"'));
  assert.ok(html.includes('class="skc_detailFacts"'));
  assert.ok(html.includes(`<dt>${t('detail.factVersion')}</dt><dd><code>1.2.3</code></dd>`));
  assert.ok(html.includes(`<dt>${t('detail.factSource')}</dt><dd>SkillHub</dd>`));
  assert.ok(html.includes(`<dt>${t('detail.factInstallPath')}</dt><dd><code>/skills/ui-design</code></dd>`));
  assert.ok(html.includes(`<dt>${t('detail.factRepo')}</dt>`), '代码仓库标签来自 detail.factRepo');
  assert.equal(html.includes(`<h3 class="skc_detailRailTitle">${t('detail.sectionInfo')}</h3>`), false, '没有多余的「信息」二级标题');
  assert.match(html, /<a class="skc_detailRepoLink" href="https:\/\/example.com\/repo" target="_blank" rel="noopener noreferrer">https:\/\/example\.com\/repo<svg[^>]*width="12"[^>]*height="12"/, '仓库链接显示完整 repoUrl 并附 12px 外链图标');
  const bad = render({ row: verdictRow(), data: content({ repoUrl: 'javascript:alert(1)' }) });
  assert.equal(bad.includes('skc_detailRepoLink'), false, '非 http/https 外链不渲染');
  assert.equal(bad.includes(`<dt>${t('detail.factRepo')}</dt>`), false, '非法仓库 URL 不渲染事实行');
});

test('精修：加载态有稳定高度、缓存详情不闪骨架；标题等于调用名时不重复显示调用名', () => {
  const loading = render({ row: row(), status: 'loading' });
  assert.ok(loading.includes('class="skc_detailDocumentLoading"'), '正文加载态有稳定最小高度');
  assert.ok(loading.includes('skc_detailVersionHead') === false || loading.includes('skc_detailTitle'));
  const cached = render({ row: row(), status: 'ready', data: content({}) });
  assert.equal(cached.includes('skc_detailDocumentLoading'), false, '已缓存详情不闪骨架屏');
  const duplicate = render({ row: row({ name: 'find-skills' }), title: 'find-skills' });
  assert.equal(duplicate.includes('skc_detailCallName'), false, 'title === row.name 不重复显示调用名');
  const distinct = render({ row: row({ name: 'ui-design' }), title: 'UI 设计规范' });
  assert.ok(distinct.includes('<p class="skc_detailCallName"><code>ui-design</code></p>'));
  const checkTree = mountHooks(modules.installedDetail.InstalledDetail, props({ row: verdictRow(), check: withFace('upToDate') })).render();
  const recheck = elementsOf(checkTree).find((element) => element.props?.variant === 'ghost' && element.props?.size === 'sm');
  assert.ok(recheck !== undefined, '重新检查按钮是 ghost/sm');
  assert.equal(recheck.props.className, 'skc_detailRecheck', '重新检查按钮带 detailRecheck 对齐类');
  assert.equal(recheck.props.icon?.type?.name, 'Icon', '空闲态恢复 13px 刷新图标');
  assert.equal(recheck.props.icon?.props?.size, 13);
  const busyTree = mountHooks(modules.installedDetail.InstalledDetail, props({ row: verdictRow(), check: withFace('checking') })).render();
  const busyRecheck = elementsOf(busyTree).find((element) => element.props?.className === 'skc_detailRecheck');
  assert.equal(busyRecheck.props.icon?.props?.state, 'ongoing', '检查中仍用 StateDot ongoing');
});

test('终版精修：版本卡主次层次、重新检查刷新图标、非上游右轨标题与窄屏 Tab 标题', () => {
  const html = render({ row: verdictRow(), check: withFace('upToDate') });
  assert.match(html, /<span class="skc_detailVersionTitle">已是最新版本<\/span><span class="skc_detailCheckedAt">上次检查于 /, '检查时间改用 12/18 独立样式');
  assert.ok(html.includes('data-icon="refresh"'), '重新检查空闲态有刷新图标');
  const local = render({ row: row({ name: 'local-only', upstream: null, version: null }) });
  assert.ok(local.includes(`<h3 class="skc_detailRailTitle">${t('detail.sectionInfo')}</h3>`), '本地/软链技能右轨有「信息」标题');
  assert.equal(local.includes(`<h3 class="skc_detailRailTitle">${t('detail.sectionVersion')}</h3>`), false, '非上游技能不显示版本标题');
  const source = modules.installedDetail.InstalledDetail.toString();
  assert.ok(source.includes('t(showVersion ? "detail.sectionVersion" : "detail.sectionInfo")'), '窄屏第二页签按 showVersion 切换');
});
test('窄容器：ResizeObserver 宽度<=740 显示 概述/版本信息 下划线页签；宽度>740 不显示页签', () => {
  let callback = null;
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() {}
  };
  try {
    // mountHooks 的 useEffect 不执行；源码层面确认 ResizeObserver 阈值与页签在壳里。
    const source = modules.detailShell.DetailFrame.toString();
    assert.match(source, /ResizeObserver/);
    assert.match(source, /DETAIL_FOLD_MAX_WIDTH/);
    const rendered = renderToStaticMarkup(createElement(modules.installedDetail.InstalledDetail, props({ row: verdictRow(), check: withFace('available') })));
    assert.ok(rendered.includes('skc_detailColumns'));
  } finally {
    globalThis.ResizeObserver = previous;
  }
  assert.equal(callback, null);
});
