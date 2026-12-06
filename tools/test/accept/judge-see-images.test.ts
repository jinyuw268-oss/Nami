// Determinations 1-14: three parts are read as above; no figures are supported deepseek-v4-pro The assistant didn't ask for the real thing. The paper didn't work.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { decideSeeImages, judgeNoImages, UNSUPPORTED_MODEL, type NoImagesFacts, type PartResult } from '../../accept/judge/see-images.js';
import { runNoImages } from '../../accept/support/see-images-run.js';

const blocked: NoImagesFacts = { failure: { kind: 'capability_missing', stage: 'prepare', message: '该模型不支持看图' }, requestCount: 0, callStarted: false, violations: [] };

test('[1-14] 声明不能看图的脚本：capability_missing、准备阶段、有原因、0 个请求、没有 model.call_started 才通过，差一样就不通过', () => {
  assert.equal(judgeNoImages(blocked).status, 'pass');
  const wrong: NoImagesFacts[] = [
    { requestCount: 1, callStarted: true, violations: [] },
    { ...blocked, failure: { kind: 'invalid_request', stage: 'prepare', message: '该模型不支持看图' } },
    { ...blocked, failure: { kind: 'capability_missing', stage: 'connect', message: '该模型不支持看图' } },
    { ...blocked, failure: { kind: 'capability_missing', stage: 'prepare', message: '' } },
    { ...blocked, requestCount: 1 },
    { ...blocked, callStarted: true },
    { ...blocked, violations: ['用完了'] },
  ];
  for (const facts of wrong) assert.equal(judgeNoImages(facts).status, 'fail', JSON.stringify(facts));
  assert.equal(judgeNoImages({ ...blocked, blocked: '读不到脚本' }).status, 'not_run');
});

test('[1-14] 合起来：有一部分不通过就不通过；都没有不通过、有没运行的就是没运行；三部分都成立才通过', () => {
  const pass: PartResult = { status: 'pass', note: '成立' };
  const fail: PartResult = { status: 'fail', note: '不对' };
  const wait: PartResult = { status: 'not_run', note: '没运行：等 报告' };
  assert.equal(decideSeeImages({ t5a: wait, noImages: fail, unsupported: UNSUPPORTED_MODEL }).status, 'fail');
  assert.equal(decideSeeImages({ t5a: pass, noImages: pass, unsupported: UNSUPPORTED_MODEL }).status, 'not_run');
  assert.equal(decideSeeImages({ t5a: wait, noImages: pass, unsupported: pass }).status, 'not_run');
  const all = decideSeeImages({ t5a: pass, noImages: pass, unsupported: pass });
  assert.equal(all.status, 'pass');
  assert.match(all.notes.join('\n'), /5-5/);
});

test('[1-14] 不支持看图的 deepseek-v4-pro 那部分：没运行，写明要你在设置页对它点“测试连接”，算法等架构师定', () => {
  assert.equal(UNSUPPORTED_MODEL.status, 'not_run');
  assert.match(UNSUPPORTED_MODEL.note, /^没运行：等 .*deepseek-v4-pro.*测试连接.*架构师/);
});

test('[1-14] 1-no-images 在进程内跑一次：带图的请求在准备阶段以 capability_missing 失败，脚本假模型一个请求都没收到', async () => {
  const facts = await runNoImages(repoRoot);
  assert.equal(facts.blocked, undefined);
  assert.deepEqual([facts.failure?.kind, facts.failure?.stage, facts.requestCount, facts.callStarted, facts.violations], ['capability_missing', 'prepare', 0, false, []]);
  assert.equal(judgeNoImages(facts).status, 'pass');
  assert.equal((await runNoImages('/nonexistent-root')).blocked?.includes('1-no-images'), true);
});
