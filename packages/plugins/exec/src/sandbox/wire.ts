// 本机服务和包装程序之间的格式（06b 第 6 节）：启动说明（写进 sandbox-run 的标准输入）、结果文件、sandbox-probe 的输出。
// 结果文件和 probe 输出是别的进程写的，进来先过一遍校验，不合格当包装程序出了问题。
import type { LaunchRequest, LaunchSpec, SandboxSupport, StartedMarker, WrapperResult } from '@product/contracts';
import {
  array, boolean, integer, literal, object, oneOf, optional, string, union, id, type Schema,
} from '@product/protocol';

/** 启动说明里 graceMs 的默认值（06b 第 6.2 节）。 */
export const DEFAULT_GRACE_MS = 3000;

export interface SpecInput {
  request: LaunchRequest;
  dataDir: string;
  servicePid: number;
  graceMs: number;
}

/** LaunchRequest 到启动说明：policy 只在 enforce 时带（06b 第 6.2 节：none 时不许有）。 */
export function buildLaunchSpec(input: SpecInput): LaunchSpec {
  const { request } = input;
  return {
    v: 1, runId: request.runId, program: request.program, args: request.args, cwd: request.cwd, sandbox: request.sandbox,
    ...(request.sandbox === 'enforce' && request.policy !== undefined ? { policy: request.policy } : {}),
    env: request.env, dataDir: input.dataDir, servicePid: input.servicePid, graceMs: input.graceMs,
  };
}

const nullableInteger: Schema<number | null> = union(integer(), literal(null));
const nullableString: Schema<string | null> = union(string(), literal(null));

export const wrapperResultSchema: Schema<WrapperResult> = object({
  v: literal(1),
  runId: id('run'),
  setupError: optional(object({ code: oneOf(['bad_spec', 'unsupported_policy', 'spawn_failed', 'sandbox_failed']), message: string() })),
  pid: optional(integer({ min: 0 })),
  startedAt: optional(integer({ min: 0 })),
  endedAt: integer({ min: 0 }),
  exitCode: nullableInteger,
  signal: nullableString,
  killed: oneOf(['no', 'graceful', 'forced']),
  trigger: optional(oneOf(['stop', 'parent_gone', 'wall_limit'])),
  sandbox: oneOf(['enforce', 'none']),
  leftovers: array(object({ pid: integer({ min: 0 }), command: string() })),
  reaped: integer({ min: 0 }),
  mechanism: string(),
});

/** “已启动”标记（06b 第 6.4 节）：包装进程起目标的那一刻写下；跟结果文件一样是别的进程写的，进来先校验。 */
export const startedMarkerSchema: Schema<StartedMarker> = object({
  v: literal(1), runId: id('run'), pid: integer({ min: 0 }), startedAt: integer({ min: 0 }),
});

export const sandboxSupportSchema: Schema<SandboxSupport> = object({
  mechanism: string(),
  netModes: array(oneOf(['none', 'proxy'])),
  proxyOnlyLoopback: boolean(),
  loopbackDenyPorts: boolean(),
  unixSocketAllow: boolean(),
  writeDeny: boolean(),
  readAllowList: boolean(),
  execRestriction: boolean(),
  detection: array(oneOf(['os_error', 'os_log', 'inferred'])),
  limits: array(oneOf(['wall', 'processes', 'memory'])),
  userTempDir: optional(string()),
});
