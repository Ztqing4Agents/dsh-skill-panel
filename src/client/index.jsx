/**
 * dsh-skill-panel - Client half.
 *
 * Registers three seats and one stylesheet:
 *   - the sidebar entry (`sidebar.panellist`), with a label that is only a locale
 *     key, so renaming the entry is a JSON edit and never a code edit;
 *   - the global page (`main`, keyed by the same id), so the shell owns the row
 *     box, the selected state, and the "open a conversation and go back to it"
 *     behaviour - none of which this plugin implements;
 *   - the refresh-failure toast (`shell.overlay`), which survives leaving the page.
 *
 * The locale dictionaries are the only place user-facing text exists; this file
 * and every other module under `src/client` are free of literal copy.
 */
import { IconSkillOutlineRegular } from './host-shell/primitives.ts';
import {
  activeLocaleOf,
  agentCreatorOf,
  registerPanel,
  registerToast,
  uiDictionary,
  watchLocale,
} from './host-shell/cordis-bridge.ts';

import en from '../../locale/en.json';
import zh from '../../locale/zh.json';
import { SkillCenterApi } from './api.js';
import { SkillsPage } from './page.jsx';
import { store } from './state.js';
import { injectStyles } from './styles.js';
import { ToastHost } from './toast.jsx';

/** Locale namespace this plugin owns. */
export const NS = 'dsh-skill-panel';

/** The id shared by the sidebar entry and the page it opens. */
export const PANEL_ID = 'dsh-skill-panel';

/** Where the entry sits among the other sidebar rows. */
export const PANEL_ORDER = 40;

/**
 * Services this plugin reads off the client context.
 *
 * Declaring them is not documentation: cordis resolves a service through the fiber's
 * inject declaration and throws `cannot get property "<name>" without inject` on any
 * undeclared read, so a missing entry here fails the whole web boot instead of one
 * panel. `effect` is a core capability and must not be listed.
 *
 * `uiWorkspace` is the shell's session seat: the add menu's second row starts a Creator
 * draft with it (`startSession`), the same call the host's own plugin menu makes.
 */
export const inject = ['slots', 'locale', 'uiWorkspace'];

/**
 * The sidebar glyph, at whatever size the shell asks for.
 * @param {{size?: number}} props - the sidebar's icon share.
 * @returns {import('react').ReactElement} the icon.
 */
function SkillsPanelIcon({ size }) {
  return <IconSkillOutlineRegular size={size} />;
}

/**
 * Mount the skill center surfaces.
 * @param {object} ctx - client root context carrying slots and locale.
 * @returns {void}
 */
export function apply(ctx) {
  ctx.effect(
    () => ctx.locale.register(NS, { zh: uiDictionary(zh), en: uiDictionary(en) }),
    'dsh-skill-panel: dictionaries',
  );
  injectStyles();
  const t = ctx.locale.bind(NS);
  const api = new SkillCenterApi();
  const disposers = [];
  // Read once, then followed: the panel outlives tab switches, so a mount-time-only read
  // would keep the old language until the whole page is rebuilt.
  const rememberLocale = () => store.actions.marketLocale(activeLocaleOf(ctx));
  rememberLocale();
  disposers.push(watchLocale(ctx, rememberLocale));
  disposers.push(...registerPanel(
    ctx,
    { NS, PANEL_ID, PANEL_ORDER, SkillsPanelIcon, SkillsPage, panelLabel: () => t('panel.label') },
    { store, api, agent: agentCreatorOf(ctx) },
  ));
  disposers.push(...registerToast(ctx, { NS, PANEL_ID, ToastHost }, { store }));
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose();
  }, 'dsh-skill-panel: ui mounts');
}
