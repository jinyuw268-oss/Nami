// 1-3 missing swab (12 sections 4.5; 11 section 7.2): no shell, running alone dev:service (without--model-script, models Still.builtin.models),
// The existing interfaces are moving away.HTTP The service provider points to the malfunctioning device in the warehouse, and the mission is built.Anthropic Messages
// (scriptedHttpConfig + startScriptedServer It's a problem.FaultProxy This one.reset (connecting unconnected)blackhole 30 seconds.
// I'm not giving it to you.dev:service Parameters: Past leaning secret.set, provider.save, models.setDefault.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NODE_REQUIRED_ARGS, parseServiceToShellLine, type ComponentsReport, type ServiceToShell } from '@product/protocol';
import { systemSources } from '@product/service';
import {
  fakeSecret, SCRIPTED_HTTP_SLOT, scriptedHttpConfig, startFaultProxy, startScriptedServer, type FaultProxy, type ScriptedServer,
} from '@product/testkit';
import { scrub } from '../../accept/support/scrub.js';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, parseJsonObject } from '../../check/lib/json.js';
import { loadModelScript } from '../../model-scripts/load.js';
import { NOTES_REQUEST } from '../../scenarios/1-notes.js';

const WAIT_MS = 20_000;
const NO_RETRY = {
  network: { max: 0, delaysMs: [] }, network_after_output: { max: 0, delaysMs: [] },
  rate_limit: { max: 0, delaysMs: [] }, overloaded: { max: 0, delaysMs: [] }, jitterPermille: 0, maxServerWaitMs: 0,
};

interface Dev {
  readonly base: string;
  readonly workspace: string;
  readonly api: string;
  readonly auth: Record<string, string>;
  readonly components: ComponentsReport;
  stop(): Promise<{ code: number | null; stderr: string }>;
}

interface Envelope { seq: number; type: string; data: Record<string, unknown> }

function codeOf(text: string): string | undefined {
  const parsed = parseJsonObject('response', text);
  if (!parsed.ok) return undefined;
  const error = parsed.doc.value['error'];
  return isRecord(error) && typeof error['code'] === 'string' ? error['code'] : undefined;
}

function brief(status: number, text: string): string {
  const code = codeOf(text);
  return code === undefined ? String(status) : `${status} ${code}`;
}

