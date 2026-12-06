// SandboxLauncher 的真实现（06 第 4.5 节、06b 第 6 节）：用辅助程序的 sandbox-run 启动目标，用 sandbox-probe 报本机支持什么。
// 做的事：把 LaunchRequest 拼成启动说明写进包装进程的标准输入（后面接着目标的标准输入）；包装进程的标准输出、标准错误就是目标的；
// 包装进程退出后读 <数据目录>/exec/runs/<runId>/result.json 得到 RunResult。结果文件里有 setupError（或没有结果文件）就是启动失败。
// 启动失败只能在包装进程退出后才知道（启动成功没有信号），所以 launch() 返回的进程的 exited 给出 { kind: 'setup_failed' }（带 SandboxSetupError），
// exited 永不拒绝（没人等的拒绝会让本机服务进程退出）；不会退回不加规则运行（06b 第 10.1 节）；找不到辅助程序这类 spawn 本身的失败，launch 直接拒绝。
// 结果文件的读法（06b 第 6.4 节）：有 result.json 以它为准；两个文件都没有 = 目标没起来，按启动失败；只有 started.json（解析不了也算）
// = 包装进程中途没了、目标可能已经运行：wrapperLost，先核对标记里的进程号和启动时间再把孤儿的进程组收掉（orphans.ts），运行目录留着查；.started.json.tmp-* 忽略。
// 不做：违规记录（第 2 档由常驻的 sandbox-watch 收，在 command-run 里并进结果，这里 denials 恒为空），第 3 档推断也在 command-run 里做。
// 第 0 步（06 第 4.5 节）：命令行和环境里有本产品自己的令牌就不启动，以 SecretInEnvError 拒绝（token-scan.ts）
// 命令、文件工作进程、插件、MCP 服务器都经这里起，调用方不另扫。
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Writable, type Readable } from 'node:stream';
import type {
  Clock, LaunchRequest, RunExit, SandboxedProcess, SandboxLauncher, SandboxSetupErrorCode, SandboxSupport, WrapperResult,
} from '@product/contracts';
import { parseJson, type RunId } from '@product/protocol';
import { BytePipe } from './byte-pipe.js';
import { RESULT_FILE, readStartedMarker } from './marker.js';
import { psProbe, reapOrphan, type ProcessProbe } from './orphans.js';
import { SecretInEnvError, productTokenFields, type TokenField } from './token-scan.js';
import { DEFAULT_GRACE_MS, buildLaunchSpec, sandboxSupportSchema, wrapperResultSchema } from './wire.js';

/** 包装进程退出后，再等输出管道自己结束的时间；逃出进程组的后代攥着管道时靠它收尾。 */
export const DEFAULT_DRAIN_MS = 200;

export type SetupErrorCode = SandboxSetupErrorCode;

/** 包装进程的启动失败：setupError，或包装进程没留下可用的结果文件。装配处和 command-run 映射成 sandbox_setup_failed。 */
export class SandboxSetupError extends Error {
  override readonly name = 'SandboxSetupError' as const;
  readonly code: SetupErrorCode;

