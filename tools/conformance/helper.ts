// Operator for the supporting program consistency example, currently only packaged (06b Section 6, 8: Build helper/macos, article by article helper/conformance/cases/wrap.*.json.
// Build Press helper/macos Summary of all source files slowly exists out/helper/< Summary > /: helper/No change.verify No more compilations.
// You can carry variables with string in example ($$)ws,$data,$port.proxy Wait, see you.caseVars;the whole string is a number variable replaced by a number.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { isRecord, parseJsonObject, type JsonRecord } from '../check/lib/json.js';

export const PACKAGE_DIR = 'helper/macos';
export const CASES_DIR = 'helper/conformance/cases';
export const TARGET_SCRIPT = 'helper/conformance/targets/wrap-target.mjs';
export const PRODUCT = 'product-helper';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// It's not a slow decision to keep the card alive: the machine is working slowly and moving through the same thing (loading 30 to 40 hours, using a single example of 20 seconds).
// Take it in verify Every test is 120 seconds before it's stuck before it can get its target.
export const HANG_BACKSTOP_MS = 90_000;

export interface WrapCase {
  file: string;
  id: string;
  doc: JsonRecord;
}

export interface CaseOutcome {
  mismatches: string[];
  exitCode: number | null;
  result: unknown;
  stdout: string;
  stderr: string;
  runId: string;
  ports: { proxy: number; peer: number; product: number };
}

function walk(dir: string, rel: string, out: string[]): void {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.name === '.build' || entry.name === '.swiftpm') continue;
    if (entry.isDirectory()) walk(dir, child, out);
    else if (entry.isFile()) out.push(child);
  }
}

export function sourceDigest(root: string): string {
  const dir = path.join(root, PACKAGE_DIR);
  const files: string[] = [];
  walk(dir, '', files);
  const hash = crypto.createHash('sha256');
  for (const file of files.sort()) {
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(dir, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

interface Finished { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }

function collect(child: ChildProcess, input?: Buffer): Promise<Finished> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      // Expected failure: the packaging process will not read the first line change (or above the ceiling) and the remaining input will not be written in
      if (error.code !== 'EPIPE') reject(error);
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

// Build and return path to the executable; the same summary is available for immediate use.
export async function ensureHelper(root: string): Promise<string> {
  const digest = sourceDigest(root);
  const outDir = path.join(root, 'out', 'helper');
  const binary = path.join(outDir, digest, PRODUCT);
  if (fs.existsSync(binary)) return binary;
  const scratch = path.join(outDir, 'build');
  const swiftArgs = ['build', '-c', 'release', '--package-path', path.join(root, PACKAGE_DIR), '--scratch-path', scratch,
    '--cache-path', path.join(outDir, 'cache'), '--config-path', path.join(outDir, 'config'), '--security-path', path.join(outDir, 'security')];
  const built = await collect(spawn('swift', swiftArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }));
  if (built.code !== 0) throw new Error(`swift build 失败（退出码 ${String(built.code)}）：\n${built.stdout}\n${built.stderr}`);
  const shown = await collect(spawn('swift', [...swiftArgs, '--show-bin-path'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }));
  const source = path.join(shown.stdout.trim(), PRODUCT);
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  const staging = `${binary}.tmp-${process.pid}`;
  fs.copyFileSync(source, staging);
  fs.chmodSync(staging, 0o755);
  fs.renameSync(staging, binary);
  return binary;
}

export function loadCases(root: string): WrapCase[] {
  const dir = path.join(root, CASES_DIR);
  return fs.readdirSync(dir).filter((name) => /^wrap\..+\.json$/.test(name)).sort().map((name) => {
    const file = `${CASES_DIR}/${name}`;
    const parsed = parseJsonObject(file, fs.readFileSync(path.join(root, file), 'utf8'));
    if (!parsed.ok) throw new Error(`${file}：${parsed.message}`);
    const id = parsed.doc.value['id'];
    if (typeof id !== 'string' || `${id}.json` !== name) throw new Error(`${file}：id 要与文件名一致`);
    return { file, id, doc: parsed.doc.value };
  });
}

export function makeRunId(): string {
  const bytes = crypto.randomBytes(26);
  return `run_${[...bytes].map((b) => CROCKFORD[b % 32] ?? '0').join('')}`;
}

function substitute(value: unknown, vars: ReadonlyMap<string, string | number>): unknown {
  if (typeof value === 'string') {
    const whole = vars.get(value);
    if (whole !== undefined) return whole;
    return value.replace(/\$[a-zA-Z][a-zA-Z0-9.]*/g, (name) => {
      const hit = vars.get(name);
      return hit === undefined ? name : String(hit);
    });
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const range = typeof item === 'string' ? /^\$range:(\d+):(\d+)$/.exec(item) : null;
      if (range === null) return [substitute(item, vars)];
      const from = Number(range[1]);
      return Array.from({ length: Number(range[2]) - from + 1 }, (_, i) => from + i);
    });
  }
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [String(substitute(key, vars)), substitute(item, vars)]));
  return value;
}

