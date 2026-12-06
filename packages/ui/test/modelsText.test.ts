import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import type { ConnectionTestReport, EventEnvelope } from '@product/protocol';
import { describeError } from '../src/text/errors.js';
import { UNKNOWN_PROBLEM, problemText, testResultText } from '../src/text/models.js';
import { started } from './support/storeHarness.js';

// Text on the page of Models (07 sect. 11.1): The problem code is written in Chinese by cross-check, the unknown "simulation is not working" and the original is placed in another number.
// Connection test three-story (in %2)D The rules for displaying the bulletin board 2026-11-13:20.store Access to pre-positioned service providers and connection test reports (reports are not extrapolated, checked by type).

const pass: ConnectionTestReport['results']['stream'] = { outcome: 'pass', callIds: [] };

test('[E-01] 问题码：认识的写中文，不认识的写“这个模型暂时不能用”并标出不认识（界面把原码放在“原文”下）', () => {
  assert.deepEqual(problemText('no_credentials'), { text: '未配置密钥', known: true });
  assert.deepEqual(problemText('key_store_locked'), { text: '密钥库无法解锁，请重新输入密钥', known: true });
  for (const code of ['no_context_window', 'disabled', 'wire_missing', 'not_configured']) assert.equal(problemText(code).known, true, code);
  assert.deepEqual(problemText('quota_frozen'), { text: UNKNOWN_PROBLEM, known: false });
  assert.equal(UNKNOWN_PROBLEM, '这个模型暂时不能用');
});

test('[E-01] 连接测试的一项：通过；没通过带系统写的提示；出错按失败种类写；看图一项标着不能看图的写“没测”；没测', () => {
  assert.equal(testResultText('stream', pass), '通过');
  assert.equal(testResultText('tools', { outcome: 'fail', callIds: [], hint: '模型没有调用工具' }), '没通过：模型没有调用工具');
  assert.equal(testResultText('tools', { outcome: 'fail', callIds: [] }), '没通过');
  assert.equal(testResultText('stream', { outcome: 'error', callIds: [], failure: 'auth' }), '出错：密钥无效或没有权限');
  assert.equal(testResultText('stream', { outcome: 'error', callIds: [], failure: 'network' }), '出错：模型连接中断');
  assert.equal(testResultText('images', { outcome: 'error', callIds: [], failure: 'capability_missing' }), '这个模型标着不能看图，没测');
  assert.equal(testResultText('images', { outcome: 'skipped', callIds: [] }), '没测');
});

test('[E-01] 默认模型用不了（409）：details.problems 里认识的码写成中文', () => {
  const error = new ApiError({ code: 'default_model_unavailable', status: 409, message: '', retryable: false, details: { problems: ['no_credentials', 'key_store_locked'] } });
  assert.equal(describeError(error).text, '默认模型现在用不了：未配置密钥；密钥库无法解锁，请重新输入密钥');
});

test('[E-01] 缺密钥：409 的 problems 只有 no_credentials 时，用户看到“未配置密钥”这四个字', () => {
  assert.equal(problemText('no_credentials').text, '未配置密钥');
  const error = new ApiError({ code: 'default_model_unavailable', status: 409, message: '', retryable: false, details: { problems: ['no_credentials'] } });
  assert.equal(describeError(error).text, '默认模型现在用不了：未配置密钥');
});

const REPORT: ConnectionTestReport = {
  providerId: 'deepseek' as ConnectionTestReport['providerId'], modelId: 'deepseek-flash', configHash: 'a'.repeat(64), at: 5000,
  usage: { input: 0, output: 0 } as never, cost: null, results: { stream: pass, tools: pass, images: pass },
};

test('[E-01] store：预置服务商查 catalog.providers；连接测试报告按类型查 events.list（从给的序号往后），只取 provider.connection_tested 的数据', async () => {
  const h = await started();
  const other: EventEnvelope = { seq: 12, type: 'model.call_started', data: {} } as never;
  const tested: EventEnvelope = { seq: 13, type: 'provider.connection_tested', data: REPORT } as never;
  h.client.answer = (name) => (name === 'catalog.providers' ? [] : { events: [other, tested], headSeq: 13 });
  assert.deepEqual(await h.store.catalogProviders(), []);
  assert.deepEqual(await h.store.connectionTests(11), [REPORT]);
  assert.deepEqual(h.client.queried.slice(-2), [
    { name: 'catalog.providers', params: {} },
    { name: 'events.list', params: { afterSeq: 11, types: ['provider.connection_tested'] } },
  ]);
});

test('[E-01] 连接测试报告有下一页就接着取，最近一次在最后', async () => {
  const h = await started();
  const first: EventEnvelope = { seq: 4, type: 'provider.connection_tested', data: { ...REPORT, at: 1 } } as never;
  const second: EventEnvelope = { seq: 9, type: 'provider.connection_tested', data: { ...REPORT, at: 2 } } as never;
  h.client.answer = (_name, params) => {
    const after = typeof params === 'object' && params !== null && 'afterSeq' in params ? params.afterSeq : undefined;
    return after === 0
      ? { events: [first], headSeq: 9, nextAfterSeq: 4 }
      : { events: [second], headSeq: 9 };
  };
  const reports = await h.store.connectionTests(0);
  assert.deepEqual(reports.map((item) => item.at), [1, 2]);
  assert.deepEqual(h.client.queried.filter((query) => query.name === 'events.list').map((query) => query.params), [
    { afterSeq: 0, types: ['provider.connection_tested'] },
    { afterSeq: 4, types: ['provider.connection_tested'] },
  ]);
});
