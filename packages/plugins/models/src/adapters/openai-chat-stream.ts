// OpenAI Chat Completions The flow of writing (03 Section 4.4): OpenAI, DeepSeek Local service sharing. Widget number: reasoning 0, text 1, tool call 2 plus index.
import type { ProviderErrorInfo, ProviderStreamEvent, SseEvent, StreamParser } from '@product/contracts';
import type { StopReason, Usage } from '@product/protocol';
import { asArray, asCount, asObject, asString, checkUsage, kindOfErrorCode, parseObject, type JsonObject } from './common.js';

const REASONING_PART = 0;
const TEXT_PART = 1;
const TOOL_PART_BASE = 2;

const STOP_REASONS: Readonly<Record<string, StopReason>> = {
  stop: 'end', length: 'max_tokens', tool_calls: 'tool_calls', function_call: 'tool_calls', content_filter: 'content_filter',
};
// 4.4: DeepSeek These two reasons for stopping mean that the service is not fully generated and is treated as failure.
const FAILED_REASONS = ['insufficient_system_resource', 'aborted'];

interface ToolState { id: string; name: string; started: boolean; done: boolean }

export function chatUsage(u: JsonObject): Usage {
  const prompt = asObject(u['prompt_tokens_details']);
  const completion = asObject(u['completion_tokens_details']);
  return checkUsage({
    input: asCount(u['prompt_tokens']) ?? 0,
    output: asCount(u['completion_tokens']) ?? 0,
    cacheRead: asCount(u['prompt_cache_hit_tokens']) ?? asCount(prompt?.['cached_tokens']) ?? 0,   // 11.2: DeepSeek Remove prompt_cache_hit_tokens
    cacheWrite: asCount(prompt?.['cache_write_tokens']) ?? 0,
    reasoning: asCount(completion?.['reasoning_tokens']) ?? 0,
    quality: 'reported',
  });
}

export class OpenAIChatParser implements StreamParser {
  private finished = false;
  private metaSent = false;
  private hadOutput = false;
  private finishRaw: string | null = null;
  private failedRaw: string | undefined;   // It's always the same block, the same amount, the same amount, the same amount.
  private reasoning = '';
  private reasoningClosed = false;
  private readonly tools = new Map<number, ToolState>();

  feed(ev: SseEvent): ProviderStreamEvent[] {
    if ('comment' in ev) return [{ t: 'keepalive' }];
    if (this.finished) return [];
    if (ev.data.trim() === '[DONE]') return this.done();
    const data = parseObject(ev.data);
    if (data === undefined) return this.violation('数据块不是 JSON 对象');
    if (data['error'] !== undefined) return this.streamError(asObject(data['error']));
    const out: ProviderStreamEvent[] = [];
    if (!this.metaSent) {
      this.metaSent = true;
      const id = asString(data['id']);
      out.push(id === undefined ? { t: 'meta' } : { t: 'meta', providerResponseId: id });
    }
    const choices = asArray(data['choices']) ?? [];
    const choice = choices.map(asObject).find((c, i) => c !== undefined && (c['index'] === 0 || (c['index'] === undefined && i === 0)));
    if (choice !== undefined) out.push(...this.choice(choice));
    const usage = asObject(data['usage']);
    if (usage !== undefined && !this.finished) out.push({ t: 'usage', usage: chatUsage(usage) });
    if (this.failedRaw !== undefined) out.push(this.failure(this.failedRaw));
    return out;
  }

  end(): ProviderStreamEvent[] {
    if (this.finished) return [];
    if (this.finishRaw !== null) return this.done();
    this.finished = true;
    return [{ t: 'error', info: { kind: 'network', message: '流中途断开' } }];
  }

