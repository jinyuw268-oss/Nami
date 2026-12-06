// 根任务的“继续”“停止”（07 第 8.4、12.2 节）：对话视图的任务标题处一组，“等你处理”里已中断的那一项上一组。
// “停止”发 intervention.stop，目标是整个任务；停了不能恢复，点了先问一次（07 第 8.4 节），问的状态记在本地草稿里，两处各问各的。
// “继续”发 task.resume，参数只有根任务标识（protocol 的 TaskResumeParams；路径里带这个标识，请求体没有别的字段）。
// 不做乐观更新：发出后按钮不能再点，状态的变化等推送来的事件（07 第 3.3 节）。位置和样子随第二轮设计再调。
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

/** 点“停止”问一次（open 为真），“不停了”收起。 */
export function askStop(store: UiStore<unknown>, place: ControlPlace, rootTaskId: TaskId, open: boolean): void {
  store.local((local) => withDraft(local, askKey(place, rootTaskId), open ? '1' : ''));
}

/** 继续被中断或你暂停的根任务：task.resume，参数只有根任务标识。 */
export function resumeRoot(store: UiStore<unknown>, rootTaskId: TaskId): Promise<CommandOutcome> {
  return store.send('task.resume', { rootTaskId }, resumeControl(rootTaskId));
}

/** 暂停整个任务：task.pause，参数只有根任务标识。 */
export function pauseRoot(store: UiStore<unknown>, rootTaskId: TaskId): Promise<CommandOutcome> {
  return store.send('task.pause', { rootTaskId }, pauseControl(rootTaskId));
}

/** 确定停止：intervention.stop，目标是整个任务；成功后收起两处的确认，失败留着、错误写在按钮旁。 */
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
  /** 与本机服务断开：继续、停止、确定停止都停用。 */
  readonly frozen?: boolean;
  readonly errorText?: string;
  readonly onAsk: (open: boolean) => void;
  readonly onStop: () => void;
  /** 没给就是“继续”还发不了：按钮置灰，旁边写“（还没开放）”。 */
  readonly onResume?: () => void;
}

/** 纯展示：已中断的有“继续”“停止”，进行中和已暂停的只有“停止”，结束了的什么也没有。 */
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

/** 接 store：问没问、在途、错误都从本地状态读。 */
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
      // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷，让它成为未处理的拒绝。
      onStop={() => { void stopRoot(store, rootTaskId); }}
      // void：同上，继续的预期失败也写在按钮旁。
      onResume={() => { void resumeRoot(store, rootTaskId); }} />
  );
}

function Title({ task }: { readonly task: TaskState }) {
  return typeof task.title === 'string' ? <>{task.title}</> : <ModelTextView text={task.title} variant="inline" />;
}

/** 已中断的时刻：重启时那条 task.paused 的时间。 */
function pausedAt(task: TaskState): EpochMs {
  return task.root?.paused.since ?? task.status.since;
}

/** 对话视图里任务的标题行：标题、现在的状态、能做的介入。 */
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

/** “等你处理”里已中断的一项：哪个任务、因重启中断于何时，就地选继续或停止（07 第 8.1 节）。 */
export function InterruptedItem({ task, formatTime }: { readonly task: TaskState; readonly formatTime: (at: EpochMs) => string }) {
  return (
    <li className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="interrupted">
      <span><Title task={task} />{` · ${T.interrupted(formatTime(pausedAt(task)))}`}</span>
      <TaskControlsConnected task={task} place="inbox" />
    </li>
  );
}
