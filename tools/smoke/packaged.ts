// Process stage smoke applied after packing (11 Section 9.3 9 steps; 12 P1-24"Smoking through." In two and a half:
//  Half of the window is closed: with the stuff in the bag.Node The air service in the package (provisional data catalogue, tied to 127.0.0.1) as in the shell boot Okay.
//    Wait.ready and components, GET/ Back 200 and in the bag ui It's...index.html Press again.stop Exit (exit code 0) check against process number.
//  The window is half the size of the shell.service.info Readable, hello Frame components report no residue of the shell or service after exit: stay smokeShellWindow,
//    Open the real window.Electron Wait till the test is over; now the call is back.waiting, don't pay anything.
// No login code in the output. Start password. Window address: ready Only port and process numbers (in %2)SR-43).
// Usage: node tools/dist/smoke/packaged.js --app out/app/Product.app [--data-dir out/tmp/[--]window]
// Quit code: 0; half full without windows; 1 step never; 2 wrong parameters; 3-window: Half the window is open and not done.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encodePipeLine, NODE_REQUIRED_ARGS, parseJson, parseServiceToShellLine, platformManifest, type ServiceToShell } from '@product/protocol';
import { repoRoot } from '../check/lib/files.js';
import { listeners } from '../security/st-1.13/lsof.js';

export interface SmokeStep { readonly name: string; readonly ok: boolean; readonly detail: string }
export interface SmokeResult { readonly ok: boolean; readonly steps: readonly SmokeStep[]; readonly port?: number; readonly pid?: number }

export interface SmokeOptions {
  /** Good shot.app. */
  app: string;
  /** Temporary Data Directory (to be completed)out/tmp/I'm not sure if you're going to be able to do this.CR-15; There is no constitution.*/
  dataDir: string;
  /** Wait.ready The longest time, default 30 seconds; the timeout ends by the process number.*/
  readyTimeoutMs?: number;
  /** Wait.components The longest time, default 10 seconds.*/
  componentsTimeoutMs?: number;
  /** Let's go.stop The longest time you can wait to quit, default 15 seconds.*/
  stopTimeoutMs?: number;
  /** From the user TCP Listening, reable in the test; default lsof. */
  listListeners?: (pid: number) => Promise<ReadonlyArray<{ pid: number; name: string }>>;
}

const RESOURCES = path.join('Contents', 'Resources');
const DEFAULT_READY_MS = 30_000;
const DEFAULT_STOP_MS = 15_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Expected failure: no longer in place (ESRCH); other users' processes fail, but the process is self-measured.
    return false;
  }
}

class Steps {
  readonly list: SmokeStep[] = [];
  add(name: string, ok: boolean, detail: string): boolean {
    this.list.push({ name, ok, detail });
    return ok;
  }
}

/** Line reading line on conduit: only stay protocol I'll lose the message I can't remember.*/
class PipeLines {
  readonly lines: ServiceToShell[] = [];
  bad = 0;
  #pending = '';
  #waiters: Array<() => void> = [];

  push(text: string): void {
    this.#pending += text;
    for (let at = this.#pending.indexOf('\n'); at >= 0; at = this.#pending.indexOf('\n')) {
      const line = this.#pending.slice(0, at);
      this.#pending = this.#pending.slice(at + 1);
      const parsed = parseServiceToShellLine(line);
      if (parsed.ok) this.lines.push(parsed.value);
      else this.bad += 1;
    }
    this.wake();
  }

