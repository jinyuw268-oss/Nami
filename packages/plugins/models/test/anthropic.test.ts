import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WireRequest } from '@product/contracts';
import { json, parseJson, type JsonValue } from '@product/protocol';
import { buildAnthropicRequest } from '../src/adapters/anthropic.js';
import { httpTarget, testRequest } from './helpers.js';

function wire(built: ReturnType<typeof buildAnthropicRequest>): WireRequest & { json: { [k: string]: JsonValue } } {
  assert.ok(!('error' in built), JSON.stringify(built));
  const parsed = parseJson(built.body ?? '', json());
  assert.ok(parsed.ok && typeof parsed.value === 'object' && parsed.value !== null && !Array.isArray(parsed.value));
  return { ...built, json: parsed.value };
}

const req = testRequest;

test('4.1 请求：版本头默认 2026-10-21，不带鉴权头；必发 max_tokens、stream；不发采样参数', () => {
  const w = wire(buildAnthropicRequest(req({ system: '你是助手', temperature: 0.3 }), httpTarget('anthropic_messages'), {}));
  assert.equal(w.path, '/v1/messages');
  assert.deepEqual(w.headers, { 'content-type': 'application/json', accept: 'text/event-stream', 'anthropic-version': '2026-10-21' });
  assert.deepEqual(w.json, { model: 'acme-flash', max_tokens: 4096, system: '你是助手', messages: [{ role: 'user', content: [{ type: 'text', text: '你好' }] }], stream: true });
});

test('4.1 请求：工具结果并进 user 消息；推理回传只在带工具调用的轮次（tool_turns）发回；工具选择照写', () => {
  const replay = { wireFormat: 'anthropic_messages', providerId: 'acme', modelId: 'acme-flash', data: { type: 'thinking', thinking: '想', signature: 's' } } as const;
  const w = wire(buildAnthropicRequest(req({
    messages: [
      { role: 'user', content: [{ type: 'text', text: '读文件' }] },
      { role: 'assistant', content: [{ type: 'reasoning', text: '想', replay }, { type: 'tool_call', toolCallId: 'tcl_1', providerCallId: 'call_a', name: 'fs_read', args: { path: 'a' } }] },
      { role: 'tool', content: [{ type: 'tool_result', toolCallId: 'tcl_1', providerCallId: 'call_a', content: [{ type: 'text', text: '内容' }], isError: false }] },
      { role: 'user', content: [{ type: 'text', text: '再说说' }] },
      { role: 'assistant', content: [{ type: 'reasoning', text: '想', replay }, { type: 'text', text: '好' }] },
    ],
    tools: [{ name: 'fs_read', description: '读', inputSchema: { type: 'object' } }], toolChoice: 'required', reasoning: { off: true },
  }), httpTarget('anthropic_messages'), {}));
  assert.deepEqual(w.json['messages'], [
    { role: 'user', content: [{ type: 'text', text: '读文件' }] },
    { role: 'assistant', content: [{ type: 'thinking', thinking: '想', signature: 's' }, { type: 'tool_use', id: 'call_a', name: 'fs_read', input: { path: 'a' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_a', content: [{ type: 'text', text: '内容' }], is_error: false }, { type: 'text', text: '再说说' }] },
    { role: 'assistant', content: [{ type: 'text', text: '好' }] },
  ]);
  assert.deepEqual(w.json['tools'], [{ name: 'fs_read', description: '读', input_schema: { type: 'object' } }]);
  assert.deepEqual(w.json['tool_choice'], { type: 'any' });
  assert.deepEqual(w.json['thinking'], { type: 'disabled' });
});

test('4.1 请求：图片转 base64；传输层没取到图片 → invalid_request，不发半截请求', () => {
  const image = { hash: 'h1', size: 3, mime: 'image/png' };
  const withImage = req({ messages: [{ role: 'user', content: [{ type: 'image', image }] }] });
  assert.deepEqual(buildAnthropicRequest(withImage, httpTarget('anthropic_messages'), {}), { error: { kind: 'invalid_request', message: '图片 h1 的内容没有取到' } });
  const w = wire(buildAnthropicRequest(withImage, httpTarget('anthropic_messages'), { h1: { mime: 'image/png', base64: 'AAA=' } }));
  assert.deepEqual(w.json['messages'], [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA=' } }] }]);
});

test('4.1 请求：强度 → thinking enabled 加 output_config.effort；extraBody 照并入但不盖过 model、messages', () => {
  const w = wire(buildAnthropicRequest(req({ reasoning: { effort: 'max' } }),
    httpTarget('anthropic_messages', { compat: { extraBody: { metadata: { user_id: 'u' }, model: 'x' } } }), {}));
  assert.deepEqual(w.json['thinking'], { type: 'enabled' });
  assert.deepEqual(w.json['output_config'], { effort: 'max' });
  assert.deepEqual(w.json['metadata'], { user_id: 'u' });
  assert.equal(w.json['model'], 'acme-flash');
});
