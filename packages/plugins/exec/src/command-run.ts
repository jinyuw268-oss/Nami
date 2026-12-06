// 一次命令的运行（06 第 3.4 节、第 4.5 节）：拼环境和 shell 调用，经 SandboxLauncher 启动，边读输出边存、边留头尾，
// 前后各取一份工作文件夹快照列出文件变化，到时间或被停止就走启动器的停止流程。不起真沙箱：启动器由装配处给（P1-20 接真的，测试里是替身）。
// 沙箱策略怎么由 ExecBoundary 算出来、代理端口从哪来，是 P1-20 的事，这里只认一个 PolicySource。
import { open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type {
  BlobStore, Clock, CommandRun, CommandSpec, DenialRecord, FsContext, IdGenerator, RunResult, SandboxedProcess, SandboxLauncher, SandboxPolicy,
} from '@product/contracts';
import type { BlobRef, EpochMs, PlatformManifest, RunId } from '@product/protocol';
import { buildCommandEnv, shellInvocation } from './env.js';
import { ExecToolError } from './errors.js';
import { diffSnapshots, toFileEffects } from './file-changes.js';
import { HeadTailCollector, type HeadAndTail } from './output.js';
import { OutputChannel } from './output-channel.js';
import { inferDenials, outsideBoundary } from './sandbox/infer.js';
import { SecretInEnvError } from './sandbox/token-scan.js';
import type { RunWatch } from './sandbox/watch.js';
import type { LinkContext } from './sandbox/watched.js';
import { ensureScratch, scratchLayout, type ScratchLayout } from './scratch.js';
import { takeSnapshot } from './snapshot.js';

export const DEFAULT_TIMEOUT_SEC = 600;
export const MAX_TIMEOUT_SEC = 3600;
export const MAX_STDIN_BYTES = 1024 * 1024;
/** 命令非零退出、第 3 档又没推断出拦截时，定结果之前最多再等多久收第 2 档的记录（06 第 4.4 节；架构师 2026-11-12 20:45 定，不改）。 */
export const LATE_SETTLE_MS = 500;
const WRAPPER_LOST_MESSAGE = '命令可能已经运行，结果未知（运行它的包装进程中途没了，没有留下结果）。';
const TEXT_MIME = 'text/plain; charset=utf-8';
const STDERR_TAIL_CHARS = 32 * 1024;

/** runId 在问策略之前就定了：联网登记要用它，进程一连上代理就得找得到属于哪次运行（06 第 4.3 节）。 */
export interface PolicyRequest { context: FsContext; cwd: string; scratch: ScratchLayout; runId: RunId }
/** 这次运行的联网登记：命令运行在结果里取 hosts()，运行结束或启动失败时调 end()（可重复调）。 */
export interface RunNetwork { hosts(): readonly string[]; end(): void }
export interface PolicyPlan { policy: SandboxPolicy; proxyPort?: number; net?: RunNetwork }
/** 进系统沙箱的运行（ctx.boundary.sandbox 为 'enforce'）才问；代理端口用满时抛 ExecToolError('sandbox_setup_failed')。 */
export interface PolicySource { policyFor(request: PolicyRequest): Promise<PolicyPlan> }

/** 第 2 档（常驻的 sandbox-watch）：每次进沙箱的运行启动之前登记，结果定下时收口。 */
export interface DenialWatch { track(runId: RunId, options: LinkContext): RunWatch }

export interface CommandRunDeps {
  launcher: SandboxLauncher;
  blobs: BlobStore;
  clock: Clock;
  ids: IdGenerator;
  manifest: PlatformManifest;
  /** 系统临时目录的真实路径（草稿区放在它下面）。 */
  tempRoot: string;
  machine: { home: string; dataDir: string; appRoot: string };
  /** 取每条命令的环境底子（本机服务的环境盖上登录 shell 的环境，去掉 env.drop）。 */
  baseEnv(): ReadonlyMap<string, string>;
  /** 快照拍成了才有。 */
  snapshotFile(): string | undefined;
  policy: PolicySource;
  /** 停止流程的宽限，默认 3000（06 第 4.5 节）。 */
  stopGraceMs?: number;
  /** 第 2 档；没有（起不来、测试里）就只剩第 3 档。 */
  watch?: DenialWatch;
  /** 结果定下以后才到的拦截记录：只写事件，不转成申请；装配处接到 ExecEvents。 */
  reportLate?(context: FsContext, records: DenialRecord[]): void;
}

export interface StartedCommand {
  run: CommandRun;
  /** 完整输出的头尾，命令结束后才有；cmd_run 的结果用它。 */
  summary: Promise<HeadAndTail>;
}

export interface StartOptions {
  /** 后台进程：不设超时、不取文件快照（06 第 3.4 节“后台进程”）。 */
  background?: boolean;
}

function toBytes(text: string | undefined): Uint8Array | undefined {
  if (text === undefined) return undefined;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_STDIN_BYTES) throw new RangeError(`stdin 不超过 1 MB，实际 ${bytes.length} 字节`);
  return bytes;
}

