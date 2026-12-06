import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCapture } from '@product/testkit';
import { OpenAIChatParser } from '../src/adapters/openai-chat-stream.js';
import { classifyHttp } from '../src/adapters/common.js';
import { CAPTURES, replayCapture, summarize } from './helpers.js';

const fixture = (scenario: string): string => `handwritten-openai_chat-${scenario}`;

async function run(scenario: string): Promise<ReturnType<typeof summarize>> {
  const s = summarize(await replayCapture(new OpenAIChatParser(), fixture(scenario)));
  assert.equal(s.trailing, 0, '收尾之后不该再有事件');
  return s;
}

test('4.4 text：content 归部件 1；usage: null 的块不算；最后一块的用量；stop → end，[DONE] → finish', async () => {
  const s = await run('text');
  assert.deepEqual(s.text, { 1: '你好！有什么可以帮你？ 👋' });
  assert.equal(s.meta.length, 1);
  assert.deepEqual(s.usage, { input: 12, output: 9, cacheRead: 0, cacheWrite: 0, reasoning: 0, quality: 'reported' });
  assert.deepEqual(s.finish, { stopReason: 'end', raw: 'stop' });
});

test('4.2 sse-framing：产出与 text 完全相同；逐字节喂也相同', async () => {
  const text = await replayCapture(new OpenAIChatParser(), fixture('text'));
  assert.deepEqual(await replayCapture(new OpenAIChatParser(), fixture('sse-framing')), text);
  assert.deepEqual(await replayCapture(new OpenAIChatParser(), fixture('sse-framing'), true), text);
});

test('4.4 tool-calls：index 0、1 → 部件 2、3，参数累积，finish_reason 对所有工具调用发 tool_done；input 148（命中 128）', async () => {
  const s = await run('tool-calls');
  assert.deepEqual(s.text, { 1: '我先看看 notes.txt 和当前目录。' });
  assert.deepEqual(s.tools.map((t) => [t.part, t.name, t.args, t.done]), [
    [2, 'fs_read', '{"path": "notes.txt"}', true], [3, 'fs_list', '{"path": ".", "depth": 1}', true],
  ]);
  assert.ok(s.tools.every((t) => t.id !== undefined && t.id.startsWith('call_')));
  assert.equal(s.usage?.input, 148);
  assert.equal(s.usage?.cacheRead, 128);
  assert.equal(s.usage?.output, 41);
  assert.equal(s.finish?.stopReason, 'tool_calls');
});

test('4.6 tool-args-edge：参数原样交给 Parts（{}、半截 JSON、数组）', async () => {
  const s = await run('tool-args-edge');
  assert.deepEqual(s.tools.map((t) => [t.name, t.args, t.done]), [
    ['fs_list', '{}', true], ['fs_read', '{"path": "notes.txt", "limit": }', true], ['fs_read', '["notes.txt"]', true],
  ]);
});

test('4.4 reasoning：reasoning_content → 部件 0，结束时 reasoning_done 带 {reasoning_content}；reasoning 38', async () => {
  const s = await run('reasoning');
  const thinking = s.reasoning[0] ?? '';
  assert.ok(thinking.length > 0);
  assert.deepEqual(s.reasoningDone, [{ part: 0, replay: { reasoning_content: thinking } }]);
  assert.deepEqual(s.text, { 1: '9.8 更大。因为 0.8 大于 0.11。' });
  assert.deepEqual([s.usage?.input, s.usage?.output, s.usage?.reasoning], [15, 52, 38]);
});

test('4.4 reasoning-tool-call：推理 0、文字 1、index 0 的工具 → 部件 2；reasoning 25', async () => {
  const s = await run('reasoning-tool-call');
  assert.equal(s.reasoningDone[0]?.part, 0);
  assert.deepEqual(s.text, { 1: '我来读一下 notes.txt。' });
  assert.deepEqual(s.tools.map((t) => [t.part, t.name, t.args, t.done]), [[2, 'fs_read', '{"path": "notes.txt"}', true]]);
  assert.equal(s.usage?.reasoning, 25);
  assert.equal(s.finish?.stopReason, 'tool_calls');
});

test('4.4 compat-quirks：不认识的字段与 index>0 的 choice 忽略；没给 id 生成 call_<n>；工具名分段累积', async () => {
  const s = await run('compat-quirks');
  assert.deepEqual(s.text, { 1: '我来读文件。' });
  assert.deepEqual(s.tools, [{ part: 2, id: 'call_0', name: 'fs_read', args: '{"path": "notes.txt"}', done: true }]);
  assert.equal(s.usage, undefined);
  assert.equal(s.finish?.stopReason, 'tool_calls');
});

