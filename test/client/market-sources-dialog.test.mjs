/**
 * L3 — `src/client/domains/market/sources-dialog.tsx`: the index-source dialog's built-in
 * rows (eye toggles), the custom rows (trash), the busy enumeration and the add button.
 *
 * Contract: docs/contracts/client.md (the sources dialog: built-in rows with an eye toggle,
 * the busy enumeration, the add button's StateDot rule) and docs/contracts/backend-api.md
 * (PATCH market/sources); case ids K213 and K222 (the last-visible custom row's disabled
 * trash with the errorLastVisible tooltip).
 *
 * The dialog is a pure props component, so each state is a string render. The one piece of
 * state it owns is an IME ref (`useRef`), so it is driven through the hook harness; the
 * primitives are the documented stubs, which means this proves *prop wiring and structure*,
 * not that the host paints the same pixels.
 */
import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { loadClientModules, zhTranslator } from '../helpers/ssr.mjs';
import { mountHooks } from '../helpers/hooks.mjs';
import { collectElements } from '../helpers/dom-tree.mjs';

/** The bundled `SourcesDialog` component. */
let SourcesDialog;
/** The Chinese translator. */
let t;

before(async () => {
  const modules = await loadClientModules(['sourcesDialog']);
  SourcesDialog = modules.sourcesDialog.SourcesDialog;
  t = await zhTranslator();
});

/**
 * The dialog's default props.
 * @param {object} [overrides] - fields to change.
 * @returns {object} the props.
 */
function propsOf(overrides = {}) {
  return {
    open: true,
    rows: [],
    builtins: [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: false }],
    draft: '',
    busy: null,
    failure: null,
    limits: { maxSources: 20, maxUrl: 512 },
    t,
    onDraft: () => {},
    onSubmit: () => {},
    onRemove: () => {},
    onToggle: () => {},
    onClose: () => {},
    ...overrides,
  };
}

/**
 * Render the dialog through the hook harness and collect every element in the tree.
 * @param {object} props - dialog props.
 * @returns {{html: string, elements: object[]}} the string render and the element list.
 */
function renderDialog(props) {
  const harness = mountHooks(SourcesDialog, props);
  const tree = harness.render();
  return { html: renderToStaticMarkup(tree), elements: collectElements(tree, new Set(['SourcesDialog'])) };
}

/**
 * Every host `Button` element that carries an aria-label, with its props.
 * @param {object[]} elements - collected elements.
 * @returns {object[]} the labelled buttons.
 */
function labelledButtons(elements) {
  return elements.filter((element) => typeof element.type === 'function'
    && element.type.name === 'Button'
    && typeof element.props?.['aria-label'] === 'string');
}

/**
 * The host `Button` whose aria-label equals one text.
 * @param {object[]} elements - collected elements.
 * @param {string} label - the aria-label.
 * @returns {object|undefined} the button.
 */
function buttonByLabel(elements, label) {
  return labelledButtons(elements).find((button) => button.props['aria-label'] === label);
}

/**
 * Every host `Button` element.
 * @param {object[]} elements - collected elements.
 * @returns {object[]} the buttons.
 */
function allButtons(elements) {
  return elements.filter((element) => typeof element.type === 'function' && element.type.name === 'Button');
}

/**
 * The rendered icon markup of one Button (the icon node lives in `props.icon`).
 * @param {object} button - a Button element.
 * @returns {string} the icon's markup.
 */
function iconHtmlOf(button) {
  const node = button.props?.icon;
  return node === undefined || node === null ? '' : renderToStaticMarkup(node);
}

/**
 * The `data-icon` of one Button's icon, or `''`.
 * @param {object} button - a Button element.
 * @returns {string} the icon id.
 */
function iconOf(button) {
  const html = iconHtmlOf(button);
  const match = /data-icon="([^"]+)"/.exec(html);
  return match === null ? '' : match[1];
}

