// tools/Test common sample: Agent Definition, context of the tool set, fake tools for changing fields as required, false desensitizers, log entries Logger.
import type { AgentSpec, Logger, Redacted, RedactStream, SecretHit, SecretRedactor, Tool, ToolOutcome, ToolsetContext } from '@product/contracts';
import type { JsonValue, RedactionOutlet } from '@product/protocol';

export const AGENT: AgentSpec = {
  agentId: 'agt_01JD0000000000000000000001', name: '整理员', role: { title: '整理员', duties: '整理文件' },
  modelRef: { providerId: 'deepseek', modelId: 'deepseek-chat' }, avatarRef: 'builtin.default', avatarPinned: false, origin: 'builtin',
  layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
  permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
};

export const TOOLSET_CTX: ToolsetContext = {
  agent: AGENT,
  assignment: { assignmentId: 'asg_01JD0000000000000000000001', purpose: 'work', role: 'solo' },
  layers: ['fs'],
  workspace: '/w',
  model: {
    contextWindow: 64_000, maxOutputTokens: 8192, input: { images: false }, tools: { supported: true, parallel: true, choice: true },
    reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null },
    params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null,
  },
};

export function fakeTool(name: string, over: Partial<Tool<{ text?: string }>> = {}): Tool<{ text?: string }> {
  return {
    name, title: `假工具 ${name}`, description: `说明 ${name}`, inputSchema: { type: 'object' }, category: 'fs_read', layer: 'fs', readOnly: true,
    interrupt: 'finish', timeoutMs: 10_000,
    validate: (args) => {
      if (typeof args !== 'object' || args === null) return { error: '参数要是对象' };
      const text: unknown = Reflect.get(args, 'text');
      return typeof text === 'string' ? { text } : {};
    },
    facts: (args) => ({ tool: name, category: 'fs_read', layer: 'fs', readOnly: true, summary: `${name}：${args.text ?? ''}` }),
    summarize: (args) => `${name}：${args.text ?? ''}`,
    execute: async (args): Promise<ToolOutcome> => ({ ok: true, content: [{ kind: 'text', text: `做了 ${args.text ?? ''}` }], effectsComplete: true }),
    ...over,
  };
}

/** - Put it on.SEKRIT-< Letter Numbers > as Saved Keys (Keys)provider:deepseek) Replace [implicited]; half of the flow is not cut.*/
export class FakeRedactor implements SecretRedactor {
  readonly version = 'fake-1';
  readonly outlets: RedactionOutlet[] = [];
  check(text: string): SecretHit[] { return this.redact(text, 'journal').hits; }
  redact(text: string, outlet: RedactionOutlet): Redacted<string> {
    this.outlets.push(outlet);
    const hits: SecretHit[] = [];
    const value = text.replace(/SEKRIT-\w+/g, (match, start: number) => {
      hits.push({ kind: 'stored', slot: 'provider:deepseek', match: 'full', start, end: start + match.length });
      return '[已隐去]';
    });
    return { value, hits };
  }
  redactJson(value: JsonValue, outlet: RedactionOutlet): Redacted<JsonValue> {
    const hits: SecretHit[] = [];
    const walk = (v: JsonValue): JsonValue => {
      if (typeof v === 'string') {
        const r = this.redact(v, outlet);
        hits.push(...r.hits);
        return r.value;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item)]));
      return v;
    };
    return { value: walk(value), hits };
  }
  stream(outlet: RedactionOutlet): RedactStream {
    const hits: SecretHit[] = [];
    return {
      hits,
      push: (chunk) => {
        const r = this.redact(chunk, outlet);
        hits.push(...r.hits);
        return r.value;
      },
      flush: () => '',
    };
  }
}

export class RecordingLog implements Logger {
  readonly lines: { level: string; msg: string; fields?: Readonly<Record<string, JsonValue>> }[] = [];
  debug(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('debug', msg, fields); }
  info(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('info', msg, fields); }
  warn(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('warn', msg, fields); }
  error(msg: string, fields?: Readonly<Record<string, JsonValue>>): void { this.#add('error', msg, fields); }
  #add(level: string, msg: string, fields: Readonly<Record<string, JsonValue>> | undefined): void {
    this.lines.push(fields === undefined ? { level, msg } : { level, msg, fields });
  }
}
