// Consistent use of the adjunct packaging (Appliced by the 06b Section 8: Each article helper/conformance/cases/wrap.*.json It's a test.
// It's not in the bottom check.06b Section 10.1 "No additional" articles, and sandbox-probe The output.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test, { before } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { ensureHelper, loadCases, PACKAGE_DIR, runProbe, runWrapCase } from '../../conformance/helper.js';
import { makeTempDir } from '../support.js';

const BASE_PROFILE = path.join(repoRoot, PACKAGE_DIR, 'Sources', 'SandboxWrap', 'BaseProfile.sb');
let helper = '';

before(async () => {
  helper = await ensureHelper(repoRoot);
});

for (const wrapCase of loadCases(repoRoot)) {
  test(wrapCase.id, async () => {
    const outcome = await runWrapCase(helper, repoRoot, wrapCase, makeTempDir(wrapCase.id));
    assert.deepEqual(outcome.mismatches, [], `stdout=${outcome.stdout}\nstderr=${outcome.stderr}\nresult=${JSON.stringify(outcome.result)}`);
  });
}

test('打底规则没有不得加的放行（06b 第 10.1 节）', () => {
  const lines = fs.readFileSync(BASE_PROFILE, 'utf8').split('\n').map((line) => line.replace(/;.*$/, '').trim()).filter((line) => line !== '');
  const text = lines.join('\n');
  const forbidden: [RegExp, string][] = [
    [/\(allow sysctl-read\s*\)/, '无条件的 (allow sysctl-read)'],
    [/sysctl-name-prefix "kern\.proc"/, 'kern.proc 前缀'],
    [/kern\.procargs/, 'kern.procargs2'],
    [/\(allow process-info\*\s*\)/, '不带 same-sandbox 的 (allow process-info*)'],
    [/\(allow mach-lookup\s*\)/, '不带名字的 (allow mach-lookup)'],
    [/\(allow lsopen/, 'lsopen'],
    [/launchservicesd/, 'launchservicesd'],
    [/pasteboard/, '剪贴板'],
    [/\(allow default/, '默认允许'],
  ];
  for (const [pattern, what] of forbidden) assert.doesNotMatch(text, pattern, what);
  assert.match(text, /\(deny process-info\*/, '要有整条的 (deny process-info*)');
  for (const line of lines.filter((l) => l.startsWith('(allow process-info'))) assert.match(line, /same-sandbox/);
});

test('sandbox-probe 报告 SandboxSupport', async () => {
  const probe = await runProbe(helper);
  assert.equal(probe.code, 0);
  assert.deepEqual(probe.support, {
    mechanism: 'sandbox-exec/base-v1',
    netModes: ['none', 'proxy'],
    proxyOnlyLoopback: true,
    loopbackDenyPorts: true,
    unixSocketAllow: true,
    writeDeny: true,
    readAllowList: false,
    execRestriction: true,
    detection: ['os_error', 'os_log', 'inferred'],
    limits: ['wall'],
    userTempDir: fs.realpathSync(execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim()),
  });
});
