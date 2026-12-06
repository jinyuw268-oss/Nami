import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tool } from '@product/contracts';
import { canonicalJson, coreEventCatalog, type BlobRef, type EventDraft, type ToolCallId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import { sha256Hex, utf8Bytes } from '../src/digest.js';
import { ARGS_INLINE_BYTES, backfill, registerBatch, RuntimeToolRegistry, type BatchCall } from '../src/tools/index.js';
import { AGENT, FakeRedactor, fakeTool, RecordingLog, TOOLSET_CTX } from './tools-support.js';

const SCOPE = {
  agentId: AGENT.agentId, assignmentId: TOOLSET_CTX.assignment.assignmentId, rootTaskId: 'tsk_01JD0000000000000000000001',
  modelCallId: 'mdl_01JD0000000000000000000001', workspace: '/w',
} as const;
const tcl = (n: number): ToolCallId => `tcl_01JD000000000000000000000${n}`;

async function setup(tools: Tool[]): Promise<{ tools: Tool[]; registry: RuntimeToolRegistry; redactor: FakeRedactor; journal: MemoryJournal }> {
  const registry = new RuntimeToolRegistry({ log: new RecordingLog() });
  registry.register({ id: 'fs', toolsFor: () => tools });
  const clock = new FakeClock();
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 1, clock }), catalog: coreEventCatalog, source: { plugin: 'builtin.runtime', version: '0.0.0' } });
  return { tools: await registry.toolsetFor(TOOLSET_CTX), registry, redactor: new FakeRedactor(), journal };
}

async function register(calls: BatchCall[], tools: Tool[] = [fakeTool('fs_read')]) {
  const s = await setup(tools);
  const out = await registerBatch(calls, s.tools, SCOPE, {
    redactor: s.redactor, blobs: s.journal.blobs, now: () => 1_790_000_000_000, providerOf: (tool) => s.registry.providerOf(tool),
  });
  return { ...out, ...s };
}

const types = (drafts: EventDraft[]): string[] => drafts.map((d) => d.type);
const dataOf = (draft: EventDraft | undefined): Record<string, unknown> => {
  assert.ok(draft !== undefined && typeof draft.data === 'object' && draft.data !== null);
  return { ...draft.data };
};

test('一批调用同批登记：每个都有 tool.call_requested（带序号、批大小、参数哈希），认不出的工具和不合格的参数紧跟结束事件', async () => {
  const { drafts, items, journal } = await register([
    { toolCallId: tcl(1), name: 'fs_read', args: { text: 'a' } },
    { toolCallId: tcl(2), name: 'no_such', args: { text: 'b' } },
    { toolCallId: tcl(3), name: 'fs_read', args: 'oops' },
    { toolCallId: tcl(4), name: 'fs_read', args: { text: 'd' } },
  ]);
  assert.deepEqual(types(drafts), [
    'tool.call_requested', 'tool.call_requested', 'tool.call_failed', 'tool.call_requested', 'tool.call_failed', 'tool.call_requested',
  ]);
  assert.deepEqual(drafts.map((d) => d.corr), [tcl(1), tcl(2), tcl(2), tcl(3), tcl(3), tcl(4)]);
  const first = dataOf(drafts[0]);
  assert.equal(first['batchIndex'], 0);
  assert.equal(first['batchSize'], 4);
  assert.equal(first['providerId'], 'fs');
  assert.equal(first['providerTrust'], 'builtin');
  const text = canonicalJson({ text: 'a' });
  assert.ok(text.ok);
  assert.equal(first['argsHash'], sha256Hex(utf8Bytes(text.value)));
  assert.deepEqual(dataOf(drafts[0])['facts'], { tool: 'fs_read', category: 'fs_read', layer: 'fs', readOnly: true, summary: 'fs_read：a' });
  const unknown = dataOf(drafts[1]);
  assert.equal(unknown['category'], 'unknown');
  assert.deepEqual(unknown['facts'], {});
  assert.equal(unknown['providerId'], undefined);
  assert.deepEqual(dataOf(drafts[2])['error'], { kind: 'unknown_tool', message: '没有这个工具：no_such' });
  assert.equal(dataOf(drafts[2])['started'], false);
  assert.equal((dataOf(drafts[4])['error'] as { kind: string }).kind, 'invalid_args');
  assert.deepEqual(items.map((i) => i.kind), ['ok', 'failed', 'failed', 'ok']);
  // No, no, no, no, no, no.providerId, facts It's empty.A6 And the second round passed the cataloguing.
  await journal.append(drafts);
});