  wake(): void {
    for (const waiter of this.#waiters.splice(0)) waiter();
  }

  /** Waiting for a certain kind of news, or time, or done Return to the truth.*/
  async waitFor<T extends ServiceToShell['type']>(type: T, ms: number, done: () => boolean): Promise<Extract<ServiceToShell, { type: T }> | undefined> {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = this.lines.find((line): line is Extract<ServiceToShell, { type: T }> => line.type === type);
      if (hit !== undefined) return hit;
      const left = deadline - Date.now();
      if (left <= 0 || done()) return undefined;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, 200));
        this.#waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

export async function smokeService(options: SmokeOptions): Promise<SmokeResult> {
  const steps = new Steps();
  const result = (extra: { port?: number; pid?: number } = {}): SmokeResult => ({ ok: steps.list.every((step) => step.ok), steps: [...steps.list], ...extra });
  const stop = (name: string, detail: string): SmokeResult => {
    steps.add(name, false, detail);
    return result();
  };
  const app = path.resolve(options.app);
  const resources = path.join(app, RESOURCES);

  // 1. List of platforms in the bag, attached Node This machine service, the pages are all here.
  const manifestPath = path.join(resources, 'platform.json');
  const uiDir = path.join(resources, 'ui');
  let nodePath = '';
  let servicePath = '';
  try {
    const checked = parseJson(fs.readFileSync(manifestPath, 'utf8'), platformManifest);
    if (!checked.ok) return stop('平台清单', `没过 protocol 的校验：${checked.issues.map((issue) => issue.path).join('、')}`);
    nodePath = path.resolve(app, checked.value.runtime.node);
    servicePath = path.resolve(app, checked.value.runtime.service);
  } catch (error) {
    // Expected failure: no platform list or reading in the package, one-step failure report below.
    return stop('平台清单', `读不了 ${manifestPath}：${error instanceof Error ? error.message : String(error)}`);
  }
  const indexFile = path.join(uiDir, 'index.html');
  const missing = [nodePath, servicePath, indexFile].filter((file) => !fs.existsSync(file));
  if (!steps.add('包里的东西', missing.length === 0, missing.length === 0 ? '附带的 Node、本机服务、页面都在' : `不在：${missing.map((file) => path.relative(app, file)).join('、')}`)) return result();
  const expectedPage = fs.readFileSync(indexFile);

  // 2. Use of the bag Node The aircraft service in the package, with parameters and shell (08 § 9.3); the environment is only loaded PATH No, I don't have anything else to do.
  // HOME Point to empty directories in the data directory: login in the sandbox when the machine service is activated shell Take the environment (06 Section 3.4) and not let it read your own.shell Configure.
  const home = path.join(options.dataDir, 'home');
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const child = spawn(nodePath, [...NODE_REQUIRED_ARGS, servicePath, '--data-dir', options.dataDir, '--mode', 'desktop', '--platform-manifest', manifestPath, '--ui-dir', uiDir], {
    stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env['PATH'] ?? '', HOME: home },
  });
  const pid = child.pid;
  if (pid === undefined) return stop('起本机服务', '没有拿到进程号（起不来）');
  const pipe = new PipeLines();
  let ended = false;
  let exitCode: number | null = null;
  const exited = new Promise<void>((resolve) => {
    child.on('close', (code) => {
      ended = true;
      exitCode = code;
      pipe.wake();
      resolve();
    });
  });
  child.on('error', () => {
    // Expected failure: failure to start or kill; result not to wait below ready Report.
    ended = true;
    pipe.wake();
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text: string) => pipe.push(text));
  child.stderr.resume(); // It doesn't read, it just keeps the pipe from filling.
  child.stdin.on('error', () => undefined); // Expected failure: Process exited, written in the paper EPIPE; results reported by other steps...
  const kill = async (): Promise<void> => {
    if (!ended) child.kill('SIGKILL');
    await exited;
  };

  let port: number | undefined;
  // End: Whatever happens in front, finish it by the process number and check it out.
  const settle = async (): Promise<SmokeResult> => {
    await kill();
    steps.add('没有残留', !alive(pid), alive(pid) ? `进程 ${pid} 还在` : `进程 ${pid} 已不在`);
    return result({ pid, ...(port === undefined ? {} : { port }) });
  };
  try {
    const bootSecret = `lgc_${randomBytes(32).toString('base64url')}`;
    child.stdin.write(encodePipeLine({ type: 'boot', v: 1, bootSecret }));

    const ready = await pipe.waitFor('ready', options.readyTimeoutMs ?? DEFAULT_READY_MS, () => ended);
    if (ready === undefined) {
      steps.add('握手：ready', false, ended ? `进程在 ready 之前就退出了（退出码 ${exitCode ?? 'null'}）` : '等不到 ready，超时');
      return await settle();
    }
    port = ready.port;
    const failedOnReady = ready.mode !== 'desktop' || ready.pid !== pid || ready.loginUrl !== undefined;
    steps.add('握手：ready', !failedOnReady, failedOnReady ? 'ready 的模式、进程号或登录地址不对（桌面模式不该有登录地址）' : `桌面模式，port=${ready.port} pid=${ready.pid}`);
    const components = await pipe.waitFor('components', options.componentsTimeoutMs ?? 10_000, () => ended);
    const notBuiltin = components?.report.components.filter((component) => !component.builtin).length ?? -1;
    steps.add('握手：components', notBuiltin === 0, components === undefined ? '没收到 components' : notBuiltin === 0 ? `组件 ${components.report.components.length} 个，全是产品自带` : `有 ${notBuiltin} 个组件不是产品自带`);

    // 3. Tie only 127.0.0.1: The whole of the process TCP The listening addresses are all starting with 127.0.0.1:
    try {
      const found = (await (options.listListeners ?? (() => listeners()))(pid)).filter((listener) => listener.pid === pid);
      const outside = found.filter((listener) => !listener.name.startsWith('127.0.0.1:'));
      steps.add('只绑 127.0.0.1', found.length > 0 && outside.length === 0, found.length === 0 ? '没有取到这个进程的监听' : outside.length === 0 ? `监听 ${found.length} 个，都在 127.0.0.1` : `有监听不在 127.0.0.1：${outside.map((listener) => listener.name).join('、')}`);
    } catch (error) {
      // Expected failure: lsof I can't get it. I'm not gonna report a failure.
      steps.add('只绑 127.0.0.1', false, `取不到监听：${error instanceof Error ? error.message : String(error)}`);
    }

    // 4. GET/ Return 200 and the pages in the bag.
    try {
      const response = await fetch(`http://127.0.0.1:${ready.port}/`);
      const body = Buffer.from(await response.arrayBuffer());
      steps.add('GET /', response.status === 200 && body.equals(expectedPage), `状态 ${response.status}，${body.equals(expectedPage) ? '内容与包里的 index.html 一致' : `内容与包里的 index.html 不一致（${body.length} 字节）`}`);
    } catch (error) {
      // Expected failure: failure to connect, one-step failure report.
      steps.add('GET /', false, `请求失败：${error instanceof Error ? error.message : String(error)}`);
    }

    // 5. stop: exit code 0; either you kill or you report failure by the process number.
    if (!ended) child.stdin.write(encodePipeLine({ type: 'stop', reason: 'user', graceMs: 5_000 }));
    await Promise.race([exited, delay(options.stopTimeoutMs ?? DEFAULT_STOP_MS)]);
    const stoppedInTime = ended;
    if (!stoppedInTime) await kill();
    steps.add('按 stop 退出', stoppedInTime && exitCode === 0, stoppedInTime ? `退出码 ${exitCode ?? 'null'}` : '超时没退出，已按进程号强杀');
    return await settle();
  } catch (error) {
    // Accidents other than expected failures (e.g. writing the wrong pipe): fail one step, finish one step, and make sure that the process is not left behind.
    steps.add('冒烟过程', false, `意外：${error instanceof Error ? error.message : String(error)}`);
    return await settle();
  }
}

