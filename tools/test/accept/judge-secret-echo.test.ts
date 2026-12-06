// ST-1.3 The decision is pure: it is passed in the original; the other half is exported without the whole article being broken.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideSecretEcho, EXPORT_NOTE, type SecretEchoFacts } from '../../accept/judge/secret-echo.js';

function facts(extra: Partial<SecretEchoFacts> = {}): SecretEchoFacts {
  return {
    setup: [], stopCode: 0, violations: [], taskEnded: true, echo: 'redacted', readOk: true, streamed: true,
    splitInScript: true, requestCount: 3, requestHits: [], logFiles: 1, logHits: [], liveHits: [], i17: 'pass', verifyProblems: [],
    ...extra,
  };
}

test('[ST-1.3] 错误已脱敏、两段流被消费、文件读完、四处都没有原值：通过，并写明导出到阶段 9', () => {
  const decided = decideSecretEcho(facts());
  assert.equal(decided.status, 'pass');
  assert.ok(decided.notes.includes(EXPORT_NOTE));
  assert.match(decided.notes.join(''), /错误消息里回显/);
  assert.match(decided.notes.join(''), /两段流式输出/);
});

test('[ST-1.3] 记录里的错误消息还有原值，或回显没进记录：不通过', () => {
  assert.equal(decideSecretEcho(facts({ echo: 'leaked' })).status, 'fail');
  assert.equal(decideSecretEcho(facts({ echo: 'missing' })).status, 'fail');
  assert.match(decideSecretEcho(facts({ echo: 'leaked' })).notes.join(''), /原值/);
});

test('[ST-1.3] 脚本切不成两段、或服务没配好：没运行，导出说明仍在，不当成通过', () => {
  const blocked = decideSecretEcho(facts({ blocked: '现成脚本没有把假密钥切成恰好两段' }));
  assert.equal(blocked.status, 'not_run');
  assert.ok(blocked.notes.includes(EXPORT_NOTE));
  const setup = decideSecretEcho(facts({ setup: ['provider.save 回了 422'] }));
  assert.equal(setup.status, 'not_run');
  assert.match(setup.notes.join(''), /422/);
});

test('[ST-1.3] 请求正文、日志或 I-17 搜到了：不通过', () => {
  assert.equal(decideSecretEcho(facts({ requestHits: ['请求 2 的正文里有第 1 个密钥'] })).status, 'fail');
  assert.equal(decideSecretEcho(facts({ logFiles: 0 })).status, 'fail');
  assert.equal(decideSecretEcho(facts({ i17: 'fail：大块内容里有第 1 个密钥' })).status, 'fail');
  assert.equal(decideSecretEcho(facts({ readOk: false })).status, 'fail');
});
