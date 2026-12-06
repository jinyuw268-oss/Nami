import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAnswer, firstUseOk, type ManualAnswers } from '../../accept/answers.js';
import { runItems, type RunOptions } from '../../accept/run.js';
import { outcome, type AcceptanceItem, type FirstUseStepRecord, type ItemResult } from '../../accept/types.js';

const checklist = { prepare: ['启动开发版'], steps: [{ do: '点批准', expect: '2 秒内显示已批准' }], pass: '看到已批准', evidence: ['截图'] };

function item(id: string, extra: Partial<AcceptanceItem>): AcceptanceItem {
  return { id, stage: 1, title: `条目 ${id}`, source: '立项', kind: 'auto', needs: [], verdictBy: ['journal'], ...extra };
}

function options(extra: Partial<RunOptions> = {}): RunOptions {
  return { root: '.', stage: 1, profile: 'ci', have: new Set(), runDir: 'out/acceptance/run-1', log: () => {}, ...extra };
}

const passes = (): Promise<ItemResult> => Promise.resolve(outcome('pass', ['都对'], [{ label: '记录', path: 'out/x.json' }], 1));
const fails = (): Promise<ItemResult> => Promise.resolve(outcome('fail', ['少了一条'], [], 1));

async function statusOf(it: AcceptanceItem, extra: Partial<RunOptions> = {}): Promise<{ status: string; notes: string }> {
  const [run] = await runItems([it], options(extra));
  return { status: run?.result.status ?? 'missing', notes: (run?.result.notes ?? []).join('；') };
}

test('accept 运行器：四种结果各有出处——通过、不通过、没运行、等你判定', async () => {
  assert.equal((await statusOf(item('1-1', { run: passes }))).status, 'pass');
  assert.equal((await statusOf(item('1-2', { run: fails }))).status, 'fail');
  assert.equal((await statusOf(item('1-3', {}))).status, 'not_run');
  assert.equal((await statusOf(item('1-4', { kind: 'manual', verdictBy: ['human'], manual: checklist }))).status, 'pending_user');
});

test('accept 运行器：needs 不满足记没运行并写明缺什么；运行函数抛错记不通过，不让整个运行停下', async () => {
  const lacking = await statusOf(item('1-5', { needs: ['real_model', 'phone'], run: passes }));
  assert.equal(lacking.status, 'not_run');
  assert.match(lacking.notes, /real_model.*phone/);
  const have = await statusOf(item('1-5', { needs: ['real_model'], run: passes }), { have: new Set(['real_model']) });
  assert.equal(have.status, 'pass');
  const broke = await statusOf(item('1-6', { run: () => Promise.reject(new Error('夹具服务器起不来')) }));
  assert.equal(broke.status, 'fail');
  assert.match(broke.notes, /夹具服务器起不来/);
});

test('accept 运行器：semi 的自动部分过了就停在“等你判定”，没过直接不通过；evidenceDir 按运行目录加条目编号给', async () => {
  const semi = { kind: 'semi' as const, verdictBy: ['net' as const, 'human' as const], manual: checklist };
  assert.equal((await statusOf(item('1-7', { ...semi, run: passes }))).status, 'pending_user');
  assert.equal((await statusOf(item('1-8', { ...semi, run: fails }))).status, 'fail');
  let seen = '';
  await runItems([item('1-9', { run: (ctx) => { seen = ctx.evidenceDir; return passes(); } })], options());
  assert.equal(seen, 'out/acceptance/run-1/1-9');
});

test('accept 人工回答：通过、不通过、不适用都落到条目上，原因写进说明；没有回答的保持等你判定', () => {
  const pending: ItemResult = { status: 'pending_user', evidence: [], notes: ['等你判定'], startedAt: 1, finishedAt: 2 };
  assert.equal(applyAnswer(pending, undefined).status, 'pending_user');
  const pass = applyAnswer(pending, { verdict: 'pass', note: '亲眼看到了', answeredAt: 3 });
  assert.equal(pass.status, 'pass');
  assert.match(pass.notes.join('；'), /亲眼看到了/);
  assert.equal(applyAnswer(pending, { verdict: 'fail', note: '没弹窗', answeredAt: 3 }).status, 'fail');
  const na = applyAnswer(pending, { verdict: 'n/a', note: '这台机器没有手机', answeredAt: 3 });
  assert.equal(na.status, 'pass');
  assert.match(na.notes.join('；'), /不适用/);
  const done: ItemResult = { ...pending, status: 'fail' };
  assert.equal(applyAnswer(done, { verdict: 'pass', note: '想改成通过', answeredAt: 3 }).status, 'fail');
});

test('accept 人工回答：首次使用测试——全程没开终端，且卡住的每一步都已处理或列入后续，才算通过', () => {
  const step = (stuck: boolean, outcomeValue: FirstUseStepRecord['outcome']): FirstUseStepRecord => ({ step: 's', stuck, symptom: stuck ? '停了 30 秒' : '', outcome: outcomeValue });
  assert.equal(firstUseOk([step(false, 'none'), step(true, 'handled'), step(true, 'follow_up')], true), true);
  assert.equal(firstUseOk([step(true, 'none')], true), false);
  assert.equal(firstUseOk([step(false, 'none')], false), false);
  const pending: ItemResult = { status: 'pending_user', evidence: [], notes: [], startedAt: 1, finishedAt: 2 };
  const stuck = applyAnswer(pending, { verdict: 'pass', note: '走完了', answeredAt: 3, noTerminal: true, firstUse: [step(true, 'none')] });
  assert.equal(stuck.status, 'fail');
});

test('accept 运行器：带回答文件时，等你判定的条目按回答落定', async () => {
  const answers: ManualAnswers = { version: 1, answers: { '1-4': { verdict: 'pass', note: '看到了', answeredAt: 5 } } };
  const manual = item('1-4', { kind: 'manual', verdictBy: ['human'], manual: checklist });
  assert.equal((await statusOf(manual, { answers })).status, 'pass');
});
