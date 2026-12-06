// 按脚本回话的 HTTP 假模型（11 第 5.2、7.1 节；1-3 用它加 FaultProxy，20:45 的裁决）：在 127.0.0.1 上冒充一个 Anthropic Messages 写法的服务商，
// 每个请求解回内部格式交给 ScriptedModel 选轮，回话编成 SSE。被测的是模型接入真实的 HTTP、SSE、超时与重试路径，
// 所以可以在中间夹 FaultProxy（blackhole、断流、限速）。选 Anthropic 写法是因为它的 tool_result 带 is_error，脚本的 lastToolResult 用得上。
// 每个回复都带 connection: close，一次调用一条 TCP 连接，FaultProxy 的“第 n 条连接”就是“第 n 次调用”。
// 限制：请求里没有 meta，按 purpose、includesInstruction 选轮、断言纳入的指示条数的脚本在这里对不上；所有 Agent 共用一个游标。
// 只听 127.0.0.1（10 的 SR-82）；等待只经注入的 Clock（CR-08）。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock, ContentPart, ImagePart, ModelMessage, ModelRequest, ModelToolDef, ProviderStreamEvent, TextPart } from '@product/contracts';
import { json, parseJson, type JsonValue, type ModelFailureKind, type ModelTimeouts, type ProviderConfig, type RetryPolicy, type SecretSlot, type StopReason, type Usage } from '@product/protocol';
import { markTestOnly } from '../accept/test-only.js';
import type { RecordedRequest } from './fixture-server.js';
import { ScriptViolation, ScriptedModel, scriptedConfig, scriptedTarget, type ModelScript } from './scripted.js';

markTestOnly('@@test-only@@/scripted-server');

/** scriptedHttpConfig 默认用的密钥位；场景里先 secrets.set 一个 fakeSecret() 进去。 */
export const SCRIPTED_HTTP_SLOT: SecretSlot = 'provider:scripted-http';
/** 脚本对不上时 500 带的 retry-after（秒）：一天，远超模型接入肯自动等的时间。 */
const GIVE_UP_RETRY_AFTER_S = 86_400;

export interface ScriptedServerOptions {
  readonly script: ModelScript;
  readonly clock: Clock;
}

export interface ScriptedServer {
  readonly url: string;   // http://127.0.0.1:<端口>，不带结尾斜杠；直接作 baseUrl
  readonly port: number;
  /** 收到的每个请求的原文（I-17、1-9 查“没有请求发出去”用）。served：有没有按脚本回。 */
  readonly requests: readonly RecordedRequest[];
  /** 脚本自己的错（断言不满足、用完），与被测代码的失败分开报（11 第 5.2 节第 4 条）。 */
  readonly violations: readonly string[];
  close(): Promise<void>;
}

export interface ScriptedHttpConfigOptions {
  readonly providerId?: string;
  readonly secretSlot?: SecretSlot;
  readonly timeouts?: Partial<ModelTimeouts>;
  readonly retry?: Partial<RetryPolicy>;
}

/** 指向 ScriptedServer 的服务商配置：写法 anthropic_messages、要密钥，能力照脚本的 caps。 */
export function scriptedHttpConfig(script: ModelScript, baseUrl: string, opts: ScriptedHttpConfigOptions = {}): ProviderConfig {
  const providerId = opts.providerId ?? 'scripted-http';
  return {
    ...scriptedConfig(script, providerId),
    displayName: `脚本 ${script.name}（HTTP）`, wireFormat: 'anthropic_messages', baseUrl,
    auth: { scheme: 'api_key', secretSlot: opts.secretSlot ?? SCRIPTED_HTTP_SLOT }, compat: { anthropicVersion: '2023-06-01' },
    ...(opts.timeouts === undefined ? {} : { timeouts: opts.timeouts }),
    ...(opts.retry === undefined ? {} : { retry: opts.retry }),
  };
}

type Obj = { readonly [key: string]: JsonValue };

const asObj = (v: JsonValue | undefined): Obj | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v : undefined);
const asList = (v: JsonValue | undefined): readonly JsonValue[] => (Array.isArray(v) ? v : []);
const asText = (v: JsonValue | undefined): string => (typeof v === 'string' ? v : '');

function blocksOf(content: JsonValue | undefined): Obj[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return asList(content).flatMap((b) => {
    const o = asObj(b);
    return o === undefined ? [] : [o];
  });
}

function leafOf(b: Obj, n: number): TextPart | ImagePart | undefined {
  if (b['type'] === 'text') return { type: 'text', text: asText(b['text']) };
  if (b['type'] !== 'image') return undefined;
  const source = asObj(b['source']);
  const data = asText(source?.['data']);
  return { type: 'image', image: { hash: `wire-image-${n}`, size: Math.floor((data.length * 3) / 4), mime: asText(source?.['media_type']) } };
}

