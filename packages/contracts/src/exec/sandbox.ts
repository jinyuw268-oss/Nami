// 沙箱策略、执行边界与沙箱启动器（06 第 4 节）：位置 sandbox（受保护，02 第 5.1 节）的 SandboxLauncher。
// 策略由辅助程序的包装用法翻译成各系统的沙箱规则（06b 第 6、10 节）；数据目录由辅助程序强制不可读写，调用方去不掉。
import type { ActorRef, AgentId, ApprovalMode, EpochMs, PluginId, RunId, ToolCallId } from '@product/protocol';
import type { SandboxSupport } from './wrapper.js';

export interface SandboxPolicy {
  v: 1;
  read:
    /** 默认：全部可读，只列不可读的位置（数据目录由辅助程序强制加，这里放 exec.denyRead）。 */
    | { mode: 'all_except'; deny: PathRule[] }
    /** 只读这些，外加运行所需的系统位置；首版没有主体用它（插件不进沙箱），留给以后。 */
    | { mode: 'only'; allow: PathRule[] };
  /** 只有这些可写，其余一律不可写。 */
  write: PathRule[];
  /** 可写范围里仍只读的子路径（06 第 4.2 节的自动执行配置、shell 设置快照）。 */
  writeDeny?: PathRule[];
  /** 同上，按路径模式写的（任何一层的.git/hooks、.git/config）。 */
  writeDenyPatterns?: PathPattern[];
  /** proxy：只连得上自己的代理端口（06 第 4.3 节）；exec.netAllowAll 打开时也是这一种，放宽的是代理。 */
  net: { mode: 'none' } | { mode: 'proxy'; proxyPort: number; loopback: Loopback };
  /** 放行连接的 Unix 套接字（设置 exec.allowUnixSockets）；默认一个也不放。 */
  unixSockets?: PathRule[];
  exec: { mode: 'any' } | { mode: 'initial_only' } | { mode: 'allow'; paths: PathRule[] };
  /** 尽力而为，见 06b 第 10 节。 */
  limits?: { wallSeconds?: number; processes?: number; memoryBytes?: number };
}

export type Loopback =
  /** 默认：回环上只连得上自己的代理端口，不能监听。 */
  | 'proxy_only'
  /** 设置 exec.allowLocalBinding 打开：能监听、能连回环端口，只拒这几个（本产品的端口和别的 Agent 的代理端口）。 */
  | { denyPorts: number[] };

/** path 是规范化后的真实路径（06 第 3.1 节）。 */
export interface PathRule { path: string; subtree: boolean }
/** root 是规范化后的真实路径，按字面认；pattern 是 root 下的相对模式，只认 `**`（任意层）和 `*`（一段里任意个字符）。 */
export interface PathPattern { root: string; pattern: string }

/** 执行边界（06 第 4.2 节）：由 05 的 PolicyEngine.boundaryFor 给出，决定用默认策略表的哪一行、额外可写哪些路径。 */
export interface ExecBoundary {
  /** 05 的类型；决定用表的哪一行。 */
  mode: ApprovalMode;
  /** none：完全放开档，或这次调用是批准过的沙箱外运行；文件工具调用恒为 enforce，完全放开档除外。 */
  sandbox: 'enforce' | 'none';
  /** 由授权（本次任务内、以后都）得到的额外可写路径；sandbox 为 none 时不用。 */
  extraWritable: PathRule[];
  /** 只用于 exec.denyRead 的例外：批准过读你自己禁读的某个位置。 */
  extraReadable: PathRule[];
  /**
 * 文件工具获批“只这一次”的工作文件夹外写（fs_outside、auto_exec_config）多出来的可写位置，是用户批准的那个对象。
 * 只对 boundaryFor 带的那个 toolCallId 这一次调用有效：文件工具据此另起一次性的文件工作进程（可写 = 常驻的加上这几条），做完就退；
 * 常驻的文件工作进程边界不变、不重启（06 第 3.2 节）。没带 toolCallId、不是文件工具、没有这样的批准时没有这一项；sandbox 为 none 时也没有。
*/
  onceWritable?: PathRule[];
  /** 同上，读你自己禁读的位置（exec.denyRead）获批“只这一次”多出来的可读位置。 */
  onceReadable?: PathRule[];
}

