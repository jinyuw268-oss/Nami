import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEAD_BYTES, OutputWindow, TAIL_BYTES, headAndTail, parseEnvProbe } from '../src/output.js';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (data: Uint8Array): string => new TextDecoder().decode(data);

// Section 3.4: cmd_run The output in the result is the head four.KB Add 12 KB Press UTF-8 Decoding, invalid bytes replacement.
test('[06-3.4] headAndTail：不超过 16 KB 原样给出，没有截断', () => {
  const result = headAndTail(bytes('hello'));
  assert.deepEqual(result, { head: 'hello', tail: '', omittedBytes: 0, truncated: false });
  const edge = headAndTail(new Uint8Array(HEAD_BYTES + TAIL_BYTES).fill(97));
  assert.equal(edge.truncated, false);
  assert.equal(edge.head.length, HEAD_BYTES + TAIL_BYTES);
});

test('[06-3.4] headAndTail：超过就取头 4096 字节、尾 12288 字节，中间的字节数记在 omittedBytes', () => {
  const data = new Uint8Array(HEAD_BYTES + TAIL_BYTES + 1000);
  data.fill(97, 0, HEAD_BYTES); data.fill(98, HEAD_BYTES, HEAD_BYTES + 1000); data.fill(99, HEAD_BYTES + 1000);
  const result = headAndTail(data);
  assert.equal(result.truncated, true);
  assert.equal(result.head, 'a'.repeat(HEAD_BYTES));
  assert.equal(result.tail, 'c'.repeat(TAIL_BYTES));
  assert.equal(result.omittedBytes, 1000);
});

test('[06-3.4] headAndTail：切口落在汉字中间时退到字边界，不留半个字；被退掉的字节也算进 omittedBytes', () => {
  const data = bytes('字'.repeat(6000));
  const result = headAndTail(data);
  assert.equal(result.truncated, true);
  assert.equal(result.head.includes('\ufffd'), false);
  assert.equal(result.tail.includes('\ufffd'), false);
  assert.equal(bytes(result.head).length + bytes(result.tail).length + result.omittedBytes, data.length);
  assert.equal(result.head, '字'.repeat(Math.floor(HEAD_BYTES / 3)));
  assert.equal(result.tail, '字'.repeat(Math.floor(TAIL_BYTES / 3)));
});

test('[06-3.4] headAndTail：无效字节替换成 U+FFFD，不抛错', () => {
  const result = headAndTail(Uint8Array.from([0x61, 0xff, 0xfe, 0x62]));
  assert.equal(result.head, 'a\ufffd\ufffdb');
});

test('[06-3.4] OutputWindow：按字节偏移读；sinceOffset 之后的新内容，nextOffset 接着用', () => {
  const window = new OutputWindow(1024);
  window.append(bytes('abc'));
  const first = window.read(0);
  assert.equal(text(first.bytes), 'abc');
  assert.deepEqual([first.startOffset, first.nextOffset, first.missedBytes], [0, 3, 0]);
  window.append(bytes('def'));
  const second = window.read(first.nextOffset);
  assert.equal(text(second.bytes), 'def');
  assert.deepEqual([second.startOffset, second.nextOffset, second.missedBytes], [3, 6, 0]);
  const none = window.read(second.nextOffset);
  assert.equal(none.bytes.length, 0);
  assert.equal(none.nextOffset, 6);
  assert.equal(window.totalBytes, 6);
});

test('[06-3.4] OutputWindow：只留最后 maxBytes 个字节，更早的读不到，missedBytes 说明丢了多少', () => {
  const window = new OutputWindow(10);
  window.append(bytes('0123456789'));
  window.append(bytes('ABCDE'));
  assert.equal(window.totalBytes, 15);
  const all = window.read(0);
  assert.equal(text(all.bytes), '56789ABCDE');
  assert.deepEqual([all.startOffset, all.nextOffset, all.missedBytes], [5, 15, 5]);
  const partial = window.read(12);
  assert.equal(text(partial.bytes), 'CDE');
  assert.equal(partial.missedBytes, 0);
});

test('[06-3.4] OutputWindow：一次写入比窗口还大，只留尾部；超出范围的偏移读成空', () => {
  const window = new OutputWindow(4);
  window.append(bytes('abcdefgh'));
  assert.equal(text(window.read(0).bytes), 'efgh');
  assert.equal(window.read(0).missedBytes, 4);
  const future = window.read(100);
  assert.equal(future.bytes.length, 0);
  assert.equal(future.nextOffset, 8);
});

