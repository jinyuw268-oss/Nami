import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { canonicalJson, type EventEnvelope } from '@product/protocol';
import { eventHash, verifyChain } from '../src/chain.js';
import { FactsFile } from '../src/sqlite/facts.js';
import { fromRow, toRow } from '../src/sqlite/row.js';
import { envelope, makeTempDir } from './support.js';

function sha256Hex(...parts: (Uint8Array | string)[]): string {
  const h = createHash('sha256');
  for (const part of parts) h.update(part);
  return h.digest('hex');
}

function canonical(value: unknown): string {
  const result = canonicalJson(value);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

/** A chain of envelopes.hash Fill it out.*/
function sealed(seqs: readonly number[], prev = ''): EventEnvelope[] {
  const out: EventEnvelope[] = [];
  let last = prev;
  for (const seq of seqs) {
    const hash = eventHash(last, envelope(seq));
    assert.ok(hash.ok);
    out.push(envelope(seq, { hash: hash.value }));
    last = hash.value;
  }
  return out;
}

test('[I-01] 规范化 JSON：键按 UTF-16 码元升序、不留空白、数组保持顺序', () => {
  assert.equal(canonical({ b: 1, a: [3, 'x', { d: null, c: true }] }), '{"a":[3,"x",{"c":true,"d":null}],"b":1}');
  // RFC 8785 Examples of sorting of section 3.2.3: proxy pair \ud83d Line up \ufb33 Before that.
  const keys = ['\u20ac', '\r', '\ufb33', '1', '\ud83d\ude00', '\u0080', '\u00f6'];
  const order = ['\r', '1', '\u0080', '\u00f6', '\u20ac', '\ud83d\ude00', '\ufb33'];
  const expected = `{${order.map((k) => `${JSON.stringify(k)}:0`).join(',')}}`;
  assert.equal(canonical(Object.fromEntries(keys.map((k) => [k, 0]))), expected);
});

test('[I-01] 规范化 JSON：数字取最短往返写法，-0 写成 0，字符串转义同 JSON.stringify', () => {
  assert.equal(canonical([1e21, 0.1, -0, 1.5e-7, 100, 'é\n"']), '[1e+21,0.1,0,1.5e-7,100,"é\\n\\""]');
});

test('[I-01] 规范化 JSON：NaN、Infinity、undefined、非普通对象作为问题返回，带路径', () => {
  assert.deepEqual(canonicalJson({ a: [1, Number.NaN] }), { ok: false, issues: [{ path: 'a[1]', message: '不是有限数' }] });
  assert.equal(canonicalJson({ a: Number.POSITIVE_INFINITY }).ok, false);
  assert.equal(canonicalJson({ a: undefined }).ok, false);
  assert.equal(canonicalJson([undefined]).ok, false);
  assert.equal(canonicalJson({ a: new Map() }).ok, false);
  assert.equal(canonicalJson({ a: 1n }).ok, false);
});

test('[I-01] 第一条：hash = sha256(去掉 hash 的信封的规范化 JSON)', () => {
  const first = envelope(1);
  const { hash: _ignored, ...body } = first;
  const expected = sha256Hex(Buffer.from(canonical(body), 'utf8'));
  assert.deepEqual(eventHash('', first), { ok: true, value: expected });
  assert.match(expected, /^[0-9a-f]{64}$/);
});

test('[I-01] 之后每条：上一条 hash 的 32 个原始字节直接接本条规范化 JSON，不是十六进制文本', () => {
  const [first] = sealed([1]);
  assert.ok(first);
  const second = envelope(2, { cause: 1 });
  const { hash: _ignored, ...body } = second;
  const text = Buffer.from(canonical(body), 'utf8');
  const byBytes = sha256Hex(Buffer.from(first.hash, 'hex'), text);
  const byHexText = sha256Hex(Buffer.from(first.hash, 'utf8'), text);
  assert.deepEqual(eventHash(first.hash, second), { ok: true, value: byBytes });
  assert.notEqual(byBytes, byHexText);
});

test('[I-01] 本条的 hash 字段不参与计算；其余字段（含 seq、source）都参与', () => {
  const base = eventHash('', envelope(1));
  assert.deepEqual(eventHash('', envelope(1, { hash: 'f'.repeat(64) })), base);
  assert.notDeepEqual(eventHash('', envelope(1, { source: { plugin: 'builtin.orchestrator', version: '0.1.1' } })), base);
  assert.notDeepEqual(eventHash('', envelope(1, { ts: 1001 })), base);
});

test('[I-01] 上一条 hash 不是 64 位小写十六进制，当作链断开', () => {
  assert.equal(eventHash('ABC', envelope(2)).ok, false);
  assert.equal(eventHash('F'.repeat(64), envelope(2)).ok, false);
});

test('[I-01] verifyChain：好链通过并给出末尾；从分段的上一条末尾接着核对', () => {
  const events = sealed([1, 2, 3]);
  assert.deepEqual(verifyChain(events, { seq: 0, hash: '' }), { ok: true, tail: { seq: 3, hash: events[2]?.hash } });
  const last = events[2];
  assert.ok(last);
  const next = sealed([4, 5], last.hash);
  assert.deepEqual(verifyChain(next, { seq: 3, hash: last.hash }), { ok: true, tail: { seq: 5, hash: next[1]?.hash } });
});

test('[I-01] 写进事实文件再读回来还原成信封，链照样核对通过', () => {
  const events = sealed([1, 2, 3]);
  const facts = FactsFile.create(path.join(makeTempDir('chain'), 'facts.db'), { firstSeq: 1 });
  assert.deepEqual(facts.insert(events.map(toRow)), { ok: true });
  const back = facts.read({ afterSeq: 0, limit: 10 }).map(fromRow).flatMap((r) => (r.ok ? [r.value] : []));
  assert.deepEqual(verifyChain(back, { seq: 0, hash: '' }), { ok: true, tail: facts.tail() });
  facts.close();
});

test('[I-01] verifyChain：改了一条的数据、删了中间一条、跳号，都报出第一处的序号', () => {
  const events = sealed([1, 2, 3, 4]);
  const edited = events.map((e) => (e.seq === 3 ? { ...e, data: { title: '改过' } } : e));
  assert.deepEqual(verifyChain(edited, { seq: 0, hash: '' }), { ok: false, seq: 3, reason: 'hash 对不上' });
  const dropped = events.filter((e) => e.seq !== 2);
  assert.deepEqual(verifyChain(dropped, { seq: 0, hash: '' }), { ok: false, seq: 3, reason: '序号不连续：应为 2' });
  const wrongStart = verifyChain(events, { seq: 0, hash: 'a'.repeat(64) });
  assert.deepEqual(wrongStart, { ok: false, seq: 1, reason: 'hash 对不上' });
});
