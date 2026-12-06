// Rule of reasoning for computer sessions and backstage processes (06 Section 2.3): On I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import type { ComputerSessionState } from '../src/rules/computers.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const AGENT = `agt_${ULID}AG`;
const CPS = `cps_${ULID}C1`;
const PRC = `prc_${ULID}R1`;
const IMAGE = { blobId: `blb_${ULID}B1`, size: 3, sha256: '0'.repeat(64) };

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}
function sessionOf(state: Projected<WorldState>): ComputerSessionState {
  const found = state.computers[CPS];
  assert.ok(found, '没有这个会话');
  return found;
}

const started = (kind: 'browser' | 'desktop'): Step => ['computer.session_started', {
  computerSessionId: CPS, agentId: AGENT, kind, provider: 'local', computerId: 'local',
}];
const keyframe = (phase: string): Step => ['computer.keyframe', { computerSessionId: CPS, image: IMAGE, phase, epoch: 1, width: 10, height: 10 }];
const takeover = (actor: EventEnvelope['actor'], cause?: number): Step => [
  'intervention.takeover_started', { agentId: AGENT, computerSessionId: CPS }, { actor, ...(cause === undefined ? {} : { cause }) },
];

test('浏览器会话：开始即可用、不用先观察；页面载入记下网址和标题；结束记原因', () => {
  const state = run([
    started('browser'), ['browser.page_loaded', { computerSessionId: CPS, url: 'https://a.example', title: 'A', tabId: 't1', byUser: false }],
    ['computer.session_ended', { computerSessionId: CPS, reason: 'assignment_ended' }],
  ]);
  const session = sessionOf(state);
  assert.equal(session.needsObserve.value, false);
  assert.deepEqual(session.page?.value, { url: 'https://a.example', title: 'A' });
  assert.equal(session.status.value, 'ended');
  assert.equal(session.endReason, 'assignment_ended');
});

test('桌面会话开始后要先观察：第一张 observe 关键帧之后才不用；之前的 before 帧不算', () => {
  assert.equal(sessionOf(run([started('desktop'), keyframe('before')])).needsObserve.value, true);
  const observed = sessionOf(run([started('desktop'), keyframe('before'), keyframe('observe')]));
  assert.equal(observed.needsObserve.value, false);
  assert.deepEqual(observed.needsObserve.basis, [3]);
  assert.deepEqual(observed.lastKeyframe?.basis, [3]);
});

test('接管：你发起的记 takeover；系统因你动了鼠标键盘发起的记 user_input，依据含 cause；交还后要重新观察', () => {
  const byUser = sessionOf(run([started('browser'), takeover({ kind: 'user' })]));
  assert.equal(byUser.status.value, 'paused');
  assert.deepEqual(byUser.pausedBy?.value, { by: 'user', reason: 'takeover' });
  const bySystem = sessionOf(run([started('desktop'), ['desktop.user_input_detected', {}], takeover({ kind: 'system', module: 'exec' }, 2)]));
  assert.deepEqual(bySystem.pausedBy?.value, { by: 'system', reason: 'user_input' });
  assert.deepEqual(bySystem.pausedBy?.basis, [2, 3]);
  const released = sessionOf(run([
    started('browser'), takeover({ kind: 'user' }),
    ['intervention.takeover_released', { agentId: AGENT, computerSessionId: CPS, by: 'user', durationMs: 5 }],
  ]));
  assert.equal(released.status.value, 'active');
  assert.equal(released.needsObserve.value, true);
});

test('后台进程：开始时记 Agent、工具调用、进程号，在跑；退出后不在跑', () => {
  const start: Step = ['computer.process_started', {
    processId: PRC, agentId: AGENT, toolCallId: `tcl_${ULID}T1`, runId: `run_${ULID}U1`, name: 'dev', command: 'npm run dev', pid: 4242, sandbox: 'enforce',
  }];
  assert.deepEqual(run([start]).processes[PRC], { agentId: AGENT, toolCallId: `tcl_${ULID}T1`, pid: 4242, running: true });
  const exited = run([start, ['computer.process_exited', { processId: PRC, exitCode: 0, signal: null, reason: 'stopped' }]]);
  assert.equal(exited.processes[PRC]?.running, false);
});
