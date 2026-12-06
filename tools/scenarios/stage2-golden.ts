// 阶段 2 代表性场景的确定性跑法（11 第 5.6 节，P2-15）。run-one 已经开好服务，这里只把场景跑完，不 stop、不 close。
// 记录里有工作文件夹路径，比的是规范化序列。暂停取等批准时点：暂停、审批作废、没开始的调用被拒，再继续做完。
// 改派的闸门要在 open 时装上；run-one 每个进程只跑一个场景，所以闸门留在这个模块里。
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
      // 预期失败：子任务还没全部落地时查找会抛；继续等即可。
      if (err instanceof Error && missing(err.message)) return false;
      throw err;
    }
  }, limits);
}

/** 甲乙重叠、丙晚于甲，然后停掉根任务。 */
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

/** 甲→丙、乙/丙→主管的交接做完，然后停掉根任务。 */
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

/** 子模型经 FaultProxy blackhole 失败后回传主管。代理和脚本服务在返回前关掉。 */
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

/** open 之前装上闸门工具。和 playReassign 共用这一次的 Gates。 */
export function mountReassign(): { providers: readonly ToolProvider[] } {
  const gates = new Gates();
  reassignGates = gates;
  return { providers: [new FakeToolProvider({ gates })] };
}

/** 子任务卡在 test_gate 时改给新 Agent，再停掉根任务。 */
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

/** 等批准时暂停再继续，直到根任务做完。 */
export async function playPause(s: Scenario): Promise<void> {
  const taskId = await reachPausePoint(s, 'approval');
  const { pausedAt } = await pauseRootNow(s, taskId, undefined);
  const events = await resumeRootNow(s, taskId);
  refuse(judgePause(events, { taskId, pausedAt, point: 'approval' }).problems);
}
