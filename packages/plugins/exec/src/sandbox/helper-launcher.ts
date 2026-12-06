// SandboxLauncher The real realization of the right to life (Section 4.5, 06, 06b Section 6: Use of supporting procedures sandbox-run Start target. Use it.sandbox-probe The machine's got something to support.
// ♪ Doing the thing: putting ♪LaunchRequest (a) Synthetic input (subsequently followed by target) in the initial description of the packaging process; standard output of the packaging process, where standard error is the objective;
// Read <Data Catalogue > / after the packaging process has been withdrawn exec/runs/<runId>/result.json Got it.RunResult...in the outcome document setupError It's a failure to start.
// The failure to start is known only after the packaging process has been withdrawn (no signal of the start success), so launch () The process of return exited Give {kind: 'setup_failed♪ (bands)SandboxSetupError),
// exited Never refuse (no one will wait to get this service out); no back to unruly running (06b Section 10.1: No ancillary programs found spawn The failure of the government is not a matter of right.launch Directly reject.
// Interpretation of the outcome document (A/AC.254/5/Add.1)06b Section 6.4: Yes result.json Whichever is the case; neither file = target is missing and the startup failed; only started.json"I can't solve it."
// = The packaging process is gone and the target may have been operational: wrapperLost, check the process numbers in the marker and start time before removing the process group of the orphan (orphans.ts), the directory is kept; started.json.tmp-:: Neglect.
// Not done: violation record (schedule 2)sandbox-watch Here, here.command-run In the middle of the results, here.denials The third is still in the same box.command-run In.
// Step 0 (06 Section 4.5): the command line and the environment have its own tokens not to be activated, so that SecretInEnvError Reject token-scan.ts)
// Command, file work process, plugin, MCP The servers are all here, and the caller is not cleaning.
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

/** After the packaging process is out, wait for the output pipe to end itself; the children of the process group who escape from the process group will end up with it.*/
export const DEFAULT_DRAIN_MS = 200;

export type SetupErrorCode = SandboxSetupErrorCode;

/** Failed to start packing process: setupError or the packaging process leaves no available outcome document...command-run Map sandbox_setup_failed. */
export class SandboxSetupError extends Error {
  override readonly name = 'SandboxSetupError' as const;
  readonly code: SetupErrorCode;

  constructor(code: SetupErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface HelperLauncherDeps {
  /** Auxiliary (Appliced)product-helper) path; as applied, release, location packaging/macos/bundle.json It's...layout.helper. */
  helperPath: string;
  /** Real path to the data directory; packaging process in <Data directory>/exec/runs/<runId>/ Write Results.*/
  dataDir: string;
  /** The process number of the machine service; the packaging process monitors it, and it ends the whole tree without it.*/
  servicePid: number;
  clock: Clock;
  /** It's not in the request.graceMs Time-use allowance, default 3000. Packaging process is obtained in the startup instructions, and it can't be changed.*/
  graceMs?: number;
  drainMs?: number;
  /** The packaging process was not followed by a reconciliation of orphans; the default reading system ps...the test changes.*/
  processes?: ProcessProbe;
  /** This is the service.watch: When it's too late probe ()detection Get it out of there.os_log Let's show them there's no system log.*/
  watchState?: () => 'ready' | 'unavailable' | 'other';
  /** Zero to the token of this product, hand over position (without value) and assemble writing before refusing to do so secret.leak_blocked- I'm sorry.*/
  reportLeak?(subject: LaunchRequest['subject'], fields: readonly TokenField[]): Promise<void>;
}

type Piped = ChildProcessByStdio<Writable, Readable, Readable>;

function startWrapper(helperPath: string, subcommand: 'sandbox-run' | 'sandbox-probe'): Promise<Piped> {
  return new Promise((resolve, reject) => {
    // The packaging process does not itself require environmental variables; target environment is described by the start-up
    const child = spawn(helperPath, [subcommand], { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
    child.once('error', (error) => { reject(new SandboxSetupError('spawn_failed', `${helperPath}：${error.message}`)); });
    child.once('spawn', () => { resolve(child); });
  });
}

/** The other end of the pipe is closed (read the description of the packaging process, exit without reading standard input)EPIPE It was not a mistake, the outcome was stated in the outcome document; the other mistakes were set aside as usual.*/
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
    // Intended failure: Packaging process lost before results were written (not even operational number recognized at startup), by caller markdown by "started"
    return undefined;
  }
  const checked = parseJson(text, wrapperResultSchema);
  // The entire operating directory is only lost when the outcome document is read; the unreadable (the sign "started" inside is still visible and easy to check)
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
    // exited Never reject:#settle♪ And the failures in it all come to fruition ♪setup_failed
    this.exited = new Promise<RunExit>((resolve) => {
      child.once('exit', (code) => {
        // Different: Results resolve Here.exited
        void this.#settle(code, streamsEnded, deps).then(resolve, (error: unknown) => {
          // The end itself was unexpected (failures outside the outcome document): the harvest was the same setup_failed, exited No, I don't.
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

  /** No outcome document available: "Start" tag: no tag = no; yes (no decomposition or calculation) = the target may have been run and the results unknown.*/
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
    // sandbox-watch There is no system log in this file when you can't get up (06b Section 6.5: Only systems directly report errors and extrapolate from outputs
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
