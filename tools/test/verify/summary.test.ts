import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVerifyArgs, verifySummaryLine, wiredSteps } from '../../verify/summary.js';
import { makeTempDir, writeFiles } from '../support.js';

test('verify 的参数：--fast、--ui、--profile，默认 local', () => {
  assert.deepEqual(parseVerifyArgs([]), { fast: false, ui: false, profile: 'local' });
  assert.deepEqual(parseVerifyArgs(['--fast', '--ui', '--profile', 'ci']), { fast: true, ui: true, profile: 'ci' });
  assert.throws(() => parseVerifyArgs(['--profile', 'cloud']), /--profile 只能是 local 或 ci/);
  assert.throws(() => parseVerifyArgs(['--retry']), /不认识的参数：--retry/);
});

test('最后一行的固定格式（11 第 1.3 节）', () => {
  const line = verifySummaryLine({
    pass: true, profile: 'local', checksPassed: 6, checksTotal: 6, tests: 51, testsPassed: 51, testsFailed: 0, notRun: 0,
    durationMs: 12345, digest: '1a2b3c4d5e6f', report: 'out/reports/verify-20261111-140509-007.json',
  });
  assert.equal(line, 'VERIFY PASS profile=local checks=6/6 tests=51 pass=51 fail=0 not_run=0 duration=12.3s digest=1a2b3c4d report=out/reports/verify-20261111-140509-007.json');
});

test('第 5、6、7 步按入口文件在不在接入', () => {
  const dir = makeTempDir('wired');
  assert.deepEqual(wiredSteps(dir), { determinism: false, trace: false, ui: false });
  writeFiles(dir, { 'tools/test-determinism.ts': '', 'tools/check/trace.ts': '', 'tools/build-ui.ts': '' });
  assert.deepEqual(wiredSteps(dir), { determinism: true, trace: true, ui: false });
  writeFiles(dir, { 'tools/test-ui.ts': '' });
  assert.equal(wiredSteps(dir).ui, true);
});
