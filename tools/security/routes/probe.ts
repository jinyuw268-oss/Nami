// Original request probe for the interface (1-13, ST-1.1, ST-1.10 (a) the half of the original request; SR-01,02,06).Use node:http Just send it because it's a fake.Host
// (fetch No change.Host).Just the ones. 127.0.0.1 On-site service.(dev-service) Without any other place, no legal request for modification:
// Only "no source" forms are submitted with a legitimate token, which is denied before the school exam or before the verification office.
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
  // The response is not.JSON Object (e.g. static page): No error code.
  if (!parsed.ok) return undefined;
  const error = parsed.doc.value['error'];
  const code = isRecord(error) ? error['code'] : undefined;
  return typeof code === 'string' ? code : undefined;
}

async function send(label: string, req: RawRequest): Promise<Reply> {
  const response = await request(req);
  return { label, status: response.status, code: codeOf(response.text), headers: response.headers };
}

/** The path to which proof is required.public# I'm not sure I'm gonna be able to do this #*/
export function protectedRoutes(): readonly RouteSpec[] {
  return ROUTES.filter((spec) => spec.permission !== 'public');
}

/** The parameters in the path template are replaced by a simple word that matches the route.*/
export function concretePath(spec: RouteSpec): string {
  return urlPathOf(spec).replace(/\{[^}]+\}/g, 'x');
}

/** 1-13: No proof for each private route; the label is the route name.*/
export async function probeNoCredentials(port: number): Promise<Reply[]> {
  const replies: Reply[] = [];
  for (const spec of protectedRoutes()) replies.push(await send(spec.name, { port, method: spec.method, path: concretePath(spec) }));
  return replies;
}

/** ST-1.1"The second: Forgery Host It's a fake.Origin No proof. Take a search, order a representative, then push the stream.*/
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

/** ST-1.10 The half of the original request: cross-site requests with valid desktop tokens, pre-checks, forms submitted; cross-domain and cross-domain check for each response Cookie. */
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

/** Use login for desktop session tokens (in %2)POST /api/v1/session). */
export async function exchangeLoginCode(port: number, loginCode: string): Promise<string> {
  const body = JSON.stringify({ loginCode });
  const response = await request({ port, method: 'POST', path: '/api/v1/session', headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }, body });
  if (response.status !== 200) throw new Error(`换会话失败：${response.status} ${scrub(response.text.slice(0, 200))}`);
  const parsed = parseJsonObject('换会话的回应', response.text);
  const token = parsed.ok ? parsed.doc.value['token'] : undefined;
  if (typeof token !== 'string') throw new Error('换会话的回应里没有 token');
  return token;
}
