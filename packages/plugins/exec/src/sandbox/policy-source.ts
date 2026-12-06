// 命令运行用的 PolicySource（command-run.ts 的接口）：每条进沙箱的命令启动前，向联网登记要一个代理端口，
// 再按 4.2 的默认策略表和四个设置算出这条命令的策略；运行结束时登记由命令运行调 net.end()。
// 路径在这里取成真实路径（平台清单里的 ${tmp} 等展开后、设置里的 ~ 展开后）；buildPolicy 本身不碰文件系统。
import type { SandboxPolicy, SandboxSupport } from '@product/contracts';
import type { PlatformManifest } from '@product/protocol';
import type { PolicyRequest, PolicySource } from '../command-run.js';
import { expandPathVariables } from '../env.js';
import type { FsWorkerPolicySource } from '../file-worker/executor.js';
import { denyReadEntries, expandHome } from '../locations.js';
import type { NetBroker } from '../net-broker.js';
import { resolveReal } from '../paths.js';
import { shellSnapshotLocation } from '../scratch.js';
import { buildPolicy, type ExecSettings, type PolicyInput } from './policy.js';

export interface SandboxPolicySourceDeps {
  manifest: PlatformManifest;
  machine: { home: string; dataDir: string; appRoot: string };
  /** 系统临时目录的真实路径。 */
  tempRoot: string;
  /** 取这一刻的四个设置（只对以后启动的运行生效，所以每条命令现取）。路径是用户写的原样，~ 在这里展开。 */
  settings(): ExecSettings;
  /** 启动时 probe() 的结果。 */
  support: SandboxSupport;
  broker: NetBroker;
}

/** 命令和文件工作进程共用的策略输入：路径都取成真实路径（平台清单里的 ${tmp} 等展开后、设置里的 ~ 展开后）。 */
function commonInput(deps: Omit<SandboxPolicySourceDeps, 'broker'>, context: PolicyRequest['context'], scratch: PolicyRequest['scratch']): Omit<PolicyInput, 'subject' | 'net'> {
  const { manifest, machine, tempRoot, support } = deps;
  const settings = deps.settings();
  const real = (path: string): string => resolveReal(path, machine.home).real;
  const variables = { home: machine.home, tmp: tempRoot, dataDir: machine.dataDir, appRoot: machine.appRoot };
  const tempWritable = [
    ...manifest.sandbox.tempWritable.map((template) => real(expandPathVariables(template, variables))),
    ...(support.userTempDir === undefined ? [] : [real(support.userTempDir)]),
  ];
  const unixSockets = settings.allowUnixSockets.flatMap((path) => {
    const found = resolveReal(expandHome(path, machine.home), machine.home);
    return found.exists ? [{ path: found.real, kind: found.kind === 'dir' ? 'dir' as const : 'file' as const }] : [];
  });
  return {
    boundary: context.boundary, workspace: context.workspace, scratchRoot: scratch.root,
    shellSnapshotDir: shellSnapshotLocation(tempRoot).dir, tempWritable,
    settings: { ...settings, denyRead: denyReadEntries(settings.denyRead, machine.home).map((entry) => entry.real) }, unixSockets, support,
  };
}

export class SandboxPolicySource implements PolicySource {
  readonly #deps: SandboxPolicySourceDeps;

  constructor(deps: SandboxPolicySourceDeps) {
    this.#deps = deps;
  }

  /** 不联网的命令策略（启动时取登录 shell 的环境、拍快照用，06 第 3.4 节）：同默认档，net 为 none，不向联网登记要端口。 */
  offlinePolicy(request: Pick<PolicyRequest, 'context' | 'scratch'>): SandboxPolicy {
    return buildPolicy({ subject: 'command', ...commonInput(this.#deps, request.context, request.scratch) });
  }

  async policyFor(request: PolicyRequest): ReturnType<PolicySource['policyFor']> {
    const { context, scratch, runId } = request;
    const common = commonInput(this.#deps, context, scratch);
    // 启动沙箱进程之前登记：进程一连上代理就找得到它属于哪次运行；之后任何一步失败都要把登记收回
    const net = await this.#deps.broker.begin({ agentId: context.agentId, rootTaskId: context.rootTaskId, runId, toolCallId: context.toolCallId });
    try {
      const policy = buildPolicy({ subject: 'command', ...common, net: { proxyPort: net.proxyPort, denyPorts: net.denyPorts } });
      return { policy, proxyPort: net.proxyPort, net };
    } catch (error) {
      net.end();
      throw error;
    }
  }
}

/** 文件工作进程的策略（06 第 4.2 节）：不联网、只能运行自己，所以不用联网登记；边界或设置一变，算出来的策略就跟着变（执行器据此换进程）。 */
export class SandboxFsWorkerPolicySource implements FsWorkerPolicySource {
  readonly #deps: Omit<SandboxPolicySourceDeps, 'broker'>;

  constructor(deps: Omit<SandboxPolicySourceDeps, 'broker'>) {
    this.#deps = deps;
  }

  policyFor(request: { context: PolicyRequest['context']; scratch: PolicyRequest['scratch'] }): Promise<SandboxPolicy> {
    return Promise.resolve(buildPolicy({ subject: 'fs_worker', ...commonInput(this.#deps, request.context, request.scratch) }));
  }
}
