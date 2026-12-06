// I-22 Output segment complete (01 § 10; 11 § 6.2, 6.3): All called by a single model model.output_delta By Widget (part The #Girl #Feb14
// and model.call_finished The corresponding components in the complete response recorded are identical.
// 1 Only for event: a fraction of the same widget press offset First-end interface (in offset The number of characters the widget has received before, UTF-16 code elements; missing one or more paragraph, next offset I can't get it right.
//    The channel of the component remains unchanged, call_finished The blogger says that the government is not going to be able to stop the protests.text The number of characters in the channel is equal to the number of characters in the channel call_finished.textLength;
// 2 Read full reply (in English)call_finished.response, a data directory or a export directory blobs/sha256/ab/cd/When you're not reading, you're not reporting.
// Each widget only reports the first part of the cut (the subsequent deviation is wrong, then the noise); the disconnected call is no longer nuclear in length and content.
// Call from outside the range (partly exported no)call_started No, not at all.01. A few tentatives, not written. See the notes, and the responses are separate.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isPlainObject, json, modelCallFinishedData, modelOutputDeltaData, parseJson, type BlobRef, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { VerifyRecord } from '../../record.js';
import type { Violation } from '../../verify-report.js';

type Channel = 'text' | 'reasoning' | 'tool_args';

interface PartState {
  channel: Channel; length: number; text: string;
  /** Provisional: Snippets are cut off (in English)truncated, in full fullRef The true length of this component is unknown, no longer being verified for deviation, total length and content.*/
  unknown: boolean;
  broken: boolean; lastSeq: number;
}

interface CallState {
  parts: Map<number, PartState>; finishedSeq: number | undefined;
  broken: boolean; counted: boolean;
}

