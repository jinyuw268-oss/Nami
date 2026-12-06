// 包装进程中途没了的启动器替身：有“已启动”标记、没有结果文件，exited 给出 wrapperLost。
import type { LaunchRequest, RunExit, SandboxedProcess, SandboxLauncher, SandboxSupport } from '@product/contracts';
import { FAKE_SANDBOX_SUPPORT } from '@product/testkit';

export function lostLauncher(reaped: number, leftovers: { pid: number; command: string }[]): SandboxLauncher {
  const empty = async function* (): AsyncGenerator<Uint8Array> { /* 没有输出 */ };
  return {
    probe: (): Promise<SandboxSupport> => Promise.resolve(FAKE_SANDBOX_SUPPORT),
    launch: (request: LaunchRequest): Promise<SandboxedProcess> => {
      const exited: RunExit = { kind: 'exited', exitCode: null, signal: null, durationMs: 0, killed: 'no', sandbox: 'enforce', denials: [], leftovers, reaped, wrapperLost: true };
      return Promise.resolve({ runId: request.runId, stdout: empty(), stderr: empty(), exited: Promise.resolve(exited), stop: () => Promise.resolve() });
    },
  };
}

