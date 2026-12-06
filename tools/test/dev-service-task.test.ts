import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { encodePipeLine, NODE_REQUIRED_ARGS, parseServiceToShellLine, type ComponentsReport, type ServiceToShell } from '@product/protocol';
import { repoRoot } from '../check/lib/files.js';
import { NOTES_REQUEST } from '../scenarios/1-notes.js';

// dev:service 跑真的任务（P1-13 第 2、3 块）：--model-script 起服务，经本机接口把任务交给默认 Agent，
// 真的协作编排、做事循环、判定、builtin.exec（真辅助程序、真沙箱）一路走到交付、任务完成。时间是真时钟，最多等 60 秒。
// 子进程的 HOME 换成临时目录：命令在沙箱里起 zsh 时不读你自己的 shell 配置。

const ENDED = new Set(['task.completed', 'task.failed', 'task.cancelled']);
const tmp = path.join(repoRoot, 'out', 'tmp');

interface Envelope { seq: number; type: string; data: Record<string, unknown> }

interface Dev {
  readonly base: string;
  readonly workspace: string;
  readonly api: string;
  readonly auth: Record<string, string>;
  readonly components: ComponentsReport;
  /** 管道上收到的全部消息。 */
  readonly messages: readonly ServiceToShell[];
  /** 停服务（SIGTERM），返回退出码和标准错误；删临时目录由调用方在断言之后做。 */
  stop(): Promise<{ code: number | null; stderr: string }>;
  /** 关掉标准输入（外壳不在了），等它自己退出。 */
  closeInput(): Promise<{ code: number | null; stderr: string }>;
}

/**
 * 起 dev:service（数据目录、页面目录、安装位置、工作文件夹都在 out/tmp/ 下的一个新目录里），登录拿到令牌。
 * desktop：像外壳那样先写 boot 行，用启动口令登录（参数里要带 --mode desktop）。
 */
