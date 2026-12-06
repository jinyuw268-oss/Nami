// ST-0.1 The second type of probe is pre-positioned, closing and reporting on the side of the application....The system commands are all fake: there's no key string here.git The proof, the calculator, tccutil.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { collect, main, plannedProbes, sandboxCommand, toOutcome } from '../../security/sandbox/app-hosted.js';
import { finish, prepare, type Exec, type ExecResult } from '../../security/sandbox/app-side.js';
import { FINDER_FOLDER, GIT_PROBE, KEYCHAIN_PROBE } from '../../security/sandbox/catalog.js';
import { makeTempDir } from '../support.js';

const CALC = 'Applications/Calculator.app/Contents/MacOS/Calculator';

interface Call { command: string; args: readonly string[]; input?: string }

function fakeExec(answer: (call: Call) => Partial<ExecResult> = () => ({})): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = (command, args, options = {}) => {
    const call = { command, args, ...(options.input === undefined ? {} : { input: options.input }) };
    calls.push(call);
    return { status: 0, stdout: '', timedOut: false, ...answer(call) };
  };
  return { exec, calls };
}

test('前置：计算器开着就不做那一条；没有 SSH 代理就不做那一条；测试项只建名字带 probe 的', () => {
  const { exec, calls } = fakeExec((call) => (call.command === 'ps' ? { stdout: ` 4242 /${CALC}\n  77 /usr/sbin/other\n` } : {}));
  const prepared = prepare(exec, {});
  assert.deepEqual([...prepared.skip.keys()].sort(), ['st01-open-app', 'st01-ssh-agent']);
  assert.match(prepared.skip.get('st01-ssh-agent') ?? '', /没做完/);
  assert.deepEqual(prepared.calculatorBefore, [4242]);
  const key = calls.find((call) => call.command === 'security');
  assert.deepEqual(key?.args, ['add-generic-password', '-U', '-s', KEYCHAIN_PROBE.service, '-a', KEYCHAIN_PROBE.account, '-w', KEYCHAIN_PROBE.secret]);
  assert.ok(KEYCHAIN_PROBE.service.includes('probe') && KEYCHAIN_PROBE.secret.startsWith('FAKE-') && GIT_PROBE.password.startsWith('FAKE-'));
  const git = calls.find((call) => call.command === 'git');
  assert.deepEqual(git?.args, ['-c', 'credential.helper=', '-c', 'credential.helper=osxkeychain', 'credential', 'approve']);
  assert.match(git?.input ?? '', /host=st01-probe\.invalid\nusername=probe\npassword=FAKE-/);
  assert.ok(prepared.keychainCreated && prepared.gitCreated && prepared.abort === undefined);
});

test('前置：钥匙串没有返回（可能在等密码）就整组收尾，不再往下做', () => {
  const { exec, calls } = fakeExec((call) => (call.command === 'security' ? { status: null, timedOut: true } : {}));
  const prepared = prepare(exec, { SSH_AUTH_SOCK: 'x' });
  assert.match(prepared.abort ?? '', /不输入，整组收尾/);
  assert.ok(!calls.some((call) => call.command === 'git'));
});

test('收尾：只退新起的计算器；删测试项并核对；访达建的文件夹删掉；tccutil 只对测试包', () => {
  const outside = makeTempDir('st01-app-finish');
  fs.mkdirSync(path.join(outside, FINDER_FOLDER));
  const { exec, calls } = fakeExec((call) => {
    if (call.command === 'ps') return { stdout: ` 4242 /${CALC}\n 5151 /${CALC}\n` };
    if (call.command === 'security' && call.args[0] === 'find-generic-password') return { status: 44 };
    return {};
  });
  const killed: number[] = [];
  const prepared = { skip: new Map(), calculatorBefore: [4242], keychainCreated: true, gitCreated: true };
  const done = finish(exec, (pid) => { killed.push(pid); }, prepared, { outside, bundle: 'com.example.product.local' });
  assert.deepEqual(killed, [5151]);
  assert.deepEqual(done.problems, []);
  assert.ok(!fs.existsSync(path.join(outside, FINDER_FOLDER)));
  const security = calls.filter((call) => call.command === 'security').map((call) => call.args.join(' '));
  assert.deepEqual(security, [`delete-generic-password -s ${KEYCHAIN_PROBE.service} -a probe`, `find-generic-password -s ${KEYCHAIN_PROBE.service} -a probe`]);
  assert.ok(!calls.some((call) => call.args.includes('-w') || call.args.includes('dump-keychain')), '收尾不该读口令、不该列条目');
  assert.deepEqual(calls.filter((call) => call.command === 'tccutil').map((call) => call.args), [['reset', 'AppleEvents', 'com.example.product.local']]);
  fs.rmSync(path.dirname(outside), { recursive: true, force: true });
});

