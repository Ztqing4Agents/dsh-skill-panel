/**
 * The installed workspace's empty right pane: a centered welcome state used both when
 * the library is empty and when skills exist but none is selected yet.
 */
import { IconSkillOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client';

import { cn } from './styles.js';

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
        <IconSkillOutlineRegular size={120} />
      </span>
      <h2 className={cn('welcomeTitle')}>{t(titleKey)}</h2>
      <p className={cn('welcomeHint')}>{t(hintKey)}</p>
    </div>
  );
}
