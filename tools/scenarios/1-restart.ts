// Circumstances 1-restart (12 sections 4.5 - 8; 7.2 "Procedure killed"; 01 section 9.1: This machine service runs scripts in subprocesses 1 -restart,
// Stop at a time. Test process is useful.killWhen Look at the database and see that one and it's going to go to this subprocess.SIGKILL;
// Then reset the same data catalogue in this process, and give it to the test check-up event, "interrupted," no new calls before continuing, and then "continue" after.
// The time of the killing is shaking, the records are not identical by by bytes, not in the gold document, but in the nature of the claim.
// The shell was killed.restart-child: The subprocesses are not product-inbound runService.
// It's different.dev:service (--mode desktop --test-tools The machine is off itself.
// Another point in the non-kill process: when approval is hanging, the conclusion after re-launch should be the same as being killed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as realSleep } from 'node:timers/promises';
import type { Clock } from '@product/contracts';
import { openFactsReader } from '@product/journal';
import { createWorldProjection, type Projected, type WorldState } from '@product/projection';
import {
  encodePipeLine, NODE_REQUIRED_ARGS, parseServiceToShellLine, STDIN_CLOSED_EXIT_MS, STOP_DEFAULT_GRACE_MS,
  type AgentId, type EventEnvelope, type ServiceToShell, type TaskId,
} from '@product/protocol';
import { FakeToolProvider, killWhen, SeededIds, tempDir, type ModelScript } from '@product/testkit';
import { recompute, stateText } from '../replay-check/recompute.js';
import { isEvent, scenarioDirs, Scenario, USER } from './harness.js';

export const RESTART_SCRIPT = '1-restart';
export const RESTART_REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';

/** Time to kill: Which model in the script, which subprocess to push to, and if you see it, kill.*/
export const RESTART_POINTS = {
  /** (a) In the flow of models.*/
  stream: { model: 'stream', killOn: 'model.output_started' },
  /** (b The tool is running: stop in front of the gate, and the tool is running.tool.call_started The Queen of the West is a great man.tool.call_finished Before.*/
  gate: { model: 'gate', killOn: 'tool.call_started' },
  /** (c The approval is pending.*/
  approval: { model: 'approval', killOn: 'approval.requested' },
  /** (e) Agent Ask the user. Wait for an answer.*/
  ask: { model: 'ask', killOn: 'agent.waiting_started' },
  /** (f The model failed to be called, and retrying has not yet started: the subprocess is not ringing, retrying is waiting.*/
  retry: { model: 'retry', killOn: 'model.retry_scheduled' },
} as const;
export type RestartPoint = keyof typeof RESTART_POINTS;

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) => realSleep(ms, undefined, { signal }),
};

const ENDED = new Set(['task.completed', 'task.failed', 'task.cancelled']);
const taskOf = (e: EventEnvelope): unknown => (typeof e.data === 'object' && e.data !== null ? Reflect.get(e.data, 'taskId') : undefined);

/** The maximum for death-proofing: normal seconds, by events, etc.; start-ups can be much slower and wide-ranging when machines are busy.*/
const CHILD_TIMEOUT_MS = 300_000;

export interface KilledRun {
  /** killWhen The one you saw.*/
  killedAt: EventEnvelope;
  /** The last one in the database before he was killed: it was...killedAt There may be a few more. The timing of the killing is shaking.*/
  last: EventEnvelope;
  /** Number of calls to the model in the subprocess (rounds to jump after restarting).*/
  usedTurns: number;
  base: string;
}

