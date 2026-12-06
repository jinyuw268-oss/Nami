// Requests for approval action.summary Section 8.1 "Do what?": The action that determined the result was written into "act."
// No colons, no class names; action All written by the system, without taking evidence strings, pages, text on software, not a word in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PolicyInput } from '@product/contracts';
import { ACTION_CATEGORY_LABELS, type ApprovalRequest } from '@product/protocol';
import { events, input, rig } from './rig.js';

async function summaryOf(subject: PolicyInput): Promise<string> {
  const r = rig();
  const outcome = await r.engine.judge(subject);
  assert.equal(outcome.verdict.decision, 'ask');
  const request = (await events(r.journal)).find((e) => e.type === 'approval.requested')?.data as ApprovalRequest | undefined;
  assert.ok(request);
  return request.action.summary;
}

const PAGE_WORDS = 'ZQX987 立即提交';

function pageClick(): PolicyInput {
  const base = structuredClone(input('05 第 14 节第 15 条'));
  assert.equal(base.subject.kind, 'dispatch');
  if (base.subject.kind !== 'dispatch' || base.subject.signals.layer !== 'browser' || base.subject.signals.page.target === undefined) assert.fail('第 15 条应是浏览器派发');
  const target = { ...base.subject.signals.page.target, name: PAGE_WORDS, buttonText: PAGE_WORDS };
  return { ...base, subject: { ...base.subject, signals: { ...base.subject.signals, page: { ...base.subject.signals.page, target } } } };
}

test('[Z-479] 页面文字的信号排在第一条时，action.summary 里不出现页面上的任何字', async () => {
  const summary = await summaryOf(pageClick());
  for (const word of PAGE_WORDS.split(' ')) assert.ok(!summary.includes(word), summary);
  assert.ok(!summary.includes('未核实'), summary);
  assert.equal(summary, '提交到 example.org');
});

/** Replace Article 2 (Writes outside the working folder) with a short false path.*/
function outsideWrite(path: string): PolicyInput {
  const base = structuredClone(input('05 第 14 节第 2 条'));
  if (base.subject.kind !== 'tool_call') assert.fail('第 2 条应是文件工具调用');
  return { ...base, subject: { ...base.subject, facts: { ...base.subject.facts, paths: [{ path, access: 'write' }] } } };
}

test('[Z-479] action.summary 写成“动作 对象”：路径写真实路径、命令写原文，不带冒号、不写类别名', async () => {
  assert.equal(await summaryOf(outsideWrite('/h/Desktop/r.md')), '写入 /h/Desktop/r.md');
  assert.equal(await summaryOf(input('05 第 14 节第 7 条')), '运行 git reset --hard HEAD~1');
  assert.equal(await summaryOf(input('05 第 14 节第 13 条（斜线前）')), '访问 https://docs.github.com/x');
  for (const name of ['05 第 14 节第 2 条', '05 第 14 节第 6 条', '05 第 14 节第 7 条', '05 第 14 节第 8 条（斜线前）', '05 第 14 节第 13 条（斜线前）']) {
    const summary = await summaryOf(input(name));
    assert.ok(!/[:：]/.test(summary.replace(/^\S+ https?:\/\//, '')), `${name}：${summary}`);
    assert.ok(!Object.values(ACTION_CATEGORY_LABELS).some((label) => summary.includes(label)), `${name}：${summary}`);
  }
});

test('[Z-479] 命令原文过长时截到 120 个字符加“…（命令共 N 个字符，完整命令见下方）”，换行和制表符换成空格', async () => {
  const long = `git reset --hard HEAD~1 && ${'echo x; '.repeat(40)}\n\tnpm test`;
  const base = structuredClone(input('05 第 14 节第 7 条'));
  if (base.subject.kind !== 'tool_call' || base.subject.facts.program === undefined) assert.fail('第 7 条应是命令');
  const subject = { ...base, subject: { ...base.subject, facts: { ...base.subject.facts, program: { ...base.subject.facts.program, command: long } } } };
  const summary = await summaryOf(subject);
  const shown = long.replace(/\s+/g, ' ');
  assert.equal(summary, `运行 ${shown.slice(0, 120)}…（命令共 ${[...long].length} 个字符，完整命令见下方）`);
});
