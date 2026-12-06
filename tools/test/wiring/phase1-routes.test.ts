// Phase 1 to be used by all routes to process: real-time service (in-service)dev-service The development assembly, C It's...startService) Desktop Session
// Each route is issued by a minimum of one request of a satisfactory shape (the unqualified shape is denied at the gateway, cannot reach the handler, cannot prove the connection), asserting that it is not "unconnected":
// service.not_wired, not_implemented, unsupported♪ The gateway itself ♪not_found (No such path)...and keep saying business success: back-to-back rejections by the field (no such path).task.not_found,
// 409,422 et seq.) all indicate that the handler is connected.invalid_body You're gonna test your own problems.
// 127.0.0.1: provider.test The test is...testkit Script false model (startScriptedServer) Key fakeSecret ().
// I'm not getting the registration yet.open-items.json, write an extra column for the entry "wiring": a name or a group of probes (routing name, settings.set Yes.settings.set"Keys"?
// Registered and received, so we can delete it.journal.clearAll- Yes, sir.unsupported Put it on the last.
// 2026-11-14 p1/main by: provider.test (Return 202)dialog.pickFolder, settings.set Four sandbox keys,
// catalog.providers, task.resume, secrets.status We've been put on board. We're not allowed to register for the time being.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildPath, makeId, routeByName, urlPathOf, type Id, type IdPrefix } from '@product/protocol';
import { SCRIPTED_HTTP_SLOT, SeededRandom, fakeSecret, scriptedHttpConfig, startScriptedServer, type ModelScript } from '@product/testkit';
import { scrub } from '../../accept/support/scrub.js';
import { startService } from '../../accept/support/service.js';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, parseJsonObject } from '../../check/lib/json.js';
import { exchangeLoginCode } from '../../security/routes/probe.js';

// Stage 1 Route to use: 12 P1-23, P1-25 Two rows, (task.resume- That's what this is.
export const PHASE1_ROUTES: readonly string[] = [
  'static.get', 'session.exchange', 'whoami', 'snapshot.get', 'events.list', 'service.info', 'stream.open', 'stream.poll', 'models.list',
  'task.create', 'message.send', 'agent.instruct', 'intervention.stop', 'task.resume', 'approval.resolve', 'dialog.pickFolder', 'settings.set',
  'secret.set', 'secrets.status', 'provider.save', 'provider.test', 'models.setDefault', 'catalog.providers',
];
// settings.set Stage 1 requires four keys to the sandbox (06 Section 4.2).
const SANDBOX_SETTINGS: readonly [string, unknown][] = [['exec.denyRead', []], ['exec.allowUnixSockets', []], ['exec.allowLocalBinding', false], ['exec.netAllowAll', false]];
const UNWIRED: ReadonlySet<string> = new Set(['service.not_wired', 'not_implemented', 'unsupported']);
// The gateway was denied before it was handed over to the handler: it was not the conclusion that the request was wrong in itself.
const REQUEST_WRONG: ReadonlySet<string> = new Set([
  'invalid_body', 'unsupported_media_type', 'idempotency_key_required', 'method_not_allowed', 'payload_too_large', 'insufficient_scope',
  'bad_origin', 'bad_host', 'rate_limited', 'credential_not_allowed_here', 'unauthenticated', 'invalid_token',
]);
const TIMEOUT_MS = 15_000;
// The false model answers to any request: several calls for connection tests do not follow the mission script, the requested script server does not return, and it hangs until the time is exceeded, dragging off the service.
const WIRING_SCRIPT: ModelScript = {
  format: 1, name: 'wiring', clock: { startAt: 1_767_225_600_000 }, ids: { seed: 480 },
  models: { solo: { caps: { contextWindow: 128_000, maxOutput: 8192, tools: true, images: false }, onExhausted: 'repeat_last', turns: [{ id: 'any', reply: { text: '好。', usage: { input: 10, output: 2 } } }] } },
};
const OPEN_ITEMS = path.join(repoRoot, 'tools', 'check', 'open-items.json');

interface Answer { readonly status: number; readonly code?: string }
interface Probe { readonly name: string; readonly answer: Answer | { readonly failed: string } }

