// 打包后应用的进程级冒烟（11 第 9.3 节第 9 步；12 的 P1-24“冒烟通过”）。分两半：
//  · 不开窗口的一半（这里做完了）：用包里附带的 Node 起包里的本机服务（临时数据目录，只绑 127.0.0.1），照外壳的做法写 boot 行，
//    等 ready 和 components，GET / 回 200 和包里 ui 的 index.html，再按 stop 退出（退出码 0），按进程号核对没有残留。
//  · 要起外壳窗口的一半（窗口出现、service.info 可读、hello 帧的组件报告、退出后外壳和服务都没有残留）：留在 smokeShellWindow，
//    要开真窗口、起 Electron，等“实验结束”的通知才做；现在调用只回 waiting，不起任何东西。
// 输出里没有登录码、启动口令、窗口地址：ready 只记端口和进程号（SR-43）。
// 用法：node tools/dist/smoke/packaged.js --app out/app/Product.app [--data-dir out/tmp/<运行号>] [--window]
// 退出码：0 不开窗口的一半全过；1 有一步没过；2 参数不对；3 --window：要开窗口的一半还没做（等实验结束）。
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
  /** 打好的 .app。 */
  app: string;
  /** 临时数据目录（要在 out/tmp/ 下，CR-15）；不存在会建。 */
  dataDir: string;
  /** 等 ready 的最长时间，默认 30 秒；超时就按进程号结束它。 */
  readyTimeoutMs?: number;
  /** 等 components 的最长时间，默认 10 秒。 */
  componentsTimeoutMs?: number;
  /** 发 stop 以后等退出的最长时间，默认 15 秒。 */
  stopTimeoutMs?: number;
  /** 取本用户的 TCP 监听，测试里可换掉；默认用 lsof。 */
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
    // 预期失败：进程已经不在（ESRCH）；别的用户的进程也会失败，但被测进程是自己起的。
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

/** 管道上读行：只留 protocol 认得的消息，认不得的整行丢掉，不记内容。 */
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

  /** 等到某一类消息出现，或到时间、或 done 返回真（进程已经结束）。 */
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

  // 1. 包里的平台清单、附带的 Node、本机服务、页面都在（路径都相对应用包，清单里不许是绝对路径，打包时已核对）。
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
    // 预期失败：包里没有平台清单或读不了，下面按一步失败报告。
    return stop('平台清单', `读不了 ${manifestPath}：${error instanceof Error ? error.message : String(error)}`);
  }
  const indexFile = path.join(uiDir, 'index.html');
  const missing = [nodePath, servicePath, indexFile].filter((file) => !fs.existsSync(file));
  if (!steps.add('包里的东西', missing.length === 0, missing.length === 0 ? '附带的 Node、本机服务、页面都在' : `不在：${missing.map((file) => path.relative(app, file)).join('、')}`)) return result();
  const expectedPage = fs.readFileSync(indexFile);

  // 2. 用包里的 Node 起包里的本机服务，参数同外壳（08 第 9.3 节）；环境只带 PATH，不继承别的。
  // HOME 指到数据目录里的空目录：本机服务启动时在沙箱里起登录 shell 取环境（06 第 3.4 节），不让它读你自己的 shell 配置。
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
    // 预期失败：起不来或杀不掉；结果由下面等不到 ready 来报告。
    ended = true;
    pipe.wake();
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text: string) => pipe.push(text));
  child.stderr.resume(); // 内容不读不记（里面可能有路径），只是不让管道塞满。
  child.stdin.on('error', () => undefined); // 预期失败：进程先退出了，写入报 EPIPE；结果由别的步骤报告。
  const kill = async (): Promise<void> => {
    if (!ended) child.kill('SIGKILL');
    await exited;
  };

  let port: number | undefined;
  // 收尾：不管前面怎么了，都按进程号结束它，再核对没有残留。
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

    // 3. 只绑 127.0.0.1：这个进程的全部 TCP 监听地址都以 127.0.0.1: 开头。
    try {
      const found = (await (options.listListeners ?? (() => listeners()))(pid)).filter((listener) => listener.pid === pid);
      const outside = found.filter((listener) => !listener.name.startsWith('127.0.0.1:'));
      steps.add('只绑 127.0.0.1', found.length > 0 && outside.length === 0, found.length === 0 ? '没有取到这个进程的监听' : outside.length === 0 ? `监听 ${found.length} 个，都在 127.0.0.1` : `有监听不在 127.0.0.1：${outside.map((listener) => listener.name).join('、')}`);
    } catch (error) {
      // 预期失败：lsof 取不到，按一步失败报告，不当成“没有监听”。
      steps.add('只绑 127.0.0.1', false, `取不到监听：${error instanceof Error ? error.message : String(error)}`);
    }

    // 4. GET / 回 200 和包里的页面。
    try {
      const response = await fetch(`http://127.0.0.1:${ready.port}/`);
      const body = Buffer.from(await response.arrayBuffer());
      steps.add('GET /', response.status === 200 && body.equals(expectedPage), `状态 ${response.status}，${body.equals(expectedPage) ? '内容与包里的 index.html 一致' : `内容与包里的 index.html 不一致（${body.length} 字节）`}`);
    } catch (error) {
      // 预期失败：连不上，按一步失败报告。
      steps.add('GET /', false, `请求失败：${error instanceof Error ? error.message : String(error)}`);
    }

    // 5. stop：退出码 0；不退就按进程号强杀并报失败。
    if (!ended) child.stdin.write(encodePipeLine({ type: 'stop', reason: 'user', graceMs: 5_000 }));
    await Promise.race([exited, delay(options.stopTimeoutMs ?? DEFAULT_STOP_MS)]);
    const stoppedInTime = ended;
    if (!stoppedInTime) await kill();
    steps.add('按 stop 退出', stoppedInTime && exitCode === 0, stoppedInTime ? `退出码 ${exitCode ?? 'null'}` : '超时没退出，已按进程号强杀');
    return await settle();
  } catch (error) {
    // 预期失败之外的意外（比如写管道抛错）：记成一步失败，照样走收尾，保证不留进程。
    steps.add('冒烟过程', false, `意外：${error instanceof Error ? error.message : String(error)}`);
    return await settle();
  }
}

export interface WindowSmokeResult { readonly status: 'waiting'; readonly reason: string; readonly todo: readonly string[] }

/**
 * 要起外壳窗口的一半。现在不做：要起 Electron、开真窗口，等“实验结束”的通知。
 * 做的时候：用 Playwright 的 Electron 接口（local 包）或进程级（release 包）起 .app，核对：窗口出现、本机服务握手完成、
 * service.info 可读、hello 帧里的组件报告全是产品自带、退出后外壳和本机服务都没有残留进程（11 第 9.3 节第 9 步）。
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
