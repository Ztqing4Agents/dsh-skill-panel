/**
 * The installed workspace's left column: grouped skill navigation with real-time search,
 * in-place folding and a draggable width handle.
 *
 * The business state (query, folded groups, scroll offsets) lives here; the DOM shell is
 * `host-shell/master-detail.tsx` (`SidebarNavigation`, `SidebarSearchField`,
 * `SidebarResizeHandle`).
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type {
  Check, ListPayload, MarketSourceDescriptor, SidebarState, SkillRow, Translate,
} from '../../shared/types.ts';
import type { PluginBlock } from './model.ts';

/** One row's projected icon and title. */
interface SidebarVisual {
  iconUrl?: string | null;
  title?: string;
}

/** One searchable sidebar entry (skill row or builtin plugin block). */
export interface SidebarEntry {
  id: string;
  kind: 'skill' | 'plugin';
  row?: SkillRow;
  block?: PluginBlock;
  label: string;
  title: string;
  description: string;
  enabled: boolean;
  iconUrl: string | null;
  hasUpdate: boolean;
  searchText: string;
}

/** One sidebar group with its display entries. */
export interface SidebarGroup {
  key: string;
  label: string;
  entries: SidebarEntry[];
}

/** Props of the sidebar list. */
export interface SidebarListProps {
  t: Translate;
  payload?: ListPayload | null;
  visuals?: Record<string, SidebarVisual>;
  checks?: Record<string, Check>;
  selected?: string | null;
  onSelect?: (entry: { kind?: string; row?: SkillRow; block?: { key: string } }) => void;
  compact?: boolean;
  loading?: boolean;
  hidden?: boolean;
  sidebarWidth?: number;
  onResizeSidebar?: (width: number) => void;
  footer?: ReactNode | null;
  sidebarListRef?: RefObject<HTMLDivElement | null> | null;
  sidebarState?: Partial<SidebarState> | null;
  onSidebarState?: (patch: Partial<SidebarState>) => void;
  /** The dynamic source descriptors (custom sources included). */
  sources?: MarketSourceDescriptor[];
  /** Whether the source list has been loaded (fail-open until then). */
  sourcesLoaded?: boolean;
}

import { SidebarNavigation } from '../../host-shell/master-detail.tsx';
import { rowKey, toGroups, toPluginBlocks, hasUpdateOf } from './model.ts';
import { sourceNameOf } from '../market/model.ts';
import {
  SIDEBAR_DEFAULT,
  clampSidebarWidth,
  collapsedEntries,
  filterEntries,
  normalizeSearch,
} from '../../shared/workspace.ts';

export { SidebarResizeHandle } from '../../host-shell/master-detail.tsx';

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
function skillEntriesOf(
  group: { key: string; skills: SkillRow[] },
  { t, visuals, checks, sources, sourcesLoaded }: {
    t: Translate; visuals: Record<string, SidebarVisual>; checks: Record<string, Check>;
    sources?: MarketSourceDescriptor[]; sourcesLoaded?: boolean;
  },
): SidebarEntry[] {
  return group.skills.map((row) => {
    const key = rowKey(row);
    const visual = visuals?.[key] ?? {};
    const title = typeof visual.title === 'string' && visual.title !== '' ? visual.title : row.name;
    const upstream = row.upstream ?? null;
    const source = upstream === null
      ? ''
      : [
        upstream.sourceId,
        sourceNameOf(upstream.sourceId, sources, upstream.ownerHandle ?? upstream.owner, t),
        upstream.ownerHandle ?? '',
        upstream.owner ?? '',
        upstream.slug,
      ].join(' ');
    return {
      id: key,
      kind: 'skill' as const,
      row,
      label: title,
      title,
      description: typeof row.description === 'string' ? row.description : '',
      enabled: row.enabled !== false,
      iconUrl: visual.iconUrl ?? null,
      hasUpdate: hasUpdateOf(row, checks, { sources, sourcesLoaded }),
      searchText: [title, row.name, row.displayName ?? '', row.description ?? '', row.pluginPackage ?? '', source].join(' '),
    };
  });
}

/**
 * Build the sidebar groups (installed → local → builtin) from the payload.
 * @param {{payload: object|null, visuals?: object, checks?: object, t: Function}} input - data.
 * @returns {{key: string, label: string, entries: object[]}[]} three groups in display order.
 */
