// 命令联网的登记（06 第 4.3 节）：一次沙箱运行开始前，给（Agent、根任务）分一个专用的代理端口、在代理那边登记这次运行；
// 运行结束时登记作废，到那时放行过的主机名交给工具结果（ToolOutcome.netHosts）。
// 这里只接线，不碰 proxy/ 里的文件（归 F3）：端口池和运行登记由装配处建好传进来。
// 端口什么时候收回（根任务结束、Agent 离开任务）不在这里：那是装配处听任务事件调 pool.release、pool.releaseTask 的事。
import type { IdentifyConnection, ProxyPortPool, ProxyRuns } from './proxy/index.js';
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';
import { ExecToolError } from './errors.js';

export interface NetRunStart {
  agentId: AgentId;
  rootTaskId: TaskId;
  runId: RunId;
  toolCallId: ToolCallId;
}

/** 一次运行的联网登记。 */
export interface NetLease {
  /** 这次运行的专用代理端口：进沙箱策略的 net.proxyPort，也进代理变量。 */
  readonly proxyPort: number;
  /** 池里别的 Agent 的代理端口加本产品自己的端口：exec.allowLocalBinding 打开时进 loopback.denyPorts。 */
  readonly denyPorts: readonly number[];
  /** 到现在放行过的主机名，按第一次出现的先后，不重复。 */
  hosts(): readonly string[];
  /** 运行结束（退出、被停止、超时、启动失败都调）；重复调用没有副作用。 */
  end(): void;
}

export interface NetBroker {
  /** 在启动沙箱进程之前调。端口池用满时抛 ExecToolError('sandbox_setup_failed')，说明写“同时干活的 Agent 太多”（06 第 4.3 节）。 */
  begin(start: NetRunStart): Promise<NetLease>;
}

export const POOL_EXHAUSTED_MESSAGE = '同时干活的 Agent 太多，暂时没有空的代理端口，请稍后再试';

export class ProxyNetBroker implements NetBroker {
  readonly #pool: ProxyPortPool;
  readonly #runs: ProxyRuns;
  readonly #productPorts: () => readonly number[];

  /** productPorts：本产品自己监听的端口（本机服务、界面），回环放开时也要拒绝。 */
  constructor(pool: ProxyPortPool, runs: ProxyRuns, productPorts: () => readonly number[] = () => []) {
    this.#pool = pool;
    this.#runs = runs;
    this.#productPorts = productPorts;
  }

  async begin(start: NetRunStart): Promise<NetLease> {
    const got = await this.#pool.acquire(start.agentId, start.rootTaskId);
    if (!got.ok) throw new ExecToolError('sandbox_setup_failed', POOL_EXHAUSTED_MESSAGE);
    // 先登记再启动：进程一连上代理就找得到它属于哪次运行
    const handle = this.#runs.begin(start);
    const denyPorts = [...new Set([...this.#pool.denyPortsFor(got.port), ...this.#productPorts()])].filter((port) => port !== got.port).sort((a, b) => a - b);
    return { proxyPort: got.port, denyPorts, hosts: () => handle.hosts(), end: () => { handle.end(); } };
  }
}

/** EgressProxy 的 identify：连进来的端口分给了谁，再找这个主体此刻在跑的运行（端口没分出去、已收回返回 undefined，代理一律拒绝）。 */
export function identifyByPort(pool: ProxyPortPool, runs: ProxyRuns): IdentifyConnection {
  return (origin) => {
    const holder = pool.whoHas(origin.localPort);
    return holder === undefined ? undefined : runs.ownerOf(holder.agentId, holder.rootTaskId);
  };
}