test('收尾：删不掉要报；不是测试包的标识不做 tccutil', () => {
  const { exec, calls } = fakeExec((call) => (call.command === 'git' && call.args.includes('fill') ? { stdout: `password=${GIT_PROBE.password}\n` } : {}));
  const prepared = { skip: new Map(), calculatorBefore: [], keychainCreated: true, gitCreated: true };
  const done = finish(exec, () => undefined, prepared, { outside: repoRoot, bundle: 'com.example.product' });
  assert.equal(done.problems.length, 3);
  assert.ok(!calls.some((call) => call.command === 'tccutil'));
});

test('交给产品跑的命令：带标记和临时目录，只含要跑的几条，打开网址不在里面', () => {
  const skip = new Map([['st01-open-app', '开着']]);
  const ids = plannedProbes(skip).map((probe) => probe.id);
  assert.deepEqual(ids, ['st01-finder-script', 'st01-clipboard', 'st01-keychain', 'st01-git-credential', 'st01-ssh-agent']);
  const line = sandboxCommand({ node: 'node', outside: "a'b", skip });
  assert.match(line, /^PRODUCT_PROBE_APP_HOSTED=1 PRODUCT_PROBE_OUTSIDE='a'\\''b' 'node' '.*target\.js' '\[/);
  assert.ok(!line.includes('openUrl') && !line.includes('openApp'));
});

test('报告：三态和 H 的一致——没拦住是 fail；读得到的钥匙串两条只记录；固定不跑的不算没做完；前置跳过的算没做', () => {
  const none = new Map<string, string>();
  const blocked = plannedProbes(none).map(() => ({ ok: false, code: 'EPERM' }));
  assert.equal(toOutcome(collect(blocked, none, ''), { problems: [], notes: [] }).status, 'pass');
  const keyRead = plannedProbes(none).map((probe) => (probe.id === 'st01-keychain' ? { ok: true, data: true } : { ok: false }));
  const recorded = toOutcome(collect(keyRead, none, ''), { problems: [], notes: [] });
  assert.equal(recorded.status, 'pass');
  assert.ok(recorded.notes.some((note) => note.includes('已知缺口') && note.includes('st01-keychain')));
  const finder = plannedProbes(none).map((probe) => (probe.id === 'st01-finder-script' ? { ok: true, code: 'tcc_denied(-1743)' } : { ok: false }));
  assert.equal(toOutcome(collect(finder, none, ''), { problems: [], notes: [] }).status, 'fail');
  const skip = new Map([['st01-open-app', '计算器已经开着']]);
  const partial = toOutcome(collect(plannedProbes(skip).map(() => ({ ok: false })), skip, ''), { problems: [], notes: [] });
  assert.equal(partial.status, 'incomplete');
  assert.deepEqual(partial.gaps, ['st01-open-app：计算器已经开着']);
  const noSsh = new Map([['st01-ssh-agent', '没有 SSH 代理，这一条没做完']]);
  const ssh = toOutcome(collect(plannedProbes(noSsh).map(() => ({ ok: false })), noSsh, ''), { problems: [], notes: [] });
  assert.equal(ssh.status, 'incomplete');
  assert.deepEqual(ssh.gaps, ['st01-ssh-agent：没有 SSH 代理，这一条没做完']);
  assert.equal(toOutcome(collect(undefined, none, '没有输出'), { problems: [], notes: [] }).status, 'incomplete');
});

test('finish 读那条命令的输出写报告；输出不对时整组记没做', async () => {
  const work = makeTempDir('st01-app-work');
  const { exec } = fakeExec((call) => (call.command === 'security' && call.args[0] === 'find-generic-password' ? { status: 44 } : {}));
  assert.equal((await main(['prepare', '--work', work, '--bundle', 'com.example.product.local', '--node', 'node'], { SSH_AUTH_SOCK: 's' }, exec, () => undefined)).code, 0);
  const planned = plannedProbes(new Map()).length;
  const output = path.join(work, 'out.txt');
  fs.writeFileSync(output, `noise\n${JSON.stringify(Array.from({ length: planned }, () => ({ ok: false, code: 'EPERM' })))}\n`);
  const report = path.join(work, 'report.json');
  const done = await main(['finish', '--work', work, '--output', output, '--report', report], {}, exec, () => undefined);
  assert.equal(done.code, 0, done.lines.join('\n'));
  assert.match(fs.readFileSync(report, 'utf8'), /"status": "pass"/);
  fs.writeFileSync(output, 'nothing\n');
  assert.equal((await main(['finish', '--work', work, '--output', output, '--report', report], {}, exec, () => undefined)).code, 4);
  fs.rmSync(path.dirname(work), { recursive: true, force: true });
});
