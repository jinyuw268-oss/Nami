// 场景 1-restart（12 第 4.5 节 1-8；11 第 7.2 节“进程被杀”；01 第 9.1 节）：本机服务在子进程里跑脚本 1-restart，
// 停在一个时点上，测试进程用 killWhen 盯着事实库，看到那一条就对这个子进程（只对它，按进程号）发 SIGKILL；
// 然后在本进程里对同一个数据目录重启，交给测试核对补写的事件、“已中断”、继续之前没有新的调用，再选“继续”走完。
// 杀的时点有抖动，记录不逐字节相同，不进黄金文件的比对，只断言性质。
// 外壳被杀（标准输入关闭）不走下面的 restart-child：那个子进程不经产品入口的 runService。
// 它另起 dev:service（--mode desktop --test-tools），卡在闸门上再关掉标准输入，本机服务自己退出。
// 另有一个不杀进程的时点：有审批挂着时有序关服务，重启后的结论应当和被强杀一样。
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

/** 杀进程的时点：脚本里的哪个模型、子进程推到哪一条为止、测试见到哪一条就杀。 */
export const RESTART_POINTS = {
  /** (a) 模型流式输出中。 */
  stream: { model: 'stream', killOn: 'model.output_started' },
  /** (b) 工具运行中：停在闸门前，tool.call_started 已落盘、tool.call_finished 之前。 */
  gate: { model: 'gate', killOn: 'tool.call_started' },
  /** (c) 审批等待中。 */
  approval: { model: 'approval', killOn: 'approval.requested' },
  /** (e) Agent 问了用户、在等回答。 */
  ask: { model: 'ask', killOn: 'agent.waiting_started' },
  /** (f) 模型调用失败、排了重试还没开始：子进程不再拨钟，重试一直等着。 */
  retry: { model: 'retry', killOn: 'model.retry_scheduled' },
} as const;
export type RestartPoint = keyof typeof RESTART_POINTS;

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) => realSleep(ms, undefined, { signal }),
};

const ENDED = new Set(['task.completed', 'task.failed', 'task.cancelled']);
const taskOf = (e: EventEnvelope): unknown => (typeof e.data === 'object' && e.data !== null ? Reflect.get(e.data, 'taskId') : undefined);

/** 防挂死的上限：按事件等，正常几秒内就到；机器忙时起子进程可以慢很多，放得很宽。 */
const CHILD_TIMEOUT_MS = 300_000;

export interface KilledRun {
  /** killWhen 见到的那一条（时点）。 */
  killedAt: EventEnvelope;
  /** 被杀之前事实库里最后一条：它和 killedAt 之间可能还有几条，杀的时机有抖动。 */
  last: EventEnvelope;
  /** 子进程里模型调用的次数（重启后脚本要跳过的轮次）。 */
  usedTurns: number;
  base: string;
}

/** 起子进程跑到时点，杀掉它；返回时子进程已经退出。base 是场景的运行位置（out/tmp/ 下）。 */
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

/** 服务没在跑时直接读数据目录里的记录。 */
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

/** 去掉脚本里这个模型已经用掉的轮次：子进程里的脚本游标随进程没了，重启后接着后半段。 */
export function skipTurns(model: string, used: number): (script: ModelScript) => ModelScript {
  return (script) => {
    const def = script.models[model];
    if (def === undefined) throw new Error(`脚本里没有模型 ${model}`);
    return { ...script, models: { ...script.models, [model]: { ...def, turns: def.turns.slice(used) } } };
  };
}

/** 对被杀留下的数据目录重启（本进程里，进程内的服务）。 */
export async function restart(root: string, point: RestartPoint, killed: KilledRun): Promise<Scenario> {
  return Scenario.open({
    root, script: RESTART_SCRIPT, base: killed.base, providers: [new FakeToolProvider()],
    resume: { clockStartAt: killed.last.ts + 1000, starts: 1, adjust: skipTurns(RESTART_POINTS[point].model, killed.usedTurns) },
  });
}

/** 运行位置：out/tmp/ 下新建。 */
export const restartBase = (point: RestartPoint): string => tempDir(`scenario-1-restart-${point}`);

/** 外壳被杀这一时点的运行位置。 */
export const shellBase = (): string => tempDir('scenario-1-restart-shell');

/**
 * 关掉标准输入之后，本机服务先等 STDIN_CLOSED_EXIT_MS 再以 shell 为由停下（08 第 9.3 节）。
 * 下限留 100 毫秒给定时误差；上限是这段等待加上停服务的宽限，过了还没退出就是没自己退出。
 */
export const SHELL_EXIT_MIN_MS = STDIN_CLOSED_EXIT_MS - 100;
export const SHELL_EXIT_LIMIT_MS = STDIN_CLOSED_EXIT_MS + STOP_DEFAULT_GRACE_MS;

