// Anthropic Messages The flow of writing (03 Section 4.3): Anthropic Official and DeepSeek It's...Anthropic Endpoints shared. Part number is...content block It's...index.
import type { ProviderErrorInfo, ProviderStreamEvent, SseEvent, StreamParser } from '@product/contracts';
import type { JsonValue, StopReason, Usage } from '@product/protocol';
import { asCount, asObject, asString, checkUsage, kindOfErrorCode, parseObject, type JsonObject } from './common.js';

const STOP_REASONS: Readonly<Record<string, StopReason>> = {
  end_turn: 'end', tool_use: 'tool_calls', max_tokens: 'max_tokens', stop_sequence: 'stop_sequence', refusal: 'refused',
};

type BlockState =
  | { kind: 'text' }
  | { kind: 'thinking'; text: string; signature: string }
  | { kind: 'tool' }
  | { kind: 'ignored' };

type RawUsage = { [key: string]: JsonValue };

export function anthropicUsage(raw: RawUsage, quality: Usage['quality']): Usage {
  const read = asCount(raw['cache_read_input_tokens']) ?? 0;
  const write = asCount(raw['cache_creation_input_tokens']) ?? 0;
  const long = asCount(asObject(raw['cache_creation'])?.['ephemeral_1h_input_tokens']);
  const output = asCount(raw['output_tokens']) ?? 0;
  return checkUsage({
    input: (asCount(raw['input_tokens']) ?? 0) + read + write, output, cacheRead: read, cacheWrite: write,
    reasoning: asCount(asObject(raw['output_tokens_details'])?.['thinking_tokens']) ?? 0,   // DeepSeek No, press 0 (11.2)
    ...(long === undefined ? {} : { cacheWriteLong: long }), quality,
  });
}

export class AnthropicParser implements StreamParser {
  /** Number of unknown events ignored and unknown content blocks (4.3 "neglected and counted".*/
  ignored = 0;
  private started = false;
  private finished = false;
  private hadOutput = false;
  private stopRaw: string | null = null;
  private readonly blocks = new Map<number, BlockState>();
  private usage: RawUsage = {};

  feed(ev: SseEvent): ProviderStreamEvent[] {
    if ('comment' in ev) return [{ t: 'keepalive' }];
    if (this.finished) return [];
    const data = parseObject(ev.data);
    if (data === undefined) return this.violation('事件内容不是 JSON 对象');
    const type = ev.event ?? asString(data['type']) ?? '';
    if (type === 'error' || (ev.event === undefined && data['error'] !== undefined)) return this.streamError(asObject(data['error']));
    const out = this.dispatch(type, data);
    if (out.some((e) => e.t === 'text' || e.t === 'reasoning' || e.t === 'tool_start')) this.hadOutput = true;
    return out;
  }

  end(): ProviderStreamEvent[] {
    if (this.finished) return [];
    this.finished = true;
    return [{ t: 'error', info: { kind: 'network', message: '流中途断开' } }];
  }

  private dispatch(type: string, data: JsonObject): ProviderStreamEvent[] {
    switch (type) {
      case 'ping': return [{ t: 'keepalive' }];
      case 'message_start': return this.messageStart(data);
      case 'content_block_start': return this.blockStart(data);
      case 'content_block_delta': return this.blockDelta(data);
      case 'content_block_stop': return this.blockStop(data);
      case 'message_delta': return this.messageDelta(data);
      case 'message_stop': return this.messageStop();
      default:
        this.ignored += 1;
        return [];
    }
  }

  private messageStart(data: JsonObject): ProviderStreamEvent[] {
    if (this.started) return this.violation('重复的 message_start');
    this.started = true;
    const message = asObject(data['message']);
    const id = asString(message?.['id']);
    const out: ProviderStreamEvent[] = [id === undefined ? { t: 'meta' } : { t: 'meta', providerResponseId: id }];
    const u = asObject(message?.['usage']);
    if (u !== undefined) out.push(this.mergeUsage(u, 'partial'));
    return out;
  }

  private indexOf(data: JsonObject): number | undefined {
    return asCount(data['index']);
  }

