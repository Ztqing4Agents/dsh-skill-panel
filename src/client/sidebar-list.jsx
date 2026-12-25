/**
 * The installed workspace's left column: grouped skill navigation with real-time search,
 * in-place folding and a draggable width handle.
 *
 * Layout and metrics follow the host 0.4 plugin workspace sidebar; the rows are compact
 * entries (20px icon slot, 18px artwork, no per-row switch) because controls live on the detail.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  IconChevronRightOutlineRegular,
  IconCloseFillRegular,
  IconSearchOutlineRegular,
  PluginArtworkDefault,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { avatarOf } from './avatar.js';
import { cn } from './styles.js';
import { rowKey, toGroups, toPluginBlocks, hasUpdateOf } from './model.js';
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_KEY_STEP,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  clampSidebarWidth,
  collapsedEntries,
  filterEntries,
  normalizeSearch,
} from './workspace.js';

/** Order the sidebar shows its groups in. */
const GROUP_ORDER = ['installed', 'local', 'builtin'];

/** How many entries one group shows while folded. */
const FOLD_LIMIT = 10;

/**
 * Build the searchable entry list for one group.
 * @param {{key: string, skills: object[]}} group - model group.
 * @param {{t: Function, visuals: Record<string, object>, checks: Record<string, object>}} context - labels and row visuals.
 * @returns {object[]} entries in payload order.
 */
function skillEntriesOf(group, { t, visuals, checks }) {
  return group.skills.map((row) => {
    const key = rowKey(row);
    const visual = visuals?.[key] ?? {};
    const title = typeof visual.title === 'string' && visual.title !== '' ? visual.title : row.name;
    const upstream = row.upstream ?? null;
    const source = upstream === null
      ? ''
      : [upstream.sourceId, t(`market.source.${upstream.sourceId}`), upstream.owner, upstream.slug].join(' ');
    return {
      id: key,
      kind: 'skill',
      row,
      label: title,
      title,
      description: typeof row.description === 'string' ? row.description : '',
      enabled: row.enabled !== false,
      iconUrl: visual.iconUrl ?? null,
      hasUpdate: hasUpdateOf(row, checks),
      searchText: [title, row.name, row.displayName ?? '', row.description ?? '', row.pluginPackage ?? '', source].join(' '),
    };
  });
}

/**
 * Build the sidebar groups (installed → local → builtin) from the payload.
 * @param {{payload: object|null, visuals?: object, checks?: object, t: Function}} input - data.
 * @returns {{key: string, label: string, entries: object[]}[]} three groups in display order.
 */
export function buildSidebarGroups({ payload, visuals = {}, checks = {}, t }) {
  const groups = toGroups(payload);
  const byKey = new Map(groups.map((group) => [group.key, group]));
  return GROUP_ORDER.map((key) => {
    if (key === 'builtin') {
      const blocks = toPluginBlocks(byKey.get('builtin'));
      const entries = blocks.map((block) => ({
        id: `plugin:${block.key}`,
        kind: 'plugin',
        block,
        label: block.key,
        title: block.key,
        description: block.description ?? '',
        enabled: true,
        iconUrl: block.iconUrl ?? null,
        hasUpdate: false,
        searchText: [
          block.key,
          block.provider,
          block.description ?? '',
          ...block.skills.flatMap((row) => [row.name, row.displayName ?? '', row.description ?? '', row.pluginPackage ?? '']),
        ].join(' '),
      }));
      return { key, label: t(`group.${key}`), entries };
    }
    return {
      key,
      label: t(`group.${key}`),
      entries: skillEntriesOf(byKey.get(key) ?? { key, skills: [] }, { t, visuals, checks }),
    };
  });
}

/**
 * One 20px entry icon: upstream image (18px, contain, no-referrer), package artwork or
 * the skill's letter tile.
 * @param {{entry: object}} props - the entry.
 * @returns {import('react').ReactElement} the icon slot.
 */
function EntryIcon({ entry }) {
  const [failedUrl, setFailedUrl] = useState(null);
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
        style={{ '--skc-avatar-bg': avatar.bg, '--skc-avatar-ink': avatar.ink }}
        aria-hidden="true"
      >
        {avatar.letter}
      </span>
    </span>
  );
}

