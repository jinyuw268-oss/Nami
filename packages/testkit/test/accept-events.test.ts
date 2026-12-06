import { test } from 'node:test';
import assert from 'node:assert/strict';
import { events, type RecordedEvent } from '../src/accept/events.js';

function ev(seq: number, type: string, data?: unknown, corr?: string): RecordedEvent {
  return corr === undefined ? { seq, type, data } : { seq, type, data, corr };
}

const journal: RecordedEvent[] = [
  ev(1, 'task.created', { title: 'notes' }),
  ev(2, 'model.call_started', { model: 'fake' }, 'c1'),
  ev(3, 'tool.call_started', { tool: 'fs.write', path: '/w/notes.txt', args: { lines: 3 } }, 't1'),
  ev(4, 'tool.call_finished', { tool: 'fs.write', ok: true }, 't1'),
  ev(5, 'model.call_finished', { model: 'fake', usage: { in: 10, out: 5 } }, 'c1'),
  ev(6, 'task.finished', { ok: true }),
];

test('events.has：按类型找，where 给对象时按数据里的字段做部分匹配（可嵌套），给函数时由函数判断', () => {
  const q = events(journal);
  assert.equal(q.has('task.created'), true);
  assert.equal(q.has('task.created', { title: 'notes' }), true);
  assert.equal(q.has('task.created', { title: 'other' }), false);
  assert.equal(q.has('tool.call_started', { args: { lines: 3 } }), true);
  assert.equal(q.has('tool.call_started', { args: { lines: 4 } }), false);
  assert.equal(q.has('model.call_finished', (event) => event.seq === 5), true);
  assert.equal(q.has('no.such.type'), false);
  assert.equal(q.find('model.call_started').length, 1);
});

test('events.count：数量必须正好相等', () => {
  const q = events(journal);
  assert.equal(q.count('tool.call_started', 1), true);
  assert.equal(q.count('tool.call_started', 2), false);
  assert.equal(q.count('no.such.type', 0), true);
  assert.equal(q.count('model.call_started', 1, { model: 'fake' }), true);
});

test('events.before：两件事都发生过，且 a 第一次出现在 b 第一次出现之前', () => {
  const q = events(journal);
  assert.equal(q.before({ type: 'model.call_started' }, { type: 'tool.call_started' }), true);
  assert.equal(q.before({ type: 'tool.call_started' }, { type: 'model.call_started' }), false);
  assert.equal(q.before({ type: 'task.created' }, { type: 'no.such.type' }), false);
  assert.equal(q.before({ type: 'no.such.type' }, { type: 'task.finished' }), false);
});

test('events.absentAfter：某件事发生之后，没有再出现指定的事件；那件事没发生过就无从判断，给 false', () => {
  const q = events(journal);
  assert.equal(q.absentAfter('tool.call_started', undefined, { type: 'tool.call_finished' }), true);
  assert.equal(q.absentAfter('model.call_finished', undefined, { type: 'tool.call_finished' }), false);
  assert.equal(q.absentAfter('tool.call_started', { tool: 'fs.write' }, { type: 'tool.call_started' }), true);
  assert.equal(q.absentAfter('task.finished', undefined, { type: 'no.such.type' }), false);
});

test('events.overlap：两段（从某事件到某事件）的序号区间有交叠；缺头缺尾的段给 false', () => {
  const q = events(journal);
  const model = { from: { type: 'model.call_started' }, to: { type: 'model.call_finished' } };
  const tool = { from: { type: 'tool.call_started' }, to: { type: 'tool.call_finished' } };
  const after = { from: { type: 'task.finished' }, to: { type: 'task.finished' } };
  assert.equal(q.overlap(model, tool), true);
  assert.equal(q.overlap(tool, after), false);
  assert.equal(q.overlap(model, { from: { type: 'no.such.type' }, to: { type: 'task.finished' } }), false);
});

test('events.pairs：开始和结束成对，有 corr 的按 corr 配，没有的按先后配；列出没配上的', () => {
  const q = events(journal);
  const ok = q.pairs('tool.call_started', 'tool.call_finished');
  assert.equal(ok.complete, true);
  assert.equal(ok.pairs, 1);
  const open = events([...journal, ev(7, 'tool.call_started', { tool: 'shell' }, 't2')]).pairs('tool.call_started', 'tool.call_finished');
  assert.equal(open.complete, false);
  assert.deepEqual(open.unmatchedStarts.map((e) => e.seq), [7]);
  const orphan = events([ev(1, 'b'), ev(2, 'a'), ev(3, 'b')]).pairs('a', 'b');
  assert.deepEqual(orphan.unmatchedEnds.map((e) => e.seq), [1]);
  assert.equal(orphan.pairs, 1);
});
