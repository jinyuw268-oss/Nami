// 装配漂移（02 第 7.4 节）：执行记录打开之后，比较装配清单与“记录里的装配”（推算状态的 assembly）的修订号和摘要。
// 以记录为准：文件比记录多给的（新插件、更高的信任、更多的能力、执行记录以外位置的新担任者）这次不生效，列进 held。
// 记录里的装配为 null 时（全新的记录、换了或删了执行记录）和“空装配”比：只有内置插件、每个位置都是默认担任者。
// 正好是空装配的不算漂移；多给的照样扣留，等 accept_assembly。执行记录位置做不到先不生效，只提示。--assembly 启动的只提示、不扣留。
import type { Assembly } from '@product/contracts';
import {
  isPlainObject, pluginId, recordedAssembly, type AssemblyDifference, type PluginAssemblyDriftData, type PluginId, type RecordedAssembly, type SlotId,
} from '@product/protocol';
import { SLOT_ORDER, SLOT_SPECS } from './registry.js';

export interface AssemblyFileState { assembly: Assembly; hash: string; source: 'data_dir' | 'cli' }

export interface DriftResult {
  data: PluginAssemblyDriftData;
  /** 扣留之后这次实际生效的位置担任者（只列清单或记录写了的，其余由默认担任者担任）。 */
  effectiveSlots: Partial<Record<SlotId, PluginId>>;
}

/** 从执行记录的推算状态里取 assembly；没有这一项、为 null 或格式不对都当 null。 */
export function recordedAssemblyOf(state: unknown): RecordedAssembly | null {
  if (!isPlainObject(state)) return null;
  const checked = recordedAssembly.check(state['assembly']);
  return checked.ok ? checked.value : null;
}

/** 认可当前清单时记进 plugin.assembly_accepted 的装配（7.4 节）：第三方插件照抄，位置只列不是默认担任者的。 */
export function recordedFromFile(file: AssemblyFileState): RecordedAssembly {
  const plugins: RecordedAssembly['plugins'] = {};
  for (const [id, p] of Object.entries(file.assembly.plugins)) {
    const checked = pluginId.check(id);
    if (checked.ok) plugins[checked.value] = { version: p.version, manifestHash: p.manifestHash, trust: p.trust, granted: p.granted, enabled: p.enabled };
  }
  const slots: RecordedAssembly['slots'] = {};
  for (const slot of SLOT_ORDER) {
    const provider = file.assembly.slots[slot];
    if (provider !== undefined && provider !== SLOT_SPECS[slot].defaultProvider) slots[slot] = provider;
  }
  return { stamp: { assemblyRevision: file.assembly.revision, assemblyHash: file.hash }, plugins, slots };
}

/** 空装配：没有第三方插件、哪个位置都没换过担任者。 */
const EMPTY: Pick<RecordedAssembly, 'plugins' | 'slots'> = { plugins: {}, slots: {} };

const providerOf = (slots: Partial<Record<SlotId, PluginId>>, slot: SlotId): PluginId => slots[slot] ?? SLOT_SPECS[slot].defaultProvider;

function heldDifferences(file: Assembly, recorded: Pick<RecordedAssembly, 'plugins' | 'slots'>): AssemblyDifference[] {
  const held: AssemblyDifference[] = [];
  for (const [id, plugin] of Object.entries(file.plugins)) {
    const checked = pluginId.check(id);
    if (!checked.ok) continue;
    const pid = checked.value;
    const before = recorded.plugins[pid];
    if (before === undefined) {
      held.push({ plugin: pid, what: `新插件 ${plugin.version}` });
      continue;
    }
    if (plugin.trust === 'trusted' && before.trust !== 'trusted') held.push({ plugin: pid, what: '提升为受信第三方' });
    const had = new Set(before.granted.map((cap) => cap.id));
    for (const cap of plugin.granted) if (!had.has(cap.id)) held.push({ plugin: pid, what: `能力 ${cap.id}` });
  }
  for (const slot of SLOT_ORDER) {
    const provider = file.slots[slot];
    if (slot === 'journal' || provider === undefined || provider === providerOf(recorded.slots, slot)) continue;
    held.push({ slot, what: `由 ${provider} 担任` });
  }
  return held;
}

export function checkDrift(file: AssemblyFileState, recorded: RecordedAssembly | null): DriftResult | null {
  const fileStamp = { revision: file.assembly.revision, hash: file.hash, source: file.source };
  if (recorded === null) {
    const journalChanged = providerOf(file.assembly.slots, 'journal') !== SLOT_SPECS.journal.defaultProvider;
    if (file.source === 'cli') {
      return journalChanged || heldDifferences(file.assembly, EMPTY).length > 0
        ? { data: { file: fileStamp, recorded: null, held: [] }, effectiveSlots: { ...file.assembly.slots } }
        : null;
    }
    const held = heldDifferences(file.assembly, EMPTY);
    if (held.length === 0 && !journalChanged) return null;
    const journal = file.assembly.slots.journal;
    return { data: { file: fileStamp, recorded: null, held }, effectiveSlots: journal === undefined ? {} : { journal } };
  }
  if (recorded.stamp.assemblyRevision === file.assembly.revision && recorded.stamp.assemblyHash === file.hash) return null;
  const recordedStamp = { revision: recorded.stamp.assemblyRevision, hash: recorded.stamp.assemblyHash };
  if (file.source === 'cli') return { data: { file: fileStamp, recorded: recordedStamp, held: [] }, effectiveSlots: { ...file.assembly.slots } };
  const held = heldDifferences(file.assembly, recorded);
  const effectiveSlots: Partial<Record<SlotId, PluginId>> = { ...recorded.slots };
  const journal = file.assembly.slots.journal;
  if (journal !== undefined) effectiveSlots.journal = journal;
  return { data: { file: fileStamp, recorded: recordedStamp, held }, effectiveSlots };
}