/** 把 Anthropic 写法的请求体解回内部格式，只解选轮和断言用得到的部分；tool_result 单独成一条 tool 消息。 */
export function decodeAnthropicRequest(body: Obj): ModelRequest {
  let images = 0;
  const messages: ModelMessage[] = [];
  for (const raw of asList(body['messages'])) {
    const m = asObj(raw);
    if (m === undefined) continue;
    const results: ContentPart[] = [];
    const rest: ContentPart[] = [];
    for (const b of blocksOf(m['content'])) {
      if (b['type'] === 'tool_use') {
        const id = asText(b['id']);
        rest.push({ type: 'tool_call', toolCallId: `tcl_${id}`, providerCallId: id, name: asText(b['name']), args: b['input'] ?? null });
      } else if (b['type'] === 'tool_result') {
        const id = asText(b['tool_use_id']);
        const content = blocksOf(b['content']).flatMap((c) => {
          const leaf = leafOf(c, images);
          if (leaf?.type === 'image') images += 1;
          return leaf === undefined ? [] : [leaf];
        });
        results.push({ type: 'tool_result', toolCallId: `tcl_${id}`, providerCallId: id, content, isError: b['is_error'] === true });
      } else {
        const leaf = leafOf(b, images);
        if (leaf?.type === 'image') images += 1;
        if (leaf !== undefined) rest.push(leaf);
      }
    }
    if (results.length > 0) messages.push({ role: 'tool', content: results });
    if (rest.length > 0) messages.push({ role: m['role'] === 'assistant' ? 'assistant' : 'user', content: rest });
  }
  const system = typeof body['system'] === 'string' ? body['system'] : blocksOf(body['system']).map((b) => asText(b['text'])).join('\n');
  const tools: ModelToolDef[] = asList(body['tools']).flatMap((t) => {
    const o = asObj(t);
    const schema = asObj(o?.['input_schema']);
    return o === undefined ? [] : [{ name: asText(o['name']), description: asText(o['description']), inputSchema: schema === undefined ? {} : { ...schema } }];
  });
  return {
    model: { providerId: 'scripted-http', modelId: asText(body['model']) },
    ...(system === '' ? {} : { system }), messages, ...(tools.length > 0 ? { tools } : {}),
    meta: {
      purpose: 'step', scope: {}, actor: { kind: 'user' }, manifest: { hash: 'wire-manifest', size: 0, mime: 'application/json' },
      includes: { instructions: [], messages: [], reports: [], notices: [] },
    },
  };
}

const STOP_WIRE: Readonly<Record<StopReason, string>> = {
  end: 'end_turn', tool_calls: 'tool_use', max_tokens: 'max_tokens', stop_sequence: 'stop_sequence', refused: 'refusal',
  content_filter: 'content_filter', other: 'other',
};

const ERROR_TYPE: Partial<Record<ModelFailureKind, string>> = {
  rate_limit: 'rate_limit_error', overloaded: 'overloaded_error', auth: 'authentication_error', quota: 'billing_error',
  not_found: 'not_found_error', invalid_request: 'invalid_request_error', timeout: 'timeout_error',
};

