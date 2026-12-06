// Event number according to the number of the panel to be listed (Section 9.1): Each open object can receive a set of serial numbers from the extrapolation state.
// Now three lines are taken: the dialogue entries, a section of the time line (entry, with a serial number, task (status.basis) Unlock the banner completely (world.mode.basis).
// Other types (Agent Status, connect, dialogue lines, actions, planned jobs, costs) wait for the corresponding displays and extrapolations to be released and returned.undefined The panel says, "This is not the basis."
import type { Seq } from '@product/protocol';
import type { WorldState } from '@product/projection';
import type { BasisTarget } from '../local.js';

export function basisSeqs(target: BasisTarget, world: WorldState): readonly Seq[] | undefined {
  switch (target.kind) {
    case 'entry': return target.seqs;
    case 'task': return world.tasks[target.taskId]?.status.basis ?? [];
    case 'banner': return target.banner === 'full_access' ? world.mode.basis : undefined;
    default: return undefined;
  }
}
