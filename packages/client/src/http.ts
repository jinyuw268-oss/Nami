// 一次 HTTP 往返、拼请求、读回应（08 第 2、7.1、10 节）。超时只经 ClientClock（CR-08）；网络错误只收 fetch 抛的 TypeError（CR-05）。
import {
  buildPath, commandResult, parseJson, pathParamNames, urlPathOf, type CommandId, type CommandResult, type RouteSpec, type Schema,
} from '@product/protocol';
import { badResponse, errorFromResponse, networkError, type ApiError } from './errors.js';
import type { ClientClock, CredentialStore } from './types.js';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface HttpContext {
  readonly baseUrl: string;
  readonly fetch: FetchLike;
  readonly clock: ClientClock;
  readonly credentials: CredentialStore;
}

export interface Prepared { readonly url: string; readonly init: RequestInit }
export interface Exchange<B> { readonly status: number; readonly headers: Headers; readonly body: B }
export type Outcome<B> = { readonly ok: true; readonly exchange: Exchange<B> } | { readonly ok: false; readonly error: ApiError };

export const REQUEST_TIMEOUT_MS = 10_000;
const HOLD_MARGIN_MS = 5_000;

/** 08 第 7.1、10 节：标了 holdMs 的挂起类请求按它加 5 秒，其余 10 秒。 */
export function timeoutOf(route: RouteSpec): number {
  return route.holdMs === undefined ? REQUEST_TIMEOUT_MS : route.holdMs + HOLD_MARGIN_MS;
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** 路径模板里的名字从 params 取；其余字段 GET 时进查询串（数组写成同名的几项），POST、PUT、PATCH 时进 JSON 请求体，DELETE 不带请求体。
 *  公开路由不带 Authorization，不把令牌送给不需要它的地方。参数的形状不对是调用方的缺陷，抛错。 */
export function prepare(ctx: HttpContext, route: RouteSpec, params: object, extraHeaders: Readonly<Record<string, string>> = {}): Prepared {
  const template = urlPathOf(route);
  const names = new Set(pathParamNames(template));
  const inPath: Record<string, string> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!names.has(key)) rest[key] = value;
    else if (typeof value === 'string') inPath[key] = value;
    else throw new Error(`路径参数 ${key} 要是字符串：${route.name}`);
  }
  const headers: Record<string, string> = { Accept: 'application/json', ...extraHeaders };
  const token = route.permission === 'public' ? null : ctx.credentials.get();
  if (token !== null) headers['Authorization'] = `Bearer ${token}`;
  let path = buildPath(template, inPath);
  let body: string | undefined;
  if (route.method === 'GET') {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(rest)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (!isPrimitive(item)) throw new Error(`查询参数 ${key} 只能是字符串、数或布尔值：${route.name}`);
        query.append(key, String(item));
      }
    }
    const search = query.toString();
    if (search !== '') path += `?${search}`;
  } else if (route.method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(rest);
  } else if (Object.keys(rest).length > 0) {
    throw new Error(`DELETE 不带请求体：${route.name}`);
  }
  const init: RequestInit = body === undefined ? { method: route.method, headers } : { method: route.method, headers, body };
  return { url: `${ctx.baseUrl}${path}`, init };
}

/** 一次往返，读完回应体才算完。超时（经 ClientClock 中止）、连不上、中途断线都给 network_error，不抛。 */
export async function exchange<B>(ctx: HttpContext, prepared: Prepared, timeoutMs: number, read: (response: Response) => Promise<B>): Promise<Outcome<B>> {
  const controller = new AbortController();
  const timer = ctx.clock.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await ctx.fetch(prepared.url, { ...prepared.init, signal: controller.signal });
    const body = await read(response);
    return { ok: true, exchange: { status: response.status, headers: response.headers, body } };
  } catch (error) {
    // 预期失败：被我们按超时中止，或 fetch、读回应体时连接出错（规范里是 TypeError）。其余重新抛出。
    if (controller.signal.aborted) return { ok: false, error: networkError('timeout') };
    if (error instanceof TypeError) return { ok: false, error: networkError('fetch_failed') };
    throw error;
  } finally {
    ctx.clock.clearTimeout(timer);
  }
}

