/**
 * The two-column workspace shell: sidebar width helpers, the resize handle, the search
 * field, the grouped sidebar navigation, the master/detail grid, the detail pane, the
 * compact back bar and the welcome surface.
 *
 * Presentation only: every visible string arrives as a prop, and the business state
 * (query, folded groups, scroll offsets) stays in `sidebar-list.jsx` / `page.jsx`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
  Ref,
  UIEvent,
} from 'react';

import {
  IconChevronLeftOutlineMedium,
  IconChevronRightOutlineRegular,
  IconCloseFillRegular,
  IconSearchOutlineRegular,
  PluginArtworkDefault,
} from './primitives.ts';
import { avatarOf } from '../shared/avatar.ts';
import { cn } from '../styles.js';

/** Sidebar width bounds and default (px). */
export const SIDEBAR_MIN = 228;
export const SIDEBAR_MAX = 320;
export const SIDEBAR_DEFAULT = 228;
export const SIDEBAR_KEY_STEP = 16;

/**
 * Round and clamp one sidebar width to the supported range.
 * @param value - candidate width.
 * @param fallback - value used when the candidate is not finite.
 * @returns an integer in [228, 320].
 */
export function clampSidebarWidth(value: unknown, fallback: number = SIDEBAR_DEFAULT): number {
  const raw = Number(value);
  if (!Number.isFinite(raw)) {
    const base = Number(fallback);
    if (!Number.isFinite(base)) return SIDEBAR_DEFAULT;
    return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(base)));
  }
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(raw)));
}

/** Pointer capture methods a drag target may carry. */
interface PointerCaptureTarget {
  hasPointerCapture?: (pointerId: number) => boolean;
  releasePointerCapture?: (pointerId: number) => void;
}

/** The in-flight pointer drag of the resize handle. */
interface DragState {
  element: PointerCaptureTarget | null;
  id: number;
  startX: number;
  startWidth: number;
  latestX: number;
  frame: number | null;
}

/** Props of {@link SidebarResizeHandle}. */
export interface SidebarResizeHandleProps {
  width: number;
  label: string;
  onResize: (width: number) => void;
}

/**
 * The vertical resize handle on the sidebar's trailing edge.
 * @param props - current width, accessible label and resize callback.
 * @returns the separator.
 */
export function SidebarResizeHandle({ width, label, onResize }: SidebarResizeHandleProps): ReactElement {
  const drag = useRef<DragState | null>(null);
  const resizeRef = useRef(onResize);
  resizeRef.current = onResize;
  const stop = useCallback(() => {
    const state = drag.current;
    if (state === null) return;
    drag.current = null;
    if (state.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.frame);
    try {
      if (state.element?.hasPointerCapture?.(state.id) === true) state.element.releasePointerCapture?.(state.id);
    } catch {
      // Pointer capture may already be gone.
    }
  }, []);
  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current !== null) return;
    event.preventDefault?.();
    try {
      event.currentTarget?.setPointerCapture?.(event.pointerId);
    } catch {
      // A synthetic event may not carry a real pointer id.
    }
    drag.current = {
      element: event.currentTarget as unknown as PointerCaptureTarget,
      id: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      latestX: event.clientX,
      frame: null,
    };
  }, [width]);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (state === null || state.id !== event.pointerId) return;
    state.latestX = event.clientX;
    if (state.frame !== null) return;
    const apply = () => {
      state.frame = null;
      resizeRef.current(clampSidebarWidth(state.startWidth + (state.latestX - state.startX)));
    };
    if (typeof requestAnimationFrame === 'function') state.frame = requestAnimationFrame(apply);
    else apply();
  }, []);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (state === null || state.id !== event.pointerId) return;
    if (event.clientX !== state.startX) {
      resizeRef.current(clampSidebarWidth(state.startWidth + (event.clientX - state.startX)));
    }
    stop();
  }, [stop]);

  const onPointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) stop();
  }, [stop]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const targets: Record<string, number> = {
      ArrowLeft: width - SIDEBAR_KEY_STEP,
      ArrowRight: width + SIDEBAR_KEY_STEP,
      Home: SIDEBAR_MIN,
      End: SIDEBAR_MAX,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault?.();
    resizeRef.current(clampSidebarWidth(next));
  }, [width]);

  return (
    <div
      className={cn('resizeHandle')}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onKeyDown={onKeyDown}
    />
  );
}

