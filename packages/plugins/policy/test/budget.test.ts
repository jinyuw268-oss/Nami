// Budget (05 Section 8.5): root mandate is written because of budget suspension approval.requested (kind budget Rules budget category internal, cause Point task.paused)
// You ignore it, you go straight to it or stop it, and this request is annulled.superseded The other reason for the pause is not to ask. Two examples of engines are seen and only asked once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventDraft, EventEnvelope, SourceRef } from '@product/protocol';
import { createPolicyEngine } from '../src/index.js';
import { CASES, DESKTOP, events, rig, type WorldJournal } from './rig.js';

const ROOT = 'tsk_00000000000000000000000009';
const ORCHESTRATOR: SourceRef = { plugin: 'builtin.orchestrator', version: '0.0.0' };

function task(type: 'task.paused' | 'task.resumed', reason?: 'budget' | 'user'): EventDraft {
  return {
    type, provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' }, scope: { rootTaskId: ROOT },
    data: reason === undefined ? { taskId: ROOT } : { taskId: ROOT, reason },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

const requested = async (journal: WorldJournal): Promise<EventEnvelope[]> => (await events(journal)).filter((e) => e.type === 'approval.requested');

test('因预算暂停：写预算请求，规则 budget、类别 internal，cause 指向 task.paused；回答提高上限即批准', async () => {
  const r = rig();
  const [paused] = await r.journal.appendAs(ORCHESTRATOR, [task('task.paused', 'budget')]);
  await settle();
  const [req] = await requested(r.journal);
  assert.ok(req !== undefined && paused !== undefined);
  assert.equal(req.cause, paused.seq);
  const data = Object(req.data);
  assert.deepEqual([data.kind, data.rule, data.action.category, data.rootTaskId, data.route], ['budget', 'budget', 'internal', ROOT, 'user']);
  assert.deepEqual(data.options.answers, ['raise_budget', 'unlimited_budget', 'keep_paused']);
  assert.deepEqual(r.engine.queue.list().map((a) => a.request.kind), ['budget']);
  await r.engine.queue.answer(data.approvalId, { kind: 'budget', raiseToMicros: 5_000_000 }, DESKTOP);
  assert.deepEqual(r.engine.queue.list(), []);
});

test('你没理预算请求、直接继续：请求作废（superseded）', async () => {
  const r = rig();
  await r.journal.appendAs(ORCHESTRATOR, [task('task.paused', 'budget')]);
  await settle();
  await r.journal.appendAs(ORCHESTRATOR, [task('task.resumed')]);
  await settle();
  const resolved = (await events(r.journal)).filter((e) => e.type === 'approval.resolved').map((e) => Object(e.data));
  assert.deepEqual(resolved.map((d) => [d.decision, d.abortReason]), [['aborted', 'superseded']]);
  assert.deepEqual(r.engine.queue.list(), []);
});

test('你暂停的不问；两个引擎实例都看到预算暂停也只问一次', async () => {
  const r = rig();
  await r.journal.appendAs(ORCHESTRATOR, [task('task.paused', 'user')]);
  await settle();
  assert.equal((await requested(r.journal)).length, 0);
  const view = CASES.get('05 第 14 节第 2 条')?.view;
  assert.ok(view);
  const { mode: _m, ceiling, grants: _g, onceApprovals: _o, settings: _s, ...base } = view;
  createPolicyEngine({ journal: r.journal, ids: r.ids, clock: r.clock, base: () => base, agents: { ceiling: () => ceiling, lead: () => undefined } });
  await r.journal.appendAs(ORCHESTRATOR, [task('task.paused', 'budget')]);
  await settle();
  assert.equal((await requested(r.journal)).length, 1);
});
