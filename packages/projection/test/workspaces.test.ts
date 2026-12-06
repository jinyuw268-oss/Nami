// Used task folders (01 Section 7.2)usedWorkspaces;share photographs 04b It's...UsedWorkspace).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const AGENT = `agt_${ULID}A1`;

type Step = [EventType, JsonValue, number];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, ts], i): Projected<WorldState> => projection.apply(state, event(i + 1, type, data, undefined, ts)), projection.initial());
}
const root = (n: number, workspace: string, ts: number): Step => ['task.created', {
  taskId: `tsk_${ULID}R${n}`, parentId: null, title: '写', request: '写', workspace, team: { source: 'none' }, start: 'solo', leadAgentId: AGENT, maxParallel: 1,
}, ts];

test('每条根任务的 task.created 按 workspace 原样作键：最近时间、最近的根任务、根任务数', () => {
  const state = run([root(1, '/w/a', 5_000), root(2, '/w/b', 6_000), root(3, '/w/a', 7_000)]);
  assert.deepEqual(state.usedWorkspaces['/w/a'], { path: '/w/a', lastUsedAt: 7_000, lastRootTaskId: `tsk_${ULID}R3`, rootTaskCount: 2 });
  assert.deepEqual(state.usedWorkspaces['/w/b'], { path: '/w/b', lastUsedAt: 6_000, lastRootTaskId: `tsk_${ULID}R2`, rootTaskCount: 1 });
});

test('子任务的 task.created 不算', () => {
  const state = run([root(1, '/w/a', 5_000), ['task.created', {
    taskId: `tsk_${ULID}C1`, parentId: `tsk_${ULID}R1`, title: '子', brief: '说明', planId: `pln_${ULID}P1`, planItemId: 'c1', revision: 1,
    assigneeAgentId: AGENT, dependsOn: [], expectedOutputs: [{ key: 'out', name: '产出', kind: 'text' }], layers: [], provider: 'builtin',
  }, 6_000]]);
  assert.deepEqual(Object.keys(state.usedWorkspaces), ['/w/a']);
});
