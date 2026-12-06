// assignment.*, artifact.recorded, handoff.delivered, message.* Data (%)04b Sections 2.3 to 2.5, 6, 7, 8, 16:
// Each complete and qualified sample, at least one unqualified sample.coreEventCatalog.checkDraft.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coreEventCatalog,
  type ArtifactRecordedData, type AssignmentCancelledData, type AssignmentCompletedData, type AssignmentCreatedData, type AssignmentFailedData,
  type AssignmentInterruptedData, type AssignmentProgressReportedData, type AssignmentReportedData, type AssignmentResumedData,
  type AssignmentStartedData, type EventDraft, type EventType, type Evidence, type HandoffDeliveredData, type MessageDeliveredData,
  type MessageSentData, type Scope,
} from '../src/index.js';

const ROOT = 'tsk_01J0000000000000000000000R';
const TASK = 'tsk_01J0000000000000000000000T';
const DOWN = 'tsk_01J0000000000000000000000D';
const AGENT = 'agt_01J0000000000000000000000A';
const LEAD = 'agt_01J0000000000000000000000K';
const ASG = 'asg_01J0000000000000000000000A';
const PREV = 'asg_01J0000000000000000000000P';
const ART = 'art_01J0000000000000000000000A';
const TOOL = 'tcl_01J0000000000000000000000T';
const MSG = 'msg_01J0000000000000000000000M';
const ASK = 'msg_01J0000000000000000000000Q';
const CALL = 'mdl_01J0000000000000000000000M';
const HOF = 'hof_01J0000000000000000000000H';
const SCOPE: Scope = { rootTaskId: ROOT, taskId: TASK, agentId: AGENT, assignmentId: ASG };
const BLOB = { hash: 'c'.repeat(64), size: 2048, mime: 'text/markdown', name: 'a.md' };