/** The crotch runs to the point, kills it; the crotch is out.base is the location of the scene running (in the case of the scene)out/tmp/Down.*/
export async function runUntilKilled(root: string, point: RestartPoint, base: string): Promise<KilledRun> {
  const { model, killOn } = RESTART_POINTS[point];
  const entry = path.join(root, 'tools', 'dist', 'scenarios', 'restart-child.js');
  const child = spawn(process.execPath, [...NODE_REQUIRED_ARGS, entry, base, model, killOn], { cwd: root, stdio: ['pipe', 'ignore', 'pipe'] });
  if (child.pid === undefined) throw new Error('子进程没起来：拿不到进程号');
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  const exited = new Promise<void>((resolve) => { child.once('exit', () => resolve()); });
  const stopWatching = new AbortController();
  const early = exited.then(() => { stopWatching.abort(new Error(`子进程在时点 ${killOn} 之前退出了（${String(child.exitCode)}）：${stderr.slice(-600)}`)); });
  const limit = AbortSignal.timeout(CHILD_TIMEOUT_MS);
  limit.addEventListener('abort', () => stopWatching.abort(new Error(`等了 ${CHILD_TIMEOUT_MS / 1000} 秒还没到时点 ${killOn}`)), { once: true });
  const dataDir = path.join(base, 'data');
  try {
    const killedAt = await killWhen<EventEnvelope>(killOn, child, { open: () => openFactsReader(dataDir), clock: realClock, abort: stopWatching.signal, intervalMs: 20 });
    await exited;
    const events = readRecord(dataDir);
    const last = events.at(-1) ?? killedAt;
    return { killedAt, last, usedTurns: events.filter((e) => e.type === 'model.call_started').length, base };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
    await early;
  }
}

/** The service didn't read the records in the data catalogue when running.*/
export function readRecord(dataDir: string): EventEnvelope[] {
  const reader = openFactsReader(dataDir);
  try {
    const out: EventEnvelope[] = [];
    for (let rows = reader.read({ afterSeq: 0, limit: 500 }); rows.length > 0; rows = reader.read({ afterSeq: rows.at(-1)?.seq ?? 0, limit: 500 })) {
      for (const row of rows) {
        if (!row.event.ok) throw new Error(`第 ${row.seq} 条还原不成事件`);
        out.push(row.event.value);
      }
    }
    return out;
  } finally {
    reader.close();
  }
}

/** Remove the wheel that's already been used in the script: the script in the subprocess is gone with the process, restart and then the second half.*/
export function skipTurns(model: string, used: number): (script: ModelScript) => ModelScript {
  return (script) => {
    const def = script.models[model];
    if (def === undefined) throw new Error(`脚本里没有模型 ${model}`);
    return { ...script, models: { ...script.models, [model]: { ...def, turns: def.turns.slice(used) } } };
  };
}

/** Re-launch the catalogue of data left behind (in this process, in services within the process).*/
export async function restart(root: string, point: RestartPoint, killed: KilledRun): Promise<Scenario> {
  return Scenario.open({
    root, script: RESTART_SCRIPT, base: killed.base, providers: [new FakeToolProvider()],
    resume: { clockStartAt: killed.last.ts + 1000, starts: 1, adjust: skipTurns(RESTART_POINTS[point].model, killed.usedTurns) },
  });
}

/** Organisation out/tmp/New under.*/
export const restartBase = (point: RestartPoint): string => tempDir(`scenario-1-restart-${point}`);

/** The location of the time when the shell was killed.*/
export const shellBase = (): string => tempDir('scenario-1-restart-shell');

/**
 * Turn off the standard input, and we'll have to wait for the service.STDIN_CLOSED_EXIT_MS And then...shell Stop for reasons of sex (Section 9.3).
 * The floor is 100 milliseconds of time error; the ceiling is this waiting and stopping grace, and it's not done by itself.
 */
export const SHELL_EXIT_MIN_MS = STDIN_CLOSED_EXIT_MS - 100;
export const SHELL_EXIT_LIMIT_MS = STDIN_CLOSED_EXIT_MS + STOP_DEFAULT_GRACE_MS;

export interface ShellClosedRun extends KilledRun {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly elapsedMs: number;
  /** It's just one of the pipes.stopping Time.reason; none or more is undefined. */
  readonly pipeReason: string | undefined;
}

interface ListedEvent { seq: number; type: string; data: unknown }

function fieldOf(data: unknown, key: string): unknown {
  return typeof data === 'object' && data !== null ? Reflect.get(data, key) : undefined;
}

