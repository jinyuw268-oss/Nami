import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LineSplitter, MAX_LINE_CHARS } from '../../src/channel/lines.js';

const texts = (items: ReturnType<LineSplitter['push']>): (string | null)[] => items.map((item) => (item.kind === 'line' ? item.text : null));

test('[08 第 9.2 节] 一块里有几行就切几行，行尾的换行不算内容', () => {
  const splitter = new LineSplitter();
  assert.deepEqual(texts(splitter.push('{"a":1}\n{"b":2}\n')), ['{"a":1}', '{"b":2}']);
});

test('[08 第 9.2 节] 一行可以在任意位置断成几块：攒到换行才交出', () => {
  const splitter = new LineSplitter();
  assert.deepEqual(texts(splitter.push('{"type":"st')), []);
  assert.deepEqual(texts(splitter.push('op"}')), []);
  assert.deepEqual(texts(splitter.push('\n{"x"')), ['{"type":"stop"}']);
  assert.deepEqual(texts(splitter.push(':1}\n')), ['{"x":1}']);
});

test('[08 第 9.2 节] 空行跳过；行尾的 \\r 去掉', () => {
  const splitter = new LineSplitter();
  assert.deepEqual(texts(splitter.push('\n\r\nlogin\r\n\n')), ['login']);
});

test('[08 第 9.2 节] 输入结束时，没有换行收尾的最后一段算一行；没有就什么也不给', () => {
  const tail = new LineSplitter();
  tail.push('stop');
  assert.deepEqual(texts(tail.end()), ['stop']);
  const clean = new LineSplitter();
  clean.push('stop\n');
  assert.deepEqual(clean.end(), []);
});

test('[CR-06] 一行超过上限：报一次 too_long，丢到下一个换行，之后的行照常', () => {
  const splitter = new LineSplitter(10);
  assert.deepEqual(splitter.push('0123456789A'), [{ kind: 'too_long' }]);
  assert.deepEqual(splitter.push('still the same line'), []);
  assert.deepEqual(texts(splitter.push('tail\nok\n')), ['ok']);
});

test('[CR-06] 一块里就带着超长的整行：同样报 too_long，前后的行不受影响', () => {
  const splitter = new LineSplitter(5);
  assert.deepEqual(texts(splitter.push('ab\n0123456789\ncd\n')), ['ab', null, 'cd']);
});

test('[CR-06] 上限在边界上：恰好等于上限的行算合格', () => {
  const splitter = new LineSplitter(5);
  assert.deepEqual(texts(splitter.push('12345\n')), ['12345']);
  assert.deepEqual(texts(splitter.push('123456\n')), [null]);
});

test('[CR-06] 上限要是正整数；默认上限 1 MiB', () => {
  assert.equal(MAX_LINE_CHARS, 1_048_576);
  assert.throws(() => new LineSplitter(0), RangeError);
  assert.throws(() => new LineSplitter(1.5), RangeError);
});
