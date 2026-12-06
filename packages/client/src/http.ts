// Once.HTTP Round trip, spell-up, read response (08 Section 2,71.110). Timeout only.ClientClock (CR-08;Web error only received fetch Throw it.TypeError (CR-05).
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

/** Section 7.1, 10: Marked holdMs The hang-up type requests plus five seconds, the rest of 10 seconds.*/
export function timeoutOf(route: RouteSpec): number {
  return route.holdMs === undefined ? REQUEST_TIMEOUT_MS : route.holdMs + HOLD_MARGIN_MS;
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** The name in the path template is from params taking;the remainingfields GET The time-in-time query string (the array is written in several names), POST, PUT, PATCH Timewise JSON Requestor, DELETE No request.
 * Open route without route Authorization Not to send the token to a place that doesn't need it. The shape of the parameter is not the fault of the caller.*/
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

/** One round trip, and the response is finished. Time out.ClientClock I can't even get it. I'll give it to you.network_error No, don't throw.*/
export async function exchange<B>(ctx: HttpContext, prepared: Prepared, timeoutMs: number, read: (response: Response) => Promise<B>): Promise<Outcome<B>> {
  const controller = new AbortController();
  const timer = ctx.clock.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await ctx.fetch(prepared.url, { ...prepared.init, signal: controller.signal });
    const body = await read(response);
    return { ok: true, exchange: { status: response.status, headers: response.headers, body } };
  } catch (error) {
    // Expected failure: suspended by our timeout, or fetch, the connection was wrong when reading the response.TypeError The rest of you throw it back.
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

/** 2xx Press schema Hand over after validation (%1)CR-03); not 2xx Throw 2.3 ApiError;formatting incorrectly bad_response. */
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

/** Retry-After Read in seconds (08 Section 2.2); press 1 second without date or date.*/
export function retryAfterMs(headers: Headers): number {
  const value = headers.get('retry-after');
  return value !== null && /^[0-9]+$/.test(value) ? Number(value) * 1000 : DEFAULT_RETRY_AFTER_MS;
}

const RETRY_DELAYS_MS: readonly number[] = [200, 600, 1500];

/** Yes.data The orders are checked in its form.data;no one data Remove it.*/
function withData(result: CommandResult, data: Schema<unknown> | undefined, status: number): CommandResult {
  const { data: value, ...rest } = result;
  if (data === undefined) return rest;
  const checked = data.check(value, 'data');
  if (!checked.ok) throw badResponse(status, `回应的 data 不合 ${data.name} 的格式（${where(checked.issues)}）`);
  return { ...rest, data: checked.value };
}

/** Command (08 Section 10): Network error, timeout, 503 pressed 200 600 1500 ms, retrying up to 3 times, each with the same key; 409 command_in_progress Press Retry-After I'm not going to be able to get rid of it.
 * Timeout after this route has passed since the first dispatch is no longer available (tentative, 08 does not have a ceiling); other 4xx (a) Not to try again; replayed: true It's a common response.*/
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
