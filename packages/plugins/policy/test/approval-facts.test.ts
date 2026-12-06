// Requests for approval action.facts (05 Section 8.1 facts and the following remarks: label Write which fact is this (complete command, true path, complete web site, software...)
// value Take verified values; not a word from the evidence string, page, software text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PolicyInput } from '@product/contracts';
import { ACTION_CATEGORY_LABELS, FACT_KIND_LABELS, type ApprovalRequest } from '@product/protocol';
import { events, input, rig } from './rig.js';

async function factsOf(subject: PolicyInput): Promise<ApprovalRequest['action']['facts']> {
  const r = rig();
  const outcome = await r.engine.judge(subject);
  assert.equal(outcome.verdict.decision, 'ask');
  const request = (await events(r.journal)).find((e) => e.type === 'approval.requested')?.data as ApprovalRequest | undefined;
  assert.ok(request);
  return request.action.facts;
}

const PAGE_WORDS = 'ZQX987 立即提交';

/** Article 15 (Browser pre-dispatch, form submission): Words on buttons are written on pages, unverified.*/
function pageClick(): PolicyInput {
  const base = structuredClone(input('05 第 14 节第 15 条'));
  if (base.subject.kind !== 'dispatch' || base.subject.signals.layer !== 'browser' || base.subject.signals.page.target === undefined) assert.fail('第 15 条应是浏览器派发');
  const target = { ...base.subject.signals.page.target, name: PAGE_WORDS, buttonText: PAGE_WORDS };
  return { ...base, subject: { ...base.subject, signals: { ...base.subject.signals, page: { ...base.subject.signals.page, target } } } };
}

function withCall(name: string, change: (facts: Extract<PolicyInput['subject'], { kind: 'tool_call' }>['facts']) => void): PolicyInput {
  const base = structuredClone(input(name));
  if (base.subject.kind !== 'tool_call') assert.fail(`${name} 应是工具调用`);
  change(base.subject.facts);
  return base;
}

test('[Z-506] 证据里有页面上的字时，任何一条事实的 value 里都没有它', async () => {
  const facts = await factsOf(pageClick());
  assert.ok(facts.length > 0);
  for (const fact of facts) {
    for (const word of [...PAGE_WORDS.split(' '), '未核实']) assert.ok(!fact.value.includes(word), JSON.stringify(fact));
  }
  assert.deepEqual(facts.map((f) => [f.label, f.value]), [[FACT_KIND_LABELS.url, 'https://example.org/apply']]);
});

test('[Z-506] label 写事实的种类、不写类别名；value 是真实路径、完整命令（不截短）、完整网址', async () => {
  const path = await factsOf(withCall('05 第 14 节第 2 条', (f) => { f.paths = [{ path: '/h/Desktop/r.md', access: 'write' }]; }));
  assert.deepEqual(path, [{ label: '真实路径', value: '/h/Desktop/r.md', recognizedBy: 'fact' }]);
  const long = `git reset --hard HEAD~1 && ${'echo x; '.repeat(40)}\n\tnpm test`;
  const command = await factsOf(withCall('05 第 14 节第 7 条', (f) => { if (f.program !== undefined) f.program.command = long; }));
  assert.deepEqual(command.map((f) => [f.label, f.value]), [['完整命令', long]]);
  const site = await factsOf(input('05 第 14 节第 13 条（斜线后）'));
  assert.deepEqual(site.map((f) => [f.label, f.value]), [['完整网址', 'https://docs.github.com/x']]);
  for (const fact of [...path, ...command, ...site]) assert.ok(!Object.values(ACTION_CATEGORY_LABELS).includes(fact.label), fact.label);
});
