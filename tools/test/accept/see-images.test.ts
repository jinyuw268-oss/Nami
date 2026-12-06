// 1-14 Run the whole thing: Synthetic in the temporary catalogue.T5a Report 1-no-images Script, only a fake model of 127.0.0.1, no real request.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { item } from '../../accept/items/stage-1/1-14.js';
import type { ItemResult } from '../../accept/types.js';

const LABELS = ['connection-stream', 'connection-tools', 'connection-images', 'stream', 'tools', 'image', 'cut'];
const LATEST = 't5a-2026-11-15T04-51-45-338Z.json';
const OLDER = 't5a-2026-11-15T04-50-16-395Z.json';

function report(opts: { model?: string; wires?: readonly string[]; failed?: string } = {}): string {
  const wires = opts.wires ?? ['anthropic_messages', 'openai_chat'];
  const results = wires.flatMap((wireFormat) => LABELS.map((label) => ({
    wireFormat, label, outcome: `${wireFormat} ${label}` === opts.failed ? 'fail' : 'pass', detail: '',
  })));
  return `${JSON.stringify({ kind: 't5a', at: '2026-11-15T04:51:45.338Z', model: opts.model ?? 'deepseek-flash', calls: wires.length * 9, stopped: null, results, fixtures: [] }, null, 2)}\n`;
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

async function runIn(reports: Readonly<Record<string, string>>): Promise<ItemResult> {
  fs.mkdirSync(path.join(repoRoot, 'out', 'tmp'), { recursive: true });
  const root = fs.mkdtempSync(path.join(repoRoot, 'out', 'tmp', 'accept-1-14-'));
  try {
    fs.mkdirSync(path.join(root, 'out', 'reports'), { recursive: true });
    for (const [name, text] of Object.entries(reports)) fs.writeFileSync(path.join(root, 'out', 'reports', name), text);
    fs.mkdirSync(path.join(root, 'fixtures', 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, 'fixtures', 'scripts', '1-no-images.script.json'), path.join(root, 'fixtures', 'scripts', '1-no-images.script.json'));
    assert.ok(item.run);
    return await item.run({ root, stage: 1, profile: 'local', evidenceDir: 'out/acceptance/t/1-14', log: () => undefined });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('[1-14] 最新的 T5a 报告两种写法都在、每行都过、模型是目录里能看图的 deepseek-flash：这部分成立，记下报告名和 sha256；脚本那部分在准备阶段被拦；deepseek-v4-pro 那部分没运行，整条报没运行', async () => {
  const text = report();
  const result = await runIn({ [OLDER]: report({ wires: ['openai_chat'] }), [LATEST]: text });
  const notes = result.notes.join('\n');
  assert.equal(result.status, 'not_run', notes);
  assert.match(notes, new RegExp(`${LATEST}（sha256 ${sha(text)}）`));
  assert.match(notes, /capability_missing.*0 个请求/);
  assert.match(notes, /没运行：等 .*deepseek-v4-pro.*测试连接/);
  assert.ok(result.evidence.some((ref) => ref.path === `out/reports/${LATEST}`), JSON.stringify(result.evidence));
});

test('[1-14] 只认最新的一份：最新的只跑了 Chat 写法，较早的一份两种都过也不算，报没运行并写明缺 anthropic_messages', async () => {
  const result = await runIn({ [OLDER]: report(), [LATEST]: report({ wires: ['openai_chat'] }) });
  assert.equal(result.status, 'not_run');
  assert.match(result.notes.join('\n'), new RegExp(`没运行：等 .*${LATEST}.*缺 anthropic_messages`));
});

test('[1-14] 最新的报告里 Chat 写法的看图没通过：这部分不成立，列出那一行，报没运行，不报通过', async () => {
  const result = await runIn({ [LATEST]: report({ failed: 'openai_chat image' }) });
  assert.equal(result.status, 'not_run');
  assert.match(result.notes.join('\n'), /没运行：等 .*openai_chat image（fail）/);
});

test('[1-14] 报告用的模型是目录里标着不能看图的 deepseek-v4-pro：这部分不成立，写明要能看图的 deepseek-flash', async () => {
  const result = await runIn({ [LATEST]: report({ model: 'deepseek-v4-pro' }) });
  assert.equal(result.status, 'not_run');
  assert.match(result.notes.join('\n'), /没运行：等 .*deepseek-flash.*用的是 deepseek-v4-pro/);
});

test('[1-14] out/reports 下没有 T5a 报告：这部分报“没运行：等 …”，写明要你在自己的终端运行 npm run test:real', async () => {
  const result = await runIn({});
  assert.equal(result.status, 'not_run');
  assert.match(result.notes.join('\n'), /没运行：等 .*npm run test:real/);
  assert.match(result.notes.join('\n'), /capability_missing/);
});
