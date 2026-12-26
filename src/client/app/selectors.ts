/**
 * Selectors for the installed page's narrow store subscription.
 *
 * The installed view reads only its own fields plus a projection of the market icons and
 * titles for the rows it draws; market browsing state never enters this slice.
 */
import { rowKey } from '../domains/installed/model.ts';
import { iconUrlFor, marketKeyOf, rowTitleOf } from '../domains/market/model.ts';
import type { AppState } from './runtime.ts';
import type { RefreshProgress } from '../domains/updates/store.ts';
import type { MarketState } from '../domains/market/store.ts';
import type {
  Check, DetailData, ListPayload, RowRuntime, SidebarState,
} from '../shared/types.ts';

/** One row's projected icon and title. */
export interface RowVisual {
  iconUrl: string | null;
  title: string;
}

/** The SkillsPage slice: installed-view state plus the rows' projected visuals. */
export interface SkillsView {
  tab: string;
  status: string;
  payload: ListPayload | null;
  rows: Map<string, RowRuntime>;
  detail: DetailData | null;
  pluginDetail: string | null;
  checks: Record<string, Check>;
  refreshProgress: RefreshProgress | null;
  sidebar: SidebarState;
  visuals: Record<string, RowVisual>;
}

/** The nine slice fields compared by reference; visuals is compared by value. */
const VIEW_FIELDS = ['tab', 'status', 'payload', 'rows', 'detail', 'pluginDetail', 'checks', 'refreshProgress', 'sidebar'];

/**
 * Project the icon and title each payload row will display.
 *
 * Uses only the market caches' entries for identities the installed rows actually carry,
 * so an unrelated icon or title batch does not change this projection.
 * @param {object|null} payload - ListPayload, or null before the first load.
 * @param {Record<string, string>} icons - cached icon URLs by market identity.
 * @param {Record<string, string>} names - cached upstream titles by market identity.
 * @returns {Record<string, {iconUrl: string|null, title: string}>} visuals by row identity.
 */
export function installedVisualsOf(payload: ListPayload | null | undefined, icons: Record<string, string>, names: Record<string, string>): Record<string, RowVisual> {
  const visuals: Record<string, RowVisual> = {};
  const groups = Array.isArray(payload?.groups) ? payload.groups : [];
  for (const group of groups) {
    const rows = Array.isArray(group?.skills) ? group.skills : [];
    for (const row of rows) {
      const upstream = row?.upstream ?? null;
      visuals[rowKey(row)] = {
        iconUrl: upstream === null ? null : iconUrlFor(marketKeyOf(upstream), { icons }),
        title: rowTitleOf(row, { names }),
      };
    }
  }
  return visuals;
}

/**
 * The SkillsPage slice: installed-view state plus the rows' projected visuals.
 * @param {object} state - the page store snapshot.
 * @returns {object} the slice with only the fields the installed view reads.
 */
export function selectSkillsView(state: AppState): SkillsView {
  return {
    tab: state.tab,
    status: state.status,
    payload: state.payload,
    rows: state.rows,
    detail: state.detail,
    pluginDetail: state.pluginDetail,
    checks: state.checks,
    refreshProgress: state.refreshProgress,
    sidebar: state.sidebar,
    visuals: installedVisualsOf(state.payload, state.market.icons, state.market.names),
  };
}

/**
 * Value equality for two `selectSkillsView` slices.
 * @param {object} a - previous slice.
 * @param {object} b - next slice.
 * @returns {boolean} true when all nine fields are identical and the visuals match by value.
 */
export function skillsViewEqual(a: SkillsView | null | undefined, b: SkillsView | null | undefined): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  for (const field of VIEW_FIELDS) {
    if (!Object.is(left[field], right[field])) return false;
  }
  return visualsEqual(a.visuals, b.visuals);
}

/**
 * Compare two visuals maps by key count and entry values.
 * @param {object} a - previous visuals map.
 * @param {object} b - next visuals map.
 * @returns {boolean} true when every row has the same iconUrl and title.
 */
function visualsEqual(a: Record<string, RowVisual> | null | undefined, b: Record<string, RowVisual> | null | undefined): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const left = a[key];
    const right = b[key];
    if (left === right) continue;
    if (left === undefined || right === undefined) return false;
    if (!Object.is(left.iconUrl, right.iconUrl) || !Object.is(left.title, right.title)) return false;
  }
  return true;
}

/**
 * The headless icon loop's slice: the installed payload plus the market caches it reads.
 * @param {object} state - the page store snapshot.
 * @returns {{payload: object|null, market: object}} the sync inputs.
 */
export function selectIconSync(state: AppState): { payload: ListPayload | null; market: MarketState } {
  return { payload: state.payload, market: state.market };
}
