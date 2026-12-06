// 装配根（02 第 7.2 节；00 第 3.3 节）：读装配清单 → 内核按固定顺序装上内置插件 → 写 service.started（带组件报告）→
// 有漂移写 plugin.assembly_drift → 各插件 recover → 写 service.recovered → 按顺序 ready。停止时先写 service.stopping 再逆序停。
// 时钟、随机数、标识、安全随机数都由入口注入（CR-08）：产品入口与 tools/dev-service.ts 各自提供。
// 暂定：清单读不出、内核拒绝启动时抛 ServiceStartError；经本人确认通道让你选“改回默认或退出”（02 第 7.3 节）等通道模块。
import path from 'node:path';
import type { BuiltinPlugin, Clock, IdGenerator, Journal, Random } from '@product/contracts';
import { FileLogSink, Kernel, KernelStartError, loadAssembly, type LogSink } from '@product/kernel';
import { coreEventCatalog, type ActorRef, type ComponentsReport, type EventDraft, type SourceRef, type StartingPhase } from '@product/protocol';

export interface ServiceOptions {
  dataDir: string;
  /** --assembly：只读、不写回，组件报告标 cli（02 第 7.1 节）。 */
  assemblyPath?: string;
  /** 生产清单；开发入口另加 testkit 的替身插件。 */
  plugins: readonly BuiltinPlugin[];
  version: string;
  mode: 'desktop' | 'standalone';
  projectionVersion: string;
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
  /** 不给就写 <数据目录>/logs/service-<日期>-<序号>.log（11 第 2.4 节）。 */
  logSink?: LogSink;
  onLogError: (error: Error) => void;
  /** 握手行 starting 的前三个阶段（08 第 9.1 节第 2 步）；listening 由进程入口在本机接口开始监听前写。 */
  onPhase?: (phase: Exclude<StartingPhase, 'listening'>) => void;
}

export interface RunningService {
  readonly kernel: Kernel;
  components(): ComponentsReport;
  stop(reason: 'user' | 'shell' | 'signal'): Promise<void>;
}

export class ServiceStartError extends Error {
  override readonly name = 'ServiceStartError';
  readonly stage: 'assembly' | 'kernel';

  constructor(stage: 'assembly' | 'kernel', message: string) {
    super(message);
    this.stage = stage;
  }
}

const SYSTEM = (module: 'service' | 'kernel'): ActorRef => ({ kind: 'system', module });

function draft<T extends EventDraft>(event: T): T {
  return event;
}

export async function startService(opts: ServiceOptions): Promise<RunningService> {
  opts.onPhase?.('opening_journal');
  const loaded = loadAssembly({ dataDir: opts.dataDir, clock: opts.clock, ...(opts.assemblyPath === undefined ? {} : { cliPath: opts.assemblyPath }) });
  if (!loaded.ok) throw new ServiceStartError('assembly', `装配清单 ${loaded.path} ${loaded.kind === 'unreadable' ? '读不出' : '格式不对'}：${loaded.problems.join('；')}`);

  const kernel = new Kernel({
    plugins: opts.plugins, assembly: { assembly: loaded.assembly, hash: loaded.hash, source: loaded.source }, dataDir: opts.dataDir,
    clock: opts.clock, random: opts.random, secureRandom: opts.secureRandom, ids: opts.ids,
    logSink: opts.logSink ?? new FileLogSink({ dir: path.join(opts.dataDir, 'logs'), process: 'service', clock: opts.clock }), onLogError: opts.onLogError,
  });
  try {
    await kernel.start(() => opts.onPhase?.('assembling'));
  } catch (error) {
    if (error instanceof KernelStartError) throw new ServiceStartError('kernel', error.message);
    throw error;
  }

  const self: SourceRef = { plugin: 'builtin.service', version: opts.version };
  const journal: Journal = kernel.journalFor(self);
  const components = kernel.components();
  const [started] = await journal.append([draft({
    type: 'service.started', provenance: 'observed', actor: SYSTEM('service'), scope: {},
    data: { version: opts.version, mode: opts.mode, catalogVersion: coreEventCatalog.version, projectionVersion: opts.projectionVersion, components },
  })]);
  if (started === undefined) throw new Error('service.started 没有写进执行记录');

  const drift = kernel.drift();
  if (drift !== null) {
    await kernel.journalFor({ plugin: 'builtin.kernel', version: opts.version }).append([draft({
      type: 'plugin.assembly_drift', provenance: 'observed', actor: SYSTEM('kernel'), scope: {}, data: drift,
    })]);
  }

  opts.onPhase?.('recovering');
  const interrupted = await kernel.recover(started.seq);
  await journal.append([draft({ type: 'service.recovered', provenance: 'observed', actor: SYSTEM('service'), scope: {}, cause: started.seq, data: { interrupted } })]);
  await kernel.ready();

  return {
    kernel,
    components: () => kernel.components(),
    stop: async (reason) => {
      await journal.append([draft({ type: 'service.stopping', provenance: 'observed', actor: SYSTEM('service'), scope: {}, data: { reason } })]);
      await kernel.stop();
    },
  };
}
