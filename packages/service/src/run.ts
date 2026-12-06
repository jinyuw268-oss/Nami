// 本机服务进程的一生（08 第 9.1 至 9.5 节；02 第 7.2 节）：参数 → 通道（桌面模式先等 boot）→ starting 各阶段 → 装配根启动 →
// 本机接口开始监听 → ready（单独运行带第一个登录码）→ components → 等 stop 或信号 → stopping → 关本机接口 → 装配根停止。
// 标准输入输出、真实的时钟和随机数都从 ServiceIo、ServiceSources 进来，这里没有一处直接碰 process（入口在 main.ts）。
import type { BuiltinPlugin, Clock, IdGenerator, LocalApi, Random } from '@product/contracts';
import type { WorkspaceCheck } from '@product/exec';
import { Channel, type ChannelProblem, type Kernel, type OwnerAdmin } from '@product/kernel';
import {
  API_VERSION, coreEventCatalog, encodePipeLine, JOURNAL_WRITE_FAILED, SERVICE_EXIT, serviceExitCodeFor, STANDALONE_LOGIN_CODE_TTL_SEC, STOP_DEFAULT_GRACE_MS,
  type ComponentsReport,
  type EpochMs, type FailedCode, type PipeStopReason, type StreamTransport,
} from '@product/protocol';
import { scratchPort } from './assembly/scratch-port.js';
import { parseServiceArgs, type ServiceArgs } from './args.js';
import { gatewayPlugin } from './gateway-plugin.js';
import type { HostWiring } from './host/host.js';
import { ServiceStartError, startService, type RunningService } from './service.js';

export interface ServiceIo {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly pid: number;
  /** 标准输入连着终端吗（08 第 9.4 节）。 */
  readonly stdinIsTerminal: boolean;
  /** 标准输出：管道消息，每条一行。 */
  write(text: string): void;
  /** 标准错误：给人看的文字。 */
  notice(text: string): void;
  onInput(chunk: (text: string) => void, end: () => void): void;
  onSignal(handler: () => void): void;
  /** 写入失败即停（01 第 6.5 节）：立即以这个码结束进程。 */
  exit(code: number): never;
}

export interface ServiceSources {
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
}

/** 组装生产清单要的：执行记录写不进去时的回调（builtin.journal 的 onWriteFailed）、启动参数、本机接口的地址（监听之前是空表）。 */
export interface ServiceHooks {
  onWriteFailed(error: Error): void;
  readonly args: ServiceArgs;
  endpoints(): { host: string; port: number }[];
}

export interface ServiceSetup {
  /** 生产清单（不含 builtin.gateway：它要端口和组件报告，由这里装）；开发入口另加替身。 */
  plugins(hooks: ServiceHooks): readonly BuiltinPlugin[];
  version: string;
  projectionVersion: string;
  /** 只有开发入口给：装配根起来以后、本机接口开始监听之前调一次（如把脚本化假模型设成默认模型）。 */
  afterStart?(kernel: Kernel): Promise<void>;
  /** 建任务时检查工作文件夹（06 第 3.1 节）；world 是执行记录这一刻的推算（设置要现读）。不给就不查（只装一部分插件的测试）。 */
  checkWorkspace?(hooks: ServiceHooks): (path: string, world: unknown) => WorkspaceCheck;
}

/** 暂定：没引入 ws 依赖，服务端愿意给的推送传输按优先顺序只有这两种（08 第 8.5、8.6 节）。 */
const TRANSPORTS: readonly StreamTransport[] = ['sse', 'poll'];

const SERVICE_FAILED_CODE: Readonly<Record<ServiceStartError['stage'], FailedCode>> = { assembly: 'assembly_invalid', kernel: 'internal' };

