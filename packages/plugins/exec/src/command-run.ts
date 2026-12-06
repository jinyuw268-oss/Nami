// Operation of a single order (06 Section 3.4, Section 4.5): enslaving environment shell Call, pass SandboxLauncher Start, read the output by saving, and leave a tail.
// Take a working folder and a working folder to outline the file changes and then stop the starter process at the time or when it is stopped.P1-20 Seriously, it's a double in the test.
// What's the sandbox strategy?ExecBoundary Where's the proxy port from?P1-20 There's only one thing I recognize here.PolicySource.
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
/** Orders not to withdraw, and when the third tranche does not extrapolate the intercept, the maximum time to wait before the results are determined (06 Section 4.4; Architect 2026-1112-2045 fixed, unchanged).*/
export const LATE_SETTLE_MS = 500;
const WRAPPER_LOST_MESSAGE = '命令可能已经运行，结果未知（运行它的包装进程中途没了，没有留下结果）。';
const TEXT_MIME = 'text/plain; charset=utf-8';
const STDERR_TAIL_CHARS = 32 * 1024;

/** runId Before asking the strategy, it's a set: the online registration is used, and the process is connected to the agent who will find which one to run.*/
export interface PolicyRequest { context: FsContext; cwd: string; scratch: ScratchLayout; runId: RunId }
/** Network registration for this operation: commands are taken from the results hosts () When running ends or starts fail end (Repeatable)*/
export interface RunNetwork { hosts(): readonly string[]; end(): void }
export interface PolicyPlan { policy: SandboxPolicy; proxyPort?: number; net?: RunNetwork }
/** Run in system sandbox (ctx.boundary.sandbox- Yes.enforce) only; proxy port is dropped when full ExecToolError ('sandbox_setup_failed'). */
export interface PolicySource { policyFor(request: PolicyRequest): Promise<PolicyPlan> }

/** 2nd tranche (resident)sandbox-watch: register every time you enter the sandbox before the operation starts, and the result is set to close.*/
export interface DenialWatch { track(runId: RunId, options: LinkContext): RunWatch }

export interface CommandRunDeps {
  launcher: SandboxLauncher;
  blobs: BlobStore;
  clock: Clock;
  ids: IdGenerator;
  manifest: PlatformManifest;
  /** The true path of the temporary directory of the system (the draft area is below it).*/
  tempRoot: string;
  machine: { home: string; dataDir: string; appRoot: string };
  /** Take the environmental background of each order (the environmental cover of the machine service is entered)shell The environment, get rid of it.env.drop). */
  baseEnv(): ReadonlyMap<string, string>;
  /** It's not until the photo is taken.*/
  snapshotFile(): string | undefined;
  policy: PolicySource;
  /** Discontinuation of process margins, default 3000 (06 Section 4.5).*/
  stopGraceMs?: number;
  /** 2nd: No; only 3rd.*/
  watch?: DenialWatch;
  /** The results were determined for the interception records only after the event was written, not converted to the application; the assembly area received ExecEvents. */
  reportLate?(context: FsContext, records: DenialRecord[]): void;
}

export interface StartedCommand {
  run: CommandRun;
  /** (a) The end of the complete output, after the order has been given; cmd_run The result is with it.*/
  summary: Promise<HeadAndTail>;
}

export interface StartOptions {
  /** Backstage process: no timeout, no file snapshot (06 Section 3.4 "backstage process" ).*/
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
    // Failure to get to the running: online registration back.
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
  // Tranche 2: Possible comparison of records launch It's still early to return, so register before startup; the unsandbox operation does not have this slot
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
    // No byte received: pending output file not submitted, deleted (Section 6.4 01)
    await stage.discard();
    // Sweep to token of this product (06 Section 4.5 step 0): no start, only location in the description
    if (error instanceof SecretInEnvError) throw new ExecToolError('secret_in_env', error.message);
    // Start failed (the rules were compiled, but the packaging process collapsed) and no back-runs were performed without rules (the rules were compiled)06b Section 10.1, as explained in the present section
    throw new ExecToolError('sandbox_setup_failed', error instanceof Error ? error.message : String(error));
  }

  const channel = new OutputChannel<{ stream: 'stdout' | 'stderr'; bytes: Uint8Array; at: EpochMs }>();
  const collector = new HeadTailCollector();
  let writing: Promise<unknown> = Promise.resolve();
  // 3rd numerator only looks at the end of the wrong output (4.4): leave the last paragraph, enough to find the hint and the path.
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
        // Intended failure: orders were terminated and cancelled in time.sleep To refuse to close the scene.
        return;
      }
      timedOut = true;
      await stopWith();
    };
    // The order is cancelled when the time is taken from the backstage; the stop is not at point (the result of the stop is that result Receiving)
    void watchTimeout();
  }

  let watchClosed = false;
  const finished = (async () => {
    const ended = await child.exited;
    if (ended.kind === 'setup_failed') {
      // The failure to start can only be known after the process has been withdrawn (in the outcome document)setupError, 06b Section 6.4: after completion sandbox_setup_failed No, no, no, no.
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
      // The packaging process is lost: targets are up, no outcome document, probably running, the results are unknown; neither "not running" nor "failure"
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
    // Third tranche (Section 4.4): 2nd tranche (Section 2.4)sandbox-watch, received at this point) uses it, no more 3rd tranches; no further output extrapolation;
    // No, the order failed again. We didn't stop it. We waited for the second to arrive late. It didn't mean it wasn't stopped. The record might not come.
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
    // No closing point (start failure, error): no more records of this operation, no late calls
    if (!watchClosed) watchRun?.release();
  });

  // When startup failed result I'm not going to do it.summary Still to the end of the story received before failure (backstage process not read summary It shouldn't be an unprocessed refusal)
  const summary = finished.then(() => collector.result(), () => collector.result());
  // Not for long: no one waits.result When the refusal is not pending; when its people receive the rejection
  void finished.then(() => undefined, () => { channel.end(); });
  const run: CommandRun = { runId, output: channel, stop: stopWith, result: finished };
  return { run, summary };
}
