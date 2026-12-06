// Scratch check (01 Section 7.5 Section 6, Section 8.1;08 Section 14.6): Snapshot.state Yeah.client Opacity. When the interface is in hand, it's recognized here.WorldState.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, parseJson, type JsonValue, type Snapshot } from '@product/protocol';
import { readWorldSnapshot, worldStateSchema } from '../src/snapshot.js';
import * as entry from '../src/index.js';
import { createWorldProjection } from '../src/world.js';
import { event } from './support/events.js';

const ROOT = 'tsk_01ARYZ6S41TSV4RRFFQ69G5FR0';
const projection = createWorldProjection();
const state = projection.apply(projection.initial(), event(7, 'task.created', {
  taskId: ROOT, parentId: null, title: '写', request: '写', workspace: '/w', team: { source: 'none' }, start: 'solo',
  leadAgentId: 'agt_01ARYZ6S41TSV4RRFFQ69G5FHD', maxParallel: 1,
}));

function roundTrip(value: unknown): JsonValue {
  const parsed = parseJson(JSON.stringify(value), json());
  assert.ok(parsed.ok);
  return parsed.value;
}

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return { atSeq: 7, projectionVersion: projection.projectionVersion, state: roundTrip(state), ...over };
}

function issues(snapshot: Snapshot): string[] {
  const checked = readWorldSnapshot(snapshot);
  assert.equal(checked.ok, false);
  return checked.ok ? [] : checked.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

test('合格的快照原样认成 WorldState，可以接着推', () => {
  const checked = readWorldSnapshot(snap());
  assert.ok(checked.ok);
  assert.equal(checked.value.tasks[ROOT]?.status.value, 'running');
  const next = projection.apply(checked.value, event(8, 'task.paused', { taskId: ROOT, reason: 'user' }));
  assert.equal(next.tasks[ROOT]?.status.value, 'paused');
});

test('推算规则版本不同的快照作废（01 第 7.5 节第 6 条）', () => {
  assert.match(issues(snap({ projectionVersion: 'tasks@0' })).join('\n'), /projectionVersion/);
});

test('state 的头字段与外层对不上、缺领域字段、领域里的条目不是对象，逐条报出', () => {
  const broken = { ...state, headSeq: 6, agents: undefined, tasks: { [ROOT]: 3 } };
  const found = issues(snap({ state: roundTrip(broken) }));
  assert.deepEqual(found.map((line) => line.split(':')[0]), ['state.headSeq', 'state.agents', `state.tasks.${ROOT}`]);
});

test('列表型领域（handoffs）要是数组、每项是对象；记录型领域是数组也不合格', () => {
  const found = issues(snap({ state: roundTrip({ ...state, tasks: [], handoffs: {} }) }));
  assert.deepEqual(found, ['state.handoffs: 期望数组', 'state.tasks: 期望对象']);
  const items = issues(snap({ state: roundTrip({ ...state, handoffs: [3] }) }));
  assert.deepEqual(items.map((line) => line.split(':')[0]), ['state.handoffs[0]']);
});

test('单个带依据的领域字段（mode）不合 Tracked 的形状时报出', () => {
  const found = issues(snap({ state: roundTrip({ ...state, mode: { value: 'read_only' } }) }));
  assert.deepEqual(found.map((line) => line.split(':')[0]), ['state.mode']);
});

test('state 不是对象', () => {
  assert.deepEqual(issues(snap({ state: [] })).map((line) => line.split(':')[0]), ['state']);
});

test('worldStateSchema：B2 读快照用的 Schema，认 state 本身；路径从 state 的根算起，包入口导出', () => {
  assert.equal(entry.worldStateSchema, worldStateSchema);
  const good = worldStateSchema.check(roundTrip(state));
  assert.ok(good.ok);
  assert.equal(good.value.headSeq, 7);
  const bad = worldStateSchema.check({ ...(roundTrip(state) as object), projectionVersion: 'old', tasks: 'x' }, 'snapshot.state');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.ok ? [] : bad.issues.map((issue) => issue.path).sort(), ['snapshot.state.projectionVersion', 'snapshot.state.tasks']);
  const notObject = worldStateSchema.check(3);
  assert.deepEqual(notObject.ok ? [] : notObject.issues.map((issue) => issue.path), ['']);
});