/** Props of {@link SidebarSearchField}. */
export interface SidebarSearchProps {
  query: string;
  disabled: boolean;
  scrolled: boolean;
  placeholder: string;
  label: string;
  clearLabel: string;
  onChange: (value: string) => void;
  onClear: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * The sidebar's search header: a fixed transparent hairline and the search field.
 * @param props - query, labels and handlers.
 * @returns the search header.
 */
export function SidebarSearchField({
  query,
  disabled,
  scrolled,
  placeholder,
  label,
  clearLabel,
  onChange,
  onClear,
  onKeyDown,
}: SidebarSearchProps): ReactElement {
  return (
    <div className={cn('searchHeader')} data-scrolled={scrolled || undefined}>
      <div className={cn('searchField')}>
        <span className={cn('searchLeading')} aria-hidden="true"><IconSearchOutlineRegular size={11} /></span>
        <input
          className={cn('searchInput')}
          type="text"
          role="searchbox"
          value={query}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={label}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {query.length > 0 ? (
          <button
            type="button"
            className={cn('searchClear')}
            disabled={disabled}
            aria-label={clearLabel}
            onMouseDown={(event) => event.preventDefault?.()}
            onClick={onClear}
          >
            <IconCloseFillRegular size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** One sidebar row handed to the navigation shell. */
export interface SidebarEntryView {
  id: string;
  kind: 'skill' | 'plugin';
  label: string;
  title: string;
  enabled: boolean;
  iconUrl: string | null;
  hasUpdate: boolean;
}

/** One sidebar group with its already-folded entries and expand label. */
export interface SidebarGroupView {
  key: string;
  label: string;
  entries: SidebarEntryView[];
  expanded: boolean;
  expandLabel: string | null;
  listId: string;
}

/** Props of {@link SidebarNavigation}. */
export interface SidebarNavigationProps {
  compact: boolean;
  hidden: boolean;
  loading: boolean;
  navigationLabel: string;
  loadingText: string;
  searchEmptyText: string;
  updateLabel: string;
  showSearchEmpty: boolean;
  footer: ReactNode | null;
  search: SidebarSearchProps;
  groups: SidebarGroupView[];
  selectedId: string | null;
  onSelect: (entry: SidebarEntryView) => void;
  onToggleGroup: (key: string) => void;
  listRef: Ref<HTMLDivElement>;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
  sidebarWidth: number;
  resizeLabel: string;
  onResizeSidebar: (width: number) => void;
}

/**
 * One 20px entry icon: upstream image (18px, contain, no-referrer), package artwork or
 * the skill's letter tile.
 * @param props - the entry.
 * @returns the icon slot.
 */
function EntryIcon({ entry }: { entry: SidebarEntryView }): ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const candidate = typeof entry.iconUrl === 'string' && entry.iconUrl !== '' ? entry.iconUrl : null;
  const url = candidate !== null && failedUrl !== candidate ? candidate : null;
  if (url !== null) {
    return (
      <span className={cn('entryIcon')}>
        <img
          className={cn('entryIconImg')}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
        />
      </span>
    );
  }
  if (entry.kind === 'plugin') {
    return <span className={cn('entryIcon')}><PluginArtworkDefault size={22} /></span>;
  }
  const avatar = avatarOf(entry.title ?? entry.label ?? '');
  return (
    <span className={cn('entryIcon')}>
      <span
        className={cn('entryLetter')}
        style={{ '--skc-avatar-bg': avatar.bg, '--skc-avatar-ink': avatar.ink } as CSSProperties}
        aria-hidden="true"
      >
        {avatar.letter}
      </span>
    </span>
  );
}

/**
 * Render the grouped sidebar shell (search header, scroll list, groups, resize handle).
 * @param props - view models, labels and callbacks.
 * @returns the sidebar shell.
 */
export function SidebarNavigation({
  compact,
  hidden,
  loading,
  navigationLabel,
  loadingText,
  searchEmptyText,
  updateLabel,
  showSearchEmpty,
  footer,
  search,
  groups,
  selectedId,
  onSelect,
  onToggleGroup,
  listRef,
  onScroll,
  sidebarWidth,
  resizeLabel,
  onResizeSidebar,
}: SidebarNavigationProps): ReactElement {
  return (
    <div className={cn('navigationShell')} data-mobile={compact || undefined} hidden={hidden}>
      <nav className={cn('navigation')} data-mobile={compact || undefined} aria-label={navigationLabel} aria-busy={loading}>
        <SidebarSearchField {...search} />
        <div
          ref={listRef}
          className={cn('scrollList')}
          data-skc-sidebar-scroll=""
          onScroll={onScroll}
        >
          {loading ? (
            <p className={cn('sidebarLoading')} role="status">{loadingText}</p>
          ) : null}
          {showSearchEmpty ? (
            <p className={cn('searchEmpty')} role="status">{searchEmptyText}</p>
          ) : null}
          {!loading && groups.map((group) => (
            <section className={cn('group')} key={group.key} data-skc-sidebar-group={group.key}>
              <div className={cn('groupHeader')}>
                <h2 className={cn('groupTitle')}>{group.label}</h2>
              </div>
              <div className={cn('entries')} id={group.listId}>
                {group.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn('entryRow')}
                    data-enabled={entry.enabled}
                    data-selected={selectedId === entry.id || undefined}
                  >
                    <button
                      type="button"
                      className={cn('entry')}
                      aria-label={entry.label}
                      aria-current={selectedId === entry.id ? 'page' : undefined}
                      onClick={() => onSelect(entry)}
                    >
                      <EntryIcon entry={entry} />
                      <span className={cn('entryTitle')}>
                        <span className={cn('entryLabel')}>{entry.label}</span>
                      </span>
                      {entry.hasUpdate ? (
                        <span className={cn('updateDot')} role="img" aria-label={updateLabel} />
                      ) : null}
                      {compact ? <IconChevronRightOutlineRegular size={16} aria-hidden="true" /> : null}
                    </button>
                  </div>
                ))}
              </div>
              {group.expandLabel === null ? null : (
                <button
                  type="button"
                  className={cn('expand')}
                  aria-expanded={group.expanded}
                  aria-controls={group.listId}
                  onClick={() => onToggleGroup(group.key)}
                >
                  {group.expandLabel}
                </button>
              )}
            </section>
          ))}
          {!loading && footer !== null ? <p className={cn('footer')}>{footer}</p> : null}
        </div>
      </nav>
      {!compact ? (
        <SidebarResizeHandle width={sidebarWidth} label={resizeLabel} onResize={onResizeSidebar} />
      ) : null}
    </div>
  );
}

/** Props of {@link MasterDetail}. */
export interface MasterDetailProps {
  compact: boolean;
  sidebarWidth: number;
  sidebar: ReactNode;
  detail: ReactNode;
}

/**
 * The two-column workspace grid.
 * @param props - compact flag, width and the two columns.
 * @returns the workspace element.
 */
export function MasterDetail({ compact, sidebarWidth, sidebar, detail }: MasterDetailProps): ReactElement {
  return (
    <div
      className={cn('workspace')}
      data-compact={compact || undefined}
      style={{ '--skc-mine-sidebar-width': `${sidebarWidth}px` } as CSSProperties}
    >
      {sidebar}
      {detail}
    </div>
  );
}

/** Props of {@link DetailPane}. */
export interface DetailPaneProps {
  hidden: boolean;
  paneRef: Ref<HTMLDivElement>;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

/**
 * The detail column (its own scroller on desktop, hidden on compact when nothing is selected).
 * @param props - hidden flag, ref, scroll handler and content.
 * @returns the detail pane element.
 */
export function DetailPane({ hidden, paneRef, onScroll, children }: DetailPaneProps): ReactElement {
  return (
    <div
      className={cn('detailPane')}
      ref={paneRef}
      hidden={hidden}
      onScroll={onScroll}
    >
      {children}
    </div>
  );
}

/** Props of {@link MobileBackBar}. */
export interface MobileBackBarProps {
  label: string;
  onClick: () => void;
}

/**
 * The compact layout's back bar above the detail content.
 * @param props - button label and click handler.
 * @returns the back bar.
 */
export function MobileBackBar({ label, onClick }: MobileBackBarProps): ReactElement {
  return (
    <div className={cn('mobileBar')}>
      <button
        type="button"
        className={cn('back')}
        onClick={onClick}
      >
        <IconChevronLeftOutlineMedium size={18} aria-hidden="true" />
        <span>{label}</span>
      </button>
    </div>
  );
}

/** A frameless, token-driven skill illustration; static markup, no user input. */
function WelcomeIllustration(): ReactElement {
  return (
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect x="14" y="26" width="48" height="48" rx="10" fill="var(--dsw-alias-bg-layer-2)" />
      <rect x="14.25" y="26.25" width="47.5" height="47.5" rx="9.75" stroke="var(--dsw-alias-border-l3)" strokeWidth=".5" />
      <rect x="34" y="18" width="48" height="48" rx="10" fill="var(--dsw-alias-bg-layer-2)" />
      <rect x="34.25" y="18.25" width="47.5" height="47.5" rx="9.75" stroke="var(--dsw-alias-border-l3)" strokeWidth=".5" />
      <path d="M43 34h24M43 43h30M43 52h19" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="69" cy="56" r="7" fill="var(--dsw-alias-bg-layer-2)" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="1.5" />
      <path d="M69 52.5v7M65.5 56h7" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Props of {@link WelcomeSurface}. */
export interface WelcomeSurfaceProps {
  state: 'select' | 'empty';
  title: string;
  hint: string;
}

/**
 * The installed workspace's empty right pane: a centered welcome state.
 * @param props - state, title and hint.
 * @returns the welcome surface.
 */
export function WelcomeSurface({ state, title, hint }: WelcomeSurfaceProps): ReactElement {
  return (
    <div className={cn('welcome')} data-skc-welcome={state}>
      <span className={cn('welcomeArtwork')} aria-hidden="true">
        <WelcomeIllustration />
      </span>
      <h2 className={cn('welcomeTitle')}>{title}</h2>
      <p className={cn('welcomeHint')}>{hint}</p>
    </div>
  );
}