export function buildSidebarGroups({ payload, visuals = {}, checks = {}, t, sources = [], sourcesLoaded = false }: { payload?: ListPayload | null; visuals?: Record<string, SidebarVisual>; checks?: Record<string, Check>; t: Translate; sources?: MarketSourceDescriptor[]; sourcesLoaded?: boolean }): SidebarGroup[] {
  const groups = toGroups(payload);
  const byKey = new Map(groups.map((group) => [group.key, group]));
  return GROUP_ORDER.map((key) => {
    if (key === 'builtin') {
      const blocks = toPluginBlocks(byKey.get('builtin'));
      const entries = blocks.map((block) => ({
        id: `plugin:${block.key}`,
        kind: 'plugin' as const,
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
      entries: skillEntriesOf(byKey.get(key) ?? { key, skills: [] }, { t, visuals, checks, sources, sourcesLoaded }),
    };
  });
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
  sources = [],
  sourcesLoaded = false,
}: SidebarListProps) {
  const [query, setQuery] = useState(() => (typeof sidebarState?.query === 'string' ? sidebarState.query : ''));
  const [expandedGroups, setExpandedGroups] = useState(() => new Set(sidebarState?.expandedGroups ?? []));
  const navigationId = useId();
  const ownListRef = useRef<HTMLDivElement | null>(null);
  const listRef = sidebarListRef ?? ownListRef;
  const initialScrollTop = typeof sidebarState?.scrollTop === 'number' && Number.isFinite(sidebarState.scrollTop) ? sidebarState.scrollTop : 0;
  const scrollTopRef = useRef(initialScrollTop);
  const [scrolled, setScrolled] = useState(() => initialScrollTop > 0);
  useEffect(() => {
    if (hidden) return;
    const node = listRef.current;
    if (node === null || node === undefined) return;
    const top = typeof sidebarState?.scrollTop === 'number' && Number.isFinite(sidebarState.scrollTop) ? sidebarState.scrollTop : scrollTopRef.current;
    node.scrollTop = top;
    setScrolled(top > 0);
  }, [hidden]);
  // Re-apply the remembered offset when the store value changes (e.g. restored on remount)
  // without clobbering the user's in-flight scroll position with an older prop value.
  useEffect(() => {
    if (hidden) return;
    const node = listRef.current;
    if (node === null || node === undefined) return;
    const saved = sidebarState?.scrollTop;
    if (typeof saved !== 'number' || !Number.isFinite(saved)) return;
    if (node.scrollTop !== saved) {
      node.scrollTop = saved;
      setScrolled(saved > 0);
    }
  }, [sidebarState?.scrollTop, hidden]);
  const setQueryAndRemember = useCallback((next: string) => {
    setQuery(next);
    onSidebarState({ query: next });
  }, [onSidebarState]);
  const toggleGroup = useCallback((groupKey: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      onSidebarState({ expandedGroups: [...next] });
      return next;
    });
  }, [onSidebarState]);
  const groups = buildSidebarGroups({ payload, visuals, checks, t, sources, sourcesLoaded });
  const needle = normalizeSearch(query);
  const searching = needle !== '';
  const visibleGroups = groups
    .map((group) => ({ ...group, entries: searching ? filterEntries(group.entries, query) : group.entries }))
    .filter((group) => group.entries.length > 0);
  const width = clampSidebarWidth(sidebarWidth);
  const viewGroups = visibleGroups.map((group) => {
    const folded = collapsedEntries(group.entries, selected, FOLD_LIMIT);
    const remaining = group.entries.length - folded.length;
    const expanded = searching || expandedGroups.has(group.key) || group.entries.length <= FOLD_LIMIT;
    const shown = expanded ? group.entries : folded;
    return {
      key: group.key,
      label: group.label,
      entries: shown,
      expanded,
      expandLabel: !searching && remaining > 0
        ? t(expanded ? 'sidebar.collapse' : 'sidebar.expandMore', { count: remaining })
        : null,
      listId: `${navigationId}-${group.key}`,
    };
  });

  return (
    <SidebarNavigation
      compact={compact}
      hidden={hidden}
      loading={loading}
      navigationLabel={t('sidebar.navigation')}
      loadingText={t('page.loading')}
      searchEmptyText={t('sidebar.searchEmpty')}
      updateLabel={t('row.updateAvailable')}
      showSearchEmpty={!loading && searching && visibleGroups.length === 0}
      footer={searching ? null : footer}
      search={{
        query,
        disabled: loading,
        scrolled,
        placeholder: t('sidebar.searchPlaceholder'),
        label: t('sidebar.searchLabel'),
        clearLabel: t('sidebar.searchClear'),
        onChange: (value) => setQueryAndRemember(value),
        onClear: () => setQueryAndRemember(''),
        onKeyDown: (event) => {
          if (event.key === 'Escape') {
            event.preventDefault?.();
            setQueryAndRemember('');
          }
        },
      }}
      groups={viewGroups}
      selectedId={selected}
      onSelect={(entry) => onSelect?.(entry as unknown as { kind?: string; row?: SkillRow; block?: { key: string } })}
      onToggleGroup={toggleGroup}
      listRef={listRef}
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop;
        scrollTopRef.current = top;
        setScrolled(top > 0);
        onSidebarState({ scrollTop: top });
      }}
      sidebarWidth={width}
      resizeLabel={t('sidebar.resize')}
      onResizeSidebar={onResizeSidebar}
    />
  );
}