test('4.4 末条 local-tool-call-as-text：文字里的工具调用不猜，只发 text；没有用量照常结束', async () => {
  const s = await run('local-tool-call-as-text');
  assert.deepEqual(s.tools, []);
  assert.ok((s.text[1] ?? '').length > 0);
  assert.equal(s.usage, undefined);
  assert.equal(s.finish?.stopReason, 'end');
});

test('4.4 max-tokens：length → max_tokens，工具调用照发 tool_done（incomplete 由 Parts 判）；output 64', async () => {
  const s = await run('max-tokens');
  assert.equal(s.tools[0]?.done, true);
  assert.equal(s.tools[0]?.args, '{"path": "notes.txt", "content": "1. 回复邮件\\n2. 整');
  assert.deepEqual(s.finish, { stopReason: 'max_tokens', raw: 'length' });
  assert.equal(s.usage?.output, 64);
});

test('4.4 official-usage-chunk：choices 为空的用量块；cacheWrite 取 cache_write_tokens，reasoning 64', async () => {
  const s = await run('official-usage-chunk');
  assert.deepEqual(s.usage, { input: 12, output: 73, cacheRead: 0, cacheWrite: 0, reasoning: 64, quality: 'reported' });
  assert.deepEqual(s.reasoningDone, []);
  assert.equal(s.finish?.stopReason, 'end');
});

test('4.4 keepalive：三条保活注释各算 keepalive，之后部件 1 的“好的。”', async () => {
  const s = await run('keepalive');
  assert.equal(s.keepalives, 3);
  assert.deepEqual(s.text, { 1: '好的。' });
  assert.equal(s.finish?.stopReason, 'end');
});

test('4.4 末行 finish-without-done：见过 finish_reason 后断开、没有 [DONE] → 照常 end；用量照记', async () => {
  const s = await run('finish-without-done');
  assert.equal(s.error, undefined);
  assert.equal(s.finish?.stopReason, 'end');
  assert.deepEqual([s.usage?.input, s.usage?.output], [12, 3]);
});

test('4.4 末行 truncated 与 wait-timeout-close：没见过 finish_reason 就断开 → network“流中途断开”', async () => {
  const t = await run('truncated');
  assert.deepEqual(t.error, { kind: 'network', message: '流中途断开' });
  assert.equal(t.tools[0]?.done, false);
  assert.equal(t.usage, undefined);
  const w = await run('wait-timeout-close');
  assert.equal(w.keepalives, 4);
  assert.deepEqual(w.error, { kind: 'network', message: '流中途断开' });
});

test('4.4、6.1 insufficient-resource 与 aborted：按失败处理，overloaded；用量照报', async () => {
  const i = await run('insufficient-resource');
  assert.equal(i.error?.kind, 'overloaded');
  assert.equal(i.error?.providerCode, 'insufficient_system_resource');
  assert.notEqual(i.usage, undefined);
  const a = await run('aborted');
  assert.equal(a.error?.kind, 'overloaded');
  assert.equal(a.error?.providerCode, 'aborted');
});

test('4.4 error-data（Z-190）：已有文字后的、没有 error.type 的帧 → network；文字留在前面', async () => {
  const s = await run('error-data');
  assert.deepEqual(s.text, { 1: '我先' });
  assert.deepEqual(s.error, { kind: 'network', message: '手写夹具：流中途的服务端错误（真实措辞未知）' });
});

test('6.1 http-402：只靠状态码 → quota', async () => {
  const c = await loadCapture(CAPTURES, fixture('http-402'));
  const body = c.chunks.map((x) => Buffer.from(x.bytes).toString('utf8')).join('');
  assert.equal(classifyHttp(c.status, { ...c.headers }, body).kind, 'quota');
});

test('4.4 违规：data 不是 JSON → protocol；收尾之后的块不再处理', () => {
  const p = new OpenAIChatParser();
  assert.deepEqual(p.feed({ data: '{oops' }), [{ t: 'error', info: { kind: 'protocol', message: '数据块不是 JSON 对象' } }]);
  assert.deepEqual(p.feed({ data: '[DONE]' }), []);
  assert.deepEqual(p.end(), []);
});
