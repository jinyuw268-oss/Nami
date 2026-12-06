// 启动时取登录 shell 的环境、拍 shell 设置快照用的 ProbeRunner（shell-environment.ts 只认这个接口）：
// 经沙箱启动器按默认档策略运行、不联网、有超时（06 第 3.4 节）。登录 shell 会读你的 .zshrc 之类，里面什么都可能有，所以不在沙箱外跑。
import type { Clock, FsContext, IdGenerator, SandboxLauncher } from '@product/contracts';
import { ensureScratch, scratchLayout } from '../scratch.js';
import type { SandboxPolicySource } from '../sandbox/policy-source.js';
import type { ProbeRequest, ProbeResult, ProbeRunner } from '../shell-environment.js';

export interface LauncherProbeDeps {
  launcher: SandboxLauncher;
  policy: Pick<SandboxPolicySource, 'offlinePolicy'>;
  ids: IdGenerator;
  clock: Clock;
  /** 系统临时目录的真实路径；探测在它下面的一个专用草稿区里运行。 */
  tempRoot: string;
}

/** 探测专用的草稿区名字（草稿区的目录名按 Agent 标识取，探测不属于任何 Agent，用一个不会和标识撞的名字）。 */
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
        // 预期失败：命令先结束，计时被取消；别的失败照常抛出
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
      // 预期失败：启动失败（辅助程序、策略）不是错误，环境只用本机服务自己的（shell-environment.ts 的约定）
      return { ok: false, stdout: new Uint8Array(0) };
    }
  }
}
