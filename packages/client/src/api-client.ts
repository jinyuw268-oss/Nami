// ApiClient（08 第 10 节）：本机接口的唯一客户端，只依赖 protocol，Node 和浏览器里都能跑。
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
      // 浏览器里 fetch 脱离 window 调用会报错，所以包一层。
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

  /** 取快照，从它的序号开流（auto 传输）；要重新引导时由 BootstrapConnection 重取快照、换一条流。 */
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

  /** transport 缺省是 auto（08 第 8.5 节）；ws 要等 H-13 的结论和 ws 依赖，要了是调用方的缺陷。 */
  // TODO(P1-23-6) 每个页面各开一条流：同一个浏览器开到第 6 个页面会占满它对同一主机的 6 个连接（V-07-12）；同源页面经 BroadcastChannel 共用一条（07b 第 11.3 节）。
  openStream(opts: OpenStreamOptions): StreamHandle {
    const transport = opts.transport ?? 'auto';
    if (transport === 'ws') throw new Error('ws 传输要等 H-13 的结论和 ws 依赖（08 第 8.6 节），client 里还没有它');
    return new StreamConnection(this.#streams, opts.after, transport);
  }

  async #offeredTransports(): Promise<readonly StreamTransport[]> {
    try {
      return (await this.query('service.info', {})).transports;
    } catch (error) {
      // 预期失败：service.info 取不到（ApiError）就按默认顺序试；连接本身的问题由推送流报出。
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

  /** 查询不重试：GET 由界面按需要再取。 */
  query<N extends QueryName>(name: N, params: QueryMap[N]['params']): Promise<QueryMap[N]['result']> {
    // QUERY_SHAPES[name] 的类型 TypeScript 推不到与 N 对应的那一项，QueryMap 本来就是由它推出的，这里只是把两者对上。
    const schema = QUERY_SHAPES[name].result as Schema<QueryMap[N]['result']>;
    return this.#once(routeOf(name), params, schema);
  }

  /** 第一次发送前定下命令编号，重试都用它（08 第 7.2 节第 1 条）。 */
  command<N extends CommandName>(name: N, params: CommandMap[N]['params'], opts: { commandId?: CommandId } = {}): Promise<CommandResult<CommandMap[N]['result']>> {
    const data: Schema<unknown> | undefined = COMMAND_SHAPES[name].result;
    const sent = sendCommand(this.#http, routeOf(name), params, opts.commandId ?? this.#newCommandId(), data);
    // data 已按 COMMAND_SHAPES[name] 查过，CommandMap 由它推出；TypeScript 推不到两者对应，这里只是把类型对上。
    return sent as Promise<CommandResult<CommandMap[N]['result']>>;
  }

  /** 08 第 6.8 节：自己的幂等键、X-File-Name、原始字节，120 秒。交回的引用交给 task.create 等三条命令。 */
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
