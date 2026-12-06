import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CheckDefinition } from '../../../check/lib/report.js';
import { main, runCheck } from '../../../check/lib/run.js';
import { makeTempDir, writeFiles } from '../../support.js';

function summarizing(): CheckDefinition {
  return {
    name: 'toy',
    rules: ['check:toy'],
    run(ctx) {
      ctx.summary['licenses'] = { MIT: 2 };
      return [];
    },
  };
}

test('[CR-25] 检查往 ctx.summary 里放的内容，原样进报告的 summary；不放就没有这个键', async () => {
  const root = makeTempDir('summary');
  writeFiles(root, { 'a.txt': 'ok\n' });
  const withSummary = await runCheck(summarizing(), root, { kind: 'all' });
  assert.deepEqual(withSummary.summary, { licenses: { MIT: 2 } });
  const without = await runCheck({ name: 'toy', rules: ['check:toy'], run: () => [] }, root, { kind: 'all' });
  assert.equal('summary' in without, false);
});

test('[CR-25] 命令行写 --json 时 summary 也写进文件，屏幕上的输出格式不变', async () => {
  const root = makeTempDir('summary-cli');
  writeFiles(root, { 'a.txt': 'ok\n' });
  const json = path.join(root, 'report.json');
  const lines: string[] = [];
  const code = await main(summarizing(), ['--root', root, '--json', json], (line) => lines.push(line));
  assert.equal(code, 0);
  assert.deepEqual(lines, ['CHECK toy PASS findings=0 allow_used=0']);
  assert.match(fs.readFileSync(json, 'utf8'), /"summary": \{\s+"licenses": \{\s+"MIT": 2/);
});
