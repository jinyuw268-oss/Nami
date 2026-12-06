import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectAnswers } from '../../accept/answer.js';
import { applyAnswer, parseAnswers } from '../../accept/answers.js';
import { runProcess } from '../../verify/proc.js';
import { repoRoot } from '../../check/lib/files.js';
import type { AcceptanceItem } from '../../accept/types.js';

function manual(id: string, style?: 'first_use'): AcceptanceItem {
  const steps = [{ do: '打开安装包', expect: '看到欢迎页' }, { do: '建第一个任务', expect: '任务跑通' }];
  return { id, stage: 1, title: `条目 ${id}`, source: 's', kind: 'manual', needs: [], verdictBy: ['human'], manual: { ...(style === undefined ? {} : { style }), prepare: [], steps, pass: '看到', evidence: [] } };
}

function script(lines: string[]): (question: string) => Promise<string> {
  const queue = [...lines];
  return (question) => {
    const next = queue.shift();
    return next === undefined ? Promise.reject(new Error(`脚本没有回答这个问题：${question}`)) : Promise.resolve(next);
  };
}

test('accept:answer 的提问：逐项问结论和一句话；答错了重问；已经回答过的不再问', async () => {
  const done = parseAnswers({ version: 1, answers: { '1-2': { verdict: 'pass', note: '以前答过', answeredAt: 1 } } });
  const ask = script(['也许', '通过', '', '亲眼看到', '2', '没弹窗']);
  const result = await collectAnswers([manual('1-1'), manual('1-2'), manual('1-3')], done, ask, () => 99);
  assert.deepEqual(result.answers['1-1'], { verdict: 'pass', note: '亲眼看到', answeredAt: 99 });
  assert.equal(result.answers['1-2']?.note, '以前答过');
  assert.deepEqual(result.answers['1-3'], { verdict: 'fail', note: '没弹窗', answeredAt: 99 });
});

test('accept:answer 的提问：首次使用测试每一步记一行，卡住的问现象和结果，可以补记临时发生的步骤', async () => {
  const ask = script(['是', '否', '是', '停了 30 秒', '1', '重新点了一次', '有一步没写：重启电脑', '是', '看不懂提示', '2', '', '', '通过', '走完了']);
  const result = await collectAnswers([manual('1-1', 'first_use')], parseAnswers({ version: 1, answers: {} }), ask, () => 7);
  const answer = result.answers['1-1'];
  assert.equal(answer?.noTerminal, true);
  assert.deepEqual(answer?.firstUse, [
    { step: '打开安装包', stuck: false, symptom: '', outcome: 'none' },
    { step: '建第一个任务', stuck: true, symptom: '停了 30 秒', outcome: 'handled', note: '重新点了一次' },
    { step: '有一步没写：重启电脑', stuck: true, symptom: '看不懂提示', outcome: 'follow_up' },
  ]);
  const pending = { status: 'pending_user' as const, evidence: [], notes: [], startedAt: 0, finishedAt: 0 };
  assert.equal(applyAnswer(pending, answer).status, 'pass');
});

test('accept 的 manual.json：格式不对就报错，不当没回答（手改坏了要让人看见）', () => {
  assert.throws(() => parseAnswers({ version: 2, answers: {} }), /格式不对/);
  assert.throws(() => parseAnswers({ version: 1, answers: { '1-1': { verdict: 'maybe', note: 'x', answeredAt: 1 } } }), /verdict/);
  assert.throws(() => parseAnswers({ version: 1, answers: { '1-1': { verdict: 'pass', note: ' ', answeredAt: 1 } } }), /没有说明/);
  assert.throws(() => parseAnswers({ version: 1, answers: { '1-1': { verdict: 'pass', note: 'x', answeredAt: 1, firstUse: [{ step: 's' }] } } }), /firstUse/);
});

test('accept:answer 的入口：标准输入不是终端就拒绝，退出码 2，不读任何输入（助手不得代答人工项）', async () => {
  const result = await runProcess(process.execPath, ['tools/dist/accept/answer.js', '--run', 'whatever'], { cwd: repoRoot });
  assert.equal(result.code, 2);
  assert.match(result.output, /只接受交互终端的输入/);
});
