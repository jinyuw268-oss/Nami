// 场景清单：确定性自测、C 的验收条目都从这里取。两次运行在两个不同的目录里（11 第 5.6 节），compare 决定怎么比：
// hash 比最后一条的 hash（只有记录里不出现路径的场景能这样比）；normalized 比规范化后的序列（碰真实文件、进程的场景）。
// 两者都和黄金文件 fixtures/golden/<名>.events.jsonl 比规范化序列。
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
  /** open 之前装场景自己的工具。run-one 每个进程只跑一个场景。 */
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
