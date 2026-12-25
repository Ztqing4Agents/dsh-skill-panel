/**
 * Controls shared by the unified skill detail and the builtin plugin detail.
 *
 * Both surfaces show the same enable/disable switch button (the host 0.4 shape: a
 * Button with role="switch" and an explicit icon) and the same read-only marker for a
 * symlinked skill.
 */
import {
  Button,
  StateDot,
  IconDisableOutlineRegular,
  IconEnableFillMedium,
  IconLinkOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client';

import { cn } from './styles.js';

/**
 * The static marker a symlinked skill carries.
 * @param {{row: object, t: Function}} props - the row and the translate function.
 * @returns {import('react').ReactElement} the marker.
 */
export function ReadonlyTag({ row, t }) {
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
      onClick={() => onToggle?.(row, !enabled)}
    >
      {label}
    </Button>
  );
}
