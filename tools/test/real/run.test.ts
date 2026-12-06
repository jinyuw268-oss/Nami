import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { systemSources } from '@product/service';
import { fakeSecret, startFixtureServer, type CaptureResponse } from '@product/testkit';
import { DEFAULT_BUDGET_MICROS, runReal, worstCase, WIRES, type RealIo } from '../../real/run.js';

const enc = new TextEncoder();
const frame = (body: unknown): string => `data: ${JSON.stringify(body)}\n\n`;
const choice = (delta: unknown, finish: string | null = null): unknown => ({ choices: [{ index: 0, delta, finish_reason: finish }] });

/** Once.Chat Writing flow responses: text splits, or a tool calls; last piece with amount of use.gap It's two milliseconds next to each other.*/
function chat(reply: { text?: string[]; tool?: { name: string; args: string } }, usage = { prompt: 20, completion: 5 }, gap = 1): CaptureResponse {
  const frames = [frame(choice({ role: 'assistant', content: '' }))];
  for (const piece of reply.text ?? []) frames.push(frame(choice({ content: piece })));
  if (reply.tool !== undefined) frames.push(frame(choice({ tool_calls: [{ index: 0, id: 'call_t5a_test', type: 'function', function: { name: reply.tool.name, arguments: reply.tool.args } }] })));
  frames.push(frame({ ...(choice({}, reply.tool === undefined ? 'stop' : 'tool_calls') as object), usage: { prompt_tokens: usage.prompt, completion_tokens: usage.completion, total_tokens: usage.prompt + usage.completion } }));
  frames.push('data: [DONE]\n\n');
  return { status: 200, headers: { 'content-type': 'text/event-stream' }, chunks: frames.map((f, i) => ({ t: i * gap, bytes: enc.encode(f) })) };
}

/** Chat Write nine answers after all, in the same order.cases.ts It's...plan (). */
function happy(over: Partial<Record<number, CaptureResponse>> = {}): CaptureResponse[] {
  const all = [
    chat({ text: ['OK'] }),
    chat({ tool: { name: 'record_color', args: '{"color":"blue"}' } }),
    chat({ text: ['已经记下。'] }),
    chat({ text: ['red'] }),
    chat({ text: ['1,2,3,', '4,5,6,', '7,8,9,10'] }),
    chat({ tool: { name: 'lookup_city_code', args: '{"city":"Paris"}' } }),
    chat({ text: ['查到的代码是 FR-PAR。'] }),
    chat({ text: ['circle'] }),
    chat({ text: ['海是', '地球上', '最大的', '水体', '。'] }, undefined, 300),
  ];
  return all.map((r, i) => over[i] ?? r);
}

interface Rig { io: RealIo; lines: string[]; asked: { secret: number; confirm: number } }

function fakeIo(key: string | null, opts: { interactive?: boolean; confirm?: boolean } = {}): Rig {
  const lines: string[] = [];
  const asked = { secret: 0, confirm: 0 };
  return {
    lines, asked,
    io: {
      interactive: opts.interactive ?? true,
      print: (line) => { lines.push(line); },
      readSecret: async () => { asked.secret += 1; return key; },
      confirm: async () => { asked.confirm += 1; return opts.confirm ?? true; },
    },
  };
}

function dirs(): { base: string; tmpRoot: string; fixturesDir: string; reportsDir: string } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't5a-test-'));
  const tmpRoot = path.join(base, 'tmp');
  fs.mkdirSync(tmpRoot);
  return { base, tmpRoot, fixturesDir: path.join(base, 'fixtures'), reportsDir: path.join(base, 'reports') };
}

function readAll(dir: string): string {
  if (!fs.existsSync(dir)) return '';
  return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}

async function withServer<T>(responses: CaptureResponse[], fn: (url: string, requests: () => number, auth: () => string | undefined) => Promise<T>): Promise<T> {
  const server = await startFixtureServer({ responses, clock: systemSources.clock });
  try {
    return await fn(server.url, () => server.requests.length, () => server.requests[0]?.headers['authorization']);
  } finally {
    await server.close();
  }
}

