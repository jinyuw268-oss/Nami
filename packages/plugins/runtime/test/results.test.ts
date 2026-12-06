import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ToolExecContext } from '@product/contracts';
import type { AssignmentId, BlobRef, ToolCallId } from '@product/protocol';
import { MemoryBlobs } from '@product/testkit';
import { fitBatch, fitToolResult, parseResultRef, readResultTool, sliceResult } from '../src/index.js';

const KB = 1024;
const ID: ToolCallId = 'tcl_01JD0000000000000000000000';
const bytes = (s: string): number => new TextEncoder().encode(s).length;

test('04 4.4：不超过 16 KB 原样放进上下文', () => {
  const text = 'x'.repeat(16 * KB);
  assert.equal(fitToolResult(text, ID), text);
});

test('04 4.4：超过 16 KB 放开头 6 KB、省略几 KB、结尾 2 KB，最后一行指向 res:<toolCallId>', () => {
  const text = `${'a'.repeat(10 * KB)}${'b'.repeat(10 * KB)}`;
  const lines = fitToolResult(text, ID).split('\n');
  assert.equal(lines[0], 'a'.repeat(6 * KB));
  assert.equal(lines[1], '（省略 12 KB）');
  assert.equal(lines[2], 'b'.repeat(2 * KB));
  assert.equal(lines[3], `完整结果见 \`res:${ID}\`，可用 \`read_result\` 分段读取`);
});

test('04 4.4：截取按 UTF-8 字符边界，不切开多字节字符', () => {
  const out = fitToolResult('汉'.repeat(7000), ID);
  assert.ok(!out.includes('\uFFFD'));
  const [head, , tail] = out.split('\n');
  assert.equal(head, '汉'.repeat(2048));
  assert.equal(tail, '汉'.repeat(682));
});

test('04 4.4：同一批合计超过 32 KB 时按比例再压缩每一个，每个至少保留 2 KB', () => {
  const small = 'm'.repeat(2 * KB);
  const fits = fitBatch([
    { toolCallId: 'tcl_a', text: 'x'.repeat(40 * KB) },
    { toolCallId: 'tcl_b', text: 'y'.repeat(16 * KB) },
    { toolCallId: 'tcl_c', text: small },
    { toolCallId: 'tcl_d', text: 'z'.repeat(15 * KB) },
  ]);
  const [a, b, c, d] = fits;
  assert.ok(a !== undefined && b !== undefined && c !== undefined && d !== undefined);
  assert.ok(fits.reduce((sum, f) => sum + bytes(f), 0) <= 33 * KB);
  assert.match(b, /`res:tcl_b`/);
  assert.match(d, /`res:tcl_d`/);
  assert.equal(c, small);
  assert.ok(bytes(a) >= 2 * KB);
  const unchanged = fitBatch([{ toolCallId: 'tcl_a', text: 'x'.repeat(10 * KB) }, { toolCallId: 'tcl_b', text: 'y' }]);
  assert.deepEqual(unchanged, ['x'.repeat(10 * KB), 'y']);
});

test('04 4.4：read_result 每次最多 16 KB，起止都落在字符边界，告诉模型从哪里接着读', () => {
  const data = new TextEncoder().encode(`ab${'汉'.repeat(10)}`);
  assert.deepEqual(sliceResult(data, { offset: 3, length: 4 }), { text: '汉', start: 2, end: 5, total: 32, done: false });
  assert.deepEqual(sliceResult(data, { offset: 0, length: 100 * KB }), { text: `ab${'汉'.repeat(10)}`, start: 0, end: 32, total: 32, done: true });
  const big = new Uint8Array(40 * KB).fill(0x61);
  assert.equal(sliceResult(big, {}).end, 16 * KB);
  assert.deepEqual(sliceResult(data, { offset: 99 }), { text: '', start: 32, end: 32, total: 32, done: true });
  assert.deepEqual(sliceResult(data, { offset: 2, length: 1 }), { text: '汉', start: 2, end: 5, total: 32, done: false });
});

