// ST-1.1 Third: the device is only limited to the route of the desktop, all 403. Phase 1 is not paired and no real device tokens can be created, so it is done in the process:
// Use gateway, and then the real distributioner (Dispatcher, DesktopAuth The ceiling, the schedule, is true. The host is replaced by a pillar called "Replace and Write down."
// The equipment token checklist directly registers a device (without matching). No proof entry is added to this machine service.
// The one with the real token from outside is...ST-7.2 Group II (Phase 7). 12
// Construct how to take a picture packages/plugins/gateway/test/fake-host.ts It's...dispatchHarness Only for gateway, testkit Something that has been exported.
import type { AuthFailure, ConnContext, GatewayHost, Principal } from '@product/contracts';
import { DesktopAuth, Dispatcher, IdempotencyTable, loopbackHosts, newToken, RateLimiter, tokenDigest, type ApiRequest, type GatewayRecorder, type SecureRandom } from '@product/gateway';
import { ROUTES, urlPathOf, type RouteSpec } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import type { Reply } from '../../accept/judge/routes.js';

const PORT = 4100;
const DEVICE_ID = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';
const COMMAND_KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
const LOOPBACK: ConnContext = { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: `127.0.0.1:${PORT}` };

/** The route to the desktop is restricted to the desktop.desktop- All except push-through.*/
export function desktopOnlyRoutes(): readonly RouteSpec[] {
  return ROUTES.filter((spec) => spec.permission === 'desktop');
}

/** Host: The distributor should have refused at the authority check, not come to the host; write down when you get there.*/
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

/** Make a device session, and send a request for each desktop-limited path and a comparison (see table).whoami- The equipment can work.*/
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
