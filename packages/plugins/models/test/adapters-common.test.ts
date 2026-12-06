import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelMessage } from '@product/contracts';
import { applyErrorRules, checkUsage, classifyHttp, imagesOf, retryAfterMs, sendReplay, stripForeignReplay, toSseEvent } from '../src/adapters/common.js';
import { httpTarget, testRequest } from './helpers.js';

test('6.1 状态码：401/403 auth、402 quota、429 rate_limit、404、400 系、5xx 与 529 overloaded；重定向与其他按 http', () => {
  const kinds = [401, 403, 402, 429, 404, 400, 409, 413, 422, 500, 502, 503, 504, 529, 301, 418].map((s) => classifyHttp(s, {}, '').kind);
  assert.deepEqual(kinds, ['auth', 'auth', 'quota', 'rate_limit', 'not_found', 'invalid_request', 'invalid_request', 'invalid_request', 'invalid_request',
    'overloaded', 'overloaded', 'overloaded', 'overloaded', 'overloaded', 'http', 'http']);
  assert.equal(classifyHttp(503, {}, 'not json').message, '服务返回 HTTP 503');
});

test('6.1：429 且错误码表示额度用完 → quota；2xx 的 JSON 错误体只看错误码', () => {
  assert.equal(classifyHttp(429, {}, '{"error":{"type":"insufficient_quota","message":"m"}}').kind, 'quota');
  assert.equal(classifyHttp(429, {}, '{"error":{"code":"rate_limit_exceeded","message":"m"}}').kind, 'rate_limit');
  assert.equal(classifyHttp(200, {}, '{"type":"error","error":{"type":"overloaded_error","message":"m"}}').kind, 'overloaded');
  assert.equal(classifyHttp(200, {}, '{"error":{"message":"m"}}').kind, 'http');
});

test('6.3：retry-after-ms 优先，retry-after 只认秒数；requestId 取响应头', () => {
  assert.equal(retryAfterMs({ 'Retry-After': '3' }), 3000);
  assert.equal(retryAfterMs({ 'retry-after': '1.5', 'retry-after-ms': '250' }), 250);
  assert.equal(retryAfterMs({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }), undefined);
  assert.deepEqual(classifyHttp(429, { 'retry-after': '2', 'x-request-id': 'r1' }, ''), { kind: 'rate_limit', status: 429, message: '服务返回 HTTP 429', retryAfterMs: 2000, requestId: 'r1' });
});

test('8.1 errorRules：第一条全部条件满足的定 kind；都不满足原样', () => {
  const info = classifyHttp(400, {}, '{"error":{"code":"invalid_request_error","message":"This model\'s maximum context length is 8192"}}');
  const rules = [
    { kind: 'refused' as const, status: 400, code: 'content_filter' },
    { kind: 'context_overflow' as const, status: 400, messageIncludes: 'maximum context length' },
  ];
  assert.equal(applyErrorRules(info, rules).kind, 'context_overflow');
  assert.equal(applyErrorRules(info, rules.slice(0, 1)), info);
});

test('2.1 规则 2：别的服务商、模型或写法产生的回传块整段去掉，不转成文字；去空的消息一并去掉', () => {
  const target = httpTarget('openai_chat');
  const own = { wireFormat: 'openai_chat', providerId: 'acme', modelId: 'acme-flash', data: { reasoning_content: 'a' } } as const;
  const req = testRequest({
    messages: [
      { role: 'assistant', content: [{ type: 'reasoning', text: 'a', replay: own }, { type: 'text', text: 'x' }] },
      { role: 'assistant', content: [{ type: 'reasoning', text: 'b', replay: { ...own, modelId: 'other' } }] },
      { role: 'assistant', content: [{ type: 'reasoning', text: 'c', replay: { ...own, wireFormat: 'anthropic_messages' } }, { type: 'text', text: 'y' }] },
    ],
  });
  assert.deepEqual(stripForeignReplay(req, target, 'openai_chat').messages, [
    { role: 'assistant', content: [{ type: 'reasoning', text: 'a', replay: own }, { type: 'text', text: 'x' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'y' }] },
  ]);
});

test('7.1 reasoning.replay：all_turns 都发、never 不发、tool_turns 与未知只在带工具调用的轮次发', () => {
  const plain: ModelMessage = { role: 'assistant', content: [{ type: 'text', text: 'x' }] };
  const tooled: ModelMessage = { role: 'assistant', content: [{ type: 'tool_call', toolCallId: 'tcl_1', providerCallId: 'c', name: 'fs_read', args: {} }] };
  const verdicts = (['all_turns', 'never', 'tool_turns', null] as const).map((replay) => {
    const caps = httpTarget('openai_chat', { caps: { reasoning: { supported: true, canTurnOff: true, efforts: [], streams: 'full', replay } } }).caps;
    return [sendReplay(caps, plain), sendReplay(caps, tooled)];
  });
  assert.deepEqual(verdicts, [[true, true], [false, false], [false, true], [false, true]]);
});

test('11.1 自检：缓存超过输入、推理超过输出时原样留着并记 anomaly', () => {
  assert.deepEqual(checkUsage({ input: 5, output: 1, cacheRead: 4, cacheWrite: 2, reasoning: 3, quality: 'reported' }).anomalies, ['cache_exceeds_input', 'reasoning_exceeds_output']);
  assert.equal(checkUsage({ input: 5, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' }).anomalies, undefined);
});

test('读取层的产出：注释 → comment，没写 event: 的不带 event；工具结果里的图片也算进 imagesOf', () => {
  assert.deepEqual([toSseEvent({ kind: 'comment', text: ' keep-alive' }), toSseEvent({ kind: 'event', event: '', data: 'x' }), toSseEvent({ kind: 'event', event: 'ping', data: '{}' })],
    [{ comment: ' keep-alive' }, { data: 'x' }, { event: 'ping', data: '{}' }]);
  const image = { hash: 'h', size: 1, mime: 'image/png' };
  const req = testRequest({ messages: [
    { role: 'user', content: [{ type: 'image', image }] },
    { role: 'tool', content: [{ type: 'tool_result', toolCallId: 'tcl_1', providerCallId: 'c', isError: false, content: [{ type: 'image', image: { ...image, hash: 'h2' } }] }] },
  ] });
  assert.deepEqual(imagesOf(req).map((i) => i.hash), ['h', 'h2']);
});