test('Z-419：Chat 写法跑完一遍：密钥经密钥库发出，报告、屏幕、夹具里都没有它，临时目录删掉，花费不超过估的', async () => {
  const key = fakeSecret('deepseek');
  const d = dirs();
  const rig = fakeIo(key);
  const out = await withServer(happy(), async (url, requests, auth) => {
    const o = await runReal({ io: rig.io, sources: systemSources, budgetMicros: DEFAULT_BUDGET_MICROS, signal: new AbortController().signal, ...d, wires: ['openai_chat'], baseUrls: { openai_chat: url } });
    assert.equal(requests(), 9);
    assert.equal(auth(), `Bearer ${key}`);
    return o;
  });
  assert.equal(out.exitCode, 0, rig.lines.join('\n'));
  assert.ok(out.spentMicros > 0 && out.spentMicros <= out.estimateMicros, `${out.spentMicros} / ${out.estimateMicros}`);
  assert.deepEqual(fs.readdirSync(d.tmpRoot), [], '临时数据目录要删掉');
  const files = fs.readdirSync(d.fixturesDir).sort();
  assert.equal(files.length, 18);
  assert.ok(files.every((f) => f.startsWith('recorded-openai_chat-')), files.join(','));
  for (const text of [rig.lines.join('\n'), readAll(d.reportsDir), readAll(d.fixturesDir)]) assert.equal(text.includes(key), false);
  assert.ok(rig.lines.some((l) => l.includes('最多花') && l.includes('美元')));
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：标准输入不是终端就不跑：不要密钥、不发请求', async () => {
  const d = dirs();
  const rig = fakeIo(fakeSecret('deepseek'), { interactive: false });
  await withServer(happy(), async (url, requests) => {
    const o = await runReal({ io: rig.io, sources: systemSources, budgetMicros: DEFAULT_BUDGET_MICROS, signal: new AbortController().signal, ...d, wires: ['openai_chat'], baseUrls: { openai_chat: url } });
    assert.equal(o.exitCode, 2);
    assert.equal(requests(), 0);
  });
  assert.deepEqual(rig.asked, { secret: 0, confirm: 0 });
  assert.ok(rig.lines.some((l) => l.includes('你自己的终端')));
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：最坏情况超过上限就不开始；不按回车确认也不发', async () => {
  const d = dirs();
  const low = fakeIo(fakeSecret('deepseek'));
  const cancel = fakeIo(fakeSecret('deepseek'), { confirm: false });
  await withServer(happy(), async (url, requests) => {
    const base = { sources: systemSources, signal: new AbortController().signal, ...d, wires: ['openai_chat'] as const, baseUrls: { openai_chat: url } };
    assert.equal((await runReal({ ...base, io: low.io, budgetMicros: 1 })).exitCode, 2);
    assert.equal(low.asked.secret, 0, '超了上限连密钥都不要');
    assert.ok(low.lines.some((l) => l.includes('超过上限，不开始')));
    assert.equal((await runReal({ ...base, io: cancel.io, budgetMicros: DEFAULT_BUDGET_MICROS })).exitCode, 2);
    assert.equal(requests(), 0);
  });
  assert.deepEqual(fs.readdirSync(d.tmpRoot), []);
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：实际用量累计超了上限就停，剩下的调用一个都不发', async () => {
  const d = dirs();
  const rig = fakeIo(fakeSecret('deepseek'));
  const budget = worstCase({ input: 300_000, output: 1_200_000 }, ['openai_chat']).micros + 1;
  await withServer(happy({ 0: chat({ text: ['OK'] }, { prompt: 50_000_000, completion: 5 }) }), async (url, requests) => {
    const o = await runReal({ io: rig.io, sources: systemSources, budgetMicros: budget, signal: new AbortController().signal, ...d, wires: ['openai_chat'], baseUrls: { openai_chat: url } });
    assert.equal(o.exitCode, 1, rig.lines.join('\n'));
    assert.equal(requests(), 1, rig.lines.join('\n'));
  });
  assert.ok(rig.lines.some((l) => l.startsWith('中途停下') && l.includes('超过上限')), rig.lines.join('\n'));
  assert.ok(rig.lines.some((l) => l.includes('跳过') && l.includes('stream')));
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：录下的流里出现密钥就不存夹具、报出来；屏幕上也不显示它', async () => {
  const key = fakeSecret('deepseek');
  const d = dirs();
  const rig = fakeIo(key);
  await withServer(happy({ 4: chat({ text: [`1,2,3,${key},10`] }) }), async (url) => {
    const o = await runReal({ io: rig.io, sources: systemSources, budgetMicros: DEFAULT_BUDGET_MICROS, signal: new AbortController().signal, ...d, wires: ['openai_chat'], baseUrls: { openai_chat: url } });
    assert.equal(o.exitCode, 1);
  });
  assert.equal(fs.existsSync(path.join(d.fixturesDir, 'recorded-openai_chat-stream.sse.jsonl')), false);
  assert.ok(rig.lines.some((l) => l.includes('没存 recorded-openai_chat-stream') && l.includes('密钥')));
  for (const text of [rig.lines.join('\n'), readAll(d.reportsDir), readAll(d.fixturesDir)]) assert.equal(text.includes(key), false);
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：中途出错也删掉临时目录', async () => {
  const d = dirs();
  fs.writeFileSync(d.reportsDir, '这里是个文件，报告目录建不起来');
  const rig = fakeIo(fakeSecret('deepseek'));
  await withServer(happy(), async (url) => {
    await assert.rejects(runReal({ io: rig.io, sources: systemSources, budgetMicros: DEFAULT_BUDGET_MICROS, signal: new AbortController().signal, ...d, wires: ['openai_chat'], baseUrls: { openai_chat: url } }));
  });
  assert.deepEqual(fs.readdirSync(d.tmpRoot), []);
  fs.rmSync(d.base, { recursive: true, force: true });
});

test('Z-419：两种写法的最坏花费在默认上限 0.5 美元以内', () => {
  const worst = worstCase({ input: 300_000, output: 1_200_000 }, WIRES);
  assert.equal(worst.calls, 18);
  assert.ok(worst.micros < DEFAULT_BUDGET_MICROS, String(worst.micros));
});