  constructor(code: SetupErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface HelperLauncherDeps {
  /** 辅助程序（product-helper）的路径；随应用发布，位置见 packaging/macos/bundle.json 的 layout.helper。 */
  helperPath: string;
  /** 数据目录的真实路径；包装进程在 <数据目录>/exec/runs/<runId>/ 写结果。 */
  dataDir: string;
  /** 本机服务的进程号；包装进程监视它，它不在了就结束整棵树。 */
  servicePid: number;
  clock: Clock;
  /** 请求里没给 graceMs 时用的宽限，默认 3000。包装进程在启动说明里拿到，之后改不了。 */
  graceMs?: number;
  drainMs?: number;
  /** 包装进程没了以后核对孤儿用；默认读系统的 ps。测试里换。 */
  processes?: ProcessProbe;
  /** 本机服务的 watch：起不来时 probe() 的 detection 里去掉 os_log，让上面知道没有系统日志这一档。 */
  watchState?: () => 'ready' | 'unavailable' | 'other';
  /** 第 0 步扫到本产品的令牌时，拒绝之前先交出位置（不带值），装配处写 secret.leak_blocked；不该拒绝。 */
  reportLeak?(subject: LaunchRequest['subject'], fields: readonly TokenField[]): Promise<void>;
}

type Piped = ChildProcessByStdio<Writable, Readable, Readable>;

function startWrapper(helperPath: string, subcommand: 'sandbox-run' | 'sandbox-probe'): Promise<Piped> {
  return new Promise((resolve, reject) => {
    // 包装进程自己不需要环境变量；目标的环境由启动说明给
    const child = spawn(helperPath, [subcommand], { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
    child.once('error', (error) => { reject(new SandboxSetupError('spawn_failed', `${helperPath}：${error.message}`)); });
    child.once('spawn', () => { resolve(child); });
  });
}

/** 管道的另一头先关了（包装进程读完说明、目标不读标准输入就退出）时写会 EPIPE，这不是错误，结果由结果文件说明；别的错误照常抛。 */
function ignoreBrokenPipe(error: NodeJS.ErrnoException): void {
  if (error.code !== 'EPIPE') throw error;
}

function endOf(stream: Readable): Promise<void> {
  return new Promise((resolve) => { stream.once('close', () => { resolve(); }); });
}

async function readResult(dataDir: string, runId: RunId): Promise<WrapperResult | undefined> {
  const dir = join(dataDir, 'exec', 'runs', runId);
  let text: string;
  try {
    text = await readFile(join(dir, RESULT_FILE), 'utf8');
  } catch {
    // 预期失败：包装进程在写结果之前就没了（读不到启动说明时连运行号都不认得），由调用方按“已启动”标记分情况
    return undefined;
  }
  const checked = parseJson(text, wrapperResultSchema);
  // 结果文件读得出才收掉整个运行目录；读不出的留着（里面的“已启动”标记还要看，也方便查）
  if (checked.ok) await rm(dir, { recursive: true, force: true });
  return checked.ok ? checked.value : undefined;
}

class HelperProcess implements SandboxedProcess {
  readonly runId: RunId;
  readonly stdout = new BytePipe();
  readonly stderr = new BytePipe();
  readonly stdin?: WritableStream<Uint8Array>;
  readonly exited: Promise<RunExit>;
  readonly #child: Piped;
  readonly #sandbox: 'enforce' | 'none';
  #done = false;

  constructor(child: Piped, request: LaunchRequest, deps: HelperLauncherDeps, head: string) {
    this.runId = request.runId;
    this.#child = child;
    this.#sandbox = request.sandbox;
    child.stdin.on('error', ignoreBrokenPipe);
    child.stdout.on('data', (chunk: Uint8Array) => { this.stdout.push(chunk); });
    child.stderr.on('data', (chunk: Uint8Array) => { this.stderr.push(chunk); });
    const streamsEnded = Promise.all([endOf(child.stdout), endOf(child.stderr)]).then(() => undefined);
    child.stdin.write(head);
    if (request.stdio === 'channel') {
      this.stdin = Writable.toWeb(child.stdin);
    } else {
      child.stdin.end(request.stdin);
    }
    // exited 永不拒绝：#settle 里的失败都收成 setup_failed
    this.exited = new Promise<RunExit>((resolve) => {
      child.once('exit', (code) => {
        // 不等：结果经 resolve 交给 exited
        void this.#settle(code, streamsEnded, deps).then(resolve, (error: unknown) => {
          // 收尾本身出了意外（读结果文件之外的失败）：照样收成 setup_failed，exited 不拒绝
          this.#done = true;
          resolve({ kind: 'setup_failed', error: new SandboxSetupError('sandbox_failed', `收尾包装进程的结果时出错：${error instanceof Error ? error.message : String(error)}`) });
        });
      });
    });
  }

  async #settle(code: number | null, streamsEnded: Promise<void>, deps: HelperLauncherDeps): Promise<RunExit> {
    const result = await readResult(deps.dataDir, this.runId);
    const lost = result === undefined ? await this.#lostRun(deps) : undefined;
    const drain = new AbortController();
    try {
      await Promise.race([streamsEnded, deps.clock.sleep(deps.drainMs ?? DEFAULT_DRAIN_MS, drain.signal)]);
    } finally {
      drain.abort();
      this.stdout.end();
      this.stderr.end();
      this.#child.stdout.destroy();
      this.#child.stderr.destroy();
    }
    this.#done = true;
    if (lost !== undefined) return lost;
    if (result === undefined) return { kind: 'setup_failed', error: new SandboxSetupError('sandbox_failed', `包装进程退出了（退出码 ${code ?? '无'}），没有留下可用的结果文件`) };
    if (result.setupError !== undefined) return { kind: 'setup_failed', error: new SandboxSetupError(result.setupError.code, result.setupError.message) };
    return {
      kind: 'exited', exitCode: result.exitCode, signal: result.signal, killed: result.killed, sandbox: result.sandbox,
      durationMs: result.startedAt === undefined ? 0 : Math.max(0, result.endedAt - result.startedAt),
      denials: [], leftovers: result.leftovers, reaped: result.reaped,
    };
  }

  /** 没有可用的结果文件：看“已启动”标记。没有标记 = 没起来（调用方按启动失败）；有（解析不了也算）= 目标可能已经运行，结果未知。 */
  async #lostRun(deps: HelperLauncherDeps): Promise<RunExit | undefined> {
    const read = await readStartedMarker(deps.dataDir, this.runId);
    if (read.state === 'none') return undefined;
    const outcome = read.state === 'ok'
      ? await reapOrphan(read.marker, { probe: deps.processes ?? psProbe(deps.clock), clock: deps.clock, graceMs: deps.graceMs ?? DEFAULT_GRACE_MS })
      : { reaped: 0, leftovers: [] };
    return {
      kind: 'exited', exitCode: null, signal: null, killed: 'no', sandbox: this.#sandbox,
      durationMs: read.state === 'ok' ? Math.max(0, deps.clock.now() - read.marker.startedAt) : 0,
      denials: [], leftovers: outcome.leftovers, reaped: outcome.reaped, wrapperLost: true,
    };
  }

