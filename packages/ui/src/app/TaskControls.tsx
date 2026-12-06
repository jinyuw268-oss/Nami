// The root mission "continue" "Stop" (07 Section 8.4, 12.2): the dialogue view mission title group, the last group of "Wait for you to deal with" that has been interrupted.
// Stop it!intervention.stop The target is the entire mission; it cannot be restored, and the question is recorded in the local draft, in two separate places.
// Keep going.task.resume, the parameter is only root job identification (protocol It's...TaskResumeParams; this is the sign in the path, and the request body has no fields.
// No optimistic updates: post-buttons cannot be moved, events like change of status (07 Section 3.3). Location and appearance are adjusted with the second round of design.
import type { EpochMs, TaskId } from '@product/protocol';
import type { TaskState } from '@product/projection';
import { withDraft } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { canStop, rootPhase, type RootPhase } from '../store/select/rootTask.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TASK_TEXTS as T, phaseText } from '../text/task.js';
import { TEST_IDS } from '../text/testIds.js';
import { controlStatus } from './controlStatus.js';
import { useCommandsFrozen } from './frozen.js';

export type ControlPlace = 'head' | 'inbox';

export const stopControl = (rootTaskId: string): string => `task.stop.${rootTaskId}`;
export const resumeControl = (rootTaskId: string): string => `task.resume.${rootTaskId}`;
export const pauseControl = (rootTaskId: string): string => `task.pause.${rootTaskId}`;
const askKey = (place: ControlPlace, rootTaskId: string): string => `stop:${place}:${rootTaskId}`;

const IDS = Object.freeze({
  head: { resume: TEST_IDS.taskResume, stop: TEST_IDS.taskStop, confirm: TEST_IDS.taskStopConfirm, cancel: TEST_IDS.taskStopCancel, error: TEST_IDS.taskError },
  inbox: { resume: TEST_IDS.inboxResume, stop: TEST_IDS.inboxStop, confirm: TEST_IDS.inboxStopConfirm, cancel: TEST_IDS.inboxStopCancel, error: TEST_IDS.inboxError },
});

/** Dot stop asking once.open For real) "Don't stop" put it away.*/
export function askStop(store: UiStore<unknown>, place: ControlPlace, rootTaskId: TaskId, open: boolean): void {
  store.local((local) => withDraft(local, askKey(place, rootTaskId), open ? '1' : ''));
}

/** Continue to be interrupted or the root tasks you have suspended: task.resume, the parameters are only root mission markers.*/
export function resumeRoot(store: UiStore<unknown>, rootTaskId: TaskId): Promise<CommandOutcome> {
  return store.send('task.resume', { rootTaskId }, resumeControl(rootTaskId));
}

/** The entire task was suspended: task.pause, the parameters are only root mission markers.*/
export function pauseRoot(store: UiStore<unknown>, rootTaskId: TaskId): Promise<CommandOutcome> {
  return store.send('task.pause', { rootTaskId }, pauseControl(rootTaskId));
}

/** Confirm cessation: intervention.stop, the target is the entire mission; once it's done, two confirmations are closed, failure is kept, and errors are written by the button.*/
export async function stopRoot(store: UiStore<unknown>, rootTaskId: TaskId): Promise<CommandOutcome> {
  const outcome = await store.send('intervention.stop', { target: { kind: 'root', rootTaskId } }, stopControl(rootTaskId));
  if (outcome.ok) store.local((local) => withDraft(withDraft(local, askKey('head', rootTaskId), ''), askKey('inbox', rootTaskId), ''));
  return outcome;
}

export interface TaskControlsProps {
  readonly place: ControlPlace;
  readonly phase: RootPhase;
  readonly asking: boolean;
  readonly busy: boolean;
  /** Disconnected from the service: Continue, stop, and be sure to stop.*/
  readonly frozen?: boolean;
  readonly errorText?: string;
  readonly onAsk: (open: boolean) => void;
  readonly onStop: () => void;
  /** If you don't, you can't go on: the button is ash, and it says ".*/
  readonly onResume?: () => void;
}

