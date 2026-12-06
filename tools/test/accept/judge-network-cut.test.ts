import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RecordedEvent } from '@product/testkit';
import { cutClock, CUT_PHRASE, decideNetworkCut, judgeNetworkCut, readCutDisplay } from '../../accept/judge/network-cut.js';

const ev = (seq: number, type: string, data?: unknown): RecordedEvent => ({ seq, type, data });
const failedCall = (over: Record<string, unknown> = {}): RecordedEvent => ev(3, 'model.call_failed', { kind: 'timeout', stage: 'connect', willRetry: false, ...over });
const created = ev(1, 'task.created');
const started = ev(2, 'model.call_started');
const taskFailed = ev(4, 'task.failed');
const GOOD = [created, started, failedCall(), taskFailed];
const TIMES = { callStartedAt: 1000, failedAt: 31_500, timeoutMs: 30_000 };
const withFailure = (over: Record<string, unknown>): RecordedEvent[] => [created, started, failedCall(over), taskFailed];

test('[1-3] 断网：35 秒内模型调用以 timeout 失败、任务失败、之后没有再工作，没有问题', () => {
  assert.deepEqual(judgeNetworkCut(GOOD, TIMES), []);
  assert.deepEqual(judgeNetworkCut(withFailure({ kind: 'network', stage: 'stream' }), TIMES), []);
});

test('[1-3] 断网：没有失败、失败太晚、种类不对、还在重试、任务没失败、失败后还在工作，各自报出来', () => {
  assert.match(judgeNetworkCut([created], TIMES).join('；'), /没有 model.call_started/);
  assert.match(judgeNetworkCut([started], TIMES).join('；'), /没有 model.call_failed/);
  assert.match(judgeNetworkCut(GOOD, { ...TIMES, failedAt: 40_000 }).join('；'), /失败记得太晚：39000 毫秒，判定窗 35000 毫秒/);
  assert.match(judgeNetworkCut(GOOD, { ...TIMES, failedAt: undefined }).join('；'), /35000 毫秒内没有记下失败/);
  assert.match(judgeNetworkCut(withFailure({ kind: 'http' }), TIMES).join('；'), /种类是 http/);
  assert.match(judgeNetworkCut(withFailure({ stage: 'prepare' }), TIMES).join('；'), /阶段是 prepare/);
  assert.match(judgeNetworkCut(withFailure({ willRetry: true }), TIMES).join('；'), /willRetry 是 true/);
  assert.match(judgeNetworkCut([created, started, failedCall()], TIMES).join('；'), /没有 task.failed/);
  assert.match(judgeNetworkCut([...GOOD, ev(5, 'model.output_started')], TIMES).join('；'), /失败之后还有 model.output_started/);
});

test('[1-3] 判定窗从被吞掉的那次调用开始算，不是从更早那次已经成功的调用', () => {
  const list = [
    { seq: 1, type: 'model.call_started', data: { callId: 'a' }, ts: 1_000 },
    { seq: 2, type: 'model.call_finished', data: { callId: 'a' }, ts: 1_200 },
    { seq: 3, type: 'model.call_started', data: { callId: 'b' }, ts: 1_500 },
    { seq: 4, type: 'model.call_failed', data: { callId: 'b', kind: 'timeout', willRetry: false }, ts: 31_500 },
  ];
  assert.deepEqual(cutClock(list), { callStartedAt: 1_500, failedAt: 31_500 });
  assert.deepEqual(cutClock([{ seq: 2, type: 'model.call_started', ts: 1_000 }]), { callStartedAt: 1_000, failedAt: undefined });
});

test('[1-3] 对上「出错：模型连接中断」且此后不再工作才通过；对不上记没运行', () => {
  const matched = { setup: [], methodProblems: [], recordProblems: [], phrase: CUT_PHRASE, elapsedMs: 30_100, workingAfter: [], foldError: undefined };
  assert.equal(decideNetworkCut(matched).status, 'pass');
  assert.match(decideNetworkCut(matched).notes.join(''), new RegExp(CUT_PHRASE));
  const late = decideNetworkCut({ ...matched, elapsedMs: 36_000 });
  assert.equal(late.status, 'not_run');
  assert.match(late.notes.join(''), /36000 毫秒/);
  const other = decideNetworkCut({ ...matched, phrase: '出错：服务商返回错误' });
  assert.equal(other.status, 'not_run');
  assert.match(other.notes.join(''), /服务商返回错误/);
  const back = decideNetworkCut({ ...matched, workingAfter: ['工作中·等模型回复（第 9 条 model.call_started）'] });
  assert.equal(back.status, 'not_run');
  assert.match(back.notes.join(''), /又在工作/);
  const stuck = decideNetworkCut({ ...matched, setup: ['task.create 回了 409'] });
  assert.equal(stuck.status, 'not_run');
  assert.match(stuck.notes.join(''), /没有跑到能按 12 判定/);
  assert.equal(readCutDisplay([], undefined).phrase, undefined);
});
