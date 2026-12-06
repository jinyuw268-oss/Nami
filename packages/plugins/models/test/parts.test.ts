import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EffectiveCapabilities } from '@product/contracts';
import type { StopReason } from '@product/protocol';
import { Parts } from '../src/parts.js';
import { estimateTokens, sentParams } from '../src/wire.js';
import { testRedactor } from './helpers.js';

function built(stopReason: StopReason, tools: { args: string; done: boolean }[]): string[] {
  const parts = new Parts(testRedactor());
  tools.forEach((t, i) => {
    parts.toolStart(i, 'read_file', `call_${i}`);
    if (t.args !== '') parts.text(i, 'tool_args', t.args, 0);
    if (t.done) parts.toolDone(i, undefined);
  });
  parts.flushStreams(0);
  let n = 0;
  const ids = (): `tcl_${string}` => `tcl_0000000000000000000000000${n++}`;
  return parts.build({ stopReason, knownTools: new Set(['read_file']), nextToolCallId: ids, replayOf: { wireFormat: 'test.scripted', providerId: 'p', modelId: 'm' } })
    .toolCalls.map((c) => c.status);
}

test('03 4.6 第 3 条：max_tokens 时没收到块结束的工具调用记 incomplete，空参数也不当 {}；块已结束且能解析的照常 ok', () => {
  assert.deepEqual(built('max_tokens', [{ args: '{"path":"a"}', done: true }, { args: '', done: false }, { args: '{"pa', done: false }]), ['ok', 'incomplete', 'incomplete']);
  assert.deepEqual(built('max_tokens', [{ args: '{"pa', done: true }]), ['incomplete']);
  assert.deepEqual(built('tool_calls', [{ args: '  ', done: true }, { args: '{"pa', done: true }]), ['ok', 'invalid_json']);
});

test('03 7.5：ASCII 每 3 个字符 1 个 token，其他字符每个 1 个', () => {
  assert.equal(estimateTokens('abcdefg'), 3);
  assert.equal(estimateTokens('你好，世界'), 5);
  assert.equal(estimateTokens('ab你好'), 3);
  assert.equal(estimateTokens('😀'), 1);
});

test('03 7.2：最大输出未知时按 min(8192, 上下文窗口 / 4) 发', () => {
  const caps = (contextWindow: number | null): EffectiveCapabilities => ({
    contextWindow, maxOutputTokens: null, input: { images: null }, tools: { supported: null, parallel: null, choice: null },
    reasoning: { supported: null, canTurnOff: null, efforts: [], streams: null, replay: null }, params: { temperature: null, topP: null, stop: null },
    caching: null, streamUsage: null, sources: {},
  });
  const max = (cw: number | null): number | undefined => {
    const out = sentParams({ model: { providerId: 'p', modelId: 'm' }, messages: [], meta: { purpose: 'step', scope: {}, actor: { kind: 'user' }, manifest: { hash: 'a'.repeat(64), size: 0, mime: 'application/json' }, includes: { instructions: [], messages: [], reports: [], notices: [] } } }, caps(cw));
    return 'sent' in out ? out.sent.maxOutputTokens : undefined;
  };
  assert.deepEqual([max(16_000), max(200_000), max(null)], [4_000, 8_192, 8_192]);
});
