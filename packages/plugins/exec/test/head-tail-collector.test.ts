import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_BYTES, HeadTailCollector, TAIL_BYTES, headAndTail } from '../src/output.js';

// The word "one, two, three, four-bytes" is mixed, and the cut is in different places, checking each size for "screw and leave the end" and "one-time count" results.
function sample(length: number, seed: number): Uint8Array {
  const pieces = ['a', 'é', '字', '😀', '\n', 'xy'];
  const encoder = new TextEncoder();
  const out: number[] = [];
  let state = seed;
  while (out.length < length) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    for (const byte of encoder.encode(pieces[state % pieces.length] ?? 'a')) out.push(byte);
  }
  return Uint8Array.from(out.slice(0, length));
}

test('[06-3.4] HeadTailCollector：任意大小、任意分块，结果与对完整输出调用 headAndTail 一致（含刚好 16 KB 上下和切在字中间）', () => {
  const full = HEAD_BYTES + TAIL_BYTES;
  const sizes = [0, 1, 100, HEAD_BYTES - 1, HEAD_BYTES, HEAD_BYTES + 1, full - 1, full, full + 1, full + 2, full + 3, full + 500, 100_000, 1_048_577];
  for (const size of sizes) {
    for (const seed of [1, 7, 99]) {
      const data = sample(size, seed);
      const collector = new HeadTailCollector();
      let at = 0;
      let step = 1 + (seed * 37) % 997;
      while (at < data.length) {
        collector.append(data.subarray(at, at + step));
        at += step;
        step = 1 + (step * 31 + seed) % 5003;
      }
      assert.equal(collector.totalBytes, size);
      assert.deepEqual(collector.result(), headAndTail(data), `size=${size} seed=${seed}`);
    }
  }
});

test('[06-3.4] HeadTailCollector：没有输出给空串，不截断', () => {
  assert.deepEqual(new HeadTailCollector().result(), { head: '', tail: '', omittedBytes: 0, truncated: false });
});
