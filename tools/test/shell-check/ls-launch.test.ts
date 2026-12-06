import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  launchProblem, openArgs, parseAsns, parseLsPid, parsePsRow, startViaLaunchServices,
  type LaunchServicesDeps, type LaunchServicesOptions, type ProgramResult,
} from '../../shell-check/ls-launch.js';
import { makeTempDir } from '../support.js';

function options(root = makeTempDir('ls')): LaunchServicesOptions {
  const app = path.join(root, 'Product.app');
  return { app, executable: path.join(app, 'Contents', 'MacOS', 'Product'), bundleId: 'com.example.product', dataDir: path.join(root, 'data'), outDir: path.join(root, 'out'), extraArgs: ['--remote-debugging-port=0'] };
}

test('[Z-497] open 的参数：新开一个、不抢前台、不恢复窗口；输出写进工作目录；数据目录和其余参数在 --args 之后；不传环境', () => {
  const o = options();
  assert.deepEqual(openArgs(o), ['-n', '-g', '-F', '--stdout', path.join(o.outDir, 'stdout.log'), '--stderr', path.join(o.outDir, 'stderr.log'), '-a', o.app, '--args', '--data-dir', o.dataDir, '--remote-debugging-port=0']);
  assert.ok(!openArgs(o).includes('--env'));
  assert.throws(() => openArgs({ ...o, dataDir: 'relative/data' }), /绝对路径/);
});

test('[Z-497] 读 lsappinfo、ps 的输出；读不出来就是没有', () => {
  assert.deepEqual(parseAsns('ASN:0x0-0x1f01f: ASN:0x0-0x2a02a:\n'), ['ASN:0x0-0x1f01f:', 'ASN:0x0-0x2a02a:']);
  assert.deepEqual(parseAsns(''), []);
  assert.equal(parseLsPid('"pid"=4321\n'), 4321);
  assert.equal(parseLsPid('"LSPID"=77'), 77);
  assert.equal(parseLsPid('没有'), undefined);
  assert.deepEqual(parsePsRow('    1 /a b/Product.app/Contents/MacOS/Product --data-dir /x\n'), { ppid: 1, command: '/a b/Product.app/Contents/MacOS/Product --data-dir /x' });
  assert.equal(parsePsRow(''), undefined);
});

test('[Z-497] 认进程：父进程是 launchd、命令行是这个包的主程序、带这一次的数据目录，三样都对才认', () => {
  const o = options();
  const good = { ppid: 1, command: `${o.executable} --data-dir ${o.dataDir} --remote-debugging-port=0` };
  assert.equal(launchProblem(good, o), undefined);
  assert.match(launchProblem({ ...good, ppid: 4242 }, o) ?? '', /不是 launchd/);
  assert.match(launchProblem({ ...good, command: `${path.join(path.dirname(o.app), 'Other.app', 'Contents', 'MacOS', 'Other')} --data-dir ${o.dataDir}` }, o) ?? '', /不是这个包的主程序/);
  assert.match(launchProblem({ ...good, command: `${o.executable} --data-dir ${path.join(path.dirname(o.dataDir), 'other')}` }, o) ?? '', /数据目录/);
  assert.match(launchProblem(undefined, o) ?? '', /没有进程/);
});

interface Script { readonly before: string; readonly after: readonly string[]; readonly open?: ProgramResult; readonly ps?: string }

/** False system program: lsappinfo find First time.before And then I'll give it to you.after; open Photo script Back; take note of every call.*/
function fakePrograms(script: Script): { deps: LaunchServicesDeps; calls: string[] } {
  const calls: string[] = [];
  let finds = 0;
  const ok = (stdout: string): Promise<ProgramResult> => Promise.resolve({ code: 0, stdout, stderr: '' });
  const deps: LaunchServicesDeps = {
    run(program, args) {
      const name = path.basename(program);
      calls.push([name, ...args].join(' '));
      if (name === 'lsappinfo' && args[0] === 'find') {
        finds += 1;
        return ok(finds === 1 ? script.before : (script.after[Math.min(finds - 2, script.after.length - 1)] ?? ''));
      }
      if (name === 'lsappinfo') return ok('"pid"=4321\n');
      if (name === 'open') return Promise.resolve(script.open ?? { code: 0, stdout: '', stderr: '' });
      if (name === 'ps') return ok(script.ps ?? '');
      return Promise.reject(new Error(`没想到会调 ${name}`));
    },
    sleep: () => Promise.resolve(),
  };
  return { deps, calls };
}

test('[Z-497] 拉起：先记下已有的同标识应用，open 之后多出来的那个才是这一次的；核对过才返回；只问本产品标识这一项', async () => {
  const o = options();
  const ps = `    1 ${o.executable} --data-dir ${o.dataDir} --remote-debugging-port=0\n`;
  const { deps, calls } = fakePrograms({ before: 'ASN:0x0-0x111:\n', after: ['ASN:0x0-0x111:\n', 'ASN:0x0-0x111: ASN:0x0-0x222:\n'], ps });
  const run = await startViaLaunchServices(o, deps);
  assert.equal(run.pid, 4321);
  assert.equal(run.parentPid, 1);
  assert.equal(run.logPath, path.join(o.dataDir, 'logs', 'shell.log'));
  assert.ok(fs.existsSync(run.stdoutPath) && fs.existsSync(run.stderrPath), '输出文件先建好');
  assert.deepEqual(calls.filter((call) => call.startsWith('open ')), [['open', ...openArgs(o)].join(' ')]);
  assert.ok(calls.includes('lsappinfo info -only pid ASN:0x0-0x222:'));
  assert.ok(calls.includes('ps -o ppid=,command= -p 4321'));
  assert.ok(calls.filter((call) => call.startsWith('lsappinfo find')).every((call) => call === `lsappinfo find bundleid=${o.bundleId}`));
  assert.ok(!calls.some((call) => call.startsWith('lsappinfo list')), '不列别的应用');
});

test('[Z-497] 拉起失败：open 非零退出、一直没有新的、多出两个认不出、核对不过，都报错、不返回进程号', async () => {
  const o = options();
  await assert.rejects(startViaLaunchServices(o, fakePrograms({ before: '', after: [''], open: { code: 1, stdout: '', stderr: 'LSOpenURLsWithRole() failed' } }).deps), /open 没能拉起.*LSOpenURLsWithRole/);
  await assert.rejects(startViaLaunchServices(o, fakePrograms({ before: '', after: [''] }).deps, 1000), /没看到新的/);
  await assert.rejects(startViaLaunchServices(o, fakePrograms({ before: '', after: ['ASN:0x0-0x1: ASN:0x0-0x2:'] }).deps), /认不出/);
  const foreign = `  777 ${o.executable} --data-dir ${o.dataDir}\n`;
  await assert.rejects(startViaLaunchServices(o, fakePrograms({ before: '', after: ['ASN:0x0-0x1:'], ps: foreign }).deps), /不是 launchd.*没有动它/);
});
