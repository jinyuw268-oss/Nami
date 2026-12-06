// I'm talking to you in script.HTTP Fake model (11 sections 5.2, 7.1; 1-3 plus)FaultProxy 20:45 award: impersonate one on 127.0.0.1 Anthropic Messages The author of the article is a writer.
// Every request is returned to internal format and handed over to ScriptedModel Pick the wheel.SSE It's the real model that's being tested.HTTP, SSE, timeout and retrying paths,
// So you can put it in the middle.FaultProxy (blackhole- No, no, no, no, no.Anthropic It's written because of it.tool_result- Yeah.is_error Script.lastToolResult It's working.
// I'll take every reply.connection: close♪ Call one at a time ♪TCP Connect, FaultProxy"No. "n"The link" is "the" no.n Call again."
// Limitation: Not included in request meta Press purpose, includesInstruction Pick the wheel, the script that says the number of points to be included is not right here; all Agent Share a cursor.
// 127.0.0.1 for only SR-82); waiting for only injections Clock (CR-08).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock, ContentPart, ImagePart, ModelMessage, ModelRequest, ModelToolDef, ProviderStreamEvent, TextPart } from '@product/contracts';
import { json, parseJson, type JsonValue, type ModelFailureKind, type ModelTimeouts, type ProviderConfig, type RetryPolicy, type SecretSlot, type StopReason, type Usage } from '@product/protocol';
import { markTestOnly } from '../accept/test-only.js';
import type { RecordedRequest } from './fixture-server.js';
import { ScriptViolation, ScriptedModel, scriptedConfig, scriptedTarget, type ModelScript } from './scripted.js';

markTestOnly('@@test-only@@/scripted-server');

/** scriptedHttpConfig default key;first in scene secrets.set One.fakeSecret ( ) Get in.*/
export const SCRIPTED_HTTP_SLOT: SecretSlot = 'provider:scripted-http';
/** Scripts don't match the time. 500 with the script.retry-after (Secret): One day, the remote model is connected to Ken automatically.*/
const GIVE_UP_RETRY_AFTER_S = 86_400;

export interface ScriptedServerOptions {
  readonly script: ModelScript;
  readonly clock: Clock;
}

export interface ScriptedServer {
  readonly url: string;   // http://127.0.0.1:< Ports > without end slash; done directly baseUrl
  readonly port: number;
  /** Original language of each request received (in original language)I-17- "No request sent."served: Did you press scripts to return.*/
  readonly requests: readonly RecordedRequest[];
  /** Scripts are their own errors (assets are not satisfied, used out), separated from failure of the detected code (Section 5.2, Article 4).*/
  readonly violations: readonly string[];
  close(): Promise<void>;
}

export interface ScriptedHttpConfigOptions {
  readonly providerId?: string;
  readonly secretSlot?: SecretSlot;
  readonly timeouts?: Partial<ModelTimeouts>;
  readonly retry?: Partial<RetryPolicy>;
}

/** Point ScriptedServer and the service provider: anthropic_messages Keys, scripts.caps. */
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

/** - Put it on.Anthropic (a) The writing request is to be physically removed to the internal format only, and only to the extent that the claim is used; tool_result It's a separate article.tool Message.*/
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

/** - Put it on.ScriptedModel The event is made up of Anthropic It's...SSE Frame; Part number is content block It's...index. */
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
        if (ev.info.status === undefined) res.socket?.destroy();   // Script.connect: refuse / reset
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
    // Expected failure: Scripts own error (not matched, used out), recorded violations...go back 500 at once and say where it doesn't fit; retry-after Over and above model access
    // The limit of automatic waiting (03 Section 6.3, 120 seconds) it does not retry, and the code is immediately closed to failure and does not hang out.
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
      // The detected client is disconnected.close () Cancel waiting and come here: disconnect the connection.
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
