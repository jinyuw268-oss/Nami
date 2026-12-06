// plan.*, task.* Data (%)04b Section 2.1, 2.2, 10, 16: Each complete and one unqualified sample.
// Samples are marked as exported data interfaces (composer check templates are compatible) and handed over to coreEventCatalog.checkDraft (check and check rules to recognize it)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coreEventCatalog,
  type EventDraft, type EventType, type PlanChange, type PlanConfirmedData, type PlanDiscardedData, type PlanItem, type PlanProposedData,
  type PlanRevisedData, type TaskCancelledData, type TaskCompletedData, type TaskCreatedData, type TaskFailedData,
  type TaskPausedData, type TaskReadyData, type TaskReopenedData, type TaskResumedData, type TaskStoppedData, type TaskUpdatedData, type Scope,
} from '../src/index.js';

const ROOT = 'tsk_01J0000000000000000000000R';
const TASK = 'tsk_01J0000000000000000000000T';
const UP = 'tsk_01J0000000000000000000000V';
const AGENT = 'agt_01J0000000000000000000000A';
const LEAD = 'agt_01J0000000000000000000000K';
const ASG = 'asg_01J0000000000000000000000A';
const PLAN = 'pln_01J0000000000000000000000P';
const ART = 'art_01J0000000000000000000000A';
const TEMPLATE = 'tmp_01J0000000000000000000000T';
const SCOPE: Scope = { rootTaskId: ROOT, taskId: TASK, agentId: LEAD, assignmentId: ASG };

