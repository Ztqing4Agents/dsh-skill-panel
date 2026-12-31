/**
 * Domain contracts shared by the browser half: the installed catalogue, the market
 * items, the version checks and the update outcomes.
 *
 * Fields are optional wherever the runtime already checks them with `typeof` / null
 * guards, so a partial fixture and a full route answer both type-check. Nothing here
 * emits runtime code.
 */

/** Translate one locale key, with optional `{name}` interpolation parameters. */
export type Translate = (key: string, params?: Record<string, unknown>) => string;

/** The upstream identity a row or market item carries. */
export interface SkillUpstream {
  sourceId: string;
  publisherId?: string;
  ownerHandle?: string;
  owner?: string;
  slug: string;
}

/** One row of the installed catalogue. */
export interface SkillRow {
  name: string;
  description?: string;
  displayName?: string | null;
  provider: string;
  partition: string;
  rule?: string;
  confidence?: string;
  evidence?: string;
  symlink: boolean;
  path: string | null;
  realPath?: string | null;
  enabled: boolean;
  writable: boolean;
  readonlyReason: string | null;
  upstream: SkillUpstream | null;
  version: string | null;
  originPath?: string | null;
  pluginIcon?: string | null;
  pluginVersion?: string | null;
  pluginDescription?: string | null;
  pluginPackage?: string | null;
}

/** One partition of the catalogue. */
export interface SkillGroup {
  key: string;
  skills: SkillRow[];
}

/** The counts line of the catalogue payload. */
export interface Counts {
  total?: number;
  disabled?: number;
  excluded?: number;
  installed?: number;
  local?: number;
  builtin?: number;
}

/** The `list` route payload. */
export interface ListPayload {
  groups: SkillGroup[];
  counts?: Counts;
  complete?: boolean;
  diagnostics?: string[];
  cwd?: string;
  excluded?: number;
}

/** The toast notice shared by the installed and market slices. */
export interface Notice {
  kind: string;
  name?: string;
  path?: string;
  version?: string;
  code?: string;
  message?: string;
  seq: number;
}

/** One file entry of a skill content answer. */
export interface SkillFile {
  path: string;
  size: number;
}

/** The `detail` route payload. */
export interface SkillContent {
  name?: string;
  description?: string;
  body?: string | null;
  files?: SkillFile[] | null;
  filesTruncated?: boolean;
  size?: number | null;
  truncated?: boolean;
  repoUrl?: string | null;
}

/** The open detail view. */
export interface DetailData {
  key: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: SkillContent | null;
  code: string | null;
  /** False during the silent cold-open wait before the delayed skeleton is published. */
  showSkeleton?: boolean;
}

/** Per-row write state, keyed by `provider#name`. */
export interface RowRuntime {
  pending: boolean;
  reason: string | null;
}

/** The sidebar's remembered view state. */
export interface SidebarState {
  query: string;
  expandedGroups: string[];
  scrollTop: number;
}

/** One version entry of `market/versions`. */
export interface MarketVersion {
  version: string;
  publishedAt?: number | null;
  tags?: string[];
}

/** One version-check verdict. */
export interface Check {
  key: string;
  phase: string;
  busy?: boolean;
  candidate?: string | null;
  latest?: string | null;
  installed?: string | null;
  versions?: MarketVersion[];
  total?: number;
  at?: number | null;
  reason?: string | null;
  resolvedOwner?: string;
}

/** One market item: list row, detail item or installed-row upstream. */
export interface MarketItem {
  id?: string;
  sourceId?: string;
  owner?: string;
  slug?: string;
  publisherId?: string;
  displayName?: string;
  version?: string | null;
  iconUrl?: string | null;
  summary?: string;
  description?: string;
  author?: string;
  category?: string | null;
  tags?: string[];
  downloads?: number;
  saves?: number;
  score?: number;
  publishedAt?: number | null;
  updatedAt?: number | null;
  latest?: string | null;
}

/** The query/identity fields of a market route call. */
export interface MarketRef {
  sourceId?: string;
  source?: string;
  owner?: string;
  slug?: string;
  publisherId?: string;
  version?: string | null;
}

/** The market detail's payload (`market/detail` data). */
export interface MarketDetailData {
  item?: MarketItem;
  iconUrl?: string;
  overview?: string;
  declaredName?: string;
  nameValid?: boolean;
  installTo?: string;
  files?: SkillFile[];
  filesComplete?: boolean;
}

/** The inline market detail view. */
export interface MarketDetail {
  id: string;
  item: MarketItem;
  status: string;
  data: MarketDetailData | null;
  code: string | null;
  message?: string | null;
}

/** One installed ledger record as `market/installed` publishes it. */
export interface InstalledRecord {
  name?: string;
  version?: string | null;
  path?: string | null;
  skillFile?: string | null;
  exists?: boolean;
  owner?: string;
  publisherId?: string;
  ownerHandle?: string;
  identity?: string;
}

/** One per-item install/update runtime seat. */
export interface InstallSeat {
  state: string;
  path?: string;
  version?: string | null;
  reason?: string;
  mode?: string;
  seq?: number;
  result?: UpdateRunResult | null;
}

/** What the update routes report when they land. */
export interface AppliedUpdate {
  identity: string;
  name?: string;
  path?: string;
  version: string;
  fromIdentity?: string;
}