const frame = (event: string, data: Obj): string => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`;
const errorBody = (kind: ModelFailureKind, message: string): Obj => ({ error: { type: ERROR_TYPE[kind] ?? 'api_error', message } });

function usageWire(u: Usage): Obj {
  return { input_tokens: Math.max(0, u.input - u.cacheRead), output_tokens: u.output, cache_read_input_tokens: u.cacheRead };
}

/** 把 ScriptedModel 的事件编成 Anthropic 的 SSE 帧；部件号就是 content block 的 index。 */
class Encoder {
  readonly #id: string;
  readonly #model: string;
  #open: number | undefined;
  #usage: Usage | undefined;

  constructor(id: string, model: string) {
    this.#id = id;
    this.#model = model;
  }

  start(): string {
    return frame('message_start', { message: { id: this.#id, type: 'message', role: 'assistant', model: this.#model, content: [], stop_reason: null } });
  }

  #block(part: number, block: Obj): string {
    if (this.#open === part) return '';
    const closed = this.#close();
    this.#open = part;
    return closed + frame('content_block_start', { index: part, content_block: block });
  }

  #close(): string {
    const open = this.#open;
    this.#open = undefined;
    return open === undefined ? '' : frame('content_block_stop', { index: open });
  }

  encode(ev: ProviderStreamEvent): string {
    switch (ev.t) {
      case 'text': return this.#block(ev.part, { type: 'text', text: '' }) + frame('content_block_delta', { index: ev.part, delta: { type: 'text_delta', text: ev.text } });
      case 'reasoning': return this.#block(ev.part, { type: 'thinking', thinking: '' }) + frame('content_block_delta', { index: ev.part, delta: { type: 'thinking_delta', thinking: ev.text } });
      case 'tool_start': return this.#block(ev.part, { type: 'tool_use', id: ev.providerCallId ?? `toolu_${ev.part}`, name: ev.name, input: {} });
      case 'tool_args': return frame('content_block_delta', { index: ev.part, delta: { type: 'input_json_delta', partial_json: ev.text } });
      case 'tool_done': return this.#close();
      case 'keepalive': return frame('ping', {});
      case 'usage':
        this.#usage = ev.usage;
        return '';
      case 'finish': {
        const out = this.#close() + frame('message_delta', { delta: { stop_reason: STOP_WIRE[ev.stopReason] }, ...(this.#usage === undefined ? {} : { usage: usageWire(this.#usage) }) })
          + frame('message_stop', {});
        return out;
      }
      case 'error': return frame('error', errorBody(ev.info.kind, ev.info.message));
      case 'meta': case 'reasoning_done': return '';
    }
  }
}

function flatHeaders(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) out[key] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pieces: Buffer[] = [];
    req.on('data', (piece: Buffer) => pieces.push(piece));
    req.on('end', () => resolve(Buffer.concat(pieces)));
    req.on('error', reject);
  });
}

function reply(res: ServerResponse, status: number, body: Obj, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close', ...headers });
  res.end(JSON.stringify(body));
}

async function answer(model: ScriptedModel, script: ModelScript, n: number, body: Buffer, res: ServerResponse, ctx: { signal: AbortSignal; clock: Clock }): Promise<boolean> {
  const parsed = parseJson(body.toString('utf8'), json());
  const obj = parsed.ok ? asObj(parsed.value) : undefined;
  if (obj === undefined) {
    reply(res, 400, errorBody('invalid_request', '请求体不是 JSON 对象'));
    return false;
  }
  const req = decodeAnthropicRequest(obj);
  const encoder = new Encoder(`msg_scripted_${n}`, req.model.modelId);
  let started = false;
  try {
    for await (const ev of model.stream(req, scriptedTarget(script, req.model.modelId), ctx)) {
      if (!started && ev.t === 'error') {
        if (ev.info.status === undefined) res.socket?.destroy();   // 脚本的 connect: refuse / reset
        else reply(res, ev.info.status, errorBody(ev.info.kind, ev.info.message), ev.info.retryAfterMs === undefined ? {} : { 'retry-after': String(Math.ceil(ev.info.retryAfterMs / 1000)) });
        return true;
      }
      if (!started) {
        res.sendDate = false;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'close' });
        res.write(encoder.start());
        started = true;
      }
      const text = encoder.encode(ev);
      if (text !== '' && !res.destroyed) res.write(text);
    }
  } catch (error) {
    if (!(error instanceof ScriptViolation)) throw error;
    // 预期失败：脚本自己的错（对不上、用完），已记进 violations。立刻回 500、正文写明哪里对不上；retry-after 超过模型接入
    // 自动等的上限（03 第 6.3 节，120 秒），它就不再重试，被测代码马上以失败收场，不挂到超时。
    if (started) res.destroy();
    else reply(res, 500, errorBody('overloaded', `脚本出错：${error.message}`), { 'retry-after': String(GIVE_UP_RETRY_AFTER_S) });
    return false;
  }
  res.end();
  return true;
}

export async function startScriptedServer(options: ScriptedServerOptions): Promise<ScriptedServer> {
  const model = new ScriptedModel(options.script);
  const requests: RecordedRequest[] = [];
  const stopping = new AbortController();
  const server = createServer((req, res) => {
    void (async () => {
      const body = await readBody(req);
      const n = requests.length;
      const entry = { method: req.method ?? '', path: req.url ?? '', headers: flatHeaders(req), body, served: false };
      requests.push(entry);
      const signal = AbortSignal.any([stopping.signal, abortOnClose(res)]);
      if (req.method !== 'POST' || !(req.url ?? '').endsWith('/v1/messages')) {
        reply(res, 404, errorBody('not_found', `没有 ${req.method ?? ''} ${req.url ?? ''}`));
        return;
      }
      const served = await answer(model, options.script, n, body, res, { signal, clock: options.clock });
      requests[n] = { ...entry, served };
    })().catch((error: unknown) => {
      // 被测的客户端断开、close() 取消等待都会走到这里：断开这条连接
      res.destroy(error instanceof Error ? error : new Error(String(error)));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address: string | AddressInfo | null = server.address();
  if (address === null || typeof address === 'string') throw new Error('脚本服务器没有拿到 TCP 端口');
  const { port } = address;
  return {
    url: `http://127.0.0.1:${port}`, port, requests, violations: model.violations,
    close: () => new Promise<void>((resolve, reject) => {
      stopping.abort();
      server.close((error) => (error === undefined ? resolve() : reject(error)));
      server.closeAllConnections();
    }),
  };
}

function abortOnClose(res: ServerResponse): AbortSignal {
  const ctl = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) ctl.abort(new Error('客户端断开了'));
  });
  return ctl.signal;
}
