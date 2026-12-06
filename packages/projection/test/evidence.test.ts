// Evidence (in thousands of euros)04b Section 6.3: buildEvidence Only from the events in this assignment, without a model; the same event always produces the same evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { buildEvidence } from '../src/evidence.js';
import * as entry from '../src/index.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const T1 = `tcl_${ULID}T1`;
const T2 = `tcl_${ULID}T2`;
const MC = `mdl_${ULID}M1`;
const HASH = 'a'.repeat(64);
const blob = { hash: HASH, size: 2, mime: 'text/plain' };
const usage = (input: number, output: number): JsonValue => ({ input, output, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' });

function list(steps: readonly [EventType, JsonValue][]): EventEnvelope[] {
  return steps.map(([type, data], i) => event(i + 10, type, data));
}

test('空的事件：时间窗和各项计数都是 0', () => {
  const evidence = buildEvidence([]);
  assert.deepEqual(evidence.window, { fromSeq: 0, toSeq: 0, startedAt: 0, endedAt: 0 });
  assert.equal(evidence.tools.total, 0);
  assert.deepEqual(evidence.files, []);
});

test('模型调用、工具调用、改过的文件、产出、错误、打转提醒都从事件数出来；包入口导出', () => {
  assert.equal(entry.buildEvidence, buildEvidence);
  const evidence = buildEvidence(list([
    ['model.call_started', { callId: MC }],
    ['model.call_finished', { callId: MC, usage: usage(100, 20) }],
    ['tool.call_requested', { toolCallId: T1, tool: 'fs_write', summary: '写 notes.md' }],
    ['tool.call_started', { toolCallId: T1, summary: '写 notes.md' }],
    ['tool.call_finished', {
      toolCallId: T1, ok: true, result: blob, effectsComplete: true, durationMs: 5,
      effects: [{ op: 'create', path: '/w/notes.md', sha256: HASH, size: 2 }],
    }],
    ['tool.call_requested', { toolCallId: T2, tool: 'cmd_run', summary: '运行 ls' }],
    ['tool.call_failed', { toolCallId: T2, error: { kind: 'timeout', message: '超时了' }, started: true }],
    ['model.call_failed', { callId: MC, kind: 'network', message: '连接断了' }],
    ['artifact.recorded', { artifactId: `art_${ULID}A1` }],
    ['agent.loop_detected', { rule: 'repeat', level: 'warning' }],
  ]));
  assert.deepEqual(evidence.window, { fromSeq: 10, toSeq: 19, startedAt: 10_000, endedAt: 19_000 });
  assert.deepEqual(evidence.model, { calls: 1, failed: 1, inputTokens: 100, outputTokens: 20 });
  assert.deepEqual(evidence.tools, { total: 2, ok: 1, failed: 1, rejected: 0, byTool: { cmd_run: 1, fs_write: 1 } });
  assert.deepEqual(evidence.notable, [
    { seq: 14, toolCallId: T1, summary: '写 notes.md', result: 'ok', files: 1 },
    { seq: 16, toolCallId: T2, summary: '运行 ls', result: 'failed', files: 0 },
  ]);
  assert.deepEqual(evidence.files, [{ path: '/w/notes.md', op: 'create', sha256: HASH, lastWriteSeq: 14 }]);
  assert.deepEqual(evidence.artifacts, [`art_${ULID}A1`]);
  assert.deepEqual(evidence.errors, [{ seq: 16, summary: '运行 ls：超时了' }, { seq: 17, summary: '模型调用失败：连接断了' }]);
  assert.equal(evidence.loopWarnings, 1);
  assert.equal(evidence.compactions, 0);
});

test('同一路径改多次，按路径合并成最后一次', () => {
  const finished = (id: string, op: string): [EventType, JsonValue] => ['tool.call_finished', {
    toolCallId: id, ok: true, result: blob, effectsComplete: true, durationMs: 1, effects: [{ op, path: '/w/a.md' }],
  }];
  const evidence = buildEvidence(list([finished(T1, 'create'), finished(T2, 'modify')]));
  assert.deepEqual(evidence.files, [{ path: '/w/a.md', op: 'modify', lastWriteSeq: 11 }]);
});
