// Context of plugin (02 Section 5.4, 5.5): position bound on start-up and running; extension point realization with plugins added or reduced and taken when used.
// Implementation record entry: kernel holder's handing over JournalCore, binding by plugin source Later to the plugins (02 Section 5.3); only kernels with unbound appendAs.
import type {
  BuiltinPlugin, Clock, Contributed, IdGenerator, ImplOf, Journal, JournalCore, PluginContext, Random, SecretRedactor,
} from '@product/contracts';
import type { PluginId, PointId, SlotId, SourceRef } from '@product/protocol';
import { createLogger, type LogSink } from './logger.js';
import { isSlotId } from './registry.js';
import type { WriteGate } from './write-gate.js';

/** Appointments journal♪ To bring the object ♪appendAs (ImplOf<'journal"Now, now, Journal Check on the time of operation. Please turn in.A7 Replace with JournalCore). */
export function isJournalCore(value: Journal): value is JournalCore {
  return 'appendAs' in value && typeof value.appendAs === 'function';
}

/** gate: writing at the start-up stage; written directly without giving it to you.*/
export function bindJournal(core: JournalCore, source: SourceRef, gate?: WriteGate): Journal {
  return {
    append: (drafts, opts) => (gate === undefined ? core.appendAs(source, drafts, opts) : gate.run(() => core.appendAs(source, drafts, opts))),
    read: (q) => core.read(q),
    get: (seqs) => core.get(seqs),
    head: () => core.head(),
    view: () => core.view(),
    snapshot: (at) => core.snapshot(at),
    subscribe: (afterSeq, sink) => core.subscribe(afterSeq, sink),
    blobs: core.blobs,
  };
}

interface SlotBinding { plugin: PluginId; impl: unknown }

/** Registration of nuclear holdings: the holder of the location and the realization of the extension point provide the signature of the impl You're right.unknown Save, retrieve by target.*/
export class Registry {
  readonly #slots = new Map<SlotId, SlotBinding>();
  readonly #points = new Map<PointId, Contributed<unknown>[]>();
  readonly #listeners = new Map<PointId, Set<() => void>>();

  bindSlot(slot: SlotId, plugin: PluginId, impl: unknown): void {
    this.#slots.set(slot, { plugin, impl });
  }

  has(slot: SlotId): boolean {
    return this.#slots.has(slot);
  }

  slot<K extends SlotId>(slot: K): ImplOf<K> | undefined {
    const binding = this.#slots.get(slot);
    return binding === undefined ? undefined : binding.impl as ImplOf<K>;
  }

  addPoint(point: PointId, entry: Contributed<unknown>): void {
    this.#points.set(point, [...(this.#points.get(point) ?? []), entry]);
    for (const fn of this.#listeners.get(point) ?? []) fn();
  }

  points<K extends PointId>(point: K): readonly Contributed<ImplOf<K>>[] {
    return (this.#points.get(point) ?? []).map((entry) => ({ ...entry, impl: entry.impl as ImplOf<K> }));
  }

  listen(point: PointId, fn: () => void): () => void {
    const set = this.#listeners.get(point) ?? new Set<() => void>();
    set.add(fn);
    this.#listeners.set(point, set);
    return () => { set.delete(fn); };
  }

  redactor(): SecretRedactor | undefined {
    return this.slot('secrets');
  }
}

export interface ContextDeps {
  registry: Registry;
  bound: Readonly<Record<SlotId, PluginId>>;
  /** In the process of start Plugin; provide It only works at this point.*/
  starting: () => PluginId | undefined;
  journalCore: () => JournalCore | undefined;
  gate: WriteGate;
  /** After the location has been filled (key library)provide)*/
  onSlotBound: (slot: SlotId) => void;
  dataDir: string;
  clock: Clock;
  random: Random;
  secureRandom: { bytes(n: number): Uint8Array };
  ids: IdGenerator;
  logSink: LogSink;
  onLogError: (error: Error) => void;
}

export function createContext(plugin: BuiltinPlugin, deps: ContextDeps): PluginContext {
  const { id, version, contributes } = plugin.manifest;
  const source: SourceRef = { plugin: id, version };
  const { registry } = deps;

  const provide = <K extends SlotId | PointId>(target: K, impl: ImplOf<K>, contributionId?: string): boolean => {
    if (deps.starting() !== id) throw new Error(`${id}：provide 只能在自己的 start 里调`);
    if (isSlotId(target)) {
      if (!contributes.some((c) => c.kind === 'slot' && c.slot === target)) throw new Error(`${id}：清单里没有声明位置 ${target}`);
      if (deps.bound[target] !== id) return false;
      if (target === 'journal' && !isJournalCore(impl as Journal)) throw new Error(`${id}：担任执行记录的对象要实现 JournalCore（带 appendAs）`);
      registry.bindSlot(target, id, impl);
      deps.onSlotBound(target);
      return true;
    }
    const point: PointId = target;
    const declared = contributes.filter((c) => c.kind === 'point' && c.point === point);
    const decl = contributionId === undefined && declared.length === 1 ? declared[0] : declared.find((c) => c.kind === 'point' && c.id === contributionId);
    if (decl === undefined || decl.kind !== 'point') throw new Error(`${id}：清单里没有声明扩展点 ${point} 的贡献 ${contributionId ?? '（未指明）'}`);
    registry.addPoint(point, { plugin: id, id: decl.id, title: decl.title, trust: 'builtin', meta: decl.meta ?? null, impl });
    return true;
  };

  const slot = <K extends SlotId>(target: K): ImplOf<K> => {
    const core = deps.journalCore();
    if (target === 'journal' && core !== undefined) return bindJournal(core, source, deps.gate) as ImplOf<K>;
    const impl = registry.slot(target);
    if (impl === undefined) throw new Error(`位置 ${target} 不可用：没有担任者，或排在 ${id} 之后（02 第 6.3、7.2 节）`);
    return impl;
  };

  return {
    self: { id, version, trust: 'builtin' },
    dataDir: deps.dataDir,
    provide,
    slot,
    points: (point) => registry.points(point),
    onPointsChanged: (point, fn) => registry.listen(point, fn),
    remote: () => null,
    log: createLogger({ plugin: id, clock: deps.clock, sink: deps.logSink, redactor: () => registry.redactor(), onSinkError: deps.onLogError }),
    clock: deps.clock,
    random: deps.random,
    secureRandom: deps.secureRandom,
    ids: deps.ids,
  };
}
