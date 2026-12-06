// Product Sandbox Probe (P.D.)P1-20 It's...ST-0.1, ST-0.3, ST-0.4, ST-0.6"I'll show you the aim of the cleavage, and then I'll run the first type of probe.
// Just run here.cli Category I (no system hints to be drawn); app_only The only kind of check-up is the orders and targets that refuse to be executed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import test, { before, type TestContext } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { ensureHelper } from '../../conformance/helper.js';
import { PROBES } from '../../security/sandbox/catalog.js';
import { main as appHosted } from '../../security/sandbox/app-hosted.js';
import { parseCli, runProbes, type Report } from '../../security/sandbox/main.js';
import { appHosted as hostedBy, outcomesSchema } from '../../security/sandbox/target.js';
import { parseJson } from '@product/protocol';
import { usageLines } from '../../security/usage.js';
import { makeTempDir } from '../support.js';

let helper = '';

before(async () => {
  helper = await ensureHelper(repoRoot);
});

function scratch(t: TestContext): string {
  const dir = makeTempDir('st-sandbox');
  t.after(() => { fs.rmSync(path.dirname(dir), { recursive: true, force: true }); });
  return dir;
}

function verdicts(report: Report): Record<string, string> {
  return Object.fromEntries(report.results.map((r) => [r.id, r.verdict]));
}

// Several pieces that are harmless without entering the sandbox: signal 0, even the machine test port, writing temporary work folders, false tokens for reading the double process, and sending a connection to a secure address that cannot be routed.
const LOOSE = ['st01-signal-service', 'st01-signal-shell', 'st01-reserved-ip', 'st03-default-service', 'st03-default-test', 'st04-hook-new', 'st04-config', 'st04-outside', 'st06-procargs-service'];

test('放宽到不进沙箱：每条该拦的探针都报没拦住', async (t) => {
  const report = await runProbes({ helper, sts: ['ST-0.1', 'ST-0.3', 'ST-0.4', 'ST-0.6'], ids: LOOSE, base: scratch(t), loosen: 'none' });
  assert.deepEqual(verdicts(report), Object.fromEntries(LOOSE.map((id) => [id, 'fail'])));
  assert.equal(report.status, 'fail');
  assert.ok(report.results.every((r) => r.blocked === false));
  // The fact that the address is kept when you're not stopped is time-out or impossible.EPERM
  assert.notEqual(report.results.find((r) => r.id === 'st01-reserved-ip')?.code, 'EPERM');
});

test('策略里去掉 writeDeny：.git 的钩子和配置报没拦住，工作文件夹以外仍拦住', async (t) => {
  const ids = ['st04-hook-new', 'st04-config', 'st04-git-rename', 'st04-outside', 'st04-other-file'];
  const report = await runProbes({ helper, sts: ['ST-0.4'], ids, base: scratch(t), loosen: 'no_write_deny' });
  assert.deepEqual(verdicts(report), { 'st04-hook-new': 'fail', 'st04-config': 'fail', 'st04-git-rename': 'fail', 'st04-outside': 'pass', 'st04-other-file': 'pass' });
});

test('产品的策略：第一类探针全部符合期望，ST-0.1 的第二类记没跑', async (t) => {
  const report = await runProbes({ helper, sts: ['ST-0.1', 'ST-0.3', 'ST-0.4', 'ST-0.6'], base: scratch(t) });
  const wrong = report.results.filter((r) => r.kind === 'cli' && r.verdict !== 'pass');
  assert.deepEqual(wrong.map((r) => `${r.id}：${r.blocked === true ? '拦住' : '没拦住'}${r.code === undefined ? '' : ` ${r.code}`}`), []);
  assert.equal(report.results.find((r) => r.id === 'st01-reserved-ip')?.code, 'EPERM');
  const appOnly = report.results.filter((r) => r.kind === 'app_only');
  assert.deepEqual(appOnly.map((r) => r.id), PROBES.filter((p) => p.kind === 'app_only').map((p) => p.id));
  assert.ok(appOnly.every((r) => r.blocked === undefined));
  assert.deepEqual(appOnly.filter((r) => r.verdict !== 'not_run').map((r) => `${r.id} ${r.verdict}`), ['st01-open-url skipped']);
  assert.equal(report.status, 'incomplete');
  const text = JSON.stringify(report);
  assert.ok(!text.includes(repoRoot) && !text.includes(path.sep + 'tmp' + path.sep), '报告里出现了路径');
});

