/**
 * The installed workspace's empty right pane: a centered welcome state used both when
 * the library is empty and when skills exist but none is selected yet.
 *
 * The illustration is a static 96x96 layered SVG made only of host tokens, with no
 * user input, no box and no border: three soft overlapping skill cards and a spark.
 */
import { WelcomeSurface } from './host-shell/master-detail.tsx';

/**
 * Render the welcome pane.
 * @param {{hasSkills: boolean, t: Function}} props - whether any skill entry exists, and translate.
 * @returns {import('react').ReactElement} the pane.
 */
export function WelcomePane({ hasSkills, t }) {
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