function blobFile(root: string, hash: string): string {
  return path.join(root, 'blobs', 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
}

function readJsonBlob(record: VerifyRecord, ref: BlobRef): unknown {
  const file = blobFile(record.source.path, ref.hash);
  if (!fs.existsSync(file)) return undefined;
  const parsed = parseJson(fs.readFileSync(file, 'utf8'), json());
  return parsed.ok ? parsed.value : undefined;
}

const KIND: Record<string, Channel> = { text: 'text', reasoning: 'reasoning', tool_call: 'tool_args' };

/** Full reply to text of a widget; empty objects count empty when the tool calls parameters are deciphered objects.*/
function entryText(entry: Record<string, unknown>): string {
  if (entry['type'] === 'text') return typeof entry['text'] === 'string' ? entry['text'] : '';
  if (entry['type'] === 'reasoning') {
    const text = entry['text'] ?? entry['summary'];
    return typeof text === 'string' ? text : '';
  }
  const args = entry['args'];
  if (typeof args === 'string') return args;
  return isPlainObject(args) && Object.keys(args).length === 0 ? '' : JSON.stringify(args ?? null);
}

/** Parts lined up by the number of the component, and the non-empty parts in the complete response are sequentially top-to-peer (in each case, the unit is not empty)models/parts.ts It's...build There's one item in the spare, by the number of the parts, not the text, so the blanks skip.*/
function responseProblem(parts: ReadonlyMap<number, PartState>, content: readonly unknown[]): string | undefined {
  const entries = content.filter(isPlainObject);
  let cursor = 0;
  for (const [number, part] of [...parts].sort(([a], [b]) => a - b)) {
    if (part.unknown || part.length === 0) continue;
    while (entries[cursor] !== undefined && entryText(entries[cursor] ?? {}) === '') cursor += 1;
    const entry = entries[cursor];
    cursor += 1;
    if (entry === undefined) return `部件 ${number}（${part.channel}）在完整回复里没有对应的内容`;
    const kind = typeof entry['type'] === 'string' ? KIND[entry['type']] : undefined;
    if (kind !== part.channel) return `部件 ${number} 的通道是 ${part.channel}，完整回复里对应的是 ${String(entry['type'])}`;
    if (entry['redacted'] === true) continue;
    if (part.channel !== 'tool_args') {
      if (entryText(entry) !== part.text) return `部件 ${number}（${part.channel}）的片段拼起来 ${part.length} 个字符，与完整回复里的内容不一致`;
      continue;
    }
    const args = entry['args'];
    const same = typeof args === 'string' ? args === part.text : sameArgs(part.text, args);
    if (!same) return `部件 ${number}（tool_args）的片段拼起来与完整回复里的工具参数不一致`;
  }
  const rest = entries.slice(cursor).findIndex((entry) => entryText(entry) !== '');
  return rest < 0 ? undefined : '完整回复里多出了片段里没有的部件';
}

function sameArgs(text: string, args: unknown): boolean {
  if (text.trim() === '') return isDeepStrictEqual(args, {});
  const parsed = parseJson(text, json());
  return parsed.ok && isDeepStrictEqual(parsed.value, args);
}

function callIdOf(data: unknown): string | undefined {
  return isPlainObject(data) && typeof data['callId'] === 'string' ? data['callId'] : undefined;
}

function onDelta(event: EventEnvelope, call: CallState, violations: Violation[]): void {
  const checked = modelOutputDeltaData.check(event.data);
  if (!checked.ok) return;   // Data is not formatted I-02 About what?
  call.counted = true;
  const data = checked.value;
  if (call.finishedSeq !== undefined) {
    violations.push({ seq: event.seq, message: `第 ${call.finishedSeq} 条 call_finished 之后又来了这次调用的片段`, basis: [call.finishedSeq] });
    call.broken = true;
    return;
  }
  const part = call.parts.get(data.part) ?? { channel: data.channel, length: 0, text: '', unknown: false, broken: false, lastSeq: 0 };
  call.parts.set(data.part, part);
  const text = data.text.modelText;
  if (part.channel !== data.channel) {
    if (!part.broken) violations.push({ seq: event.seq, message: `部件 ${data.part} 前面是 ${part.channel}，这一段变成了 ${data.channel}`, basis: part.lastSeq > 0 ? [part.lastSeq] : [] });
    part.broken = true;
    call.broken = true;
    return;
  }
  if (!part.broken && !part.unknown && data.offset !== part.length) {
    const hint = data.offset > part.length ? '中间缺了片段' : '有片段重复或错位';
    violations.push({ seq: event.seq, message: `部件 ${data.part} 的片段偏移 ${data.offset}，前面已收到 ${part.length} 个字符：${hint}`, basis: part.lastSeq > 0 ? [part.lastSeq] : [] });
    part.broken = true;
    call.broken = true;
  }
  if (data.text.truncated === true) part.unknown = true;
  part.length += text.length;
  part.text += text;
  part.lastSeq = event.seq;
}

function onFinished(event: EventEnvelope, call: CallState, record: VerifyRecord, violations: Violation[]): void {
  const checked = modelCallFinishedData.check(event.data);
  if (!checked.ok) return;
  call.counted = true;
  call.finishedSeq = event.seq;
  if (call.broken) return;
  const parts = [...call.parts.values()];
  const basis = parts.map((part) => part.lastSeq).filter((seq) => seq > 0);
  if (!parts.some((part) => part.unknown)) {
    const total = parts.filter((part) => part.channel === 'text').reduce((sum, part) => sum + part.length, 0);
    if (total !== checked.value.textLength) {
      violations.push({ seq: event.seq, message: `text 部件的片段合计 ${total} 个字符，call_finished.textLength 是 ${checked.value.textLength}`, basis });
      call.broken = true;
      return;
    }
  }
  const response = readJsonBlob(record, checked.value.response);
  const message = isPlainObject(response) ? response['message'] : undefined;
  const content = isPlainObject(message) ? message['content'] : undefined;
  if (!Array.isArray(content)) return;   // Can't read or not.models/call.ts Format: Serial numbers and length only verified
  const problem = responseProblem(call.parts, content);
  if (problem !== undefined) violations.push({ seq: event.seq, message: `${problem}（对 call_finished.response）`, basis });
}

export const invariant: InvariantCheck = {
  id: 'I-22',
  check(record) {
    const violations: Violation[] = [];
    const calls = new Map<string, CallState>();
    for (const event of record.events) {
      if (event.type === 'model.call_started') {
        const callId = callIdOf(event.data);
        if (callId !== undefined) calls.set(callId, { parts: new Map(), finishedSeq: undefined, broken: false, counted: false });
        continue;
      }
      if (event.type !== 'model.output_delta' && event.type !== 'model.call_finished') continue;
      const callId = callIdOf(event.data);
      const call = callId === undefined ? undefined : calls.get(callId);
      if (call === undefined) continue;   // Partially export calls that begin outside the range
      if (event.type === 'model.output_delta') onDelta(event, call, violations);
      else onFinished(event, call, record, violations);
    }
    return { checked: [...calls.values()].filter((call) => call.counted).length, violations };
  },
};
