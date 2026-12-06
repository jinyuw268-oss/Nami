import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeCheckRuns, type CheckRun } from '../../accept/judge/checks.js';

const run = (name: string, code: number | null, output: string): CheckRun => ({ name, code, output });

test('[1-12] 要求的检查都跑过、退出码 0、有 PASS 行才算过；缺跑、非零退出、没有 PASS 行各报一句', () => {
  const ok = [run('platform', 0, 'CHECK platform PASS findings=0 allow_used=0\n'), run('direction', 0, 'CHECK direction PASS findings=0 allow_used=0\n')];
  assert.deepEqual(judgeCheckRuns(['platform', 'direction'], ok), []);
  assert.deepEqual(judgeCheckRuns(['platform', 'direction'], [ok[0] as CheckRun]), ['没有跑：check:direction']);
  const failed = judgeCheckRuns(['platform'], [run('platform', 1, 'CHECK platform FAIL findings=2 allow_used=0\n')]);
  assert.match(failed.join('\n'), /退出码 1.*CHECK platform FAIL findings=2/);
  assert.match(judgeCheckRuns(['platform'], [run('platform', 0, '没有输出')]).join('\n'), /没有“CHECK platform PASS”/);
  assert.match(judgeCheckRuns(['platform'], [run('platform', null, '')]).join('\n'), /退出码 null/);
});