/** 草稿区的查看与清空（06 第 4.2 节）；08 的 scratch.status、scratch.clear 调它。 */
export interface ScratchAdmin {
  /** 每次现算，不缓存。 */
  status(agentId: AgentId): Promise<{ bytes: number; files: number }>;
  /** 返回删掉的字节数；写 sandbox.scratch_cleared。 */
  clear(agentId: AgentId, actor: ActorRef): Promise<{ bytes: number }>;
}

export interface SandboxLauncher {
  /** 本机支持哪些机制（06b 第 6.1 节）。 */
  probe(): Promise<SandboxSupport>;
  launch(req: LaunchRequest): Promise<SandboxedProcess>;
}

export interface LaunchRequest {
  runId: RunId;
  program: string; args: string[]; cwd: string;
  /** none：不进系统沙箱，没有任何规则。 */
  sandbox: 'enforce' | 'none';
  /** sandbox 为 enforce 时必有，为 none 时不许有。 */
  policy?: SandboxPolicy;
  /** 目标进程只看到这些变量（06 第 3.4 节）。 */
  env: Record<string, string>;
  /** command：标准输入写完即关；channel：长期双向（文件工作进程、插件、MCP）。 */
  stdio: 'command' | 'channel';
  stdin?: Uint8Array;
  /** 停止时的宽限，默认 3000；在启动时定，交给包装进程（06b 第 6.2 节 LaunchSpec.graceMs），之后不能按次改。 */
  graceMs?: number;
  subject:
    | { kind: 'tool_call'; toolCallId: ToolCallId; agentId: AgentId }
    | { kind: 'fs_worker'; agentId: AgentId }
    | { kind: 'plugin'; pluginId: PluginId }
    | { kind: 'mcp_server'; serverId: string };
}

export interface SandboxedProcess {
  readonly runId: RunId;
  readonly stdout: AsyncIterable<Uint8Array>;
  readonly stderr: AsyncIterable<Uint8Array>;
  /** 只有 channel。 */
  readonly stdin?: WritableStream<Uint8Array>;
  /** 先请它退出，宽限到了再强杀；宽限在启动时由 LaunchRequest.graceMs 定，不能按次改（06 第 4.5 节）。 */
  stop(): Promise<void>;
  /** 永不拒绝：启动失败（包装进程报的 setupError、没留下结果文件）是正常结果里的一种，给出 setup_failed；没人等它也不会让进程因未处理的拒绝退出（06 第 4.5 节）。 */
  readonly exited: Promise<RunExit>;
}

/** 进程怎么结束的（06 第 4.5 节）。launch 返回前就能发现的失败照旧直接拒绝，不走这里。 */
export type RunExit =
  | ({ kind: 'exited' } & RunResult)
  | { kind: 'setup_failed'; error: SandboxSetupError };

export type SandboxSetupErrorCode = 'bad_spec' | 'unsupported_policy' | 'spawn_failed' | 'sandbox_failed';

/** 包装进程的 setupError（06b 第 6.4 节），或包装进程没留下可用的结果文件（sandbox_failed）。contracts 只有类型，认的时候按 name 判断。 */
export interface SandboxSetupError extends Error {
  readonly name: 'SandboxSetupError';
  readonly code: SandboxSetupErrorCode;
}

export interface RunResult {
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  killed: 'no' | 'graceful' | 'forced';
  sandbox: 'enforce' | 'none';
  /** 06 第 4.4 节第 2、3 档：兑现时已收到的；晚到的只写事件。 */
  denials: DenialRecord[];
  /** 停止时按父子链查到、不在进程组里还活着的后代；只报告、不结束。 */
  leftovers: { pid: number; command: string }[];
  /** 主进程退出后组里还活着、被一并结束的进程个数（06 第 4.5 节第 3a 步）。 */
  reaped: number;
  /** 目标起来过、包装进程中途没了，没有结果文件：目标可能已经运行，结果未知（06 第 4.5 节第 5 步）。 */
  wrapperLost?: true;
}

export interface DenialRecord { op: 'read' | 'write' | 'net' | 'exec'; target: string; via: 'os_log' | 'inferred'; at: EpochMs }