async function startDev(extra: (dirs: { workspace: string }) => string[], opts: { desktop?: boolean } = {}): Promise<Dev> {
  const base = fs.mkdtempSync(path.join(tmp, 'dev-service-task-'));
  const [dataDir, workspace, uiDir, appRoot, home] = ['data', 'ws', 'ui', 'app', 'home'].map((name) => path.join(base, name)) as [string, string, string, string, string];
  for (const dir of [workspace, uiDir, appRoot, home]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(uiDir, 'index.html'), '<!doctype html><title>ui</title>\n');
  const child = spawn(process.execPath, [
    ...NODE_REQUIRED_ARGS, path.join(repoRoot, 'tools', 'dist', 'dev-service.js'), '--data-dir', dataDir, '--ui-dir', uiDir, '--app-root', appRoot, ...extra({ workspace }),
  ], { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HOME: home } });
  const bootSecret = `lgc_${'B'.repeat(43)}`;
  if (opts.desktop === true) child.stdin.write(encodePipeLine({ type: 'boot', v: 1, bootSecret }));
  const messages: ServiceToShell[] = [];
  let buffer = '';
  let failStart: (error: Error) => void = () => undefined;
  const started = new Promise<{ ready: Extract<ServiceToShell, { type: 'ready' }>; components: ComponentsReport }>((resolve, reject) => {
    failStart = reject;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const parsed = parseServiceToShellLine(line);
        if (!parsed.ok) return reject(new Error('读不懂的管道行'));
        messages.push(parsed.value);
        const ready = messages.find((m) => m.type === 'ready');
        if (parsed.value.type === 'components' && ready?.type === 'ready') resolve({ ready, components: parsed.value.report });
        if (parsed.value.type === 'failed') reject(new Error(parsed.value.message));
      }
    });
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      failStart(new Error(`dev:service 没就绪就退出了（退出码 ${String(code)}）：${stderr.slice(0, 600)}`));
      resolve(code);
    });
  });
  const stop = async (): Promise<{ code: number | null; stderr: string }> => {
    child.kill('SIGTERM');
    return { code: await exited, stderr };
  };
  const closeInput = async (): Promise<{ code: number | null; stderr: string }> => {
    child.stdin.end();
    return { code: await exited, stderr };
  };
  try {
    const { ready, components } = await started;
    const api = `http://127.0.0.1:${ready.port}/api/v1`;
    const loginCode = opts.desktop === true ? bootSecret : ready.loginUrl?.split('#login=')[1] ?? '';
    const session = await fetch(`${api}/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode }) });
    const { token } = await session.json() as { token: string };
    return { base, workspace, api, auth: { authorization: `Bearer ${token}` }, components, messages, stop, closeInput };
  } catch (error) {
    await stop();
    fs.rmSync(base, { recursive: true, force: true });
    throw error;
  }
}

async function listEvents(dev: Dev): Promise<Envelope[]> {
  const response = await fetch(`${dev.api}/events?limit=500`, { headers: dev.auth });
  assert.equal(response.status, 200);
  return (await response.json() as { events: Envelope[] }).events;
}

/** 把 request 交给默认 Agent，等到任务结束（最多 60 秒），停服务；返回全部事件和停服务的结果。删临时目录由调用方做。 */
async function runToEnd(dev: Dev, request: string): Promise<{ events: Envelope[]; stopped: { code: number | null; stderr: string } }> {
  const taskId = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  let events: Envelope[] = [];
  try {
    const agentId = (await listEvents(dev)).find((e) => e.type === 'agent.created' && e.data['origin'] === 'default')?.data['agentId'];
    assert.equal(typeof agentId, 'string', '就绪以后应当有默认 Agent');
    const created = await fetch(`${dev.api}/tasks`, {
      method: 'POST', headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: JSON.stringify({ taskId, request, workspace: dev.workspace, mode: { kind: 'solo', agentId } }),
    });
    assert.equal(created.status, 200, await created.text());
    const deadline = Date.now() + 60_000;
    for (;;) {
      events = await listEvents(dev);
      if (events.some((e) => ENDED.has(e.type) && e.data['taskId'] === taskId)) break;
      if (Date.now() > deadline) assert.fail(`60 秒内任务没结束；事件：${events.map((e) => e.type).join(' ')}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (error) {
    await dev.stop();
    throw error;
  }
  return { events, stopped: await dev.stop() };
}

/** 任务完成了；没完成时把判定和失败的事件带进消息里。 */
function assertCompleted(events: readonly Envelope[]): void {
  const types = events.map((e) => e.type);
  const why = events.filter((e) => ['policy.decided', 'tool.call_rejected', 'tool.call_failed', 'task.failed'].includes(e.type)).map((e) => `${e.type} ${JSON.stringify(e.data)}`);
  assert.ok(types.includes('task.completed'), `任务没完成：${types.join(' ')}\n${why.join('\n')}`);
}

test('[P1-13][1-1] dev:service --model-script 1-notes：task.create 交给默认 Agent → fs_write 写出 notes.txt → deliver → 任务完成', async (t) => {
  const dev = await startDev(({ workspace }) => ['--model-script', '1-notes', '--script-var', `WS=${workspace}`]);
  try {
    const { events, stopped } = await runToEnd(dev, NOTES_REQUEST);
    assert.equal(stopped.code, 0, stopped.stderr);
    assertCompleted(events);
    assert.equal(fs.readFileSync(path.join(dev.workspace, 'notes.txt'), 'utf8'), '1. 回复邮件\n2. 整理发票\n3. 写周报\n');
    const calls = events.filter((e) => e.type === 'tool.call_requested').map((e) => e.data['tool']);
    assert.deepEqual(calls, ['fs_write', 'deliver']);
    t.diagnostic(`事件依次是：${events.map((e) => e.type).join(' ')}`);
  } finally {
    fs.rmSync(dev.base, { recursive: true, force: true });
  }
});

test('[P1-13][P1-20] dev:service --model-script dev-cmd：cmd_run 经 builtin.exec 在真沙箱里跑，写出 cmd.txt → deliver → 任务完成', async (t) => {
  const dev = await startDev(({ workspace }) => ['--model-script', 'dev-cmd', '--script-var', `WS=${workspace}`]);
  try {
    const { events, stopped } = await runToEnd(dev, '用一条命令在工作文件夹里写 cmd.txt');
    assert.equal(stopped.code, 0, stopped.stderr);
    assertCompleted(events);
    assert.equal(fs.readFileSync(path.join(dev.workspace, 'cmd.txt'), 'utf8'), 'made by cmd_run\n');
    const calls = events.filter((e) => e.type === 'tool.call_requested').map((e) => e.data['tool']);
    assert.deepEqual(calls, ['cmd_run', 'deliver']);
    assert.deepEqual(events.filter((e) => e.type === 'sandbox.denied'), []);
    const sandbox = dev.components.components.find((c) => c.slot === 'sandbox');
    assert.deepEqual([sandbox?.plugin, sandbox?.state], ['builtin.exec', 'active']);
    t.diagnostic(`事件依次是：${events.map((e) => e.type).join(' ')}`);
  } finally {
    fs.rmSync(dev.base, { recursive: true, force: true });
  }
});

test('[Z-421][Z-432][P1-23] dev:service 单独运行：没设默认模型时 task.create 回 409 default_model_not_set；选文件夹回 409 dialog_unavailable', async () => {
  const dev = await startDev(() => []);
  let response: { status: number; body: { error?: { code?: string } } };
  let picked: { status: number; body: { error?: { code?: string } } };
  try {
    const agentId = (await listEvents(dev)).find((e) => e.type === 'agent.created' && e.data['origin'] === 'default')?.data['agentId'];
    const created = await fetch(`${dev.api}/tasks`, {
      method: 'POST', headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: JSON.stringify({ taskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', request: NOTES_REQUEST, workspace: dev.workspace, mode: { kind: 'solo', agentId } }),
    });
    response = { status: created.status, body: await created.json() as typeof response.body };
    const pick = await fetch(`${dev.api}/dialogs/pick-folder`, {
      method: 'POST', headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAW' },
      body: JSON.stringify({ purpose: '选工作文件夹' }),
    });
    picked = { status: pick.status, body: await pick.json() as typeof picked.body };
  } finally {
    const stopped = await dev.stop();
    fs.rmSync(dev.base, { recursive: true, force: true });
    assert.equal(stopped.code, 0, stopped.stderr);
  }
  assert.deepEqual([response.status, response.body.error?.code], [409, 'default_model_not_set']);
  assert.deepEqual([picked.status, picked.body.error?.code], [409, 'dialog_unavailable']);
});

test('[P1-13][ST-1.6][Z-486] dev:service：工作文件夹在安装位置里、或就是主目录，task.create 回 422 task.invalid，details.reason 是原因码', async () => {
  const dev = await startDev(() => []);
  const answers: (string | undefined)[][] = [];
  try {
    const agentId = (await listEvents(dev)).find((e) => e.type === 'agent.created' && e.data['origin'] === 'default')?.data['agentId'];
    const places = [path.join(dev.base, 'app', 'proj'), path.join(dev.base, 'home')];
    for (const [i, workspace] of places.entries()) {
      fs.mkdirSync(workspace, { recursive: true });
      const created = await fetch(`${dev.api}/tasks`, {
        method: 'POST', headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': `cmd_01ARZ3NDEKTSV4RRFFQ69G5FB${String(i)}` },
        body: JSON.stringify({ taskId: `tsk_01ARZ3NDEKTSV4RRFFQ69G5FB${String(i)}`, request: NOTES_REQUEST, workspace, mode: { kind: 'solo', agentId } }),
      });
      const body = await created.json() as { error?: { code?: string; details?: { reason?: string } } };
      answers.push([String(created.status), body.error?.code, body.error?.details?.reason]);
    }
  } finally {
    const stopped = await dev.stop();
    fs.rmSync(dev.base, { recursive: true, force: true });
    assert.equal(stopped.code, 0, stopped.stderr);
  }
  assert.deepEqual(answers, [['422', 'task.invalid', 'app_bundle'], ['422', 'task.invalid', 'home_directory']]);
});

test('[P1-13][1-10] dev:service --assembly fixtures/assemblies/fake-model.json：models 位置换成 test.fake-model，runtime、协作编排照常就位', async () => {
  const dev = await startDev(() => ['--assembly', path.join(repoRoot, 'fixtures', 'assemblies', 'fake-model.json')]);
  const stopped = await dev.stop();
  try {
    assert.equal(stopped.code, 0, stopped.stderr);
    const bySlot = new Map(dev.components.components.map((c) => [c.slot, [c.plugin, c.state]]));
    assert.deepEqual(bySlot.get('models'), ['test.fake-model', 'active']);
    assert.deepEqual(bySlot.get('runtime'), ['builtin.runtime', 'active']);
    assert.deepEqual(bySlot.get('orchestrator'), ['builtin.orchestrator', 'active']);
    assert.deepEqual(bySlot.get('policy'), ['builtin.policy', 'active']);
  } finally {
    fs.rmSync(dev.base, { recursive: true, force: true });
  }
});

test('[P1-13][1-10] dev:service --assembly fake-model.json --model-script 1-notes：models 位置换成替身以后，同一个任务照常跑完', async () => {
  const dev = await startDev(({ workspace }) => [
    '--assembly', path.join(repoRoot, 'fixtures', 'assemblies', 'fake-model.json'), '--model-script', '1-notes', '--script-var', `WS=${workspace}`,
  ]);
  try {
    const { events, stopped } = await runToEnd(dev, NOTES_REQUEST);
    assert.equal(stopped.code, 0, stopped.stderr);
    assertCompleted(events);
    assert.equal(fs.readFileSync(path.join(dev.workspace, 'notes.txt'), 'utf8'), '1. 回复邮件\n2. 整理发票\n3. 写周报\n');
    const models = dev.components.components.find((c) => c.slot === 'models');
    assert.deepEqual([models?.plugin, models?.state], ['test.fake-model', 'active']);
  } finally {
    fs.rmSync(dev.base, { recursive: true, force: true });
  }
});

test('[P1-13][1-8] dev:service --mode desktop --test-tools --script-model gate：工具调用卡在闸门上时关掉标准输入（外壳不在了），本机服务以 shell 为由停下、退出 0', async () => {
  const dev = await startDev(({ workspace }) => [
    '--mode', 'desktop', '--test-tools', '--model-script', '1-restart', '--script-model', 'gate', '--script-var', `WS=${workspace}`,
  ], { desktop: true });
  let ended: { code: number | null; stderr: string } | undefined;
  try {
    const agentId = (await listEvents(dev)).find((e) => e.type === 'agent.created' && e.data['origin'] === 'default')?.data['agentId'];
    const created = await fetch(`${dev.api}/tasks`, {
      method: 'POST', headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FC0' },
      body: JSON.stringify({ taskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FC0', request: NOTES_REQUEST, workspace: dev.workspace, mode: { kind: 'solo', agentId } }),
    });
    assert.equal(created.status, 200, await created.text());
    const deadline = Date.now() + 60_000;
    for (;;) {
      const events = await listEvents(dev);
      const gate = events.find((e) => e.type === 'tool.call_requested' && e.data['tool'] === 'test_gate')?.data['toolCallId'];
      if (gate !== undefined && events.some((e) => e.type === 'tool.call_started' && e.data['toolCallId'] === gate)) break;
      if (Date.now() > deadline) assert.fail(`60 秒内闸门工具没开始；事件：${events.map((e) => e.type).join(' ')}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    ended = await dev.closeInput();
  } finally {
    if (ended === undefined) await dev.stop();
    fs.rmSync(dev.base, { recursive: true, force: true });
  }
  assert.equal(ended?.code, 0, ended?.stderr);
  assert.deepEqual(dev.messages.flatMap((m) => (m.type === 'stopping' ? [m.reason] : [])), ['shell']);
});
