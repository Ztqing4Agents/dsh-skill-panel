/**
 * The unified installed-skill detail: hero identity + actions, a direct skill description
 * document, and a normal-flow metadata/version rail. On a narrow container (<=740px,
 * observed with ResizeObserver) the rail becomes a second segmented tab.
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  Button,
  DetailDocument,
  FailureNotice,
  Menu,
  MenuItemButton,
  SegmentedTabs,
  StateDot,
  Tag,
  detailDocumentState,
  useDetailDocumentLabels,
  useRetryNotice,
  IconCheckOutlineRegular,
  IconChevronLeftOutlineMedium,
  IconEllipsisOutlineRegular,
  IconLinkOutlineRegular,
  IconRefreshOutlineRegular,
  IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { EnableControl, ReadonlyTag } from './detail-controls.jsx';
import { IconTile } from './icon-tile.jsx';
import { MarkdownBoundary } from './markdown.jsx';
import { UpdateConfirm } from './market-confirm.jsx';
import { DeleteConfirm } from './skill-dialogs.jsx';
import { cn } from './styles.js';
import {
  clockText,
  dateText,
  deletable,
  identityOf,
  isPending,
  newerVersions,
  rowKey,
  switchMode,
  verdictOf,
} from './model.js';
import { safeExternalUrl } from './workspace.js';

/** The detail rail becomes a tab when the columns container is this narrow or narrower. */
const NARROW_DETAIL_WIDTH = 740;

/**
 * Render the detail view of one installed skill.
 * @param {object} props - detail state, row, runtime rows, translator, verdict and handlers.
 * @returns {import('react').ReactElement} the detail view.
 */
