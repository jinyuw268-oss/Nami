// Annex you gave (01 at the end of Section 3.4 "Attached to you", Section 6.4; 04b 2.5, 2.6; 04 4.2). Phase 2 is written only, and fields are optional:
// The 1st stage model is not valid; it's taken with it.04b It's...UserAttachment Check. Only in the program.ref String, Envelope blobs List the annexes as usual BlobRef.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coreEventCatalog, userAttachment, userAttachmentRef,
  type EventDraft, type EventType, type InterventionInstructionAddedData, type MessageSentData, type PlanItem, type PlanProposedData,
  type PlanRevisedData, type TaskCreatedData, type UserAttachment,
} from '../src/index.js';

const ROOT = 'tsk_01J0000000000000000000000R';
const TASK = 'tsk_01J0000000000000000000000T';
const AGENT = 'agt_01J0000000000000000000000A';
const ASG = 'asg_01J0000000000000000000000A';
const PLAN = 'pln_01J0000000000000000000000P';
const MSG = 'msg_01J0000000000000000000000M';
const MSG2 = 'msg_01J0000000000000000000000N';
const HASH = '0123456789abcdef'.repeat(4);
const PNG = { hash: HASH, size: 2048, mime: 'image/png' };

const SHOT: UserAttachment = { blob: PNG, name: '报错截图.png', ref: 'att:0123456789ab', kind: 'image' };
const NOTES: UserAttachment = { blob: { hash: 'fedcba9876543210'.repeat(4), size: 512, mime: 'text/plain' }, name: '需求.txt', ref: 'att:fedcba9876543210', kind: 'file' };

function issues(type: EventType, data: unknown, over: Partial<EventDraft> = {}): string[] {
  const draft: EventDraft = {
    type, provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' }, scope: { rootTaskId: ROOT }, corr: PLAN, data, ...over,
  };
  const result = coreEventCatalog.checkDraft(draft, coreEventCatalog.get(type)?.producers[0] ?? '');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

test('[I-02] UserAttachment：ref 是 att: 加摘要前 12 位、撞了加长到 16 位；kind 只有 image、file；文件名不能空', () => {
  assert.equal(userAttachment.check(SHOT).ok, true);
  assert.equal(userAttachment.check(NOTES).ok, true);
  for (const ref of ['att:0123456789ab', 'att:0123456789abcdef']) assert.equal(userAttachmentRef.check(ref).ok, true, ref);
  for (const ref of ['att:0123', 'att:0123456789abc', 'art:0123456789ab', 'att:0123456789AB', '0123456789ab']) {
    assert.equal(userAttachmentRef.check(ref).ok, false, ref);
  }
  assert.equal(userAttachment.check({ ...SHOT, kind: 'video' }).ok, false);
  assert.equal(userAttachment.check({ ...SHOT, name: '' }).ok, false);
  assert.equal(userAttachment.check({ ...SHOT, value: 'base64' }).ok, false);
});

const item: PlanItem = {
  itemId: 'i1', title: '照截图修页面', brief: '截图里是报错', assignee: { kind: 'existing', agentId: AGENT }, layers: ['fs'], dependsOn: [],
  expectedOutputs: [{ key: 'fix', name: '修好的页面', kind: 'file', origin: 'existing', required: true }], provider: 'builtin', userAttachments: [SHOT.ref],
};

test('[I-06] plan.proposed、plan.revised：方案项的 userAttachments 只写 ref 串，不另列 blobs', () => {
  const proposed: PlanProposedData = { planId: PLAN, rootTaskId: ROOT, revision: 1, items: [item], rationale: { modelText: '一项就够' } };
  assert.deepEqual(issues('plan.proposed', proposed), []);
  assert.deepEqual(issues('plan.proposed', { ...proposed, items: [{ ...item, userAttachments: [SHOT] }] }), ['data.items[0].userAttachments[0]']);
  const revised: PlanRevisedData = {
    planId: PLAN, revision: 2, base: 1, items: [{ ...item, userAttachments: [SHOT.ref, NOTES.ref] }],
    changes: [{ op: 'update', itemId: 'i1', set: { userAttachments: [SHOT.ref, NOTES.ref] } }],
  };
  assert.deepEqual(issues('plan.revised', revised), []);
  assert.deepEqual(issues('plan.revised', { ...revised, changes: [{ op: 'update', itemId: 'i1', set: { userAttachments: ['notes.txt'] } }] }), [
    'data.changes[0].set.userAttachments[0]',
  ]);
});

test('[I-06] task.created：根任务记你发起时附的，子任务记方案项 ref 解析后的全文；信封 blobs 列出它们', () => {
  const root: TaskCreatedData = {
    taskId: ROOT, parentId: null, title: '照截图修页面', request: '照截图修页面', workspace: 'out/tmp/attachment-sample/work', team: { source: 'none' },
    start: 'solo', leadAgentId: AGENT, maxParallel: 1, userAttachments: [SHOT, NOTES],
  };
  const child: TaskCreatedData = {
    taskId: TASK, parentId: ROOT, title: '照截图修页面', brief: '截图里是报错', planId: PLAN, planItemId: 'i1', revision: 1, assigneeAgentId: AGENT,
    dependsOn: [], expectedOutputs: item.expectedOutputs, layers: ['fs'], provider: 'builtin', userAttachments: [SHOT],
  };
  assert.deepEqual(issues('task.created', root, { blobs: [SHOT.blob, NOTES.blob] }), []);
  assert.deepEqual(issues('task.created', child, { blobs: [SHOT.blob] }), []);
  assert.deepEqual(issues('task.created', { ...child, userAttachments: [SHOT.ref] }, { blobs: [SHOT.blob] }), ['data.userAttachments[0]']);
});

test('[I-02] message.sent：只有你的回答（from 为你、kind 为 answer）带 userAttachments；与交付的产出 attachments 分开', () => {
  const answer: MessageSentData = {
    messageId: MSG2, from: { kind: 'user' }, to: { kind: 'agent', agentId: AGENT }, kind: 'answer', summary: '', body: '', inReplyTo: MSG,
    route: 'next_call', userAttachments: [SHOT],
  };
  assert.deepEqual(issues('message.sent', answer, { actor: { kind: 'user' }, blobs: [SHOT.blob] }), []);
  const fromAgent = { ...answer, from: { kind: 'agent', agentId: AGENT }, to: { kind: 'user' } };
  assert.deepEqual(issues('message.sent', fromAgent, { blobs: [SHOT.blob] }), ['data']);
  assert.deepEqual(issues('message.sent', { ...answer, kind: 'chat' }, { actor: { kind: 'user' }, blobs: [SHOT.blob] }), ['data']);
});

test('[I-02] intervention.instruction_added：带附件时 text 可以是空的，信封 blobs 列出附件；不带附件照旧不引用大块内容', () => {
  const data: InterventionInstructionAddedData = { agentId: AGENT, text: '', target: { assignmentId: ASG }, urgent: false, userAttachments: [NOTES] };
  assert.deepEqual(issues('intervention.instruction_added', data, { blobs: [NOTES.blob] }), []);
  assert.deepEqual(issues('intervention.instruction_added', { ...data, userAttachments: [{ ...NOTES, ref: 'att:x' }] }, { blobs: [NOTES.blob] }), [
    'data.userAttachments[0].ref',
  ]);
});
