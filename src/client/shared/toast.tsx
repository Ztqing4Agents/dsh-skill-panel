/**
 * The shell overlay's notices: a refresh that failed, an install that landed, and an update
 * that did.
 *
 * They live outside the page on purpose: a refresh can fail after the user has clicked
 * back into a conversation, and an install keeps running while they browse on. Both
 * therefore have to be visible without the page being mounted.
 *
 * One seat serves both: the notice's `kind` picks the copy and the icon, so an install
 * tells the user where the skill went and that it takes effect in a new conversation
 * without inventing a second overlay.
 */
import { useSyncExternalStore } from 'react';

import { IconWarningOutlineRegular } from '../host-shell/primitives.ts';
import { OverlayToast } from '../host-shell/discover-shell.tsx';
import { identityTranslate } from './translate.ts';
import { cn } from '../styles.ts';
import type { AppStore } from '../app/runtime.ts';
import type { Translate } from './types.ts';

/** How long the install confirmation stays up, matching the refresh notice's rhythm. */
const INSTALL_HOLD_MS = 5000;

/**
 * Render the toast for the newest notice, or nothing.
 * @param {{t?: Function, store: object}} props - locale seat and page store.
 * @returns {import('react').ReactElement|null} the toast.
 */
export function ToastHost({ t = identityTranslate, store }: { t?: Translate; store: AppStore }) {
  const read = () => store.getSnapshot().notice;
  const notice = useSyncExternalStore(store.subscribe, read, read);
  if (notice === null) return null;
  const dismiss = () => store.actions.dismissNotice(notice.seq);
  if (notice.kind === 'update-ok') {
    return (
      <OverlayToast
        toastKey={notice.seq}
        holdMs={INSTALL_HOLD_MS}
        tone="success"
        text={t('detail.updateOk', { version: notice.version ?? '' })}
        onDone={dismiss}
      />
    );
  }
  if (notice.kind === 'install-ok') {
    return (
      <OverlayToast
        toastKey={notice.seq}
        holdMs={INSTALL_HOLD_MS}
        tone="success"
        text={(
          <>
            {t('market.installOk', { name: notice.name })}
            {typeof notice.path === 'string' && notice.path !== ''
              ? <span className={cn('marketToastHint')}>{t('market.installOkHint', { path: notice.path })}</span>
              : null}
          </>
        )}
        onDone={dismiss}
      />
    );
  }
  if (notice.kind !== 'refresh-failed') return null;
  return (
    <OverlayToast
      toastKey={notice.seq}
      text={t('page.refreshError')}
      icon={<IconWarningOutlineRegular />}
      onDone={dismiss}
    />
  );
}
