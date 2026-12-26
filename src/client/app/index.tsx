/**
 * dsh-skill-panel - Client half.
 *
 * Registers three seats and one stylesheet:
 *   - the sidebar entry (`sidebar.panellist`), with a label that is only a locale key;
 *   - the global page (`main`, keyed by the same id);
 *   - the refresh-failure toast (`shell.overlay`), which survives leaving the page.
 *
 * One app runtime per apply: `createAppRuntime({t})` builds the stores, controllers and
 * coordinator; the effect cleanup disposes the registrations first and the runtime last.
 */
import { IconSkillOutlineRegular } from '../host-shell/primitives.ts';
import {
  activeLocaleOf,
  agentCreatorOf,
  registerPanel,
  registerToast,
  uiDictionary,
  watchLocale,
} from '../host-shell/cordis-bridge.ts';

import en from '../../../locale/en.json';
import zh from '../../../locale/zh.json';
import { createAppRuntime } from './runtime.ts';
import { SkillsPage } from './page.tsx';
import { injectStyles } from '../styles.ts';
import { ToastHost } from '../shared/toast.tsx';
import type { HostCtx } from '../host-shell/cordis-bridge.ts';

/** Locale namespace this plugin owns. */
export const NS = 'dsh-skill-panel';

/** The id shared by the sidebar entry and the page it opens. */
export const PANEL_ID = 'dsh-skill-panel';

/** Where the entry sits among the other sidebar rows. */
export const PANEL_ORDER = 40;

/**
 * Services this plugin reads off the client context.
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
function SkillsPanelIcon({ size }: { size?: number }) {
  return <IconSkillOutlineRegular size={size} />;
}

/**
 * Mount the skill center surfaces.
 * @param {object} ctx - client root context carrying slots and locale.
 * @returns {void}
 */
export function apply(ctx: HostCtx) {
  ctx.effect(
    () => ctx.locale.register(NS, { zh: uiDictionary(zh), en: uiDictionary(en) }),
    'dsh-skill-panel: dictionaries',
  );
  injectStyles();
  const t = ctx.locale.bind(NS);
  const runtime = createAppRuntime({ t });
  const disposers: Array<() => void> = [];
  // Read once, then followed: the panel outlives tab switches, so a mount-time-only read
  // would keep the old language until the whole page is rebuilt.
  runtime.coordinator.setLocale(activeLocaleOf(ctx));
  disposers.push(watchLocale(ctx, () => runtime.coordinator.setLocale(activeLocaleOf(ctx))));
  disposers.push(...registerPanel(
    ctx,
    { NS, PANEL_ID, PANEL_ORDER, SkillsPanelIcon, SkillsPage, panelLabel: () => t('panel.label') },
    { store: runtime.store, api: runtime.api, agent: agentCreatorOf(ctx), runtime },
  ));
  disposers.push(...registerToast(ctx, { NS, PANEL_ID, ToastHost }, { store: runtime.store }));
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose();
    runtime.dispose();
  }, 'dsh-skill-panel: ui mounts');
}
