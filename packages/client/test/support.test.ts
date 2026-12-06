import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiErrorBody, commandResult, parseJson } from '@product/protocol';
import { FakeClock } from './support/fake-clock.js';
import { FakeLocalApi } from './support/fake-local-api.js';

test('假时钟：时间只随 advance 走；到期的定时器按到期先后执行，执行时 now() 是到期时间；clearTimeout 取消', () => {
  const clock = new FakeClock(1000);
  const fired: string[] = [];
  clock.setTimeout(() => fired.push(`b@${clock.now()}`), 20);
  clock.setTimeout(() => fired.push(`a@${clock.now()}`), 10);
  const cancelled = clock.setTimeout(() => fired.push('c'), 15);
  clock.clearTimeout(cancelled);
  clock.advance(9);
  assert.deepEqual([fired, clock.now()], [[], 1009]);
  clock.advance(100);
  assert.deepEqual([fired, clock.now(), clock.pending()], [['a@1010', 'b@1020'], 1109, []]);
});

test('假时钟：timer(ms) 在有人设下 ms 毫秒的定时器时兑现，已经有了就立刻兑现；定时器里再设的、已到期的也在同一次 advance 里执行', async () => {
  const clock = new FakeClock(0);
  const waiting = clock.timer(250);
  clock.setTimeout(() => clock.setTimeout(() => undefined, 250), 0);
  clock.advance(0);
  await waiting;
  await clock.timer(250);
  const fired: number[] = [];
  clock.setTimeout(() => clock.setTimeout(() => fired.push(clock.now()), 5), 5);
  clock.advance(10);
  assert.deepEqual(fired, [10]);
});

test('假本机接口：按路由表分派；没凭据回 401（没登记的路径也是），有凭据时没登记的回 404（08 第 1.1 节第 5 步）', async () => {
  const api = await FakeLocalApi.start();
  try {
    const code = async (path: string, token?: string): Promise<[number, string]> => {
      const response = await fetch(`${api.url}${path}`, token === undefined ? {} : { headers: { Authorization: `Bearer ${token}` } });
      const parsed = parseJson(await response.text(), apiErrorBody);
      return [response.status, parsed.ok ? parsed.value.error.code : '-'];
    };
    assert.deepEqual(await code('/api/v1/whoami'), [401, 'unauthenticated']);
    assert.deepEqual(await code('/api/v1/nope'), [401, 'unauthenticated']);
    const token = api.mint('ses');
    api.tokens.add(token);
    assert.deepEqual(await code('/api/v1/nope', token), [404, 'not_found']);
    assert.equal((await fetch(`${api.url}/api/v1/whoami`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
    assert.deepEqual(api.received.map((request) => request.name), ['whoami', 'whoami']);
  } finally {
    await api.close();
  }
});

test('假本机接口：命令同一个幂等键回放首次的结果并标 replayed（08 第 7.2 节）；推送流写出 SSE 回应头，帧由测试写', async () => {
  const api = await FakeLocalApi.start();
  try {
    const token = api.mint('ses');
    api.tokens.add(token);
    const send = async (key: string): Promise<unknown> => {
      const response = await fetch(`${api.url}/api/v1/session/login-codes`, {
        method: 'POST', body: '{}', headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key, 'Content-Type': 'application/json' },
      });
      const parsed = parseJson(await response.text(), commandResult);
      return parsed.ok ? parsed.value : parsed.issues;
    };
    const first = await send('cmd_00000000000000000000000001');
    assert.deepEqual(await send('cmd_00000000000000000000000001'), { ...Object(first), replayed: true });
    const opened = api.nextStream();
    const response = await fetch(`${api.url}/api/v1/stream?after=0`, { headers: { Authorization: `Bearer ${token}` } });
    const stream = await opened;
    assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.equal(response.headers.get('x-stream-id'), stream.streamId);
    stream.send({ kind: 'caught_up', seq: 0 });
    stream.end();
    assert.equal(await response.text(), 'event: caught_up\ndata: {"kind":"caught_up","seq":0}\n\n');
  } finally {
    await api.close();
  }
});