  private choice(c: JsonObject): ProviderStreamEvent[] {
    const out: ProviderStreamEvent[] = [];
    const delta = asObject(c['delta']) ?? {};
    const reasoning = asString(delta['reasoning_content']);
    if (reasoning !== undefined && reasoning !== '') {
      this.reasoning += reasoning;
      out.push({ t: 'reasoning', part: REASONING_PART, text: reasoning, form: 'full' });
    }
    const text = asString(delta['content']);
    if (text !== undefined && text !== '') out.push({ t: 'text', part: TEXT_PART, text });
    const refusal = asString(delta['refusal']);
    if (refusal !== undefined && refusal !== '') out.push({ t: 'text', part: TEXT_PART, text: refusal, refusal: true });
    for (const call of asArray(delta['tool_calls']) ?? []) out.push(...this.toolDelta(asObject(call)));
    if (out.length > 0) this.hadOutput = true;
    const finish = asString(c['finish_reason']);
    if (finish !== undefined) {
      if (FAILED_REASONS.includes(finish)) this.failedRaw = finish;
      else {
        this.finishRaw = finish;
        out.push(...this.closeParts());
      }
    }
    return out;
  }

  // tool_start To use a tool name, the name may be sent in several segments (compat-quirks): Only when the first non-empty parameter is received, using the names accumulated at that time; there has been no parameter to be re-transmitted by the end.
  private toolDelta(call: JsonObject | undefined): ProviderStreamEvent[] {
    const index = asCount(call?.['index']);
    if (call === undefined || index === undefined) return this.violation('tool_calls 缺少 index');
    const fn = asObject(call['function']);
    let tool = this.tools.get(index);
    if (tool === undefined) {
      tool = { id: asString(call['id']) ?? `call_${index}`, name: '', started: false, done: false };   // 2.1 Rule 3
      this.tools.set(index, tool);
    }
    const part = TOOL_PART_BASE + index;
    if (!tool.started) tool.name += asString(fn?.['name']) ?? '';
    const args = asString(fn?.['arguments']) ?? '';
    if (args === '') return [];
    return [...this.start(part, tool), { t: 'tool_args', part, text: args }];
  }

  private start(part: number, tool: ToolState): ProviderStreamEvent[] {
    if (tool.started) return [];
    tool.started = true;
    return [{ t: 'tool_start', part, providerCallId: tool.id, name: tool.name }];
  }

  private closeParts(): ProviderStreamEvent[] {
    const out: ProviderStreamEvent[] = [];
    if (this.reasoning !== '' && !this.reasoningClosed) {
      this.reasoningClosed = true;
      out.push({ t: 'reasoning_done', part: REASONING_PART, replay: { reasoning_content: this.reasoning } });
    }
    for (const [index, tool] of [...this.tools].sort(([a], [b]) => a - b)) {
      if (tool.done) continue;
      tool.done = true;
      out.push(...this.start(TOOL_PART_BASE + index, tool), { t: 'tool_done', part: TOOL_PART_BASE + index });
    }
    return out;
  }

  private done(): ProviderStreamEvent[] {
    const out = this.closeParts();
    this.finished = true;
    const raw = this.finishRaw ?? '';
    out.push({ t: 'finish', stopReason: STOP_REASONS[raw] ?? 'other', raw });
    return out;
  }

  private failure(raw: string): ProviderStreamEvent {
    this.finished = true;
    return { t: 'error', info: { kind: 'overloaded', providerCode: raw, message: `服务端没有生成完（finish_reason ${raw}）` } };
  }

  // and Anthropic In the same rule (under 4.3): No type/code Error,No output pressed before timeout, output pressed network.
  private streamError(err: JsonObject | undefined): ProviderStreamEvent[] {
    this.finished = true;
    const message = asString(err?.['message']) ?? '流里来了错误';
    const code = asString(err?.['code']) ?? asString(err?.['type']);
    const info: ProviderErrorInfo = code === undefined
      ? { kind: this.hadOutput ? 'network' : 'timeout', message: this.hadOutput ? message : `服务端等待开始生成超时：${message}` }
      : { kind: kindOfErrorCode(code) ?? 'http', providerCode: code, message };
    return [{ t: 'error', info }];
  }

  private violation(message: string): ProviderStreamEvent[] {
    this.finished = true;
    return [{ t: 'error', info: { kind: 'protocol', message } }];
  }
}