export function readText(response: Response): Promise<string> {
  return response.text();
}

function where(issues: readonly { path: string }[]): string {
  return issues.map((issue) => (issue.path === '' ? '根' : issue.path)).join('、');
}

/** 2xx 按 schema 校验后交出（CR-03）；不是 2xx 抛照 2.3 的 ApiError；格式不对抛 bad_response。 */
export function decode<T>(exchanged: Exchange<string>, schema: Schema<T>): T {
  if (exchanged.status < 200 || exchanged.status > 299) throw errorFromResponse(exchanged.status, exchanged.body, exchanged.headers);
  const parsed = parseJson(exchanged.body, schema);
  if (!parsed.ok) throw badResponse(exchanged.status, `回应不合 ${schema.name} 的格式（${where(parsed.issues)}）`);
  return parsed.value;
}

export function sleep(clock: ClientClock, ms: number): Promise<void> {
  return new Promise((resolve) => {
    clock.setTimeout(resolve, ms);
  });
}

const DEFAULT_RETRY_AFTER_MS = 1000;

/** Retry-After 按秒数读（08 第 2.2 节）；没有或写成日期就按 1 秒。 */
export function retryAfterMs(headers: Headers): number {
  const value = headers.get('retry-after');
  return value !== null && /^[0-9]+$/.test(value) ? Number(value) * 1000 : DEFAULT_RETRY_AFTER_MS;
}

const RETRY_DELAYS_MS: readonly number[] = [200, 600, 1500];

/** 有 data 的命令按它的格式查 data；没有的把 data 去掉（响应可以加字段，客户端不认）。 */
function withData(result: CommandResult, data: Schema<unknown> | undefined, status: number): CommandResult {
  const { data: value, ...rest } = result;
  if (data === undefined) return rest;
  const checked = data.check(value, 'data');
  if (!checked.ok) throw badResponse(status, `回应的 data 不合 ${data.name} 的格式（${where(checked.issues)}）`);
  return { ...rest, data: checked.value };
}

/** 命令（08 第 10 节）：网络错误、超时、503 按 200、600、1500 毫秒重试，最多 3 次，每次同一个键；409 command_in_progress 按 Retry-After 再发，
 *  从第一次发送起过了这条路由的超时就不再等（暂定，08 没给上限）；其他 4xx 不重试；replayed: true 是普通的成功回应。 */
export async function sendCommand(ctx: HttpContext, route: RouteSpec, params: object, commandId: CommandId, data: Schema<unknown> | undefined): Promise<CommandResult> {
  const prepared = prepare(ctx, route, params, { 'Idempotency-Key': commandId });
  const timeoutMs = timeoutOf(route);
  let expired = false;
  const deadline = ctx.clock.setTimeout(() => {
    expired = true;
  }, timeoutMs);
  try {
    let retries = 0;
    for (;;) {
      const outcome = await exchange(ctx, prepared, timeoutMs, readText);
      let failure: ApiError;
      if (!outcome.ok) {
        failure = outcome.error;
      } else {
        const { status, headers, body } = outcome.exchange;
        if (status >= 200 && status <= 299) return withData(decode(outcome.exchange, commandResult), data, status);
        failure = errorFromResponse(status, body, headers);
        if (failure.code === 'command_in_progress' && !expired) {
          await sleep(ctx.clock, retryAfterMs(headers));
          continue;
        }
        if (status !== 503) throw failure;
      }
      const delay = RETRY_DELAYS_MS[retries];
      if (delay === undefined) throw failure;
      retries += 1;
      await sleep(ctx.clock, delay);
    }
  } finally {
    ctx.clock.clearTimeout(deadline);
  }
}
