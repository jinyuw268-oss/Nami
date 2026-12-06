import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULE_CODE_LABELS } from '@product/protocol';
import { decide } from '../src/pure/decide.js';
import { loadCases } from './cases.js';

for (const [name, c] of loadCases()) {
  test(`${name}：${c.expect.decision} ${c.expect.rule}（${c.expect.category}）`, () => {
    const verdict = decide(c.input, c.view);
    assert.deepEqual({ decision: verdict.decision, rule: verdict.rule, category: verdict.category }, c.expect);
  });
}

test('给模型的说明取 protocol 的规则名称表（07b 第 11.6 节，Z-394）', () => {
  const c = loadCases().get('05 第 14 节第 2 条');
  assert.ok(c);
  const verdict = decide(c.input, c.view);
  assert.ok(verdict.agentText.endsWith(RULE_CODE_LABELS[verdict.rule]), verdict.agentText);
});