test('04 4.4：res: 引用只认工具调用标识', () => {
  assert.equal(parseResultRef(`res:${ID}`), ID);
  assert.equal(parseResultRef(ID), null);
  assert.equal(parseResultRef('res:mdl_01JD0000000000000000000000'), null);
  assert.equal(parseResultRef('res:tcl_'), null);
});

function ctx(blobs: MemoryBlobs): ToolExecContext {
  return {
    agentId: 'agt_01', assignmentId: 'asg_01', toolCallId: 'tcl_self', rootTaskId: 'tsk_01', layers: [], workspace: '/w',
    signal: new AbortController().signal, emitOutput: () => undefined, blobs,
  };
}

test('04 6.2：read_result 工具是只读的内部工具，按引用取回完整结果分段返回', async () => {
  const blobs = new MemoryBlobs();
  const full = `${'甲'.repeat(6000)}尾`;
  const stored = await blobs.put(new TextEncoder().encode(full), 'text/plain');
  const lookups: string[] = [];
  const tool = readResultTool({
    resultOf: async (toolCallId): Promise<{ assignmentId: AssignmentId; result: BlobRef } | null> => {
      lookups.push(toolCallId);
      return toolCallId === ID ? { assignmentId: 'asg_01', result: stored } : null;
    },
  });
  assert.equal(tool.name, 'read_result');
  assert.equal(tool.category, 'internal');
  assert.equal(tool.readOnly, true);
  assert.equal(tool.interrupt, 'finish');
  assert.equal(tool.timeoutMs, 10_000);
  const args = tool.validate({ ref: `res:${ID}`, offset: 16_383 });
  assert.ok(!('error' in args));
  assert.equal(tool.summarize(args), `读取完整结果：res:${ID}，从第 16383 字节起`);
  assert.deepEqual(tool.facts(args, { agentId: 'agt_01', rootTaskId: 'tsk_01', workspace: '/w' }), {
    tool: 'read_result', category: 'internal', readOnly: true, summary: `读取完整结果：res:${ID}，从第 16383 字节起`,
  });
  const out = await tool.execute(args, ctx(blobs));
  assert.equal(out.ok, true);
  assert.equal(out.effectsComplete, true);
  const part = out.content[0];
  assert.ok(part !== undefined && part.kind === 'text');
  assert.match(part.text, /^res:tcl_01JD0000000000000000000000 第 16383 至 18003 字节，共 18003 字节（已读完）\n甲+尾$/);
  assert.deepEqual(lookups, [ID]);
});

test('04 4.4：read_result 只能读本委派的结果；别的委派的和没有的一样，一律 result_not_found', async () => {
  const blobs = new MemoryBlobs();
  const stored = await blobs.put(new TextEncoder().encode('别人的结果'), 'text/plain');
  const tool = readResultTool({ resultOf: async () => ({ assignmentId: 'asg_02', result: stored }) });
  const args = tool.validate({ ref: `res:${ID}` });
  assert.ok(!('error' in args));
  const out = await tool.execute(args, ctx(blobs));
  const none = await readResultTool({ resultOf: async () => null }).execute(args, ctx(blobs));
  assert.deepEqual(out, none);
  assert.equal(out.error?.kind, 'result_not_found');
});

test('04 6.2：read_result 参数不对时 validate 报错；引用找不到、内容已被清理时返回错误，不抛出', async () => {
  const blobs = new MemoryBlobs();
  const tool = readResultTool({ resultOf: async () => ({ assignmentId: 'asg_01', result: { hash: 'f'.repeat(64), size: 1, mime: 'text/plain' } }) });
  const ref = `res:${ID}`;
  for (const bad of [null, {}, { ref: 1 }, { ref: ID }, { ref, offset: -1 }, { ref, length: 0 }, { ref, offset: 1.5 }]) {
    assert.ok('error' in tool.validate(bad), JSON.stringify(bad));
  }
  const purged = tool.validate({ ref: `res:${ID}` });
  assert.ok(!('error' in purged));
  const gone = await tool.execute(purged, ctx(blobs));
  assert.equal(gone.ok, false);
  assert.equal(gone.error?.kind, 'result_purged');
  const missing = readResultTool({ resultOf: async () => null });
  assert.equal((await missing.execute(purged, ctx(blobs))).error?.kind, 'result_not_found');
});