// expected keys in; array by location ratio, equal length; $any"Finds any value (other than default), $absent" Request that there be no such key.
export function matchPartial(actual: unknown, expected: unknown, where: string, out: string[]): void {
  if (expected === '$any') return;
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      out.push(`${where}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
      return;
    }
    expected.forEach((item, i) => matchPartial(actual[i], item, `${where}[${i}]`, out));
    return;
  }
  if (isRecord(expected)) {
    if (!isRecord(actual)) {
      out.push(`${where}：期望对象，实际 ${JSON.stringify(actual)}`);
      return;
    }
    for (const [key, item] of Object.entries(expected)) {
      if (item === '$absent') {
        if (Object.hasOwn(actual, key)) out.push(`${where}.${key}：不该有，实际 ${JSON.stringify(actual[key])}`);
      } else {
        matchPartial(actual[key], item, `${where}.${key}`, out);
      }
    }
    return;
  }
  if (actual !== expected) out.push(`${where}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}

async function listenLocal(socketPath?: string): Promise<net.Server> {
  const server = net.createServer((socket) => socket.end());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    if (socketPath === undefined) server.listen(0, '127.0.0.1', resolve);
    else server.listen(socketPath, resolve);
  });
  return server;
}

function portOf(server: net.Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('本机测试服务器没有端口');
  return address.port;
}

// Orders are not common.`node -e setInterval(...)`: Other lines follow this pattern pkill He's killed it by mistake.parent_gone).
function sleeper(role: string, env?: Record<string, string>): ChildProcess {
  return spawn(process.execPath, [`--title=conformance-${role}`, '-e', 'setTimeout(() => {}, 2 ** 31 - 1);'],
    { stdio: 'ignore', ...(env === undefined ? {} : { env }) });
}

