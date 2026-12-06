// 辅助程序的包装用法（06b 第 6 节）：本机服务把 LaunchSpec 写成一行 JSON 送进包装进程的标准输入，
// 包装进程把 WrapperResult 写进 <数据目录>/exec/runs/<runId>/result.json；违规记录由常驻的 sandbox-watch 收（6.5 节）。
import type { EpochMs, RunId } from '@product/protocol';
import type { SandboxPolicy, SandboxSetupErrorCode } from './sandbox.js';

/** probe() 的结果（06b 第 6.1 节）。 */
export interface SandboxSupport {
  /** 只用于显示和记录，例如 "sandbox-exec/base-v1"。 */
  mechanism: string;
  /** exec.netAllowAll 也走 proxy，放宽在代理里做。 */
  netModes: ('none' | 'proxy')[];
  /** 能否只放行到自己的代理端口。 */
  proxyOnlyLoopback: boolean;
  /** 能否放行回环、只拒绝指定的端口；不支持时 exec.allowLocalBinding 不能开。 */
  loopbackDenyPorts: boolean;
  /** 能否按路径放行 Unix 套接字（exec.allowUnixSockets）。 */
  unixSocketAllow: boolean;
  /** 能否在可写目录里拒绝写子路径和路径模式（V-10-9）；不支持时 06 不下发 writeDeny、writeDenyPatterns。 */
  writeDeny: boolean;
  /** 是否支持 read.mode='only'。 */
  readAllowList: boolean;
  execRestriction: boolean;
  detection: ('os_error' | 'os_log' | 'inferred')[];
  limits: ('wall' | 'processes' | 'memory')[];
  /** 系统给本用户的临时目录的真实路径；并进可写的系统临时目录（06b 第 9 节 tempWritable）。 */
  userTempDir?: string;
}

/** 启动说明（06b 第 6.2 节）。 */
export interface LaunchSpec {
  v: 1;
  runId: RunId;
  program: string;
  args: string[];
  cwd: string;
  /** none：不调系统沙箱、没有任何规则，只做进程组、监护、收尸和结果文件。 */
  sandbox: 'enforce' | 'none';
  /** 路径已规范化；sandbox 为 enforce 时必有，为 none 时不许有。 */
  policy?: SandboxPolicy;
  /** 目标进程只看到这些变量。 */
  env: Record<string, string>;
  /** enforce 时包装进程强制加上“不可读写”；两种都把结果写到 dataDir/exec/runs/<runId>/。 */
  dataDir: string;
  /** 监视它，它不在了就结束整棵树。 */
  servicePid: number;
  /** 停止时的宽限，默认 3000。 */
  graceMs: number;
}

/** 结果文件（06b 第 6.4 节）。 */
export interface WrapperResult {
  v: 1;
  runId: RunId;
  setupError?: { code: SandboxSetupErrorCode; message: string };
  pid?: number;
  startedAt?: EpochMs;
  endedAt: EpochMs;
  exitCode: number | null;
  signal: string | null;
  killed: 'no' | 'graceful' | 'forced';
  trigger?: 'stop' | 'parent_gone' | 'wall_limit';
  sandbox: 'enforce' | 'none';
  /** 停止时查到的、不在进程组里还活着的后代；只报告。 */
  leftovers: { pid: number; command: string }[];
  /** 主进程退出后组里还活着、被一并结束的进程个数；没有为 0。 */
  reaped: number;
  /** enforce 时如 "sandbox-exec/base-v1"，none 时 "none"。 */
  mechanism: string;
}

/**
 * “已启动”标记 <数据目录>/exec/runs/<runId>/started.json（06b 第 6.4 节）：包装进程起目标的那一刻写下。
 * 结果文件不见了时：没有标记是没起来（setup_failed）；有标记是起来过、包装进程中途没了（RunResult.wrapperLost）。
*/
export interface StartedMarker {
  v: 1;
  runId: RunId;
  /** 目标的主进程号，也是它的进程组号；enforce 时是 sandbox-exec 的进程号，它随后换成目标程序，进程号不变。 */
  pid: number;
  /** 包装进程启动目标之前取的墙钟时间；结果文件里的 startedAt 是同一个值。 */
  startedAt: EpochMs;
}

/** sandbox-watch 交来的一条违规记录（06b 第 6.5 节）。 */
export interface WatchedDenial {
  /** 规则里的运行标记；认不出标记的记录丢弃。 */
  runId: RunId;
  /** forbidden-link-priv 算 write；signal、lsopen 记 exec，mach-lookup、sysctl 一类记 read（06 第 4.4 节）。 */
  op: 'read' | 'write' | 'net' | 'exec';
  /** 系统给的原始操作名，如 "file-write-create"、"mach-lookup"。 */
  operation: string;
  /** 路径、服务名；对外连接只有端口，没有目标地址。 */
  target: string;
  pid: number;
  at: EpochMs;
}

/** sandbox-watch 标准错误上的生命周期行（06b 第 6.5 节）；日志流不可用时它以退出码 69 退出。ms 是从起来到就绪的毫秒数。 */
export type WatchLifecycle = { watch: 'ready'; logPid: number; ms: number } | { watch: 'error'; message: string };
