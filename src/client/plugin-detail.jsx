/**
 * One builtin provider package's unified detail: the same hero, direct content column and
 * normal-flow metadata rail as a skill detail, with the package's skill rows and their
 * switches in the main column.
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  PluginArtworkDefault,
  SegmentedTabs,
  StateDot,
  Switch,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { ReadonlyTag } from './detail-controls.jsx';
import { IconTile } from './icon-tile.jsx';
import { cn } from './styles.js';
import { isPending, rowKey, switchMode } from './model.js';

/** The detail rail becomes a tab when the columns container is this narrow or narrower. */
const NARROW_DETAIL_WIDTH = 740;

/**
 * One builtin skill inside the provider detail.
 * @param {{row: object, t: Function, rows: Map<string, object>, onToggle: Function}} props - row and handlers.
 * @returns {import('react').ReactElement} the information row.
 */
function SkillCallRow({ row, t, rows, onToggle }) {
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
              onChange={(next) => onToggle?.(row, next)}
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
export function PluginDetail({ block, t, rows, onToggle }) {
  const running = block.skills.filter((row) => row.enabled === true).length;
  const tabsId = useId();
  const columnsRef = useRef(null);
  const [compact, setCompact] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');

  useEffect(() => {
    setDetailTab('overview');
  }, [block.key]);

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

  return (
    <div className={cn('detail')} data-skc-plugin-detail={block.provider} data-skc-plugin-pkg={block.key}>
      <header className={cn('detailHero')}>
        <IconTile
          iconUrl={block.iconUrl ?? null}
          title={block.key}
          baseClass="detailHeroIcon"
          imageClass="detailHeroImg"
          artwork={<PluginArtworkDefault size={36} />}
        />
        <div className={cn('detailIdentity')}>
          <div className={cn('detailHeadingRow')}>
            <h3 className={cn('detailTitle')}>{block.key}</h3>
            {block.version === null
              ? null
              : <Tag tone="neutral">{t('market.metaVersion', { version: block.version })}</Tag>}
          </div>
          {block.description === null
            ? null
            : <p className={cn('detailDescription')}>{block.description}</p>}
        </div>
      </header>
      {compact ? (
        <div className={cn('detailSectionNavigation')}>
          <SegmentedTabs
            className={cn('detailTabs')}
            label={t('detail.tabsLabel')}
            value={detailTab}
            onChange={setDetailTab}
            items={[
              { value: 'overview', label: t('detail.tabOverview'), id: `${tabsId}-overview`, panelId: `${tabsId}-overview-panel` },
              { value: 'versions', label: t('detail.sectionInfo'), id: `${tabsId}-versions`, panelId: `${tabsId}-versions-panel` },
            ]}
          />
        </div>
      ) : null}
      <div className={cn('detailColumns')} data-compact={compact || undefined} ref={columnsRef}>
        <div className={cn('detailMain')} hidden={compact && detailTab === 'versions'} role="tabpanel">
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
        </div>
        <aside className={cn('detailRail')} hidden={compact && detailTab !== 'versions'}>
          <section className={cn('detailRailSection')}>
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
          </section>
        </aside>
      </div>
    </div>
  );
}
