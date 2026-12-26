/**
 * The two dialogs of the installed tab's write actions: add a local directory, and
 * delete one skill's directory.
 *
 * Both are pure props components: neither reads the store nor calls the API, so each can
 * be rendered to a string in a test. The page owns the state machine (`idle` / `busy` /
 * `done` for add, one boolean each for delete) and the request; a dialog only draws what
 * it is handed and reports the click back.
 *
 * The host's own plugin page is the pattern for both seats: one `Modal`, a short body,
 * and a footer whose right-hand button is the action. The add dialog's field, its safety
 * note and its outcome screen are the host's install dialog; the delete confirmation is
 * the host's `ConfirmDialog` without a checkbox.
 */
import { useRef } from 'react';
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { AddSkillResult, Translate } from '../../shared/types.ts';

/** The route's own failure data for the add dialog. */
interface AddFailureData {
  candidates?: unknown[];
  candidateTotal?: unknown;
  owner?: unknown;
  repo?: unknown;
}

/** Props of the add dialog. */
interface AddSkillDialogProps {
  t: Translate;
  status?: string;
  value?: string;
  code?: string | null;
  params?: Record<string, unknown> | null;
  result?: AddSkillResult | null;
  slow?: boolean;
  data?: AddFailureData | null;
  onChange?: (value: string) => void;
  onSubmit?: () => void;
  onClose: () => void;
}
import { Button, Input, Modal, StateDot, IconWarningOutlineRegular } from '../../host-shell/primitives.ts';

import { FactsTable } from '../market/detail.tsx';
import { reasonKeyOf } from '../market/model.ts';
import { cn } from '../../styles.ts';