function listedEvents(body: unknown): ListedEvent[] {
  if (typeof body !== 'object' || body === null) throw new Error('事件回应不是对象');
  const events = Reflect.get(body, 'events');
  if (!Array.isArray(events)) throw new Error('事件回应没有 events');
  return events.map((event) => {
    if (typeof event !== 'object' || event === null) throw new Error('事件不是对象');
    const seq = Reflect.get(event, 'seq');
    const type = Reflect.get(event, 'type');
    if (typeof seq !== 'number' || typeof type !== 'string') throw new Error('事件缺序号或类型');
    return { seq, type, data: Reflect.get(event, 'data') };
  });
}

/** main We'll cancel the clock first. We'll throw it before the point.message When the time was cancelled AbortError It's expected.*/
async function within<T>(main: Promise<T>, ms: number, message: () => string): Promise<T> {
  const timer = new AbortController();
  const late = realClock.sleep(ms, timer.signal).then(
    () => Promise.reject(new Error(message())),
    (error: unknown) => {
      // Expected failure: main Finish it first. Cancel the clock.
      if (!(error instanceof Error) || error.name !== 'AbortError') throw error;
      return undefined;
    },
  );
  try {
    const result = await Promise.race([main, late]);
    if (result === undefined) throw new Error(message());
    return result;
  } finally {
    timer.abort();
  }
}

