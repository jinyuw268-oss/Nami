import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIRES } from '../../real/run.js';
import { parseRealArgs } from '../../test-real.js';

test('Z-419：命令行只认 --budget、--wire，不收密钥参数', () => {
  assert.deepEqual(parseRealArgs([]), { ok: true, budgetMicros: 500_000, wires: WIRES });
  assert.deepEqual(parseRealArgs(['--budget', '0.2', '--wire', 'openai_chat']), { ok: true, budgetMicros: 200_000, wires: ['openai_chat'] });
  for (const bad of [['--key', 'x'], ['--budget', '-1'], ['--budget', 'abc'], ['--wire', 'other']]) assert.equal(parseRealArgs(bad).ok, false, bad.join(' '));
});
