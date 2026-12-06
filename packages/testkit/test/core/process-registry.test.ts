import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { processRegistry } from '../../src/core/process-registry.js';

test('processRegistry：登记的进程都退出了，running() 为空，assertAllExited 通过', async () => {
  const child = processRegistry.add(spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' }), 'quick');
  await once(child, 'exit');
  assert.deepEqual(processRegistry.running(), []);
  assert.doesNotThrow(() => processRegistry.assertAllExited());
});

test('processRegistry：还有没退出的，assertAllExited 先收掉它再抛错，错误里有名字和进程号', async () => {
  const child = processRegistry.add(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }), 'lingering');
  const exited = once(child, 'exit');
  assert.deepEqual(processRegistry.running(), [{ label: 'lingering', pid: child.pid }]);
  assert.throws(
    () => processRegistry.assertAllExited(),
    (error: unknown) => error instanceof Error && error.message.includes('lingering') && error.message.includes(String(child.pid)),
  );
  await exited;
  assert.equal(child.signalCode, 'SIGKILL');
  assert.deepEqual(processRegistry.running(), []);
});
