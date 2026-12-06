// Emplacement root (02 Section 7.2; 00 Section 3.3): Read assembly list → Core loads the inner plugin in fixed order → writing service.started (with component report)
// Drift plugin.assembly_drift• Plugin recover Writing service.recovered♪ Order by ready...on cessation service.stopping And then back to back.
// Clocks, random numbers, markings, security random numbers are injected through the entrance (into the entrance).CR-08: Product entry and tools/dev-service.ts They're all here.
// Provisional: List not read, core rejected startup ServiceStartError; to allow you to choose "Return to Default or Exit" (02 Section 7.3) and other channel modules.
import path from 'node:path';
import type { BuiltinPlugin, Clock, IdGenerator, Journal, Random } from '@product/contracts';
import { FileLogSink, Kernel, KernelStartError, loadAssembly, type LogSink } from '@product/kernel';
import { coreEventCatalog, type ActorRef, type ComponentsReport, type EventDraft, type SourceRef, type StartingPhase } from '@product/protocol';

export interface ServiceOptions {
  dataDir: string;
  /** --assembly: read-only, not write back, component reporter cli (02 Section 7.1)*/
  assemblyPath?: string;
  /** Production lists; development portal added testkit The double plug.*/
  plugins: readonly BuiltinPlugin[];
  version: string;
  mode: 'desktop' | 'standalone';
  projectionVersion: string;
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
  /** Write <Data Catalogue > /logs/service-Date-serial.log (11 I'm sorry 2.4 Section). */
  logSink?: LogSink;
  onLogError: (error: Error) => void;
  /** Shake hands.starting the first three phases of the project (08, sect. 9.1, step 2); listening The process entrance starts listening before the interface.*/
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
