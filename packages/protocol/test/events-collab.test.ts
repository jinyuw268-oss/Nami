// Catalogue description of six areas of collaboration (01 Section 3.4; 04b Section 2, 16: 27 Descriptions of the various types, cross-references, re-checks required, association numbers, three catalogue rules of origin.
// The overall comparison is: EventTypeSpec Yes.modelText fields, check:modeltext It's not meant to be a model text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  artifactRecordedData, assignmentCancelledData, assignmentCompletedData, assignmentCreatedData, assignmentFailedData, assignmentInterruptedData,
  assignmentProgressReportedData, assignmentReportedData, assignmentResumedData, assignmentStartedData, COLLAB_EVENTS, coreEventCatalog,
  handoffDeliveredData, messageDeliveredData, messageSentData, planConfirmedData, planDiscardedData, planProposedData, planRevisedData,
  taskCancelledData, taskCompletedData, taskCreatedData, taskFailedData, taskPausedData, taskReadyData, taskReopenedData,
  taskResumedData, taskStoppedData, taskUpdatedData,
  type EventDraft, type EventType, type Schema, type Scope, type ScopeKey,
} from '../src/index.js';

const ROOT = 'tsk_01J0000000000000000000000R';
const TASK = 'tsk_01J0000000000000000000000T';
const AGENT = 'agt_01J0000000000000000000000A';
const ASG = 'asg_01J0000000000000000000000A';
const PLAN = 'pln_01J0000000000000000000000P';
const HOF = 'hof_01J0000000000000000000000H';
const ART = 'art_01J0000000000000000000000A';

interface Rules {
  scope: ScopeKey[];
  corr: 'required' | 'optional';
  blobs: 'none' | 'optional';
  textPaths?: string[];                // In the notes.modelText The one in the column.
  producers?: string[];
  provenance?: string[];
}

function spec(type: EventType, payload: Schema<unknown>, rules: Rules): unknown {
  return {
    type, v: 1, owner: '04', producers: rules.producers ?? ['orchestrator'], provenance: rules.provenance ?? ['observed'], scope: rules.scope,
    corr: rules.corr, payload, modelText: rules.textPaths ?? [], blobs: rules.blobs, durable: true,
  };
}

const ITEM_TEXT = ['assignee.name', 'assignee.role.duties', 'assignee.role.title', 'brief', 'expectedOutputs[].name', 'title'];
const under = (prefix: string, paths: string[]): string[] => paths.map((path) => `${prefix}.${path}`);

