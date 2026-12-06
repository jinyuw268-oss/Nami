// Let's go.HTTP and the transmission of the `supplier' (03 Section 4.1, 4.2, 6.2, 9.4)runCall; this is only for requests, bytes, to the decryptor.
// Keys Only secrets.use, and send only to the configured address (or the requested address)http://Neither the request nor the response head will write the log.
import type { BlobStore, HeaderMap, ModelProvider, ProviderErrorInfo, ProviderStreamEvent, ResolvedImages, SecretStore } from '@product/contracts';
import type { CompatFlags, ProviderConfig } from '@product/protocol';
import { applyErrorRules, imagesOf, parseObject, stripForeignReplay, toSseEvent, type ErrorRule } from './adapters/common.js';
import type { Transport } from './call.js';
import type { HttpTransport } from './gateway.js';
import { SseReader } from './sse.js';

export const MAX_CALL_BYTES = 32 * 1024 * 1024;   // 6.2 Byte upper limit (10)SR-13)

export interface HttpTransportDeps {
  readonly secrets: Pick<SecretStore, 'use'>;
  readonly blobs: Pick<BlobStore, 'open'>;
  /** The service provider's directory entry errorRules (8.1); custom interface not available.*/
  readonly errorRules?: (cfg: ProviderConfig) => readonly ErrorRule[];
  readonly maxCallBytes?: number;
  /** You can use the whole thing.fetch;real interface tests recorded raw streams.*/
  readonly fetch?: typeof fetch;
}

const AUTH_HEADERS = ['authorization', 'x-api-key', 'cookie'];

function authHeaderName(flag: CompatFlags['authHeader']): string {
  return flag === 'bearer' ? 'authorization' : flag === 'x-api-key' ? 'x-api-key' : flag.custom.toLowerCase();
}

function headersOf(res: Response): HeaderMap {
  const out: HeaderMap = {};
  res.headers.forEach((value, key) => { out[key] = value; });
  return out;
}

type Read = { ok: true; text: string } | { ok: false };

async function readCapped(res: Response, cap: number): Promise<Read> {
  const reader = res.body?.getReader();
  if (reader === undefined) return { ok: true, text: '' };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  return { ok: true, text: Buffer.concat(chunks).toString('utf8') };
}

async function base64Of(blobs: Pick<BlobStore, 'open'>, ref: Parameters<BlobStore['open']>[0]): Promise<string | undefined> {
  const opened = await blobs.open(ref);
  if ('purged' in opened) return undefined;
  const chunks: Uint8Array[] = [];
  for await (const c of opened) chunks.push(c);
  return Buffer.concat(chunks).toString('base64');
}

type ProviderEventError = Extract<ProviderStreamEvent, { t: 'error' }>;
const tooBig = (): ProviderEventError => ({ t: 'error', info: { kind: 'protocol', message: '返回内容超过 32 MB' } });
const fail = (info: ProviderErrorInfo): ProviderEventError => ({ t: 'error', info });

export function createHttpTransport(deps: HttpTransportDeps): HttpTransport {
  const cap = deps.maxCallBytes ?? MAX_CALL_BYTES;
  return (provider: ModelProvider, cfg: ProviderConfig): Transport => async function* (req, target, ctx) {
    const rules = deps.errorRules?.(cfg) ?? [];
    const classify = (status: number, headers: HeaderMap, body: string): ProviderEventError => {
      const info = provider.classifyError?.(status, headers, body) ?? { kind: 'http', status, message: `服务返回 HTTP ${status}` };
      return fail(applyErrorRules(info, rules));
    };
    const own = stripForeignReplay(req, target, provider.wireFormat);
    const images: ResolvedImages = {};
    for (const ref of imagesOf(own)) {
      const data = await base64Of(deps.blobs, ref);
      if (data !== undefined) images[ref.hash] = { mime: ref.mime, base64: data };
    }
    // TODO (P1-22-1): compat.recordRaw Open without original requests and original flows (03 Section 5.3 Article 8 WireManifest.raw)
    const built = provider.buildRequest?.(own, target, images);
    if (built === undefined || provider.createParser === undefined) {
      yield fail({ kind: 'config_incomplete', message: `写法 ${provider.wireFormat} 没有实现 HTTP 请求` });
      return;
    }
    if ('error' in built) {
      yield fail(built.error);
      return;
    }
    const url = new URL(target.baseUrl.replace(/\/+$/, '') + built.path);
    const auth = authHeaderName(target.compat.authHeader);
    const blocked = [...AUTH_HEADERS, auth];
    const headers: HeaderMap = {};
    for (const [k, v] of [...Object.entries(target.compat.extraHeaders), ...Object.entries(built.headers)]) {
      if (!blocked.includes(k.toLowerCase())) headers[k.toLowerCase()] = v;   // Neither adaptor nor extra request header can be over-stretched.
    }
    const send = (key?: string): Promise<Response> => (deps.fetch ?? fetch)(url, {
      method: built.method, redirect: 'manual', signal: ctx.signal,
      headers: key === undefined ? headers : { ...headers, [auth]: target.compat.authHeader === 'bearer' ? `Bearer ${key}` : key },
      ...(built.body === undefined ? {} : { body: built.body }),
    });
    let res: Response;
    if (cfg.auth.scheme === 'api_key') {
      const used = await deps.secrets.use(cfg.auth.secretSlot, (key) => send(key));
      if ('missing' in used) {
        yield fail({ kind: 'missing_credentials', message: '未配置密钥' });
        return;
      }
      res = used;
    } else res = await send();

    const resHeaders = headersOf(res);
    if (res.status < 200 || res.status >= 300) {
      const body = await readCapped(res, cap);
      yield body.ok ? classify(res.status, resHeaders, body.text) : tooBig();
      return;
    }
    if (!(resHeaders['content-type'] ?? '').toLowerCase().includes('text/event-stream')) {
      const body = await readCapped(res, cap);
      if (!body.ok) yield tooBig();
      else if (parseObject(body.text)?.['error'] !== undefined) yield classify(res.status, resHeaders, body.text);
      else yield fail({ kind: 'protocol', message: '该服务没有按流式返回' });
      return;
    }
    yield { t: 'meta' };   // Copy that.2xx Headers of response: connections are timed out (6.2)
    yield* stream(res, provider.createParser(), cap);
  };
}

async function* stream(res: Response, parser: ReturnType<NonNullable<ModelProvider['createParser']>>, cap: number): AsyncGenerator<ProviderStreamEvent> {
  const reader = res.body?.getReader();
  if (reader === undefined) {
    yield* parser.end();
    return;
  }
  const sse = new SseReader();
  let total = 0;
  let open = true;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        open = false;
        break;
      }
      total += value.byteLength;
      if (total > cap) {
        yield tooBig();
        return;
      }
      const pushed = sse.push(value);
      if (!pushed.ok) {
        yield fail({ kind: 'protocol', message: '单个 SSE 事件超过 8 MB' });
        return;
      }
      const events = pushed.items.flatMap((item) => parser.feed(toSseEvent(item)));
      if (events.length === 0) yield { t: 'keepalive' };   // 4.2 Article 4: Reset any byte received without response
      for (const ev of events) {
        yield ev;
        if (ev.t === 'error' || ev.t === 'finish') return;
      }
    }
    sse.end();
    yield* parser.end();
  } finally {
    if (open) await reader.cancel().catch((error: unknown) => {
      // Expected failure: Call has been cancelled, connection has been disconnected. Other errors are thrown out as usual.
      if (!(error instanceof Error && error.name === 'AbortError')) throw error;
    });
  }
}