  private blockStart(data: JsonObject): ProviderStreamEvent[] {
    const part = this.indexOf(data);
    const block = asObject(data['content_block']);
    if (!this.started || part === undefined || block === undefined || this.blocks.has(part)) return this.violation('content_block_start 不合规');
    switch (block['type']) {
      case 'text': {
        this.blocks.set(part, { kind: 'text' });
        const text = asString(block['text']) ?? '';
        return text === '' ? [] : [{ t: 'text', part, text }];
      }
      case 'thinking': {
        const text = asString(block['thinking']) ?? '';
        this.blocks.set(part, { kind: 'thinking', text, signature: asString(block['signature']) ?? '' });
        return text === '' ? [] : [{ t: 'reasoning', part, text, form: 'full' }];
      }
      case 'redacted_thinking':
        this.blocks.set(part, { kind: 'ignored' });
        return [{ t: 'reasoning_done', part, replay: block, redacted: true }];
      case 'tool_use': {
        const name = asString(block['name']);
        if (name === undefined) return this.violation('tool_use 块没有 name');
        this.blocks.set(part, { kind: 'tool' });
        const id = asString(block['id']);
        return [id === undefined ? { t: 'tool_start', part, name } : { t: 'tool_start', part, providerCallId: id, name }];
      }
      default:
        this.ignored += 1;   // server_tool_use Wait till we don't execute the service.
        this.blocks.set(part, { kind: 'ignored' });
        return [];
    }
  }

  private blockDelta(data: JsonObject): ProviderStreamEvent[] {
    const part = this.indexOf(data);
    const block = part === undefined ? undefined : this.blocks.get(part);
    const delta = asObject(data['delta']);
    if (part === undefined || block === undefined || delta === undefined) return this.violation('content_block_delta 对不上块');
    const dt = delta['type'];
    if (block.kind === 'ignored') return [];
    if (block.kind === 'text' && dt === 'text_delta') return this.piece(asString(delta['text']), (text) => ({ t: 'text', part, text }));
    if (block.kind === 'thinking' && dt === 'thinking_delta') {
      const text = asString(delta['thinking']);
      if (text !== undefined) block.text += text;
      return this.piece(text, (t) => ({ t: 'reasoning', part, text: t, form: 'full' }));
    }
    if (block.kind === 'thinking' && dt === 'signature_delta') {
      block.signature += asString(delta['signature']) ?? '';
      return [];
    }
    if (block.kind === 'tool' && dt === 'input_json_delta') return this.piece(asString(delta['partial_json']), (text) => ({ t: 'tool_args', part, text }));
    if (dt === 'citations_delta') return [];
    return this.violation(`块 ${part} 收到不相符的 ${String(dt)}`);
  }

  private piece(text: string | undefined, make: (t: string) => ProviderStreamEvent): ProviderStreamEvent[] {
    if (text === undefined) return this.violation('片段缺少文字');
    return text === '' ? [] : [make(text)];
  }

  private blockStop(data: JsonObject): ProviderStreamEvent[] {
    const part = this.indexOf(data);
    const block = part === undefined ? undefined : this.blocks.get(part);
    if (part === undefined || block === undefined) return this.violation('content_block_stop 对不上块');
    if (block.kind === 'thinking') return [{ t: 'reasoning_done', part, replay: { type: 'thinking', thinking: block.text, signature: block.signature } }];
    if (block.kind === 'tool') return [{ t: 'tool_done', part }];
    return [];
  }

  private messageDelta(data: JsonObject): ProviderStreamEvent[] {
    const stop = asString(asObject(data['delta'])?.['stop_reason']);
    if (stop !== undefined) this.stopRaw = stop;
    const u = asObject(data['usage']);
    return u === undefined ? [] : [this.mergeUsage(u, 'reported')];
  }

  private messageStop(): ProviderStreamEvent[] {
    this.finished = true;
    const raw = this.stopRaw ?? '';
    return [{ t: 'finish', stopReason: STOP_REASONS[raw] ?? 'other', raw }];
  }

  // 4.3: message_delta.
  private mergeUsage(u: JsonObject, quality: Usage['quality']): ProviderStreamEvent {
    this.usage = { ...this.usage, ...u };
    return { t: 'usage', usage: anthropicUsage(this.usage, quality) };
  }

  // No, I'm not.error.type. The wrong frame, no output before press timeout (service-side waiting to start generating timeout)network.
  private streamError(err: JsonObject | undefined): ProviderStreamEvent[] {
    this.finished = true;
    const message = asString(err?.['message']) ?? '流里来了错误';
    const code = asString(err?.['type']);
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