function draft(type: EventType, data: unknown, over: Partial<EventDraft> = {}): EventDraft {
  return { type, provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' }, scope: SCOPE, corr: PLAN, data, ...over };
}

function issues(type: EventType, data: unknown, over: Partial<EventDraft> = {}): string[] {
  const result = coreEventCatalog.checkDraft(draft(type, data, over), coreEventCatalog.get(type)?.producers[0] ?? '');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

/** Remove one field (unqualified sample); value of unread field.*/
function without(value: object, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

const research: PlanItem = {
  itemId: 'i1', title: { modelText: '框架甲调研' }, brief: { modelText: '读官方文档，写一份笔记' },
  assignee: {
    kind: 'new', slotKey: 'researcher', name: { modelText: '检索员一' }, role: { title: { modelText: '检索员' }, duties: { modelText: '查资料' } },
    modelRef: { providerId: 'deepseek', modelId: 'deepseek-chat' }, layers: ['fs', 'browser'],
  },
  layers: ['fs', 'browser'], dependsOn: [],
  expectedOutputs: [{ key: 'notes', name: { modelText: '框架甲调研笔记' }, kind: 'file', pathHint: 'notes/a.md', origin: 'new', required: true }],
  sites: ['example.com', '*.example.org'], provider: 'builtin',
};
const summary: PlanItem = {
  itemId: 'i2', title: '汇总', brief: '把笔记合成一份对比', assignee: { kind: 'existing', agentId: AGENT, modelRef: { providerId: 'deepseek', modelId: 'deepseek-reasoner' } },
  layers: ['fs'], dependsOn: ['i1'], expectedOutputs: [{ key: 'report', name: '对比报告', kind: 'text', origin: 'existing', required: false }], provider: 'fake',
};

test('[I-06] plan.proposed：主管提出的方案带 1 至 20 项，每项至少一个预期产出，第一个修订号是 1', () => {
  const data: PlanProposedData = { planId: PLAN, rootTaskId: ROOT, revision: 1, items: [research, summary], rationale: { modelText: '先查再汇总' } };
  assert.deepEqual(issues('plan.proposed', data), []);
  assert.deepEqual(issues('plan.proposed', { ...data, revision: 2 }), ['data.revision']);
  assert.deepEqual(issues('plan.proposed', { ...data, items: [] }), ['data.items']);
  assert.deepEqual(issues('plan.proposed', { ...data, items: [{ ...research, expectedOutputs: [] }] }), ['data.items[0].expectedOutputs']);
  assert.deepEqual(issues('plan.proposed', { ...data, items: [{ ...research, assignee: { kind: 'lead' } }] }), ['data.items[0].assignee.kind']);
  assert.deepEqual(issues('plan.proposed', { ...data, items: [without(summary, 'provider')] }), ['data.items[0].provider']);
  assert.deepEqual(issues('plan.proposed', without(data, 'rationale')), ['data.rationale']);
});

test('[I-06] plan.revised：changes 是增、删、改三种，items 是改后的全份；改的 set 不能改 itemId', () => {
  const changes: PlanChange[] = [
    { op: 'add', item: { itemId: 'i4', title: '补查框架乙', brief: '同上', assignee: { kind: 'existing', agentId: AGENT }, layers: ['fs'], dependsOn: [], expectedOutputs: summary.expectedOutputs } },
    { op: 'remove', itemId: 'i3' },
    { op: 'update', itemId: 'i1', set: { title: '框架甲与乙调研', dependsOn: [], provider: 'builtin' } },
  ];
  const data: PlanRevisedData = { planId: PLAN, revision: 3, base: 2, changes, items: [research, summary], reason: { modelText: '多查一个框架' } };
  assert.deepEqual(issues('plan.revised', data), []);
  assert.deepEqual(issues('plan.revised', { ...data, changes: [{ op: 'move', itemId: 'i1' }] }), ['data.changes[0].op']);
  assert.deepEqual(issues('plan.revised', { ...data, changes: [{ op: 'update', itemId: 'i1', set: { itemId: 'i9' } }] }), ['data.changes[0].set.itemId']);
  assert.deepEqual(issues('plan.revised', without(data, 'base')), ['data.base']);
});

test('[I-06] plan.confirmed、plan.discarded：带修订号；按模板开工时 by 为 template 并带模板；开工后主管的修订随写随生效，by 为 lead', () => {
  const byUser: PlanConfirmedData = { planId: PLAN, revision: 1, by: 'user' };
  const byTemplate: PlanConfirmedData = { planId: PLAN, revision: 1, by: 'template', templateId: TEMPLATE, templateVersion: 4 };
  assert.deepEqual(issues('plan.confirmed', byUser), []);
  assert.deepEqual(issues('plan.confirmed', byTemplate), []);
  assert.deepEqual(issues('plan.confirmed', { planId: PLAN, revision: 3, by: 'lead' }), []);
  assert.deepEqual(issues('plan.confirmed', { ...byUser, by: 'agent' }), ['data.by']);
  assert.deepEqual(issues('plan.confirmed', { ...byTemplate, templateVersion: 0 }), ['data.templateVersion']);
  const discarded: PlanDiscardedData = { planId: PLAN, revision: 2 };
  assert.deepEqual(issues('plan.discarded', discarded), []);
  assert.deepEqual(issues('plan.discarded', without(discarded, 'revision')), ['data.revision']);
});


const rootCreated: TaskCreatedData = {
  taskId: ROOT, parentId: null, title: '调研两个框架', request: '调研两个框架写一份对比', workspace: 'out/tmp/collab-sample/work',
  team: { source: 'none' }, start: 'solo', leadAgentId: LEAD, maxParallel: 4,
};
const childCreated: TaskCreatedData = {
  taskId: TASK, parentId: ROOT, title: { modelText: '框架甲调研' }, brief: { modelText: '读官方文档' }, planId: PLAN, planItemId: 'i1', revision: 1,
  assigneeAgentId: AGENT, dependsOn: [UP], expectedOutputs: research.expectedOutputs, layers: ['fs'], provider: 'builtin',
};

test('[I-06] task.created：根任务带原话、工作文件夹、团队、开工方式；方案项产生的子任务带方案、修订号和负责人', () => {
  assert.deepEqual(issues('task.created', rootCreated), []);
  assert.deepEqual(issues('task.created', { ...rootCreated, team: { source: 'preset', templateId: TEMPLATE, templateVersion: 2 }, start: 'plan_first' }), []);
  assert.deepEqual(issues('task.created', childCreated), []);
  assert.deepEqual(issues('task.created', without(childCreated, 'brief')), ['data.brief']);
  assert.deepEqual(issues('task.created', { ...rootCreated, team: { source: 'market' } }), ['data.team.source']);
  assert.deepEqual(issues('task.created', { ...rootCreated, start: 'auto' }), ['data.start']);
});

test('[I-02] task.ready：只带 taskId', () => {
  const data: TaskReadyData = { taskId: TASK };
  assert.deepEqual(issues('task.ready', data), []);
  assert.deepEqual(issues('task.ready', { taskId: 'tsk_short' }), ['data.taskId']);
});

test('[I-05] task.completed：带产出和完成它的委派（完成只来自系统观察，来源性质只能是 observed）', () => {
  const data: TaskCompletedData = { taskId: TASK, artifacts: [ART], assignmentId: ASG };
  assert.deepEqual(issues('task.completed', data), []);
  assert.deepEqual(issues('task.completed', without(data, 'assignmentId')), ['data.assignmentId']);
  assert.deepEqual(issues('task.completed', { ...data, artifacts: ['tcl_01J0000000000000000000000A'] }), ['data.artifacts[0]']);
});

test('[I-02] task.failed：error 是 AssignmentError，detail 是模型写的理由', () => {
  const data: TaskFailedData = {
    taskId: TASK, assignmentId: ASG,
    error: { kind: 'gave_up', message: '负责人放弃了', modelCallId: 'mdl_01J0000000000000000000000M', detail: { modelText: '网页打不开' } },
  };
  assert.deepEqual(issues('task.failed', data), []);
  assert.deepEqual(issues('task.failed', { ...data, error: { kind: 'oops', message: '出错' } }), ['data.error.kind']);
  assert.deepEqual(issues('task.failed', { ...data, error: { kind: 'model', message: '模型连接中断', detail: '不是模型文字的写法' } }), ['data.error.detail']);
});

test('[I-02] task.cancelled：reason 取 user、stopped_root、plan_discarded、plan_changed', () => {
  const data: TaskCancelledData = { taskId: TASK, reason: 'plan_discarded' };
  assert.deepEqual(issues('task.cancelled', data), []);
  assert.deepEqual(issues('task.cancelled', { ...data, reason: 'budget' }), ['data.reason']);
});

test('[I-07] task.reopened：退回的人、模型写的理由、第几次退回', () => {
  const data: TaskReopenedData = { taskId: UP, byAgentId: AGENT, reason: { modelText: '笔记少了第三节' }, returnCount: 1 };
  assert.deepEqual(issues('task.reopened', data), []);
  assert.deepEqual(issues('task.reopened', { ...data, reason: '普通字符串' }), ['data.reason']);
  assert.deepEqual(issues('task.reopened', { ...data, returnCount: 0 }), ['data.returnCount']);
});

test('[I-02] task.paused、task.resumed：暂停带原因（budget、interrupted、user），继续不带', () => {
  const paused: TaskPausedData = { taskId: ROOT, reason: 'interrupted' };
  assert.deepEqual(issues('task.paused', paused), []);
  assert.deepEqual(issues('task.paused', { ...paused, reason: 'stopped' }), ['data.reason']);
  const resumed: TaskResumedData = { taskId: ROOT };
  assert.deepEqual(issues('task.resumed', resumed), []);
  assert.deepEqual(issues('task.resumed', { taskId: ROOT, reason: 'user' }), ['data.reason']);
});

test('[I-02] task.updated：生效的修订改了说明、依赖、层或负责人；set 里只认这几样', () => {
  const data: TaskUpdatedData = {
    taskId: TASK, planId: PLAN, revision: 3,
    set: { title: { modelText: '框架甲与乙调研' }, brief: '两个都查', dependsOn: [UP], layers: ['fs'], assigneeAgentId: AGENT, expectedOutputs: research.expectedOutputs },
  };
  assert.deepEqual(issues('task.updated', data), []);
  assert.deepEqual(issues('task.updated', { ...data, set: { owner: AGENT } }), ['data.set.owner']);
  assert.deepEqual(issues('task.updated', without(data, 'revision')), ['data.revision']);
});

test('[I-02] task.stopped：by 是 StopTarget 的种类（root、task、agent），assignmentId 可选', () => {
  const data: TaskStoppedData = { taskId: TASK, assignmentId: ASG, by: 'agent' };
  assert.deepEqual(issues('task.stopped', data), []);
  assert.deepEqual(issues('task.stopped', { taskId: TASK, by: 'task' }), []);
  assert.deepEqual(issues('task.stopped', { ...data, by: 'user' }), ['data.by']);
});