test('[06-3.4] OutputWindow：窗口大小要正整数', () => {
  assert.throws(() => new OutputWindow(0), RangeError);
  assert.throws(() => new OutputWindow(1.5), RangeError);
});

// Section 3.4 "Environmental variables: whole inheritance": detection orders (platform list)shell.envProbeArgs, macOS Yes.env The output of the NUL Separate "name = value".
// The white list is gone, the whole copy is left; the variable with the change in the value is not broken.
test('[06-3.4] parseEnvProbe：按 NUL 拆成“名=值”，整份都留，值里的换行原样保留', () => {
  const out = parseEnvProbe('PATH=/a/b:/c\0MULTI=line1\nline2\nX=1\0LANG=zh_CN.UTF-8\0');
  assert.deepEqual([...out], [['PATH', '/a/b:/c'], ['MULTI', 'line1\nline2\nX=1'], ['LANG', 'zh_CN.UTF-8']]);
});

test('[06-3.4] parseEnvProbe：值里可以有等号、可以为空；没有等号的项、名字为空的项忽略；后出现的覆盖先出现的；空输入给空表', () => {
  const out = parseEnvProbe('A=x=y\0B=\0noequals\0=novalue\0A=last\0');
  assert.deepEqual([...out], [['A', 'last'], ['B', '']]);
  assert.equal(parseEnvProbe('').size, 0);
  assert.equal(parseEnvProbe('\0\0').size, 0);
});

test('[06-3.4] parseEnvProbe：最后一项没有结尾的 NUL（输出被截断）照样收；按行写的旧格式不会被当成多个变量', () => {
  assert.deepEqual([...parseEnvProbe('A=1\0B=2')], [['A', '1'], ['B', '2']]);
  assert.deepEqual([...parseEnvProbe('A=1\nB=2\n')], [['A', '1\nB=2\n']]);
});

// 06 Section 3.4 "Resource Process": cmd_output. The bytes can be replaced by the bytes when decoded.
test('[06-3.4] OutputWindow.readText：下次读的起点不落在半个字上——末尾不完整的字留到下次，nextOffset 退到字的开头', () => {
  const window = new OutputWindow(1024);
  const data = bytes('a字');
  window.append(data.subarray(0, 3));
  const first = window.readText(0, { final: false });
  assert.equal(first.text, 'a');
  assert.deepEqual([first.startOffset, first.nextOffset], [0, 1]);
  window.append(data.subarray(3));
  const second = window.readText(first.nextOffset, { final: false });
  assert.equal(second.text, '字');
  assert.equal(second.nextOffset, 4);
});

test('[06-3.4] OutputWindow.readText：进程已退出（final）时末尾残缺的字节也解码，无效字节替换成 U+FFFD，nextOffset 到末尾', () => {
  const window = new OutputWindow(1024);
  window.append(bytes('a字').subarray(0, 3));
  const done = window.readText(0, { final: true });
  assert.equal(done.text, 'a\ufffd');
  assert.equal(done.nextOffset, 3);
});

test('[06-3.4] OutputWindow.readText：调用方给的起点落在字中间（或窗口丢了前面的字节）：开头的残缺字节每个替换成 U+FFFD', () => {
  const window = new OutputWindow(1024);
  window.append(bytes('字b'));
  const mid = window.readText(1, { final: true });
  assert.equal(mid.text, '\ufffd\ufffdb');
  assert.equal(mid.startOffset, 1);
  const small = new OutputWindow(4);
  small.append(bytes('字字'));
  const cut = small.readText(0, { final: true });
  assert.deepEqual([cut.startOffset, cut.missedBytes], [2, 2]);
  assert.equal(cut.text, '\ufffd字');
});

test('[06-3.4] OutputWindow.readText：末尾是无效字节（不是残缺的字）不扣留；四字节的字残缺一、二、三字节都扣留', () => {
  const window = new OutputWindow(1024);
  window.append(Uint8Array.from([0x61, 0xff]));
  assert.deepEqual([window.readText(0, { final: false }).text, window.readText(0, { final: false }).nextOffset], ['a\ufffd', 2]);
  const emoji = bytes('😀');
  for (const kept of [1, 2, 3]) {
    const w = new OutputWindow(1024);
    w.append(emoji.subarray(0, kept));
    const r = w.readText(0, { final: false });
    assert.deepEqual([r.text, r.nextOffset], ['', 0], `${kept}`);
  }
  const whole = new OutputWindow(1024);
  whole.append(emoji);
  assert.equal(whole.readText(0, { final: false }).text, '😀');
});