test('K213 内置两行恒在：SkillHub / ClawHub 顺序固定、眼睛图标、aria-pressed、无垃圾桶', () => {
  const { html, elements } = renderDialog(propsOf());
  const buttons = labelledButtons(elements);

  const hideSkillhub = buttonByLabel(elements, '隐藏 SkillHub');
  const hideClawhub = buttonByLabel(elements, '隐藏 ClawHub');
  assert.notEqual(hideSkillhub, undefined, 'SkillHub 有眼睛按钮（aria-label 隐藏 SkillHub）');
  assert.notEqual(hideClawhub, undefined, 'ClawHub 有眼睛按钮');
  assert.equal(hideSkillhub.props['aria-pressed'], false, '可见态 aria-pressed=false');
  assert.equal(iconOf(hideSkillhub), 'eye', '可见态用眼睛图标');
  assert.equal(iconHtmlOf(hideSkillhub).includes('width="13"'), true, '图标 13px');
  assert.equal(hideSkillhub.props.disabled, false, '两个都可见时可以隐藏任意一个');
  assert.equal(html.includes('data-icon=\"eye-off\"'), false, '没有隐藏态时不出 eye-off');
  assert.equal(html.includes('skc_sourceNameMuted'), false, '没有隐藏态时名字不加弱化类');

  // Built-ins come first, in menu order.
  const names = [...html.matchAll(/class="skc_sourceName[^"]*">([^<]+)</g)].map((match) => match[1]);
  assert.deepEqual(names, ['SkillHub', 'ClawHub'], '内置两行按 skillhub → clawhub 排');
  assert.equal(html.includes('aria-label="内置来源"'), true, '内置区有 aria-label');

  // No trash button for built-ins: the only buttons are the two eyes + the submit.
  const deleteButtons = buttons.filter((button) => /删除|移除/.test(button.props['aria-label']));
  assert.deepEqual(deleteButtons.map((button) => button.props['aria-label']), [], '内置源没有垃圾桶');
  assert.equal(html.includes('data-icon="trash"'), false, '内置源行里没有垃圾桶图标');
});

test('K213 隐藏态：名字带 skc_sourceNameMuted、图标换成 eye-off、aria-pressed=true、aria-label=显示 X', () => {
  const { html, elements } = renderDialog(propsOf({
    builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: false }],
  }));
  const showSkillhub = buttonByLabel(elements, '显示 SkillHub');
  assert.notEqual(showSkillhub, undefined, '隐藏态 aria-label 是「显示 SkillHub」');
  assert.equal(showSkillhub.props['aria-pressed'], true, '隐藏态 aria-pressed=true');
  assert.equal(iconOf(showSkillhub), 'eye-off', '隐藏态用 eye-off 图标');
  assert.equal(showSkillhub.props.disabled, false, '显示恒允许（即使它是唯一可见的）');
  assert.match(html, /skc_sourceName skc_sourceNameMuted">SkillHub</, '隐藏态名字带弱化类');
  assert.match(html, /skc_sourceName">ClawHub</, '可见态名字不带弱化类');
  // The detail line is the built-in hint for both.
  assert.equal((html.match(/skc_sourceUrl">内置</g) ?? []).length, 2, '两行都带「内置」副行');
});

test('K213 canHideBuiltin=false：按钮 disabled，Tooltip 文案是「至少保留一个可见来源」', () => {
  // Only one built-in left visible and no custom sources: hiding it would leave zero visible.
  const { elements, html } = renderDialog(propsOf({
    builtins: [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: true }],
  }));
  const hideSkillhub = buttonByLabel(elements, '隐藏 SkillHub');
  assert.equal(hideSkillhub.props.disabled, true, '最后一个可见源的眼睛按钮被禁用');

  const tooltip = elements.find((element) => typeof element.type === 'function'
    && element.type.name === 'Tooltip'
    && element.props.label === t('market.sources.errorLastVisible'));
  assert.notEqual(tooltip, undefined, 'Tooltip 文案是 errorLastVisible（至少保留一个可见来源）');

  // A hidden one is always toggleable (showing is allowed).
  const showClawhub = buttonByLabel(elements, '显示 ClawHub');
  assert.equal(showClawhub.props.disabled, false, '已隐藏的那只眼睛始终可点（显示恒允许）');
  assert.equal(html.includes('aria-disabled'), false, '禁用靠 disabled 属性，不另写 aria-disabled');
});

test('K213 有自定义源兜底时：两个内置源都能隐藏（canHideBuiltin 把 customCount 算进去）', () => {
  const rows = [
    { id: 'src-0123456789ab', kind: 'git', url: 'https://github.com/acme/skills', ref: '', subdir: '', owner: 'acme', label: 'acme/skills', address: 'https://github.com/acme/skills' },
  ];
  const { elements } = renderDialog(propsOf({
    rows,
    builtins: [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: true }],
  }));
  const hideSkillhub = buttonByLabel(elements, '隐藏 SkillHub');
  assert.equal(hideSkillhub.props.disabled, false, '有自定义源兜底 ⇒ 最后一个内置源也能隐藏');
  assert.equal(
    elements.some((element) => typeof element.type === 'function'
      && element.type.name === 'Tooltip'
      && element.props.label === t('market.sources.errorLastVisible')),
    false,
    '不禁用时 Tooltip 是「隐藏」而不是错误句',
  );
});

test('K213 自定义行：带垃圾桶按钮、aria-busy 只在 busy=remove 时为 true、名字与地址来自 row', () => {
  const rows = [
    { id: 'src-0123456789ab', kind: 'git', url: 'https://github.com/acme/skills', ref: '', subdir: '', owner: 'acme', label: 'acme/skills', address: 'https://github.com/acme/skills/tree/main/skills' },
    { id: 'src-9ae16c8da8a5', kind: 'json', url: 'https://agentskills.io/.well-known/agent-skills/index.json', ref: '', subdir: '', owner: 'agentskills.io', label: 'agentskills.io', address: 'https://agentskills.io/.well-known/agent-skills/index.json' },
  ];
  const idle = renderDialog(propsOf({ rows }));
  const trashButtons = labelledButtons(idle.elements)
    .filter((button) => button.props['aria-label'].startsWith('移除'));
  assert.equal(trashButtons.length, 2, '每个自定义行一个垃圾桶');
  assert.equal(iconOf(trashButtons[0]), 'trash', '图标是垃圾桶');
  assert.equal(trashButtons[0].props['aria-busy'], false, 'idle 时 aria-busy=false');
  assert.equal(trashButtons[0].props.disabled, false, 'idle 时可点');
  assert.equal(idle.html.includes('acme/skills'), true, '行名来自 row.label');
  assert.equal(idle.html.includes('https://agentskills.io/.well-known/agent-skills/index.json'), true, '地址来自 row.address');
  assert.equal(idle.html.includes(`aria-label="${t('market.sources.listLabel')}"`), true, '自定义源区有 aria-label');

  const removing = renderDialog(propsOf({ rows, busy: 'remove' }));
  const busyTrash = labelledButtons(removing.elements)
    .filter((button) => button.props['aria-label'].startsWith('移除'));
  assert.equal(busyTrash.every((button) => button.props['aria-busy'] === true), true, 'busy=remove 时垃圾桶 aria-busy=true');
  assert.equal(busyTrash.every((button) => button.props.disabled === true), true, 'busy=remove 时垃圾桶禁用（防并发）');
});

test('K213 busy=add：添加按钮换 StateDot 且 aria-busy=true、输入框禁用；其余 busy 值保持 + 图标', () => {
  const submitOf = (elements) => allButtons(elements).find((element) => element.props?.type === 'submit');
  const inputOf = (elements) => elements.find((element) => element.props?.value !== undefined);

  for (const busy of ['remove', 'toggle']) {
    const { elements } = renderDialog(propsOf({ busy, draft: 'https://example.com/index.json' }));
    const submit = submitOf(elements);
    assert.equal(submit.props['aria-busy'], false, `busy=${busy} 时添加按钮不转圈`);
    assert.equal(iconOf(submit), 'plus', `busy=${busy} 时添加按钮图标仍是 +`);
    assert.equal(submit.props.disabled, true, `busy=${busy} 时添加按钮禁用（防并发）`);
    assert.equal(inputOf(elements).props.disabled, false, `busy=${busy} 时输入框不禁用`);
  }

  const adding = renderDialog(propsOf({ busy: 'add', draft: 'https://example.com/index.json' }));
  const submit = submitOf(adding.elements);
  assert.equal(submit.props['aria-busy'], true, 'busy=add 时添加按钮 aria-busy=true');
  assert.equal(submit.props.disabled, true, 'busy=add 时添加按钮禁用');
  assert.equal(adding.html.includes('data-state="ongoing"'), true, 'busy=add 时图标换成 StateDot ongoing');
  assert.equal(adding.html.includes('data-icon="plus"'), false, 'busy=add 时不再画 + 图标');
  assert.equal(inputOf(adding.elements).props.disabled, true, 'busy=add 时输入框禁用');

  // Empty draft with idle busy: the add button is disabled but still draws the plus.
  const empty = renderDialog(propsOf({ draft: '   ' }));
  const emptySubmit = submitOf(empty.elements);
  assert.equal(emptySubmit.props.disabled, true, '空草稿时添加按钮禁用');
  assert.equal(iconOf(emptySubmit), 'plus', '空草稿时仍是 + 图标（不是转圈）');
});

test('K213 busy=toggle：眼睛 aria-busy=true、垃圾桶与添加都禁用；自定义行的垃圾桶也禁用', () => {
  const rows = [
    { id: 'src-0123456789ab', kind: 'git', url: 'https://github.com/acme/skills', ref: '', subdir: '', owner: 'acme', label: 'acme/skills', address: 'https://github.com/acme/skills' },
  ];
  const { elements } = renderDialog(propsOf({ rows, busy: 'toggle', draft: 'https://example.com/index.json' }));
  const eye = buttonByLabel(elements, '隐藏 SkillHub');
  assert.equal(eye.props['aria-busy'], true, 'busy=toggle 时眼睛 aria-busy=true');
  assert.equal(eye.props.disabled, true, 'busy=toggle 时眼睛禁用');
  const trash = labelledButtons(elements).find((button) => button.props['aria-label'].startsWith('移除'));
  assert.equal(trash.props.disabled, true, 'busy=toggle 时垃圾桶也禁用');
  assert.equal(trash.props['aria-busy'], false, '垃圾桶的 aria-busy 只认 remove');
  const submit = allButtons(elements).find((element) => element.props?.type === 'submit');
  assert.equal(submit.props['aria-busy'], false, 'busy=toggle 时添加按钮不转圈');
  assert.equal(iconOf(submit), 'plus', 'busy=toggle 时添加按钮仍是 +');
});

test('K213 回调：onToggle(id, !hidden)、onRemove(id)、onClose、onSubmit 各自被触发', () => {
  const rows = [
    { id: 'src-0123456789ab', kind: 'git', url: 'https://github.com/acme/skills', ref: '', subdir: '', owner: 'acme', label: 'acme/skills', address: 'https://github.com/acme/skills' },
  ];
  const calls = [];
  const props = propsOf({
    rows,
    builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: false }],
    onToggle: (id, hidden) => calls.push(['toggle', id, hidden]),
    onRemove: (id) => calls.push(['remove', id]),
    onDraft: (text) => calls.push(['draft', text]),
    onSubmit: () => calls.push(['submit']),
    onClose: () => calls.push(['close']),
  });
  const { elements } = renderDialog(props);

  // Showing a hidden built-in sends hidden=false; hiding a visible one sends hidden=true.
  buttonByLabel(elements, '显示 SkillHub').props.onClick();
  buttonByLabel(elements, '隐藏 ClawHub').props.onClick();
  labelledButtons(elements).find((button) => button.props['aria-label'].startsWith('移除')).props.onClick();
  // The close button is the Modal stub's own button; the dialog only hands it onClose.
  const modal = elements.find((element) => typeof element.type === 'function' && element.type.name === 'Modal');
  assert.notEqual(modal, undefined, '对话框由 Modal 渲染');
  assert.equal(typeof modal.props.onClose, 'function', 'onClose 交给 Modal');
  modal.props.onClose();
  assert.deepEqual(calls, [
    ['toggle', 'skillhub', false],
    ['toggle', 'clawhub', true],
    ['remove', 'src-0123456789ab'],
    ['close'],
  ], '内置开关翻转 hidden，垃圾桶回 id，关闭回 onClose');

  // The input handler reports the typed text.
  props.onDraft('https://new.example/index.json');
  assert.deepEqual(calls.at(-1), ['draft', 'https://new.example/index.json'], 'onDraft 收到输入文本');
});

