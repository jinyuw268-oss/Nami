// 一次尝试里收到的部件（03 第 5.3 节第 3、5、7 条）：每个部件的文字先过自己的 RedactStream，放出的部分进 250 毫秒的时间窗；
// 结束时拼成完整回复。交给 04 的工具参数用原文解析，写进事件和完整回复的是脱敏后的文字。
import type { ContentPart, ReasoningReplay, RedactStream, SecretRedactor } from '@product/contracts';
import { json, parseJson, type EpochMs, type JsonValue, type ModelOutputDeltaData, type ParsedToolCall, type StopReason } from '@product/protocol';

export const DELTA_WINDOW_MS = 250;
const MAX_TOOL_ARGS = 8 * 1024 * 1024;   // 03 第 4.6 节：单个工具参数 8 MB

type Channel = ModelOutputDeltaData['channel'];

interface Part {
  channel: Channel;
  stream: RedactStream;
  raw: string;          // 原文：只用来解析工具参数
  safe: string;         // 已放出的脱敏文字
  windowFrom: number;   // safe 里还没写进片段的起点
  firstAt?: EpochMs;
  lastAt?: EpochMs;
  form?: 'full' | 'summary';
  tool?: { name: string; providerCallId?: string; fullArgs?: string; done?: true };
  replay?: JsonValue;
  redacted?: boolean;
}

export class Parts {
  readonly #parts = new Map<number, Part>();
  readonly #redactor: SecretRedactor;
  windowOpenedAt: EpochMs | undefined;

  constructor(redactor: SecretRedactor) {
    this.#redactor = redactor;
  }

  #get(index: number, channel: Channel): Part {
    let part = this.#parts.get(index);
    if (part === undefined) {
      part = { channel, stream: this.#redactor.stream('journal'), raw: '', safe: '', windowFrom: 0 };
      this.#parts.set(index, part);
    }
    return part;
  }

  text(index: number, channel: Channel, text: string, now: EpochMs, form?: 'full' | 'summary'): void {
    const part = this.#get(index, channel);
    if (form !== undefined) part.form = form;
    part.raw += text;
    this.#release(part, part.stream.push(text), now);
  }

  toolStart(index: number, name: string, providerCallId: string | undefined): void {
    const part = this.#get(index, 'tool_args');
    part.tool = providerCallId === undefined ? { name } : { name, providerCallId };
  }

  toolDone(index: number, fullArgs: string | undefined): void {
    const part = this.#parts.get(index);
    if (part?.tool === undefined) return;
    part.tool.done = true;
    if (fullArgs !== undefined) part.tool.fullArgs = fullArgs;
  }

  reasoningDone(index: number, replay: JsonValue | undefined, redacted: boolean | undefined): void {
    const part = this.#get(index, 'reasoning');
    if (replay !== undefined) part.replay = replay;
    if (redacted !== undefined) part.redacted = redacted;
  }

  #release(part: Part, released: string, now: EpochMs): void {
    if (released === '') return;
    part.safe += released;
    part.firstAt ??= now;
    part.lastAt = now;
    this.windowOpenedAt ??= now;
  }

  /** 结束或失败时先冲掉每个部件的 RedactStream。 */
  flushStreams(now: EpochMs): void {
    for (const part of this.#parts.values()) this.#release(part, part.stream.flush(), now);
  }

  /** 时间窗里每个部件各一条片段的数据，按部件序号排。 */
  takeWindow(callId: ModelOutputDeltaData['callId']): ModelOutputDeltaData[] {
    const out: ModelOutputDeltaData[] = [];
    for (const [index, part] of [...this.#parts].sort(([a], [b]) => a - b)) {
      if (part.safe.length === part.windowFrom || part.firstAt === undefined || part.lastAt === undefined) continue;
      out.push({ callId, channel: part.channel, part: index, offset: part.windowFrom, text: { modelText: part.safe.slice(part.windowFrom) }, firstAt: part.firstAt, lastAt: part.lastAt });
      part.windowFrom = part.safe.length;
      delete part.firstAt;
      delete part.lastAt;
    }
    this.windowOpenedAt = undefined;
    return out;
  }

  textLength(): number {
    let n = 0;
    for (const part of this.#parts.values()) if (part.channel === 'text') n += part.safe.length;
    return n;
  }

  toolCallsStarted(): number {
    return [...this.#parts.values()].filter((p) => p.tool !== undefined).length;
  }

  /** 完整回复的部件（脱敏后的文字）与交给 04 的工具调用（原文解析）。 */
  build(opts: {
    stopReason: StopReason; knownTools: ReadonlySet<string>; nextToolCallId: () => ParsedToolCall['toolCallId'];
    replayOf: Omit<ReasoningReplay, 'data'>;
  }):
    { content: ContentPart[]; toolCalls: ParsedToolCall[]; safeToolCalls: ParsedToolCall[] } {
    const content: ContentPart[] = [];
    const toolCalls: ParsedToolCall[] = [];
    const safeToolCalls: ParsedToolCall[] = [];
    for (const [, part] of [...this.#parts].sort(([a], [b]) => a - b)) {
      if (part.channel === 'text') content.push({ type: 'text', text: part.safe });
      else if (part.channel === 'reasoning') {
        content.push({
          type: 'reasoning', ...(part.form === 'summary' ? { summary: part.safe } : { text: part.safe }),
          ...(part.replay === undefined ? {} : { replay: { ...opts.replayOf, data: part.replay } }),
          ...(part.redacted === undefined ? {} : { redacted: part.redacted }),
        });
      } else if (part.tool !== undefined) {
        const toolCallId = opts.nextToolCallId();
        const raw = part.tool.fullArgs ?? part.raw;
        // 03 第 4.6 节第 3 条：截断时没收到块结束的工具调用一律 incomplete，空参数也不当 {} 交去执行。
        const cut = opts.stopReason === 'max_tokens' && part.tool.done !== true;
        const parsed = cut ? { args: null, status: 'incomplete' as const } : parseArgs(raw, opts.stopReason);
        const status = parsed.status === 'ok' && !opts.knownTools.has(part.tool.name) ? 'unknown_tool' : parsed.status;
        const providerCallId = part.tool.providerCallId ?? '';
        toolCalls.push({ toolCallId, providerCallId, name: part.tool.name, argsText: raw, args: parsed.args, status });
        const safeArgs = cut ? null : parseArgs(part.safe, opts.stopReason).args;
        safeToolCalls.push({ toolCallId, providerCallId, name: part.tool.name, argsText: part.safe, args: safeArgs, status });
        content.push({ type: 'tool_call', toolCallId, providerCallId, name: part.tool.name, args: safeArgs ?? part.safe });
      }
    }
    return { content, toolCalls, safeToolCalls };
  }
}

/** 空参数或只有空白按空对象；被截断（max_tokens）时解析不了算 incomplete。 */
function parseArgs(text: string, stopReason: StopReason): { args: JsonValue | null; status: ParsedToolCall['status'] } {
  if (text.length > MAX_TOOL_ARGS) return { args: null, status: 'too_large' };
  if (text.trim() === '') return { args: {}, status: 'ok' };
  const checked = parseJson(text, json());
  if (!checked.ok) return { args: null, status: stopReason === 'max_tokens' ? 'incomplete' : 'invalid_json' };
  const value = checked.value;
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { args: value, status: 'ok' } : { args: value, status: 'not_object' };
}

