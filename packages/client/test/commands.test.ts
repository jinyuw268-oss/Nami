import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../src/index.js';
import { FakeClock } from './support/fake-clock.js';
import { fail, ok, type Received, type Reply } from './support/fake-local-api.js';
import { isApiError, memoryCredentials, signIn, withClient } from './support/harness.js';

const KEY_1 = 'cmd_00000000000000000000000001';

/** Several responses were given in sequence, the last one repeated it after; and each receipt was recorded with the same key.*/
function script(replies: readonly ((request: Received) => Reply)[], keys: string[]): (request: Received) => Reply {
  let call = 0;
  return (request) => {
    keys.push(request.headers['idempotency-key'] ?? '');
    const reply = replies[Math.min(call, replies.length - 1)];
    call += 1;
    if (reply === undefined) throw new Error('script 至少要一种回应');
    return reply(request);
  };
}

const applied = (request: Received): Reply => ok({ commandId: request.headers['idempotency-key'], status: 'applied', seq: 7 });

test('[E-12] command：路径参数进路径、其余进 JSON 请求体，带 Authorization 与 Idempotency-Key；回 CommandResult', async () => {
  await withClient(async (harness) => {
    const { api, client, credentials } = harness;
    await signIn(harness);
    const asked = api.next('settings.set');
    const result = await client.command('settings.set', { key: 'phone.loadImages', value: false });
    const request = await asked;
    assert.deepEqual([request.method, request.path, request.body], ['PUT', '/api/v1/settings/phone.loadImages', '{"value":false}']);
    assert.deepEqual([request.headers['idempotency-key'], request.headers['authorization']], [KEY_1, `Bearer ${credentials.get() ?? ''}`]);
    assert.deepEqual([result.commandId, result.status, result.data], [KEY_1, 'applied', undefined]);
  });
});

test('[E-12] 503、断线按 200、600、1500 毫秒重试，每次同一个键；重试 3 次仍失败就抛出最后的错误', async () => {
  await withClient(async (harness) => {
    const { api, client, clock } = harness;
    await signIn(harness);
    const keys: string[] = [];
    api.on('session.end', script([() => fail(503, 'service_unavailable'), () => ({ drop: true }), () => fail(503, 'service_unavailable'), applied], keys));
    const pending = client.command('session.end', {});
    for (const delay of [200, 600, 1500]) {
      await clock.timer(delay);
      clock.advance(delay);
    }
    assert.equal((await pending).status, 'applied');
    assert.deepEqual(keys, [KEY_1, KEY_1, KEY_1, KEY_1]);
    keys.length = 0;
    api.on('session.end', script([() => fail(503, 'service_unavailable')], keys));
    const failing = client.command('session.end', {});
    for (const delay of [200, 600, 1500]) {
      await clock.timer(delay);
      clock.advance(delay);
    }
    await assert.rejects(failing, (error) => isApiError(error, 'service_unavailable', 503));
    assert.equal(keys.length, 4);
    assert.ok(keys.every((key) => key === 'cmd_00000000000000000000000002'));
  });
});

test('[E-12] 409 command_in_progress 按 Retry-After 再发同一个键；其他 4xx（含 429）只发一次就抛', async () => {
  await withClient(async (harness) => {
    const { api, client, clock } = harness;
    await signIn(harness);
    const keys: string[] = [];
    api.on('settings.set', script([() => fail(409, 'command_in_progress', undefined, { 'Retry-After': '2' }), applied], keys));
    const pending = client.command('settings.set', { key: 'lan.allowRouted', value: true });
    await clock.timer(2000);
    clock.advance(2000);
    assert.equal((await pending).status, 'applied');
    assert.deepEqual(keys, [KEY_1, KEY_1]);
    for (const [status, code] of [[422, 'invalid_body'], [429, 'rate_limited'], [409, 'approval.already_resolved']] as const) {
      api.on('settings.set', () => fail(status, code));
      const before = api.count('settings.set');
      await assert.rejects(client.command('settings.set', { key: 'lan.allowRouted', value: true }), (error) => isApiError(error, code, status));
      assert.equal(api.count('settings.set'), before + 1, code);
    }
  });
});

test('[E-12] command_in_progress 一直不完：从第一次发送起超过这条路由的超时（10 秒）就不再等，抛出这个错误（暂定）', async () => {
  await withClient(async (harness) => {
    const { api, client, clock } = harness;
    await signIn(harness);
    api.on('session.end', () => fail(409, 'command_in_progress', undefined, { 'Retry-After': '4' }));
    const pending = client.command('session.end', {});
    for (let waited = 0; waited < 12_000; waited += 4000) {
      await clock.timer(4000);
      clock.advance(4000);
    }
    await assert.rejects(pending, (error) => isApiError(error, 'command_in_progress', 409));
    assert.equal(api.count('session.end'), 4, '第 0、4、8、12 秒各一次；第 10 秒过了超时，第 4 次的 409 不再等');
  });
});

test('[E-12] 回应标 replayed: true 当作成功；opts.commandId 就是幂等键', async () => {
  await withClient(async (harness) => {
    const { client } = harness;
    await signIn(harness);
    const first = await client.command('session.end', {}, { commandId: 'cmd_0000000000000000000000000Z' });
    const again = await client.command('session.end', {}, { commandId: 'cmd_0000000000000000000000000Z' });
    assert.deepEqual([first.commandId, first.replayed, again.commandId, again.replayed], ['cmd_0000000000000000000000000Z', undefined, 'cmd_0000000000000000000000000Z', true]);
  });
});

test('[E-12] 挂起的命令（dialog.pickFolder）超时是 holdMs 加 5 秒；额外返回值按路由校验，缺了或不对是 bad_response', async () => {
  await withClient(async (harness) => {
    const { api, client, clock } = harness;
    await signIn(harness);
    const keys: string[] = [];
    api.on('dialog.pickFolder', script([() => ({ hang: true }), (request) => ok({ commandId: request.headers['idempotency-key'], status: 'applied', data: { paths: null } })], keys));
    const arrived = api.next('dialog.pickFolder');
    const pending = client.command('dialog.pickFolder', { purpose: 'workspace' });
    await arrived;
    await clock.timer(305_000);
    clock.advance(305_000);
    await clock.timer(200);
    clock.advance(200);
    assert.deepEqual((await pending).data, { paths: null });
    assert.deepEqual(keys, [KEY_1, KEY_1]);
    for (const data of [undefined, { paths: 'workspace' }]) {
      api.on('dialog.pickFolder', (request) => ok({ commandId: request.headers['idempotency-key'], status: 'applied', ...(data === undefined ? {} : { data }) }));
      await assert.rejects(client.command('dialog.pickFolder', { purpose: 'workspace' }), (error) => isApiError(error, 'bad_response', 200));
    }
  });
});

test('不给 newCommandId 时用注入的随机源和时钟生成 cmd_ 编号（暂定）；两个都不给是调用方的缺陷', async () => {
  await withClient(async (harness) => {
    const { api, clock, credentials } = harness;
    await signIn(harness);
    const client = createApiClient({ baseUrl: api.url, credentials, clock, random: { next: () => 0 } });
    const asked = api.next('session.end');
    await client.command('session.end', {});
    assert.match((await asked).headers['idempotency-key'] ?? '', /^cmd_[0-9A-HJKMNP-TV-Z]{10}0{16}$/);
  });
  assert.throws(() => createApiClient({ credentials: memoryCredentials(), clock: new FakeClock() }), /newCommandId/);
});