export interface ShellClosedRun extends KilledRun {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly elapsedMs: number;
  /** 管道上恰好一条 stopping 时的 reason；没有或不止一条就是 undefined。 */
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

/** main 先到就取消计时；到点还没到就抛 message。计时被取消时的 AbortError 是预期的。 */
async function within<T>(main: Promise<T>, ms: number, message: () => string): Promise<T> {
  const timer = new AbortController();
  const late = realClock.sleep(ms, timer.signal).then(
    () => Promise.reject(new Error(message())),
    (error: unknown) => {
      // 预期失败：main 先完成，取消计时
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
 * 外壳被杀（11 第 7.2 节 (d)）：产品入口 dev:service，桌面模式，带测试闸门。
 * 工具调用卡在闸门上时关掉标准输入（外壳不在了）。返回时进程已经退出；调用方再对同一个数据目录重启。
 * 脚本模型是 gate，所以重启时 restart(root, 'gate', run) 能跳过已经用掉的轮次。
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
  // 预期失败：子进程先退出时再写标准输入会 EPIPE，退出原因由退出码和标准错误说明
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

/** 用脚本里的 model 交代 1-restart 的任务（子进程和本进程里的有序停止共用）。 */
export async function startRestartTask(s: Scenario, model: string): Promise<TaskId> {
  await s.useScriptedModel(model);
  let agentId: AgentId | undefined;
  for (const e of await s.events()) if (isEvent(e, 'agent.created') && e.data.origin === 'default') agentId = e.data.agentId;
  if (agentId === undefined) throw new Error('没有默认 Agent');
  const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
  await s.orchestrator().createRootTask({ taskId, request: RESTART_REQUEST, workspace: s.dirs.workspace, mode: { kind: 'solo', agentId } }, USER);
  return taskId;
}

/** 有序关服务，最多等 limitMs 真实时间：卡住就当场抛，测试自己失败，不拖到整套检查的上限。 */
export async function stopWithin(s: Scenario, limitMs: number): Promise<void> {
  const timer = new AbortController();
  const late = realClock.sleep(limitMs, timer.signal).then(
    () => Promise.reject(new Error(`关服务 ${limitMs / 1000} 秒还没返回`)),
    (error: unknown) => {
      // 预期失败：关完了就取消计时，sleep 以 AbortError 收场
      if (!(error instanceof Error) || error.name !== 'AbortError') throw error;
    },
  );
  try {
    await Promise.race([s.stop(), late]);
  } finally {
    timer.abort();
  }
}

/** 时点 (d)：本进程里跑到 approval.requested，限时有序关服务，再在同一个数据目录上起服务（脚本游标随进程还在）。 */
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

/** 重启以后最后一次 service.started 的序号。 */
export function lastStart(events: readonly EventEnvelope[]): number {
  return events.filter((e) => e.type === 'service.started').at(-1)?.seq ?? 0;
}

export function rootTask(events: readonly EventEnvelope[]): TaskId {
  for (const e of events) if (isEvent(e, 'task.created') && e.data.parentId === null) return e.data.taskId;
  throw new Error('记录里没有根任务');
}

/**
 * 重启后的推算状态与从头重放的是否一致：不一致就抛 AssertionError。重启时从 derived.db 的快照接着推（01 第 9.1 节），
 * 这里用 replay-check 的 recompute 从第一条重推，和运行中的 view 写成同一种规范化 JSON 逐字节比（B2）。
*/
export type SameAsReplay = (s: Scenario) => Promise<void>;

export const sameAsRecompute: SameAsReplay = async (s) => {
  const live = stateText(s.journal().view());
  const replayed = recompute(await s.events());
  if (!live.ok) throw new Error(`运行中的推算状态写不成规范化 JSON：${live.issues.map((i) => `${i.path}：${i.message}`).join('；')}`);
  if (!replayed.ok) throw new Error(`recompute 推不出来：${replayed.message}`);
  assert.equal(live.value, replayed.text);
};

/** 从第一条起折叠出推算状态（场景的执行记录读出来是 unknown 状态，断言“已中断”用这一份，它与 view() 相同由上面那条核对）。 */
export function replayWorld(events: readonly EventEnvelope[]): Projected<WorldState> {
  const projection = createWorldProjection();
  let state = projection.initial();
  for (const e of events) state = projection.apply(state, e);
  return state;
}

/** 用户选“继续”，推到根任务结束。 */
export async function continueTask(s: Scenario, taskId: TaskId): Promise<EventEnvelope[]> {
  await s.orchestrator().resume(taskId, USER);
  return s.until((all) => all.some((e) => ENDED.has(e.type) && taskOf(e) === taskId));
}
