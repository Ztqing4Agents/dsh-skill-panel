/**
 * The market's inline detail view: breadcrumb back, head, facts, overview document and files.
 *
 * The overview is third-party markdown and is rendered through the host primitives
 * `DetailDocument` pipeline (state + labels + MarkdownBoundary fallback), the same unit
 * the installed detail uses. Loading and failure states use `FailureNotice` /
 * `useRetryNotice`; there is no nested scroll frame or duplicate hairline wrapper here.
 */
import {
  DetailDocument,
  FailureNotice,
  Tag,
  detailDocumentState,
  fileSizeText,
  useDetailDocumentLabels,
  useRetryNotice,
  IconChevronLeftOutlineMedium,
} from '../../host-shell/primitives.ts';

import { cn } from '../../styles.ts';
import { InstallAction, MarketIcon } from './card.tsx';
import { detailFacts, marketKeyOf, sourceNameOf } from './model.ts';
import { MarkdownBoundary } from '../../shared/markdown.tsx';
import type { MarketState } from './store.ts';
import type { MarketDetail as MarketDetailState, MarketItem, SkillFile, Translate } from '../../shared/types.ts';

/**
 * A definition-list table of label/value rows, one line per fact.
 * @param {{rows: {label: string, value: string, code?: boolean}[]}} props - the rows.
 * @returns {import('react').ReactElement} the table.
 */
export function FactsTable({ rows }: { rows: Array<{ label: string; value: string; code?: boolean }> }) {
  return (
    <dl className={cn('marketFacts')}>
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.code === true ? <code>{row.value}</code> : row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Render the detail view of one market item.
 * @param {{detail: object, market: object, t: Function, onBack: Function, onRetry: Function,
 *   onInstall: Function, onUpdate?: Function, onOpenInstalled?: Function}} props - detail
 *   state, market state, translate and handlers.
 * @returns {import('react').ReactElement} the detail view.
 */
export function MarketDetail({
  detail, market, t, onBack, onRetry, onInstall, onUpdate, onOpenInstalled,
}: {
  detail: MarketDetailState | null;
  market: MarketState;
  t: Translate;
  onBack: () => void;
  onRetry?: () => void;
  onInstall: (item: MarketItem) => void;
  onUpdate?: (item: MarketItem) => void;
  onOpenInstalled?: (item: MarketItem) => void;
}) {
  const data = detail?.status === 'ready' ? detail.data : null;
  const item = data?.item ?? detail?.item ?? {};
  const title = item.displayName || item.slug || '';
  const overview = typeof data?.overview === 'string' ? data.overview.trim() : '';
  const files = Array.isArray(data?.files) ? data.files : [];
  const documentLabels = useDetailDocumentLabels({
    title: t('market.detailOverview'),
    loading: t('market.detailLoading'),
    retry: t('market.retry'),
    copy: t('markdown.codeCopy'),
    copied: t('markdown.codeCopied'),
    codeBlock: t('markdown.codePlain'),
    wrap: t('markdown.codeWrap'),
    unwrap: t('markdown.codeUnwrap'),
    footnotes: t('markdown.footnotes'),
  });
  const retryNotice = useRetryNotice(
    detail?.status === 'error' ? t('market.detailError') : undefined,
    detail?.status === 'loading',
    () => onRetry?.(),
  );

  let overviewBlock = null;
  if (data !== null) {
    if (overview === '') {
      overviewBlock = <p className={cn('marketScope')}>{t('market.detailNoOverview')}</p>;
    } else {
      overviewBlock = (
        <MarkdownBoundary key={overview} text={overview} fallback={<p className={cn('marketDetailDesc')}>{overview}</p>}>
          <DetailDocument
            state={detailDocumentState({ status: 'ready', markdown: overview })}
            labels={documentLabels}
            onRetry={() => onRetry?.()}
          />
        </MarkdownBoundary>
      );
    }
  }

  return (
    <div className={cn('marketDetail')} data-skc-market-detail={marketKeyOf(item)}>
      <button type="button" className={cn('marketCrumb')} onClick={onBack}>
        <IconChevronLeftOutlineMedium size={16} className={cn('marketCrumbIcon')} aria-hidden="true" />
        <span>{t('market.detailBack')}</span>
      </button>
      <div className={cn('marketDetailHead')}>
        <MarketIcon item={item} title={title} market={market} />
        <div className={cn('marketMain')}>
          <div className={cn('marketTitleRow')}>
            <h3 className={cn('marketDetailTitle')}>{title}</h3>
            {typeof item.version === 'string' && item.version !== ''
              ? <Tag tone="neutral">{t('market.metaVersion', { version: item.version })}</Tag>
              : null}
            <Tag>{sourceNameOf(item.sourceId, market.sources, item.owner, t)}</Tag>
          </div>
        </div>
        <InstallAction
          item={item}
          market={market}
          t={t}
          onInstall={onInstall}
          onUpdate={onUpdate}
          onOpenInstalled={onOpenInstalled}
        />
      </div>
      {detail?.status === 'loading' ? (
        <div className={cn('marketDetailDocument')}>
          <DetailDocument
            state={detailDocumentState({ status: 'loading' })}
            labels={documentLabels}
            onRetry={() => onRetry?.()}
          />
        </div>
      ) : null}
      {detail?.status === 'error' ? (
        <FailureNotice
          message={retryNotice.message ?? t('market.detailError')}
          retryLabel={t('market.retry')}
          retryBusy={retryNotice.retryBusy}
          retryFailed={retryNotice.retryFailed}
          onRetry={retryNotice.onRetry}
        />
      ) : null}
      {data === null ? null : (
        <>
          {overviewBlock === null ? null : (
            <div className={cn('marketDetailDocument')}>{overviewBlock}</div>
          )}
          <FactsTable rows={detailFacts(data, market, t, market?.locale)} />
          {data.nameValid === false
            ? <p className={cn('marketError')}>{t('market.nameInvalidNote')}</p>
            : null}
          <section className={cn('marketDetailSection')}>
            <h4 className={cn('marketSectionTitle')}>{t('market.detailFiles')}</h4>
            {files.length === 0
              ? <p className={cn('marketScope')}>{t('market.detailFilesEmpty')}</p>
              : (
                <ul className={cn('marketFiles')}>
                  {files.map((file: SkillFile) => (
                    <li key={file.path}>
                      <span className={cn('marketFileName')}>{file.path}</span>
                      {Number.isFinite(file.size)
                        ? <span className={cn('marketFileSize')}>{fileSizeText(file.size)}</span>
                        : null}
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </>
      )}
    </div>
  );
}
