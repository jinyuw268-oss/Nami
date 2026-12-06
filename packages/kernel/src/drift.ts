// assembly drift (02 Section 7.4): after the execution record is opened, compare the assembly list with the "conformity in the record" (a extrapolation state)assembly Revisions and summaries. 5
// Based on record: documents are not effective this time, more than records (new plugins, higher trust, more capacity, new incumbent outside the record)held.
// The assembly in the record.null Time (new record, removed or replaced) and "empty assembly" ratio: only internal plugins, each location is the defaulter.
// It's just empty, not drifting; extra extra, just hold on.accept_assembly...the location of the execution record cannot be valid without first taking effect, except a hint...assembly Starts with only hints, not hold.
import type { Assembly } from '@product/contracts';
import {
  isPlainObject, pluginId, recordedAssembly, type AssemblyDifference, type PluginAssemblyDriftData, type PluginId, type RecordedAssembly, type SlotId,
} from '@product/protocol';
import { SLOT_ORDER, SLOT_SPECS } from './registry.js';

export interface AssemblyFileState { assembly: Assembly; hash: string; source: 'data_dir' | 'cli' }

export interface DriftResult {
  data: PluginAssemblyDriftData;
  /** The incumbent of the position that actually took effect after the detention (only if the list or record is entered, the rest is the defaulter).*/
  effectiveSlots: Partial<Record<SlotId, PluginId>>;
}

/** From the extrapolation status of the execution record assembly;there is no such item as null Or the format is not right.null. */
export function recordedAssemblyOf(state: unknown): RecordedAssembly | null {
  if (!isPlainObject(state)) return null;
  const checked = recordedAssembly.check(state['assembly']);
  return checked.ok ? checked.value : null;
}

/** Remember to approve the current list plugin.assembly_accepted assembly (section 7.4): third-party plugins copied, only listed as not defaulting.*/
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

/** Empty assembly: No third-party plugin, no position changed.*/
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
