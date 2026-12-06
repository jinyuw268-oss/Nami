// Cut to the "full release" confirmation box (07 Section 8.3): This product owns the box, confirms in the window, without a system dialogue box, no waiting pattern.
// Structure and text are fixed, and the style is shown to you before the final decision is made (see annex).app.css Lee.c-modal (a) A paragraph, the value is provisional)
// Cancel is default (initial focus is "cancelled"); point cancel, press Esc♪ Just a little bit of a box ♪onCancel No orders; no "open it" until it's done.onConfirm,
// By Caller policy.setMode ({ mode: 'full_access"}) and press 3.3 to show "Submitting".n The number of hours that are open.k The caller was taking it from the state of the world at the moment it opened.
import { TEST_IDS } from '../text/testIds.js';
import { TEXTS } from '../text/texts.js';

export interface FullAccessConfirmProps {
  /** Number of requests queuing at the moment when the confirmation box is open.*/
  readonly queued: number;
  /** Timed tasks enabled at the moment when the confirmation box is opened.*/
  readonly schedules: number;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** Key-to-action: Only Esc Cancel.*/
export function confirmKeyAction(key: string): 'cancel' | undefined {
  return key === 'Escape' ? 'cancel' : undefined;
}

/** Is it the background itself?*/
export function isBackdropClick(target: unknown, backdrop: unknown): boolean {
  return target === backdrop;
}

function count(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`${name}要是非负整数，实际是 ${value}`);
  return value;
}

export function FullAccessConfirm(props: FullAccessConfirmProps) {
  const queued = count('排队的请求数', props.queued);
  const schedules = count('开着的定时任务数', props.schedules);
  return (
    <div className="c-modal" onClick={(event) => { if (isBackdropClick(event.target, event.currentTarget)) props.onCancel(); }}
      onKeyDown={(event) => { if (confirmKeyAction(event.key) === 'cancel') props.onCancel(); }}>
      <div className="c-modal__box" role="dialog" aria-modal="true" aria-labelledby="full-access-title">
        <h2 id="full-access-title" className="c-modal__title">{TEXTS.fullAccessTitle}</h2>
        <p>{TEXTS.fullAccessWhat}</p>
        <p>{TEXTS.fullAccessStill}</p>
        <p>{TEXTS.fullAccessQueued(queued)}</p>
        {schedules > 0 ? <p>{TEXTS.fullAccessSchedules(schedules)}</p> : null}
        <div className="c-modal__actions">
          <button type="button" autoFocus data-test={TEST_IDS.fullAccessCancel} onClick={props.onCancel}>{TEXTS.cancel}</button>
          <button type="button" data-test={TEST_IDS.fullAccessConfirm} onClick={props.onConfirm}>{TEXTS.fullAccessConfirm}</button>
        </div>
      </div>
    </div>
  );
}
