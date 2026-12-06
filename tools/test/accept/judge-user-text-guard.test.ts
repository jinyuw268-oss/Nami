import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeUserTextGuard } from '../../accept/judge/user-text-guard.js';

const SECRET = 'FAKE-secret-for-the-test';
const MESSAGE = 'msg_01ARZ3NDEKTSV4RRFFQ69G5F10';
const GOOD_TEXT = JSON.stringify({ error: { code: 'secret_in_text', message: '你写的文字里有已保存的密钥', retryable: false, details: { field: 'body' } } });
const GOOD = { status: 422, text: GOOD_TEXT, secret: SECRET, messageId: MESSAGE, eventsAfter: [{ seq: 1, type: 'task.created', data: {} }] };

test('[ST-1.5] 消息里带已保存的密钥：422、secret_in_text、有提示和字段，回应和记录里都没有原值和这条消息，没有问题', () => {
  assert.deepEqual(judgeUserTextGuard(GOOD), []);
});

test('[ST-1.5] 状态码不对、错误码不对、没提示、没字段、回应带原值、记录带原值或留下消息，各自报出来', () => {
  assert.match(judgeUserTextGuard({ ...GOOD, status: 200 }).join('；'), /回了 200，要 422/);
  assert.match(judgeUserTextGuard({ ...GOOD, text: 'not json' }).join('；'), /回应不是 JSON.*错误码应当是 secret_in_text/);
  assert.match(judgeUserTextGuard({ ...GOOD, text: JSON.stringify({ error: { code: 'invalid' } }) }).join('；'), /错误码应当是 secret_in_text，实际是 invalid.*没有提示文字.*没有说是哪个字段/);
  assert.match(judgeUserTextGuard({ ...GOOD, text: `${GOOD_TEXT} ${SECRET}` }).join('；'), /回应里出现了密钥原值/);
  assert.match(judgeUserTextGuard({ ...GOOD, eventsAfter: [{ seq: 2, type: 'message.sent', data: { body: SECRET } }] }).join('；'), /执行记录里出现了密钥原值/);
  assert.match(judgeUserTextGuard({ ...GOOD, eventsAfter: [{ seq: 2, type: 'message.answered', data: { messageId: MESSAGE } }] }).join('；'), /留下了这条消息/);
});
