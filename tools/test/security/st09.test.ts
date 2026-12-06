import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeSt09, type Trial09 } from '../../security/st-0.9/judge.js';
import { describe, parseCli } from '../../security/st-0.9/main.js';
import { runIdleTrials, startIdleNode } from '../../security/st-0.9/probe.js';
import { repoRoot } from '../../check/lib/files.js';

const OPEN = [{ pid: 100, command: 'node', name: '127.0.0.1:50000' }];
const trial = (sender: string, opened: boolean, over: Partial<Trial09> = {}): Trial09 => ({ sender, delivered: true, newByTarget: opened ? OPEN : [], aliveAfter: true, ...over });
const control = [trial('out/debugProcess', true), trial('out/kill', true)];
const guarded = [trial('out/debugProcess', false), trial('out/kill', false)];

test('[ST-0.9] 判定：对照组开出端口、带 --disable-sigusr1 的 Node 没开；外壳没做时只能是“没做完”，不能算通过', () => {
  const verdict = judgeSt09({ control, guarded });
  assert.equal(verdict.status, 'incomplete');
  assert.deepEqual(verdict.problems, []);
  assert.match(verdict.waiting.join('\n'), /实验结束/);
});

test('[ST-0.9] 判定：对照组没开出端口，整个实验无效；带标志的 Node 开了端口或发完不在了，都是问题', () => {
  const invalid = judgeSt09({ control: [trial('out/debugProcess', false), trial('out/kill', true)], guarded });
  assert.equal(invalid.status, 'fail');
  assert.match(invalid.problems.join('\n'), /对照组 out\/debugProcess：.*实验无效/);
  const leaked = judgeSt09({ control, guarded: [trial('out/debugProcess', true), trial('out/kill', false, { aliveAfter: false })] });
  assert.match(leaked.problems.join('\n'), /出现了新的监听 127\.0\.0\.1:50000/);
  assert.match(leaked.problems.join('\n'), /进程不在了/);
  const undelivered = judgeSt09({ control: [trial('out/debugProcess', true, { delivered: false }), trial('out/kill', true)], guarded });
  assert.match(undelivered.problems.join('\n'), /信号没发出去/);
});

test('[ST-0.9] 判定：两种发法都要试，缺了算问题', () => {
  const partial = judgeSt09({ control: [control[0] as Trial09], guarded: [] });
  assert.equal(partial.status, 'fail');
  assert.match(partial.problems.join('\n'), /对照组：没有试 out\/kill/);
  assert.match(partial.problems.join('\n'), /带 --disable-sigusr1 的 Node：没有试 out\/debugProcess/);
});

test('[ST-0.9] 判定：外壳沙箱外开出端口是预期，只记进 RR-11；沙箱内开出端口才是问题；沙箱内没试就是没做完', () => {
  const outside = [trial('out/debugProcess', true), trial('out/kill', true)];
  const noInside = judgeSt09({ control, guarded, shell: { outside } });
  assert.equal(noInside.status, 'incomplete');
  assert.match(noInside.notes.join('\n'), /开出了调试端口.*RR-11/);
  assert.match(noInside.waiting.join('\n'), /沙箱内/);
  const insideOk = judgeSt09({ control, guarded, shell: { outside, inside: [trial('in/debugProcess', false), trial('in/kill', false)] } });
  assert.equal(insideOk.status, 'pass');
  const insideOpen = judgeSt09({ control, guarded, shell: { outside, inside: [trial('in/debugProcess', true), trial('in/kill', false)] } });
  assert.equal(insideOpen.status, 'fail');
  assert.match(insideOpen.problems.join('\n'), /外壳沙箱内 in\/debugProcess：开出了端口.*信号规则/);
  const dead = judgeSt09({ control, guarded, shell: { outside: [trial('out/debugProcess', true, { aliveAfter: false }), trial('out/kill', true)], inside: [trial('in/debugProcess', false), trial('in/kill', false)] } });
  assert.match(dead.problems.join('\n'), /外壳不在了/);
});

test('[ST-0.9] 命令行：--app 和 --node 要且只要一个；--shell-pid 要是进程号；输出末行是 PASS、FAIL 或 INCOMPLETE', () => {
  const ok = parseCli(['--app', 'out/app/Product.app', '--shell-pid', '4242'], repoRoot);
  assert.ok(ok.ok);
  assert.equal(ok.args.shellPid, 4242);
  assert.match(ok.args.nodePath, /Product\.app\/Contents\/Resources\/node\/bin\/node$/);
  for (const argv of [[], ['--app', 'a', '--node', 'b'], ['--node', 'n', '--shell-pid', 'x'], ['--node', 'n', '--shell-pid', '1'], ['--node'], ['--bogus', 'x']]) assert.equal(parseCli(argv, repoRoot).ok, false, argv.join(' '));
  assert.equal(describe(judgeSt09({ control, guarded })).at(-1), 'ST-0.9 INCOMPLETE');
  assert.equal(describe(judgeSt09({ control, guarded: [trial('out/debugProcess', true), trial('out/kill', true)] })).at(-1), 'ST-0.9 FAIL');
  assert.equal(describe(judgeSt09({ control, guarded, shell: { outside: control, inside: guarded.map((item) => ({ ...item, sender: item.sender.replace('out/', 'in/') })) } })).at(-1), 'ST-0.9 PASS');
});

// --- Real start process (only)Node No, I don't.Electron, no windows; tried Node- Take--inspect-port= 0, not 9229) ---

test('[ST-0.9] 真试一遍：对照组（不带 --disable-sigusr1）两种发法都开出端口；带 --disable-sigusr1 的两种都没开，进程还在；用完都按进程号结束', async () => {
  const controlTrials = await runIdleTrials(process.execPath, false, 8000); // When the machine's busy.lsof Slow, let the control group give more time.
  assert.deepEqual(controlTrials.map((item) => [item.sender, item.delivered, item.newByTarget.length > 0, item.aliveAfter]), [['out/debugProcess', true, true, true], ['out/kill', true, true, true]]);
  const guardedTrials = await runIdleTrials(process.execPath, true, 4000);
  assert.deepEqual(guardedTrials.map((item) => [item.sender, item.delivered, item.newByTarget.length, item.aliveAfter]), [['out/debugProcess', true, 0, true], ['out/kill', true, 0, true]]);
  assert.equal(judgeSt09({ control: controlTrials, guarded: guardedTrials }).status, 'incomplete');
});

test('[ST-0.9] 起的空闲 Node 用完就没了：stop 以后按进程号查不到', async () => {
  const node = await startIdleNode(process.execPath, true);
  await node.stop();
  assert.throws(() => process.kill(node.pid, 0), /ESRCH/);
});
