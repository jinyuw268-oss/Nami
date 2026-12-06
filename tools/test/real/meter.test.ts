import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelRequest, ProviderStreamEvent } from '@product/contracts';
import type { HttpTransport } from '@product/models';
import { IMAGE_TOKENS, inputBound, Meter, OVERHEAD_TOKENS } from '../../real/meter.js';

const PRICE = { input: 300_000, output: 1_200_000 };
const body = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  model: { providerId: 'p', modelId: 'm' }, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], maxOutputTokens: 10,
  meta: { purpose: 'test', scope: {}, actor: { kind: 'user' }, manifest: { hash: 'a'.repeat(64), size: 2, mime: 'application/json' }, includes: { instructions: [], messages: [], reports: [], notices: [] } },
  ...over,
});

let sent = 0;
const inner: HttpTransport = () => async function* (): AsyncGenerator<ProviderStreamEvent> {
  sent += 1;
  yield { t: 'usage', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' } };
  yield { t: 'finish', stopReason: 'end', raw: 'stop' };
};

async function drain(meter: Meter, req: ModelRequest): Promise<ProviderStreamEvent[]> {
  const out: ProviderStreamEvent[] = [];
  const transport = meter.wrap(inner)(null as never, null as never);
  for await (const ev of transport(req, null as never, { signal: new AbortController().signal, clock: { now: () => 0, sleep: async () => {} } })) out.push(ev);
  return out;
}

test('Z-419：没限输出长度、超过固定次数的调用不发，并停掉后面所有调用', async () => {
  sent = 0;
  const meter = new Meter(PRICE, 1_000_000, 1);
  const unbounded = { ...body() };
  delete unbounded.maxOutputTokens;
  const first = await drain(meter, unbounded);
  assert.equal(first[0]?.t, 'error');
  assert.equal(sent, 0);
  assert.match(meter.stopped ?? '', /没有限制输出长度/);

  const counted = new Meter(PRICE, 1_000_000, 1);
  await drain(counted, body());
  const second = await drain(counted, body());
  assert.equal(sent, 1);
  assert.equal(second[0]?.t, 'error');
  assert.match(counted.stopped ?? '', /固定的 1 次/);
});

test('Z-419：输入上界按 UTF-8 字节数加每张图 1024、另加余量', () => {
  const text = inputBound(body());
  const withImage = inputBound(body({ messages: [{ role: 'user', content: [{ type: 'image', image: { hash: 'b'.repeat(64), size: 9, mime: 'image/png' } }, { type: 'text', text: 'hi' }] }] }));
  assert.ok(text > OVERHEAD_TOKENS);
  assert.ok(withImage - text >= IMAGE_TOKENS);
});