export async function startCommand(deps: CommandRunDeps, spec: CommandSpec, context: FsContext, options: StartOptions = {}): Promise<StartedCommand> {
  const cwd = spec.cwd === undefined ? context.workspace : isAbsolute(spec.cwd) ? spec.cwd : join(context.workspace, spec.cwd);
  const scratch = scratchLayout(deps.tempRoot, context.agentId);
  await ensureScratch(scratch);
  const runId: RunId = deps.ids.next('run');
  const sandboxPlan = context.boundary.sandbox === 'enforce' ? await deps.policy.policyFor({ context, cwd, scratch, runId }) : undefined;
  try {
    return await launchCommand(deps, spec, context, options, { cwd, scratch, runId, sandboxPlan });
  } catch (error) {
    // 没走到运行就失败了：联网登记收回。走到运行的，登记在运行结束时收回
    sandboxPlan?.net?.end();
    throw error;
  }
}

interface LaunchPlan { cwd: string; scratch: ScratchLayout; runId: RunId; sandboxPlan: PolicyPlan | undefined }

async function launchCommand(
  deps: CommandRunDeps, spec: CommandSpec, context: FsContext, options: StartOptions, plan: LaunchPlan,
): Promise<StartedCommand> {
  const background = options.background === true;
  const { cwd, scratch, runId, sandboxPlan } = plan;
  const snapshotFile = deps.snapshotFile();
  const env = buildCommandEnv({
    base: deps.baseEnv(),
    env: deps.manifest.env,
    variables: { home: deps.machine.home, tmp: deps.tempRoot, dataDir: deps.machine.dataDir, appRoot: deps.machine.appRoot, scratch: scratch.root },
    ...(snapshotFile === undefined ? {} : { snapshotFile }),
    ...(sandboxPlan?.proxyPort === undefined ? {} : { proxyPort: sandboxPlan.proxyPort }),
  });
  const invocation = shellInvocation(deps.manifest.shell, spec.command, snapshotFile !== undefined);
  const stdin = toBytes(spec.stdin);
  const before = background ? undefined : await takeSnapshot(context.workspace);
  const stage = await deps.blobs.stage();
  const file = await open(stage.path, 'w', 0o600);
  // 第 2 档：记录可能比 launch 返回得还早，所以启动之前登记；不进沙箱的运行没有这一档
  const watchRun: RunWatch | undefined = sandboxPlan === undefined ? undefined : deps.watch?.track(runId, {
    protectedRoots: [deps.machine.dataDir, deps.machine.appRoot], writable: (target) => !outsideBoundary(target, sandboxPlan.policy),
  });
  let child: SandboxedProcess;
  try {
    child = await deps.launcher.launch({
      runId, program: invocation.program, args: invocation.args, cwd, sandbox: context.boundary.sandbox,
      ...(sandboxPlan === undefined ? {} : { policy: sandboxPlan.policy }),
      env, stdio: 'command', graceMs: deps.stopGraceMs ?? 3000, ...(stdin === undefined ? {} : { stdin }),
      subject: { kind: 'tool_call', toolCallId: context.toolCallId, agentId: context.agentId },
    });
  } catch (error) {
    watchRun?.release();
    await file.close();
    // 一个字节都没收到：暂存的输出文件不提交，删掉（01 第 6.4 节）
    await stage.discard();
    // 扫到本产品的令牌（06 第 4.5 节第 0 步）：没有启动，说明里只有位置
    if (error instanceof SecretInEnvError) throw new ExecToolError('secret_in_env', error.message);
    // 启动失败（规则编译不过、包装进程崩了）不退回不加规则运行（06b 第 10.1 节），原样说明原因
    throw new ExecToolError('sandbox_setup_failed', error instanceof Error ? error.message : String(error));
  }

  const channel = new OutputChannel<{ stream: 'stdout' | 'stderr'; bytes: Uint8Array; at: EpochMs }>();
  const collector = new HeadTailCollector();
  let writing: Promise<unknown> = Promise.resolve();
  // 第 3 档推断只看错误输出的结尾（4.4）：留最后一段，够找到提示和路径就行
  const stderrDecoder = new TextDecoder();
  let stderrTail = '';
  const pump = async (stream: 'stdout' | 'stderr', source: AsyncIterable<Uint8Array>): Promise<void> => {
    for await (const bytes of source) {
      if (stream === 'stderr') stderrTail = (stderrTail + stderrDecoder.decode(bytes, { stream: true })).slice(-STDERR_TAIL_CHARS);
      collector.append(bytes);
      channel.push({ stream, bytes, at: deps.clock.now() });
      writing = writing.then(() => file.write(bytes));
    }
  };
  const pumps = Promise.all([pump('stdout', child.stdout), pump('stderr', child.stderr)]);

  const timeoutAbort = new AbortController();
  let timedOut = false;
  const stopWith = (): Promise<void> => child.stop();
  if (!background) {
    const seconds = Math.min(spec.timeoutSec ?? DEFAULT_TIMEOUT_SEC, MAX_TIMEOUT_SEC);
    const watchTimeout = async (): Promise<void> => {
      try {
        await deps.clock.sleep(seconds * 1000, timeoutAbort.signal);
      } catch {
        // 预期失败：命令先结束，计时被取消，sleep 以拒绝收场
        return;
      }
      timedOut = true;
      await stopWith();
    };
    // 不等：计时在后台走，命令结束时取消；到点才去停（停的结果由 result 反映）
    void watchTimeout();
  }

  let watchClosed = false;
  const finished = (async () => {
    const ended = await child.exited;
    if (ended.kind === 'setup_failed') {
      // 启动失败只能在进程退出后才知道（结果文件里的 setupError，06b 第 6.4 节）：收尾后以 sandbox_setup_failed 拒绝，不当作命令跑过
      timeoutAbort.abort();
      await pumps;
      await writing;
      await file.close();
      channel.end();
      const received: BlobRef = await stage.commit(TEXT_MIME);
      throw new ExecToolError('sandbox_setup_failed', ended.error.message, received);
    }
    const exit: RunResult = ended;
    timeoutAbort.abort();
    await pumps;
    await writing;
    await file.close();
    channel.end();
    const outputRef: BlobRef = await stage.commit(TEXT_MIME);
    if (exit.wrapperLost === true) {
      // 包装进程中途没了：目标起来过、没有结果文件，可能已经运行，结果未知；不能报成“没运行”，也不能报成“失败”
      throw new ExecToolError('sandbox_wrapper_lost', WRAPPER_LOST_MESSAGE, outputRef, { reaped: exit.reaped, leftovers: exit.leftovers });
    }
    let changes = { created: [] as string[], modified: [] as string[], deleted: [] as string[], complete: false };
    if (before !== undefined) {
      const after = await takeSnapshot(context.workspace);
      const diff = diffSnapshots(before.stamps, after.stamps);
      const absolute = (relative: string): string => join(context.workspace, ...relative.split('/'));
      const effects = toFileEffects(diff, absolute);
      changes = {
        created: effects.filter((effect) => effect.op === 'create').map((effect) => effect.path),
        modified: effects.filter((effect) => effect.op === 'modify').map((effect) => effect.path),
        deleted: effects.filter((effect) => effect.op === 'delete').map((effect) => effect.path),
        complete: diff.complete && !before.truncated && !after.truncated,
      };
    }
    // 三档来源（06 第 4.4 节）：第 2 档（sandbox-watch，到这一刻收到的）有就用它，不再叠第 3 档；没有再从输出推断；
    // 推断也没有、命令又失败了（不是被我们停掉的），才等一小会儿收第 2 档晚到的。等不到不表示没被拦：记录可能整条不来，结果里就是没有这一项
    const inGroup = sandboxPlan !== undefined && !timedOut;
    const seen = [...exit.denials, ...(watchRun?.records() ?? [])];
    const inferred = !inGroup || seen.length > 0 ? [] : inferDenials({
      exitCode: exit.exitCode, stderr: stderrTail, patterns: deps.manifest.sandbox.denialPatterns, cwd, home: deps.machine.home,
      ignore: [invocation.program], policy: sandboxPlan.policy, at: deps.clock.now(),
    });
    if (inGroup && seen.length === 0 && inferred.length === 0 && exit.exitCode !== 0 && exit.killed === 'no') await watchRun?.settle(LATE_SETTLE_MS);
    let collected = [...exit.denials];
    if (watchRun !== undefined) {
      collected = [...exit.denials, ...watchRun.close((late) => { deps.reportLate?.(context, late); })];
      watchClosed = true;
    }
    const denials = collected.length > 0 || !inGroup ? collected : inferred;
    return {
      exitCode: exit.exitCode, signal: exit.signal, killed: exit.killed, timedOut, durationMs: exit.durationMs, outputRef, denials,
      networkHosts: [...(sandboxPlan?.net?.hosts() ?? [])], sandbox: exit.sandbox, leftovers: exit.leftovers, reaped: exit.reaped, effects: changes,
    };
  })().finally(() => {
    sandboxPlan?.net?.end();
    // 没走到收口（启动失败、收尾出错）：不再收这次运行的记录，也不会有迟到的来叫
    if (!watchClosed) watchRun?.release();
  });

  // 启动失败时 result 拒绝，summary 仍给失败前收到的头尾（后台进程不读 summary，它不该成为未处理的拒绝）
  const summary = finished.then(() => collector.result(), () => collector.result());
  // 不等：没人等 result 时（后台进程自己退出前就失败）拒绝不算未处理；等它的人照样收到拒绝
  void finished.then(() => undefined, () => { channel.end(); });
  const run: CommandRun = { runId, output: channel, stop: stopWith, result: finished };
  return { run, summary };
}
