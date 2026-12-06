// ApiClient (08 Section 10): sole client of the interface, relying only on protocol, Node And you can run in the browser.
import {
  API_PREFIX, blobRef, COMMAND_SHAPES, DEFAULT_STREAM_TRANSPORTS, makeId, object, pairingRedeemResponse, QUERY_SHAPES, routeByName, sessionExchangeResponse, string,
  type CommandId, type CommandMap, type CommandName, type CommandResult, type QueryMap, type QueryName, type RouteSpec, type Schema,
  type Snapshot, type StreamTransport, type UserAttachmentInput, type Whoami,
} from '@product/protocol';
import { BootstrapConnection } from './bootstrap.js';
import { ApiError, errorFromResponse } from './errors.js';
import { decode, exchange, prepare, readText, REQUEST_TIMEOUT_MS, sendCommand, timeoutOf, type HttpContext } from './http.js';
import { StreamConnection, type StreamDeps } from './stream.js';
import type { ApiClient, ApiClientOptions, BootstrapStream, OpenStreamOptions, StreamHandle } from './types.js';

const UPLOAD_TIMEOUT_MS = 120_000;
const uploadResponse = object({
  attachment: object({ blob: blobRef, name: string({ minLength: 1 }) }),
});

function routeOf(name: string): RouteSpec {
  const route = routeByName(name);
  if (route === undefined) throw new Error(`路由表里没有 ${name}`);
  return route;
}

class Client implements ApiClient {
  readonly #http: HttpContext;
  readonly #newCommandId: () => CommandId;
  readonly #streams: StreamDeps;

