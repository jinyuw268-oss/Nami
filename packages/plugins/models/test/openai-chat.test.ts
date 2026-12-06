import { test } from 'node:test';
import assert from 'node:assert/strict';
import { json, parseJson, type JsonValue } from '@product/protocol';
import { buildChatRequest } from '../src/adapters/openai-chat.js';
import { httpTarget, testRequest } from './helpers.js';

function body(built: ReturnType<typeof buildChatRequest>): { [k: string]: JsonValue } {
  assert.ok(!('error' in built), JSON.stringify(built));
  const parsed = parseJson(built.body ?? '', json());
  assert.ok(parsed.ok && typeof parsed.value === 'object' && parsed.value !== null && !Array.isArray(parsed.value));
  return parsed.value;
}

const own = { wireFormat: 'openai_chat', providerId: 'acme', modelId: 'acme-flash', data: { reasoning_content: '先想' } } as const;
const toolTurn = testRequest({
  system: '你是助手',
  messages: [
    { role: 'user', content: [{ type: 'text', text: '截个图' }] },
    { role: 'assistant', content: [{ type: 'reasoning', text: '先想', replay: own }, { type: 'text', text: '好' }, { type: 'tool_call', toolCallId: 'tcl_1', providerCallId: 'call_a', name: 'screenshot', args: {} }] },
    { role: 'tool', content: [{ type: 'tool_result', toolCallId: 'tcl_1', providerCallId: 'call_a', isError: false, content: [{ type: 'text', text: '截好了' }, { type: 'image', image: { hash: 'h1', size: 3, mime: 'image/png' } }] }] },
  ],
  tools: [{ name: 'screenshot', description: '截图', inputSchema: { type: 'object' } }],
});
const images = { h1: { mime: 'image/png', base64: 'AAA=' } };

test('4.1 请求：路径、头；system 作第一条；纯文字的 user 内容用字符串；采样参数照发；stream_options 随 streamUsage', () => {
  const built = buildChatRequest(testRequest({ system: 'S', temperature: 0.2, stop: ['x'] }), httpTarget('openai_chat'), {});
  assert.ok(!('error' in built));
  assert.equal(built.path, '/chat/completions');
  assert.deepEqual(built.headers, { 'content-type': 'application/json', accept: 'text/event-stream' });
  assert.deepEqual(body(built), {
    model: 'acme-flash', messages: [{ role: 'system', content: 'S' }, { role: 'user', content: '你好' }],
    max_tokens: 4096, temperature: 0.2, stop: ['x'], stream: true, stream_options: { include_usage: true },
  });
});

test('4.1 请求：developer 角色、max_completion_tokens、关掉 streamUsage；能力为不支持的采样参数不发', () => {
  const b = body(buildChatRequest(testRequest({ system: 'S', temperature: 0.2 }), httpTarget('openai_chat', {
    compat: { systemRole: 'developer', maxTokensField: 'max_completion_tokens', streamUsage: false },
    caps: { params: { temperature: false, topP: null, stop: null } },
  }), {}));
  assert.deepEqual(b, { model: 'acme-flash', messages: [{ role: 'developer', content: 'S' }, { role: 'user', content: '你好' }], max_completion_tokens: 4096, stream: true });
});

test('4.1 请求：工具调用、工具结果只放文字，图片另起一条 user 消息；reasoning_content 按 reasoningField 带回', () => {
  const b = body(buildChatRequest(toolTurn, httpTarget('openai_chat', { compat: { reasoningField: 'reasoning_content' } }), images));
  assert.deepEqual(b['messages'], [
    { role: 'system', content: '你是助手' },
    { role: 'user', content: '截个图' },
    { role: 'assistant', content: '好', reasoning_content: '先想', tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'screenshot', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'call_a', content: '截好了' },
    { role: 'user', content: [{ type: 'text', text: '工具调用 call_a 返回的图片：' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA=' } }] },
  ]);
  assert.deepEqual(b['tools'], [{ type: 'function', function: { name: 'screenshot', description: '截图', parameters: { type: 'object' } } }]);
});

test('4.1 请求：reasoningField 为 none 时不带回推理；缺图 → invalid_request', () => {
  const b = body(buildChatRequest(toolTurn, httpTarget('openai_chat'), images));
  const assistant = (b['messages'] as JsonValue[])[2];
  assert.deepEqual(assistant, { role: 'assistant', content: '好', tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'screenshot', arguments: '{}' } }] });
  assert.deepEqual(buildChatRequest(toolTurn, httpTarget('openai_chat'), {}), { error: { kind: 'invalid_request', message: '图片 h1 的内容没有取到' } });
});

test('4.1 请求：工具选择与并行开关；DeepSeek 开着思考时 tool_choice 只能 auto 或 none', () => {
  const named = { ...toolTurn, toolChoice: { name: 'screenshot' } };
  const plain = body(buildChatRequest(named, httpTarget('openai_chat', { compat: { parallelToolCalls: 'false' } }), images));
  assert.deepEqual(plain['tool_choice'], { type: 'function', function: { name: 'screenshot' } });
  assert.equal(plain['parallel_tool_calls'], false);
  const thinking = body(buildChatRequest(named, httpTarget('openai_chat', { compat: { reasoningField: 'reasoning_content' } }), images));
  assert.equal(thinking['tool_choice'], 'auto');
  const off = body(buildChatRequest({ ...named, reasoning: { off: true } }, httpTarget('openai_chat', { compat: { reasoningField: 'reasoning_content' } }), images));
  assert.deepEqual(off['tool_choice'], { type: 'function', function: { name: 'screenshot' } });
  assert.deepEqual(off['thinking'], { type: 'disabled' });
  assert.equal(body(buildChatRequest(named, httpTarget('openai_chat', { compat: { sendToolChoice: false } }), images))['tool_choice'], undefined);
});

test('4.1 请求：强度 → reasoning_effort；extraBody 并入但不盖过保留键', () => {
  const b = body(buildChatRequest(testRequest({ reasoning: { effort: 'high' } }), httpTarget('openai_chat', { compat: { extraBody: { user_id: 'u', stream: false } } }), {}));
  assert.equal(b['reasoning_effort'], 'high');
  assert.equal(b['user_id'], 'u');
  assert.equal(b['stream'], true);
});
