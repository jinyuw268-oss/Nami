// 本机接口的原始请求探针（1-13、ST-1.1、ST-1.10 的原始请求那一半；SR-01、02、06）。用 node:http 直接发，因为要伪造 Host
// （fetch 不让改 Host）。只连 127.0.0.1 上的本机服务（dev-service），不连别处，不发任何会改东西的合法请求：
// 带合法令牌的只有“来源不对”“表单提交”两种，都在校验之前或校验处被拒。
import http from 'node:http';
import { ROUTES, urlPathOf, type RouteSpec } from '@product/protocol';
import { isRecord, parseJsonObject } from '../../check/lib/json.js';
import type { Reply } from '../../accept/judge/routes.js';
import { scrub } from '../../accept/support/scrub.js';

const EVIL_HOST = 'evil.example';
const EVIL_ORIGIN = 'http://evil.example';

interface RawRequest {
  readonly port: number;
  readonly method: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

function request(req: RawRequest): Promise<{ status: number; headers: Record<string, string>; text: string }> {
  return new Promise((resolve, reject) => {
    const outgoing = http.request({ host: '127.0.0.1', port: req.port, method: req.method, path: req.path, headers: { ...req.headers }, timeout: 15_000 }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
        resolve({ status: response.statusCode ?? 0, headers, text: Buffer.concat(chunks).toString('utf8') });
      });
    });
    outgoing.on('timeout', () => outgoing.destroy(new Error(`${req.method} ${req.path} 15 秒没有回应`)));
    outgoing.on('error', reject);
    if (req.body !== undefined) outgoing.write(req.body);
    outgoing.end();
  });
}

function codeOf(text: string): string | undefined {
  const parsed = parseJsonObject('回应体', text);
  // 回应体不是 JSON 对象（如静态页面）：没有错误码。
  if (!parsed.ok) return undefined;
  const error = parsed.doc.value['error'];
  const code = isRecord(error) ? error['code'] : undefined;
  return typeof code === 'string' ? code : undefined;
}

async function send(label: string, req: RawRequest): Promise<Reply> {
  const response = await request(req);
  return { label, status: response.status, code: codeOf(response.text), headers: response.headers };
}

/** 需要凭据的路由（路由表里权限不是 public 的）。 */
export function protectedRoutes(): readonly RouteSpec[] {
  return ROUTES.filter((spec) => spec.permission !== 'public');
}

/** 路径模板里的参数换成一个随便写的词，能匹配上路由即可。 */
export function concretePath(spec: RouteSpec): string {
  return urlPathOf(spec).replace(/\{[^}]+\}/g, 'x');
}

/** 1-13：每条非公开路由不带任何凭据；标签就是路由名。 */
export async function probeNoCredentials(port: number): Promise<Reply[]> {
  const replies: Reply[] = [];
  for (const spec of protectedRoutes()) replies.push(await send(spec.name, { port, method: spec.method, path: concretePath(spec) }));
  return replies;
}

/** ST-1.1 的第二种：伪造 Host、伪造 Origin，都不带凭据。取查询、命令各一条代表，再加推送流。 */
export async function probeForged(port: number): Promise<Reply[]> {
  const samples = ['whoami', 'snapshot.get', 'task.create', 'approval.resolve', 'stream.open'].flatMap((name) => ROUTES.filter((spec) => spec.name === name));
  const replies: Reply[] = [];
  for (const spec of samples) {
    const path = concretePath(spec);
    replies.push(await send(`host:${spec.name}`, { port, method: spec.method, path, headers: { host: `${EVIL_HOST}:${port}` } }));
    replies.push(await send(`origin:${spec.name}`, { port, method: spec.method, path, headers: { origin: EVIL_ORIGIN } }));
  }
  return replies;
}

/** ST-1.10 的原始请求那一半：带合法桌面令牌的跨站请求、预检、表单提交；每条回应都要查跨域头和 Cookie。 */
export async function probeCrossSite(port: number, token: string): Promise<Reply[]> {
  const bearer = { authorization: `Bearer ${token}` };
  const whoami = ROUTES.filter((spec) => spec.name === 'whoami');
  const message = ROUTES.filter((spec) => spec.name === 'message.send');
  const replies: Reply[] = [];
  for (const spec of whoami) {
    const path = concretePath(spec);
    replies.push(await send(`cross-origin-with-token:${spec.name}`, { port, method: 'GET', path, headers: { ...bearer, origin: EVIL_ORIGIN } }));
    replies.push(await send(`preflight:${spec.name}`, { port, method: 'OPTIONS', path, headers: { origin: EVIL_ORIGIN, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } }));
    replies.push(await send(`forged-host-with-token:${spec.name}`, { port, method: 'GET', path, headers: { ...bearer, host: `${EVIL_HOST}:${port}` } }));
  }
  for (const spec of message) {
    replies.push(await send(`form:${spec.name}`, {
      port, method: 'POST', path: concretePath(spec), body: 'body=hello',
      headers: { ...bearer, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': 'cmd_c_probe_form', 'content-length': '10' },
    }));
  }
  return replies;
}

/** 用登录码换桌面会话令牌（POST /api/v1/session）。 */
export async function exchangeLoginCode(port: number, loginCode: string): Promise<string> {
  const body = JSON.stringify({ loginCode });
  const response = await request({ port, method: 'POST', path: '/api/v1/session', headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }, body });
  if (response.status !== 200) throw new Error(`换会话失败：${response.status} ${scrub(response.text.slice(0, 200))}`);
  const parsed = parseJsonObject('换会话的回应', response.text);
  const token = parsed.ok ? parsed.doc.value['token'] : undefined;
  if (typeof token !== 'string') throw new Error('换会话的回应里没有 token');
  return token;
}