export async function runService(io: ServiceIo, sources: ServiceSources, setup: ServiceSetup): Promise<number> {
  const parsed = parseServiceArgs(io.argv, io.cwd);
  if (!parsed.ok) {
    io.write(encodePipeLine({ type: 'failed', code: 'bad_arguments', message: parsed.problem }));
    io.notice(parsed.problem);
    return serviceExitCodeFor('bad_arguments');
  }
  const { args } = parsed;
  let api: LocalApi | undefined;
  let stopRequested: (request: { reason: PipeStopReason; graceMs: number }) => void = () => undefined;
  const stopped = new Promise<{ reason: PipeStopReason; graceMs: number }>((resolve) => { stopRequested = resolve; });
  const stopping = new AbortController();
  const channel = new Channel({
    mode: args.mode, clock: sources.clock, write: (text) => io.write(text), notice: (text) => io.notice(text), hasTerminal: io.stdinIsTerminal,
    handlers: {
      mintLoginCode: async ({ holder, ttlMs }) => {
        if (api === undefined) throw new Error('本机接口还没开始监听');
        return api.mintLoginCode({ holder, ttlSec: Math.ceil(ttlMs / 1000) });
      },
      stop: (request) => stopRequested(request),
      problem: (problem) => io.notice(describe(problem)),
    },
  });
  io.onInput((text) => channel.feed(text), () => channel.inputClosed());
  io.onSignal(() => stopRequested({ reason: 'signal', graceMs: 0 }));

  const fail = (code: FailedCode, message: string): number => {
    channel.startup.failed(code, message);
    io.notice(`本机服务没能启动（${code}）：${message}`);
    return serviceExitCodeFor(code);
  };

  let bootSecret: string | undefined;
  if (args.mode === 'desktop') {
    const boot = await channel.awaitBoot();
    if (!boot.ok) return fail('boot_secret_missing', `标准输入的第一行不是 boot（${boot.reason}）`);
    bootSecret = boot.bootSecret;
  }

  let service: RunningService | undefined;
  const onWriteFailed = (error: Error): void => {
    channel.startup.failed(JOURNAL_WRITE_FAILED.code, error.message);
    io.notice(`执行记录写不进去，本机服务停止：${error.message}`);
    io.exit(SERVICE_EXIT.writeFailed);
  };
  const components = (): ComponentsReport => {
    if (service === undefined) throw new Error('装配根还没启动完，没有组件报告');
    return service.components();
  };
  let startedAt: EpochMs | undefined;
  let admin: OwnerAdmin | undefined;
  let workspaceCheck: ((path: string, world: unknown) => WorkspaceCheck) | undefined;
  const host: HostWiring = {
    components,
    secrets: () => service?.kernel.slot('secrets'),
    models: () => service?.kernel.slot('models'),
    policy: () => service?.kernel.slot('policy'),
    orchestrator: () => service?.kernel.slot('orchestrator'),
    admin: () => {
      if (service === undefined) return undefined;
      admin ??= service.kernel.ownerAdmin({ mode: args.mode, confirm: (ask) => channel.ownerConfirm(ask) });
      return admin;
    },
    dialogs: () => channel,
    checkWorkspace: (path, world) => workspaceCheck?.(path, world) ?? { ok: true, real: path },
    scratch: () => scratchPort.admin,
    background: (label, run) => {
      // 不等：命令已经回了 202，做完以后它自己写事件；失败只给坐在旁边的人看，停服务也不等它
      void run(stopping.signal).catch((error: unknown) => {
        io.notice(`${label}没做完：${error instanceof Error ? error.message : String(error)}`);
      });
    },
    info: () => {
      if (startedAt === undefined) throw new Error('本机接口还没开始监听，不该有 service.info');
      return {
        version: setup.version, apiVersion: API_VERSION, mode: args.mode, startedAt, projectionVersion: setup.projectionVersion,
        catalogVersion: coreEventCatalog.version, transports: [...TRANSPORTS],
      };
    },
    stop: () => { stopRequested({ reason: 'user', graceMs: STOP_DEFAULT_GRACE_MS }); },
  };
  let port: number | undefined;
  const endpoints = (): { host: string; port: number }[] => (port === undefined ? [] : [{ host: '127.0.0.1', port }]);
  try {
    const hooks: ServiceHooks = { onWriteFailed, args, endpoints };
    const plugins = [...setup.plugins(hooks), gatewayPlugin({
      version: setup.version, projectionVersion: setup.projectionVersion, host,
      ...(args.port === undefined ? {} : { port: args.port }), uiDir: args.uiDir,
    })];
    workspaceCheck = setup.checkWorkspace?.(hooks);
    service = await startService({
      dataDir: args.dataDir, ...(args.assemblyPath === undefined ? {} : { assemblyPath: args.assemblyPath }),
      plugins, version: setup.version, mode: args.mode, projectionVersion: setup.projectionVersion, ...sources,
      onLogError: (error) => io.notice(`日志写不进去：${error.message}`),
      onPhase: (phase) => channel.startup.starting(phase),
    });
  } catch (error) {
    if (error instanceof ServiceStartError) return fail(SERVICE_FAILED_CODE[error.stage], error.message);
    throw error;
  }
  await setup.afterStart?.(service.kernel);

  channel.startup.starting('listening');
  const gateway = service.kernel.slot('gateway');
  if (gateway === undefined) {
    await service.stop('shell');
    return fail('internal', '本机接口位置没有担任者');
  }
  let listening: { apiVersion: number; port: number };
  try {
    listening = await gateway.start({ dataDir: args.dataDir, mode: args.mode });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EADDRINUSE')) throw error;
    // 预期失败：--port 给的端口被占了。
    await service.stop('shell');
    return fail('port_unavailable', `端口 ${String(args.port)} 已被占用`);
  }
  api = gateway;
  port = listening.port;
  startedAt = sources.clock.now();
  if (bootSecret === undefined) {
    const first = await gateway.mintLoginCode({ holder: 'window', ttlSec: STANDALONE_LOGIN_CODE_TTL_SEC });
    channel.startup.ready({ ...listening, pid: io.pid, startedAt, firstLoginCode: first.code });
  } else {
    await gateway.registerBootSecret(bootSecret);
    channel.startup.ready({ ...listening, pid: io.pid, startedAt });
  }
  channel.startup.components(service.components());

  const request = await stopped;
  stopping.abort();
  channel.startup.stopping(request.reason);
  await stopInOrder(gateway, service, request.reason);
  return SERVICE_EXIT.ok;
}

/**
 * 停止的顺序与各段的上限（08 第 9.5 节）：先关监听器，等没处理完的请求固定用 gateway 自己的 2 秒、不接管道或 service.stop 带的宽限；
 * 整个停止过程的宽限（默认 10 秒，到点外壳强制结束）里剩下的时间留给停插件、停内核、写结束事件。
*/
export async function stopInOrder(gateway: Pick<LocalApi, 'stop'>, service: Pick<RunningService, 'stop'>, reason: PipeStopReason): Promise<void> {
  await gateway.stop({ reason });
  await service.stop(reason);
}

function describe(problem: ChannelProblem): string {
  switch (problem.kind) {
    case 'invalid_line': return `管道上来了一行读不懂的消息：${problem.issues.map((i) => i.path).join('、')}`;
    case 'unexpected_message': return `管道上来了不该来的消息 ${problem.messageType}`;
    case 'unknown_id': return `${problem.messageType} 的 id 对不上`;
    case 'handler_failed': return `铸造登录码失败：${problem.error instanceof Error ? problem.error.message : String(problem.error)}`;
    case 'line_too_long': return '管道上来了一行太长的消息，丢掉了';
    case 'unknown_command': return '终端里输入了不认识的命令';
  }
}
