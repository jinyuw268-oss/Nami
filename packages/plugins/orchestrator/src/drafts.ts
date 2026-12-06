// 协作编排写的事件草稿（04b 第 2、6、10、13 节）：纯函数，只拼形状；什么时候写、和谁同一批由调用方定。
// 大块内容引用照 01 第 6.4 节列进 blobs（I-18）。模型写的文字一律整体包成 ModelText，不读内容（CR-12）。
import type { AssignmentState, TaskState } from '@product/projection';
import type {
  ActorRef, AgentId, ArtifactId, ArtifactRecordedData, AssignmentError, BlobRef, EventDraft, EventType, Evidence, MessageId, ModelText,
  AssignmentCreatedData, PayloadOf, Scope, Seq, StopTarget, TaskId,
} from '@product/protocol';

export const SYSTEM: ActorRef = { kind: 'system', module: 'orchestrator' };

export function draft<T extends EventType>(
  type: T, data: PayloadOf<T>, actor: ActorRef, scope: Scope, extra: { cause?: Seq; blobs?: BlobRef[]; corr?: string } = {},
): EventDraft<T> {
  return {
    type, provenance: 'observed', actor, scope, data,
    ...(extra.cause === undefined ? {} : { cause: extra.cause }),
    ...(extra.corr === undefined ? {} : { corr: extra.corr }),
    ...(extra.blobs === undefined || extra.blobs.length === 0 ? {} : { blobs: extra.blobs }),
  };
}

export const said = (text: string): ModelText => ({ modelText: text });

export function scopeOf(asg: Pick<AssignmentState, 'rootTaskId' | 'taskId' | 'assigneeAgentId' | 'assignmentId'>): Scope {
  return { rootTaskId: asg.rootTaskId, taskId: asg.taskId, agentId: asg.assigneeAgentId, assignmentId: asg.assignmentId };
}

/** 根任务的 title 取你原话的前 40 个字（04b 第 2.2 节）；按字符数，不切开代理对。 */
export function titleOf(request: string): string {
  return [...request].slice(0, 40).join('');
}

/** 同一批写入里，结束一个委派后必有一条结果回传（04b 第 3.3 节）。 */
export function reported(
  asg: AssignmentState, outcome: 'completed' | 'failed' | 'cancelled', evidence: Evidence, actor: ActorRef,
  extra: { summary?: ModelText; artifacts?: ArtifactId[]; error?: AssignmentError } = {},
): EventDraft<'assignment.reported'> {
  const to: AssignmentCreatedData['requester'] = asg.requester;
  return draft('assignment.reported', {
    assignmentId: asg.assignmentId, to, outcome, evidence, artifacts: extra.artifacts ?? [],
    ...(extra.summary === undefined ? {} : { summary: extra.summary }),
    ...(extra.error === undefined ? {} : { error: extra.error }),
  }, actor, scopeOf(asg));
}

/** 6.5：干活委派失败（单独交代的就是根任务失败），同一批 assignment.failed → task.failed → assignment.reported。 */
export function failure(asg: AssignmentState, error: AssignmentError, evidence: Evidence, actor: ActorRef, summary?: ModelText): EventDraft[] {
  return [
    draft('assignment.failed', { assignmentId: asg.assignmentId, error }, actor, scopeOf(asg)),
    draft('task.failed', { taskId: asg.taskId, assignmentId: asg.assignmentId, error }, actor, scopeOf(asg)),
    reported(asg, 'failed', evidence, actor, { error, ...(summary === undefined ? {} : { summary }) }),
  ];
}

/** 10.3：取消一个委派（停止、改派、上级取消），同一批里带结果回传。 */
export function cancellation(
  asg: AssignmentState, reason: PayloadOf<'assignment.cancelled'>['reason'], evidence: Evidence, actor: ActorRef,
): EventDraft[] {
  return [
    draft('assignment.cancelled', { assignmentId: asg.assignmentId, reason }, actor, scopeOf(asg)),
    reported(asg, 'cancelled', evidence, actor),
  ];
}

export function stopRequested(target: StopTarget, actor: ActorRef, rootTaskId: TaskId): EventDraft<'intervention.stop_requested'> {
  return draft('intervention.stop_requested', { target }, actor, { rootTaskId });
}

export function artifactRecorded(data: ArtifactRecordedData, asg: AssignmentState, actor: ActorRef): EventDraft<'artifact.recorded'> {
  return draft('artifact.recorded', data, actor, scopeOf(asg), { blobs: data.blob === undefined ? [] : [data.blob] });
}

/** 6.2：交付消息，主管（或单独交代的那个 Agent）→ 你，附上交付的产出。 */
export function deliveryMessage(
  messageId: MessageId, agentId: AgentId, summary: ModelText, artifacts: ArtifactId[], asg: AssignmentState,
): EventDraft<'message.sent'> {
  return draft('message.sent', {
    messageId, from: { kind: 'agent', agentId }, to: { kind: 'user' }, kind: 'chat', summary, body: summary, attachments: artifacts, route: 'user',
  }, SYSTEM, scopeOf(asg));
}

/** 13：重启（或正常退出）时补写的结束事件——进行中的委派中断、进行中的根任务暂停（01 第 9.1 节第 4 步的表）。 */
export function interruption(roots: readonly TaskState[], live: readonly AssignmentState[]): EventDraft[] {
  return [
    ...roots.map((root) => draft('task.paused', { taskId: root.taskId, reason: 'interrupted' }, SYSTEM, { rootTaskId: root.taskId, taskId: root.taskId })),
    ...live.map((asg) => draft('assignment.interrupted', { assignmentId: asg.assignmentId }, SYSTEM, scopeOf(asg))),
  ];
}

export function startedOrResumed(asg: AssignmentState): EventDraft {
  const status = asg.status.value;
  if (status === 'queued') return draft('assignment.started', { assignmentId: asg.assignmentId }, SYSTEM, scopeOf(asg));
  return draft('assignment.resumed', { assignmentId: asg.assignmentId, after: status === 'interrupted' ? 'interrupted' : 'paused' }, SYSTEM, scopeOf(asg));
}
