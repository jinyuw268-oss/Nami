// Stage 2 The definitive running method of representative scenes (11 Section 5.6, P2-15).run-one It's already served. It's just a run-off. No.stop No, no.close.
// The records contain a working folder path, compared to a regular sequence. Timelines for approval, such as pause, invalid approval, no initial call is denied and then done.
// The re-assigned gate is in place.open (a) Fashion; run-one Each process runs only one scene, so the gate stays in this module.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SecretStore, ToolProvider } from '@product/contracts';
import type { EventEnvelope } from '@product/protocol';
import {
  fakeSecret, FakeToolProvider, Gates, SCRIPTED_HTTP_SLOT, scriptedHttpConfig, startFaultProxy, startScriptedServer,
} from '@product/testkit';
import { loadModelScript } from '../model-scripts/load.js';
import { FAIL_REQUEST, FAIL_SCRIPT, FAIL_TIMEOUT_MS, childFailedReported, childTask, judgeFail } from './2-fail.js';
import { HANDOFF_REQUEST, HANDOFF_SCRIPT, childTasks as handoffChildren, childrenCompleted as handoffDone, judgeHandoff } from './2-handoff.js';
import {
  PARALLEL_REQUEST, PARALLEL_SCRIPT, childTasks as parallelChildren, childrenCompleted as parallelDone, confirmFirst,
  judgeParallel, startAdhoc, stopRoot, waitProposed,
} from './2-parallel.js';
import { PAUSE_SCRIPT, judgePause, pauseRootNow, reachPausePoint, resumeRootNow } from './2-pause.js';
import { REASSIGN_GATE, REASSIGN_SCRIPT, judgeReassign, reachRunningChild, reassignToNew } from './2-reassign.js';
import { isEvent, USER, type Scenario } from './harness.js';

export { FAIL_SCRIPT, HANDOFF_SCRIPT, PAUSE_SCRIPT, PARALLEL_SCRIPT, REASSIGN_SCRIPT };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const NO_RETRY = {
  network: { max: 0, delaysMs: [] }, network_after_output: { max: 0, delaysMs: [] },
  rate_limit: { max: 0, delaysMs: [] }, overloaded: { max: 0, delaysMs: [] }, jitterPermille: 0, maxServerWaitMs: 0,
};

function refuse(problems: readonly string[]): void {
  if (problems.length > 0) throw new Error(problems.join('；'));
}

async function untilReady(
  s: Scenario,
  ready: (all: readonly EventEnvelope[]) => boolean,
  missing: (message: string) => boolean,
  limits?: { virtualMs: number; realMs: number },
): Promise<EventEnvelope[]> {
  return s.until((all) => {
    try {
      return ready(all);
    } catch (err) {
      // Expected failure: Searching will be lost when the sub-missions are not all on the ground; just wait.
      if (err instanceof Error && missing(err.message)) return false;
      throw err;
    }
  }, limits);
}

/** A-B overlay, C over a-c, then stop the mission.*/
export async function playParallel(s: Scenario): Promise<void> {
  await s.useScriptedModel('lead');
  const rootTaskId = await startAdhoc(s, PARALLEL_REQUEST);
  const { planId } = await waitProposed(s);
  await confirmFirst(s, planId);
  const after = await untilReady(
    s,
    (all) => parallelDone(all, parallelChildren(all, rootTaskId)),
    (message) => message.startsWith('缺子任务：'),
  );
  refuse(judgeParallel(after, rootTaskId).problems);
  await stopRoot(s, rootTaskId);
}

/** The transfer of the chief of the AC, the B/C, is done and the mission is terminated.*/
export async function playHandoff(s: Scenario): Promise<void> {
  await s.useScriptedModel('lead');
  const rootTaskId = await startAdhoc(s, HANDOFF_REQUEST);
  const { planId } = await waitProposed(s);
  await confirmFirst(s, planId);
  const after = await untilReady(
    s,
    (all) => handoffDone(all, handoffChildren(all, rootTaskId)),
    (message) => message.startsWith('缺子任务：'),
  );
  refuse(judgeHandoff(after, rootTaskId).problems);
  await stopRoot(s, rootTaskId);
}

/** Submodels FaultProxy blackhole Call the supervisor back after failure. Agent and script service shut down before they return.*/
export async function playFail(s: Scenario): Promise<void> {
  const script = loadModelScript(ROOT, FAIL_SCRIPT);
  const server = await startScriptedServer({ script, clock: s.clock });
  const proxy = await startFaultProxy({
    target: { port: server.port }, faults: [{ kind: 'blackhole' }], clock: s.clock,
  });
  try {
    const secrets = s.service.kernel.slot('secrets') as SecretStore | undefined;
    if (secrets === undefined) throw new Error('secrets 位置没有实现');
    await secrets.set(SCRIPTED_HTTP_SLOT, fakeSecret('2-fail'), USER);
    const models = s.service.kernel.slot('models');
    if (models === undefined) throw new Error('models 位置没有实现');
    const savedHttp = await models.saveProvider(scriptedHttpConfig(script, proxy.url, {
      timeouts: { connectMs: FAIL_TIMEOUT_MS, firstOutputMs: FAIL_TIMEOUT_MS, noResponseMs: FAIL_TIMEOUT_MS },
      retry: NO_RETRY,
    }), USER);
    if (!savedHttp.ok) throw new Error(`scripted-http 配置存不进去：${savedHttp.errors.map((e) => e.message).join('；')}`);

    await s.useScriptedModel('lead');
    const rootTaskId = await startAdhoc(s, FAIL_REQUEST);
    const { planId } = await waitProposed(s);
    await confirmFirst(s, planId);
    const after = await untilReady(
      s,
      (all) => childFailedReported(all, childTask(all, rootTaskId)),
      (message) => message === '缺子任务 a',
      { virtualMs: FAIL_TIMEOUT_MS + FAIL_TIMEOUT_MS + 60_000, realMs: 120_000 },
    );
    const blackholed = proxy.connections.some((c) => c.fault === 'blackhole' && c.fromClient > 0);
    refuse(judgeFail(after, rootTaskId, { timeoutMs: FAIL_TIMEOUT_MS, blackholed }).problems);
    await stopRoot(s, rootTaskId);
  } finally {
    await proxy.close();
    await server.close();
  }
}

let reassignGates: Gates | undefined;

/** open Before you load the gates, and...playReassign Share this one.Gates. */
export function mountReassign(): { providers: readonly ToolProvider[] } {
  const gates = new Gates();
  reassignGates = gates;
  return { providers: [new FakeToolProvider({ gates })] };
}

/** The sub-mission is stuck.test_gate Change to new Agent Stop the mission.*/
export async function playReassign(s: Scenario): Promise<void> {
  const gates = reassignGates;
  if (gates === undefined) throw new Error('改派要先装上闸门工具');
  const { rootTaskId, taskId, fromAgentId } = await reachRunningChild(s);
  await reassignToNew(s, taskId, fromAgentId);
  gates.release(REASSIGN_GATE);
  refuse(judgeReassign(await s.events(), taskId).problems);
  await s.orchestrator().stop({ kind: 'root', rootTaskId }, USER);
  await s.until((all) => all.some((e) => isEvent(e, 'task.cancelled') && e.data.taskId === rootTaskId));
}

/** We'll hold until the finals are done.*/
export async function playPause(s: Scenario): Promise<void> {
  const taskId = await reachPausePoint(s, 'approval');
  const { pausedAt } = await pauseRootNow(s, taskId, undefined);
  const events = await resumeRootNow(s, taskId);
  refuse(judgePause(events, { taskId, pausedAt, point: 'approval' }).problems);
}
