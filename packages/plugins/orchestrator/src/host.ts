// Give it to me.Agent Provider ' s Returning Access (04b Section 8, 14 SubAgentHost: A single assignment has been made, and who is not the one to report.
// P2-03: Proposed programme / revised completed; P2-05: Submission complete, return_for_revision Achieved; report_status By runtime Substitute agent.status_claimed.
import type { AssignmentJob, CollabResult, DeclaredOutput, PlanChangeInput, SubAgentHost } from '@product/contracts';
import type { ArtifactId, MessageId, PlanItemInput, TaskId } from '@product/protocol';

export interface HostOps {
  proposePlan(job: AssignmentJob, items: PlanItemInput[], rationale: string): Promise<CollabResult>;
  revisePlan(job: AssignmentJob, changes: PlanChangeInput[], reason: string): Promise<CollabResult>;
  complete(job: AssignmentJob, outputs: readonly DeclaredOutput[], summary: string): Promise<CollabResult>;
  deliver(job: AssignmentJob, summary: string, outputs: readonly DeclaredOutput[], artifacts: readonly ArtifactId[]): Promise<CollabResult>;
  fail(job: AssignmentJob, reason: string, summary: string | undefined): Promise<CollabResult>;
  progress(job: AssignmentJob, note: { text: string; stage?: string }): Promise<void>;
  sendMessage(job: AssignmentJob, to: string, summary: string, body: string): Promise<CollabResult>;
  ask(job: AssignmentJob, to: string, summary: string, question: string): Promise<CollabResult>;
  reply(job: AssignmentJob, messageId: MessageId, summary: string, answer: string): Promise<CollabResult>;
  returnForRevision(job: AssignmentJob, taskId: TaskId, reason: string): Promise<CollabResult>;
}

const LATER: CollabResult = { ok: false, text: '这个协作动作在阶段 2 才有；单独交代的任务做完用 deliver 交付，做不下去用 fail 说明原因。' };
const USE_DELIVER: CollabResult = { ok: false, text: '单独交代的任务没有上级可交，用 deliver 直接交给用户。' };

export function createHost(ops: HostOps, job: AssignmentJob, signal: AbortSignal): SubAgentHost {
  const childWork = job.purpose === 'work' && job.taskId !== job.rootTaskId;
  const canRevise = job.purpose === 'plan' || (job.purpose === 'work' && job.role === 'lead');
  const canReturn = job.purpose === 'work' && job.role !== 'solo';
  return {
    signal,
    proposePlan: (items, rationale) => ops.proposePlan(job, items, rationale),
    revisePlan: (changes, reason) => (canRevise ? ops.revisePlan(job, changes, reason) : Promise.resolve(LATER)),
    listAgents: () => Promise.resolve([]),
    complete: (outputs, summary) => (childWork ? ops.complete(job, outputs, summary) : Promise.resolve(USE_DELIVER)),
    deliver: (summary, outputs, artifacts) => ops.deliver(job, summary, outputs ?? [], artifacts ?? []),
    fail: (reason, summary) => ops.fail(job, reason, summary),
    sendMessage: (to, summary, body) => ops.sendMessage(job, to, summary, body),
    ask: (to, summary, question) => ops.ask(job, to, summary, question),
    reply: (messageId, summary, answer) => ops.reply(job, messageId, summary, answer),
    returnForRevision: (taskId, reason) => (canReturn ? ops.returnForRevision(job, taskId, reason) : Promise.resolve(LATER)),
    reportStatus: () => Promise.resolve(LATER),
    progress: (note) => ops.progress(job, note),
  };
}