/** Run alone without scripting false models. Install location and work folders into two directories, so that work folders are not rejected in the installation position.*/
async function startHeadless(): Promise<Dev> {
  const base = fs.mkdtempSync(path.join(repoRoot, 'out', 'tmp', 'fault-fixture-'));
  const [dataDir, workspace, uiDir, appRoot, home] = ['data', 'ws', 'ui', 'app', 'home'].map((name) => path.join(base, name)) as [string, string, string, string, string];
  for (const dir of [workspace, uiDir, appRoot, home]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(uiDir, 'index.html'), '<!doctype html><title>ui</title>\n');
  const child = spawn(process.execPath, [
    ...NODE_REQUIRED_ARGS, path.join(repoRoot, 'tools', 'dist', 'dev-service.js'),
    '--data-dir', dataDir, '--ui-dir', uiDir, '--app-root', appRoot,
  ], { cwd: repoRoot, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HOME: home } });
  const messages: ServiceToShell[] = [];
  let buffer = '';
  let stderr = '';
  let settled = false;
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
        if (!parsed.ok) {
          if (!settled) reject(new Error(`读不懂的管道行：${scrub(line.slice(0, 120))}`));
          return;
        }
        messages.push(parsed.value);
        const ready = messages.find((message) => message.type === 'ready');
        if (parsed.value.type === 'components' && ready?.type === 'ready') {
          settled = true;
          resolve({ ready, components: parsed.value.report });
        }
        if (parsed.value.type === 'failed' && !settled) reject(new Error(scrub(parsed.value.message)));
      }
    });
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      if (!settled) failStart(new Error(`dev:service 没就绪就退出了（退出码 ${String(code)}）：${scrub(stderr.slice(0, 400))}`));
      resolve(code);
    });
  });
  const stop = async (): Promise<{ code: number | null; stderr: string }> => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    return { code: await exited, stderr: scrub(stderr) };
  };
  try {
    const { ready, components } = await started;
    const api = `http://127.0.0.1:${ready.port}/api/v1`;
    const loginCode = ready.loginUrl?.split('#login=')[1] ?? '';
    const session = await fetch(`${api}/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode }) });
    const issued = parseJsonObject('session', await session.text());
    const token = issued.ok ? issued.doc.value['token'] : undefined;
    if (session.status !== 200 || typeof token !== 'string') throw new Error(`换会话失败：${session.status}`);
    return { base, workspace, api, auth: { authorization: `Bearer ${token}` }, components, stop };
  } catch (error) {
    await stop();
    fs.rmSync(base, { recursive: true, force: true });
    throw error;
  }
}

async function command(dev: Dev, method: 'PUT' | 'POST', route: string, key: string, body: unknown): Promise<{ status: number; text: string }> {
  const response = await fetch(`${dev.api}${route}`, {
    method, headers: { ...dev.auth, 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

async function listEvents(dev: Dev): Promise<Envelope[]> {
  const response = await fetch(`${dev.api}/events?limit=500`, { headers: dev.auth });
  assert.equal(response.status, 200, 'events.list');
  const parsed = parseJsonObject('events', await response.text());
  assert.equal(parsed.ok, true, 'events.list 的回应不是对象');
  if (!parsed.ok) return [];
  const list = parsed.doc.value['events'];
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry['type'] !== 'string' || typeof entry['seq'] !== 'number' || !isRecord(entry['data'])) return [];
    return [{ seq: entry['seq'], type: entry['type'], data: entry['data'] }];
  });
}

test('[1-3] 不开外壳：本机服务指向 FaultProxy 的连接中断，task.create 建成任务，记录里有失败', async () => {
  const script = loadModelScript(repoRoot, '1-notes');
  const server: ScriptedServer = await startScriptedServer({ script, clock: systemSources.clock });
  const proxy: FaultProxy = await startFaultProxy({ target: { port: server.port }, faults: [{ kind: 'reset' }], clock: systemSources.clock });
  const dev = await startHeadless();
  const secret = fakeSecret('fault-fixture');
  try {
    const models = dev.components.components.find((entry) => entry.slot === 'models');
    assert.equal(models?.plugin, 'builtin.models', '不开外壳、不带脚本时 models 应是内置接入，才能走 HTTP');
    const saved = await command(dev, 'PUT', `/secrets/${encodeURIComponent(SCRIPTED_HTTP_SLOT)}`, 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FC1', { value: secret });
    assert.equal(saved.status, 200, `secret.set ${brief(saved.status, saved.text)}`);
    const { providerId, ...config } = scriptedHttpConfig(script, proxy.url, { retry: NO_RETRY });
    const provider = await command(dev, 'PUT', `/providers/${encodeURIComponent(providerId)}`, 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FC2', config);
    assert.equal(provider.status, 200, `provider.save ${brief(provider.status, provider.text)}`);
    const chosen = await command(dev, 'PUT', '/models/default', 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FC3', { modelRef: { providerId, modelId: 'solo' } });
    assert.equal(chosen.status, 200, `models.setDefault ${brief(chosen.status, chosen.text)}`);
    const agentId = (await listEvents(dev)).find((event) => event.type === 'agent.created' && event.data['origin'] === 'default')?.data['agentId'];
    assert.equal(typeof agentId, 'string');
    const taskId = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FC4';
    const created = await command(dev, 'POST', '/tasks', 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FC4', {
      taskId, request: NOTES_REQUEST, workspace: dev.workspace, mode: { kind: 'solo', agentId },
    });
    assert.equal(created.status, 200, `task.create ${brief(created.status, created.text)}`);
    const deadline = systemSources.clock.now() + WAIT_MS;
    let events: Envelope[] = [];
    while (systemSources.clock.now() < deadline) {
      events = await listEvents(dev);
      const failed = events.some((event) => event.type === 'model.call_failed');
      const ended = events.some((event) => event.type === 'task.failed' && event.data['taskId'] === taskId);
      if (failed && ended) break;
      await systemSources.clock.sleep(100, AbortSignal.timeout(WAIT_MS));
    }
    const types = events.map((event) => event.type);
    const callFailed = events.find((event) => event.type === 'model.call_failed');
    assert.ok(types.includes('model.call_started'), `任务没有去调模型：${types.join(' ')}`);
    assert.equal(callFailed?.data['kind'], 'network', `失败种类应是连接中断：${String(callFailed?.data['kind'])}`);
    assert.equal(callFailed?.data['willRetry'], false);
    assert.ok(types.includes('task.failed'), `失败之后任务还没结束：${types.join(' ')}`);
    assert.equal(proxy.connections[0]?.fault, 'reset');
    assert.equal(server.requests.length, 0, '连接在故障代理处中断，不该转到后面的夹具服务器');
    assert.deepEqual(server.violations, []);
  } finally {
    const stopped = await dev.stop();
    await proxy.close();
    await server.close();
    fs.rmSync(dev.base, { recursive: true, force: true });
    assert.equal(stopped.code, 0, stopped.stderr.slice(-400));
  }
});
