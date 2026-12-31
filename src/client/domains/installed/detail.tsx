/**
 * The installed-tab detail surfaces in one module: the unified skill detail, the builtin
 * provider detail, the empty-pane welcome state and the two shared controls.
 */
import { useEffect, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { Check, DetailData, MarketSourceDescriptor, RowRuntime, SkillRow, Translate, UpdateRunResult, UpdateStep } from '../../shared/types.ts';
import type { PluginBlock } from './model.ts';

/** Props of the unified installed-skill detail. */
interface InstalledDetailProps {
  detail: DetailData | null;
  row: SkillRow | null | undefined;
  rows: Map<string, RowRuntime> | null | undefined;
  t: Translate;
  status: string;
  check?: Check | null;
  updating?: boolean;
  deleting?: boolean;
  iconUrl?: string | null;
  title: string;
  expanded?: boolean;
  updateTarget?: string | null;
  deleteOpen?: boolean;
  onRetry?: () => void;
  onToggle?: (row: SkillRow, enabled: boolean) => void;
  onCheck?: (row: SkillRow) => void;
  onUpdate?: (row: SkillRow, to: string, onStep?: (step: UpdateStep) => void) => Promise<UpdateRunResult> | UpdateRunResult;
  onExpand?: (next: boolean) => void;
  onUpdatePrompt?: (target: string | null) => void;
  onDeletePrompt?: (open: boolean) => void;
  onDelete?: (row: SkillRow) => void;
  origin?: string | null;
  onBackToMarket?: () => void;
  sources?: MarketSourceDescriptor[];
  sourcesLoaded?: boolean;
}
import {
  Button,
  DetailDocument,
  FailureNotice,
  Menu,
  MenuItemButton,
  StateDot,
  Tag,
  Switch,
  PluginArtworkDefault,
  detailDocumentState,
  useDetailDocumentLabels,
  useRetryNotice,
  IconCheckOutlineRegular,
  IconArrowBigUpOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronLeftOutlineMedium,
  IconCloseOutlineRegular,
  IconDownloadOutlineRegular,
  IconEllipsisOutlineRegular,
  IconLinkOutlineRegular,
  IconRefreshOutlineRegular,
  IconTrashOutlineRegular,
  IconDisableOutlineRegular,
  IconEnableFillMedium,
} from '../../host-shell/primitives.ts';
import { DetailFrame, DetailHero, DetailRailSection } from '../../host-shell/detail-shell.tsx';
import { WelcomeSurface } from '../../host-shell/master-detail.tsx';
import { IconTile } from '../../host-shell/discover-shell.tsx';
import { MarkdownBoundary } from '../../shared/markdown.tsx';
import { UpdateConfirm } from '../market/confirm.tsx';
import { DeleteConfirm } from './dialogs.tsx';
import { cn } from '../../styles.ts';
import {
  clockText,
  dateText,
  deletable,
  identityOf,
  isPending,
  newerVersions,
  rowKey,
  sourceKnown,
  switchMode,
  verdictOf,
} from './model.ts';
import { sourceNameOf } from '../market/model.ts';
import { safeExternalUrl } from '../../shared/workspace.ts';

/** The glyph inside one circular version mark. */
function VersionGlyph({ tone, children }: { tone: string; children: ReactNode }): ReactNode {
  return <span className={cn('detailVersionMark')} data-tone={tone} aria-hidden="true">{children}</span>;
}

/**
 * The unified installed-skill detail: hero identity + actions, a direct skill description
 * document, and a normal-flow metadata/version rail. On a narrow container (<=740px,
 * observed with ResizeObserver) the rail becomes a second segmented tab.
 */
/**
 * Render the detail view of one installed skill.
 * @param {object} props - detail state, row, runtime rows, translator, verdict and handlers.
 * @returns {import('react').ReactElement} the detail view.
 */
export function InstalledDetail({
  detail, row, rows, t, status, check = null, updating = false, deleting = false, iconUrl = null,
  title, expanded = false, updateTarget = null, deleteOpen = false, onRetry, onToggle,
  onCheck, onUpdate, onExpand, onUpdatePrompt, onDeletePrompt, onDelete,
  origin = null, onBackToMarket, sources = [], sourcesLoaded = false,
}: InstalledDetailProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const key = row === null || row === undefined ? '' : rowKey(row);

  const documentLabels = useDetailDocumentLabels({
    title: t('detail.documentTitle'),
    loading: t('detail.loading'),
    retry: t('detail.retry'),
    copy: t('markdown.codeCopy'),
    copied: t('markdown.codeCopied'),
    codeBlock: t('markdown.codePlain'),
    wrap: t('markdown.codeWrap'),
    unwrap: t('markdown.codeUnwrap'),
    footnotes: t('markdown.footnotes'),
  });
  const retryNotice = useRetryNotice(
    status === 'error' ? t('detail.error') : undefined,
    status === 'loading',
    () => onRetry?.(),
  );

  useEffect(() => {
    setMenuOpen(false);
  }, [key]);

  if (row === null || row === undefined) {
    return (
      <div className={cn('detail')} data-skc-detail-missing="">
        <FailureNotice message={t('error.E_NOT_FOUND')} />
      </div>
    );
  }

  const data = status === 'ready' ? detail?.data ?? null : null;
  const body = typeof data?.body === 'string' && data.body.trim() !== '' ? data.body : null;
  const rawReason = rows?.get?.(key)?.reason ?? null;
  const reason = typeof rawReason === 'string' && rawReason !== '' ? rawReason : null;
  const mode = switchMode(row);
  const upstream = row.upstream ?? null;
  const version = typeof row.version === 'string' && row.version !== '' ? row.version : null;
  const base = typeof row.realPath === 'string' && row.realPath !== ''
    ? row.realPath
    : (typeof row.path === 'string' && row.path !== '' ? row.path : null);
  const dir = base === null ? null : base.replace(/\/[^/]+$/, '');
  const codeSource = dir === null
    ? null
    : (upstream === null
      ? (row.symlink === true ? `link:${dir}` : dir)
      : (version === null ? `${upstream.owner}/${upstream.slug}` : `${upstream.owner}/${upstream.slug}@${version}`));
  const sourceLabel = upstream !== null
    ? sourceNameOf(upstream.sourceId, sources, upstream.ownerHandle ?? upstream.owner, t)
    : (row.partition === 'builtin' ? t('detail.sourceBuiltin') : t('detail.sourceLocal'));
  const identity = upstream === null ? '' : identityOf(upstream);
  const verdict = identity !== '' && check !== null && check.key === identity ? check : null;
  const busy = verdict?.busy === true;
  const sourceRemoved = upstream !== null && !sourceKnown(upstream.sourceId, sources, sourcesLoaded);
  const face = version === null ? 'failed' : (sourceRemoved ? 'removed' : verdictOf(verdict, version));
  const candidate = typeof verdict?.candidate === 'string' ? verdict.candidate : '';
  const updateLabel = t('detail.upgradeTo', { version: candidate });
  const newer = newerVersions(verdict?.versions ?? [], version, verdict?.total ?? 0);
  const checkedAt = clockText(typeof verdict?.at === 'number' && Number.isFinite(verdict.at) ? verdict.at : null);
  const candidateEntry = Array.isArray(verdict?.versions)
    ? verdict.versions.find((entry) => entry?.version === candidate) ?? null
    : null;
  const candidateDate = candidateEntry !== null
    && typeof candidateEntry.publishedAt === 'number'
    && Number.isFinite(candidateEntry.publishedAt)
    ? dateText(candidateEntry.publishedAt)
    : '';
  const subText = face === 'removed'
    ? ''
    : face === 'upToDate'
    ? (checkedAt === '' ? '' : t('detail.checkedAt', { time: checkedAt }))
    : (face === 'available'
      ? (candidateDate !== ''
        ? t('detail.publishedAt', { date: candidateDate })
        : (checkedAt === '' ? '' : t('detail.checkedAt', { time: checkedAt })))
      : '');
  const faceText = face === 'removed'
    ? t('detail.sourceRemoved')
    : face === 'upToDate'
    ? t('detail.upToDate')
    : (face === 'available'
      ? t('detail.newerVersion', { version: candidate })
      : (face === 'offline'
        ? t('detail.checkOffline')
        : (face === 'failed' ? t('detail.checkFailed') : t('detail.checking'))));
  const markTone = face === 'removed'
    ? 'error'
    : face === 'upToDate'
    ? 'success'
    : (face === 'available'
      ? 'info'
      : (face === 'offline' || face === 'failed' ? 'error' : 'neutral'));
  const markGlyph = face === 'removed'
    ? <IconCloseOutlineRegular size={14} />
    : face === 'upToDate'
    ? <IconCheckOutlineRegular size={14} />
    : (face === 'available'
      ? <IconDownloadOutlineRegular size={14} />
      : (face === 'offline' || face === 'failed'
        ? <IconCloseOutlineRegular size={14} />
        : <StateDot state="ongoing" size={14} />));
  const showUpdate = face === 'available' && candidate !== '' && row.symlink !== true;
  const canUninstall = deletable(row);
  const directUninstall = canUninstall && reason !== null;
  const repoUrl = safeExternalUrl(data?.repoUrl);
  const showVersion = upstream !== null && row.symlink !== true;
  // `removed` keeps the "check again" button: clicking it explains the source is gone
  // instead of hiding the only control that could tell the reader.
  const isRefused = face === 'failed' || face === 'offline';
  const unfolds = newer.count > 0;
  const expandedVersion = expanded && unfolds;
  const sourceId = upstream?.sourceId ?? '';

  let document;
  if (status === 'error') {
    document = (
      <FailureNotice
        message={retryNotice.message ?? t('detail.error')}
        retryLabel={t('detail.retry')}
        retryBusy={retryNotice.retryBusy}
        retryFailed={retryNotice.retryFailed}
        onRetry={retryNotice.onRetry}
      />
    );
  } else if (status === 'loading') {
    document = detail?.showSkeleton === false ? null : (
      <div className={cn('detailDocumentLoading')}>
        <DetailDocument
          state={detailDocumentState({ status: 'loading' })}
          labels={documentLabels}
          onRetry={() => onRetry?.()}
        />
      </div>
    );
  } else if (body === null) {
    document = <p className={cn('detailNoBody')}>{t('detail.noBody')}</p>;
  } else {
    document = (
      <MarkdownBoundary text={body} fallback={<p className={cn('detailBody')}>{body}</p>}>
        <DetailDocument
          state={detailDocumentState({ status: 'ready', markdown: body })}
          labels={documentLabels}
          onRetry={() => onRetry?.()}
        />
      </MarkdownBoundary>
    );
  }

  const versionBlock = showVersion ? (
    <DetailRailSection versionFace={face}>
      <div className={cn('detailVersionHead')}>
        <h3 className={cn('detailRailTitle')}>{t('detail.sectionVersion')}</h3>
        <span className={cn('detailVersionSpacer')} />
        {isRefused ? null : (
          <Button
            variant="ghost"
            size="sm"
            className={cn('detailRecheck')}
            disabled={busy || updating}
            onClick={() => onCheck?.(row)}
            icon={busy || updating
              ? <StateDot state="ongoing" size={13} />
              : <IconRefreshOutlineRegular size={13} />}
          >
            {t('detail.checkAgain')}
          </Button>
        )}
      </div>
      <div className={cn('detailVersionCard')}>
        {unfolds ? (
          <button
            type="button"
            className={cn('detailVersionRow')}
            aria-expanded={expandedVersion}
            onClick={() => onExpand?.(!expanded)}
          >
            <VersionGlyph tone={markTone}>{markGlyph}</VersionGlyph>
            <span className={cn('detailVersionText')}>
              <span className={cn('detailVersionTitle')}>{faceText}</span>
              {subText === '' ? null : <span className={cn('detailCheckedAt')}>{subText}</span>}
            </span>
            <span className={cn('detailVersionEnd')}>
              {expandedVersion ? t('detail.collapse') : t(newer.count === 1 ? 'detail.newVersionCountOne' : 'detail.newVersionCount', { count: newer.count })}
              <IconChevronDownOutlineRegular className={cn('detailVersionChevron')} size={14} aria-hidden="true" />
            </span>
          </button>
        ) : (
          <div className={cn('detailVersionRow')} role="status">
            <VersionGlyph tone={markTone}>{markGlyph}</VersionGlyph>
            <span className={cn('detailVersionText')}>
              <span className={cn('detailVersionTitle')}>{faceText}</span>
              {subText === '' ? null : <span className={cn('detailCheckedAt')}>{subText}</span>}
            </span>
          </div>
        )}
        {expandedVersion ? (
          <div className={cn('detailVersionBody')}>
            <ul className={cn('detailVersionList')}>
              {newer.items.map((entry, index) => (
                <li className={cn('detailVersionItem')} key={entry.version}>
                  <div className={cn('detailVersionMain')}>
                    <div className={cn('detailVersionTitleRow')}>
                      <span className={cn('detailVersionNumber')}>{entry.version}</span>
                      {index === 0 ? <Tag tone="neutral">{t('detail.latestTag')}</Tag> : null}
                      {Array.isArray(entry.tags) ? entry.tags.map((tag) => (
                        <Tag key={tag} tone="neutral">{tag}</Tag>
                      )) : null}
                    </div>
                  </div>
                  {Number.isFinite(entry.publishedAt)
                    ? <span className={cn('detailVersionDate')}>{dateText(entry.publishedAt)}</span>
                    : <span className={cn('detailVersionDate')} />}
                  <span className={cn('detailVersionAction')}>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updating || busy}
                      aria-label={t('detail.upgradeTo', { version: entry.version })}
                      onClick={() => onUpdatePrompt?.(entry.version)}
                    >
                      {t('detail.update')}
                    </Button>
                  </span>
                </li>
              ))}
              <li className={cn('detailVersionItem')} key="__installed">
                <div className={cn('detailVersionMain')}>
                  <div className={cn('detailVersionTitleRow')}>
                    <span className={cn('detailVersionNumber')}>{version}</span>
                    <Tag tone="neutral">{t('market.installed')}</Tag>
                  </div>
                </div>
                <span className={cn('detailVersionDate')} />
                <span className={cn('detailVersionAction')} />
              </li>
            </ul>
            {newer.more > 0 ? (
              <p className={cn('detailVersionMore')}>{t('detail.moreNewVersions', { count: newer.more })}</p>
            ) : null}
            <div className={cn('detailVersionMeta')}>
              <dl className={cn('detailVersionFact')}>
                <dt>{t('detail.factRegistry')}</dt>
                <dd>{sourceNameOf(sourceId, sources, upstream?.ownerHandle ?? upstream?.owner, t)}</dd>
              </dl>
              {checkedAt === '' ? null : (
                <dl className={cn('detailVersionFact')}>
                  <dt>{t('detail.factCheckedAt')}</dt>
                  <dd>{checkedAt}</dd>
                </dl>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </DetailRailSection>
  ) : null;

  const rail = (
    <>
      {versionBlock}
      <DetailRailSection>
        {showVersion ? null : <h3 className={cn('detailRailTitle')}>{t('detail.sectionInfo')}</h3>}
        <dl className={cn('detailFacts')}>
          {version === null ? null : (
            <div>
              <dt>{t('detail.factVersion')}</dt>
              <dd><code>{version}</code></dd>
            </div>
          )}
          <div>
            <dt>{t('detail.factSource')}</dt>
            <dd>{sourceLabel}</dd>
          </div>
          {upstream === null ? null : (
            <div>
              <dt>{t('detail.factCodeSource')}</dt>
              <dd><code>{codeSource}</code></dd>
            </div>
          )}
          {dir === null ? null : (
            <div>
              <dt>{t('detail.factInstallPath')}</dt>
              <dd><code>{dir}</code></dd>
            </div>
          )}
          {repoUrl === null ? null : (
            <div>
              <dt>{t('detail.factRepo')}</dt>
              <dd>
                <a className={cn('detailRepoLink')} href={repoUrl} target="_blank" rel="noopener noreferrer">
                  {repoUrl}
                  <IconLinkOutlineRegular size={12} aria-hidden="true" />
                </a>
              </dd>
            </div>
          )}
        </dl>
      </DetailRailSection>
    </>
  );

  const hero = (
    <>
      {origin === 'market' ? (
        <button type="button" className={cn('detailBack')} onClick={() => onBackToMarket?.()}>
          <IconChevronLeftOutlineMedium size={16} aria-hidden="true" />
          <span>{t('market.detailBack')}</span>
        </button>
      ) : null}
      <DetailHero
        icon={(
          <IconTile
            iconUrl={iconUrl}
            title={row.name}
            baseClass="detailHeroIcon"
            imageClass="detailHeroImg"
          />
        )}
        title={title ?? row.name}
        tags={(
          <>
            {version === null ? null : <Tag tone="neutral">{t('market.metaVersion', { version })}</Tag>}
          </>
        )}
        callName={title && title !== row.name ? row.name : null}
        description={row.description === '' ? null : row.description}
      />
      {reason === null ? null : <p className={cn('reason')} role="alert">{reason}</p>}
      <div className={cn('detailActions')}>
        {showUpdate ? (
          <Button
            variant="primary"
            size="md"
            className={cn('detailActionButton')}
            disabled={updating || busy || deleting}
            onClick={() => onUpdatePrompt?.(candidate)}
            aria-label={updateLabel}
            icon={<IconArrowBigUpOutlineRegular size={13} />}
          >
            {updateLabel}
          </Button>
        ) : null}
        {mode === null
          ? (row.readonlyReason === 'symlink' ? <ReadonlyTag row={row} t={t} /> : null)
          : (
            <EnableControl
              row={row}
              t={t}
              pending={isPending(rows, key) || updating || deleting}
              onToggle={onToggle}
              primary={!showUpdate}
            />
          )}
        {directUninstall ? (
          <Button
            variant="outline"
            size="md"
            className={cn('detailDanger', 'detailActionButton')}
            disabled={deleting || updating || busy}
            onClick={() => onDeletePrompt?.(true)}
            aria-label={t('detail.uninstall')}
            icon={deleting
              ? <StateDot state="ongoing" size={13} />
              : <IconTrashOutlineRegular size={13} />}
          >
            {t('detail.uninstall')}
          </Button>
        ) : null}
        {canUninstall && !directUninstall ? (
          <span className={cn('detailSecondaryActions')}>
            <Menu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              align="end"
              portal={typeof document !== 'undefined'}
              autoFocus
              anchor={(
                <Button
                  variant="outline"
                  size="md"
                  className={cn('detailActionButton', 'detailMoreAction')}
                  aria-label={t('detail.moreActions')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  disabled={deleting || updating || busy}
                  onClick={() => setMenuOpen((open) => !open)}
                  onKeyDown={(event: ReactKeyboardEvent<HTMLElement>) => {
                    if (menuOpen || event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    setMenuOpen(true);
                  }}
                >
                  <IconEllipsisOutlineRegular size={16} aria-hidden="true" />
                </Button>
              )}
            >
              <MenuItemButton
                danger
                disabled={deleting || updating || busy}
                icon={<IconTrashOutlineRegular size={16} />}
                onSelect={() => {
                  setMenuOpen(false);
                  onDeletePrompt?.(true);
                }}
              >
                {t('detail.uninstall')}
              </MenuItemButton>
            </Menu>
          </span>
        ) : null}
      </div>
    </>
  );

  const main = (
    <>
      <div className={cn('detailDocument')}>{document}</div>
      {data?.truncated === true ? <p className={cn('marketScope')}>{t('detail.truncated')}</p> : null}
    </>
  );

  return (
    <DetailFrame
      rootAttrs={{ 'data-skc-installed-detail': key }}
      resetKey={key}
      labels={{
        tabsLabel: t('detail.tabsLabel'),
        overviewLabel: t('detail.tabOverview'),
        railLabel: t(showVersion ? 'detail.sectionVersion' : 'detail.sectionInfo'),
      }}
      hero={hero}
      main={main}
      rail={rail}
    >
      {deleteOpen && canUninstall ? (
        <DeleteConfirm
          name={title ?? row.name}
          target={dir ?? ''}
          t={t}
          onCancel={() => onDeletePrompt?.(false)}
          onConfirm={() => onDelete?.(row)}
        />
      ) : null}
      {updateTarget === null ? null : (
        <UpdateConfirm
          key={updateTarget}
          name={title ?? row.name}
          sourceId={upstream?.sourceId ?? ''}
          from={version ?? ''}
          to={updateTarget}
          fromOwner={typeof upstream?.owner === 'string' ? upstream.owner : ''}
          toOwner={typeof verdict?.resolvedOwner === 'string' ? verdict.resolvedOwner : ''}
          t={t}
          onRun={(onStep) => Promise.resolve(onUpdate?.(row, updateTarget, onStep) ?? {
            ok: false,
            code: 'E_UNKNOWN',
            message: '',
            data: null,
            from: version ?? '',
            to: updateTarget,
          })}
          onClose={() => onUpdatePrompt?.(null)}
        />
      )}
    </DetailFrame>
  );
}

/**
 * One builtin provider package's unified detail: the same hero, direct content column and
 * normal-flow metadata rail as a skill detail, with the package's skill rows and their
 * switches in the main column.
 */
/**
 * One builtin skill inside the provider detail.
 * @param {{row: object, t: Function, rows: Map<string, object>, onToggle: Function}} props - row and handlers.
 * @returns {import('react').ReactElement} the information row.
 */
function SkillCallRow({ row, t, rows, onToggle }: { row: SkillRow; t: Translate; rows: Map<string, RowRuntime>; onToggle?: (row: SkillRow, enabled: boolean) => void }) {
  const key = rowKey(row);
  const mode = switchMode(row);
  const pending = isPending(rows, key);
  return (
    <div className={cn('callRow')} data-skc-row={key}>
      <IconTile title={row.name} baseClass="callIcon" imageClass="callIconImg" />
      <div className={cn('callBody')}>
        <p className={cn('callName')}>{row.displayName ?? row.name}</p>
        {row.description === '' ? null : <p className={cn('callDesc')}>{row.description}</p>}
        {row.displayName && row.displayName !== row.name
          ? <p className={cn('callCallName')}>{row.name}</p>
          : null}
      </div>
      <div className={cn('detailCallEnd')}>
          <span className={cn('pluginState')} data-enabled={row.enabled === true}>
            {pending
              ? <StateDot state="ongoing" size={13} />
              : <span className={cn('pluginDot', row.enabled === true ? null : 'pluginDotOff')} aria-hidden="true" />}
            {t(row.enabled === true ? 'plugin.running' : 'plugin.stopped')}
          </span>
        {mode === null
          ? (row.readonlyReason === 'symlink' ? <ReadonlyTag row={row} t={t} /> : null)
          : (
            <Switch
              checked={row.enabled === true}
              disabled={pending}
              label={t(row.enabled === true ? 'row.disable' : 'row.enable', { name: row.name })}
              onChange={(next: boolean) => onToggle?.(row, next)}
            />
          )}
      </div>
    </div>
  );
}

/**
 * Render one builtin package's unified detail.
 * @param {{block: object, t: Function, rows: Map<string, object>, onToggle: Function}} props - block and handlers.
 * @returns {import('react').ReactElement} the detail.
 */
export function PluginDetail({ block, t, rows, onToggle }: { block: PluginBlock; t: Translate; rows: Map<string, RowRuntime>; onToggle?: (row: SkillRow, enabled: boolean) => void }) {
  const running = block.skills.filter((row) => row.enabled === true).length;
  return (
    <DetailFrame
      rootAttrs={{ 'data-skc-plugin-detail': block.provider, 'data-skc-plugin-pkg': block.key }}
      resetKey={block.key}
      labels={{
        tabsLabel: t('detail.tabsLabel'),
        overviewLabel: t('detail.tabOverview'),
        railLabel: t('detail.sectionInfo'),
      }}
      hero={(
        <DetailHero
          icon={(
            <IconTile
              iconUrl={block.iconUrl ?? null}
              title={block.key}
              baseClass="detailHeroIcon"
              imageClass="detailHeroImg"
              artwork={<PluginArtworkDefault size={36} />}
            />
          )}
          title={block.key}
          tags={block.version === null
            ? null
            : <Tag tone="neutral">{t('market.metaVersion', { version: block.version })}</Tag>}
          description={block.description}
        />
      )}
      main={(
        <section className={cn('marketDetailSection')}>
          <div className={cn('sectionHead')}>
            <h3 className={cn('detailRailTitle')}>{t('plugin.skills')}</h3>
            <span className={cn('pluginCount')}>
              {t('plugin.countRunning', { count: block.skills.length, running })}
            </span>
          </div>
          <div className={cn('callList')}>
            {block.skills.map((row) => (
              <SkillCallRow key={row.name} row={row} t={t} rows={rows} onToggle={onToggle} />
            ))}
          </div>
        </section>
      )}
      rail={(
        <DetailRailSection>
          <h3 className={cn('detailRailTitle')}>{t('detail.sectionInfo')}</h3>
          <dl className={cn('detailFacts')}>
            <div>
              <dt>{t('detail.factPackage')}</dt>
              <dd><code>{block.key}</code></dd>
            </div>
            {block.version === null ? null : (
              <div>
                <dt>{t('detail.factVersion')}</dt>
                <dd><code>{block.version}</code></dd>
              </div>
            )}
            <div>
              <dt>{t('detail.factSource')}</dt>
              <dd>{t('detail.sourceBuiltin')}</dd>
            </div>
          </dl>
        </DetailRailSection>
      )}
    />
  );
}

/**
 * The installed workspace's empty right pane: a centered welcome state used both when
 * the library is empty and when skills exist but none is selected yet.
 *
 * The illustration is a static 96x96 layered SVG made only of host tokens, with no
 * user input, no box and no border: three soft overlapping skill cards and a spark.
 */
/**
 * Render the welcome pane.
 * @param {{hasSkills: boolean, t: Function}} props - whether any skill entry exists, and translate.
 * @returns {import('react').ReactElement} the pane.
 */
export function WelcomePane({ hasSkills, t }: { hasSkills: boolean; t: Translate }) {
  const titleKey = hasSkills ? 'welcome.selectTitle' : 'welcome.emptyTitle';
  const hintKey = hasSkills ? 'welcome.selectHint' : 'welcome.emptyHint';
  return (
    <WelcomeSurface
      state={hasSkills ? 'select' : 'empty'}
      title={t(titleKey)}
      hint={t(hintKey)}
    />
  );
}

/**
 * Controls shared by the unified skill detail and the builtin plugin detail.
 *
 * Both surfaces show the same enable/disable switch button (the host 0.4 shape: a
 * Button with role="switch" and an explicit icon) and the same read-only marker for a
 * symlinked skill.
 */
/**
 * The static marker a symlinked skill carries.
 * @param {{row: object, t: Function}} props - the row and the translate function.
 * @returns {import('react').ReactElement} the marker.
 */
export function ReadonlyTag({ row, t }: { row: SkillRow; t: Translate }) {
  return (
    <span className={cn('roTag')} title={t('row.symlinkTitle', { path: row.realPath ?? '' })}>
      <IconLinkOutlineRegular size={12} aria-hidden="true" />
      {t('row.symlinkReadonly')}
    </span>
  );
}

/**
 * The host-shaped enable/disable action: a Button with role="switch", aria-checked and
 * the enabled/disabled icon. The caller decides whether it is the row's one primary
 * action (Update outranks Enable).
 * @param {{row: object, t: Function, pending?: boolean, onToggle: Function,
 *   primary?: boolean, size?: 'sm'|'md', className?: string}} props - row, translate,
 *   busy flag, toggle handler, primary priority and button sizing.
 * @returns {import('react').ReactElement} the action button.
 */
export function EnableControl({
  row, t, pending = false, onToggle, primary = false, size = 'md', className,
}: {
  row: SkillRow | null | undefined;
  t: Translate;
  pending?: boolean;
  onToggle?: (row: SkillRow, enabled: boolean) => void;
  primary?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const enabled = row?.enabled === true;
  const label = t(enabled ? 'detail.disableAction' : 'detail.enableAction');
  const icon = pending
    ? <StateDot state="ongoing" size={13} />
    : (enabled ? <IconDisableOutlineRegular size={13} /> : <IconEnableFillMedium size={13} />);
  return (
    <Button
      variant={primary && !enabled ? 'primary' : 'outline'}
      size={size}
      className={cn('detailActionButton', className)}
      role="switch"
      aria-checked={enabled}
      aria-label={t(enabled ? 'row.disable' : 'row.enable', { name: row?.name ?? '' })}
      aria-busy={pending}
      disabled={pending}
      icon={icon}
      onClick={() => onToggle?.(row as SkillRow, !enabled)}
    >
      {label}
    </Button>
  );
}
