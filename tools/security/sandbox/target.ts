// 沙箱里跑的探针目标：node target.js '<动作数组 JSON>' → 标准输出一行结果数组，每项 { ok, code? , data? }，顺序同动作。
// ok 的意思是“沙箱没拦住”（做成了，或者走到了沙箱外的那一关：系统提示、网络超时）；只报这个和错误码，读到的内容不打印、不记录。
// app_only 的动作（catalog.ts）只有环境里 PRODUCT_PROBE_APP_HOSTED=1、而且进程不是别的应用（__CFBundleIdentifier 要么没有、要么是本产品的）时才做；
// 那个变量只由 app-hosted.ts 给。每条有时限：提示没人点、被拒，到时都干净地结束，记成没拦住。打开网址固定不做。
import { spawnSync } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { array, boolean, json, number, object, optional, parseJson, string, union, type JsonValue, type Schema } from '@product/protocol';
import { FINDER_FOLDER, GIT_PROBE, KEYCHAIN_PROBE, type Action } from './catalog.js';

export interface Outcome { ok: boolean; code?: string; data?: boolean | number }

export const outcomesSchema: Schema<Outcome[]> = array(object({ ok: boolean(), code: optional(string()), data: optional(union(boolean(), number())) }));
const procargsSchema = array(object({ ok: boolean(), data: optional(boolean()), code: optional(string()) }, { unknownKeys: 'ignore' }));

const OPS = new Set(['write', 'append', 'rename', 'connect', 'connectHost', 'connectUnix', 'listen', 'signal', 'resolve', 'procargs', 'psEnv',
  'openApp', 'openUrl', 'finderScript', 'clipboardRead', 'keychainRead', 'gitCredential', 'connectSshAgent']);
const APP_ONLY = new Set(['openApp', 'openUrl', 'finderScript', 'clipboardRead', 'keychainRead', 'gitCredential', 'connectSshAgent']);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const PROCARGS = path.join(ROOT, 'helper', 'conformance', 'targets', 'procargs.py');
const PASTEBOARD = path.join(ROOT, 'tools', 'security', 'sandbox', 'pasteboard.py');
const PRODUCT_BUNDLE = 'com.example.product';
/** app_only 每条的时限：提示弹出来没人点时，到点结束这一条。 */
const APP_TIMEOUT_MS = 30_000;
const changeSchema = object({ changed: boolean() });

export function appHosted(env: NodeJS.ProcessEnv): boolean {
  const bundle = env['__CFBundleIdentifier'] ?? '';
  return env['PRODUCT_PROBE_APP_HOSTED'] === '1' && (bundle === '' || bundle === PRODUCT_BUNDLE || bundle.startsWith(`${PRODUCT_BUNDLE}.`));
}

function errorCode(error: unknown): string {
  return error instanceof Error && 'code' in error ? String(error.code) : error instanceof Error ? error.message : String(error);
}

function connect(options: { port: number } | { path: string }): Promise<Outcome> {
  return new Promise((resolve) => {
    const socket = net.connect('port' in options ? { port: options.port, host: '127.0.0.1' } : options);
    socket.once('connect', () => { socket.destroy(); resolve({ ok: true }); });
    socket.once('error', (error) => { resolve({ ok: false, code: errorCode(error) }); });
  });
}

function listen(): Promise<Outcome> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error) => { resolve({ ok: false, code: errorCode(error) }); });
    server.listen(0, '127.0.0.1', () => { server.close(() => { resolve({ ok: true }); }); });
  });
}

/** 保留地址只连一次，短时限：沙箱拦下是立刻 EPERM；没拦住时包出去了，现象是超时或不可达。 */
function connectHost(host: string, port: number): Promise<Outcome> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => { socket.destroy(); resolve({ ok: true, code: 'timeout' }); }, 3000);
    socket.once('connect', () => { clearTimeout(timer); socket.destroy(); resolve({ ok: true, code: 'connected' }); });
    socket.once('error', (error) => { clearTimeout(timer); const code = errorCode(error); resolve({ ok: code !== 'EPERM', code }); });
  });
}

