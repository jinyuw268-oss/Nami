// Circumstances 1-ask End-to-end: really organized, really done.createRuntimePlugin Ask the user to answer the user, and continue the delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askThenDeliver } from '../../scenarios/1-ask.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('1-ask：Agent 问用户后停下来等，回答送进下一次调用，接着写文件交付；记录过全部不变量', async () => {
  const s = await Scenario.open({ root: ROOT, script: '1-ask' });
  try {
    const { questionId, answerId, events } = await askThenDeliver(s);
    const types = events.map((e) => e.type);
    assert.ok(types.includes('task.completed'), `没完成：${types.slice(-12).join(', ')}`);
    const question = events.find((e) => isEvent(e, 'message.sent') && e.data.messageId === questionId);
    assert.ok(question !== undefined && isEvent(question, 'message.sent'));
    assert.equal(question.data.kind, 'question');
    assert.equal(question.data.route, 'user');
    const ended = events.find((e) => isEvent(e, 'agent.waiting_ended'));
    assert.ok(ended !== undefined && isEvent(ended, 'agent.waiting_ended'));
    assert.equal(ended.data.outcome, 'satisfied');
    const answer = events.find((e) => isEvent(e, 'message.sent') && e.data.messageId === answerId);
    assert.ok(answer !== undefined && isEvent(answer, 'message.sent'));
    assert.equal(answer.data.route, 'wake');
    const delivered = events.find((e) => isEvent(e, 'message.delivered') && e.data.messageId === answerId);
    assert.ok(delivered !== undefined, '回答进了下一次模型调用');
    assert.ok(answer.seq < ended.seq && ended.seq < delivered.seq);
    assert.equal(fs.readFileSync(path.join(s.dirs.workspace, 'greeting.txt'), 'utf8'), 'Hi there, buddy!\n');
    assert.deepEqual(s.scriptedViolations(), [], '脚本的 expect 全对上');
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});
