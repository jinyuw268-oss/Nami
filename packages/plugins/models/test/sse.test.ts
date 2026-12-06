import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { json, parseJson, type JsonValue } from '@product/protocol';
import { loadCapture } from '@product/testkit';
import { SseReader, type SseItem } from '../src/sse.js';

const CAPTURES = fileURLToPath(new URL('../../../../../fixtures/stream-captures/', import.meta.url));

function readAll(pieces: readonly (string | Uint8Array)[], options?: { maxEventBytes: number }): SseItem[] {
  const reader = new SseReader(options);
  const items: SseItem[] = [];
  for (const piece of pieces) {
    const result = reader.push(typeof piece === 'string' ? Buffer.from(piece) : piece);
    assert.equal(result.ok, true);
    if (result.ok) items.push(...result.items);
  }
  reader.end();
  return items;
}

// In the trap.data The branch is written differently (sse-framing I'm gonna put one on purpose.JSON Split into two rows, compared to the decomposition value (package).meta.json It's...checks).
function parsed(items: readonly SseItem[]): (SseItem | { kind: 'event'; event: string; value: JsonValue })[] {
  return items.map((item) => {
    if (item.kind !== 'event') return item;
    const value = parseJson(item.data, json());
    return { kind: 'event', event: item.event, value: value.ok ? value.value : item.data };   // Chat[ Chuckles ]DONE No, I'm not.JSON, by original
  });
}

async function captureItems(name: string, byteByByte = false): Promise<SseItem[]> {
  const capture = await loadCapture(CAPTURES, name);
  const pieces = capture.chunks.map((c) => c.bytes);
  return readAll(byteByByte ? pieces.flatMap((bytes) => [...bytes].map((b) => Uint8Array.of(b))) : pieces);
}

test('03 4.2 第 2 条：event 记事件名，data 多行用 \\n 连起来，空行派发；冒号后的一个空格去掉', () => {
  assert.deepEqual(readAll(['event: message_start\ndata: {"a":\ndata:1}\n\n', 'data:  two spaces\n\n']), [
    { kind: 'event', event: 'message_start', data: '{"a":\n1}' },
    { kind: 'event', event: '', data: ' two spaces' },
  ]);
});

test('03 4.2 第 2 条：以冒号开头的是注释，收到就交出；id、retry 和不认识的字段忽略；没有 data 的事件不派发', () => {
  assert.deepEqual(readAll([': keep-alive\n\nid: 7\nretry: 10\nfoo: bar\n\nevent: ping\n\nevent: x\ndata: y\n\n']), [
    { kind: 'comment', text: ' keep-alive' },
    { kind: 'event', event: 'x', data: 'y' },
  ]);
});

test('03 4.2 第 2 条：\\r\\n、单独的 \\r 都算一个换行，\\r\\n 拆在两块里也不算两个', () => {
  assert.deepEqual(readAll(['event: a\r', '\ndata: 1\r', '\n\r', '\ndata: 2\r\rdata: 3\n\n']), [
    { kind: 'event', event: 'a', data: '1' },
    { kind: 'event', event: '', data: '2' },
    { kind: 'event', event: '', data: '3' },
  ]);
});

test('03 4.2 第 1 条：多字节字符拆在两块里照样解对；流开头的 BOM 去掉', () => {
  const bytes = Buffer.from('\uFEFFdata: 你好👋\n\n');
  assert.deepEqual(readAll([bytes.subarray(0, 12), bytes.subarray(12, 15), bytes.subarray(15)]), [{ kind: 'event', event: '', data: '你好👋' }]);
});

test('03 4.2 第 3 条：单个事件超过上限判为协议错误，之后的 push 照样报错；没超的照常', () => {
  const reader = new SseReader({ maxEventBytes: 32 });
  const fine = reader.push(Buffer.from(`data: ${'a'.repeat(20)}\n\n`));
  assert.deepEqual(fine, { ok: true, items: [{ kind: 'event', event: '', data: 'a'.repeat(20) }] });
  const big = reader.push(Buffer.from(`data: ${'b'.repeat(20)}\ndata: ${'b'.repeat(20)}`));
  assert.deepEqual(big, { ok: false, reason: 'event_too_large' });
  assert.deepEqual(reader.push(Buffer.from('\n\n')), { ok: false, reason: 'event_too_large' });
  assert.deepEqual(new SseReader({ maxEventBytes: 32 }).push(Buffer.from('x'.repeat(40))), { ok: false, reason: 'event_too_large' });
});

test('默认上限是 8 MB（03 4.2 第 3 条）', () => {
  assert.equal(new SseReader().maxEventBytes, 8 * 1024 * 1024);
});

test('end：没以空行收尾的半截事件丢掉，并告诉调用方有没有丢', () => {
  const reader = new SseReader();
  assert.deepEqual(reader.push(Buffer.from('data: whole\n\ndata: half')), { ok: true, items: [{ kind: 'event', event: '', data: 'whole' }] });
  assert.deepEqual(reader.end(), { droppedPartial: true });
  const clean = new SseReader();
  clean.push(Buffer.from('data: whole\n\n'));
  assert.deepEqual(clean.end(), { droppedPartial: false });
});

test('两种写法的 sse-framing 夹具与同写法的 text 夹具读出的事件名与 data 的 JSON 值完全相同；逐字节喂 text 夹具结果不变', async () => {
  for (const wire of ['anthropic_messages', 'openai_chat']) {
    const text = await captureItems(`handwritten-${wire}-text`);
    assert.ok(text.length > 3, wire);
    assert.deepEqual(parsed(await captureItems(`handwritten-${wire}-sse-framing`)), parsed(text), wire);
    assert.deepEqual(await captureItems(`handwritten-${wire}-text`, true), text, wire);
  }
});

test('保活夹具：每条 : keep-alive 注释各交出一次', async () => {
  const items = await captureItems('handwritten-openai_chat-keepalive');
  assert.equal(items.filter((item) => item.kind === 'comment').length, 3);
});
