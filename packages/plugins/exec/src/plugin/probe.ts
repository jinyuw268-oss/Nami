// Login on startup shell Environment, shoot.shell Set up the snapshot.ProbeRunner (shell-environment.ts Only this interface:
// Run via sandbox starter as default slot policy, unconnected, timed out (06 Section 3.4). Login shell I'll read you.zshrc And so, there's nothing in it, so don't run out of the sandbox.
import type { Clock, FsContext, IdGenerator, SandboxLauncher } from '@product/contracts';
import { ensureScratch, scratchLayout } from '../scratch.js';
import type { SandboxPolicySource } from '../sandbox/policy-source.js';
import type { ProbeRequest, ProbeResult, ProbeRunner } from '../shell-environment.js';

export interface LauncherProbeDeps {
  launcher: SandboxLauncher;
  policy: Pick<SandboxPolicySource, 'offlinePolicy'>;
  ids: IdGenerator;
  clock: Clock;
  /** The real path of the temporary catalogue of systems; detection of a dedicated draft area below it.*/
  tempRoot: string;
}

/** The name of the draft area is the only one that is available for detection.Agent Marked, detected, not any.Agent With a name that won't hit the mark.*/
const PROBE_SCRATCH = '_probe';

export class LauncherProbeRunner implements ProbeRunner {
  readonly #deps: LauncherProbeDeps;

  constructor(deps: LauncherProbeDeps) {
    this.#deps = deps;
  }

  async run(request: ProbeRequest): Promise<ProbeResult> {
    const { launcher, clock, ids } = this.#deps;
    const scratch = scratchLayout(this.#deps.tempRoot, PROBE_SCRATCH);
    await ensureScratch(scratch);
    const agentId = ids.next('agt');
    const toolCallId = ids.next('tcl');
    const context: FsContext = {
      agentId, rootTaskId: ids.next('tsk'), toolCallId, workspace: scratch.root,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] },
    };
    try {
      const child = await launcher.launch({
        runId: ids.next('run'), program: request.program, args: request.args, cwd: scratch.root, sandbox: 'enforce',
        policy: this.#deps.policy.offlinePolicy({ context, scratch }), env: request.env, stdio: 'command',
        subject: { kind: 'tool_call', toolCallId, agentId },
      });
      const chunks: Uint8Array[] = [];
      const collect = async (source: AsyncIterable<Uint8Array>, keep: boolean): Promise<void> => {
        for await (const bytes of source) if (keep) chunks.push(bytes);
      };
      const reading = Promise.all([collect(child.stdout, true), collect(child.stderr, false)]);
      const abort = new AbortController();
      const timer = clock.sleep(request.timeoutMs, abort.signal).then(() => child.stop(), (cause: unknown) => {
        // Expected failure: orders terminated and timed; other failures dropped as usual
        if (!abort.signal.aborted) throw cause;
      });
      const ended = await child.exited;
      abort.abort();
      await timer;
      await reading;
      const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      return { ok: ended.kind === 'exited' && ended.exitCode === 0, stdout: bytes };
    } catch {
      // Expected failure: failure to start (backer, strategy) is not an error, the environment is serving itself (in-house)shell-environment.ts of the Convention)
      return { ok: false, stdout: new Uint8Array(0) };
    }
  }
}
