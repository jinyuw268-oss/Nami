import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SseParser, type SseEvent } from '../src/index.js';

const utf8 = new TextEncoder();

function parseAll(text: string, cuts: readonly number[] = []): SseEvent[] {
  const bytes = utf8.encode(text);
  const parser = new SseParser();
  const out: SseEvent[] = [];
  let start = 0;
  for (const cut of [...cuts, bytes.length]) {
    out.push(...parser.push(bytes.subarray(start, cut)));
    start = cut;
  }
  return out;
}

const STREAM = 'retry: 2000\n\n: 预热注释\nevent: hello\ndata: {"kind":"hello","名字":"中文😀"}\n\nid: 7\nevent: event\ndata: {"seq":7}\n\n';
const EXPECTED: SseEvent[] = [
  { event: 'hello', id: undefined, data: '{"kind":"hello","名字":"中文😀"}' },
  { event: 'event', id: '7', data: '{"seq":7}' },
];

test('[CR-03] SSE 解析：08 第 8.2 节的写法，retry 与注释行不出事件，只交出带 data 的', () => {
  assert.deepEqual(parseAll(STREAM), EXPECTED);
});

test('在任意一个字节处切开（含多字节字符的中间）结果都相同', () => {
  const length = utf8.encode(STREAM).length;
  for (let cut = 0; cut <= length; cut += 1) assert.deepEqual(parseAll(STREAM, [cut]), EXPECTED, `切在第 ${cut} 字节`);
  assert.deepEqual(parseAll(STREAM, Array.from({ length }, (_, i) => i)), EXPECTED, '逐字节送入');
});

test('认 \\r\\n；多行 data 用 \\n 拼接；冒号后的一个空格去掉、没有空格也认', () => {
  assert.deepEqual(parseAll('data: one\r\ndata:two\r\ndata:  three\r\n\r\n'), [{ event: undefined, id: undefined, data: 'one\ntwo\n three' }]);
});

test('不认识的字段忽略；没有 data 的块不出事件；没等到空行的事件先不交出', () => {
  const parser = new SseParser();
  assert.deepEqual(parser.push(utf8.encode('foo: bar\nevent: x\n\n')), []);
  assert.deepEqual(parser.push(utf8.encode('data: 1\n')), []);
  assert.deepEqual(parser.push(utf8.encode('\n')), [{ event: undefined, id: undefined, data: '1' }]);
  assert.deepEqual(parseAll('data\n\n'), [{ event: undefined, id: undefined, data: '' }]);
});