function waivedProbes(): Map<string, string> {
  const waived = new Map<string, string>();
  const parsed = parseJsonObject('open-items.json', fs.readFileSync(OPEN_ITEMS, 'utf8'));
  const items = parsed.ok ? parsed.doc.value['items'] : undefined;
  for (const item of Array.isArray(items) ? items : []) {
    if (!isRecord(item) || typeof item['id'] !== 'string') continue;
    const keys = item['wiring'];
    for (const key of typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : []) if (typeof key === 'string') waived.set(key, item['id']);
  }
  return waived;
}

/** Conclusion of this request: no, no, no, no, no.undefined). */
export function verdictOf(answer: Answer): string | undefined {
  const code = answer.code ?? '';
  if (UNWIRED.has(code) || (answer.status === 404 && code === 'not_found')) return `没接上（${answer.status} ${code}）`;
  if (answer.status === 401 || REQUEST_WRONG.has(code)) return `请求没到处理方（${answer.status} ${code}），测试的请求要改`;
  return undefined;
}

class Client {
  readonly #random = new SeededRandom(480);
  #seq = 0;
  readonly base: string;
  readonly token: string;
  constructor(base: string, token: string) {
    this.base = base;
    this.token = token;
  }

  id<P extends IdPrefix>(prefix: P): Id<P> {
    this.#seq += 1;
    return makeId(prefix, 1_767_225_600_000 + this.#seq, this.#random);
  }

  /** Photo client It's...prepare Script: Path parameter into path, GET The rest enter the query string and write the rest into the command.JSON Request body, command with a key.*/
  async call(name: string, params: Record<string, unknown> = {}, raw?: { method: string; path: string }): Promise<Answer> {
    const spec = routeByName(name);
    const method = raw?.method ?? spec?.method ?? 'GET';
    let target = raw?.path;
    const rest: Record<string, unknown> = { ...params };
    if (target === undefined) {
      if (spec === undefined) throw new Error(`protocol 里没有路由 ${name}`);
      const template = urlPathOf(spec);
      const inPath: Record<string, string> = {};
      for (const [key, value] of Object.entries(params)) {
        if (typeof value === 'string' && template.includes(`{${key}}`)) {
          inPath[key] = value;
          delete rest[key];
        }
      }
      target = buildPath(template, inPath);
    }
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${this.token}` };
    if (spec?.kind === 'command') headers['Idempotency-Key'] = this.id('cmd');
    let body: string | undefined;
    if (method === 'GET') {
      const query = new URLSearchParams(Object.entries(rest).map(([k, v]) => [k, String(v)]));
      const search = query.toString();
      if (search !== '') target += `?${search}`;
    } else if (method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(rest);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${this.base}${target}`, { method, headers, ...(body === undefined ? {} : { body }), signal: controller.signal });
      if ((response.headers.get('content-type') ?? '').startsWith('text/event-stream')) {
        controller.abort();
        return { status: response.status };
      }
      const text = await response.text();
      const parsed = parseJsonObject(name, text);
      const error = parsed.ok ? parsed.doc.value['error'] : undefined;
      const code = isRecord(error) && typeof error['code'] === 'string' ? error['code'] : undefined;
      return code === undefined ? { status: response.status } : { status: response.status, code };
    } finally {
      clearTimeout(timer);
    }
  }
}

async function probe(name: string, run: () => Promise<Answer>): Promise<Probe> {
  try {
    return { name, answer: await run() };
  } catch (error) {
    // The expected failure: timeout (suspension, failure to return), dialog.pickFolder Do not run alone like this) or the connection is wrong, and the conclusion of this probe is written.
    return { name, answer: { failed: error instanceof Error ? `${error.name}：${error.message}` : String(error) } };
  }
}