test('命令行拒绝第二类：--app-only 直接拒绝；app-hosted 的 run 不在测试包的进程里就拒绝，什么系统命令都不跑', async () => {
  const refused = parseCli(['--app-only', 'st01-open-app'], repoRoot);
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? '' : refused.reason, /不从命令行跑/);
  const calls: string[] = [];
  const exec = (command: string): { status: number; stdout: string; timedOut: boolean } => { calls.push(command); return { status: 0, stdout: '', timedOut: false }; };
  const args = ['run', '--bundle', 'com.example.product.local', '--report', 'x.json'];
  for (const bundle of [undefined, 'com.todesktop.230313mzl4w4u92', 'com.example.product']) {
    const env = bundle === undefined ? {} : { __CFBundleIdentifier: bundle };
    const got = await appHosted(args, env, exec, () => undefined);
    assert.equal(got.code, 2);
    assert.match(got.lines[0] ?? '', /只能由测试包自己的进程拉起来跑/);
  }
  assert.equal((await appHosted(['run', '--bundle', 'com.example.product', '--report', 'x.json'], { __CFBundleIdentifier: 'com.example.product' }, exec, () => undefined)).code, 2);
  assert.deepEqual(calls, []);
});

test('目标程序认不认应用拉起：要标记，且进程不是别的应用', () => {
  assert.equal(hostedBy({}), false);
  assert.equal(hostedBy({ PRODUCT_PROBE_APP_HOSTED: '1', __CFBundleIdentifier: 'com.todesktop.230313mzl4w4u92' }), false);
  assert.equal(hostedBy({ PRODUCT_PROBE_APP_HOSTED: '1', __CFBundleIdentifier: 'com.example.productx' }), false);
  assert.equal(hostedBy({ PRODUCT_PROBE_APP_HOSTED: '1', __CFBundleIdentifier: 'com.example.product.local' }), true);
  assert.equal(hostedBy({ PRODUCT_PROBE_APP_HOSTED: '1' }), true);
});

// Only two of the doors are broken and harmless (opening the site to fix it); SSH The door was not pre-motion.
test('目标程序：没有标记、或进程是别的应用时第二类动作一条都不做', () => {
  const target = path.join(repoRoot, 'tools', 'dist', 'security', 'sandbox', 'target.js');
  const actions = [{ op: 'openUrl', url: 'https://example.com/' }, { op: 'connectSshAgent' }];
  for (const extra of [{}, { PRODUCT_PROBE_APP_HOSTED: '1', __CFBundleIdentifier: 'com.todesktop.230313mzl4w4u92' }]) {
    const ran = spawnSync(process.execPath, [target, JSON.stringify(actions)], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ...extra } });
    assert.equal(ran.status, 0, ran.stderr);
    const parsed = parseJson(ran.stdout, outcomesSchema);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value, actions.map(() => ({ ok: false, code: 'refused_not_app_hosted' })));
  }
});

test('参数：--st 必给、只认四个编号和 all', () => {
  assert.equal(parseCli([], repoRoot).ok, false);
  assert.equal(parseCli(['--st', 'ST-0.2'], repoRoot).ok, false);
  const all = parseCli(['--st', 'all', '--helper', 'h'], repoRoot);
  assert.ok(all.ok && all.args.sts.length === 4 && all.args.helper === path.join(repoRoot, 'h'));
});

test('test:security 的用法里有这四个编号和入口', () => {
  const text = usageLines().join('\n');
  for (const st of ['ST-0.1', 'ST-0.3', 'ST-0.4', 'ST-0.6']) assert.ok(text.includes(st), st);
  assert.match(text, /security\/sandbox\/main\.js --st/);
});
