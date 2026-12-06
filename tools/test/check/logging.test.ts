import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/logging.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-13] check:logging 的 fail 样例：console、整个请求头与请求对象、鉴权头、cookie、computer.input 的请求体交给日志方法，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'logging', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-13] check:logging 的 pass 样例：取其中一项、不是日志方法、自己叫 console 的变量都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'logging', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

test('[CR-13] 只查 packages/：tools/ 里的命令行工具照常用 console', async () => {
  const root = makeTempDir('logging');
  writeFiles(root, {
    'tools/cli.ts': "console.log('工具的输出');\n",
    'packages/demo/src/a.ts': "export const a = 1;\nconsole.info('x');\n",
  });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.file}:${f.line}`), ['packages/demo/src/a.ts:2']);
});
