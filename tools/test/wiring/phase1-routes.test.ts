// 阶段 1 要用的路由都接上了处理方：起真的本机服务（dev-service 的开发装配，C 的 startService），桌面会话
// 每条路由发一个最小、形状合格的请求（形状不合格的会在网关就被拒，到不了处理方，证明不了接线），断言回的不是“没接上”：
// service.not_wired、not_implemented、unsupported、网关自己的 not_found（没有这条路由）。不断言业务上成功：领域回的拒绝（task.not_found、
// 409、422 等）都说明处理方接上了。网关以“请求不对”拒绝的（invalid_body 等）算测试自己的毛病，照样报。
// 只连 127.0.0.1：provider.test 测的是 testkit 的脚本假模型（startScriptedServer），密钥用 fakeSecret()。
// 暂时没接上的登记在 open-items.json，条目多写一栏 "wiring"：一个或一组探针名（路由名，settings.set 是“settings.set <键>”）；
// 登记了却已接上的也报，好删掉。journal.clearAll 照 要回 unsupported，放在最后发。
// 2026-11-14 对过 p1/main 的处理方：provider.test（先回 202）、dialog.pickFolder、settings.set 的四个沙箱键、
// catalog.providers、task.resume、secrets.status 都已接上，不当暂时允许登记。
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

// 阶段 1 要用的路由：12 的 P1-23、P1-25 两行、（task.resume）； 列的就是这些。
export const PHASE1_ROUTES: readonly string[] = [
  'static.get', 'session.exchange', 'whoami', 'snapshot.get', 'events.list', 'service.info', 'stream.open', 'stream.poll', 'models.list',
  'task.create', 'message.send', 'agent.instruct', 'intervention.stop', 'task.resume', 'approval.resolve', 'dialog.pickFolder', 'settings.set',
  'secret.set', 'secrets.status', 'provider.save', 'provider.test', 'models.setDefault', 'catalog.providers',
];
// settings.set 阶段 1 要的是命令沙箱的四个键（06 第 4.2 节）。
const SANDBOX_SETTINGS: readonly [string, unknown][] = [['exec.denyRead', []], ['exec.allowUnixSockets', []], ['exec.allowLocalBinding', false], ['exec.netAllowAll', false]];
const UNWIRED: ReadonlySet<string> = new Set(['service.not_wired', 'not_implemented', 'unsupported']);
// 网关在交给处理方之前就拒绝的：说明这次请求本身不对，不是接线的结论。
const REQUEST_WRONG: ReadonlySet<string> = new Set([
  'invalid_body', 'unsupported_media_type', 'idempotency_key_required', 'method_not_allowed', 'payload_too_large', 'insufficient_scope',
  'bad_origin', 'bad_host', 'rate_limited', 'credential_not_allowed_here', 'unauthenticated', 'invalid_token',
]);
const TIMEOUT_MS = 15_000;
// 假模型对什么请求都回一句话：连接测试的几次调用都不按任务脚本走，对不上的请求脚本服务器不回，会挂到超时、拖住停服务。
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

/** 这次请求的结论：没接上、请求不对、接上了（undefined）。 */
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

  /** 照 client 的 prepare 拼：路径参数进路径，GET 其余进查询串，写命令其余进 JSON 请求体，命令带幂等键。 */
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
    // 预期失败：超时（挂住不回，dialog.pickFolder 单独运行时不许这样）或连接出错，记成这条探针的结论。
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
