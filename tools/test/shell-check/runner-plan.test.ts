import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IdleVerdict } from '../../shell-check/idle.js';
import { decide, NOT_PLANNED, PLAN, type EntryStatus } from '../../shell-check/runner.js';

const IDLE: IdleVerdict = { ok: true, idleSec: 999 };
const BUSY: IdleVerdict = { ok: false, reason: '用户 12 秒前还在动键盘或鼠标' };

test('[Z-473] 负载 39.9 且空闲：起；起之前先看空闲再看负载；计时类重试要负载低于 20', () => {
  const entries: EntryStatus[] = PLAN.map((entry) => ({ id: entry.id, state: 'pending', attempts: 0, needsQuiet: false, quietRetried: false, lastExit: null, report: undefined, summary: undefined, finishedAt: undefined, systemPromptDenied: false }));
  assert.deepEqual(decide(entries, IDLE, 39.9), { kind: 'run', entry: PLAN[0] });
  assert.equal(decide(entries, IDLE, 40)?.kind, 'wait');
  assert.equal(decide(entries, BUSY, 0)?.kind, 'wait');
  const restart = entries.map((entry) => (entry.id === 'restart' ? { ...entry, needsQuiet: true } : { ...entry, state: 'pass' as const }));
  assert.equal(decide(restart, IDLE, 25)?.kind, 'wait');
  assert.equal(decide(restart, IDLE, 19.9)?.kind, 'run');
  assert.equal(decide(entries.map((entry) => ({ ...entry, state: 'pass' as const })), IDLE, 0), undefined);
});

test('[Z-473][Z-497] 计划：先跑不碰原生框的，原生框的在后面；会引出系统提示的摄像头那一遍和应用内探针不排；本人确认已排（K 给出了引出办法）', () => {
  const ids = PLAN.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const expected of ['smoke', 'ls-smoke', 'page', 'session-memory', 'restart', 'env-i', 'st09', 'write-failure', 'native-external-link', 'native-download', 'native-pick-folder', 'native-owner-confirm', 'native-write-failure']) assert.ok(ids.includes(expected), expected);
  assert.ok(!PLAN.some((entry) => entry.args.includes('--camera')), '摄像头那一遍不排（Z-497）');
  assert.ok(ids.indexOf('native-external-link') > ids.indexOf('st09'));
  assert.ok(ids.indexOf('native-owner-confirm') > ids.indexOf('native-pick-folder'));
  assert.deepEqual(NOT_PLANNED.map((entry) => entry.id), ['page-camera', 'app-probes']);
  assert.equal(PLAN.find((entry) => entry.id === 'restart')?.timing, true);
});