test('参数里有已保存的密钥：事件里是替换后的参数，紧跟 secret_in_args 失败和 secret.leak_blocked，任何地方都不出现原值', async () => {
  const { drafts, items, redactor, journal } = await register([{ toolCallId: tcl(1), name: 'fs_read', args: { text: '用 SEKRIT-abc 登录' } }]);
  assert.deepEqual(types(drafts), ['tool.call_requested', 'tool.call_failed', 'secret.leak_blocked']);
  assert.deepEqual(dataOf(drafts[0])['args'], { text: '用 [已隐去] 登录' });
  assert.equal(dataOf(drafts[0])['summary'], 'fs_read：用 [已隐去] 登录');
  assert.equal((dataOf(drafts[1])['error'] as { kind: string }).kind, 'secret_in_args');
  assert.deepEqual(dataOf(drafts[2]), {
    outlet: 'tool_args', kind: 'stored', slot: 'provider:deepseek', producer: 'runtime', eventType: 'tool.call_requested', count: 1, firstAt: 1_790_000_000_000,
  });
  assert.equal(items[0]?.kind, 'failed');
  assert.ok(!JSON.stringify(drafts).includes('SEKRIT'));
  assert.ok(redactor.outlets.every((o) => o === 'tool_args'));
  await journal.append(drafts);
});

test('工具有 declaredEffect 的，tool.call_requested 带上它算出的值；没有这个方法或算出 undefined 的不写这个字段', async () => {
  const tools = [
    fakeTool('web_click', { declaredEffect: (args) => (args.text === 'buy' ? 'purchase' : undefined) }),
    fakeTool('fs_read'),
  ];
  const { drafts, items, journal } = await register([
    { toolCallId: tcl(1), name: 'web_click', args: { text: 'buy' } },
    { toolCallId: tcl(2), name: 'web_click', args: { text: 'look' } },
    { toolCallId: tcl(3), name: 'fs_read', args: { text: 'a' } },
  ], tools);
  assert.equal(dataOf(drafts[0])['declaredEffect'], 'purchase');
  assert.ok(!('declaredEffect' in dataOf(drafts[1])));
  assert.ok(!('declaredEffect' in dataOf(drafts[2])));
  assert.equal(items[0]?.kind === 'ok' ? items[0].declaredEffect : null, 'purchase');
  await journal.append(drafts);
});

test('规范化后超过 16 KB 的参数存成大块内容，事件里放 BlobRef，哈希就是参数哈希', async () => {
  const big = 'x'.repeat(ARGS_INLINE_BYTES);
  const { drafts, journal } = await register([{ toolCallId: tcl(1), name: 'fs_read', args: { text: big } }]);
  const data = dataOf(drafts[0]);
  const ref = data['args'] as BlobRef;
  assert.equal(ref.hash, data['argsHash']);
  assert.equal(ref.mime, 'application/json');
  assert.deepEqual(drafts[0]?.blobs, [ref]);
  const opened = await journal.blobs.open(ref);
  assert.ok(!('purged' in opened));
  await journal.append(drafts);
});

test('回填按原顺序：结果包外部内容标记，被拒绝和没执行的用固定措辞，失败写明种类', () => {
  const parts = backfill([
    { toolCallId: tcl(1), tool: 'fs_read', providerId: 'fs', end: { kind: 'done', ok: true, content: [{ kind: 'text', text: '内容' }] } },
    { toolCallId: tcl(2), tool: 'fs_read', providerId: 'fs', end: { kind: 'failed', error: { kind: 'timeout', message: '超时' } } },
    { toolCallId: tcl(3), tool: 'fs_read', end: { kind: 'rejected', by: 'skipped' } },
    { toolCallId: tcl(4), tool: 'fs_read', end: { kind: 'rejected', by: 'user' } },
    { toolCallId: tcl(5), tool: 'fs_read', end: { kind: 'rejected', by: 'handover', handover: 'user_done' } },
    { toolCallId: tcl(6), tool: 'fs_read', end: { kind: 'rejected', by: 'paused' } },
    { toolCallId: tcl(7), tool: 'fs_read', end: { kind: 'rejected', by: 'takeover' } },
    { toolCallId: tcl(8), tool: 'fs_read', end: { kind: 'rejected', by: 'policy', agentText: '工作区外不能写' } },
    { toolCallId: tcl(9), tool: 'fs_read', end: { kind: 'rejected', by: 'interrupted' } },
  ]);
  const texts = parts.map((p) => (p[0]?.kind === 'text' ? p[0].text : ''));
  assert.deepEqual(texts, [
    '【工具结果开始：fs_read，来自 fs】\n内容\n【工具结果结束】', '出错（timeout）：超时', '没有执行：前一个调用没有成功', '用户拒绝了',
    '已交给用户本人完成：用户已完成', '因暂停未执行', '用户接管期间未执行', '工作区外不能写', '本机服务重启，未执行',
  ]);
});
