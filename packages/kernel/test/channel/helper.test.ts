import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HELPER_UNSUPPORTED_ERROR, type RunMode, type ServiceToShell } from '@product/protocol';
import { HelperRequests, type HelperOutcome } from '../../src/channel/helper.js';
import { HELPER_SECRET } from './support.js';

function rig(mode: RunMode): { helpers: HelperRequests; sent: ServiceToShell[] } {
  const sent: ServiceToShell[] = [];
  return { helpers: new HelperRequests({ mode, send: (message) => sent.push(message) }), sent };
}

function track<T>(promise: Promise<T>): { value: () => T | undefined } {
  let result: T | undefined;
  // void: result in result Read by the test; these promise No, no, no. It's a flaw. Make it an unprocessed rejection.
  void promise.then((value) => {
    result = value;
  });
  return { value: () => result };
}

const requestIds = (sent: ServiceToShell[]): number[] => sent.flatMap((message) => (message.type === 'start_helper' ? [message.id] : []));

test('[08 第 9.2 节] start_helper 带端口和口令；helper_started 成功交出 pid，没写 pid 就不带', async () => {
  const { helpers, sent } = rig('desktop');
  const first = track(helpers.start(52311, HELPER_SECRET));
  const second = track(helpers.start(52311, HELPER_SECRET));
  const [firstId, secondId] = requestIds(sent);
  assert.ok(firstId !== undefined && secondId !== undefined && firstId !== secondId);
  assert.deepEqual(sent[0], { type: 'start_helper', id: firstId, port: 52311, secret: HELPER_SECRET });
  assert.equal(helpers.onHelperStarted({ type: 'helper_started', id: secondId, ok: true }), true);
  assert.equal(helpers.onHelperStarted({ type: 'helper_started', id: firstId, ok: true, pid: 4242 }), true);
  await Promise.resolve();
  assert.deepEqual(first.value(), { kind: 'started', pid: 4242 } satisfies HelperOutcome);
  assert.deepEqual(second.value(), { kind: 'started' } satisfies HelperOutcome);
});

test('[08 第 9.2 节] ok:false：error 是“unsupported”就是不支持；别的错误原样交出；没写 error 记为 unknown', async () => {
  const { helpers, sent } = rig('desktop');
  const errors = [HELPER_UNSUPPORTED_ERROR, 'spawn_failed', undefined];
  const outcomes = errors.map(() => track(helpers.start(1, HELPER_SECRET)));
  const ids = requestIds(sent);
  ids.forEach((id, index) => {
    const error = errors[index];
    helpers.onHelperStarted({ type: 'helper_started', id, ok: false, ...(error === undefined ? {} : { error }) });
  });
  await Promise.resolve();
  assert.deepEqual(outcomes.map((outcome) => outcome.value()), [{ kind: 'unsupported' }, { kind: 'failed', error: 'spawn_failed' }, { kind: 'failed', error: 'unknown' }]);
});

test('[08 第 9.2 节] 序号只认一次；不认识的序号返回 false', async () => {
  const { helpers, sent } = rig('desktop');
  track(helpers.start(1, HELPER_SECRET));
  const [id] = requestIds(sent);
  assert.ok(id !== undefined);
  assert.equal(helpers.onHelperStarted({ type: 'helper_started', id: id + 100, ok: true }), false);
  assert.equal(helpers.onHelperStarted({ type: 'helper_started', id, ok: true }), true);
  assert.equal(helpers.onHelperStarted({ type: 'helper_started', id, ok: true }), false);
});

test('[08 第 9.2 节] 单独运行：不写管道，unavailable；输入关闭后等着的也 unavailable，新的不再发', async () => {
  const standalone = rig('standalone');
  assert.deepEqual(await standalone.helpers.start(1, HELPER_SECRET), { kind: 'unavailable' });
  assert.deepEqual(standalone.sent, []);
  const { helpers, sent } = rig('desktop');
  const waiting = track(helpers.start(1, HELPER_SECRET));
  helpers.inputClosed();
  await Promise.resolve();
  assert.deepEqual(waiting.value(), { kind: 'unavailable' });
  assert.deepEqual(await helpers.start(1, HELPER_SECRET), { kind: 'unavailable' });
  assert.equal(sent.length, 1);
});

test('[CR-06] 端口不在 1 至 65535、口令为空是程序错误，不写管道', () => {
  const { helpers, sent } = rig('desktop');
  for (const port of [0, 65536, 1.5]) assert.throws(() => helpers.start(port, HELPER_SECRET), RangeError, String(port));
  assert.throws(() => helpers.start(1, ''), RangeError);
  assert.deepEqual(sent, []);
});
