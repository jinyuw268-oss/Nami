// testkit It's...killWhen No dependent journal Check here journal It's...openFactsReader It's just right in there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openFactsReader } from '@product/journal';
import { FakeClock, killWhen } from '@product/testkit';
import { draft, reseal, writeDataDir } from './support.js';

test('[1-8] killWhen 接 journal 的只读读取器：从真事实文件里看到匹配的事件就发信号', async () => {
  const dir = writeDataDir(reseal([draft(1), draft(2, { type: 'tool.call_started', cause: 1 })]));
  const signals: NodeJS.Signals[] = [];
  const target = { kill: (signal: NodeJS.Signals): boolean => { signals.push(signal); return true; } };
  const event = await killWhen('tool.call_started', target, { open: () => openFactsReader(dir), clock: new FakeClock() });
  assert.equal(event.seq, 2);
  assert.deepEqual(signals, ['SIGKILL']);
});
