/**
 * The index-source dialog: the host's `SourcesDialog`, transcribed for skills.
 *
 * The dialog lists the custom sources, offers one address field and one add button, shows
 * the server's inline failure under the form, and ends with the trust notice. It owns no
 * state: the market store holds the rows, the draft, the busy flag and the failure, and
 * the controller performs the request.
 */
import { useRef } from 'react';
import type { CompositionEvent, FormEvent } from 'react';
import {
  Button,
  IconPlusOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
  Input,
  Modal,
  StateDot,
  Tooltip,
} from '../../host-shell/primitives.ts';

import { cn } from '../../styles.ts';
import { sourcesErrorKeyOf } from './model.ts';
import type { MarketSourcesFailure } from './store.ts';
import type { MarketSourceEntry, Translate } from '../../shared/types.ts';

/** A portal needs a document; without one the tooltip renders in place (string render). */
const CAN_PORTAL = typeof document !== 'undefined';

/** Props of the index-source dialog. */
export interface SourcesDialogProps {
  open: boolean;
  rows: MarketSourceEntry[];
  draft: string;
  busy: boolean;
  failure: MarketSourcesFailure | null;
  limits: { maxSources: number; maxUrl: number };
  t: Translate;
  onDraft: (text: string) => void;
  onSubmit: () => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

/**
 * Render the index-source dialog.
 * @param {SourcesDialogProps} props - dialog state and handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function SourcesDialog({
  open, rows, draft, busy, failure, limits, t, onDraft, onSubmit, onRemove, onClose,
}: SourcesDialogProps) {
  /** True while an IME composition owns the address input. */
  const composing = useRef(false);

  /**
   * Submit the form unless an IME composition is still running.
   * @param {FormEvent<HTMLFormElement>} event - the submit event.
   * @returns {void}
   */
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (composing.current) return;
    onSubmit();
  };

  const errorText = failure === null
    ? ''
    : t(sourcesErrorKeyOf(failure.code), { max: limits.maxSources, ...(failure.params ?? {}) });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('market.sources.title')}
      closeLabel={t('market.sources.close')}
      description={t('market.sources.description')}
      className={cn('sourcesDialog')}
    >
      <div className={cn('sourcesDialogBody')}>
        {rows.length === 0 ? null : (
          <ul className={cn('sourcesList')} aria-label={t('market.sources.listLabel')}>
            {rows.map((row) => (
              <li key={row.id} className={cn('sourceRow')}>
                <div className={cn('sourceMain')}>
                  <span className={cn('sourceName')}>{row.label}</span>
                  <span className={cn('sourceUrl')}>{row.address}</span>
                </div>
                <Tooltip label={t('market.sources.remove')} side="bottom" portal={CAN_PORTAL} delayMs={300}>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconTrashOutlineRegular size={13} />}
                    aria-label={t('market.sources.removeNamed', { url: row.address })}
                    disabled={busy}
                    onClick={() => onRemove(row.id)}
                  />
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
        <form className={cn('sourceForm')} onSubmit={handleSubmit}>
          <label className={cn('sourceField')}>
            {t('market.sources.field')}
            <Input
              value={draft}
              placeholder={t('market.sources.placeholder')}
              aria-invalid={failure !== null}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              data-modal-autofocus
              onChange={(event: { target: { value: string } }) => onDraft(event.target.value)}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={(event: CompositionEvent<HTMLInputElement>) => {
                composing.current = false;
                onDraft(event.currentTarget.value);
              }}
            />
          </label>
          <div className={cn('sourceActions')}>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={busy ? <StateDot state="ongoing" size={13} /> : <IconPlusOutlineRegular size={13} />}
              disabled={busy || draft.trim() === ''}
              aria-busy={busy}
            >
              {t('market.sources.add')}
            </Button>
          </div>
        </form>
        {failure === null ? null : <p className={cn('sourceError')} role="alert">{errorText}</p>}
        <p className={cn('sourceNotice')} role="note">
          <IconWarningOutlineRegular size={14} aria-hidden="true" />
          <span>{t('market.sources.trust')}</span>
        </p>
      </div>
    </Modal>
  );
}
