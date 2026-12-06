// 哈希链（01 第 6.3 节“哈希链的算法”）：hash = sha256(上一条 hash 的 32 个原始字节 ‖ 本条规范化 JSON 的 UTF-8 字节)。
// 本条指去掉 hash 键的整个信封；第一条的“上一条”是零字节的空串。规范化 JSON 用 protocol 的那一份（RFC 8785）。
// 只有事实表的列存原始字节，这里进出都是 64 位小写十六进制。
import { createHash } from 'node:crypto';
import { canonicalJson, type Checked, type EventEnvelope, type Seq } from '@product/protocol';

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** 本条的 hash。prevHash 是上一条的十六进制 hash，第一条给 ''。 */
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

/** 从 start（上一条的序号和 hash；整份记录的开头是 { seq: 0, hash: '' }）起逐条核对序号连续和 hash，报第一处断开。 */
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
