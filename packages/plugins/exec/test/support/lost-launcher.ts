// The starter double that was lost in the packaging process: "Started" tag, no outcome document, exited Give wrapperLost.
import type { LaunchRequest, RunExit, SandboxedProcess, SandboxLauncher, SandboxSupport } from '@product/contracts';
import { FAKE_SANDBOX_SUPPORT } from '@product/testkit';

export function lostLauncher(reaped: number, leftovers: { pid: number; command: string }[]): SandboxLauncher {
  const empty = async function* (): AsyncGenerator<Uint8Array> { /* No output*/ };
  return {
    probe: (): Promise<SandboxSupport> => Promise.resolve(FAKE_SANDBOX_SUPPORT),
    launch: (request: LaunchRequest): Promise<SandboxedProcess> => {
      const exited: RunExit = { kind: 'exited', exitCode: null, signal: null, durationMs: 0, killed: 'no', sandbox: 'enforce', denials: [], leftovers, reaped, wrapperLost: true };
      return Promise.resolve({ runId: request.runId, stdout: empty(), stderr: empty(), exited: Promise.resolve(exited), stop: () => Promise.resolve() });
    },
  };
}