  constructor(options: ApiClientOptions) {
    const { clock, random, newCommandId } = options;
    const fetchImpl = options.fetch;
    this.#http = {
      baseUrl: options.baseUrl ?? '',
      // In the browser fetch Exit window Call is wrong, so you're gonna have to cover one floor.
      fetch: fetchImpl === undefined ? (url, init) => fetch(url, init) : (url, init) => fetchImpl(url, init),
      clock,
      credentials: options.credentials,
    };
    if (newCommandId !== undefined) this.#newCommandId = newCommandId;
    else if (random !== undefined) this.#newCommandId = () => makeId('cmd', clock.now(), random);
    else throw new Error('ApiClient 要 newCommandId 或 random：自己生成命令编号要随机数（暂定，08 第 10 节没给随机源）');
    this.#streams = {
      http: this.#http,
      random,
      setLive: async (streamId, channels) => {
        await this.command('stream.live', { streamId, channels });
      },
      auto: { transports: () => this.#offeredTransports(), memory: {} },
    };
  }

  /** Get a snapshot, flow from its serial number (auto Transfer;to redirect by BootstrapConnection Retake the snapshot and change the stream.*/
  async bootstrap(): Promise<{ snapshot: Snapshot; stream: BootstrapStream }> {
    const snapshot = await this.query('snapshot.get', {});
    const stream = new BootstrapConnection({
      clock: this.#http.clock,
      random: this.#streams.random,
      fetchSnapshot: () => this.query('snapshot.get', {}),
      open: (after) => this.openStream({ after }),
    }, snapshot);
    return { snapshot, stream };
  }

  /** transport The default is auto (08 Section 8.5); ws Wait.H-13 Conclusions and recommendations ws Dependence, if it's the fault of the caller.*/
  // TODO (P1-23-6) Each page has a stream: the same browser opens to the sixth page and fills the six connections to the same host (V-07-12;same page by BroadcastChannel Common article (Presentation)07b Section 11.3.
  openStream(opts: OpenStreamOptions): StreamHandle {
    const transport = opts.transport ?? 'auto';
    if (transport === 'ws') throw new Error('ws 传输要等 H-13 的结论和 ws 依赖（08 第 8.6 节），client 里还没有它');
    return new StreamConnection(this.#streams, opts.after, transport);
  }

  async #offeredTransports(): Promise<readonly StreamTransport[]> {
    try {
      return (await this.query('service.info', {})).transports;
    } catch (error) {
      // Expected failure: service.info Not available (ApiError) Try in the default order; the problem of connection itself is reported by the dispatch.
      if (!(error instanceof ApiError)) throw error;
      return DEFAULT_STREAM_TRANSPORTS;
    }
  }

  async login(loginCode: string): Promise<void> {
    const session = await this.#once(routeOf('session.exchange'), { loginCode }, sessionExchangeResponse);
    this.#http.credentials.set(session.token);
  }

  async pair(code: string, deviceName: string): Promise<{ computerName: string }> {
    const paired = await this.#once(routeOf('pairing.redeem'), { code, deviceName }, pairingRedeemResponse);
    this.#http.credentials.set(paired.token);
    return { computerName: paired.computerName };
  }

  whoami(): Promise<Whoami> {
    return this.query('whoami', {});
  }

  /** Query not retry: GET Retaken by interface as required.*/
  query<N extends QueryName>(name: N, params: QueryMap[N]['params']): Promise<QueryMap[N]['result']> {
    // QUERY_SHAPES[name Type TypeScript♪ Can't push with ♪N The one that corresponds to it, QueryMap It was originally introduced. It's just a pair of two.
    const schema = QUERY_SHAPES[name].result as Schema<QueryMap[N]['result']>;
    return this.#once(routeOf(name), params, schema);
  }

  /** Order numbering is given before first dispatch, and it is used for re-trying (Section 7.2, Article 1).*/
  command<N extends CommandName>(name: N, params: CommandMap[N]['params'], opts: { commandId?: CommandId } = {}): Promise<CommandResult<CommandMap[N]['result']>> {
    const data: Schema<unknown> | undefined = COMMAND_SHAPES[name].result;
    const sent = sendCommand(this.#http, routeOf(name), params, opts.commandId ?? this.#newCommandId(), data);
    // data Pressed COMMAND_SHAPES[name I've checked.CommandMap It's coming out; TypeScript It's not a match. It's just a type.
    return sent as Promise<CommandResult<CommandMap[N]['result']>>;
  }

  /** Section 6.8: your own key, etc.X-File-Name, original bytes, 120 seconds. Give them back the quote.task.create Wait for three orders.*/
  async uploadAttachment(bytes: Uint8Array, name: string): Promise<UserAttachmentInput> {
    const token = this.#http.credentials.get();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/octet-stream',
      'Idempotency-Key': this.#newCommandId(),
      'X-File-Name': encodeURIComponent(name),
    };
    if (token !== null) headers['Authorization'] = `Bearer ${token}`;
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    const prepared = {
      url: `${this.#http.baseUrl}${API_PREFIX}/attachments`,
      init: { method: 'POST', headers, body: new Blob([copy]) },
    };
    const outcome = await exchange(this.#http, prepared, UPLOAD_TIMEOUT_MS, readText);
    if (!outcome.ok) throw outcome.error;
    const { status, headers: got, body } = outcome.exchange;
    if (status < 200 || status > 299) throw errorFromResponse(status, body, got);
    return decode(outcome.exchange, uploadResponse).attachment;
  }

  async fetchBytes(path: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    if (!path.startsWith(`${API_PREFIX}/`)) throw new Error(`fetchBytes 只取 ${API_PREFIX}/ 下的路径，免得把令牌带到别处：${path}`);
    const token = this.#http.credentials.get();
    const headers: Record<string, string> = token === null ? {} : { Authorization: `Bearer ${token}` };
    const prepared = { url: `${this.#http.baseUrl}${path}`, init: { method: 'GET', headers } };
    const outcome = await exchange(this.#http, prepared, REQUEST_TIMEOUT_MS, async (response) => new Uint8Array(await response.arrayBuffer()));
    if (!outcome.ok) throw outcome.error;
    const { status, headers: got, body } = outcome.exchange;
    if (status < 200 || status > 299) throw errorFromResponse(status, new TextDecoder().decode(body), got);
    return { bytes: body, contentType: got.get('content-type') ?? 'application/octet-stream' };
  }

  async #once<T>(route: RouteSpec, params: object, schema: Schema<T>): Promise<T> {
    const outcome = await exchange(this.#http, prepare(this.#http, route, params), timeoutOf(route), readText);
    if (!outcome.ok) throw outcome.error;
    return decode(outcome.exchange, schema);
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  return new Client(options);
}