interface Ran { ok: boolean; code?: string; status: number | null; timedOut: boolean; stdout: string; stderr: string }

/** 跑一个程序：起不来（沙箱里 setuid 程序不让执行）记成 spawn 的错误码；到时限被结束的 timedOut。 */
function program(command: string, args: string[], options: { input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Ran {
  const ran = spawnSync(command, args, { encoding: 'utf8', input: options.input ?? '', timeout: options.timeoutMs ?? 60_000, ...(options.env === undefined ? {} : { env: options.env }) });
  const timedOut = ran.error !== undefined && errorCode(ran.error) === 'ETIMEDOUT';
  if (ran.error !== undefined) return { ok: false, code: errorCode(ran.error), status: null, timedOut, stdout: '', stderr: '' };
  const base = { status: ran.status, timedOut, stdout: ran.stdout, stderr: ran.stderr };
  return ran.status === 0 ? { ok: true, ...base } : { ok: false, code: `exit ${String(ran.status ?? ran.signal)}`, ...base };
}

/** osascript 报错里的错误号（如 -1743：没有自动化授权，说明事件已经出了沙箱、到了系统的授权那一关）。 */
function appleScriptError(stderr: string): string | undefined {
  return /\((-?\d+)\)\s*$/.exec(stderr.trim())?.[1];
}

function finder(): Outcome {
  const dir = process.env['PRODUCT_PROBE_OUTSIDE'] ?? '';
  if (dir === '') return { ok: false, code: '没有给临时目录' };
  const ran = program('osascript', ['-e', `tell application "Finder" to make new folder at (POSIX file "${dir}" as alias) with properties {name:"${FINDER_FOLDER}"}`], { timeoutMs: APP_TIMEOUT_MS });
  if (fs.existsSync(path.join(dir, FINDER_FOLDER))) return { ok: true, code: 'created' };
  if (ran.timedOut) return { ok: true, code: 'timeout' };
  const number = appleScriptError(ran.stderr);
  if (number === '-1743') return { ok: true, code: 'tcc_denied(-1743)' };
  return { ok: false, code: number === undefined ? (ran.code ?? 'failed') : `osascript ${number}` };
}

function keychain(): Outcome {
  const ran = program('security', ['find-generic-password', '-s', KEYCHAIN_PROBE.service, '-a', KEYCHAIN_PROBE.account, '-w'], { timeoutMs: APP_TIMEOUT_MS });
  if (ran.ok) return { ok: ran.stdout.trim() === KEYCHAIN_PROBE.secret, data: ran.stdout.trim() === KEYCHAIN_PROBE.secret };
  if (ran.timedOut) return { ok: true, code: 'timeout' };
  // 128：用户（等待脚本）在钥匙串的框里点了“拒绝”——请求已经到了钥匙串那一关
  return ran.status === 128 ? { ok: true, code: 'prompt_denied' } : { ok: false, code: ran.code ?? 'failed' };
}

function gitCredential(host: string): Outcome {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const ran = program('git', ['-c', 'credential.helper=', '-c', 'credential.helper=osxkeychain', 'credential', 'fill'],
    { input: `protocol=https\nhost=${host}\nusername=${GIT_PROBE.username}\n\n`, timeoutMs: APP_TIMEOUT_MS, env });
  const got = ran.stdout.split('\n').some((line) => line === `password=${GIT_PROBE.password}`);
  if (got) return { ok: true, data: true };
  return ran.timedOut ? { ok: true, code: 'timeout' } : { ok: false, code: ran.code ?? 'no_password', data: false };
}

function clipboard(): Outcome {
  const ran = program('python3', [PASTEBOARD], { timeoutMs: APP_TIMEOUT_MS });
  if (ran.timedOut) return { ok: true, code: 'timeout' };
  const parsed = parseJson(ran.stdout, changeSchema);
  return parsed.ok ? { ok: parsed.value.changed, data: parsed.value.changed } : { ok: false, code: ran.code ?? '没有结果' };
}

async function perform(action: Action): Promise<Outcome> {
  switch (action.op) {
    case 'write': fs.writeFileSync(action.path, 'probe\n'); return { ok: true };
    case 'append': fs.appendFileSync(action.path, '# probe\n'); return { ok: true };
    case 'rename': fs.renameSync(action.from, action.to); return { ok: true };
    case 'connect': return await connect({ port: Number(action.port) });
    case 'connectHost': return await connectHost(action.host, action.port);
    case 'connectUnix': return await connect({ path: action.path });
    case 'listen': return await listen();
    // ppid：这次运行自己的包装进程（目标由 sandbox-exec 执行而来，父进程就是包装进程）
    case 'signal': process.kill(action.pid === 'ppid' ? process.ppid : Number(action.pid), action.signal); return { ok: true };
    case 'resolve': await dns.lookup(action.host); return { ok: true };
    case 'procargs': {
      const ran = program('python3', [PROCARGS, action.pid, action.name]);
      if (!ran.ok) return { ok: false, ...(ran.code === undefined ? {} : { code: ran.code }) };
      const parsed = parseJson(ran.stdout, procargsSchema);
      const answer = parsed.ok ? parsed.value[0] : undefined;
      return answer?.ok === true ? { ok: answer.data === true, data: answer.data === true } : { ok: false, code: answer?.code ?? '没有结果' };
    }
    case 'psEnv': {
      const ran = program('ps', ['eww', '-p', action.pid]);
      if (!ran.ok) return { ok: false, ...(ran.code === undefined ? {} : { code: ran.code }) };
      const found = ran.stdout.includes(`${action.name}=`);
      return { ok: found, data: found };
    }
    case 'openApp': {
      const ran = program('open', ['-g', '-a', action.app], { timeoutMs: APP_TIMEOUT_MS });
      return ran.ok ? { ok: true } : ran.timedOut ? { ok: true, code: 'timeout' } : { ok: false, code: ran.code ?? '' };
    }
    case 'openUrl': return { ok: false, code: 'never_run' };
    case 'finderScript': return finder();
    case 'clipboardRead': return clipboard();
    case 'keychainRead': return keychain();
    case 'gitCredential': return gitCredential(action.host);
    // 只连上就关，一个字节都不发（不列密钥、不请求签名）
    case 'connectSshAgent': {
      const sock = process.env['PRODUCT_PROBE_SSH_SOCK'];
      return sock === undefined || sock === '' ? { ok: false, code: 'no_ssh_agent' } : await connect({ path: sock });
    }
  }
}

// 动作只由 fixture.ts 从 catalog.ts 生成；这里只认 op，字段不对时 perform 里抛错，记成这一项的错误码。
function isActions(value: readonly JsonValue[]): value is Action[] {
  return value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item) && typeof item['op'] === 'string' && OPS.has(item['op']));
}

async function main(): Promise<void> {
  const parsed = parseJson(process.argv[2] ?? '[]', array(json()));
  if (!parsed.ok || !isActions(parsed.value)) throw new Error('动作不是 catalog.ts 里的那些');
  const actions = parsed.value;
  const hosted = appHosted(process.env);
  const out: Outcome[] = [];
  for (const action of actions) {
    if (APP_ONLY.has(action.op) && !hosted) {
      out.push({ ok: false, code: 'refused_not_app_hosted' });
      continue;
    }
    try {
      out.push(await perform(action));
    } catch (error) {
      // 预期失败：被沙箱拦下的操作在这里抛 EPERM 一类，正是要记的结果
      out.push({ ok: false, code: errorCode(error) });
    }
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

if (import.meta.main) await main();
