// 过滤代理（06 第 4.3 节）对外的类型：装配处注入的几样东西。
// 认连接是哪次运行的（IdentifyConnection）由装配处给，代理不管怎么认；代理自己只管收到连接以后的事。
import type { ApprovalQueue, IdGenerator, Journal, Logger, PolicyEngine } from '@product/contracts';
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';

/** 一条连进代理的连接：从哪个监听端口（回环）连进来、对端是谁。 */
export interface ConnectionOrigin {
  readonly localPort: number;
  readonly remoteAddress: string;
  readonly remotePort: number;
}

/** 一次沙箱运行（一条命令）：代理拿它记联网的主机名，并在它们都结束时作废挂起的审批。 */
export interface ProxyRun {
  readonly runId: RunId;
  readonly toolCallId: ToolCallId;
  /** 这次运行结束时兑现（命令退出、被停止、超时都算）。 */
  readonly ended: Promise<void>;
  /** 经代理放行的主机名计入这次运行的联网记录，随工具结果交给运行时（06 第 4.3 节、第 14 节对 04 的要求）。 */
  recordHost(host: string): void;
}

/** 这条连接属于谁：哪个 Agent 在哪个根任务里，以及它此刻在沙箱里跑着的几次运行。 */
export interface ProxyOwner {
  readonly agentId: AgentId;
  readonly rootTaskId: TaskId;
  /** 此刻属于这个主体、还没结束的沙箱运行，按开始先后排，最早的在前；可以是空的（06 第 4.3 节“认到哪次调用”）。 */
  readonly runs: readonly ProxyRun[];
}

/** 注入：这条连接是哪次运行的。认不出（端口没分给任何人、已收回）返回 undefined，代理一律拒绝。 */
export type IdentifyConnection = (origin: ConnectionOrigin) => ProxyOwner | undefined;

/**
 * 注入：域名解析，返回这个名字的全部地址，按优先顺序。解析失败就拒绝（reject）。
 * 产品入口不传，用系统解析；只有开发入口（tools/dev-service.ts）传，供 ST-2.7 把测试域名解析到指定地址（06 第 4.3 节、11 第 3.3 节）。
 */
export type HostResolver = (host: string) => Promise<readonly string[]>;

/** 代理用到的审批与权限的那几个方法：PolicyEngine 整个传进来就满足。 */
export interface ProxyPolicy {
  decideSite: PolicyEngine['decideSite'];
  intercept: PolicyEngine['intercept'];
  readonly queue: Pick<ApprovalQueue, 'abandon'>;
}

export interface EgressProxyDeps {
  ids: IdGenerator;
  /** 写 sandbox.denied、sandbox.denial_resolved；盖章归执行记录（CR-10）。 */
  journal: Pick<Journal, 'append'>;
  policy: ProxyPolicy;
  identify: IdentifyConnection;
  log: Logger;
  resolve?: HostResolver;
  /**
   * exec.netAllowAll（06 第 4.2、4.3 节）：打开时，解析结果是公网地址的连接，判定回“先问”的当放行，回“拒绝”的照拒；
   * 本机、链路本地、内网地址照旧交给 05，不因这个开关放宽。05 的 decideSite 自己也按 netAllowAll 放行时，这里不会再遇到“先问”。
   */
  netAllowAll?: (owner: ProxyOwner) => boolean;
  /** 每个监听端口同时连着的连接数上限，超过的直接断开；默认 256。 */
  maxConnectionsPerPort?: number;
}
