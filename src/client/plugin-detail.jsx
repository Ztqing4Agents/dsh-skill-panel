/**
 * One builtin provider package's unified detail: the same hero, direct content column and
 * normal-flow metadata rail as a skill detail, with the package's skill rows and their
 * switches in the main column.
 */
import { PluginArtworkDefault, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { EnableControl, ReadonlyTag } from './detail-controls.jsx';
import { IconTile } from './icon-tile.jsx';
import { cn } from './styles.js';
import { isPending, rowKey, switchMode } from './model.js';

/**
 * One builtin skill inside the provider detail.
 * @param {{row: object, t: Function, rows: Map<string, object>, onToggle: Function}} props - row and handlers.
 * @returns {import('react').ReactElement} the information row.
 */
function SkillCallRow({ row, t, rows, onToggle }) {
  const key = rowKey(row);
  const mode = switchMode(row);
  return (
    <div className={cn('callRow')} data-skc-row={key}>
      <IconTile title={row.name} baseClass="callIcon" imageClass="callIconImg" />
      <div className={cn('callBody')}>
        <p className={cn('callName')}>{row.displayName ?? row.name}</p>
        {row.description === '' ? null : <p className={cn('callDesc')}>{row.description}</p>}
      </div>
      <div className={cn('detailCallEnd')}>
        <span className={cn('pluginState')}>
          <span className={cn('pluginDot', row.enabled === true ? '' : 'pluginDotOff')} aria-hidden="true" />
          {t(row.enabled === true ? 'plugin.running' : 'plugin.stopped')}
        </span>
        {mode === null
          ? (row.readonlyReason === 'symlink' ? <ReadonlyTag row={row} t={t} /> : null)
          : (
            <EnableControl
              row={row}
              t={t}
              pending={isPending(rows, key)}
              onToggle={onToggle}
              size="sm"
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
      <div className={cn('detailColumns')}>
        <div className={cn('detailMain')}>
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
        <aside className={cn('detailRail')}>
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
