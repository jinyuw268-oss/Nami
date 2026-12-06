import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, errorFromResponse, networkError } from '../src/index.js';

test('[CR-03] 错误回应照 08 第 2.3 节的体变成 ApiError：码、状态、文字、可否重试、details', () => {
  const body = JSON.stringify({ error: { code: 'approval.already_resolved', message: '已由另一方处理', retryable: false, details: { resolution: { by: 'user' } } } });
  const error = errorFromResponse(409, body);
  assert.ok(error instanceof ApiError && error instanceof Error);
  assert.deepEqual(
    { name: error.name, code: error.code, status: error.status, message: error.message, retryable: error.retryable, details: error.details },
    { name: 'ApiError', code: 'approval.already_resolved', status: 409, message: '已由另一方处理', retryable: false, details: { resolution: { by: 'user' } } },
  );
  assert.equal(errorFromResponse(429, JSON.stringify({ error: { code: 'rate_limited', message: '慢一点', retryable: true } })).details, undefined);
});

test('[CR-03] 体不是 2.3 的格式（中间层的页面、截断的 JSON）是 bad_response，状态码照实', () => {
  for (const text of ['<html>Bad Gateway</html>', '{"error":', '{"error":{"code":"x"}}', '']) {
    const error = errorFromResponse(502, text);
    assert.deepEqual([error.code, error.status, error.retryable], ['bad_response', 502, false], text);
  }
});

test('连不上和超时是 network_error：状态 0、可重试，details.reason 说明是哪一种', () => {
  assert.deepEqual([networkError('timeout').code, networkError('timeout').status, networkError('timeout').retryable], ['network_error', 0, true]);
  assert.deepEqual(networkError('timeout').details, { reason: 'timeout' });
  assert.deepEqual(networkError('fetch_failed').details, { reason: 'fetch_failed' });
});

test('[CR-03] 500 的 errorId 照搬；带 Retry-After（秒数）的回应给 retryAfterSeconds，没带或写成日期就没有', () => {
  const internal = errorFromResponse(500, JSON.stringify({ error: { code: 'internal', message: '本机服务出错了', retryable: true, errorId: 'err-7' } }));
  assert.deepEqual([internal.errorId, internal.retryAfterSeconds], ['err-7', undefined]);
  const limited = JSON.stringify({ error: { code: 'rate_limited', message: '慢一点', retryable: true } });
  assert.equal(errorFromResponse(429, limited, new Headers({ 'Retry-After': '3' })).retryAfterSeconds, 3);
  assert.equal(errorFromResponse(429, limited, new Headers({ 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' })).retryAfterSeconds, undefined);
  assert.equal(errorFromResponse(429, limited).errorId, undefined);
});