  async stop(): Promise<void> {
    if (!this.#done) this.#child.kill('SIGTERM');
    await this.exited;
  }
}

export class HelperSandboxLauncher implements SandboxLauncher {
  readonly #deps: HelperLauncherDeps;

  constructor(deps: HelperLauncherDeps) {
    this.#deps = deps;
  }

  async probe(): Promise<SandboxSupport> {
    const child = await startWrapper(this.#deps.helperPath, 'sandbox-probe');
    child.stdin.end();
    const chunks: Uint8Array[] = [];
    child.stdout.on('data', (chunk: Uint8Array) => { chunks.push(chunk); });
    child.stderr.resume();
    const code = await new Promise<number | null>((resolve) => { child.once('close', resolve); });
    const text = Buffer.concat(chunks).toString('utf8');
    const checked = parseJson(text, sandboxSupportSchema);
    if (code !== 0 || !checked.ok) throw new SandboxSetupError('sandbox_failed', `sandbox-probe 没有给出可用的结果（退出码 ${code ?? '无'}）`);
    // sandbox-watch 起不来时没有系统日志这一档（06b 第 6.5 节）：只剩系统直接报错和从输出推断
    if (this.#deps.watchState?.() === 'unavailable') return { ...checked.value, detection: checked.value.detection.filter((tier) => tier !== 'os_log') };
    return checked.value;
  }

  async launch(request: LaunchRequest): Promise<SandboxedProcess> {
    const leaked = productTokenFields(request);
    if (leaked.length > 0) {
      await this.#deps.reportLeak?.(request.subject, leaked);
      throw new SecretInEnvError(leaked);
    }
    if (request.sandbox === 'enforce' && request.policy === undefined) throw new SandboxSetupError('bad_spec', 'sandbox 为 enforce 时必须带 policy');
    if (request.sandbox === 'none' && request.policy !== undefined) throw new SandboxSetupError('bad_spec', 'sandbox 为 none 时不许带 policy');
    const spec = buildLaunchSpec({ request, dataDir: this.#deps.dataDir, servicePid: this.#deps.servicePid, graceMs: request.graceMs ?? this.#deps.graceMs ?? DEFAULT_GRACE_MS });
    const child = await startWrapper(this.#deps.helperPath, 'sandbox-run');
    return new HelperProcess(child, request, this.#deps, `${JSON.stringify(spec)}\n`);
  }
}