test('[Z-480] 真的本机服务上，阶段 1 要用的每条路由都接上了处理方；暂时没接上的登记在 open-items 的 wiring 一栏，接上了要删；journal.clearAll 回 unsupported', async (t) => {
  const started = Date.now();
  const dataDir = path.join('out', 'tmp', `wiring-${process.pid}`);
  const workspace = fs.mkdtempSync(path.join(repoRoot, 'out', 'tmp', 'wiring-ws-'));
  const script = WIRING_SCRIPT;
  const model = await startScriptedServer({ script, clock: { now: () => Date.now(), sleep: async (): Promise<void> => {} } });
  const service = await startService(repoRoot, dataDir);
  const probes: Probe[] = [];
  let clearAll: Probe | undefined;
  let stopped: { code: number | null; stderr: string } | undefined;
  try {
    const base = `http://127.0.0.1:${service.port}`;
    probes.push(await probe('static.get', async () => ({ status: (await fetch(`${base}/`)).status })));
    const token = await exchangeLoginCode(service.port, service.loginCode);
    probes.push({ name: 'session.exchange', answer: { status: 200 } });
    const api = new Client(base, token);
    const providerId = 'wiring-fake';
    const config = scriptedHttpConfig(script, model.url, { providerId });
    const modelId = config.models[0]?.modelId ?? '';
    const rootTaskId = api.id('tsk');
    const on = (name: string, params?: Record<string, unknown>, raw?: { method: string; path: string }): Promise<Probe> => probe(name, () => api.call(name, params, raw));
    probes.push(await on('whoami'), await on('service.info'), await on('snapshot.get'), await on('events.list', { afterSeq: 0, limit: 1 }));
    probes.push(await on('stream.open', { after: 0 }), await on('stream.poll', { after: 0, wait: 0 }), await on('models.list'));
    probes.push(await on('secrets.status'), await on('secret.set', { slot: SCRIPTED_HTTP_SLOT, value: fakeSecret('wiring') }));
    probes.push(await on('provider.save', { ...config }), await on('provider.test', { providerId, modelId }));
    probes.push(await on('models.setDefault', { modelRef: { providerId, modelId } }));
    probes.push(await on('catalog.providers'));
    probes.push(await on('task.create', { taskId: rootTaskId, request: '接线测试：只看路由接没接上', workspace, mode: { kind: 'adhoc' } }));
    probes.push(await on('message.send', { messageId: api.id('msg'), inReplyTo: api.id('msg'), body: '回答' }));
    probes.push(await on('agent.instruct', { agentId: api.id('agt'), text: '指示' }));
    probes.push(await on('approval.resolve', { approvalId: api.id('apr'), answer: { kind: 'deny' } }));
    probes.push(await on('task.resume', { rootTaskId }), await on('intervention.stop', { target: { kind: 'root', rootTaskId } }));
    probes.push(await on('dialog.pickFolder', { purpose: 'workspace' }));
    for (const [key, value] of SANDBOX_SETTINGS) probes.push(await probe(`settings.set ${key}`, () => api.call('settings.set', { key, value })));
    clearAll = await on('journal.clearAll', {});
  } finally {
    const stopping = Date.now();
    stopped = await service.stop();
    t.diagnostic(`停服务用了 ${Date.now() - stopping} 毫秒，退出码 ${String(stopped.code)}`);
    t.diagnostic(`假模型收到 ${model.requests.length} 个请求（${model.requests.map((r) => `${r.method} ${r.path} ${r.served ? '按脚本回了' : '没回'}`).join('；')}）；脚本自己的错：${model.violations.join('；') || '无'}`);
    await model.close();
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(path.join(repoRoot, dataDir), { recursive: true, force: true });
  }
  for (const p of probes) t.diagnostic(`${p.name}：${'failed' in p.answer ? p.answer.failed : `${p.answer.status} ${p.answer.code ?? ''}`}`);
  t.diagnostic(`起服务到收完共 ${Date.now() - started} 毫秒`);
  assert.throws(() => process.kill(service.pid, 0), '本机服务退出后进程不该还在');
  assert.equal(stopped.code, 0, `本机服务要正常退出：${scrub(stopped.stderr.slice(-600))}`);

  const covered = new Set(probes.map((p) => p.name.split(' ')[0]));
  assert.deepEqual(PHASE1_ROUTES.filter((name) => !covered.has(name)), [], '清单里每条路由都要有探针');
  const waived = waivedProbes();
  const problems: string[] = [];
  for (const p of probes) {
    const verdict = 'failed' in p.answer ? `没回（${p.answer.failed}）` : verdictOf(p.answer);
    const item = waived.get(p.name);
    if (item === undefined && verdict !== undefined) problems.push(`${p.name}：${verdict}`);
    if (item !== undefined && verdict === undefined) problems.push(`${p.name}：已经接上了，删掉 open-items 条目 ${item} 里这一项（整条都删完连标记一起删）`);
  }
  const clearAllCode = clearAll !== undefined && !('failed' in clearAll.answer) ? clearAll.answer.code : undefined;
  if (clearAllCode !== 'unsupported') problems.push(`journal.clearAll：阶段 1 要回 unsupported（Z-444），实际是 ${clearAll === undefined ? '没发' : JSON.stringify(clearAll.answer)}`);
  assert.deepEqual(problems, []);
});