/** Pure display: "Continue" "Stop" has been interrupted, and all that's going and suspended is "Stop," and nothing's over.*/
export function TaskControls(props: TaskControlsProps) {
  if (!canStop(props.phase)) return null;
  const ids = IDS[props.place];
  const held = props.busy || props.frozen === true;
  return (
    <span className="c-task-controls">
      {props.phase !== 'interrupted' ? null : (
        <>
          <button type="button" data-test={ids.resume} disabled={held || props.onResume === undefined} onClick={props.onResume}>{T.resume}</button>
          {props.onResume === undefined ? <small className="c-task-controls__note">{T.notYet}</small> : null}
        </>
      )}
      {props.asking ? (
        <span className="c-task-controls__ask">
          {T.stopAsk}
          <button type="button" data-test={ids.confirm} disabled={held} onClick={props.onStop}>{T.stopConfirm}</button>
          <button type="button" data-test={ids.cancel} onClick={() => { props.onAsk(false); }}>{T.stopCancel}</button>
        </span>
      ) : (
        <button type="button" data-test={ids.stop} disabled={held} onClick={() => { props.onAsk(true); }}>{T.stop}</button>
      )}
      {props.errorText === undefined ? null : <span className="c-task-controls__error" role="alert" data-test={ids.error}>{props.errorText}</span>}
    </span>
  );
}

/** Answer store: Ask no questions, read mistakes from local status in transit.*/
export function TaskControlsConnected({ task, place }: { readonly task: TaskState; readonly place: ControlPlace }) {
  const store = useStore();
  const local = useStoreSelector((snapshot) => snapshot.local);
  const rootTaskId = task.taskId;
  const stop = controlStatus(local, stopControl(rootTaskId));
  const resume = controlStatus(local, resumeControl(rootTaskId));
  const errorText = stop.errorText ?? resume.errorText;
  const frozen = useCommandsFrozen();
  return (
    <TaskControls place={place} phase={rootPhase(task)} asking={local.drafts[askKey(place, rootTaskId)] === '1'}
      busy={stop.busy || resume.busy} frozen={frozen}
      {...(errorText === undefined ? {} : { errorText })}
      onAsk={(open) => { askStop(store, place, rootTaskId, open); }}
      // void: The expected failure of the command is pending It shows that the only thing to throw is a flaw, making it an unprocessed rejection.
      onStop={() => { void stopRoot(store, rootTaskId); }}
      // void: I say, the expected failure of the continuation is also written by the button.
      onResume={() => { void resumeRoot(store, rootTaskId); }} />
  );
}

function Title({ task }: { readonly task: TaskState }) {
  return typeof task.title === 'string' ? <>{task.title}</> : <ModelTextView text={task.title} variant="inline" />;
}

/** Breaked: The one when it was restarted task.paused Time.*/
function pausedAt(task: TaskState): EpochMs {
  return task.root?.paused.since ?? task.status.since;
}

/** Title line for the task in the dialogue view: title, state, intervention as it can be.*/
export function RootTaskHead({ task, formatTime }: { readonly task: TaskState; readonly formatTime: (at: EpochMs) => string }) {
  const phase = rootPhase(task);
  return (
    <div className="c-chat__task" data-test={TEST_IDS.taskHead}>
      <strong className="c-chat__task-title"><Title task={task} /></strong>{' · '}
      <span className="c-chat__task-status" data-test={TEST_IDS.taskStatus} data-phase={phase}>{phaseText(phase, formatTime(pausedAt(task)))}</span>{' '}
      <TaskControlsConnected task={task} place="head" />
    </div>
  );
}

/** One of the interrupted tasks in "when you're dealing with": which mission, because of when the restart was interrupted, was selected to continue or stop (Section 8.1).*/
export function InterruptedItem({ task, formatTime }: { readonly task: TaskState; readonly formatTime: (at: EpochMs) => string }) {
  return (
    <li className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="interrupted">
      <span><Title task={task} />{` · ${T.interrupted(formatTime(pausedAt(task)))}`}</span>
      <TaskControlsConnected task={task} place="inbox" />
    </li>
  );
}