/**
 * Render the add-a-skill dialog.
 *
 * Three states, and the footer changes with them: `idle` asks for a spec, `busy` reports the
 * request, `done` replaces the form with the outcome. A failure never lives here - the page
 * puts the form back with the route's code under the field, the typed spec still in the box.
 * @param {{t: Function, status?: 'idle'|'busy'|'done', value?: string, code?: string|null,
 *   params?: object|null, result?: object|null, slow?: boolean, data?: object|null,
 *   onChange?: Function, onSubmit?: Function, onClose: Function}} props - translate, the
 *   states, the typed spec, the failure code with its placeholders, the route's answer,
 *   whether the request outlived the fast path, the failure's own `data` (candidate
 *   subdirectories and their owner/repo), and the change / submit / close handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function AddSkillDialog({
  t, status = 'idle', value = '', code = null, params = null, result = null, slow = false,
  data = null, onChange, onSubmit, onClose,
}: AddSkillDialogProps) {
  /** True while an IME composition owns the field (pinyin/zhuyin/kana in progress). */
  const composing = useRef(false);
  const busy = status === 'busy';
  const done = status === 'done';
  const landed = typeof result?.path === 'string' && result.path !== '' ? result.path : '';
  // A clone takes tens of seconds; the second sentence says which half we are in. `slow` is
  // the page's clock (it owns the request), the key choice is here.
  const busyKey = slow ? 'add.fetching' : 'add.busy';
  const closeLabel = done ? t('add.close') : t('market.confirmCancel');
  // Several SKILL.md files in one repository: a pick rewrites the spec, it never submits -
  // the reader still presses Add.
  const shown: string[] = Array.isArray(data?.candidates)
    ? data.candidates.filter((sub): sub is string => typeof sub === 'string')
    : [];
  const hidden = typeof data?.candidateTotal === 'number' && Number.isInteger(data.candidateTotal) && data.candidateTotal > shown.length
    ? data.candidateTotal - shown.length
    : 0;
  const repo = typeof data?.owner === 'string' && data.owner !== '' && typeof data?.repo === 'string' && data.repo !== ''
    ? `${data.owner}/${data.repo}`
    : '';

  const submit = () => {
    if (busy || done) return;
    onSubmit?.();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('add.title')}
      closeLabel={closeLabel}
      className={cn('marketInstallDialog')}
      footer={(
        <>
          {/* No cancel while the request runs: it cannot be called back, and a button that
              looked like it could would be a lie. The title-bar close still dismisses the
              dialog - and with it any further report of that request it started. */}
          {done || busy ? null : (
            <Button variant="outline" onClick={onClose}>{t('market.confirmCancel')}</Button>
          )}
          <Button
            variant="primary"
            autoFocus={done}
            disabled={busy || (!done && value.trim() === '')}
            onClick={done ? onClose : submit}
            icon={busy ? <StateDot state="ongoing" size={13} /> : null}
          >
            {t(done ? 'add.close' : (busy ? busyKey : 'add.run'))}
          </Button>
        </>
      )}
    >
      <div className={cn('marketConfirmBody')} aria-busy={busy}>
        {done ? (
          <>
            <p className={cn('marketDetailTitle')} role="status">{t('add.done')}</p>
            {typeof result?.repo === 'string' && result.repo !== '' ? (
              <p className={cn('marketScope')}>
                {t('add.doneFrom', {
                  repo: typeof result.ref === 'string' && result.ref !== '' ? `${result.repo}@${result.ref}` : result.repo,
                })}
              </p>
            ) : null}
            {landed === '' ? null : <p className={cn('marketScope')}>{t('market.installOkHint', { path: landed })}</p>}
          </>
        ) : (
          <>
            <p className={cn('marketDetailDesc')}>{t('add.description')}</p>
            <Input
              type="text"
              value={value}
              placeholder={t('add.pathPlaceholder')}
              aria-label={t('add.pathLabel')}
              aria-invalid={code === null ? undefined : true}
              aria-busy={busy}
              data-modal-autofocus=""
              readOnly={busy}
              spellCheck={false}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onChange?.(event.target.value)}
              onCompositionStart={() => {
                // An IME is mid-syllable: Enter must not submit half a path.
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                // keyCode 229 is what a composing Enter reports on Windows IMEs, where
                // `isComposing` is already false by the time React sees the event.
                if (composing.current || event.nativeEvent?.isComposing === true || event.keyCode === 229) return;
                submit();
              }}
            />
            {code === null ? null : (
              <p className={cn('marketError')} role="alert">
                <StateDot state="error" />
                {t(reasonKeyOf(code), params ?? undefined)}
              </p>
            )}
            {shown.length === 0 || repo === '' ? null : (
              <div className={cn('marketConfirmBody')} role="group">
                {shown.map((sub) => (
                  <Button
                    key={sub}
                    variant="ghost"
                    size="sm"
                    aria-label={t('add.chooseCandidate', { path: sub })}
                    onClick={() => onChange?.(`github:${repo}#path:${sub}`)}
                  >
                    <code>{sub}</code>
                  </Button>
                ))}
                {hidden === 0 ? null : (
                  <p className={cn('marketScope')}>{t('add.moreCandidates', { count: hidden })}</p>
                )}
              </div>
            )}
            <p className={cn('marketNotice')} role="note">
              <IconWarningOutlineRegular size={14} aria-hidden="true" />
              <span>{t('add.safety')}</span>
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * Render the delete confirmation.
 *
 * One fact and no checkbox: the directory being removed is the only thing the host asks
 * the reader to look at, because it is the one thing that cannot be undone. Closing the
 * dialog is the caller's job - and it happens before the request, so the page never
 * shows a confirmation of a deletion that already started.
 * @param {{name: string, target?: string, t: Function, onCancel: Function,
 *   onConfirm: Function}} props - the skill, the directory it occupies, translate, and the
 *   two handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function DeleteConfirm({ name, target = '', t, onCancel, onConfirm }: { name: string; target?: string; t: Translate; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Modal
      open
      onClose={onCancel}
      title={t('delete.title', { name })}
      closeLabel={t('market.confirmCancel')}
      className={cn('marketConfirmDialog')}
      footer={(
        <>
          <Button variant="outline" onClick={onCancel}>{t('market.confirmCancel')}</Button>
          <Button variant="primary" className={cn('detailDangerFill')} onClick={onConfirm}>
            {t('delete.confirm')}
          </Button>
        </>
      )}
    >
      <div className={cn('marketConfirmBody')}>
        <p className={cn('marketDetailDesc')}>{t('delete.body')}</p>
        {target === '' ? null : <FactsTable rows={[{ label: t('delete.factDir'), value: target, code: true }]} />}
      </div>
    </Modal>
  );
}
