// 08 Section 6.8 attachment.upload: equipment can also be passed; individual 30 MB 10 each, total 100 MB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenDigest } from '../src/index.js';
import { dispatchHarness, request, type DispatchHarness } from './fake-host.js';

const KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
const KEY2 = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAW';
const DEVICE = `dvt_${'d'.repeat(43)}`;
const DEVICE_ID = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';
const TASK = {
  taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '看看这些', workspace: 'out/tmp/run-1/work', mode: { kind: 'adhoc' },
};

type Bag = Record<string, unknown>;

function asBag(value: unknown): Bag {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Bag : {};
}

function bodyOf(outcome: Awaited<ReturnType<DispatchHarness['dispatcher']['handle']>>): Bag {
  if (outcome.kind !== 'response') throw new Error('应是普通响应');
  return asBag(outcome.response.body);
}

function code(outcome: Awaited<ReturnType<DispatchHarness['dispatcher']['handle']>>): string {
  const error = asBag(bodyOf(outcome)['error']);
  return typeof error['code'] === 'string' ? error['code'] : '';
}

function reason(outcome: Awaited<ReturnType<DispatchHarness['dispatcher']['handle']>>): string {
  const fields = asBag(asBag(bodyOf(outcome)['error'])['details'])['fields'];
  const first = asBag(Array.isArray(fields) ? fields[0] : undefined);
  return typeof first['reason'] === 'string' ? first['reason'] : '';
}

async function desktop(h: DispatchHarness): Promise<Record<string, string>> {
  const minted = h.auth.mintLoginCode('window', 60_000);
  const logged = bodyOf(await h.dispatcher.handle(request('POST', '/api/v1/session', {}, { loginCode: minted.code })));
  if (typeof logged['token'] !== 'string') throw new Error('登录失败');
  return { authorization: `Bearer ${logged['token']}` };
}

function rawUpload(h: DispatchHarness, headers: Record<string, string>, bytes: Uint8Array, name = '笔记.txt') {
  return h.dispatcher.handle({
    method: 'POST', url: '/api/v1/attachments',
    headers: { ...headers, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) },
    body: bytes,
    conn: { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: '127.0.0.1:4100' },
  });
}

test('[08-6.8][Z-539] 正常上传：201 交回清洗后的名字和大块内容，不写事件；设备令牌也能传', async () => {
  const h = dispatchHarness();
  const auth = await desktop(h);
  const uploaded = await h.dispatcher.handle({
    method: 'POST', url: '/api/v1/attachments',
    headers: { ...auth, 'idempotency-key': KEY, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('../../.zshrc') },
    body: new TextEncoder().encode('hello'),
    conn: { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: '127.0.0.1:4100' },
  });
  assert.equal(uploaded.kind === 'response' ? uploaded.response.status : 0, 201);
  const attachment = bodyOf(uploaded)['attachment'];
  assert.equal(h.recorder.drafts.length, 1, '只有登录事件，上传不写事件');
  assert.ok(attachment !== null && typeof attachment === 'object' && !Array.isArray(attachment));
  assert.equal(asBag(attachment)['name'], 'zshrc');
  h.devices.known.set(tokenDigest(DEVICE), { kind: 'device', deviceId: DEVICE_ID, scope: 'device' });
  const device = bodyOf(await h.dispatcher.handle({
    method: 'POST', url: '/api/v1/attachments',
    headers: { authorization: `Bearer ${DEVICE}`, 'idempotency-key': KEY2, 'content-type': 'application/octet-stream' },
    body: new TextEncoder().encode('hi'),
    conn: { listener: 'loopback', remoteAddr: '127.0.0.1', localAddr: '127.0.0.1', host: '127.0.0.1:4100' },
  }));
  const again = device['attachment'];
  assert.ok(again !== null && typeof again === 'object' && !Array.isArray(again));
  assert.equal(asBag(again)['name'], '附件');
});

test('[08-6.8][Z-539] 超过单个 30 MB 回 413；一条超过 10 个或合计 100 MB 回 422，不调宿主', async () => {
  const h = dispatchHarness();
  const auth = { ...(await desktop(h)), 'idempotency-key': KEY };
  assert.equal(code(await rawUpload(h, auth, new Uint8Array(30 * 1024 * 1024 + 1))), 'payload_too_large');
  const blob = { hash: 'a'.repeat(64), size: 1, mime: 'text/plain' };
  const many = Array.from({ length: 11 }, () => ({ blob, name: 'a.txt' }));
  const tooMany = await h.dispatcher.handle(request('POST', '/api/v1/tasks', { ...auth, 'idempotency-key': KEY2 }, { ...TASK, userAttachments: many }));
  assert.equal(reason(tooMany), 'too_many');
  assert.equal(h.host.calls.some((call) => call.name === 'task.create'), false);
  const heavy = [{ blob: { ...blob, size: 60 * 1024 * 1024 }, name: 'a.txt' }, { blob: { ...blob, size: 60 * 1024 * 1024 }, name: 'b.txt' }];
  const tooLarge = await h.dispatcher.handle(request('POST', '/api/v1/tasks', { ...auth, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX' }, { ...TASK, userAttachments: heavy }));
  assert.equal(reason(tooLarge), 'too_large');
});