/** One source descriptor from `market/bootstrap`. */
export interface MarketSourceDescriptor {
  id: string;
  labelKey?: string;
  label?: string;
  url?: string;
  custom?: boolean;
  hasCategories?: boolean;
  packageKind?: string;
}

/** One custom index source row from `GET market/sources`. */
export interface MarketSourceEntry {
  id: string;
  kind?: 'git' | 'json';
  url: string;
  ref?: string;
  subdir?: string;
  owner?: string;
  label: string;
  address: string;
}

/** One built-in source entry from `GET market/sources` (`builtins`). */
export interface MarketBuiltinEntry {
  id: 'skillhub' | 'clawhub';
  hidden: boolean;
}

/** The `GET market/sources` payload. */
export interface MarketSourcesData {
  sources?: MarketSourceEntry[];
  builtins?: MarketBuiltinEntry[];
  limits?: { maxSources?: number; maxUrl?: number };
}

/** The `POST market/sources` payload. */
export interface MarketSourceAddData {
  source?: MarketSourceEntry;
}

/** The `DELETE market/sources/<id>` payload. */
export interface MarketSourceRemoveData {
  removed?: string;
}

/** The `PATCH market/sources` payload. */
export interface MarketSourcePatchData {
  id: string;
  hidden: boolean;
  builtins?: MarketBuiltinEntry[];
}

/** One category row from `market/bootstrap`. */
export interface MarketCategory {
  key: string;
  name?: string;
  nameEn?: string;
  count?: number | null;
}

/** The `market/bootstrap` payload. */
export interface MarketBootstrapData {
  source?: string;
  sources?: MarketSourceDescriptor[];
  categories?: MarketCategory[];
  categoriesOk?: boolean;
  categoriesStale?: boolean;
  total?: number | null;
  countsOk?: boolean;
}

/** The `market/list` query. */
export interface MarketListQuery {
  source?: string;
  sort?: string;
  category?: string | null;
  keyword?: string;
  cursor?: string | null;
  limit?: number;
  refresh?: boolean;
}

/** One page of `market/list`. */
export interface MarketListPage {
  source?: string;
  sort?: string;
  keyword?: string;
  category?: string | null;
  items?: MarketItem[];
  next: string | null;
  total?: number | null;
}

/** One item of a `market/icons` request. */
export interface MarketIconRequestItem {
  source?: string;
  owner?: string;
  publisherId?: string;
  slug?: string;
}

/** The `market/icons` answer. */
export interface MarketIconsData {
  icons?: Record<string, string | null>;
  names?: Record<string, string | null>;
}

/** The `market/versions` answer. */
export interface MarketVersionsData {
  source?: string;
  owner?: string;
  slug?: string;
  namespace?: string | null;
  resolvedOwner?: string;
  publisherId?: string | null;
  latest?: string | null;
  versions?: MarketVersion[];
  total?: number;
}

/** The `market/update` query. */
export interface MarketUpdateQuery {
  source?: string;
  owner?: string;
  slug?: string;
  version?: string;
  name?: string;
  path?: string;
}

/** The `market/update` answer. */
export interface MarketUpdateResult {
  name?: string;
  path?: string;
  version?: string;
  from?: string | null;
  source?: string;
  owner?: string;
  slug?: string;
  files?: number;
  bytes?: number;
  steps?: UpdateStep[];
}

/** The route's own failure data for an update. */
export interface UpdateFailureData {
  from?: string;
  [key: string]: unknown;
}

/** The real steps the market update reports as it lands. */
export type UpdateStep = 'checking' | 'removing' | 'installing' | 'restoring';

/** The structured outcome of one update run, shared by both entry points. */
export type UpdateRunResult =
  | {
      ok: true;
      version: string;
      from: string;
      to: string;
      steps?: UpdateStep[];
      name?: string;
      path?: string;
      data?: MarketUpdateResult | null;
    }
  | {
      ok: false;
      code: string;
      message: string;
      data?: UpdateFailureData | null;
      steps?: UpdateStep[];
      from: string;
      to: string;
    };

/** The `market/install` answer. */
export interface MarketInstallResult {
  name?: string;
  path?: string;
  version?: string;
  source?: string;
  owner?: string;
  slug?: string;
  files?: number;
  bytes?: number;
}

/** The `market/installed` answer. */
export interface MarketInstalledData {
  items?: Record<string, InstalledRecord>;
  claims?: Record<string, InstalledRecord>;
  claimsById?: Record<string, InstalledRecord>;
  readable?: boolean;
}

/** The `toggle` answer. */
export interface ToggleResult {
  name?: string;
  enabled?: boolean;
  modelInvocable?: boolean;
  path?: string | null;
}

/** The `provider-toggle` answer. */
export interface ProviderToggleResult {
  provider?: string;
  name?: string;
  disabled?: boolean;
}

/** The `add` answer. */
export interface AddSkillResult {
  name?: string;
  path?: string;
  files?: number;
  bytes?: number;
  source?: string;
  repo?: string | null;
  ref?: string | null;
  commit?: string | null;
}

/** The `remove` answer. */
export interface RemoveSkillResult {
  name?: string;
  dir?: string;
  ledger?: string;
}