/**
 * Shell killed (11 § 7.2 (d): Product entry dev:service Desktop mode, with test gates.
 * The tool to switch off standard input when the card is on the gate. Process is out when you return; caller restarts the same data directory.
 * Script model is...gate, so when restarting restart (root, 'gate', run) can skip the already used wheel.
*/
export async function runUntilShellClosed(root: string, base: string): Promise<ShellClosedRun> {
  const dirs = scenarioDirs(base);
  const uiDir = path.join(base, 'ui');
  fs.mkdirSync(uiDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(uiDir, 'index.html'), '<!doctype html><title>ui</title>\n');
  const child = spawn(process.execPath, [
    ...NODE_REQUIRED_ARGS, path.join(root, 'tools', 'dist', 'dev-service.js'),
    '--data-dir', dirs.data, '--ui-dir', uiDir, '--app-root', dirs.app, '--mode', 'desktop', '--test-tools',
    '--model-script', RESTART_SCRIPT, '--script-model', RESTART_POINTS.gate.model, '--script-var', `WS=${dirs.workspace}`,
  ], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HOME: dirs.home } });
  const bootSecret = `lgc_${'B'.repeat(43)}`;
  child.stdin.write(encodePipeLine({ type: 'boot', v: 1, bootSecret }));
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  // Expected failure: standard input will be written after the subprocess exit EPIPE, the reason for the exit is explained by the exit code and standard error
  child.stdin.on('error', (error: Error) => { stderr += `标准输入：${error.message}\n`; });
  const messages: ServiceToShell[] = [];
  let buffer = '';
  let failStart: (error: Error) => void = () => undefined;
  let ready = false;
  const started = new Promise<number>((resolve, reject) => {
    failStart = reject;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const parsed = parseServiceToShellLine(line);
        if (!parsed.ok) {
          reject(new Error('读不懂的管道行'));
          return;
        }
        messages.push(parsed.value);
        const handshake = messages.find((m) => m.type === 'ready');
        if (parsed.value.type === 'components' && handshake?.type === 'ready') resolve(handshake.port);
        if (parsed.value.type === 'failed') reject(new Error(parsed.value.message));
      }
    });
  });
  const stdoutEnded = new Promise<void>((resolve) => { child.stdout.on('end', () => resolve()); });
  let exitCode: number | null = null;
  let signal: string | null = null;
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code, by) => {
      exitCode = code;
      signal = by;
      if (!ready) failStart(new Error(`dev:service 没就绪就退出了（退出码 ${String(code)}）：${stderr.slice(-600)}`));
      resolve(code);
    });
  });
  const tail = (): string => stderr.slice(-600);
  try {
    const port = await within(started, 120_000, () => `dev:service 120 秒还没就绪：${tail()}`);
    ready = true;
    const api = `http://127.0.0.1:${port}/api/v1`;
    const session = await fetch(`${api}/session`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode: bootSecret }),
    });
    if (!session.ok) throw new Error(`登录失败 ${session.status}：${(await session.text()).slice(0, 400)}`);
    const tokenBody: unknown = await session.json();
    const token = fieldOf(tokenBody, 'token');
    if (typeof token !== 'string' || token === '') throw new Error('登录回应没有令牌');
    const auth = { authorization: `Bearer ${token}` };
    const listed = async (): Promise<ListedEvent[]> => {
      const response = await fetch(`${api}/events?limit=500`, { headers: auth });
      if (!response.ok) throw new Error(`读事件失败 ${response.status}`);
      return listedEvents(await response.json());
    };
    const agent = (await listed()).find((e) => e.type === 'agent.created' && fieldOf(e.data, 'origin') === 'default');
    const agentId = agent === undefined ? undefined : fieldOf(agent.data, 'agentId');
    if (typeof agentId !== 'string') throw new Error('没有默认 Agent');
    const ids = new SeededIds({ seed: 1108, clock: realClock });
    const taskId = ids.next('tsk');
    const created = await fetch(`${api}/tasks`, {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': ids.next('cmd') },
      body: JSON.stringify({ taskId, request: RESTART_REQUEST, workspace: dirs.workspace, mode: { kind: 'solo', agentId } }),
    });
    if (!created.ok) throw new Error(`交代任务失败 ${created.status}：${(await created.text()).slice(0, 400)}`);
    const deadline = realClock.now() + 60_000;
    for (;;) {
      if (exitCode !== null || signal !== null) throw new Error(`还没到闸门进程就退出了（退出码 ${String(exitCode)}，信号 ${String(signal)}）：${tail()}`);
      const events = await listed();
      const gate = events.find((e) => e.type === 'tool.call_requested' && fieldOf(e.data, 'tool') === 'test_gate');
      const gateId = gate === undefined ? undefined : fieldOf(gate.data, 'toolCallId');
      if (typeof gateId === 'string' && events.some((e) => e.type === 'tool.call_started' && fieldOf(e.data, 'toolCallId') === gateId)) break;
      if (realClock.now() > deadline) throw new Error(`60 秒内闸门工具没开始：${events.map((e) => e.type).join(' ')}`);
      await realClock.sleep(100, AbortSignal.timeout(5_000));
    }
    const closedAt = realClock.now();
    child.stdin.end();
    const code = await within(exited, SHELL_EXIT_LIMIT_MS, () => `标准输入关掉 ${String(SHELL_EXIT_LIMIT_MS / 1000)} 秒还没退出：${tail()}`);
    const elapsedMs = realClock.now() - closedAt;
    await stdoutEnded;
    const reasons = messages.flatMap((m) => (m.type === 'stopping' ? [m.reason] : []));
    const events = readRecord(dirs.data);
    const requested = events.find((e) => isEvent(e, 'tool.call_requested') && e.data.tool === 'test_gate');
    const gateId = requested !== undefined && isEvent(requested, 'tool.call_requested') ? requested.data.toolCallId : undefined;
    const killedAt = gateId === undefined ? undefined : events.find((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === gateId);
    if (killedAt === undefined) throw new Error('记录里没有闸门的 tool.call_started');
    const last = events.at(-1) ?? killedAt;
    return {
      killedAt, last, usedTurns: events.filter((e) => e.type === 'model.call_started').length, base,
      exitCode: code, signal, elapsedMs, pipeReason: reasons.length === 1 ? reasons[0] : undefined,
    };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  }
}

