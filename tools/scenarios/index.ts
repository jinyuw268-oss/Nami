// The scene list: certainty self-measurement, C And the acceptance entries are taken from here... twice in two separate directories (11, section 5.6), compare How to decide:
// hash- It's the last one.hash (Only the scenes of the record that do not show the path can be compared to this); normalized Compared to a regular sequence.
// Both of them and the gold files.fixtures/golden/- Your name.events.jsonl More than regularized sequences.
import { askThenDeliver } from './1-ask.js';
import { notes } from './1-notes.js';
import type { OpenOptions, Scenario } from './harness.js';
import {
  FAIL_SCRIPT, HANDOFF_SCRIPT, PAUSE_SCRIPT, PARALLEL_SCRIPT, REASSIGN_SCRIPT,
  mountReassign, playFail, playHandoff, playParallel, playPause, playReassign,
} from './stage2-golden.js';

export interface ScenarioDef {
  name: string;
  script: string;
  tier: 'T3a' | 'T3b';
  compare: 'hash' | 'normalized';
  /** open Before you put the scene in your own tool.run-one Each process is only one scene.*/
  mount?(): Pick<OpenOptions, 'providers'>;
  run(s: Scenario): Promise<unknown>;
}

export const SCENARIOS: readonly ScenarioDef[] = Object.freeze([
  { name: '1-notes', script: '1-notes', tier: 'T3a', compare: 'normalized', run: notes },
  { name: '1-ask', script: '1-ask', tier: 'T3a', compare: 'normalized', run: askThenDeliver },
  { name: '2-parallel', script: PARALLEL_SCRIPT, tier: 'T3a', compare: 'normalized', run: playParallel },
  { name: '2-handoff', script: HANDOFF_SCRIPT, tier: 'T3a', compare: 'normalized', run: playHandoff },
  { name: '2-fail', script: FAIL_SCRIPT, tier: 'T3a', compare: 'normalized', run: playFail },
  { name: '2-reassign', script: REASSIGN_SCRIPT, tier: 'T3a', compare: 'normalized', run: playReassign, mount: mountReassign },
  { name: '2-pause', script: PAUSE_SCRIPT, tier: 'T3a', compare: 'normalized', run: playPause },
]);

export { Scenario, USER, type OpenOptions } from './harness.js';
export { normalize, type NormalizeInput } from './normalize.js';
