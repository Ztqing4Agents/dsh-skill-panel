/**
 * The cordis bridge of the client half: every `ctx.*` read lives here, so the entry file
 * keeps only the plugin identity, `inject` and the apply orchestration.
 *
 * Nothing here imports business state, the API client or locale keys.
 */
import type { ReactElement } from 'react';

/** The client root context type, declared once in `dsh-primitives.d.ts`. */
export type HostCtx = DshSkillPanelHost.HostContext;

/** The Creator seat, reduced to what the add menu needs. */
export interface AgentCreator {
  ready: boolean;
  start: () => boolean;
}

/** The sidebar glyph, at whatever size the shell asks for. */
export type PanelIcon = (props: { size?: number }) => ReactElement;

/** Identity and components the panel registration needs. */
export interface PanelSeat {
  NS: string;
  PANEL_ID: string;
  PANEL_ORDER: number;
  SkillsPanelIcon: PanelIcon;
  SkillsPage: unknown;
  panelLabel: () => string;
}

/** Runtime collaborators injected into the registered page. */
export interface PanelShared {
  store: unknown;
  api: unknown;
  agent: AgentCreator;
  runtime?: unknown;
}

/** Identity and component the overlay toast registration needs. */
export interface ToastSeat {
  NS: string;
  PANEL_ID: string;
  ToastHost: unknown;
}

/** Runtime collaborators injected into the overlay toast. */
export interface ToastShared {
  store: unknown;
}

/**
 * Wrap the shell's session seat into the one call the add menu makes.
 *
 * The menu has to know, before it opens, whether the row can work, so availability is
 * decided once here instead of per click. A shell without the seat - or a `startSession`
 * that throws - leaves `ready` false; the row then renders disabled with its own hint and
 * nothing bubbles up to the page (a menu row must never take the panel down).
 * @param ctx - client root context (declares `uiWorkspace`).
 * @returns the seat, reduced to what the menu needs.
 */
export function agentCreatorOf(ctx: HostCtx): AgentCreator {
  let workspace: DshSkillPanelHost.UiWorkspaceService | null = null;
  try {
    workspace = ctx.uiWorkspace ?? null;
  } catch {
    workspace = null;
  }
  const ready = typeof workspace?.startSession === 'function';
  return {
    ready,
    start: () => {
      if (!ready || workspace === null) return false;
      try {
        // The host's own Creator draft: no draft replacement, the Cordis preset.
        workspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: 'cordis' });
        return true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Strip the host-facing metadata block before the dictionary reaches `ctx.locale`.
 *
 * `locale/*.json` carries two things: the flat dotted keys the panel renders, and one
 * nested `meta` block that only the Host reads (it names the plugin in the plugin
 * list). `ctx.locale` looks a key up as a literal property of the dictionary it was
 * given, so `meta` would be a dictionary entry holding an object - never a string,
 * never a legal template. Keep it out of the runtime dictionary.
 * @param dictionary - a locale file's contents.
 * @returns the UI keys only, all strings.
 */
export function uiDictionary(dictionary: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(dictionary).filter(([key, value]) => key !== 'meta' && typeof value === 'string'),
  ) as Record<string, string>;
}

/**
 * The shell's active locale id, or an empty string when the seat does not say.
 *
 * Read through the already-declared `locale` service (no new `inject` entry), and defensive:
 * an unexpected snapshot must cost the panel its column, never the boot.
 * @param ctx - client root context (declares `locale`).
 * @returns the active locale id, or ''.
 */
export function activeLocaleOf(ctx: HostCtx): string {
  try {
    const active = ctx.locale.getLocale()?.active;
    return typeof active === 'string' ? active : '';
  } catch {
    return '';
  }
}

/**
 * Follow locale switches for as long as the panel is mounted.
 *
 * The chips carry two columns of text, so a switch has to reach them: the value lands in the
 * store the components already read, which is what makes them re-render.
 * @param ctx - client root context (declares `locale`).
 * @param onSwitch - called on every locale change.
 * @returns the unsubscribe.
 */
export function watchLocale(ctx: HostCtx, onSwitch: () => void): DshSkillPanelHost.Disposer {
  try {
    if (typeof ctx.locale.subscribe !== 'function') return () => {};
    const off = ctx.locale.subscribe(onSwitch);
    return typeof off === 'function' ? off : () => {};
  } catch {
    return () => {};
  }
}

/**
 * Register the sidebar entry and the global page it opens.
 *
 * Both seats belong to shell plugins this package does not depend on at runtime, so
 * each registration is wrapped in `slots.inject`: the callback runs only once the
 * owning entry declares the seat, and a shell that never declares it leaves the panel
 * merely absent instead of breaking the boot.
 * @param ctx - client root context (slots, locale, uiWorkspace).
 * @param seat - plugin identity, sidebar glyph and page component.
 * @param shared - store, API client, the bound translate, and the Creator seat.
 * @returns disposers releasing both registrations.
 */
export function registerPanel(ctx: HostCtx, seat: PanelSeat, shared: PanelShared): DshSkillPanelHost.Disposer[] {
  return [
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: seat.PANEL_ID,
      order: seat.PANEL_ORDER,
      label: seat.panelLabel,
      locale: seat.NS,
    }, seat.SkillsPanelIcon)),
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: seat.PANEL_ID,
      locale: seat.NS,
      inject: () => ({
        store: shared.store,
        api: shared.api,
        agent: shared.agent,
        ...(shared.runtime === undefined ? {} : { runtime: shared.runtime }),
      }),
    }, seat.SkillsPage)),
  ];
}

/**
 * Register the refresh-failure toast in the shell overlay, where it outlives the page.
 * @param ctx - client root context (slots).
 * @param seat - plugin identity and the toast component.
 * @param shared - the page store.
 * @returns disposers releasing the registration.
 */
export function registerToast(ctx: HostCtx, seat: ToastSeat, shared: ToastShared): DshSkillPanelHost.Disposer[] {
  return [
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: `${seat.PANEL_ID}.refresh-toast`,
      locale: seat.NS,
      inject: () => ({ store: shared.store }),
    }, seat.ToastHost)),
  ];
}
