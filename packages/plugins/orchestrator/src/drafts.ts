// Draft events organized in collaboration (in English)04b Section 2, 6, 10, 13: Pure function, only spelling shape; when to write, and who to use.
// Large-Branch Reference 01 Insert Section 6.4 blobs (I-18)...and the text of the model is always packaged.ModelText, do not read (CR-12).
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

/** Root Task title Take 40 words (in the original language)04b Section 2.2; by character number, not to be detached from proxy pairs.*/
export function titleOf(request: string): string {
  return [...request].slice(0, 40).join('');
}

/** In the same writing, there is a result to be returned after the end of an assignment (see annex II).04b Section 3.3.*/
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

/** 6.5: Failure to perform work assignment (single-described failure of the mission), same assignment.failed → task.failed → assignment.reported. */
export function failure(asg: AssignmentState, error: AssignmentError, evidence: Evidence, actor: ActorRef, summary?: ModelText): EventDraft[] {
  return [
    draft('assignment.failed', { assignmentId: asg.assignmentId, error }, actor, scopeOf(asg)),
    draft('task.failed', { taskId: asg.taskId, assignmentId: asg.assignmentId, error }, actor, scopeOf(asg)),
    reported(asg, 'failed', evidence, actor, { error, ...(summary === undefined ? {} : { summary }) }),
  ];
}

/** 10.3: One assignment (stopping, reassignment, cancellation by superior) cancelled and the same results returned.*/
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

/** 6.2: Delivery of the message, supervisor (or separately, the person who gave the message)Agent You, with the output delivered.*/
export function deliveryMessage(
  messageId: MessageId, agentId: AgentId, summary: ModelText, artifacts: ArtifactId[], asg: AssignmentState,
): EventDraft<'message.sent'> {
  return draft('message.sent', {
    messageId, from: { kind: 'agent', agentId }, to: { kind: 'user' }, kind: 'chat', summary, body: summary, attachments: artifacts, route: 'user',
  }, SYSTEM, scopeOf(asg));
}

/** 13: Closure event completed at restart (or normal exit) - Ongoing assignment interrupted and ongoing root mission suspended (01 Table for Section 9.1 step 4).*/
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