const EXPECTED: readonly unknown[] = [
  spec('artifact.recorded', artifactRecordedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['name'] }),
  spec('assignment.cancelled', assignmentCancelledData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('assignment.completed', assignmentCompletedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('assignment.created', assignmentCreatedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('assignment.failed', assignmentFailedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['error.detail'] }),
  spec('assignment.interrupted', assignmentInterruptedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('assignment.progress_reported', assignmentProgressReportedData, { scope: ['assignmentId'], corr: 'optional', blobs: 'none', provenance: ['external'] }),
  spec('assignment.reported', assignmentReportedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['error.detail', 'summary'] }),
  spec('assignment.resumed', assignmentResumedData, { scope: ['assignmentId'], corr: 'optional', blobs: 'none' }),
  spec('assignment.started', assignmentStartedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('handoff.delivered', handoffDeliveredData, { scope: [], corr: 'required', blobs: 'none' }),
  spec('message.delivered', messageDeliveredData, { scope: [], corr: 'optional', blobs: 'none', producers: ['runtime'] }),
  spec('message.sent', messageSentData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['body', 'summary'] }),
  spec('plan.confirmed', planConfirmedData, { scope: [], corr: 'required', blobs: 'none' }),
  spec('plan.discarded', planDiscardedData, { scope: [], corr: 'required', blobs: 'none' }),
  spec('plan.proposed', planProposedData, { scope: [], corr: 'required', blobs: 'optional', textPaths: [...under('items[]', ITEM_TEXT), 'rationale'] }),
  spec('plan.revised', planRevisedData, {
    scope: [], corr: 'required', blobs: 'optional',
    textPaths: [...under('changes[].item', ITEM_TEXT), ...under('changes[].set', ITEM_TEXT), ...under('items[]', ITEM_TEXT), 'reason'],
  }),
  spec('task.cancelled', taskCancelledData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('task.completed', taskCompletedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('task.created', taskCreatedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['brief', 'expectedOutputs[].name', 'title'] }),
  spec('task.failed', taskFailedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['error.detail'] }),
  spec('task.paused', taskPausedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('task.ready', taskReadyData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('task.reopened', taskReopenedData, { scope: [], corr: 'optional', blobs: 'optional', textPaths: ['reason'] }),
  spec('task.resumed', taskResumedData, { scope: [], corr: 'optional', blobs: 'none' }),
  spec('task.stopped', taskStoppedData, { scope: ['rootTaskId', 'taskId'], corr: 'optional', blobs: 'none' }),
  spec('task.updated', taskUpdatedData, {
    scope: ['rootTaskId', 'taskId'], corr: 'optional', blobs: 'optional', textPaths: ['set.brief', 'set.expectedOutputs[].name', 'set.title'],
  }),
];

test('[CR-11] 协作六个领域：27 种类型都登记在核心目录里，说明照 01 第 3.4 节、04b 第 16 节（归 04，产生者 orchestrator，message.delivered 是 runtime）', () => {
  assert.deepEqual([...COLLAB_EVENTS], EXPECTED);
  for (const one of COLLAB_EVENTS) assert.equal(coreEventCatalog.get(one.type), one);
});

function paths(result: { ok: boolean; issues?: readonly { path: string }[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((issue) => issue.path);
}

function check(draft: EventDraft): string[] {
  const producer = coreEventCatalog.get(draft.type)?.producers[0] ?? '';
  return paths(coreEventCatalog.checkDraft(draft, producer));
}

const actor = { kind: 'system', module: 'orchestrator' } as const;

test('[I-02] 必填关联：task.updated、task.stopped 缺 rootTaskId 或 taskId，都报在 scope 上；plan.revision_rejected 已删（04b Z-256）', () => {
  assert.equal(coreEventCatalog.get('plan.revision_rejected'), undefined);
  const stopped = { taskId: TASK, by: 'task' };
  assert.deepEqual(check({ type: 'task.stopped', provenance: 'observed', actor, scope: { rootTaskId: ROOT }, data: stopped }), ['scope.taskId']);
  assert.deepEqual(check({ type: 'task.stopped', provenance: 'observed', actor, scope: { taskId: TASK }, data: stopped }), ['scope.rootTaskId']);
  const updated = { taskId: TASK, planId: PLAN, revision: 3, set: { dependsOn: [] } };
  assert.deepEqual(check({ type: 'task.updated', provenance: 'observed', actor, scope: {}, data: updated }), ['scope.rootTaskId', 'scope.taskId']);
});

test('[I-02] 必填关联：assignment.resumed、assignment.progress_reported 缺 assignmentId 报 scope.assignmentId', () => {
  const resumed = { assignmentId: ASG, after: 'interrupted' };
  assert.deepEqual(check({ type: 'assignment.resumed', provenance: 'observed', actor, scope: { taskId: TASK }, data: resumed }), ['scope.assignmentId']);
  const progress = { providerId: 'fake', text: '第 2 步' };
  const external = { kind: 'external', provider: 'fake' } as const;
  assert.deepEqual(check({ type: 'assignment.progress_reported', provenance: 'external', actor: external, scope: {}, data: progress }), ['scope.assignmentId']);
});

test('[I-02] 关联号：plan.* 一律要带（方案的提出、修订、确认用 planId，01 第 2.3 节），handoff.delivered 要带（用 handoffId）', () => {
  const scope: Scope = { rootTaskId: ROOT };
  assert.deepEqual(check({ type: 'plan.discarded', provenance: 'observed', actor, scope, data: { planId: PLAN, revision: 1 } }), ['corr']);
  assert.deepEqual(check({ type: 'plan.confirmed', provenance: 'observed', actor, scope, data: { planId: PLAN, revision: 1, by: 'user' } }), ['corr']);
  const handoff = {
    handoffId: HOF, fromAgentId: AGENT, toAgentId: AGENT, artifacts: [ART], fromTaskId: TASK, forTaskId: null, fromStillBusy: false, sameAgent: true,
  };
  assert.deepEqual(check({ type: 'handoff.delivered', provenance: 'observed', actor, scope, data: handoff }), ['corr']);
  assert.deepEqual(check({ type: 'handoff.delivered', provenance: 'observed', actor, scope, corr: HOF, data: handoff }), []);
});

test('[I-19] 来源性质：assignment.progress_reported 只能是 external，写成 observed 报 provenance；task.completed 只能是 observed（I-05）', () => {
  const progress = { providerId: 'fake', text: '第 2 步' };
  assert.deepEqual(check({ type: 'assignment.progress_reported', provenance: 'observed', actor, scope: { assignmentId: ASG }, data: progress }), ['provenance']);
  const completed = { taskId: TASK, artifacts: [ART], assignmentId: ASG };
  assert.deepEqual(check({ type: 'task.completed', provenance: 'model', actor, scope: { taskId: TASK }, data: completed }), ['provenance']);
  assert.deepEqual(check({ type: 'task.completed', provenance: 'external', actor, scope: { taskId: TASK }, data: completed }), ['provenance']);
});

test('[I-02] 产生模块：message.delivered 只由 runtime 写，其余由 orchestrator 写', () => {
  const delivered: EventDraft = {
    type: 'message.delivered', provenance: 'observed', actor, scope: { agentId: AGENT },
    data: { messageId: 'msg_01J0000000000000000000000M', modelCallId: 'mdl_01J0000000000000000000000M' },
  };
  assert.equal(coreEventCatalog.checkDraft(delivered, 'runtime').ok, true);
  assert.equal(coreEventCatalog.checkDraft(delivered, 'orchestrator').ok, false);
  assert.equal(coreEventCatalog.checkDraft({ ...delivered, type: 'task.ready', data: { taskId: TASK } }, 'runtime').ok, false);
});
