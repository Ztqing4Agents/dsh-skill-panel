/**
 * The install and update confirmations: the host's `Modal`, the skill's identity, the
 * facts that matter before third-party text lands on disk, and the update dialog's
 * in-place confirm → running → done/error state machine.
 *
 * The dialog is the only place that asks anything. Cancelling closes it and produces no
 * request; confirming hands back to the panel, which is the only thing that talks to the
 * install route.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  IconWarningOutlineRegular,
  Modal,
  StateDot,
  Tag,
} from '../../host-shell/primitives.ts';

import { cn } from '../../styles.ts';
import { MarketIcon } from './card.tsx';
import { FactsTable } from './detail.tsx';
import { sourceNameOf, updateOutcomeOf } from './model.ts';
import type { MarketState } from './store.ts';
import type { MarketDetail, MarketItem, Translate, UpdateRunResult, UpdateStep } from '../../shared/types.ts';

/** A close request that must do nothing: the running write owns the dialog. */
const noop = () => {};

/** The update dialog's phases. */
type UpdatePhase = 'confirm' | 'running' | 'done' | 'error';

/** The four real steps the backend runs, in the order the dialog draws them. */
const STEP_KEYS: readonly UpdateStep[] = ['checking', 'removing', 'installing', 'restoring'];

/** The glyph inside one step dot. */
const STEP_GLYPHS: Record<string, ReactNode> = {
  running: <StateDot state="ongoing" size={12} />,
  done: <IconCheckOutlineRegular size={12} />,
  failed: <IconCloseOutlineRegular size={12} />,
};

/**
 * The steps an error code implies when the progress frames were lost.
 * @param {string} code - the route's error code.
 * @returns {UpdateStep[]} the steps that must have run before this failure.
 */
function impliedSteps(code: string): UpdateStep[] {
  if (code === 'E_UPDATE_RESTORED' || code === 'E_UPDATE_LOST') return ['checking', 'removing', 'installing', 'restoring'];
  if (code === 'E_UPDATE_UNCONFIRMED') return ['checking', 'removing', 'installing'];
  if (code === 'E_INSTALL_IO') return ['checking', 'removing'];
  if (code === 'E_SKILL_NAME_MISMATCH' || code === 'E_PACKAGE_INVALID'
    || code === 'E_DOWNLOAD_FAILED' || code === 'E_SOURCE_UNAVAILABLE' || code === 'E_SOURCE_TIMEOUT'
    || code === 'E_SOURCE_BAD_RESPONSE' || code === 'E_ALREADY_UP_TO_DATE') return ['checking'];
  return ['checking'];
}

/** Append-only step rows derived from the stream frames and the settled outcome. */
interface StepRow {
  key: UpdateStep;
  state: 'running' | 'done' | 'failed';
}

/**
 * Fold the streamed steps and the final result into ordered, append-only rows.
 * @param {UpdateStep[]} announced - the real steps reported by the backend.
 * @param {'running'|'done'|'error'} phase - the dialog phase.
 * @param {UpdateRunResult|null} result - the settled result, when any.
 * @returns {StepRow[]} one row per step that started.
 */
function stepRows(announced: UpdateStep[], phase: UpdatePhase, result: UpdateRunResult | null): StepRow[] {
  const ordered = STEP_KEYS.filter((step) => announced.includes(step));
  if (phase === 'running') {
    return ordered.map((key, index) => ({ key, state: index === ordered.length - 1 ? 'running' : 'done' }));
  }
  if (phase === 'done') {
    const keys = ordered.length > 0 ? ordered : ['checking', 'removing', 'installing'] as UpdateStep[];
    return keys.map((key) => ({ key, state: 'done' }));
  }
  const code = result !== null && !result.ok ? result.code : 'E_UNKNOWN';
  const keys = ordered.length > 0 ? ordered : STEP_KEYS.filter((step) => impliedSteps(code).includes(step));
  if (keys.length === 0) keys.push('checking');
  const failedIndex = keys.length - 1;
  return keys.map((key, index) => {
    if (index < failedIndex) return { key, state: 'done' };
    if (index === failedIndex) return { key, state: 'failed' };
    return { key, state: 'done' };
  });
}

/** Props of the unified update dialog. */
export interface UpdateConfirmProps {
  name: string;
  sourceId?: string;
  source?: string;
  from: string;
  to: string;
  fromOwner?: string;
  toOwner?: string;
  t: Translate;
  onRun: (onStep?: (step: UpdateStep) => void) => Promise<UpdateRunResult>;
  onClose: () => void;
  onSuccess?: (result: UpdateRunResult) => void;
}

