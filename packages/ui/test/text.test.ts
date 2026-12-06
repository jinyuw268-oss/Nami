import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import { describeError } from '../src/text/errors.js';
import { formatClockTime, formatElapsed } from '../src/text/format.js';
import { TEST_IDS } from '../src/text/testIds.js';

// 07 Error text table for Section 3.3, Time used for Section 3.5 and Section 12.1. Text is only in system writing; server gave message It's only in the "just changing state" type.

const err = (code: string, status: number, details?: Record<string, unknown>, message = '服务器说的话'): ApiError =>
  new ApiError(details === undefined ? { code, status, message, retryable: false } : { code, status, message, retryable: false, details });

// 2026-1112 UTC Time in millisecond constant (no need)Date, CR-08).
test('[E-01] 绝对时间：时:分:秒，二十四小时制，按给定时区；午夜是 00 不是 24', () => {
  assert.equal(formatClockTime(1794477910000, 'UTC'), '10:05:10');
  assert.equal(formatClockTime(1794441603000, 'UTC'), '00:00:03');
  assert.equal(formatClockTime(1794449110000, 'Asia/Shanghai'), '10:05:10');
});

test('[E-02] 已过去多久：秒、分秒、小时分；整数；不倒数', () => {
  assert.equal(formatElapsed(0), '0 秒');
  assert.equal(formatElapsed(8_999), '8 秒');
  assert.equal(formatElapsed(65_000), '1 分 05 秒');
  assert.equal(formatElapsed(3_600_000), '1 小时 00 分');
  assert.equal(formatElapsed(3_725_000), '1 小时 02 分');
  assert.equal(formatElapsed(-5_000), '0 秒', '时间不倒退，负数按 0');
});

test('[E-01] 错误文字：权限类', () => {
  assert.deepEqual(describeError(err('insufficient_scope', 403)), { text: '这个操作只能在电脑上做' });
  // scope_not_allowed_for_device Removed from the wrong code list for 08: No more words for unknown numbers.
  assert.notEqual(describeError(err('scope_not_allowed_for_device', 403)).text, '这个操作只能在电脑上做');
  assert.equal(describeError(err('answer_not_allowed_for_device', 403, { reason: 'answer_kind' })).text, '这种回答只能在电脑上做');
  assert.equal(describeError(err('answer_not_allowed_for_device', 403, { reason: 'hardening' })).text, '已按加固设置，手机上只能批低风险的请求');
});

test('[E-01] 未登录：回登录页，写明原因', () => {
  assert.deepEqual(describeError(err('unauthenticated', 401, { reason: 'expired' })), { text: '登录已过期', next: 'login' });
  assert.deepEqual(describeError(err('unauthenticated', 401, { reason: 'revoked' })), { text: '这个登录已被吊销', next: 'login' });
  assert.deepEqual(describeError(err('unauthenticated', 401)), { text: '没有登录或登录无效', next: 'login' });
});

test('[E-01] 本人确认通道的四个码', () => {
  assert.equal(describeError(err('owner_declined', 409)).text, '你在系统对话框里取消了');
  assert.equal(describeError(err('owner_confirm_expired', 409)).text, '5 分钟没有确认，已作废');
  assert.equal(describeError(err('owner_confirm_busy', 409)).text, '已有一个系统对话框在等你确认，请先处理它');
  assert.equal(describeError(err('owner_confirm_unavailable', 409)).text, '没有可以确认的地方，请在桌面窗口里操作');
});

test('[E-01] 这一版不支持的操作、不被允许的操作（Z-463，暂定）：不支持写固定的话；不允许带上原因，没有原因写固定的话', () => {
  assert.equal(describeError(err('unsupported', 501)).text, '这个版本还不支持这个操作。');
  assert.equal(describeError(err('forbidden', 403, undefined, '协作编排不让这个发起者这样做')).text, '不允许这样做：协作编排不让这个发起者这样做');
  assert.equal(describeError(err('forbidden', 403, undefined, '')).text, '这个操作不被允许。');
});