/** Use the script.model Submitted by: restart Tasks (subprocess and orderly cessation of sharing in this process)*/
export async function startRestartTask(s: Scenario, model: string): Promise<TaskId> {
  await s.useScriptedModel(model);
  let agentId: AgentId | undefined;
  for (const e of await s.events()) if (isEvent(e, 'agent.created') && e.data.origin === 'default') agentId = e.data.agentId;
  if (agentId === undefined) throw new Error('没有默认 Agent');
  const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
  await s.orchestrator().createRootTask({ taskId, request: RESTART_REQUEST, workspace: s.dirs.workspace, mode: { kind: 'solo', agentId } }, USER);
  return taskId;
}

/** Orderd closing services, maximum limitMs Real time: just throw it on the spot, test yourself to fail, not to drag to the maximum of the full set.*/
export async function stopWithin(s: Scenario, limitMs: number): Promise<void> {
  const timer = new AbortController();
  const late = realClock.sleep(limitMs, timer.signal).then(
    () => Promise.reject(new Error(`关服务 ${limitMs / 1000} 秒还没返回`)),
    (error: unknown) => {
      // The project is not going to be successful: it is not going to be possible to cancel the timing after closing the system.sleep Here.AbortError End of scene.
      if (!(error instanceof Error) || error.name !== 'AbortError') throw error;
    },
  );
  try {
    await Promise.race([s.stop(), late]);
  } finally {
    timer.abort();
  }
}

/** Time ()d: Run to the process approval.requested, time-bound orderly closing and then starting on the same data directory (script tags are still in progress).*/
export async function stopWhileAsking(root: string, limitMs: number): Promise<{ s: Scenario; asked: EventEnvelope }> {
  const s = await Scenario.open({ root, script: RESTART_SCRIPT, base: tempDir('scenario-1-restart-stop'), providers: [new FakeToolProvider()] });
  try {
    await startRestartTask(s, RESTART_POINTS.approval.model);
    const asked = (await s.until((all) => all.some((e) => e.type === 'approval.requested'))).find((e) => e.type === 'approval.requested');
    if (asked === undefined) throw new Error('没有等到 approval.requested');
    await stopWithin(s, limitMs);
    await s.start();
    return { s, asked };
  } catch (error) {
    await s.close();
    throw error;
  }
}

/** Last time after restart service.started The serial number.*/
export function lastStart(events: readonly EventEnvelope[]): number {
  return events.filter((e) => e.type === 'service.started').at(-1)?.seq ?? 0;
}

export function rootTask(events: readonly EventEnvelope[]): TaskId {
  for (const e of events) if (isEvent(e, 'task.created') && e.data.parentId === null) return e.data.taskId;
  throw new Error('记录里没有根任务');
}

/**
 * Rebooting extrapolation status consistent with reset from the top: inconsistent or discarded AssertionError. On restart from derived.db The photo is then pushed (Section 9.1 of 01), and the photo is taken from the photo of the person who was killed.
 * Here.replay-check It's...recompute Pushing from the first and running view It's written in the same way.JSON Bytes Ratio (bytes)B2).
*/
export type SameAsReplay = (s: Scenario) => Promise<void>;

export const sameAsRecompute: SameAsReplay = async (s) => {
  const live = stateText(s.journal().view());
  const replayed = recompute(await s.events());
  if (!live.ok) throw new Error(`运行中的推算状态写不成规范化 JSON：${live.issues.map((i) => `${i.path}：${i.message}`).join('；')}`);
  if (!replayed.ok) throw new Error(`recompute 推不出来：${replayed.message}`);
  assert.equal(live.value, replayed.text);
};

/** From the first, fold the extrapolation state.unknown State, claim "brought" with this one, it's with view () Same check as above)*/
export function replayWorld(events: readonly EventEnvelope[]): Projected<WorldState> {
  const projection = createWorldProjection();
  let state = projection.initial();
  for (const e of events) state = projection.apply(state, e);
  return state;
}

/** User chooses "go on," push it to the end of the mission.*/
export async function continueTask(s: Scenario, taskId: TaskId): Promise<EventEnvelope[]> {
  await s.orchestrator().resume(taskId, USER);
  return s.until((all) => all.some((e) => ENDED.has(e.type) && taskOf(e) === taskId));
}
