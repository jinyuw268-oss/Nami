// Determination 1-9: The original text is only passed... and is left to stage 9, not to be forgotten, nor to mark phase 1 as adopted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideKeyItem, EXPORT_NOTE, type KeyItemInput, type MissingKeyFacts } from '../../accept/judge/key-guard.js';
import type { SecretEchoFacts } from '../../accept/judge/secret-echo.js';

function missing(extra: Partial<MissingKeyFacts> = {}): MissingKeyFacts {
  return {
    setup: [], removed: true, prompt: 'exact', callStarted: false, requestCount: 0, taskFailed: true, stopCode: 0, hits: [], logFiles: 1, problems: [],
    ...extra,
  };
}

function leak(extra: Partial<SecretEchoFacts> = {}): SecretEchoFacts {
  return {
    setup: [], stopCode: 0, violations: [], taskEnded: true, echo: 'redacted', readOk: true, streamed: true,
    splitInScript: true, requestCount: 3, requestHits: [], logFiles: 1, logHits: [], liveHits: [], i17: 'pass', verifyProblems: [],
    ...extra,
  };
}

function startup(extra: Partial<MissingKeyFacts> = {}): Partial<MissingKeyFacts> {
  return {
    createStatus: 409, createCode: 'default_model_unavailable', problems: ['no_credentials'], createMessage: '未配置密钥',
    taskFailed: false, callStarted: false, requestCount: 0, ...extra,
  };
}

function input(extra: { missing?: Partial<MissingKeyFacts>; leak?: Partial<SecretEchoFacts>; secretsCode?: number; secretsOutput?: string; packageProblems?: readonly string[] } = {}): KeyItemInput {
  return {
    secretsCode: extra.secretsCode ?? 0,
    secretsOutput: extra.secretsOutput ?? 'CHECK secrets PASS findings=0\n',
    packageProblems: extra.packageProblems ?? [],
    packageCommit: 'a4d6320',
    smokeSteps: 5,
    missing: missing(extra.missing),
    leak: leak(extra.leak),
  };
}

test('[1-9] 阶段 1 能判的都对上：通过，并写明导出到阶段 9，不因此记没运行', () => {
  const decided = decideKeyItem(input());
  assert.equal(decided.status, 'pass');
  assert.ok(decided.notes.includes(EXPORT_NOTE));
  assert.match(decided.notes.join(''), /未配置密钥/);
  assert.match(decided.notes.join(''), /两段流式输出/);
  assert.match(EXPORT_NOTE, /导出文件那一半到阶段 9 判/);
});

test('[1-9][Z-520] 任务交给 Agent 后失败且提示正好是未配置密钥：通过，导出仍到阶段 9', () => {
  const decided = decideKeyItem(input());
  assert.equal(decided.status, 'pass');
  assert.match(decided.notes.join(''), /任务交给 Agent/);
  assert.match(decided.notes.join(''), /未配置密钥/);
  assert.ok(decided.notes.includes(EXPORT_NOTE));
});

test('[1-9][Z-520] 开工拒绝：409、domain 是 default_model_unavailable、problems 只有 no_credentials、提示正好是未配置密钥、没有模型调用、服务器 0 次请求：通过', () => {
  const decided = decideKeyItem(input({ missing: startup() }));
  assert.equal(decided.status, 'pass');
  assert.match(decided.notes.join(''), /409/);
  assert.match(decided.notes.join(''), /default_model_unavailable/);
  assert.match(decided.notes.join(''), /no_credentials/);
  assert.match(decided.notes.join(''), /未配置密钥/);
  assert.ok(decided.notes.includes(EXPORT_NOTE));
  assert.match(EXPORT_NOTE, /阶段 9/);
});

test('[1-9][Z-520] 开工拒绝但提示不是未配置密钥、仍调用了模型、或服务器收到请求：不通过，说明带上实际提示', () => {
  const wrong = decideKeyItem(input({ missing: startup({ createMessage: '默认模型现在用不了' }) }));
  assert.equal(wrong.status, 'fail');
  assert.match(wrong.notes.join('\n'), /默认模型现在用不了/);
  assert.doesNotMatch(wrong.notes.join('\n'), /也没有提示/);
  assert.ok(wrong.notes.includes(EXPORT_NOTE));
  const called = decideKeyItem(input({ missing: startup({ callStarted: true }) }));
  assert.equal(called.status, 'fail');
  assert.match(called.notes.join('\n'), /model\.call_started/);
  const requested = decideKeyItem(input({ missing: startup({ requestCount: 2 }) }));
  assert.equal(requested.status, 'fail');
  assert.match(requested.notes.join('\n'), /2 条/);
  assert.equal(decideKeyItem(input({ missing: startup({ createStatus: 500 }) })).status, 'fail');
  assert.equal(decideKeyItem(input({ missing: startup({ createCode: 'default_model_not_set' }) })).status, 'fail');
  assert.equal(decideKeyItem(input({ missing: startup({ problems: ['no_credentials', 'key_store_locked'] }) })).status, 'fail');
});

test('[1-9] 提示不对、删了密钥仍去调用、请求或记录里有明文：不通过', () => {
  assert.equal(decideKeyItem(input({ missing: { prompt: 'other', promptText: '别的话' } })).status, 'fail');
  assert.match(decideKeyItem(input({ missing: { prompt: 'missing' } })).notes.join(''), /未配置密钥/);
  assert.equal(decideKeyItem(input({ missing: { callStarted: true } })).status, 'fail');
  assert.equal(decideKeyItem(input({ missing: { requestCount: 2 } })).status, 'fail');
  assert.equal(decideKeyItem(input({ leak: { i17: 'fail：大块内容里有第 1 个密钥' } })).status, 'fail');
  assert.equal(decideKeyItem(input({ leak: { requestHits: ['请求 2 的正文里有第 1 个密钥'] } })).status, 'fail');
  assert.equal(decideKeyItem(input({ leak: { streamed: false } })).status, 'fail');
  assert.equal(decideKeyItem(input({ secretsCode: 1, secretsOutput: 'CHECK secrets FAIL findings=1\n' })).status, 'fail');
  assert.equal(decideKeyItem(input({ packageProblems: ['冒烟“页面”没过：回了 500'] })).status, 'fail');
  const refused = decideKeyItem(input({ missing: { createCode: 'default_model_unavailable', problems: ['no_credentials'], prompt: 'missing', taskFailed: false } }));
  assert.equal(refused.status, 'fail');
  assert.match(refused.notes.join(''), /default_model_unavailable/);
  assert.match(refused.notes.join(''), /未配置密钥/);
  assert.match(refused.notes.join(''), /I-17 通过/);
  assert.ok(refused.notes.includes(EXPORT_NOTE));
});

test('[1-9] 服务没配好或脚本切不成两段：没运行，不当成通过，导出说明仍在', () => {
  const setup = decideKeyItem(input({ missing: { setup: ['secret.remove 回了 422'] } }));
  assert.equal(setup.status, 'not_run');
  assert.ok(setup.notes.includes(EXPORT_NOTE));
  assert.match(setup.notes.join(''), /422/);
  const blocked = decideKeyItem(input({ leak: { blocked: '现成脚本没有把假密钥切成恰好两段', splitInScript: false } }));
  assert.equal(blocked.status, 'not_run');
  assert.ok(blocked.notes.includes(EXPORT_NOTE));
});
