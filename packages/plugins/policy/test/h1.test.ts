// H1 Full liberalization of automatic expiry (05 § 2.5; 12)P2-07: Cut to full release for 2 hours while it's open.policy Write
// policy.mode_changed (to: workspace_auto, the system is initiated; time is only used Clock.sleep (CR-08).
// Close it.H1 No counting; cutback to default log cancellation; external movements are still asked for reasons when open decide Use exemplify.
// The root mission ends first: at the start of the operation, the mission (one less) is completed, whichever is two hours before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentId, EventDraft, SourceRef, TaskId } from '@product/protocol';
import { SYSTEM } from '../src/core.js';
import { DESKTOP, events, rig, type Rig } from './rig.js';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const ORCHESTRATOR: SourceRef = { plugin: 'builtin.orchestrator', version: '0.0.0' };
const AGENT: AgentId = 'agt_00000000000000000000000001';

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function createRoot(taskId: TaskId): EventDraft {
  return {
    type: 'task.created', provenance: 'observed', actor: { kind: 'user' }, scope: { rootTaskId: taskId, taskId },
    data: {
      taskId, parentId: null, title: '整理', request: '整理', workspace: '/w', team: { source: 'none' },
      start: 'solo', leadAgentId: AGENT, maxParallel: 1,
    },
  };
}

function cancelRoot(taskId: TaskId): EventDraft {
  return {
    type: 'task.cancelled', provenance: 'observed', actor: { kind: 'user' }, scope: { rootTaskId: taskId, taskId },
    data: { taskId, reason: 'user' },
  };
}

async function armH1(r: Rig): Promise<void> {
  await r.engine.admin.updateSettings({ hardening: { fullAccessExpiry: true, phoneLowRiskOnly: false } }, DESKTOP);
  await r.engine.admin.setMode('full_access', DESKTOP);
}

async function systemFallbacks(r: Rig): Promise<number> {
  return (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed' && e.actor.kind === 'system').length;
}

test('[H1] 开着时切到完全放开：推进两小时后档位回到工作范围内自动，发起者是系统', async () => {
  const r = rig();
  await r.engine.admin.updateSettings({ hardening: { fullAccessExpiry: true, phoneLowRiskOnly: false } }, DESKTOP);
  await r.engine.admin.setMode('full_access', DESKTOP);
  assert.equal((await events(r.journal)).filter((e) => e.type === 'policy.mode_changed').length, 1);
  assert.ok(r.clock.pending() >= 1);
  await r.clock.advance(TWO_HOURS);
  const changes = (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed');
  assert.equal(changes.length, 2);
  assert.deepEqual(changes[1]?.data, { from: 'full_access', to: 'workspace_auto' });
  assert.deepEqual(changes[1]?.actor, SYSTEM);
  assert.equal(r.clock.pending(), 0);
});

test('[H1] 关着时切到完全放开：推进两小时仍是完全放开，没有系统切档', async () => {
  const r = rig();
  await r.engine.admin.setMode('full_access', DESKTOP);
  assert.equal(r.clock.pending(), 0);
  await r.clock.advance(TWO_HOURS);
  const changes = (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed');
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0]?.data, { from: 'workspace_auto', to: 'full_access' });
});

test('[H1] 开着时切到完全放开后又切回默认档：计时取消，推进两小时不再写切档', async () => {
  const r = rig();
  await r.engine.admin.updateSettings({ hardening: { fullAccessExpiry: true, phoneLowRiskOnly: false } }, DESKTOP);
  await r.engine.admin.setMode('full_access', DESKTOP);
  assert.ok(r.clock.pending() >= 1);
  await r.engine.admin.setMode('workspace_auto', DESKTOP);
  assert.equal(r.clock.pending(), 0);
  await r.clock.advance(TWO_HOURS);
  const changes = (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed');
  assert.equal(changes.length, 2);
  assert.deepEqual(changes.map((e) => e.data), [
    { from: 'workspace_auto', to: 'full_access' },
    { from: 'full_access', to: 'workspace_auto' },
  ]);
  assert.deepEqual(changes[1]?.actor, DESKTOP);
});

test('[H1] 开启时进行中的根任务先结束：未满两小时也回到默认档，计时取消', async () => {
  const r = rig();
  const root = r.ids.next('tsk');
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(root)]);
  await armH1(r);
  assert.ok(r.clock.pending() >= 1);
  await r.journal.appendAs(ORCHESTRATOR, [cancelRoot(root)]);
  await settle();
  const changes = (await events(r.journal)).filter((e) => e.type === 'policy.mode_changed');
  assert.equal(changes.length, 2);
  assert.deepEqual(changes[1]?.data, { from: 'full_access', to: 'workspace_auto' });
  assert.deepEqual(changes[1]?.actor, SYSTEM);
  assert.equal(r.clock.pending(), 0);
  assert.equal(await systemFallbacks(r), 1);
});

test('[H1] 开启后新开的根任务结束：未满两小时也回到默认档', async () => {
  const r = rig();
  await armH1(r);
  const root = r.ids.next('tsk');
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(root)]);
  await settle();
  assert.equal(await systemFallbacks(r), 0);
  await r.journal.appendAs(ORCHESTRATOR, [cancelRoot(root)]);
  await settle();
  assert.equal(await systemFallbacks(r), 1);
  assert.equal(r.journal.view().mode.value, 'workspace_auto');
});

test('[H1] 两个相关根任务只结束一个：仍是完全放开；两个都结束才回默认档', async () => {
  const r = rig();
  const a = r.ids.next('tsk');
  const b = r.ids.next('tsk');
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(a), createRoot(b)]);
  await armH1(r);
  await r.journal.appendAs(ORCHESTRATOR, [cancelRoot(a)]);
  await settle();
  assert.equal(r.journal.view().mode.value, 'full_access');
  assert.equal(await systemFallbacks(r), 0);
  await r.journal.appendAs(ORCHESTRATOR, [cancelRoot(b)]);
  await settle();
  assert.equal(r.journal.view().mode.value, 'workspace_auto');
  assert.equal(await systemFallbacks(r), 1);
});

test('[H1] 相关根任务还在进行：两小时先到仍由系统切回默认档', async () => {
  const r = rig();
  const root = r.ids.next('tsk');
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(root)]);
  await armH1(r);
  await r.clock.advance(TWO_HOURS);
  await settle();
  assert.equal(r.journal.view().mode.value, 'workspace_auto');
  assert.equal(await systemFallbacks(r), 1);
  assert.equal(r.clock.pending(), 0);
});
