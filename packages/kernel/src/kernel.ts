// 内核：内置插件的装配与生命周期（02 第 6.2、7.2、7.3 节）和组件报告（9.2 节）。没有重启、没有热加载；内置插件 start 抛错就是
// 程序错误，停下已启动的再报告。受保护位置没有担任者就拒绝启动（密钥库，其余）。不受保护的位置没有担任者
// 或担任者没 provide，标为 unavailable，用它的一律立即失败（6.3 节“失败即关闭”）。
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
  /** 生产清单；开发入口另加 testkit 的替身插件（02 第 7.5 节）。 */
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

/** 密钥库是受保护位置：没有在运行的担任者就拒绝启动、不降级（02 第 7.3 节）。担任者在但解不开不归这里管。 */
const SECRETS_MISSING = (provider: PluginId): string => `密钥库（secrets）位置没有在运行的担任者 ${provider}，拒绝启动（02 第 7.3 节）`;

/** 密钥库以外的受保护位置同样拒绝启动（02 第 7.3 节）。没 provide 仍标 unavailable，不在这一支。 */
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

  /** onAssembling：执行记录打开、漂移核完，开始装其余位置之前调一次（握手行 starting assembling，08 第 9.1 节第 2 步）。 */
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

  /** 组件报告只由内核按实际装配算出（02 第 9.2 节）。 */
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

  /** 管理操作里走本人确认通道的三种（8.1 节）；confirm 由装配根接到通道模块的 ownerConfirm。 */
  ownerAdmin(opts: Pick<AdminDeps, 'mode' | 'confirm'>): OwnerAdmin {
    const core = this.#requireCore();
    return new OwnerAdmin({ ...opts, journal: this.journalFor(KERNEL_SOURCE), clearAll: (req) => core.clearAll(req), assembly: this.#adminAssembly() });
  }

  /** 装配根取位置的担任者（如本机接口要在 ready 之后开始监听、拿端口）；没有担任者是 undefined。执行记录走 journalFor。 */
  slot<K extends Exclude<SlotId, 'journal'>>(slot: K): ImplOf<K> | undefined {
    return this.#registry.slot(slot);
  }

  /** 内核和装配根自己写事件用的写入口（产生者 builtin.kernel、builtin.service，02 第 2.1 节）。 */
  journalFor(source: SourceRef): Journal {
    return bindJournal(this.#requireCore(), source, this.#gate);
  }

  /** service.started 之后：按启动顺序调 recover，草稿由内核盖各自的章写入，没写 cause 的指向 service.started。 */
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

  /** 全部装配、恢复完成后按启动顺序；本机接口在这里才开始监听。 */
  async ready(): Promise<void> {
    for (const plugin of this.#started) await plugin.ready?.();
  }

  /** 按启动的逆序；某个插件停不下来只记日志，照样停其余的。 */
  async stop(): Promise<void> {
    await this.#stopStarted();
  }

  /** 生产清单里只有内置插件，候选和现任都按 builtin 记；扣留的第三方插件阶段 1 还没有，放行只是不再标漂移，换的位置下次启动生效。 */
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
        // void：排空由 start 在密钥库插件 start 返回后 await；在 provide 时就开，密钥库自己 provide 之后写的也不会卡住。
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

  /** 已启动的按逆序停下，再抛出 KernelStartError。 */
  async #abort(problem: string): Promise<never> {
    this.#log.error('装配失败', { problem });
    this.#gate.close(new KernelStartError([problem]));
    await this.#stopStarted();
    throw new KernelStartError([problem]);
  }
}
