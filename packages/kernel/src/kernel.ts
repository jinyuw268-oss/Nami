// kernel: assembly and life cycle of the built-in plugin (02 Section 6.2, 7.2, 7.3) and component report (Section 9.2). No restart, no heat loading; built-in plugin start You know, just throw the wrong thing.
// Program error, stop re-reporting initiated. Protected location denied start (key library, rest). Unprotected location not held
// Or the person who's been acting.provide, marked unavailable It's a dead end.
import type {
  BuiltinPlugin, Clock, Contributed, IdGenerator, ImplOf, Journal, JournalCore, Logger, PluginContext, Random,
} from '@product/contracts';
import path from 'node:path';
import type { ComponentsReport, EventType, PluginAssemblyDriftData, PluginId, PointId, Seq, SlotId, SourceRef } from '@product/protocol';
import { OwnerAdmin, type AdminAssembly, type AdminDeps } from './admin.js';
import { ASSEMBLY_FILE, assemblyHash, resolveSlots, writeAssemblyFile } from './assembly.js';
import { bindJournal, createContext, isJournalCore, Registry } from './context.js';
import { checkDrift, recordedAssemblyOf, recordedFromFile, type AssemblyFileState, type DriftResult } from './drift.js';
import { createLogger, type LogSink } from './logger.js';
import { checkBuiltinManifest } from './manifest.js';
import { SLOT_ORDER, SLOT_SPECS } from './registry.js';
import { WriteGate } from './write-gate.js';

export interface KernelOptions {
  /** Production lists; development portal added testkit Plugin for the replacement (Section 7.5 of 02).*/
  plugins: readonly BuiltinPlugin[];
  assembly: AssemblyFileState;
  dataDir: string;
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
  logSink: LogSink;
  onLogError: (error: Error) => void;
}

export class KernelStartError extends Error {
  override readonly name = 'KernelStartError';
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join('\n'));
    this.problems = problems;
  }
}

/** The key library is protected: without the active incumbent refuses to start without demotion (02 Section 7.3). The incumbent is in the service but cannot untie it.*/
const SECRETS_MISSING = (provider: PluginId): string => `密钥库（secrets）位置没有在运行的担任者 ${provider}，拒绝启动（02 第 7.3 节）`;

/** The protected location outside the key library is similarly denied access.provide Still marked unavailable Not in this one.*/
const PROTECTED_MISSING = (slot: SlotId, provider: PluginId): string =>
  `${SLOT_SPECS[slot].title}（${slot}）位置没有在运行的担任者 ${provider}，拒绝启动（02 第 7.3 节）`;

const KERNEL_SOURCE: SourceRef = { plugin: 'builtin.kernel', version: '1.0.0' };
const MISSING_VERSION = '0.0.0';

export class Kernel {
  readonly #opts: KernelOptions;
  readonly #registry = new Registry();
  readonly #byId = new Map<PluginId, BuiltinPlugin>();
  readonly #contexts = new Map<PluginId, PluginContext>();
  readonly #started: BuiltinPlugin[] = [];
  readonly #log: Logger;
  readonly #gate = new WriteGate();
  #bound: Record<SlotId, PluginId> | undefined;
  #starting: PluginId | undefined;
  #core: JournalCore | undefined;
  #drift: DriftResult | null = null;
  #file: AssemblyFileState;