function draft(type: EventType, data: unknown, over: Partial<EventDraft> = {}): EventDraft {
  return { type, provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' }, scope: SCOPE, corr: HOF, data, ...over };
}

function issues(type: EventType, data: unknown, over: Partial<EventDraft> = {}): string[] {
  const result = coreEventCatalog.checkDraft(draft(type, data, over), coreEventCatalog.get(type)?.producers[0] ?? '');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

/** Remove one field (unqualified sample); value of unread field.*/
function without(value: object, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

const created: AssignmentCreatedData = {
  assignmentId: ASG, taskId: TASK, assigneeAgentId: AGENT, requester: { kind: 'agent', agentId: LEAD }, purpose: 'work', attempt: 1,
  provider: 'builtin', reason: 'initial', modelRef: { providerId: 'deepseek', modelId: 'deepseek-chat' }, layers: ['fs', 'browser'],
};

test('[I-07] assignment.created：首次派出 reason 为 initial；改派、重试、退回带 trigger 和上一任；答疑带对应的提问', () => {
  assert.deepEqual(issues('assignment.created', created), []);
  const retry: AssignmentCreatedData = { ...created, attempt: 2, reason: 'retry', inheritsFrom: PREV, trigger: 41, carryOver: 'evidence' };
  assert.deepEqual(issues('assignment.created', retry), []);
  const consult: AssignmentCreatedData = { ...created, requester: { kind: 'user' }, purpose: 'consult', reason: 'consult', consultFor: ASK };
  assert.deepEqual(issues('assignment.created', consult), []);
  assert.deepEqual(issues('assignment.created', { ...created, reason: 'again' }), ['data.reason']);
  assert.deepEqual(issues('assignment.created', { ...created, requester: { kind: 'agent' } }), ['data.requester.agentId']);
  assert.deepEqual(issues('assignment.created', { ...retry, trigger: 0 }), ['data.trigger']);
  assert.deepEqual(issues('assignment.created', { ...created, attempt: 0 }), ['data.attempt']);
  assert.deepEqual(issues('assignment.created', without(created, 'modelRef')), ['data.modelRef']);
});

test('[I-02] assignment.started、assignment.interrupted：只带 assignmentId', () => {
  const started: AssignmentStartedData = { assignmentId: ASG };
  const interrupted: AssignmentInterruptedData = { assignmentId: ASG };
  assert.deepEqual(issues('assignment.started', started), []);
  assert.deepEqual(issues('assignment.interrupted', interrupted), []);
  assert.deepEqual(issues('assignment.started', {}), ['data.assignmentId']);
  assert.deepEqual(issues('assignment.interrupted', { assignmentId: TASK }), ['data.assignmentId']);
});

test('[I-05] assignment.completed：带产出和经哪条路完成（complete、deliver、plan_confirmed、reply）', () => {
  const data: AssignmentCompletedData = { assignmentId: ASG, artifacts: [ART], via: 'complete' };
  assert.deepEqual(issues('assignment.completed', data), []);
  assert.deepEqual(issues('assignment.completed', { ...data, via: 'auto' }), ['data.via']);
});

test('[I-02] assignment.failed、assignment.cancelled：失败带 AssignmentError，取消带原因', () => {
  const failed: AssignmentFailedData = { assignmentId: ASG, error: { kind: 'verification', message: '核对连续 3 次没通过' } };
  assert.deepEqual(issues('assignment.failed', failed), []);
  assert.deepEqual(issues('assignment.failed', { assignmentId: ASG, error: { kind: 'stuck' } }), ['data.error.message']);
  const cancelled: AssignmentCancelledData = { assignmentId: ASG, reason: 'parent_cancelled' };
  assert.deepEqual(issues('assignment.cancelled', cancelled), []);
  assert.deepEqual(issues('assignment.cancelled', { ...cancelled, reason: 'user' }), ['data.reason']);
});

test('[I-02] assignment.resumed：after 是 interrupted 或 paused', () => {
  const data: AssignmentResumedData = { assignmentId: ASG, after: 'paused' };
  assert.deepEqual(issues('assignment.resumed', data), []);
  assert.deepEqual(issues('assignment.resumed', { ...data, after: 'stopped' }), ['data.after']);
});

test('[I-19] assignment.progress_reported：外部提供者的进展，来源性质 external', () => {
  const data: AssignmentProgressReportedData = { providerId: 'fake', text: '已写好第一节', stage: 'writing' };
  const over = { provenance: 'external', actor: { kind: 'external', provider: 'fake' } } as const;
  assert.deepEqual(issues('assignment.progress_reported', data, over), []);
  assert.deepEqual(issues('assignment.progress_reported', without(data, 'text'), over), ['data.text']);
  assert.deepEqual(issues('assignment.progress_reported', { ...data, providerId: '' }, over), ['data.providerId']);
});

const evidence: Evidence = {
  window: { fromSeq: 10, toSeq: 80, startedAt: 1_700_000_000_000, endedAt: 1_700_000_060_000 },
  model: { calls: 23, failed: 0, inputTokens: 51_200, outputTokens: 3_100, costMicros: 12_000, currency: 'CNY' },
  tools: { total: 41, ok: 39, failed: 2, rejected: 0, byTool: { read_file: 20, write_file: 3, run_command: 18 } },
  notable: [{ seq: 33, toolCallId: TOOL, summary: '读取网页（失败：超时）', result: 'failed', files: 0 }],
  files: [{ path: 'notes/a.md', op: 'create', sha256: 'd'.repeat(64), lastWriteSeq: 70 }],
  artifacts: [ART], approvals: [{ approvalId: 'apr_01J0000000000000000000000A', decision: 'allow_once' }],
  errors: [{ seq: 33, summary: '网页超时' }], messages: { sent: 1, received: 2 }, compactions: 0, loopWarnings: 0,
};

test('[I-25] assignment.reported：结果回传分两半，证据由系统生成、说明是模型文字；失败时带 error', () => {
  const data: AssignmentReportedData = {
    assignmentId: ASG, to: { kind: 'agent', agentId: LEAD }, outcome: 'completed', evidence, summary: { modelText: '笔记写好了' }, artifacts: [ART],
  };
  assert.deepEqual(issues('assignment.reported', data), []);
  const failed: AssignmentReportedData = { ...data, to: { kind: 'user' }, outcome: 'failed', artifacts: [], error: { kind: 'model', message: '模型连接中断' } };
  assert.deepEqual(issues('assignment.reported', without(failed, 'summary')), []);
  assert.deepEqual(issues('assignment.reported', { ...data, outcome: 'done' }), ['data.outcome']);
  assert.deepEqual(issues('assignment.reported', { ...data, summary: '普通字符串' }), ['data.summary']);
  const tooMany = Array.from({ length: 21 }, (_, i) => ({ seq: i + 1, toolCallId: TOOL, summary: '写文件', result: 'ok', files: 1 }));
  assert.deepEqual(issues('assignment.reported', { ...data, evidence: { ...evidence, notable: tooMany } }), ['data.evidence.notable']);
  const byTool = { read_file: -1 };
  assert.deepEqual(issues('assignment.reported', { ...data, evidence: { ...evidence, tools: { ...evidence.tools, byTool } } }), ['data.evidence.tools.byTool.read_file']);
  assert.deepEqual(issues('assignment.reported', { ...data, evidence: without(evidence, 'window') }), ['data.evidence.window']);
});

test('[I-02] artifact.recorded：系统核对过的产出；文件带路径、摘要和副本，文本存为大块内容，网址带是否打开过', () => {
  const file: ArtifactRecordedData = {
    artifactId: ART, taskId: TASK, assignmentId: ASG, kind: 'file', name: 'a.md', path: 'notes/a.md', blob: BLOB, sha256: 'c'.repeat(64), size: 2048,
    producedBy: TOOL, writes: [TOOL], expectedKey: 'notes', origin: 'new',
  };
  assert.deepEqual(issues('artifact.recorded', file, { blobs: [BLOB] }), []);
  assert.deepEqual(issues('artifact.recorded', { ...file, basis: 'mtime' }), []);
  const text: ArtifactRecordedData = { artifactId: ART, taskId: TASK, assignmentId: ASG, kind: 'text', name: { modelText: '结论' }, blob: BLOB, producedBy: null, writes: [], origin: 'new' };
  assert.deepEqual(issues('artifact.recorded', text, { blobs: [BLOB] }), []);
  const url: ArtifactRecordedData = { artifactId: ART, taskId: TASK, assignmentId: ASG, kind: 'url', name: '官方文档', url: 'https://example.com/docs', producedBy: null, writes: [], origin: 'existing', visited: true };
  assert.deepEqual(issues('artifact.recorded', url), []);
  assert.deepEqual(issues('artifact.recorded', { ...file, kind: 'dir' }), ['data.kind']);
  assert.deepEqual(issues('artifact.recorded', { ...file, producedBy: 'tcl_short' }), ['data.producedBy']);
  assert.deepEqual(issues('artifact.recorded', without(file, 'writes')), ['data.writes']);
  assert.deepEqual(issues('artifact.recorded', { ...file, sha256: 'C'.repeat(64) }), ['data.sha256']);
  assert.deepEqual(issues('artifact.recorded', { ...file, basis: 'ctime' }), ['data.basis']);
});

test('[I-26] handoff.delivered：交出者那一刻是否还有活、是否同一个 Agent 都在写入时记录；没有下游时 forTaskId 为 null', () => {
  const data: HandoffDeliveredData = {
    handoffId: HOF, fromAgentId: AGENT, toAgentId: LEAD, artifacts: [ART], fromTaskId: TASK, forTaskId: DOWN, fromStillBusy: true, sameAgent: false,
  };
  assert.deepEqual(issues('handoff.delivered', data), []);
  assert.deepEqual(issues('handoff.delivered', { ...data, forTaskId: null }), []);
  assert.deepEqual(issues('handoff.delivered', without(data, 'fromStillBusy')), ['data.fromStillBusy']);
  assert.deepEqual(issues('handoff.delivered', without(data, 'sameAgent')), ['data.sameAgent']);
  assert.deepEqual(issues('handoff.delivered', { ...data, sameAgent: 'no' }), ['data.sameAgent']);
});

test('[I-02] message.sent：Agent 发给你的交付消息带附件，正文是模型文字；你的回答、系统通知是普通字符串', () => {
  const delivered: MessageSentData = {
    messageId: MSG, from: { kind: 'agent', agentId: AGENT }, to: { kind: 'user' }, kind: 'chat',
    summary: { modelText: '调研笔记写好了' }, body: { modelText: '笔记在 notes/a.md' }, attachments: [ART], route: 'user',
  };
  assert.deepEqual(issues('message.sent', delivered), []);
  const question: MessageSentData = { ...delivered, messageId: ASK, to: { kind: 'agent', agentId: LEAD }, kind: 'question', deadline: 1_700_000_900_000, route: 'consult' };
  assert.deepEqual(issues('message.sent', without(question, 'attachments')), []);
  const answer: MessageSentData = { messageId: MSG, from: { kind: 'user' }, to: { kind: 'agent', agentId: AGENT }, kind: 'answer', summary: '用甲', body: '用框架甲', inReplyTo: ASK, route: 'next_call' };
  assert.deepEqual(issues('message.sent', answer, { actor: { kind: 'user' } }), []);
  const notice: MessageSentData = { messageId: MSG, from: { kind: 'system' }, to: { kind: 'agent', agentId: AGENT }, kind: 'notice', summary: '上游被退回', body: '上游《X》被退回修改', route: 'held' };
  assert.deepEqual(issues('message.sent', notice), []);
  assert.deepEqual(issues('message.sent', { ...notice, to: { kind: 'system' } }), ['data.to.kind']);
  assert.deepEqual(issues('message.sent', { ...notice, kind: 'shout' }), ['data.kind']);
  assert.deepEqual(issues('message.sent', without(notice, 'route')), ['data.route']);
  assert.deepEqual(issues('message.sent', { ...notice, route: 'email' }), ['data.route']);
});

test('[I-02] message.delivered：消息进了收件方的哪一次模型调用', () => {
  const data: MessageDeliveredData = { messageId: MSG, modelCallId: CALL };
  assert.deepEqual(issues('message.delivered', data), []);
  assert.deepEqual(issues('message.delivered', { ...data, modelCallId: TOOL }), ['data.modelCallId']);
  assert.deepEqual(issues('message.delivered', without(data, 'messageId')), ['data.messageId']);
});
