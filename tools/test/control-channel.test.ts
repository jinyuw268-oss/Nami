import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { json, parseJson } from '@product/protocol';
import { FakeClock, testOnlyMarks } from '@product/testkit';
import { ControlledClock, handleControlLine, startControlServer } from '../control-channel.js';
import { parseDevArgs } from '../dev-service.js';
import { repoRoot } from '../check/lib/files.js';

test('[Z-411] 控制通道的文件带测试专用标记', () => {
  assert.ok(testOnlyMarks().includes('@@test-only@@/control-channel'));
});

test('[Z-411] 受控时钟：advance 让到点的 sleep 按到期先后醒来；jump 只挪时间、可为负，不叫醒 sleep', async () => {
  const real = new FakeClock(1_000);
  const clock = new ControlledClock(real);
  const woke: string[] = [];
  const never = new AbortController().signal;
  const late = clock.sleep(60_000, never).then(() => woke.push('60s'));
  const early = clock.sleep(5_000, never).then(() => woke.push('5s'));
  const far = clock.sleep(600_000, never).then(() => woke.push('600s'));
  assert.equal(clock.jump(-30_000), -29_000);
  assert.equal(clock.jump(30_000), 1_000);
  await Promise.resolve();
  assert.deepEqual(woke, []);
  assert.equal(clock.advance(60_000), 61_000);
  await Promise.all([late, early]);
  assert.deepEqual(woke, ['5s', '60s']);
  await real.advance(600_000);
  await far;
  assert.deepEqual(woke, ['5s', '60s', '600s']);
  const cancel = new AbortController();
  const cancelled = clock.sleep(1_000, cancel.signal);
  cancel.abort(new Error('不等了'));
  await assert.rejects(cancelled, /不等了/);
});

test('[Z-411] 控制命令：一行一个 { id, cmd, args }，回 { id, ok, value | error }', () => {
  const clock = new ControlledClock(new FakeClock(1_000));
  const reply = (line: string): unknown => {
    const parsed = parseJson(handleControlLine(clock, line), json());
    assert.ok(parsed.ok);
    return parsed.value;
  };
  assert.deepEqual(reply('{"id":1,"cmd":"clock.now","args":{}}'), { id: 1, ok: true, value: 1_000 });
  assert.deepEqual(reply('{"id":"a","cmd":"clock.advance","args":{"ms":500}}'), { id: 'a', ok: true, value: 1_500 });
  assert.deepEqual(reply('{"id":2,"cmd":"clock.jump","args":{"ms":-2000}}'), { id: 2, ok: true, value: -500 });
  assert.equal((reply('{"id":3,"cmd":"clock.advance","args":{"ms":-1}}') as { ok: boolean }).ok, false);
  assert.equal((reply('{"id":4,"cmd":"clock.advance","args":{}}') as { ok: boolean }).ok, false);
  assert.equal((reply('{"id":5,"cmd":"rm -rf","args":{}}') as { ok: boolean }).ok, false);
  assert.equal((reply('nope') as { ok: boolean }).ok, false);
});

test('[Z-411] 控制通道：套接字只给当前用户，经套接字说话，关掉后不留文件；dev:service 只认 out/tmp/ 下的套接字', async () => {
  const dir = path.join(repoRoot, 'out', 'tmp', `control-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  const socketPath = path.join(dir, 'c.sock');
  fs.rmSync(socketPath, { force: true });
  const server = await startControlServer(socketPath, new ControlledClock(new FakeClock(7)));
  try {
    assert.equal(fs.statSync(socketPath).mode & 0o777, 0o600);
    await assert.rejects(startControlServer(socketPath, new ControlledClock(new FakeClock(7))), /已有文件/);
    const answer = await new Promise<string>((resolve, reject) => {
      const client = net.createConnection(socketPath, () => client.write('{"id":9,"cmd":"clock.now","args":{}}\n'));
      client.setEncoding('utf8');
      client.once('data', (data: string) => { client.end(); resolve(data); });
      client.once('error', reject);
    });
    assert.equal(answer, '{"id":9,"ok":true,"value":7}\n');
  } finally {
    await server.close();
  }
  assert.equal(fs.existsSync(socketPath), false);
  fs.rmSync(dir, { recursive: true, force: true });
  const given = parseDevArgs(['--data-dir', 'out/tmp/a', '--control', 'out/tmp/a/c.sock'], repoRoot, repoRoot);
  assert.deepEqual(given.ok ? given.control : given, path.join(repoRoot, 'out', 'tmp', 'a', 'c.sock'));
  const outside = parseDevArgs(['--data-dir', 'out/tmp/a', '--control', 'c.sock'], repoRoot, repoRoot);
  assert.match(outside.ok ? '' : outside.problem, /out\/tmp/);
});