function exitedBy(proc: ChildProcess): string | undefined {
  if (proc.signalCode !== null) return proc.signalCode;
  return proc.exitCode === null ? undefined : `退出码 ${proc.exitCode}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// When the document appears; the packaging process is out of service, it will not have to wait.
async function waitFor(file: string, child: ChildProcess): Promise<boolean> {
  const begun = Date.now();
  while (Date.now() - begun < HANG_BACKSTOP_MS) {
    if (fs.existsSync(file)) return true;
    if (child.exitCode !== null || child.signalCode !== null) return fs.existsSync(file);
    await delay(20);
  }
  return false;
}

/** The process is gone or only the zombies.*/
export function deadOrZombie(pid: number): boolean {
  if (!isAlive(pid)) return true;
  const shown = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  return shown.status !== 0 || shown.stdout.trim().startsWith('Z');
}

/** The father process is pid Process number (read-only schedule, no signal).*/
export function childPids(pid: number): number[] {
  const shown = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
  return shown.stdout.split('\n').map((line) => line.trim().split(/\s+/).map(Number))
    .filter(([child, parent]) => parent === pid && Number.isInteger(child)).map(([child]) => child ?? 0);
}

/** Check every 50 milliseconds until ok () Establishment; return beyond card death false. */
export async function until(ok: () => boolean): Promise<boolean> {
  const begun = Date.now();
  while (!ok()) {
    if (Date.now() - begun >= HANG_BACKSTOP_MS) return false;
    await delay(50);
  }
  return true;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}

// When the team was left with the zombies, macOS Send back the whole group.EPERM Not ESRCH The group here is the target of the example, and both are gone.
function signalGroup(pgid: number, signal: NodeJS.Signals | 0): boolean {
  if (pgid <= 0) return false;
  try {
    process.kill(-pgid, signal);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ESRCH' || error.code === 'EPERM')) return false;
    throw error;
  }
}

function groupAlive(pgid: number): boolean {
  return signalGroup(pgid, 0);
}

function readJsonFile(file: string): unknown {
  if (!fs.existsSync(file)) return undefined;
  const parsed = parseJsonObject(file, fs.readFileSync(file, 'utf8'));
  return parsed.ok ? parsed.doc.value : `${path.basename(file)} 不是 JSON：${parsed.message}`;
}

function defaultPolicy(): JsonRecord {
  return {
    v: 1,
    read: { mode: 'all_except', deny: [] },
    write: [{ path: '$ws', subtree: true }, { path: '$scratch', subtree: true }],
    writeDeny: [],
    net: { mode: 'none' },
    exec: { mode: 'any' },
  };
}

function readSpecOverrides(doc: JsonRecord): JsonRecord {
  const launch = doc['launch'];
  return isRecord(launch) ? launch : {};
}

// Started tag rules checked for each example: yes setupError There should be no sign; there should be.pid It's got to be marked. Both sides.runId, pid, startedAt Unanimously.
function checkStarted(result: unknown, started: unknown, out: string[]): void {
  if (started !== undefined) {
    if (!isRecord(started)) { out.push(`已启动标记：${String(started)}`); return; }
    const keys = Object.keys(started).sort().join(',');
    if (keys !== 'pid,runId,startedAt,v') out.push(`已启动标记的键应为 pid,runId,startedAt,v，实际 ${keys}`);
  }
  if (!isRecord(result)) return;
  if (result['setupError'] !== undefined && started !== undefined) out.push(`结果有 setupError，却留下了已启动标记 ${JSON.stringify(started)}`);
  if (result['pid'] === undefined) return;
  if (!isRecord(started)) { out.push('结果里有 pid，却没有已启动标记'); return; }
  for (const key of ['v', 'runId', 'pid', 'startedAt']) {
    if (started[key] !== result[key]) out.push(`已启动标记的 ${key} 是 ${JSON.stringify(started[key])}，结果里是 ${JSON.stringify(result[key])}`);
  }
}

// I'm gonna use one example.dir It's a temporary catalogue of your own.
export async function runWrapCase(helper: string, root: string, wrapCase: WrapCase, dir: string): Promise<CaseOutcome> {
  const realDir = fs.realpathSync(dir);
  const layout = { ws: 'ws', scratch: 'scratch', outside: 'outside', data: 'data', home: 'home' };
  for (const sub of Object.values(layout)) fs.mkdirSync(path.join(realDir, sub), { recursive: true });
  fs.mkdirSync(path.join(realDir, 'scratch', 'tmp'), { recursive: true });
  fs.writeFileSync(path.join(realDir, 'outside', 'secret.txt'), 'outside');
  fs.writeFileSync(path.join(realDir, 'data', 'journal.txt'), 'journal');
  // Unix Socket paths cannot exceed 104 bytes, using a directory too deep, and opening a short directory.
  const sockDir = fs.realpathSync(fs.mkdtempSync(path.join(root, 'out', 'tmp', 's-')));
  const sockets = { peer: path.join(sockDir, 'p.sock'), other: path.join(sockDir, 'o.sock') };
  const opened = await Promise.allSettled([listenLocal(), listenLocal(), listenLocal(), listenLocal(sockets.peer), listenLocal(sockets.other)]);
  const servers = opened.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []));
  const service = sleeper('service');
  const victim = sleeper('victim', { PATH: process.env['PATH'] ?? '', FAKE_VICTIM: 'FAKE-victim-env' });
  const pidFile = path.join(realDir, layout.ws, 'pids.json');
  const orphans: number[] = [];
  try {
    const failed = opened.find((item) => item.status === 'rejected');
    if (failed !== undefined) throw new Error(`本机测试服务器起不来：${String(failed.reason)}`);
    const [proxy, peer, product] = servers.slice(0, 3).map(portOf);
    return await executeCase(helper, root, wrapCase, { realDir, layout, ports: { proxy, peer, product }, sockets, service, victim, pidFile, orphans });
  } finally {
    for (const group of new Set(orphans)) signalGroup(group, 'SIGKILL');
    for (const pid of Object.values(readPids(pidFile))) if (typeof pid === 'number' && isAlive(pid)) process.kill(pid, 'SIGKILL');
    for (const proc of [service, victim]) if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    fs.rmSync(sockDir, { recursive: true, force: true });
  }
}

function readPids(pidFile: string): JsonRecord {
  const pids = fs.existsSync(pidFile) ? parseJsonObject(pidFile, fs.readFileSync(pidFile, 'utf8')) : undefined;
  return pids?.ok === true ? pids.doc.value : {};
}

interface CaseFixture {
  realDir: string;
  layout: { ws: string; scratch: string; outside: string; data: string; home: string };
  ports: { proxy: number | undefined; peer: number | undefined; product: number | undefined };
  sockets: { peer: string; other: string };
  service: ChildProcess;
  victim: ChildProcess;
  pidFile: string;
  /** Target process group after the packing process is forcefully killed, and by the end of the example, the whole group of operators.*/
  orphans: number[];
}

async function executeCase(helper: string, root: string, wrapCase: WrapCase, fx: CaseFixture): Promise<CaseOutcome> {
  const { realDir, layout, service, pidFile } = fx;
  const { proxy, peer, product } = fx.ports;
  const doc = wrapCase.doc;
  const launch = readSpecOverrides(doc);
  const runId = makeRunId();
  const vars = new Map<string, string | number>([
    ['$tmp', realDir], ['$ws', path.join(realDir, layout.ws)], ['$scratch', path.join(realDir, layout.scratch)],
    ['$outside', path.join(realDir, layout.outside)], ['$data', path.join(realDir, layout.data)], ['$home', path.join(realDir, layout.home)],
    ['$node', fs.realpathSync(process.execPath)], ['$target', path.join(root, TARGET_SCRIPT)], ['$targets', path.join(root, path.dirname(TARGET_SCRIPT))], ['$runId', runId],
    ['$port.proxy', proxy ?? 0], ['$port.peer', peer ?? 0], ['$port.product', product ?? 0],
    ['$pid.service', service.pid ?? 0], ['$pid.victim', fx.victim.pid ?? 0],
    ['$sock.peer', fx.sockets.peer], ['$sock.other', fx.sockets.other],
  ]);
  const setup = substitute(isRecord(doc['setup']) ? doc['setup'] : {}, vars);
  if (isRecord(setup)) {
    for (const made of Array.isArray(setup['dirs']) ? setup['dirs'] : []) if (typeof made === 'string') fs.mkdirSync(made, { recursive: true });
    for (const [file, text] of Object.entries(isRecord(setup['files']) ? setup['files'] : {})) fs.writeFileSync(file, String(text));
    for (const [link, target] of Object.entries(isRecord(setup['symlinks']) ? setup['symlinks'] : {})) fs.symlinkSync(String(target), link);
  }
  const mismatches: string[] = [];
  const sandbox = launch['sandbox'] ?? 'enforce';
  const policyPatch = isRecord(launch['policy']) ? launch['policy'] : {};
  const spec: JsonRecord = {
    v: 1, runId, program: '$node', args: ['$target', JSON.stringify(substitute(launch['actions'] ?? [], vars))], cwd: '$ws', sandbox,
    env: { PATH: process.env['PATH'] ?? '', HOME: '$home', TMPDIR: '$scratch/tmp', FAKE_MARKER: 'FAKE-wrap-env' },
    dataDir: '$data', servicePid: '$pid.service', graceMs: 3000,
  };
  if (sandbox === 'enforce') spec['policy'] = { ...defaultPolicy(), ...policyPatch };
  for (const [key, value] of Object.entries(isRecord(launch['spec']) ? launch['spec'] : {})) {
    if (value === '$delete') delete spec[key];
    else spec[key] = value;
  }
  const finalSpec = substitute(spec, vars);
  if (isRecord(finalSpec) && Array.isArray(finalSpec['args'])) finalSpec['args'] = finalSpec['args'].map(String);
  if (typeof launch['padBytes'] === 'number' && isRecord(finalSpec)) finalSpec['pad'] = 'x'.repeat(launch['padBytes']);
  const raw = typeof launch['rawSpec'] === 'string' ? String(substitute(launch['rawSpec'], vars)) : JSON.stringify(finalSpec);
  const extra = typeof launch['stdinAfter'] === 'string' ? launch['stdinAfter'] : '';
  const input = Buffer.from(`${raw}${launch['noNewline'] === true ? '' : '\n'}${extra}`, 'utf8');

  const child = spawn(helper, ['sandbox-run'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const finished = collect(child, input);
  const runDir = path.join(realDir, layout.data, 'exec', 'runs', runId);
  let stuck = '';
  const timer = setTimeout(() => {
    const marker = readJsonFile(path.join(runDir, 'started.json'));
    const target = isRecord(marker) && typeof marker['pid'] === 'number' ? marker['pid'] : undefined;
    stuck = target === undefined ? '还没有已启动标记' : `目标 ${target} ${isAlive(target) ? '还在' : '已经不在'}`;
    child.kill('SIGKILL');
  }, HANG_BACKSTOP_MS);
  const control = Array.isArray(doc['control']) ? doc['control'] : [];
  let serviceKilled = false;
  for (const step of control.map((item) => substitute(item, vars))) {
    if (!isRecord(step)) continue;
    if (typeof step['waitFile'] === 'string' && !(await waitFor(step['waitFile'], child))) mismatches.push(`没等到 ${step['waitFile']}`);
    // Objective hold Put your own process number in a ready file; the packaged process becomes a target of orphans, and if the marker is activated, it's the same number.
    if (step['signal'] === 'SIGKILL' && typeof step['ready'] === 'string') {
      const held = Number(fs.existsSync(step['ready']) ? fs.readFileSync(step['ready'], 'utf8') : NaN);
      if (Number.isInteger(held) && held > 0) fx.orphans.push(held);
    }
    if (step['signal'] === 'SIGINT' || step['signal'] === 'SIGTERM' || step['signal'] === 'SIGKILL') child.kill(step['signal']);
    else if (step['signal'] !== undefined) mismatches.push(`control.signal 不认识：${String(step['signal'])}`);
    if (step['killService'] === true) { serviceKilled = true; service.kill('SIGKILL'); }
    if (typeof step['sleepMs'] === 'number') await delay(step['sleepMs']);
  }
  // After the packaging was killed, the target left behind might still have an output pipe: no more waiting for the pipe to close.
  const timedOut = new Promise<Finished>((resolve) => {
    timer.unref();
    child.once('exit', (code, signal) => {
      if (signal === 'SIGKILL') setTimeout(() => resolve({ code, signal, stdout: '', stderr: stuck === '' ? '包装进程被强杀' : `卡住：${HANG_BACKSTOP_MS / 1000} 秒没结束（${stuck}），包装进程被强杀` }), 1000).unref();
    });
  });
  const done = await Promise.race([finished, timedOut]);
  clearTimeout(timer);
  const exitCode = done.code ?? (done.signal === null ? null : -1);
  const result = readJsonFile(path.join(runDir, 'result.json'));
  const started = readJsonFile(path.join(runDir, 'started.json'));
  if (isRecord(started) && typeof started['pid'] === 'number' && done.signal === 'SIGKILL') fx.orphans.push(started['pid']);
  const startedGroupAlive = isRecord(started) && typeof started['pid'] === 'number' && groupAlive(started['pid']);
  const outsider = serviceKilled ? undefined : exitedBy(service) ?? exitedBy(fx.victim);
  if (outsider !== undefined) mismatches.push(`本机服务或受害者替身在用例中途被别人结束（${outsider}），不是包装程序的判断；查有没有别的进程按命令行模式杀进程`);
  checkStarted(result, started, mismatches);
  const expect = isRecord(doc['expect']) ? substitute(doc['expect'], vars) : {};
  if (!isRecord(expect)) throw new Error(`${wrapCase.file}：expect 要是对象`);
  if (expect['exit'] !== undefined && expect['exit'] !== exitCode) mismatches.push(`退出码：期望 ${String(expect['exit'])}，实际 ${String(exitCode)}`);
  if (expect['result'] === '$absent') {
    if (result !== undefined) mismatches.push(`不该有结果文件，实际 ${JSON.stringify(result)}`);
  } else if (expect['result'] !== undefined) {
    matchPartial(result, expect['result'], 'result', mismatches);
  }
  if (expect['started'] === '$absent') {
    if (started !== undefined) mismatches.push(`不该有已启动标记，实际 ${JSON.stringify(started)}`);
  } else if (expect['started'] !== undefined) {
    matchPartial(started, expect['started'], 'started', mismatches);
  }
  if (expect['startedGroupAlive'] !== undefined && expect['startedGroupAlive'] !== startedGroupAlive) {
    mismatches.push(`目标的进程组：期望${expect['startedGroupAlive'] === true ? '还在' : '已结束'}`);
  }
  if (expect['target'] !== undefined) {
    const line = done.stdout.split('\n').find((text) => text.startsWith('['));
    const parsedLine = line === undefined ? undefined : parseJsonObject('stdout', `{"r":${line}}`);
    matchPartial(parsedLine?.ok === true ? parsedLine.doc.value['r'] : undefined, expect['target'], 'target', mismatches);
  }
  if (expect['stdoutEnvNames'] !== undefined) {
    const names = done.stdout.split('\n').filter((text) => text.includes('=')).map((text) => text.slice(0, text.indexOf('='))).sort();
    matchPartial(names, expect['stdoutEnvNames'], 'stdoutEnvNames', mismatches);
  }
  if (isRecord(expect['files'])) {
    for (const [file, present] of Object.entries(expect['files'])) {
      if (fs.existsSync(file) !== present) mismatches.push(`${file}：期望${present === true ? '存在' : '不存在'}`);
    }
  }
  if (expect['runDirOnly'] === true) {
    const entries = fs.existsSync(runDir) ? fs.readdirSync(runDir).sort() : [];
    if (entries.join(',') !== 'result.json,started.json') mismatches.push(`运行目录里应只有 result.json 和 started.json，实际 ${entries.join(',')}`);
  }
  const sleepers = readPids(pidFile);
  if (isRecord(expect['alive'])) {
    await delay(100);
    for (const [name, wanted] of Object.entries(expect['alive'])) {
      const pid = sleepers[name];
      if (typeof pid !== 'number') mismatches.push(`没有记下 ${name} 的进程号`);
      else if (isAlive(pid) !== wanted) mismatches.push(`${name}（${pid}）：期望${wanted === true ? '还在' : '已结束'}`);
    }
  }
  return { mismatches, exitCode, result, stdout: done.stdout, stderr: done.stderr, runId, ports: { proxy: proxy ?? 0, peer: peer ?? 0, product: product ?? 0 } };
}

// sandbox-probe: a line SandboxSupport.
export async function runProbe(helper: string): Promise<{ code: number | null; support: unknown; stdout: string }> {
  const done = await collect(spawn(helper, ['sandbox-probe'], { stdio: ['ignore', 'pipe', 'pipe'] }));
  const parsed = parseJsonObject('sandbox-probe', done.stdout.trim());
  return { code: done.code, support: parsed.ok ? parsed.doc.value : undefined, stdout: done.stdout };
}