export function InstalledDetail({
  detail, row, rows, t, status, check = null, updating = false, deleting = false, iconUrl = null,
  title, expanded = false, updateTarget = null, deleteOpen = false, onRetry, onToggle,
  onCheck, onUpdate, onExpand, onUpdatePrompt, onDeletePrompt, onDelete,
  origin = null, onBackToMarket,
}) {
  const tabsId = useId();
  const columnsRef = useRef(null);
  const [compact, setCompact] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');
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
    setDetailTab('overview');
    setMenuOpen(false);
  }, [key]);

  useEffect(() => {
    const node = columnsRef.current;
    if (node === null || node === undefined) return undefined;
    const apply = (width) => {
      if (Number.isFinite(width) && width > 0) setCompact(width <= NARROW_DETAIL_WIDTH);
    };
    const measure = () => {
      try {
        apply(node.getBoundingClientRect?.().width ?? 0);
      } catch {
        // No layout in SSR/node.
      }
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries?.[0]?.contentRect?.width ?? entries?.[0]?.contentRect?.inlineSize;
      if (Number.isFinite(width)) apply(width);
      else measure();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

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
    ? t(`market.source.${upstream.sourceId}`)
    : (row.partition === 'builtin' ? t('detail.sourceBuiltin') : t('detail.sourceLocal'));
  const identity = upstream === null ? '' : identityOf(upstream);
  const verdict = identity !== '' && check !== null && check.key === identity ? check : null;
  const busy = verdict?.busy === true;
  const face = version === null ? 'failed' : verdictOf(verdict, version);
  const candidate = typeof verdict?.candidate === 'string' ? verdict.candidate : '';
  const updateLabel = t(updating ? 'detail.updating' : 'detail.updateTo', { version: candidate });
  const newer = newerVersions(verdict?.versions ?? [], version, verdict?.total ?? 0);
  const checkedAt = clockText(Number.isFinite(verdict?.at) ? verdict.at : null);
  const showAt = (face === 'upToDate' || face === 'available') && checkedAt !== '';
  const faceText = face === 'upToDate'
    ? t('detail.upToDate')
    : (face === 'available'
      ? t('detail.newerVersion', { version: candidate })
      : (face === 'offline'
        ? t('detail.checkOffline')
        : (face === 'failed' ? t('detail.checkFailed') : t('detail.checking'))));
  const showMark = face === 'upToDate';
  const showUpdate = face === 'available' && candidate !== '' && row.symlink !== true;
  const canUninstall = deletable(row);
  const directUninstall = canUninstall && reason !== null;
  const repoUrl = safeExternalUrl(data?.repoUrl);
  const showVersion = upstream !== null && row.symlink !== true;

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
    document = (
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
      <MarkdownBoundary key={body} text={body} fallback={<p className={cn('detailBody')}>{body}</p>}>
        <DetailDocument
          state={detailDocumentState({ status: 'ready', markdown: body })}
          labels={documentLabels}
          onRetry={() => onRetry?.()}
        />
      </MarkdownBoundary>
    );
  }

  const versionBlock = showVersion ? (
    <section className={cn('detailRailSection')} data-skc-version-face={face}>
      <div className={cn('detailVersionHead')}>
        <h3 className={cn('detailRailTitle')}>{t('detail.sectionVersion')}</h3>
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
          {t(updating ? 'detail.updating' : (busy ? 'detail.checking' : 'detail.checkAgain'))}
        </Button>
      </div>
      <div className={cn('detailVersionCard')}>
        <div className={cn('detailVersionRow')}>
          {showMark
            ? <span className={cn('detailVersionMark')} aria-hidden="true"><IconCheckOutlineRegular size={14} /></span>
            : null}
          <div className={cn('detailVersionText')}>
            <p className={cn('detailVersionTitle')}>{faceText}</p>
            {showAt ? <p className={cn('detailCheckedAt')}>{t('detail.checkedAt', { time: checkedAt })}</p> : null}
          </div>
        </div>
      </div>
      {face === 'available' && newer.count > 0 ? (
        <Button
          variant="outline"
          size="sm"
          aria-expanded={expanded}
          onClick={() => onExpand?.(!expanded)}
        >
          {expanded ? t('detail.collapse') : t('detail.newVersionCount', { count: newer.count })}
        </Button>
      ) : null}
      {face === 'available' && expanded ? (
        <ul className={cn('detailVersionList')}>
          {newer.items.map((entry, index) => {
            const current = entry.version === version;
            const offered = index === 0 && entry.version === candidate;
            return (
              <li className={cn('detailVersionItem')} key={entry.version}>
                <span>
                  {t('market.metaVersion', { version: entry.version })}
                  {Number.isFinite(entry.publishedAt)
                    ? <span className={cn('marketScope')}> {t('detail.publishedAt', { date: dateText(entry.publishedAt) })}</span>
                    : null}
                </span>
                {current
                  ? <Tag tone="neutral">{t('market.installed')}</Tag>
                  : (offered
                    ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updating || busy}
                        onClick={() => onUpdatePrompt?.(entry.version)}
                      >
                        {t('detail.updateTo', { version: entry.version })}
                      </Button>
                    )
                    : null)}
              </li>
            );
          })}
          {newer.more > 0 ? (
            <li className={cn('detailVersionItem')}>
              <span className={cn('marketScope')}>{t('detail.moreNewVersions', { count: newer.more })}</span>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  ) : null;

  const rail = (
    <aside className={cn('detailRail')} hidden={compact && detailTab !== 'versions'}>
      {versionBlock}
      <section className={cn('detailRailSection')}>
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
      </section>
    </aside>
  );

  return (
    <div className={cn('detail')} data-skc-installed-detail={key}>
      {origin === 'market' ? (
        <button type="button" className={cn('detailBack')} onClick={() => onBackToMarket?.()}>
          <IconChevronLeftOutlineMedium size={16} aria-hidden="true" />
          <span>{t('market.detailBack')}</span>
        </button>
      ) : null}
      <header className={cn('detailHero')}>
        <IconTile
          iconUrl={iconUrl}
          title={row.name}
          baseClass="detailHeroIcon"
          imageClass="detailHeroImg"
        />
        <div className={cn('detailIdentity')}>
          <div className={cn('detailHeadingRow')}>
            <h3 className={cn('detailTitle')}>{title ?? row.name}</h3>
            {version === null ? null : <Tag tone="neutral">{t('market.metaVersion', { version })}</Tag>}
            {face === 'available' ? <Tag tone="info">{t('row.updateAvailable')}</Tag> : null}
          </div>
          {title && title !== row.name ? <p className={cn('detailCallName')}><code>{row.name}</code></p> : null}
          {row.description === '' ? null : <p className={cn('detailDescription')}>{row.description}</p>}
        </div>
      </header>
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
            icon={updating
              ? <StateDot state="ongoing" size={13} />
              : <IconRefreshOutlineRegular size={13} />}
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
                  onKeyDown={(event) => {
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
      {compact ? (
        <div className={cn('detailSectionNavigation')}>
          <SegmentedTabs
            className={cn('detailTabs')}
            label={t('detail.tabsLabel')}
            value={detailTab}
            onChange={setDetailTab}
            items={[
              { value: 'overview', label: t('detail.tabOverview'), id: `${tabsId}-overview`, panelId: `${tabsId}-overview-panel` },
              { value: 'versions', label: t(showVersion ? 'detail.sectionVersion' : 'detail.sectionInfo'), id: `${tabsId}-versions`, panelId: `${tabsId}-versions-panel` },
            ]}
          />
        </div>
      ) : null}
      <div className={cn('detailColumns')} data-compact={compact || undefined} ref={columnsRef}>
        <div className={cn('detailMain')} hidden={compact && detailTab === 'versions'} role="tabpanel">
          <div className={cn('detailDocument')}>{document}</div>
          {data?.truncated === true ? <p className={cn('marketScope')}>{t('detail.truncated')}</p> : null}
        </div>
        {rail}
      </div>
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
          name={title ?? row.name}
          sourceId={upstream?.sourceId ?? ''}
          from={version ?? ''}
          to={updateTarget}
          target={dir ?? ''}
          fromOwner={typeof upstream?.owner === 'string' ? upstream.owner : ''}
          toOwner={typeof verdict?.resolvedOwner === 'string' ? verdict.resolvedOwner : ''}
          t={t}
          busy={updating}
          onCancel={() => onUpdatePrompt?.(null)}
          onConfirm={async () => {
            const to = updateTarget;
            try {
              await onUpdate?.(row, to);
            } finally {
              onUpdatePrompt?.(null);
            }
          }}
        />
      )}
    </div>
  );
}
