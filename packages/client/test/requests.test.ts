import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fail, ok } from './support/fake-local-api.js';
import { isApiError, reasonOf, signIn, withClient } from './support/harness.js';

const DEVICE = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';

test('[E-12] login：POST /api/v1/session 只带 {loginCode}，不带 Authorization 和幂等键；令牌存进 CredentialStore，之后的请求带上它', async () => {
  await withClient(async ({ api, client, credentials }) => {
    const code = api.mint('lgc');
    api.loginCodes.add(code);
    const exchange = api.next('session.exchange');
    await client.login(code);
    const request = await exchange;
    assert.deepEqual([request.method, request.path, request.body], ['POST', '/api/v1/session', JSON.stringify({ loginCode: code })]);
    assert.equal(request.headers['content-type'], 'application/json');
    assert.equal(request.headers['authorization'], undefined);
    assert.equal(request.headers['idempotency-key'], undefined);
    const token = credentials.get();
    assert.ok(token !== null && api.tokens.has(token));
    const who = api.next('whoami');
    assert.equal((await client.whoami()).scope, 'desktop');
    assert.equal((await who).headers['authorization'], `Bearer ${token}`);
  });
});

test('[E-12] 登录码不对：抛 ApiError invalid_login_code（401），CredentialStore 不变', async () => {
  await withClient(async ({ api, client, credentials }) => {
    await assert.rejects(client.login(api.mint('lgc')), (error) => isApiError(error, 'invalid_login_code', 401));
    assert.equal(credentials.get(), null);
  });
});

test('[E-12] query：参数进查询串，回应按登记的格式校验；不合格是 bad_response', async () => {
  await withClient(async (harness) => {
    const { api, client } = harness;
    await signIn(harness);
    api.on('snapshot.get', (request) => ok({ atSeq: Number(request.query.get('at') ?? '9'), projectionVersion: 'p1', state: { n: 1 } }));
    const asked = api.next('snapshot.get');
    assert.deepEqual(await client.query('snapshot.get', { at: 5 }), { atSeq: 5, projectionVersion: 'p1', state: { n: 1 } });
    const request = await asked;
    assert.deepEqual([request.method, request.path, request.query.toString()], ['GET', '/api/v1/snapshot', 'at=5']);
    assert.equal((await client.query('snapshot.get', {})).atSeq, 9);
    api.on('snapshot.get', () => ok({ atSeq: -1, projectionVersion: 'p1', state: {} }));
    await assert.rejects(client.query('snapshot.get', {}), (error) => isApiError(error, 'bad_response', 200));
  });
});

test('[E-12] 没有凭据：401 unauthenticated，details.reason 是 missing；查询不重试', async () => {
  await withClient(async ({ api, client }) => {
    await assert.rejects(client.whoami(), (error) => isApiError(error, 'unauthenticated', 401) && reasonOf(error) === 'missing');
    assert.equal(api.count('whoami'), 1);
  });
});

test('[E-12] 超时 10 秒（假时钟推进）是 network_error/timeout，断线是 network_error/fetch_failed；查询都只发一次', async () => {
  await withClient(async (harness) => {
    const { api, client, clock } = harness;
    await signIn(harness);
    api.on('whoami', () => ({ hang: true }));
    const arrived = api.next('whoami');
    const pending = client.whoami();
    await arrived;
    await clock.timer(10_000);
    clock.advance(10_000);
    await assert.rejects(pending, (error) => isApiError(error, 'network_error', 0) && reasonOf(error) === 'timeout');
    api.on('whoami', () => ({ drop: true }));
    await assert.rejects(client.whoami(), (error) => isApiError(error, 'network_error', 0) && reasonOf(error) === 'fetch_failed');
    assert.equal(api.count('whoami'), 2);
  });
});

test('[E-12] pair：POST /api/v1/pairing/redeem 不带 Authorization，挂起的超时是 60 秒加 5 秒；设备令牌存进 CredentialStore', async () => {
  await withClient(async ({ api, client, clock, credentials }) => {
    const token = api.mint('dvt');
    api.on('pairing.redeem', () => ok({ deviceId: DEVICE, token, scope: 'device', computerName: '某某的电脑' }));
    const redeem = api.next('pairing.redeem');
    assert.deepEqual(await client.pair('01234567', '我的手机'), { computerName: '某某的电脑' });
    const request = await redeem;
    assert.deepEqual([request.body, request.headers['authorization']], [JSON.stringify({ code: '01234567', deviceName: '我的手机' }), undefined]);
    assert.equal(credentials.get(), token);
    api.on('pairing.redeem', () => ({ hang: true }));
    const pending = client.pair('76543210', '我的手机');
    await clock.timer(65_000);
    clock.advance(65_000);
    await assert.rejects(pending, (error) => isApiError(error, 'network_error', 0) && reasonOf(error) === 'timeout');
    assert.equal(credentials.get(), token);
  });
});

test('[E-12] fetchBytes：带凭据取字节和类型；只收 /api/v1/ 开头的路径，免得令牌被带到别处', async () => {
  await withClient(async (harness) => {
    const { api, client, credentials } = harness;
    await signIn(harness);
    api.on('blob.get', () => ({ status: 200, bytes: new Uint8Array([1, 2, 3]), headers: { 'Content-Type': 'image/png' } }));
    const asked = api.next('blob.get');
    const got = await client.fetchBytes('/api/v1/blobs/abc');
    assert.deepEqual([[...got.bytes], got.contentType], [[1, 2, 3], 'image/png']);
    assert.equal((await asked).headers['authorization'], `Bearer ${credentials.get() ?? ''}`);
    for (const path of ['//evil.example/api/v1/blobs/a', 'http://evil.example/api/v1/blobs/a', '/assets/a.png', 'api/v1/blobs/a']) {
      await assert.rejects(client.fetchBytes(path), /\/api\/v1\//, path);
    }
    api.on('blob.get', () => fail(404, 'blob.purged'));
    await assert.rejects(client.fetchBytes('/api/v1/blobs/abc'), (error) => isApiError(error, 'blob.purged', 404));
  });
});
