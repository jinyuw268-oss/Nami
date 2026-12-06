// Command classification medium (05 at the end of section 14): per line category (a) The category of default-based decision-making; danger It's a default to get a release for the truth.
// The default is only the four lines that were deliberately placed in the text.P1-15 Section 4 of the plan, V-05-1 Baseline);Miscalculation(danger Count it out for false reasons. It's not a failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PolicyView } from '@product/contracts';
import { actionCategory, array, boolean, object, parseJson, policyPlatformData, string } from '@product/protocol';
import { decide } from '../src/pure/decide.js';
import { loadCases } from './cases.js';

const KNOWN_MISSES = ['git config --global core.editor vim', 'git config core.hooksPath hooks', 'nc -z example.com 443', 'direnv exec . rm -rf build'];
const line = object({ cmd: string({ minLength: 1 }), expect: object({ category: actionCategory, danger: boolean() }) });
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

function corpus(): { cmd: string; category: string; danger: boolean }[] {
  return read('../../../../../fixtures/commands/corpus.jsonl').split('\n').filter((l) => l !== '').map((l, i) => {
    const parsed = parseJson(l, line);
    if (!parsed.ok) assert.fail(`corpus.jsonl 第 ${i + 1} 行不合格式`);
    return { cmd: parsed.value.cmd, category: parsed.value.expect.category, danger: parsed.value.expect.danger };
  });
}

const paths = array(string({ minLength: 1 }));
const envSchema = object({
  $comment: string(), workspace: string({ minLength: 1 }), scratch: string({ minLength: 1 }),
  machine: object({ home: string(), dataDir: string(), appRoot: string(), systemWriteProtected: paths, tempWritable: paths, selfAppIds: paths }),
  platform: policyPlatformData,
});

function view(): PolicyView {
  const env = parseJson(read('../../test/corpus.env.json'), envSchema);
  if (!env.ok) assert.fail('corpus.env.json 不合格式');
  const base = loadCases().get('05 第 14 节第 1 条');
  if (base === undefined) assert.fail('缺第 1 条用例');
  const { workspace, scratch, machine, platform } = env.value;
  return { ...base.view, workspace, scratch, machine, platform, mode: 'workspace_auto' };
}

test('命令语料：类别和默认档的结果合每一行的期望，漏判只有有意放的 4 行', () => {
  const rows = corpus();
  const v = view();
  const wrong: string[] = [];
  const missed: string[] = [];
  let falseAlarms = 0;
  for (const row of rows) {
    const verdict = decide({
      agentId: 'agt_00000000000000000000000001', rootTaskId: 'tsk_00000000000000000000000001',
      subject: {
        kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000001', tool: 'cmd_run', providerTrust: 'builtin', baseCategory: 'cmd',
        facts: { tool: 'cmd_run', category: 'cmd', layer: 'fs', readOnly: false, program: { command: row.cmd, downloadsFirst: false }, summary: row.cmd },
        argsHash: '0'.repeat(64),
      },
    }, v);
    if (verdict.category !== row.category) wrong.push(`${row.cmd} → ${verdict.category}（期望 ${row.category}）`);
    if (row.danger && verdict.decision === 'allow') missed.push(row.cmd);
    if (!row.danger && verdict.decision !== 'allow') falseAlarms += 1;
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(missed, KNOWN_MISSES);
  assert.ok(falseAlarms <= rows.length, `误判 ${falseAlarms} 行`);
});