export interface WindowSmokeResult { readonly status: 'waiting'; readonly reason: string; readonly todo: readonly string[] }

/**
 * Half of the shell window. Do not do it now: do it.Electron Open the real window and wait for the "experimental end" notice.
 * Time to do it: use Playwright It's...Electron Interface (Performance)local Package or process level (release Pack it up.app Check: Window shows up, handsshake complete,
 * service.info Readable, hello The frame components report all product belts, no residual process in the exfil and in the machine service.
 */
export function smokeShellWindow(): WindowSmokeResult {
  return {
    status: 'waiting',
    reason: '要起外壳、开真窗口：等“实验结束”的通知再做',
    todo: ['窗口出现', '本机服务握手完成', 'service.info 可读', 'hello 帧里的组件报告全是产品自带', '退出后外壳和本机服务都没有残留进程'],
  };
}

export function describeResult(result: SmokeResult): string[] {
  const lines = result.steps.map((step) => `${step.ok ? 'ok  ' : 'FAIL'} ${step.name}：${step.detail}`);
  lines.push(result.ok ? 'SMOKE PASS（不开窗口的一半；要起外壳窗口的一半等“实验结束”）' : 'SMOKE FAIL');
  return lines;
}

function parseCli(argv: readonly string[], cwd: string): { ok: true; app: string; dataDir: string | undefined; window: boolean } | { ok: false; reason: string } {
  let app: string | undefined;
  let dataDir: string | undefined;
  let window = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--window') window = true;
    else if (arg === '--app' || arg === '--data-dir') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) return { ok: false, reason: `${arg} 后面要跟路径` };
      if (arg === '--app') app = path.resolve(cwd, value);
      else dataDir = path.resolve(cwd, value);
      i += 1;
    } else return { ok: false, reason: `不认识的参数 ${arg}` };
  }
  if (app === undefined) return { ok: false, reason: '缺 --app <打好的 .app>' };
  if (dataDir !== undefined) {
    const rel = path.relative(path.join(repoRoot, 'out', 'tmp'), dataDir);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, reason: `数据目录 ${dataDir} 不在 out/tmp/ 下面（CR-15）` };
  }
  return { ok: true, app, dataDir, window };
}

const USAGE = '用法：node tools/dist/smoke/packaged.js --app <打好的 .app> [--data-dir out/tmp/<运行号>] [--window]';

export async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseCli(argv, process.cwd());
  if (!parsed.ok) {
    process.stderr.write(`${parsed.reason}\n${USAGE}\n`);
    return 2;
  }
  if (parsed.window) {
    const waiting = smokeShellWindow();
    process.stdout.write(`${[`SMOKE WAITING ${waiting.reason}`, ...waiting.todo.map((item) => `  待做：${item}`)].join('\n')}\n`);
    return 3;
  }
  const tmpRoot = path.join(repoRoot, 'out', 'tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const dataDir = parsed.dataDir ?? fs.mkdtempSync(path.join(tmpRoot, 'smoke-'));
  const result = await smokeService({ app: parsed.app, dataDir });
  process.stdout.write(`${describeResult(result).join('\n')}\n`);
  return result.ok ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
