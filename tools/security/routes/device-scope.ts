// ST-1.1 的第三种：设备会话调只限桌面的路由，全部 403。阶段 1 没有配对，造不出真的设备令牌，所以在进程内做：
// 用 gateway 的真分发器（Dispatcher、DesktopAuth、限流、幂等表都是真的），宿主换成一个“被调到就记下来”的桩，
// 设备令牌的核对表直接登记一台设备（不经配对）。不在本机服务里加任何造凭据的入口。
// 带真令牌从外面打的那一遍是 ST-7.2 的第二组（阶段 7）。
// 构造方式照 packages/plugins/gateway/test/fake-host.ts 的 dispatchHarness，只用 gateway、testkit 已导出的东西。
import type { AuthFailure, ConnContext, GatewayHost, Principal } from '@product/contracts';
import { DesktopAuth, Dispatcher, IdempotencyTable, loopbackHosts, newToken, RateLimiter, tokenDigest, type ApiRequest, type GatewayRecorder, type SecureRandom } from '@product/gateway';
import { ROUTES, urlPathOf, type RouteSpec } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import type { Reply } from '../../accept/judge/routes.js';

const PORT = 4100;
const DEVICE_ID = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';
const COMMAND_KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
const LOOPBACK: ConnContext = { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: `127.0.0.1:${PORT}` };

/** 只限桌面的路由（路由表里权限是 desktop 的，含推送流以外的全部）。 */
export function desktopOnlyRoutes(): readonly RouteSpec[] {
  return ROUTES.filter((spec) => spec.permission === 'desktop');
}

/** 宿主桩：分发器该在权限检查处就拒绝，不该走到宿主；走到了就记下来。 */
class RecordingHost implements GatewayHost {
  readonly reached: string[] = [];

  async query(name: string): Promise<never> {
    this.reached.push(name);
    throw new Error(`设备会话的请求不该走到宿主：${name}`);
  }

  async command(name: string): Promise<never> {
    this.reached.push(name);
    throw new Error(`设备会话的请求不该走到宿主：${name}`);
  }

  head(): number {
    return 0;
  }

  subscribe(): () => void {
    return () => undefined;
  }

  components(): ReturnType<GatewayHost['components']> {
    return { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } };
  }
}

const noRecord: GatewayRecorder = { record: () => undefined };

function request(spec: RouteSpec, token: string): ApiRequest {
  const path = urlPathOf(spec).replace(/\{[^}]+\}/g, 'x');
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, ...(spec.method === 'GET' ? {} : { 'idempotency-key': COMMAND_KEY, 'content-type': 'application/json' }) };
  return spec.method === 'GET' ? { method: spec.method, url: path, headers, conn: LOOPBACK } : { method: spec.method, url: path, headers, conn: LOOPBACK, body: new TextEncoder().encode('{}') };
}

function errorOf(body: unknown): Record<string, unknown> | undefined {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const error = (body as Record<string, unknown>)['error'];
  return error !== null && typeof error === 'object' && !Array.isArray(error) ? error as Record<string, unknown> : undefined;
}

function codeOf(body: unknown): string | undefined {
  const code = errorOf(body)?.['code'];
  return typeof code === 'string' ? code : undefined;
}

function detailOf(body: unknown, key: string): string {
  const details = errorOf(body)?.['details'];
  if (details === null || typeof details !== 'object' || Array.isArray(details)) return '';
  const value = (details as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

export interface DeviceScopeRun {
  readonly replies: Reply[];
  readonly reached: readonly string[];
  readonly fullAccess: { readonly status: number; readonly code: string; readonly reason: string; readonly field: string };
}

/** 造一个设备会话，对每条只限桌面的路由各发一个请求，再发一条对照（whoami，设备也能用）。 */
export async function probeDeviceScope(): Promise<DeviceScopeRun> {
  const clock = new FakeClock();
  let next = 0;
  const random: SecureRandom = { bytes: (length) => new Uint8Array(length).fill((next += 1) % 256) };
  const token = newToken('dvt', random);
  const device: Principal = { kind: 'device', deviceId: DEVICE_ID, scope: 'device' };
  const devices = { verify: (digest: string): Principal | AuthFailure => (digest === tokenDigest(token) ? device : { fail: 'invalid' }) };
  const host = new RecordingHost();
  const auth = new DesktopAuth({ clock, random, ids: new SeededIds({ seed: 3, clock }), record: noRecord, devices });
  let errors = 0;
  const dispatcher = new Dispatcher({
    clock, auth, host, limiter: new RateLimiter(), idempotency: new IdempotencyTable(clock),
    hosts: () => loopbackHosts(PORT), errorId: () => `err-${(errors += 1)}`,
  });
  const replies: Reply[] = [];
  const ask = async (label: string, spec: RouteSpec): Promise<void> => {
    const outcome = await dispatcher.handle(request(spec, token));
    if (outcome.kind !== 'response') throw new Error(`${label} 应是普通响应，实际是 ${outcome.kind}`);
    replies.push({ label, status: outcome.response.status, code: codeOf(outcome.response.body), headers: {} });
  };
  for (const spec of desktopOnlyRoutes()) await ask(`device:${spec.name}`, spec);
  const setMode = ROUTES.find((spec) => spec.name === 'policy.setMode');
  if (setMode === undefined) throw new Error('路由表里没有 policy.setMode');
  const full = await dispatcher.handle({ ...request(setMode, token), body: new TextEncoder().encode('{"mode":"full_access"}') });
  if (full.kind !== 'response') throw new Error(`切到完全放开应是普通响应，实际是 ${full.kind}`);
  replies.push({ label: 'device:policy.setMode:full_access', status: full.response.status, code: codeOf(full.response.body), headers: {} });
  const whoami = ROUTES.find((spec) => spec.name === 'whoami');
  if (whoami === undefined) throw new Error('路由表里没有 whoami');
  await ask('control:whoami', whoami);
  return {
    replies, reached: host.reached,
    fullAccess: { status: full.response.status, code: codeOf(full.response.body) ?? '', reason: detailOf(full.response.body, 'reason'), field: detailOf(full.response.body, 'field') },
  };
}