/**
 * The unified update dialog: confirmation, then the real running state, then the outcome.
 *
 * The backend streams each real step as it happens, so the running screen appends one
 * row per frame instead of reserving placeholder rows. The dialog stays open in place
 * until the user closes it after success or failure, and the initial facts are captured
 * once so a background refresh cannot rewrite the step labels mid-flight.
 *
 * @param {UpdateConfirmProps} props - the skill, its source and versions, the two handles
 *   when they differ, translate, the request runner and the close/success handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function UpdateConfirm({
  name, sourceId = '', source: sourceProp = '', from, to, fromOwner = '', toOwner = '', t, onRun, onClose, onSuccess,
}: UpdateConfirmProps) {
  const [phase, setPhase] = useState<UpdatePhase>('confirm');
  const [result, setResult] = useState<UpdateRunResult | null>(null);
  const [steps, setSteps] = useState<UpdateStep[]>([]);
  const alive = useRef(true);
  const initial = useRef({ name, sourceId, source: sourceProp, from, to, fromOwner, toOwner });
  const snap = initial.current;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    setPhase('running');
    setResult(null);
    // The first row must be visible on the first running frame; the backend's own
    // `checking` frame deduplicates against this initial step.
    setSteps(['checking']);
    const announced: UpdateStep[] = [];
    const onStep = (step: UpdateStep): void => {
      if (!alive.current || announced.includes(step)) return;
      announced.push(step);
      setSteps((previous) => (previous.includes(step) ? previous : [...previous, step]));
    };
    let outcome: UpdateRunResult;
    try {
      outcome = await onRun(onStep);
    } catch (error: unknown) {
      const err = (error ?? {}) as { code?: unknown; message?: unknown; data?: { from?: string; [key: string]: unknown } | null };
      outcome = {
        ok: false,
        code: typeof err.code === 'string' ? err.code : 'E_UNKNOWN',
        message: typeof err.message === 'string' ? err.message : '',
        data: err.data ?? null,
        from: snap.from,
        to: snap.to,
      };
    }
    if (!alive.current) return;
    setSteps(Array.isArray(outcome.steps) && outcome.steps.length > 0 ? outcome.steps : announced);
    setResult(outcome);
    if (outcome.ok) {
      setPhase('done');
      onSuccess?.(outcome);
    } else {
      setPhase('error');
    }
  }, [onRun, onSuccess, snap.from, snap.to]);

  const unknown = t('market.factUnknown');
  const running = phase === 'running';
  const outcome = phase === 'error' && result !== null && !result.ok
    ? updateOutcomeOf(result.code, t, {
      from: result.from || snap.from,
      to: result.to || snap.to,
      sourceId: snap.sourceId,
      source: snap.source,
      name: snap.name,
      path: typeof result.data?.path === 'string' ? result.data.path : '',
      reason: result.message,
    })
    : null;
  const rows = stepRows(Array.isArray(result?.steps) && result.steps.length > 0 ? result.steps : steps, phase, result);
  const source = snap.source !== '' ? snap.source : t(`market.source.${snap.sourceId}`);
  const stepLabels: Record<UpdateStep, string> = {
    checking: t('detail.updateStepChecking', { to: snap.to }),
    removing: t('detail.updateStepRemoving', { from: snap.from === '' ? unknown : snap.from }),
    installing: t('detail.updateStepInstalling', { to: snap.to, source }),
    restoring: t('detail.updateStepRestoring', { from: snap.from === '' ? unknown : snap.from }),
  };
  const footer = phase === 'confirm' ? (
    <>
      <Button variant="outline" onClick={onClose}>{t('market.confirmCancel')}</Button>
      {/* No `autoFocus`: the host leaves the initial focus to Modal's own rule, so Enter
          cannot confirm a directory replacement. */}
      <Button variant="primary" onClick={() => { void run(); }}>{t('detail.update')}</Button>
    </>
  ) : running ? (
    <Button variant="outline" disabled>{t('detail.updateRunning')}</Button>
  ) : phase === 'done' ? (
    <Button variant="primary" onClick={onClose}>{t('detail.updateFinish')}</Button>
  ) : outcome?.retryable === true ? (
    <>
      <Button variant="outline" onClick={onClose}>{t('detail.updateClose')}</Button>
      <Button variant="primary" onClick={() => { void run(); }}>{t('detail.updateRetry')}</Button>
    </>
  ) : (
    <Button variant="primary" onClick={onClose}>{t('detail.updateClose')}</Button>
  );

  return (
    <Modal
      open
      /* The host's guard: a running update cannot be closed, so Esc, the close button and
         the mask are swallowed for as long as the write is out. */
      onClose={running ? noop : onClose}
      title={t('detail.updateTitle', { name: snap.name })}
      closeLabel={t('detail.updateClose')}
      className={cn('marketConfirmDialog')}
      contentClassName={cn('updateContent')}
      footer={footer}
    >
      <div className={cn('updateBody')} data-skc-update-phase={phase}>
        {phase === 'confirm' ? (
          <>
            <div className={cn('updateVersions')}>
              <span className={cn('updateVersionNumber')} data-old="">{snap.from === '' ? unknown : snap.from}</span>
              <IconChevronRightOutlineRegular size={14} aria-hidden="true" />
              <span className={cn('updateVersionNumber')}>{snap.to}</span>
            </div>
            <dl className={cn('updateSource')}>
              <dt>{t('detail.updateSource')}</dt>
              <dd>{source}</dd>
            </dl>
            <p className={cn('updateText')}>
              {t('detail.updateDescription', { from: snap.from === '' ? unknown : snap.from, to: snap.to })}
            </p>
            {snap.fromOwner !== '' && snap.toOwner !== '' && snap.fromOwner !== snap.toOwner ? (
              <p className={cn('updateNamespace')}>
                {t('detail.updateNamespaceChanged', { from: snap.fromOwner, to: snap.toOwner })}
              </p>
            ) : null}
          </>
        ) : (
          <>
            {phase === 'running' ? null : (phase === 'done' && result !== null && result.ok ? (
              <div className={cn('updateOutcome')} role="status">
                <span className={cn('detailVersionMark')} data-tone="success" aria-hidden="true">
                  <IconCheckOutlineRegular size={14} />
                </span>
                <span className={cn('detailVersionText')}>
                  <span className={cn('detailVersionTitle')}>
                    {t('detail.updateOk', { version: result.version || snap.to })}
                  </span>
                  <span className={cn('detailCheckedAt')}>{t('detail.updateDoneDetail')}</span>
                </span>
              </div>
            ) : outcome === null ? null : (
              <div className={cn('updateOutcome')} role="status">
                <span className={cn('detailVersionMark')} data-tone="error" aria-hidden="true">
                  <IconCloseOutlineRegular size={14} />
                </span>
                <span className={cn('detailVersionText')}>
                  <span className={cn('detailVersionTitle')}>{outcome.title}</span>
                  <span className={cn('detailCheckedAt')}>{outcome.detail}</span>
                </span>
              </div>
            ))}
            {rows.length === 0 ? null : (
              <ol className={cn('updateSteps')}>
                {rows.map((row) => (
                  <li key={row.key} className={cn('updateStep')} data-state={row.state}>
                    <span className={cn('updateStepDot')} aria-hidden="true">{STEP_GLYPHS[row.state]}</span>
                    <span>{stepLabels[row.key]}</span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Alias kept for callers that name the unified dialog by its host name. */
export const UpdateDialog = UpdateConfirm;

/**
 * Render the install confirmation.
 * @param {{item: object, detail: object|null, market: object, t: Function, onCancel: Function,
 *   onConfirm: Function}} props - the item being installed, its detail when it is already
 *   loaded, the market state (for progressively fetched icons), translate, and the two handlers.
 * @returns {import('react').ReactElement} the dialog.
 */
export function MarketConfirm({ item, detail, market, t, onCancel, onConfirm }: {
  item: MarketItem;
  detail: MarketDetail | null;
  market: MarketState;
  t: Translate;
  onCancel: () => void;
  onConfirm: (item: MarketItem) => void;
}) {
  const title = item?.displayName || item?.slug || '';
  const data = detail?.status === 'ready' ? detail.data : null;
  const installTo = typeof data?.installTo === 'string' && data.installTo !== '' ? data.installTo : null;
  const unknown = t('market.factUnknown');
  const facts = [
    { label: t('market.factSource'), value: sourceNameOf(item?.sourceId, market?.sources, item?.owner, t), code: false },
    {
      label: t('market.factAuthor'),
      value: typeof item?.author === 'string' && item.author !== '' ? item.author : unknown,
      code: false,
    },
    {
      label: t('market.factVersion'),
      value: typeof item?.version === 'string' && item.version !== '' ? item.version : unknown,
      code: false,
    },
  ];
  if (installTo !== null) facts.push({ label: t('market.factInstallTo'), value: installTo, code: true });
  return (
    <Modal
      open
      onClose={onCancel}
      title={t('market.confirmTitle', { name: title })}
      closeLabel={t('market.confirmCancel')}
      className={cn('marketInstallDialog')}
      footer={(
        <>
          <Button variant="outline" onClick={onCancel}>{t('market.confirmCancel')}</Button>
          <Button variant="primary" onClick={() => onConfirm(item)}>
            {t('market.confirmInstall')}
          </Button>
        </>
      )}
    >
      <div className={cn('marketConfirmBody')}>
        <div className={cn('marketConfirmHead')}>
          <MarketIcon item={item} title={title} market={market} />
          <div className={cn('marketMain')}>
            <div className={cn('marketTitleRow')}>
              <span className={cn('marketDetailTitle')}>{title}</span>
              <Tag>{sourceNameOf(item?.sourceId, market?.sources, item?.owner, t)}</Tag>
            </div>
          </div>
        </div>
        <FactsTable rows={facts} />
        {data?.nameValid === false
          ? <p className={cn('marketError')}>{t('market.nameInvalidNote')}</p>
          : null}
        <p className={cn('marketNotice')} role="note">
          <IconWarningOutlineRegular size={14} aria-hidden="true" />
          <span>{t('market.confirmTrust')}</span>
        </p>
      </div>
    </Modal>
  );
}
