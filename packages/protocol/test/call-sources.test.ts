// model.call_started It's...sources From the list.externalSources A maximum of 5 short names for harvest; no omissions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelCallStartedData, summarizeCallSources } from '../src/index.js';

const HASH = '0123456789abcdef'.repeat(4);
const base = {
  callId: 'mdl_01J0000000000000000000000A',
  modelRef: { providerId: 'deepseek', modelId: 'deepseek-flash' },
  wireFormat: 'anthropic_messages' as const,
  purpose: 'step' as const,
  input: {
    manifest: { hash: HASH, size: 8, mime: 'application/json' },
    wire: { hash: HASH, size: 8, mime: 'application/json' },
    includes: { instructions: [], messages: [], reports: [], notices: [] },
    estInputTokens: 1,
  },
  redactions: 0,
  attempt: 1,
  params: { maxOutputTokens: 8, tools: 0, images: 0, dropped: [], unverified: [] },
  timeouts: { connectMs: 1, noResponseMs: 1, firstOutputMs: 1, totalMs: 1 },
  endpointHost: 'api.example.com',
};

test('[Z-540] 按清单顺序去重，最多 5 条；附件用文件名；没有就省略', () => {
  const sources = [
    { kind: 'attachment', ref: 'att:1' },
    { kind: 'attachment', ref: 'att:1' },
    { kind: 'tool_result', ref: 'notes.txt' },
    { kind: 'mcp', ref: 'srv' },
    { kind: 'message', ref: 'agt_a' },
    { kind: 'skill', ref: '查资料' },
    { kind: 'memory', ref: 'v3' },
  ];
  const names = new Map([['att:1', '报错截图.png']]);
  assert.deepEqual(summarizeCallSources(sources, (source) => names.get(source.ref) ?? source.ref), [
    { kind: 'attachment', label: '报错截图.png' },
    { kind: 'tool_result', label: 'notes.txt' },
    { kind: 'mcp', label: 'srv' },
    { kind: 'message', label: 'agt_a' },
    { kind: 'skill', label: '查资料' },
  ]);
  assert.equal(summarizeCallSources([], (source) => source.ref), undefined);
});

test('[Z-540] 事件可以带 1 至 5 条 sources；空数组不合格，不带该字段合格', () => {
  const one = { ...base, sources: [{ kind: 'attachment', label: '报错截图.png' }] };
  assert.equal(modelCallStartedData.check(one).ok, true);
  assert.equal(modelCallStartedData.check(base).ok, true);
  assert.equal(modelCallStartedData.check({ ...base, sources: [] }).ok, false);
  const six = { ...base, sources: [1, 2, 3, 4, 5, 6].map((n) => ({ kind: 'tool_result', label: `f${n}` })) };
  assert.equal(modelCallStartedData.check(six).ok, false);
});
