import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/modeltext.js';
import { runCheck } from '../../check/lib/run.js';
import { fixtureDir, runFixture } from '../support.js';

test('[CR-12] [E-03] check:modeltext 的 fail 样例：取成员、按键取、解构、展开、模板、相加、String、深处含它的 JSON.stringify、Object.values、照抄的同形类型、类型参数，都报且不多报；推算与审批判定里报 E-03，指向那里的豁免条目也报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'modeltext', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-12] [E-03] check:modeltext 的 pass 样例：整体转交、判断有没有、构造、名字相近的别的类型都不报；豁免清单里的界面显示放行并记进报告', async () => {
  const { report, mismatch } = await runFixture(check, 'modeltext', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
  assert.deepEqual(report.allowUsed.map((use) => `${use.file} ${use.entry}`), ['packages/ui/src/view.ts return t.modelText;']);
});

test('[E-03] 豁免条目放行了推算里的那一行，检查照样不通过：条目本身报在清单上', async () => {
  const { report } = await runFixture(check, 'modeltext', 'fail');
  assert.deepEqual(report.allowUsed.map((use) => use.file), ['packages/projection/src/other.ts']);
  const entry = report.findings.find((f) => f.file === 'tools/check/allow/modeltext.json');
  assert.equal(entry?.rule, 'E-03');
  assert.match(entry?.message ?? '', /packages\/projection\/src\/other\.ts/);
});

test('[CR-12] 只查 --files 选中的文件，类型照样从没选中的文件里取', async () => {
  const report = await runCheck(check, fixtureDir('modeltext', 'fail'), { kind: 'files', files: ['packages/plugins/models/test/stream.test.ts'] });
  assert.deepEqual(report.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['CR-12 packages/plugins/models/test/stream.test.ts:4']);
});
