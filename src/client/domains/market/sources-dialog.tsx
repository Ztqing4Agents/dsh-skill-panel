/**
 * The index-source dialog: the host's `SourcesDialog`, transcribed for skills.
 *
 * The dialog lists the built-in sources (each with an eye toggle; no trash) first, then
 * the custom sources (each with a trash button), offers one address field and one add
 * button, shows the server's inline failure under the form, and ends with the trust
 * notice. It owns no state: the market store holds the rows, the built-in snapshot, the
 * draft, the busy action and the failure, and the controller performs the request.
 */
import { useRef } from 'react';
import type { CompositionEvent, FormEvent } from 'react';
import {
  Button,
  IconEyeOffOutlineRegular,
  IconEyeOutlineRegular,
  IconPlusOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
  Input,
  Modal,
  StateDot,
  Tooltip,
} from '../../host-shell/primitives.ts';

import { cn } from '../../styles.ts';
import { canHideBuiltin, sourcesErrorKeyOf } from './model.ts';
import type { MarketSourcesBusy, MarketSourcesFailure } from './store.ts';
import type { MarketBuiltinEntry, MarketSourceEntry, Translate } from '../../shared/types.ts';

/** A portal needs a document; without one the tooltip renders in place (string render). */
const CAN_PORTAL = typeof document !== 'undefined';

/** Props of the index-source dialog. */
export interface SourcesDialogProps {
  open: boolean;
  rows: MarketSourceEntry[];
  builtins: MarketBuiltinEntry[];
  draft: string;
  busy: MarketSourcesBusy;
  failure: MarketSourcesFailure | null;
  limits: { maxSources: number; maxUrl: number };
  t: Translate;
  onDraft: (text: string) => void;
  onSubmit: () => void;
  onRemove: (id: string) => void;
  onToggle: (id: string, hidden: boolean) => void;
  onClose: () => void;
}

/** The display name of one built-in source id. */
const BUILTIN_LABEL: Record<string, string> = { skillhub: 'market.source.skillhub', clawhub: 'market.source.clawhub' };

/**
 * Render the index-source dialog.
 * @param {SourcesDialogProps} props - dialog state and handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function SourcesDialog({
  open, rows, builtins, draft, busy, failure, limits, t, onDraft, onSubmit, onRemove, onToggle, onClose,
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
  const builtinRows = Array.isArray(builtins) ? builtins : [];
  const busyAny = busy !== null;
  const visibleBuiltinCount = builtinRows.filter((entry) => entry?.hidden !== true).length;
  const lastVisibleCustom = visibleBuiltinCount === 0 && rows.length === 1;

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
        <ul className={cn('sourcesList')} aria-label={t('market.sources.builtinsLabel')}>
          {builtinRows.map((entry) => {
            const hidden = entry?.hidden === true;
            const name = t(BUILTIN_LABEL[entry?.id ?? ''] ?? `market.source.${entry?.id ?? ''}`);
            const canHide = canHideBuiltin(builtinRows, rows.length, entry.id);
            const disabled = busyAny || (!hidden && !canHide);
            const tooltip = !hidden && !canHide
              ? t('market.sources.errorLastVisible')
              : t(hidden ? 'market.sources.show' : 'market.sources.hide');
            return (
              <li key={`b.${entry.id}`} className={cn('sourceRow')}>
                <div className={cn('sourceMain')}>
                  <span className={cn('sourceName', hidden ? 'sourceNameMuted' : null)}>{name}</span>
                  <span className={cn('sourceUrl')}>{t('market.sources.builtinHint')}</span>
                </div>
                <Tooltip label={tooltip} side="bottom" portal={CAN_PORTAL} delayMs={300}>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={hidden ? <IconEyeOffOutlineRegular size={13} /> : <IconEyeOutlineRegular size={13} />}
                    aria-label={t(hidden ? 'market.sources.showNamed' : 'market.sources.hideNamed', { name })}
                    aria-pressed={hidden}
                    aria-busy={busy === 'toggle'}
                    disabled={disabled}
                    onClick={() => onToggle(entry.id, !hidden)}
                  />
                </Tooltip>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 ? null : (
          <ul className={cn('sourcesList')} aria-label={t('market.sources.listLabel')}>
            {rows.map((row) => (
              <li key={row.id} className={cn('sourceRow')}>
                <div className={cn('sourceMain')}>
                  <span className={cn('sourceName')}>{row.label}</span>
                  <span className={cn('sourceUrl')}>{row.address}</span>
                </div>
                <Tooltip
                  label={lastVisibleCustom ? t('market.sources.errorLastVisible') : t('market.sources.remove')}
                  side="bottom"
                  portal={CAN_PORTAL}
                  delayMs={300}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconTrashOutlineRegular size={13} />}
                    aria-label={t('market.sources.removeNamed', { url: row.address })}
                    aria-busy={busy === 'remove'}
                    disabled={busyAny || lastVisibleCustom}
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
              disabled={busy === 'add'}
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
              icon={busy === 'add' ? <StateDot state="ongoing" size={13} /> : <IconPlusOutlineRegular size={13} />}
              disabled={busyAny || draft.trim() === ''}
              aria-busy={busy === 'add'}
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