/**
 * The vertical resize handle on the sidebar's trailing edge.
 * @param {{width: number, label: string, onResize: Function}} props - current width,
 *   accessible label and resize callback.
 * @returns {import('react').ReactElement} the separator.
 */
export function SidebarResizeHandle({ width, label, onResize }) {
  const drag = useRef(null);
  const resizeRef = useRef(onResize);
  resizeRef.current = onResize;
  const stop = useCallback(() => {
    const state = drag.current;
    if (state === null) return;
    drag.current = null;
    if (state.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.frame);
    try {
      if (state.element?.hasPointerCapture?.(state.id)) state.element.releasePointerCapture(state.id);
    } catch {
      // Pointer capture may already be gone.
    }
  }, []);
  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback((event) => {
    if (event.button !== 0 || drag.current !== null) return;
    event.preventDefault?.();
    try {
      event.currentTarget?.setPointerCapture?.(event.pointerId);
    } catch {
      // A synthetic event may not carry a real pointer id.
    }
    drag.current = {
      element: event.currentTarget,
      id: event.pointerId,
      startX: event.clientX,
      startWidth: width,
      latestX: event.clientX,
      frame: null,
    };
  }, [width]);

  const onPointerMove = useCallback((event) => {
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

  const onPointerUp = useCallback((event) => {
    const state = drag.current;
    if (state === null || state.id !== event.pointerId) return;
    if (event.clientX !== state.startX) {
      resizeRef.current(clampSidebarWidth(state.startWidth + (event.clientX - state.startX)));
    }
    stop();
  }, [stop]);

  const onPointerCancel = useCallback((event) => {
    if (drag.current?.id === event.pointerId) stop();
  }, [stop]);

  const onKeyDown = useCallback((event) => {
    const targets = {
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

/**
 * Render the grouped sidebar list.
 * @param {{t: Function, payload?: object|null, visuals?: object, checks?: object,
 *   selected?: string|null, onSelect?: Function, compact?: boolean, loading?: boolean,
 *   hidden?: boolean, sidebarWidth?: number, onResizeSidebar?: Function}} props - state and handlers.
 * @returns {import('react').ReactElement} the sidebar shell.
 */
export function SidebarList({
  t,
  payload = null,
  visuals = {},
  checks = {},
  selected = null,
  onSelect,
  compact = false,
  loading = false,
  hidden = false,
  sidebarWidth = SIDEBAR_DEFAULT,
  onResizeSidebar = () => {},
  footer = null,
  sidebarListRef = null,
  sidebarState = null,
  onSidebarState = () => {},
}) {
  const [query, setQuery] = useState(() => (typeof sidebarState?.query === 'string' ? sidebarState.query : ''));
  const [expandedGroups, setExpandedGroups] = useState(() => new Set(sidebarState?.expandedGroups ?? []));
  const navigationId = useId();
  const ownListRef = useRef(null);
  const listRef = sidebarListRef ?? ownListRef;
  const scrollTopRef = useRef(Number.isFinite(sidebarState?.scrollTop) ? sidebarState.scrollTop : 0);
  const [scrolled, setScrolled] = useState(() => Number.isFinite(sidebarState?.scrollTop) && sidebarState.scrollTop > 0);
  useEffect(() => {
    if (hidden) return;
    const node = listRef.current;
    if (node === null || node === undefined) return;
    const top = Number.isFinite(sidebarState?.scrollTop) ? sidebarState.scrollTop : scrollTopRef.current;
    node.scrollTop = top;
    setScrolled(top > 0);
  }, [hidden]);
  // Re-apply the remembered offset when the store value changes (e.g. restored on remount)
  // without clobbering the user's in-flight scroll position with an older prop value.
  useEffect(() => {
    if (hidden) return;
    const node = listRef.current;
    if (node === null || node === undefined) return;
    if (!Number.isFinite(sidebarState?.scrollTop)) return;
    if (node.scrollTop !== sidebarState.scrollTop) {
      node.scrollTop = sidebarState.scrollTop;
      setScrolled(sidebarState.scrollTop > 0);
    }
  }, [sidebarState?.scrollTop, hidden]);
  const setQueryAndRemember = useCallback((next) => {
    setQuery(next);
    onSidebarState({ query: next });
  }, [onSidebarState]);
  const toggleGroup = useCallback((groupKey) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      onSidebarState({ expandedGroups: [...next] });
      return next;
    });
  }, [onSidebarState]);
  const groups = buildSidebarGroups({ payload, visuals, checks, t });
  const needle = normalizeSearch(query);
  const searching = needle !== '';
  const visibleGroups = groups
    .map((group) => ({ ...group, entries: searching ? filterEntries(group.entries, query) : group.entries }))
    .filter((group) => group.entries.length > 0);
  const width = clampSidebarWidth(sidebarWidth);

  return (
    <div className={cn('navigationShell')} data-mobile={compact || undefined} hidden={hidden}>
      <nav className={cn('navigation')} data-mobile={compact || undefined} aria-label={t('sidebar.navigation')} aria-busy={loading}>
        <div className={cn('searchHeader')} data-scrolled={scrolled || undefined}>
          <div className={cn('searchField')}>
            <span className={cn('searchLeading')} aria-hidden="true"><IconSearchOutlineRegular size={11} /></span>
            <input
              className={cn('searchInput')}
              type="text"
              role="searchbox"
              value={query}
              disabled={loading}
              placeholder={t('sidebar.searchPlaceholder')}
              aria-label={t('sidebar.searchLabel')}
              onChange={(event) => setQueryAndRemember(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault?.();
                  setQueryAndRemember('');
                }
              }}
            />
            {query.length > 0 ? (
              <button
                type="button"
                className={cn('searchClear')}
                disabled={loading}
                aria-label={t('sidebar.searchClear')}
                onMouseDown={(event) => event.preventDefault?.()}
                onClick={() => setQueryAndRemember('')}
              >
                <IconCloseFillRegular size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <div
          ref={listRef}
          className={cn('scrollList')}
          data-skc-sidebar-scroll=""
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            scrollTopRef.current = top;
            setScrolled(top > 0);
            onSidebarState({ scrollTop: top });
          }}
        >
          {loading ? (
            <p className={cn('sidebarLoading')} role="status">{t('page.loading')}</p>
          ) : null}
          {!loading && searching && visibleGroups.length === 0 ? (
            <p className={cn('searchEmpty')} role="status">{t('sidebar.searchEmpty')}</p>
          ) : null}
          {!loading && visibleGroups.map((group) => {
            const folded = collapsedEntries(group.entries, selected, FOLD_LIMIT);
            const remaining = group.entries.length - folded.length;
            const expanded = searching || expandedGroups.has(group.key) || group.entries.length <= FOLD_LIMIT;
            const shown = expanded ? group.entries : folded;
            const listId = `${navigationId}-${group.key}`;
            return (
              <section className={cn('group')} key={group.key} data-skc-sidebar-group={group.key}>
                <div className={cn('groupHeader')}>
                  <h2 className={cn('groupTitle')}>{group.label}</h2>
                </div>
                <div className={cn('entries')} id={listId}>
                  {shown.map((entry) => (
                    <div
                      key={entry.id}
                      className={cn('entryRow')}
                      data-enabled={entry.enabled}
                      data-selected={selected === entry.id || undefined}
                    >
                      <button
                        type="button"
                        className={cn('entry')}
                        aria-label={entry.label}
                        aria-current={selected === entry.id ? 'page' : undefined}
                        onClick={() => onSelect?.(entry)}
                      >
                        <EntryIcon entry={entry} />
                        <span className={cn('entryTitle')}>
                          <span className={cn('entryLabel')}>{entry.label}</span>
                        </span>
                        {entry.hasUpdate ? (
                          <span className={cn('updateDot')} role="img" aria-label={t('row.updateAvailable')} />
                        ) : null}
                        {compact ? <IconChevronRightOutlineRegular size={16} aria-hidden="true" /> : null}
                      </button>
                    </div>
                  ))}
                </div>
                {!searching && remaining > 0 ? (
                  <button
                    type="button"
                    className={cn('expand')}
                    aria-expanded={expanded}
                    aria-controls={listId}
                    onClick={() => toggleGroup(group.key)}
                  >
                    {t(expanded ? 'sidebar.collapse' : 'sidebar.expandMore', { count: remaining })}
                  </button>
                ) : null}
              </section>
            );
          })}
          {!loading && !searching && footer !== null ? <p className={cn('footer')}>{footer}</p> : null}
        </div>
      </nav>
      {!compact ? (
        <SidebarResizeHandle width={width} label={t('sidebar.resize')} onResize={onResizeSidebar} />
      ) : null}
    </div>
  );
}
