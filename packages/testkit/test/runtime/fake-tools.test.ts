import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentSpec, Tool, ToolExecContext, ToolsetContext } from '@product/contracts';
import { FakeToolProvider, Gates, MemoryBlobs, testOnlyMarks } from '../../src/index.js';

const AGENT: AgentSpec = {
  agentId: 'agt_01JD0000000000000000000001', name: '试工', role: { title: '试工', duties: '测试' },
  modelRef: null, avatarRef: 'builtin.default', avatarPinned: false, origin: 'builtin',
  layers: [], skills: 'all', mcpServers: [], providerId: 'builtin',
  permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
};
const CTX: ToolsetContext = {
  agent: AGENT, assignment: { assignmentId: 'asg_01JD0000000000000000000001', purpose: 'work', role: 'solo' }, layers: [], workspace: 'ws',
  model: {
    contextWindow: 1000, maxOutputTokens: 100, input: { images: false }, tools: { supported: true, parallel: true, choice: true },
    reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null },
    params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null,
  },
};

function execCtx(signal = new AbortController().signal): ToolExecContext {
  return {
    agentId: AGENT.agentId, assignmentId: 'asg_01JD0000000000000000000001', toolCallId: 'tcl_01JD0000000000000000000001',
    rootTaskId: 'tsk_01JD0000000000000000000001', layers: [], workspace: 'ws', signal, emitOutput: () => undefined, blobs: new MemoryBlobs(),
  };
}

async function tools(provider: FakeToolProvider): Promise<Map<string, Tool>> {
  return new Map((await provider.toolsFor(CTX)).map((t) => [t.name, t]));
}

function valid(tool: Tool, args: unknown): unknown {
  const checked = tool.validate(args);
  if (typeof checked === 'object' && checked !== null && 'error' in checked) throw new Error(String(checked.error));
  return checked;
}

test('FakeToolProvider：列出 test_echo、test_gate，提供者标识 test；参数按 11 第 5.4 节校验；文件带测试专用标记', async () => {
  const provider = new FakeToolProvider();
  assert.equal(provider.id, 'test');
  const byName = await tools(provider);
  assert.deepEqual([...byName.keys()], ['test_echo', 'test_gate']);
  const gate = byName.get('test_gate');
  assert.ok(gate !== undefined);
  assert.deepEqual(valid(gate, { gate: 'b' }), { gate: 'b' });
  for (const bad of [{}, { gate: '' }, { gate: 1 }, null]) assert.ok('error' in Object(gate.validate(bad)), JSON.stringify(bad));
  assert.equal(gate.facts({ gate: 'b' }, { agentId: AGENT.agentId, rootTaskId: 'tsk_01JD0000000000000000000001', workspace: 'ws' }).category, 'collab');
  assert.ok(testOnlyMarks().includes('@@test-only@@/fake-tools'));
});

test('test_echo 原样回填', async () => {
  const echo = (await tools(new FakeToolProvider())).get('test_echo');
  assert.ok(echo !== undefined);
  const out = await echo.execute(valid(echo, { text: '你好' }), execCtx());
  assert.deepEqual(out, { ok: true, content: [{ kind: 'text', text: '你好' }], effectsComplete: true });
});

test('test_gate：测试调用 release(gate) 之前不返回；entered 告诉测试它已经在等；放行后照常结束', async () => {
  const gates = new Gates();
  const gate = (await tools(new FakeToolProvider({ gates }))).get('test_gate');
  assert.ok(gate !== undefined);
  let settled = false;
  const running = gate.execute(valid(gate, { gate: 'b' }), execCtx()).then((out) => { settled = true; return out; });
  await gates.entered('b');
  assert.deepEqual(gates.waiting(), ['b']);
  await Promise.resolve();
  assert.equal(settled, false);
  gates.release('b');
  assert.deepEqual(await running, { ok: true, content: [{ kind: 'text', text: '闸门 b 已放行' }], effectsComplete: true });
  assert.deepEqual(gates.waiting(), []);
});

test('test_gate：先放行的闸门一直开着，之后的调用直接过；别的闸门不受影响', async () => {
  const gates = new Gates();
  gates.release('open');
  const gate = (await tools(new FakeToolProvider({ gates }))).get('test_gate');
  assert.ok(gate !== undefined);
  assert.equal((await gate.execute(valid(gate, { gate: 'open' }), execCtx())).ok, true);
  const other = gate.execute(valid(gate, { gate: 'shut' }), execCtx());
  await gates.entered('shut');
  gates.release('shut');
  assert.equal((await other).ok, true);
});

test('test_gate：被打断（停止、超时、进程要退出）立刻以 cancelled 失败，不再挂着', async () => {
  const gates = new Gates();
  const gate = (await tools(new FakeToolProvider({ gates }))).get('test_gate');
  assert.ok(gate !== undefined);
  assert.equal(gate.interrupt, 'abort');
  const stop = new AbortController();
  const running = gate.execute(valid(gate, { gate: 'b' }), execCtx(stop.signal));
  await gates.entered('b');
  stop.abort('stop');
  const out = await running;
  assert.equal(out.ok, false);
  assert.equal(out.error?.kind, 'cancelled');
  assert.deepEqual(gates.waiting(), []);
  const already = new AbortController();
  already.abort('stop');
  assert.equal((await gate.execute(valid(gate, { gate: 'c' }), execCtx(already.signal))).error?.kind, 'cancelled');
});
