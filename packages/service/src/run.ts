// The lifetime of the machine service process (08 Sections 9.1 to 9.5; 02 Section 7.2): Parameters Query Channel (desktop mode first)boot)→ starting Phases: →, assembly root starts
// We're listening to this interface.ready (run alone with first login)components Wait.stop Or a signal.stopping♪ Turn off the interface ♪ ♪ Bang assembly roots stop ♪
// Standard input output, real clocks and random numbers from ServiceIo, ServiceSources Come in. There's no direct contact.process (Incoming entrance main.ts).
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
  /** Standard input attached to terminal?*/
  readonly stdinIsTerminal: boolean;
  /** Standard output: Pipeline message, line by line.*/
  write(text: string): void;
  /** Standard error: a text that is visible.*/
  notice(text: string): void;
  onInput(chunk: (text: string) => void, end: () => void): void;
  onSignal(handler: () => void): void;
  /** Writing failed or stopped (01 Section 6.5): the process is immediately concluded by this code.*/
  exit(code: number): never;
}

export interface ServiceSources {
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
}

/** For assembly production lists: the return of the execution record when it is not included (in the case of the builtin.journal It's...onWriteFailed), start parameters, address of the interface (a blank watch before listening).*/
export interface ServiceHooks {
  onWriteFailed(error: Error): void;
  readonly args: ServiceArgs;
  endpoints(): { host: string; port: number }[];
}

export interface ServiceSetup {
  /** Production lists (excluding builtin.gateway: It reports on ports and components, which are loaded here; the development portal is supplemented by a double.*/
  plugins(hooks: ServiceHooks): readonly BuiltinPlugin[];
  version: string;
  projectionVersion: string;
  /** Only the development portal is available: once the assembly is in place, the interface is adjusted before the listening starts (e.g., the scripting simulation model is set as the default model).*/
  afterStart?(kernel: Kernel): Promise<void>;
  /** Check the work folders while building the task (06 Section 3.1); world It's a calculation for the moment of the record (set to read now). No check.*/
  checkWorkspace?(hooks: ServiceHooks): (path: string, world: unknown) => WorkspaceCheck;
}

/** Provisional: Not included ws Dependence, only two are preferred for the delivery of the service (Section 8.5, 8.6).*/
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
      // The order is back at 202, and after it's finished, it writes its own story; failure is shown to the people sitting next to it, and the service is stopped and not waiting for it.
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
    // Expected failure: -port The port is occupied.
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
 * Order of cessation and ceiling of paragraphs (08 Section 9.5): first turn off the listening device and wait for unprocessed requests to be fixed gateway Your own 2 seconds, not taking over the tunnel or service.stop (b) Band-wielding;
 * The remaining time in the broad limit for the entire stop process (default 10 seconds to the mandatory end of the shell) is reserved for the stopper, the core, the end of the event.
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
