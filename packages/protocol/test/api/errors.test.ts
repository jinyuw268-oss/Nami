import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_ERRORS, apiErrorBody, DOMAIN_ERROR_STATUS, domainErrorResponse, errorResponse, isDomainErrorCode, UNAUTHENTICATED_REASONS,
  type GeneralErrorCode,
} from '../../src/index.js';

// 08 Section 2.3 Common code table, line by line: code, HTTP Status, can you try again.
const TABLE: readonly (readonly [GeneralErrorCode, number, boolean])[] = [
  ['unauthenticated', 401, false],
  ['invalid_login_code', 401, false],
  ['insufficient_scope', 403, false],
  ['answer_not_allowed_for_device', 403, false],
  ['credential_not_allowed_here', 403, false],
  ['bad_host', 403, false], ['bad_origin', 403, false],
  ['pairing_failed', 403, false],
  ['pairing_busy', 409, false], ['lan_disabled', 409, false], ['cursor_ahead', 409, false],
  ['command_in_progress', 409, true],
  ['idempotency_key_required', 400, false], ['idempotency_key_reused', 422, false],
  ['invalid_json', 400, false], ['invalid_body', 422, false], ['unsupported_media_type', 415, false], ['payload_too_large', 413, false],
  ['secret_in_text', 422, false],
  ['owner_declined', 409, false], ['owner_confirm_expired', 409, false], ['owner_confirm_busy', 409, false], ['owner_confirm_unavailable', 409, false],
  ['dialog_unavailable', 409, false],
  ['default_model_not_set', 409, false], ['default_model_unavailable', 409, false],
  ['scratch_in_use', 409, false], ['root_tasks_running', 409, false],
  ['phone_images_disabled', 403, false],
  ['not_found', 404, false], ['method_not_allowed', 405, false],
  ['rate_limited', 429, true], ['locked_out', 429, true], ['too_many_streams', 429, true],
  ['service_unavailable', 503, true], ['not_implemented', 501, false], ['internal', 500, true],
  ['unsupported', 501, false], ['forbidden', 403, false],
];

test('[CR-03] 通用错误码：08 第 2.3 节的 37 个码加 unsupported、forbidden（21:45 的裁决），状态码与可否重试逐个一致', () => {
  assert.equal(TABLE.length, 39);
  assert.deepEqual(Object.keys(API_ERRORS).sort(), TABLE.map(([code]) => code).sort());
  for (const [code, status, retryable] of TABLE) assert.deepEqual(API_ERRORS[code], { status, retryable }, code);
  assert.deepEqual(UNAUTHENTICATED_REASONS, ['missing', 'invalid', 'expired', 'revoked']);
});

test('[CR-03] 错误体：必填 code、message、retryable；details 是对象；多出的字段忽略（响应可以加字段）', () => {
  const full = { error: { code: 'approval.already_resolved', message: '已处理', retryable: false, details: { resolution: { by: 'user' } }, errorId: 'e1' } };
  assert.deepEqual(apiErrorBody.check(full), { ok: true, value: full });
  const extra = { error: { code: 'internal', message: '出错了', retryable: true, hint: 1 }, trace: 'x' };
  assert.equal(apiErrorBody.check(extra).ok, true);
  const bad = [
    {}, { error: { message: 'x', retryable: false } }, { error: { code: '', message: 'x', retryable: false } },
    { error: { code: 'x', retryable: false } }, { error: { code: 'x', message: 'x', retryable: 'no' } },
    { error: { code: 'x', message: 'x', retryable: false, details: [1] } }, { error: { code: 'x', message: 'x', retryable: false, errorId: '' } },
    'internal', null,
  ];
  for (const value of bad) assert.equal(apiErrorBody.check(value).ok, false, JSON.stringify(value));
  assert.equal(apiErrorBody.name, 'ApiErrorBody');
});

test('[CR-03] 领域码写成“领域.原因”，守卫拒绝 409、参数不合格 422、目标不存在 404', () => {
  for (const code of ['approval.already_resolved', 'task.invalid_state', 'blob.purged', 'message.question_closed']) assert.equal(isDomainErrorCode(code), true, code);
  for (const code of ['already_resolved', 'Approval.x', 'approval.', '.x', 'a.b.c', 'approval.Already']) assert.equal(isDomainErrorCode(code), false, code);
  for (const code of Object.keys(API_ERRORS)) assert.equal(isDomainErrorCode(code), false, code);
  assert.deepEqual(DOMAIN_ERROR_STATUS, { guard: 409, invalid: 422, not_found: 404 });
});

test('errorResponse 按码表给出状态与可否重试，造出的体过校验', () => {
  const limited = errorResponse('rate_limited', '请求太频繁');
  assert.deepEqual(limited, { status: 429, body: { error: { code: 'rate_limited', message: '请求太频繁', retryable: true } } });
  const denied = errorResponse('unauthenticated', '没有凭据', { details: { reason: 'missing' } });
  assert.deepEqual(denied.body.error.details, { reason: 'missing' });
  const failed = errorResponse('internal', '本机服务出错', { errorId: 'err-1' });
  assert.equal(failed.status, 500);
  assert.equal(failed.body.error.errorId, 'err-1');
  for (const response of [limited, denied, failed]) assert.equal(apiErrorBody.check(response.body).ok, true);
});

test('domainErrorResponse 按种类映射状态，不可重试；码的写法不对是调用方的缺陷', () => {
  const lost = domainErrorResponse('approval.already_resolved', 'guard', '已由另一方处理', { details: { resolution: { by: 'user' } } });
  assert.deepEqual(lost, {
    status: 409, body: { error: { code: 'approval.already_resolved', message: '已由另一方处理', retryable: false, details: { resolution: { by: 'user' } } } },
  });
  assert.equal(domainErrorResponse('approval.invalid_answer', 'invalid', '回答不在允许的范围里').status, 422);
  assert.equal(domainErrorResponse('blob.purged', 'not_found', '已清理').status, 404);
  assert.throws(() => domainErrorResponse('rate_limited', 'guard', 'x'), /领域\.原因/);
});