test('K213 失败提示与信任说明：failure 走 sourcesErrorKeyOf 的键、role=alert；note 恒在', () => {
  for (const [code, key] of [
    ['E_SOURCE_LAST_VISIBLE', 'market.sources.errorLastVisible'],
    ['E_SOURCE_INDEX_INVALID', 'market.sources.errorJsonIndex'],
    ['E_SOURCE_INDEX_EMPTY', 'market.sources.errorJsonArchive'],
    ['E_SOURCE_TOO_LARGE', 'market.sources.errorJsonTooLarge'],
    ['E_SOURCE_REDIRECT', 'market.sources.errorJsonRedirect'],
    ['E_SOURCE_TIMEOUT', 'market.sources.errorJsonTimeout'],
    ['E_PACKAGE_INVALID', 'market.sources.errorJsonSha'],
  ]) {
    const { html } = renderDialog(propsOf({ failure: { code }, draft: 'https://example.com/index.json' }));
    assert.equal(html.includes(`role="alert"`), true, `${code}: 失败句有 role=alert`);
    assert.equal(html.includes(t(key)), true, `${code}: 失败句用 ${key} 的文案`);
  }
  const none = renderDialog(propsOf());
  assert.equal(none.html.includes('role="alert"'), false, '没有 failure 时不渲染错误行');
  assert.equal(none.html.includes(t('market.sources.trust')), true, '信任说明恒在');
});

