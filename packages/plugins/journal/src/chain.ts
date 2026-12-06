// Hash chain (01 § 6.3 "Hash chain algorithm"): hash = sha256 (Purple Article)hash 32 original bytes of the article JSON It's...UTF-8 bytes)
// This is the one that's gonna get rid of it.hash The whole envelope of the key; the first "Premix" is an empty string of zero bytes.JSON Use protocol♪ The one that's ♪RFC 8785).
// Only the original bytes of the fact sheets are stored here, and the entry and exit are 64-bit lowercase hexadecimals.
import { createHash } from 'node:crypto';
import { canonicalJson, type Checked, type EventEnvelope, type Seq } from '@product/protocol';

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** This is the article.hash.prevHash It's the hexadecimal of the previous article.hash"The first one to 'em."*/
export function eventHash(prevHash: string, event: EventEnvelope): Checked<string> {
  if (prevHash !== '' && !SHA256_HEX.test(prevHash)) {
    return { ok: false, issues: [{ path: 'prevHash', message: '上一条 hash 不是 64 位小写十六进制，按链断开处理' }] };
  }
  const body = Object.fromEntries(Object.entries(event).filter(([key]) => key !== 'hash'));
  const text = canonicalJson(body);
  if (!text.ok) return text;
  const digest = createHash('sha256').update(Buffer.from(prevHash, 'hex')).update(text.value, 'utf8').digest('hex');
  return { ok: true, value: digest };
}

export type ChainCheck = { ok: true; tail: { seq: Seq; hash: string } } | { ok: false; seq: Seq; reason: string };

/** From start (Serial number of the preceding article)hash;the whole record begins with {)seq: 0, hash:"') Check the serial numbers from one to the next hash The first part of the paper is off.*/
export function verifyChain(events: Iterable<EventEnvelope>, start: { seq: Seq; hash: string }): ChainCheck {
  let tail = start;
  for (const event of events) {
    if (event.seq !== tail.seq + 1) return { ok: false, seq: event.seq, reason: `序号不连续：应为 ${tail.seq + 1}` };
    const expected = eventHash(tail.hash, event);
    if (!expected.ok) return { ok: false, seq: event.seq, reason: expected.issues.map((issue) => issue.message).join('；') };
    if (expected.value !== event.hash) return { ok: false, seq: event.seq, reason: 'hash 对不上' };
    tail = { seq: event.seq, hash: event.hash };
  }
  return { ok: true, tail };
}