test('[E-01] 默认模型：带去设置；problems 只收字符串，逐条列出', () => {
  assert.deepEqual(describeError(err('default_model_not_set', 409)), { text: '还没有设默认模型', next: 'set_default_model' });
  assert.deepEqual(describeError(err('default_model_unavailable', 409, { problems: ['没有密钥', '主机连不上'] })), {
    text: '默认模型现在用不了：没有密钥；主机连不上', next: 'model_settings',
  });
  assert.equal(describeError(err('default_model_unavailable', 409, { problems: [1, { a: 1 }] })).text, '默认模型现在用不了');
  assert.equal(describeError(err('default_model_unavailable', 409)).text, '默认模型现在用不了');
});

test('[E-01] 其余固定文字', () => {
  assert.equal(describeError(err('scratch_in_use', 409)).text, '这个 Agent 还有进行中的工作，草稿区现在不能清空');
  assert.equal(describeError(err('root_tasks_running', 409)).text, '还有进行中的任务，结束或停止后才能清空全部历史');
  assert.equal(describeError(err('dialog_unavailable', 409)).text, '单独运行时没有系统的文件夹选择框，请直接填写路径');
  assert.equal(describeError(err('secret_in_text', 422)).text, '你写的文字里有已保存的密钥，没有发出；请删掉后再发');
});

test('[E-01] 限流：有秒数写秒数，没有写“稍后”', () => {
  assert.equal(describeError(err('rate_limited', 429, { retryAfterSeconds: 7 })).text, '操作太频繁，7 秒后再试');
  assert.equal(describeError(err('rate_limited', 429)).text, '操作太频繁，请稍后再试');
});

test('[E-01] 本机服务出错：有错误号写错误号（client 还没带，暂时没有）', () => {
  assert.equal(describeError(err('internal', 500)).text, '本机服务出错');
  assert.equal(describeError(err('internal', 500, { errorId: 'e123' })).text, '本机服务出错（错误号 e123）');
});

test('[E-01] 连不上与格式不对是连接问题，不是领域错误', () => {
  assert.equal(describeError(err('network_error', 0)).text, '连不上本机服务');
  assert.equal(describeError(err('bad_response', 502)).text, '本机服务的回应不是约定的格式');
});

test('[E-01] 别的领域拒绝（409 守卫）：“状态刚变了”加服务器给的说明；不认识的别的错误：通用说法', () => {
  assert.equal(describeError(err('plan.revision_mismatch', 409, undefined, '方案已是第 3 版')).text, '状态刚变了：方案已是第 3 版');
  assert.equal(describeError(err('task.invalid_state', 409, undefined, '')).text, '状态刚变了');
  assert.equal(describeError(err('approval.invalid_answer', 422, undefined, '回答不合法')).text, '操作没有成功：回答不合法');
  assert.equal(describeError(err('not_found', 404)).text, '操作没有成功');
});

test('[E-01] 测试选择器：全部是 data-test 里写的值，键不重复，值不重复', () => {
  const values = Object.values(TEST_IDS);
  assert.equal(new Set(values).size, values.length);
  for (const value of values) assert.match(value, /^[a-z][a-z0-9_.-]*$/);
});

test('[E-01] approval.already_resolved：已由{谁}在{时间}{结果}（{范围}）；取自 details.resolution，不认的形状退回一句通用的话', () => {
  const resolution = { decision: 'approved', scope: 'task', by: 'user', at: 5000, seq: 9 };
  const conflict = (details: Record<string, unknown>): ApiError => new ApiError({ code: 'approval.already_resolved', status: 409, message: '已处理', retryable: false, details });
  const fmt = (at: number): string => `T${at}`;
  assert.equal(describeError(conflict({ resolution }), { formatTime: fmt }).text, '已由电脑在T5000批准（本次任务内）');
  assert.equal(describeError(conflict({ resolution: { ...resolution, deviceId: 'dev_0123456789ABCDEFGHJKMNPQRS' } })).text, '已由另一台设备批准（本次任务内）');
  assert.equal(describeError(conflict({ resolution: { decision: 'denied', by: 'reviewer', at: 1, seq: 2 } }), { formatTime: fmt }).text, '已由代审在T1拒绝');
  assert.equal(describeError(conflict({ resolution: { decision: 'aborted', by: 'service_restart', at: 1, seq: 2 } })).text, '已由系统作废');
  assert.equal(describeError(conflict({})).text, '这个请求已经有人处理了');
});
