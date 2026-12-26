/**
 * The unified detail shell shared by the installed-skill detail and the builtin plugin
 * detail: the hero header, the rail section, and the stateful frame that folds the rail
 * into a second segmented tab on a narrow container.
 *
 * Every visible string is passed in by the wrapper; no locale key lives here.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { SegmentedTabs } from './primitives.ts';
import { cn } from '../styles.ts';
import { DETAIL_FOLD_MAX_WIDTH } from './breakpoints.ts';

/** Root attributes the detail frame carries (one per detail surface). */
export interface DetailRootAttrs {
  'data-skc-installed-detail'?: string;
  'data-skc-plugin-detail'?: string;
  'data-skc-plugin-pkg'?: string;
  'data-skc-detail-missing'?: string;
}

/** Props of {@link DetailHero}. */
export interface DetailHeroProps {
  icon: ReactNode;
  title: ReactNode;
  tags?: ReactNode;
  callName?: string | null;
  description?: string | null;
}

/**
 * The hero header: the icon tile, the title row with its tags, the optional call name and
 * the optional description.
 * @param props - icon, title, tags and optional secondary lines.
 * @returns the hero header.
 */
export function DetailHero({
  icon,
  title,
  tags = null,
  callName = null,
  description = null,
}: DetailHeroProps): ReactElement {
  return (
    <header className={cn('detailHero')}>
      {icon}
      <div className={cn('detailIdentity')}>
        <div className={cn('detailHeadingRow')}>
          <h3 className={cn('detailTitle')}>{title}</h3>
          {tags}
        </div>
        {callName === null ? null : <p className={cn('detailCallName')}><code>{callName}</code></p>}
        {description === null ? null : <p className={cn('detailDescription')}>{description}</p>}
      </div>
    </header>
  );
}

/** Props of {@link DetailRailSection}. */
export interface DetailRailSectionProps {
  versionFace?: string;
  children: ReactNode;
}

/**
 * One rail section.
 * @param props - optional version-face hook and content.
 * @returns the section element.
 */
export function DetailRailSection({ versionFace, children }: DetailRailSectionProps): ReactElement {
  return (
    <section className={cn('detailRailSection')} data-skc-version-face={versionFace}>
      {children}
    </section>
  );
}

/** Every translated label the detail frame's tabs need. */
export interface DetailFrameLabels {
  tabsLabel: string;
  overviewLabel: string;
  railLabel: string;
}

/** Props of {@link DetailFrame}. */
export interface DetailFrameProps {
  rootAttrs: DetailRootAttrs;
  resetKey: string;
  labels: DetailFrameLabels;
  hero: ReactNode;
  main: ReactNode;
  rail: ReactNode;
  children?: ReactNode;
}

/**
 * The stateful detail frame: measures its columns with ResizeObserver, shows the
 * segmented tabs on a narrow container, and switches the main column / rail by tab.
 * @param props - root attributes, reset key, labels and the three content slots.
 * @returns the detail root.
 */
export function DetailFrame({
  rootAttrs,
  resetKey,
  labels,
  hero,
  main,
  rail,
  children = null,
}: DetailFrameProps): ReactElement {
  const tabsId = useId();
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');

  useEffect(() => {
    setDetailTab('overview');
  }, [resetKey]);

  useEffect(() => {
    const node = columnsRef.current;
    if (node === null || node === undefined) return undefined;
    const apply = (width: number) => {
      if (Number.isFinite(width) && width > 0) setCompact(width <= DETAIL_FOLD_MAX_WIDTH);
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
      const entry = entries?.[0] as unknown as
        | { contentRect?: { width?: number; inlineSize?: number } }
        | undefined;
      const width = entry?.contentRect?.width ?? entry?.contentRect?.inlineSize;
      if (typeof width === 'number' && Number.isFinite(width)) apply(width);
      else measure();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const items = [
    { value: 'overview', label: labels.overviewLabel, id: `${tabsId}-overview`, panelId: `${tabsId}-overview-panel` },
    { value: 'versions', label: labels.railLabel, id: `${tabsId}-versions`, panelId: `${tabsId}-versions-panel` },
  ];

  return (
    <div className={cn('detail')} {...rootAttrs}>
      {hero}
      {compact ? (
        <div className={cn('detailSectionNavigation')}>
          <SegmentedTabs
            className={cn('detailTabs')}
            label={labels.tabsLabel}
            value={detailTab}
            onChange={setDetailTab}
            items={items}
          />
        </div>
      ) : null}
      <div className={cn('detailColumns')} data-compact={compact || undefined} ref={columnsRef}>
        <div className={cn('detailMain')} hidden={compact && detailTab === 'versions'} role="tabpanel">
          {main}
        </div>
        <aside className={cn('detailRail')} hidden={compact && detailTab !== 'versions'}>
          {rail}
        </aside>
      </div>
      {children}
    </div>
  );
}