  constructor(opts: KernelOptions) {
    this.#opts = opts;
    this.#file = opts.assembly;
    this.#log = createLogger({
      plugin: KERNEL_SOURCE.plugin, clock: opts.clock, sink: opts.logSink, redactor: () => this.#registry.redactor(), onSinkError: opts.onLogError,
    });
  }

  /** onAssembling: Execute record open, drifting nuclei complete, and transpose the rest of the position before starting loading (handshake line)starting assembling,08 I'm sorry 9.1 Section 2 Step). */
  async start(onAssembling?: () => void): Promise<void> {
    const problems: string[] = [];
    for (const plugin of this.#opts.plugins) {
      const { id } = plugin.manifest;
      problems.push(...checkBuiltinManifest(plugin.manifest).map((p) => `${id}：${p}`));
      if (this.#byId.has(id)) problems.push(`生产清单里的插件 ${id} 重复`);
      this.#byId.set(id, plugin);
    }
    if (problems.length > 0) throw new KernelStartError(problems);
    const available = new Set<string>(this.#byId.keys());
    const initial = resolveSlots(this.#opts.assembly.assembly, available);
    if (!initial.ok) throw new KernelStartError(initial.problems);
    this.#bound = initial.slots;

    const journalPlugin = this.#byId.get(initial.slots.journal);
    if (journalPlugin === undefined) throw new KernelStartError([`执行记录位置的担任者 ${initial.slots.journal} 不在生产清单里`]);
    await this.#startPlugin(journalPlugin);
    const core = this.#registry.slot('journal');
    if (core === undefined || !isJournalCore(core)) return this.#abort(`${journalPlugin.manifest.id} 没有 provide 执行记录`);
    this.#core = core;

    this.#drift = checkDrift(this.#opts.assembly, recordedAssemblyOf(this.#recordedState(core)));
    if (this.#drift !== null) {
      const effective = resolveSlots({ slots: this.#drift.effectiveSlots }, available);
      if (!effective.ok) return this.#abort(effective.problems.join('\n'));
      this.#bound = effective.slots;
    }

    onAssembling?.();
    for (const slot of SLOT_ORDER.slice(1)) {
      const plugin = this.#byId.get(this.#bound[slot]);
      if (plugin === undefined) {
        const provider = this.#bound[slot];
        if (slot === 'secrets') return this.#abort(SECRETS_MISSING(provider));
        if (SLOT_SPECS[slot].protected) return this.#abort(PROTECTED_MISSING(slot, provider));
        this.#log.warn('位置没有担任者', { slot, provider });
        continue;
      }
      if (!plugin.manifest.contributes.some((c) => c.kind === 'slot' && c.slot === slot)) return this.#abort(`${plugin.manifest.id} 的清单没有声明位置 ${slot}`);
      if (!this.#started.includes(plugin)) await this.#startPlugin(plugin);
      if (slot === 'secrets') {
        if (!this.#registry.has('secrets')) return this.#abort(SECRETS_MISSING(plugin.manifest.id));
        await this.#gate.open();
      }
    }
    for (const plugin of this.#opts.plugins) {
      if (!this.#started.includes(plugin) && plugin.manifest.contributes.some((c) => c.kind === 'point')) await this.#startPlugin(plugin);
    }
  }

  /** Component reports are calculated by actual assembly only by kernel (02 Section 9.2).*/
  components(): ComponentsReport {
    const bound = this.#requireBound();
    const { assembly, source } = this.#opts.assembly;
    return {
      components: SLOT_ORDER.map((slot) => {
        const provider = bound[slot];
        return {
          slot, plugin: provider, version: this.#byId.get(provider)?.manifest.version ?? MISSING_VERSION, trust: 'builtin' as const,
          builtin: provider.startsWith('builtin.'), protected: SLOT_SPECS[slot].protected,
          state: this.#registry.has(slot) ? 'active' as const : 'unavailable' as const,
        };
      }),
      assembly: { source, revision: assembly.revision, drift: this.#drift !== null },
    };
  }

  drift(): PluginAssemblyDriftData | null {
    return this.#drift?.data ?? null;
  }

  points<K extends PointId>(point: K): readonly Contributed<ImplOf<K>>[] {
    return this.#registry.points(point);
  }

  /** (a) Three types of personal identification channel (section 8.1) in the management operation; confirm From the embedded to the tunnel module ownerConfirm. */
  ownerAdmin(opts: Pick<AdminDeps, 'mode' | 'confirm'>): OwnerAdmin {
    const core = this.#requireCore();
    return new OwnerAdmin({ ...opts, journal: this.journalFor(KERNEL_SOURCE), clearAll: (req) => core.clearAll(req), assembly: this.#adminAssembly() });
  }

  /** Set the holder with the root to take the position (as the interface is to be used)ready Then we start listening, get the port; the unbecoming is undefined...execution records go.journalFor. */
  slot<K extends Exclude<SlotId, 'journal'>>(slot: K): ImplOf<K> | undefined {
    return this.#registry.slot(slot);
  }

  /** Writing access for kernel and assembly root to write events (generator)builtin.kernel, builtin.service,02 Section 2.1)*/
  journalFor(source: SourceRef): Journal {
    return bindJournal(this.#requireCore(), source, this.#gate);
  }

  /** service.started After: in the order of commencement recover The draft is written by the kernel, not by the respective seal.cause..of the service.started. */
  async recover(startedSeq: Seq): Promise<{ type: EventType; count: number }[]> {
    const core = this.#requireCore();
    const counts = new Map<EventType, number>();
    for (const plugin of this.#started) {
      const ctx = this.#contexts.get(plugin.manifest.id);
      if (plugin.recover === undefined || ctx === undefined) continue;
      const drafts = await plugin.recover(ctx);
      if (drafts.length === 0) continue;
      const source: SourceRef = { plugin: plugin.manifest.id, version: plugin.manifest.version };
      await core.appendAs(source, drafts.map((draft) => (draft.cause === undefined ? { ...draft, cause: startedSeq } : draft)));
      for (const draft of drafts) counts.set(draft.type, (counts.get(draft.type) ?? 0) + 1);
    }
    return [...counts].map(([type, count]) => ({ type, count }));
  }

  /** All assembly, in the order of startup after recovery; this is where the bug is listening.*/
  async ready(): Promise<void> {
    for (const plugin of this.#started) await plugin.ready?.();
  }

  /** In reverse order of start; one plugin cannot stop but logs and stops the rest.*/
  async stop(): Promise<void> {
    await this.#stopStarted();
  }

  /** Only internal plugins are on the production list, both candidate and current.builtin Note; detention of third party plugin 1 is not yet in progress, release is simply no longer afloat, and next time the position is effective.*/
  #adminAssembly(): AdminAssembly {
    const refOf = (id: PluginId) => ({ plugin: id, version: this.#byId.get(id)?.manifest.version ?? MISSING_VERSION, trust: 'builtin' as const });
    return {
      drift: () => this.drift(),
      recorded: () => recordedFromFile(this.#file),
      release: () => { this.#drift = null; },
      current: (slot) => ({ ref: refOf(this.#requireBound()[slot]), protected: SLOT_SPECS[slot].protected, title: SLOT_SPECS[slot].title }),
      candidate: (slot, to) => {
        const plugin = this.#byId.get(to);
        return plugin?.manifest.contributes.some((c) => c.kind === 'slot' && c.slot === slot) === true ? refOf(to) : undefined;
      },
      writable: () => this.#file.source === 'data_dir',
      replace: (slot, to) => {
        const assembly = { ...this.#file.assembly, revision: this.#file.assembly.revision + 1, updatedAt: this.#opts.clock.now(), slots: { ...this.#file.assembly.slots, [slot]: to } };
        writeAssemblyFile(path.join(this.#opts.dataDir, ASSEMBLY_FILE), assembly);
        this.#file = { ...this.#file, assembly, hash: assemblyHash(assembly) };
        return { assemblyRevision: assembly.revision, assemblyHash: this.#file.hash };
      },
    };
  }

  #requireCore(): JournalCore {
    if (this.#core === undefined) throw new Error('执行记录还没打开');
    return this.#core;
  }

  async #stopStarted(): Promise<void> {
    for (const plugin of [...this.#started].reverse()) {
      try {
        await plugin.stop?.('service_stopping');
      } catch (error) {
        this.#log.error('停止插件出错', { plugin: plugin.manifest.id, message: error instanceof Error ? error.message : String(error) });
      }
    }
    this.#started.length = 0;
  }

  #requireBound(): Record<SlotId, PluginId> {
    if (this.#bound === undefined) throw new Error('内核还没启动');
    return this.#bound;
  }

  #recordedState(core: Journal): unknown {
    try {
      return core.view();
    } catch (error) {
      this.#log.warn('执行记录没有推算状态，按“记录里的装配为 null”核对漂移', { message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  async #startPlugin(plugin: BuiltinPlugin): Promise<void> {
    const { id, requires = [] } = plugin.manifest;
    const bound = this.#requireBound();
    const held = SLOT_ORDER.filter((slot) => bound[slot] === id);
    const first = held.length === 0 ? SLOT_ORDER.length : SLOT_ORDER.indexOf(held[0] ?? 'journal');
    const late = requires.filter((slot) => SLOT_ORDER.indexOf(slot) >= first);
    if (late.length > 0) await this.#abort(`${id} 的 requires 里的 ${late.join('、')} 排在它后面（02 第 7.2 节）`);
    const ctx = createContext(plugin, {
      registry: this.#registry, bound, starting: () => this.#starting, journalCore: () => this.#core, dataDir: this.#opts.dataDir,
      gate: this.#gate,
      onSlotBound: (slot) => {
        // void:Screen by start Plugin in Key Library start After Return await; in provide It's open. The key library itself.provide It won't get stuck.
        if (slot === 'secrets' && this.#core !== undefined) void this.#gate.open();
      },
      clock: this.#opts.clock, random: this.#opts.random, secureRandom: this.#opts.secureRandom, ids: this.#opts.ids,
      logSink: this.#opts.logSink, onLogError: this.#opts.onLogError,
    });
    this.#contexts.set(id, ctx);
    this.#starting = id;
    try {
      await plugin.start(ctx);
    } catch (error) {
      this.#starting = undefined;
      await this.#abort(`${id} 启动失败：${error instanceof Error ? error.message : String(error)}`);
    }
    this.#starting = undefined;
    this.#started.push(plugin);
  }

  /** Started reverse-suspend and then throw KernelStartError. */
  async #abort(problem: string): Promise<never> {
    this.#log.error('装配失败', { problem });
    this.#gate.close(new KernelStartError([problem]));
    await this.#stopStarted();
    throw new KernelStartError([problem]);
  }
}
