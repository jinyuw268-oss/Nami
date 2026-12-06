// I-22 输出片段完整（01 第 10 节；11 第 6.2、6.3 节）：一次模型调用的全部 model.output_delta 按部件（part）拼起来，
// 与 model.call_finished 记录的完整回复里对应的部件一致。分两层核：
// ① 只看事件：同一部件的片段按 offset 首尾相接（offset 是该部件此前已收到的字符数，UTF-16 码元；缺一段或多一段，下一段的 offset 就对不上），
//    部件的通道不变，call_finished 之后不再有片段，text 通道的字符数合计等于 call_finished.textLength；
// ② 读得到完整回复（call_finished.response，数据目录或导出目录的 blobs/sha256/ab/cd/<摘要>）时，逐部件核内容。读不到就只做 ①，不报。
// 每个部件只报最先断开的那一处（后面的偏移都跟着错，再报是噪声）；断开过的调用不再核总长和内容。
// 开头在范围外的调用（部分导出没有 call_started）整个不查。01 没写的几处暂定，见各处注释，回复里另列。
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
  /** 暂定：片段的文字被截断（truncated，全文在 fullRef 里）时这一部件的真实长度不知道，不再核它的偏移、总长和内容。 */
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

/** 完整回复里一个部件的文字；工具调用参数是解析过的对象时，空对象算空。 */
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

/** 部件按部件号排，与完整回复里非空的部件按顺序一一对上（models/parts.ts 的 build 按部件号排，没放出文字的部件也有一项，所以空项跳过）。 */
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
  if (!checked.ok) return;   // 数据不合格式是 I-02 的事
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
  if (!Array.isArray(content)) return;   // 读不到或不是 models/call.ts 写的格式：只核了序号和长度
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
      if (call === undefined) continue;   // 部分导出里开头在范围外的调用
      if (event.type === 'model.output_delta') onDelta(event, call, violations);
      else onFinished(event, call, record, violations);
    }
    return { checked: [...calls.values()].filter((call) => call.counted).length, violations };
  },
};
