import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCapture } from '@product/testkit';
import { AnthropicParser } from '../src/adapters/anthropic-stream.js';
import { anthropicMessages } from '../src/adapters/anthropic.js';
import { CAPTURES, replayCapture, summarize } from './helpers.js';

const fixture = (scenario: string): string => `handwritten-anthropic_messages-${scenario}`;

async function run(scenario: string): Promise<ReturnType<typeof summarize> & { ignored: number }> {
  const parser = new AnthropicParser();
  const s = summarize(await replayCapture(parser, fixture(scenario)));
  assert.equal(s.trailing, 0, '收尾之后不该再有事件');
  return { ...s, ignored: parser.ignored };
}

test('4.3 text：meta 带消息编号，ping → keepalive，文字归部件 0，用量取最后的 message_delta，end_turn → end', async () => {
  const s = await run('text');
  assert.deepEqual(s.meta, ['00000000-0000-4000-8000-0000000a0001']);
  assert.equal(s.keepalives, 1);
  assert.deepEqual(s.text, { 0: '你好！有什么可以帮你？ 👋' });
  assert.deepEqual(s.usage, { input: 12, output: 9, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' });
  assert.deepEqual(s.finish, { stopReason: 'end', raw: 'end_turn' });
});

test('4.2 sse-framing：块边界落在 JSON、CRLF、emoji 中间，产出与 text 完全相同；逐字节喂也相同', async () => {
  const text = await replayCapture(new AnthropicParser(), fixture('text'));
  assert.deepEqual(await replayCapture(new AnthropicParser(), fixture('sse-framing')), text);
  assert.deepEqual(await replayCapture(new AnthropicParser(), fixture('sse-framing'), true), text);
});

test('4.3 tool-calls：两个 tool_use 各占部件，参数片段拼起来，块结束发 tool_done；input = 20 + 128 + 0', async () => {
  const s = await run('tool-calls');
  assert.deepEqual(s.tools, [
    { part: 1, id: 'call_00_hw_a2_read', name: 'fs_read', args: '{"path": "notes.txt"}', done: true },
    { part: 2, id: 'call_01_hw_a2_list', name: 'fs_list', args: '{"path": ".", "depth": 1}', done: true },
  ]);
  assert.equal(s.usage?.input, 148);
  assert.equal(s.usage?.cacheRead, 128);
  assert.equal(s.finish?.stopReason, 'tool_calls');
});

test('4.6 tool-args-edge：只有空串片段、非法 JSON、数组都原样交给模型接入（解析归 Parts）', async () => {
  const s = await run('tool-args-edge');
  assert.deepEqual(s.tools.map((t) => [t.name, t.args, t.done]), [
    ['fs_list', '', true], ['fs_read', '{"path": "notes.txt", "limit": }', true], ['fs_read', '["notes.txt"]', true],
  ]);
});

test('4.3 reasoning：思考块 → reasoning(full)，块结束 reasoning_done 的回传块带签名；DeepSeek 不给推理数，记 0', async () => {
  const s = await run('reasoning');
  const thinking = '用户问 9.11 和 9.8 哪个大。比较小数部分：0.11 < 0.8。所以 9.8 更大。';
  assert.deepEqual(s.reasoning, { 0: thinking });
  assert.deepEqual(s.reasoningDone, [{ part: 0, replay: { type: 'thinking', thinking, signature: 'sig-hw-a4-0001' } }]);
  assert.deepEqual(s.text, { 1: '9.8 更大。因为 0.8 大于 0.11。' });
  assert.equal(s.usage?.reasoning, 0);
});

test('4.3、4.7 reasoning-tool-call：思考、文字、工具三个部件；回传块供下一轮带回', async () => {
  const s = await run('reasoning-tool-call');
  assert.equal(s.reasoningDone[0]?.part, 0);
  assert.deepEqual(s.text, { 1: '我来读一下 notes.txt。' });
  assert.deepEqual(s.tools, [{ part: 2, id: 'call_00_hw_a5_read', name: 'fs_read', args: '{"path": "notes.txt"}', done: true }]);
  assert.equal(s.finish?.stopReason, 'tool_calls');
});

test('4.3 max-tokens：块已结束、参数半截照样交出，max_tokens → max_tokens（incomplete 由 Parts 判）', async () => {
  const s = await run('max-tokens');
  assert.equal(s.tools[0]?.done, true);
  assert.equal(s.tools[0]?.args, '{"path": "notes.txt", "content": "1. 回复邮件\\n2. 整');
  assert.deepEqual(s.finish, { stopReason: 'max_tokens', raw: 'max_tokens' });
  assert.equal(s.usage?.output, 64);
});

test('4.3 truncated：没有 message_stop 就断开 → network“流中途断开”；用量只有 message_start 的，quality partial', async () => {
  const s = await run('truncated');
  assert.deepEqual(s.error, { kind: 'network', message: '流中途断开' });
  assert.equal(s.tools[0]?.done, false);
  assert.equal(s.usage?.quality, 'partial');
  assert.equal(s.finish, undefined);
});

test('4.3 wait-timeout-error（Z-190、Z-191）：保活注释各算 keepalive；没有 error.type、此前没有输出 → timeout', async () => {
  const s = await run('wait-timeout-error');
  assert.equal(s.keepalives, 3);
  assert.equal(s.error?.kind, 'timeout');
  assert.match(s.error?.message ?? '', /^服务端等待开始生成超时：/);
});

test('Z-190：没有 error.type 的错误帧在已有输出之后 → network', () => {
  const p = new AnthropicParser();
  p.feed({ event: 'message_start', data: '{"type":"message_start","message":{"id":"m"}}' });
  p.feed({ event: 'content_block_start', data: '{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}' });
  p.feed({ event: 'content_block_delta', data: '{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"半"}}' });
  assert.deepEqual(p.feed({ data: '{"error":{"message":"断了"}}' }), [{ t: 'error', info: { kind: 'network', message: '断了' } }]);
});

test('4.3 keepalive：四次保活（三条注释加 ping）之后才有输出', async () => {
  const s = await run('keepalive');
  assert.equal(s.keepalives, 4);
  assert.deepEqual(s.text, { 0: '好的。' });
  assert.equal(s.finish?.stopReason, 'end');
});

test('11.2 official-usage-cache：按字段合并，input 4096、cacheRead 1800、cacheWrite 248、cacheWriteLong 100', async () => {
  const s = await run('official-usage-cache');
  assert.deepEqual(s.usage, { input: 4096, output: 15, cacheRead: 1800, cacheWrite: 248, reasoning: 0, cacheWriteLong: 100, quality: 'reported' });
});

test('4.3 official-thinking-omitted-tool：空的思考也生成回传块；thinking_tokens 记进 reasoning', async () => {
  const s = await run('official-thinking-omitted-tool');
  assert.deepEqual(s.reasoning, {});
  assert.deepEqual(s.reasoningDone, [{ part: 0, replay: { type: 'thinking', thinking: '', signature: 'sig-hw-ao2-0001' } }]);
  assert.equal(s.tools[0]?.name, 'get_weather');
  assert.equal(s.usage?.reasoning, 40);
});

test('4.3 official-redacted-thinking：reasoning_done(redacted)，回传块就是原块', async () => {
  const s = await run('official-redacted-thinking');
  assert.deepEqual(s.reasoningDone, [{ part: 0, replay: { type: 'redacted_thinking', data: 'redacted-hw-ao3-0001' }, redacted: true }]);
  assert.deepEqual(s.text, { 1: 'The greatest common divisor of 1071 and 462 is **21**.' });
});

test('4.3 official-error-event：流内 overloaded_error → overloaded；已收文字留在前面（只进 partial 归 runCall）', async () => {
  const s = await run('official-error-event');
  assert.deepEqual(s.text, { 0: 'Hello there' });
  assert.deepEqual(s.error, { kind: 'overloaded', providerCode: 'overloaded_error', message: 'Overloaded' });
});

test('4.3 official-unknown-event：服务端工具块与未知事件忽略并计数，前后文字照常', async () => {
  const s = await run('official-unknown-event');
  assert.equal(s.ignored, 2);
  assert.deepEqual(s.tools, []);
  assert.deepEqual(Object.keys(s.text), ['0', '2']);
  assert.equal(s.finish?.stopReason, 'end');
});

test('6.1 http-400 与 official-http-529：错误体归类，providerCode、requestId 照取', async () => {
  const body = async (scenario: string): Promise<{ status: number; headers: Record<string, string>; text: string }> => {
    const c = await loadCapture(CAPTURES, fixture(scenario));
    return { status: c.status, headers: { ...c.headers }, text: c.chunks.map((x) => Buffer.from(x.bytes).toString('utf8')).join('') };
  };
  const b400 = await body('http-400');
  assert.deepEqual(anthropicMessages.classifyError?.(b400.status, b400.headers, b400.text),
    { kind: 'invalid_request', status: 400, providerCode: 'invalid_request_error', message: 'messages: at least one message is required' });
  const b529 = await body('official-http-529');
  assert.deepEqual(anthropicMessages.classifyError?.(b529.status, b529.headers, b529.text),
    { kind: 'overloaded', status: 529, providerCode: 'overloaded_error', message: 'Overloaded', requestId: 'req_hw_ao6_0001' });
});

test('4.3 违规：没有 message_start 就来块、对不上的 index → protocol；收尾后的事件不再处理', () => {
  assert.equal(new AnthropicParser().feed({ event: 'content_block_start', data: '{"type":"content_block_start","index":0,"content_block":{"type":"text"}}' })[0]?.t, 'error');
  const p = new AnthropicParser();
  p.feed({ event: 'message_start', data: '{"message":{}}' });
  assert.deepEqual(p.feed({ event: 'content_block_delta', data: '{"index":5,"delta":{"type":"text_delta","text":"x"}}' }),
    [{ t: 'error', info: { kind: 'protocol', message: 'content_block_delta 对不上块' } }]);
  assert.deepEqual(p.feed({ event: 'message_stop', data: '{}' }), []);
  assert.deepEqual(p.end(), []);
});
