import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readWorldSnapshot, type WorldState } from '@product/projection';
import { ACTION_CATEGORY_LABELS, RULE_CODE_LABELS } from '@product/protocol';
import { buildUi, defaultOptions } from '../../build-ui.js';
import { buildSamplePreview } from '../../dev-ui.js';
import { repoRoot } from '../../check/lib/files.js';
import { buildSample } from '../../ui-sample/sample-data.js';

// P1-25: preview with sample data. Sample world is a real event.MemoryJournal Check the core, stamp, use B The rules of extrapolation are being introduced;
// The content is clearly false; the sample data and preview entry is only for preview packages and not for formal construction (see figure II).dist-web)...to write in the construction products out/tmp/.

const MARK = '【样例】';

/** esbuild Default to ASCII Characters \uXXXX: both the original and the transliterated.*/
function mentions(js: string, text: string): boolean {
  const escaped = Array.from(text).map((ch) => (ch.charCodeAt(0) > 127 ? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}` : ch)).join('');
  return js.includes(text) || js.toLowerCase().includes(escaped.toLowerCase());
}

function world(snapshot: Awaited<ReturnType<typeof buildSample>>['snapshot']): WorldState {
  const checked = readWorldSnapshot(snapshot);
  assert.equal(checked.ok, true);
  if (!checked.ok) throw new Error('样例快照没通过校验');
  return checked.value;
}

test('[E-01] 样例世界：能过 B 的快照校验；一个任务、一个 Agent；事件序号和快照对得上', async () => {
  const sample = await buildSample();
  const state = world(sample.snapshot);
  assert.equal(Object.keys(state.agents).length, 1);
  assert.equal(Object.values(state.tasks).filter((task) => task.parentId === null).length, 1);
  assert.equal(sample.snapshot.atSeq, sample.events.length);
  assert.deepEqual(sample.events.map((event) => event.seq), sample.events.map((_, i) => i + 1));
  assert.ok(sample.serverTime > (sample.events.at(-1)?.ts ?? 0), '服务器时间在最后一条事件之后，“已等”才有数');
});

test('[E-01] 样例世界：有一条等回答的提问、一条已作废的提问、一张待批的审批卡片、嵌在工具调用上', async () => {
  const state = world((await buildSample()).snapshot);
  const questions = Object.values(state.messages).filter((m) => m.kind === 'question');
  assert.deepEqual(questions.map((m) => m.status.value).sort(), ['pending', 'voided']);
  const open = Object.values(state.approvals).filter((a) => a.status.value === 'pending');
  assert.equal(open.length, 1);
  const call = Object.values(state.toolCalls).find((c) => c.approvalId === open[0]?.approvalId);
  assert.equal(call?.status.value, 'awaiting_approval');
  const voided = questions.find((m) => m.status.value === 'voided');
  assert.equal(voided?.askedIn === undefined ? undefined : state.assignments[voided.askedIn]?.status.value, 'failed');
});

test('[E-01] 样例内容明显是假的：名字、请求、提问、路径都带“样例”', async () => {
  const sample = await buildSample();
  const state = world(sample.snapshot);
  const agent = Object.values(state.agents)[0];
  assert.match(String(agent?.spec.value.name), new RegExp(MARK));
  for (const task of Object.values(state.tasks)) assert.match(task.root?.request ?? MARK, new RegExp(MARK));
  for (const message of Object.values(state.messages)) assert.match(String(message.summary), new RegExp(MARK));
  assert.ok(Object.keys(state.usedWorkspaces).every((p) => p.includes('样例')));
});

test('[E-01] 样例审批卡片自洽：事实（类别、目标）、规则、后果说的是同一件事——写工作文件夹外的文件', async () => {
  const state = world((await buildSample()).snapshot);
  const request = Object.values(state.approvals)[0]?.request;
  assert.equal(request?.action.category, 'fs_outside');
  assert.equal(request?.action.target.kind === 'path' ? request.action.target.op : undefined, 'write');
  assert.equal(request?.rule, 'C-40.1');
  assert.equal(ACTION_CATEGORY_LABELS.fs_outside, RULE_CODE_LABELS['C-40.1'], '类别和规则的中文名是同一句话，卡片上不会前后矛盾');
  assert.equal(request?.consequence.reversible, 'no');
  assert.match(request?.consequence.text ?? '', /工作文件夹外/);
  const call = Object.values(state.toolCalls).find((c) => c.approvalId === request?.approvalId);
  assert.equal(call?.tool, 'sample.write_outside');
});

test('[E-01] 样例里的 Agent 是默认 Agent：跟随默认模型，默认模型已设（交代新任务时写“跟随默认模型 · 样例模型”）', async () => {
  const state = world((await buildSample()).snapshot);
  const agent = Object.values(state.agents)[0];
  assert.equal(agent?.spec.value.origin, 'default');
  assert.equal(agent?.spec.value.modelRef, null);
  assert.equal(state.defaultModel.value?.modelId, '样例模型');
});

test('[E-01] 依据面板要取的事件：每个依据序号都能在样例事件里找到', async () => {
  const sample = await buildSample();
  const state = world(sample.snapshot);
  const seqs = new Set(sample.events.map((event) => event.seq));
  for (const message of Object.values(state.messages)) for (const seq of message.status.basis) assert.ok(seqs.has(seq));
  for (const approval of Object.values(state.approvals)) assert.ok(seqs.has(approval.requestedSeq));
});

test('[E-01] 样例只进预览包：预览包里有样例数据；正式构建（dist-web 的同一份入口）里没有样例，也没有预览入口和静态客户端', async () => {
  const dir = path.join(repoRoot, 'out/tmp/ui-sample-test');
  fs.rmSync(dir, { recursive: true, force: true });
  const preview = await buildSamplePreview(repoRoot, { out: 'out/tmp/ui-sample-test/preview' });
  assert.equal(preview.ok, true);
  const prod = await buildUi({ ...defaultOptions(repoRoot), outDir: 'out/tmp/ui-sample-test/prod' });
  assert.equal(prod.ok, true);
  if (!preview.ok || !prod.ok) return;
  const previewJs = fs.readFileSync(path.join(preview.outDir, 'assets', preview.js), 'utf8');
  const prodJs = fs.readFileSync(path.join(prod.outDir, 'assets', prod.js), 'utf8');
  assert.ok(mentions(previewJs, MARK), '预览包带样例内容');
  assert.ok(mentions(previewJs, 'preview_readonly'), '预览包带静态客户端');
  assert.ok(mentions(previewJs, '.get("intro")'), '预览包带地址参数（?open=basis:序号、?intro=0）');
  for (const marker of [MARK, '样例预览', 'preview_readonly', '@@test-only@@', '.get("intro")']) assert.ok(!mentions(prodJs, marker), `正式构建里不该有：${marker}`);
  for (const file of fs.readdirSync(path.join(prod.outDir, 'assets'))) {
    assert.ok(!mentions(fs.readFileSync(path.join(prod.outDir, 'assets', file), 'utf8'), MARK), file);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(prod.outDir, 'index.html'), 'utf8'), /样例/);
});