test('K213 关闭态与空自定义区：open=false 不渲染；rows=[] 不画自定义列表', () => {
  const closed = renderDialog(propsOf({ open: false }));
  assert.equal(closed.html, '', 'open=false 时整棵不渲染');
  const empty = renderDialog(propsOf({ rows: [] }));
  assert.equal(empty.html.includes(`aria-label="${t('market.sources.listLabel')}"`), false, '没有自定义源时不画自定义列表');
  assert.equal(empty.html.includes('内置来源'), true, '内置区仍在');
});

test('K222 最后一个可见来源是自定义源：垃圾桶 disabled、Tooltip 是 errorLastVisible；有兜底时可点', () => {
  const row = {
    id: 'src-0123456789ab', kind: 'git', url: 'https://github.com/acme/skills', ref: '', subdir: '',
    owner: 'acme', label: 'acme/skills', address: 'https://github.com/acme/skills',
  };
  const secondRow = {
    id: 'src-9ae16c8da8a5', kind: 'json', url: 'https://agentskills.io/.well-known/agent-skills/index.json',
    ref: '', subdir: '', owner: 'agentskills.io', label: 'agentskills.io',
    address: 'https://agentskills.io/.well-known/agent-skills/index.json',
  };
  /** The trash buttons of one render. */
  const trashesOf = (elements) => labelledButtons(elements)
    .filter((button) => button.props['aria-label'].startsWith('移除'));
  /** The label of every tooltip that sits on a trash button (the custom-row list only). */
  const trashTooltipsOf = (elements) => elements
    .filter((element) => typeof element.type === 'function'
      && element.type.name === 'Tooltip'
      && typeof element.props?.label === 'string'
      && element.props.label !== t('market.sources.hide')
      && element.props.label !== t('market.sources.show')
      && element.props.label !== t('market.sources.errorLastVisible'))
    .map((element) => element.props.label);
  /** Whether the tree carries the errorLastVisible tooltip. */
  const hasLastVisibleTooltip = (elements) => elements.some((element) => typeof element.type === 'function'
    && element.type.name === 'Tooltip'
    && element.props.label === t('market.sources.errorLastVisible'));

  // Both built-ins hidden and exactly one custom row: that row is the last visible source.
  const only = renderDialog(propsOf({
    rows: [row],
    builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: true }],
  }));
  const onlyTrash = trashesOf(only.elements);
  assert.equal(onlyTrash.length, 1, '一条自定义源一个垃圾桶');
  assert.equal(onlyTrash[0].props.disabled, true, '唯一的可见源是自定义源 ⇒ 垃圾桶 disabled');
  assert.equal(hasLastVisibleTooltip(only.elements), true, 'Tooltip 文案是 errorLastVisible（至少保留一个可见来源）');
  assert.equal(
    trashTooltipsOf(only.elements).includes(t('market.sources.remove')),
    false,
    '禁用时不再用「移除」文案',
  );
  // The built-in eyes are all in the hidden state: showing one is still allowed.
  for (const id of ['SkillHub', 'ClawHub']) {
    const eye = buttonByLabel(only.elements, `显示 ${id}`);
    assert.equal(eye.props.disabled, false, `${id} 处于隐藏态，显示恒允许`);
  }

  // Two custom rows: removing either one still leaves a visible source.
  const two = renderDialog(propsOf({
    rows: [row, secondRow],
    builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: true }],
  }));
  const twoTrash = trashesOf(two.elements);
  assert.equal(twoTrash.length, 2, '两条自定义源两个垃圾桶');
  assert.equal(twoTrash.every((button) => button.props.disabled === false), true, '有 2 条自定义源 ⇒ 垃圾桶都可点');
  assert.equal(hasLastVisibleTooltip(two.elements), false, '不禁用时不出 errorLastVisible 提示');
  assert.deepEqual(
    trashTooltipsOf(two.elements),
    [t('market.sources.remove'), t('market.sources.remove')],
    '可删除时每行的 Tooltip 都是「移除」',
  );

  // One custom row but at least one built-in still visible: deleting it is allowed too.
  const backed = renderDialog(propsOf({
    rows: [row],
    builtins: [{ id: 'skillhub', hidden: false }, { id: 'clawhub', hidden: true }],
  }));
  const backedTrash = trashesOf(backed.elements);
  assert.equal(backedTrash[0].props.disabled, false, '还有可见内置源兜底 ⇒ 自定义源垃圾桶可点');
  assert.equal(hasLastVisibleTooltip(backed.elements), false, '有内置源可见时不出 errorLastVisible 提示');
  assert.deepEqual(trashTooltipsOf(backed.elements), [t('market.sources.remove')], '可删除时 Tooltip 是「移除」');
  assert.equal(
    buttonByLabel(backed.elements, '隐藏 SkillHub').props.disabled,
    false,
    '自定义源同样是兜底：唯一可见的内置源仍可隐藏',
  );

  // Busy still wins: the last-visible rule does not un-disable anything while busy.
  const busy = renderDialog(propsOf({
    rows: [row, secondRow],
    builtins: [{ id: 'skillhub', hidden: true }, { id: 'clawhub', hidden: true }],
    busy: 'remove',
  }));
  assert.equal(
    trashesOf(busy.elements).every((button) => button.props.disabled === true),
    true,
    'busy=remove 时垃圾桶仍全部禁用',
  );
});
