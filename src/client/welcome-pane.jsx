/**
 * The installed workspace's empty right pane: a centered welcome state used both when
 * the library is empty and when skills exist but none is selected yet.
 *
 * The illustration is a static 96x96 layered SVG made only of host tokens, with no
 * user input, no box and no border: three soft overlapping skill cards and a spark.
 */
import { cn } from './styles.js';

/** A frameless, token-driven skill illustration; static markup, no user input. */
function WelcomeIllustration() {
  return (
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect x="14" y="26" width="48" height="48" rx="10" fill="var(--dsw-alias-bg-layer-2)" />
      <rect x="14.25" y="26.25" width="47.5" height="47.5" rx="9.75" stroke="var(--dsw-alias-border-l3)" strokeWidth=".5" />
      <rect x="34" y="18" width="48" height="48" rx="10" fill="var(--dsw-alias-bg-layer-2)" />
      <rect x="34.25" y="18.25" width="47.5" height="47.5" rx="9.75" stroke="var(--dsw-alias-border-l3)" strokeWidth=".5" />
      <path d="M43 34h24M43 43h30M43 52h19" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="69" cy="56" r="7" fill="var(--dsw-alias-bg-layer-2)" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="1.5" />
      <path d="M69 52.5v7M65.5 56h7" stroke="var(--dsw-alias-label-tertiary)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Render the welcome pane.
 * @param {{hasSkills: boolean, t: Function}} props - whether any skill entry exists, and translate.
 * @returns {import('react').ReactElement} the pane.
 */
export function WelcomePane({ hasSkills, t }) {
  const titleKey = hasSkills ? 'welcome.selectTitle' : 'welcome.emptyTitle';
  const hintKey = hasSkills ? 'welcome.selectHint' : 'welcome.emptyHint';
  return (
    <div className={cn('welcome')} data-skc-welcome={hasSkills ? 'select' : 'empty'}>
      <span className={cn('welcomeArtwork')} aria-hidden="true">
        <WelcomeIllustration />
      </span>
      <h2 className={cn('welcomeTitle')}>{t(titleKey)}</h2>
      <p className={cn('welcomeHint')}>{t(hintKey)}</p>
    </div>
  );
}
