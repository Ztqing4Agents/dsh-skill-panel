/**
 * Expand the hook-free presentation shells of the client tree for view tests.
 *
 * A tree from `mountHooks` is a tree of elements: a component element is normally a leaf.
 * The v2 shells split pure presentation (`PageChrome`, `MasterDetail`, `SidebarNavigation`,
 * `DetailHero`, `DetailRailSection`, `MarketCardFrame`, ...) out of the business wrappers,
 * so a test that looks for a button or a class has to step through those hook-free shells.
 * Stateful components (`DetailFrame`, `SidebarResizeHandle`, `IconTile`, `SidebarList`,
 * `EntryIcon`, ...) are NEVER invoked here: calling them outside a React dispatcher would
 * throw. Their slot props are still walked by `collectElements`.
 */

/** Components that call no hooks and are safe to invoke directly from a test. */
export const PURE_SHELL_NAMES = new Set([
  'PageHeader',
  'PageChrome',
  'MasterDetail',
  'DetailPane',
  'MobileBackBar',
  'WelcomeSurface',
  'WelcomePane',
  'SidebarNavigation',
  'SidebarSearchField',
  'DetailHero',
  'DetailRailSection',
  'MarketCardFrame',
  'CardSkeleton',
  'MarkdownSurface',
  'OverlayToast',
]);

/**
 * Whether a value is a React element.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for a React element.
 */
function isElement(value) {
  return value !== null
    && typeof value === 'object'
    && !Array.isArray(value)
    && Object.prototype.hasOwnProperty.call(value, '$$typeof')
    && 'type' in value
    && 'props' in value;
}

/**
 * Expand hook-free shells inside an element tree, recursively through element-valued props.
 * @param {unknown} node - element, array or text.
 * @param {Set<string>} [names] - shell component names to invoke.
 * @returns {unknown} the expanded tree.
 */
export function expandTree(node, names = PURE_SHELL_NAMES) {
  if (node === null || node === undefined || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((child) => expandTree(child, names));
  if (!isElement(node)) return node;
  if (typeof node.type === 'function' && names.has(node.type.name)) {
    return expandTree(node.type(node.props ?? {}), names);
  }
  const props = node.props ?? {};
  const nextProps = {};
  let changed = false;
  for (const [key, value] of Object.entries(props)) {
    if (isElement(value) || (Array.isArray(value) && value.some((item) => isElement(item) || Array.isArray(item)))) {
      const next = expandTree(value, names);
      nextProps[key] = next;
      if (next !== value) changed = true;
    } else {
      nextProps[key] = value;
    }
  }
  return changed ? { ...node, props: nextProps } : node;
}

/**
 * Every element of a tree after expanding hook-free shells, walking children and slot props.
 * @param {unknown} node - element, array or text.
 * @param {Set<string>} [names] - shell component names to invoke.
 * @returns {object[]} the elements, depth first.
 */
export function collectElements(node, names = PURE_SHELL_NAMES) {
  const found = [];
  const walk = (value) => {
    if (value === null || value === undefined || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const child of value) walk(child);
      return;
    }
    if (!isElement(value)) return;
    found.push(value);
    for (const child of Object.values(value.props ?? {})) walk(child);
  };
  walk(expandTree(node, names));
  return found;
}
