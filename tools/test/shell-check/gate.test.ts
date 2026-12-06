import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { locateExecutable, parseCheckArgs } from '../../shell-check/app.js';
import { checkUserIdle, GATE_EXIT, isScreenLocked, judgeIdle, MIN_IDLE_SEC, parseIdleSeconds, watchUserReturn } from '../../shell-check/idle.js';
import { descendantsOf, parseProcessTable, terminate } from '../../shell-check/processes.js';
import { systemPrograms } from '../../shell-check/programs.js';
import { makeTempDir } from '../support.js';

const SECOND = 1e9;
const idleText = (ns: number): string => `+-o IOHIDSystem  <class IOHIDSystem>\n  | {\n  |   "HIDIdleTime" = ${ns}\n  | }\n`;
const UNLOCKED = '+-o Root  <class IORegistryEntry>\n  {\n    "IOKitBuildVersion" = "Darwin"\n  }\n';
const LOCKED = '+-o Root\n  {\n    "CGSSessionScreenIsLocked" = Yes\n  }\n';

test('[P1-24] 空闲闸：读 HIDIdleTime（纳秒）换成秒，多个取最小，没有就是 undefined', () => {
  assert.equal(parseIdleSeconds(idleText(301 * SECOND)), 301);
  assert.equal(parseIdleSeconds(`"HIDIdleTime" = ${900 * SECOND}\n"HIDIdleTime" = ${12 * SECOND}`), 12);
  assert.equal(parseIdleSeconds('没有这个键'), undefined);
});

test('[P1-24] 空闲闸：空闲够久且没锁才放行；差一秒、锁屏、读不到都不放行', () => {
  assert.deepEqual(judgeIdle(idleText(MIN_IDLE_SEC * SECOND), UNLOCKED), { ok: true, idleSec: MIN_IDLE_SEC });
  assert.equal(judgeIdle(idleText((MIN_IDLE_SEC - 1) * SECOND), UNLOCKED).ok, false);
  const locked = judgeIdle(idleText(9999 * SECOND), LOCKED);
  assert.ok(!locked.ok && locked.reason.includes('CGSSessionScreenIsLocked'));
  assert.equal(judgeIdle('', UNLOCKED).ok, false);
  assert.equal(isScreenLocked(UNLOCKED), false);
  assert.equal(GATE_EXIT, 3);
});

test('[P1-24] 指定现在跑：只有这个环境值让空闲闸放行且不读 ioreg；别的值或没设，空闲不够仍然不放行', async () => {
  const calls: string[] = [];
  const run = (_program: string, args: readonly string[]): Promise<string> => {
    calls.push(args.join(' '));
    return Promise.resolve(args.includes('IOHIDSystem') ? idleText(1 * SECOND) : UNLOCKED);
  };
  const blocked = await checkUserIdle(run, MIN_IDLE_SEC, {});
  assert.equal(blocked.ok, false);
  assert.ok(calls.length > 0);
  calls.length = 0;
  const named = await checkUserIdle(run, MIN_IDLE_SEC, { TEAM_AGENT_NAMED_RUN: '2026-11-15T10:42' });
  assert.deepEqual(named, { ok: true, idleSec: MIN_IDLE_SEC });
  assert.deepEqual(calls, []);
  const other = await checkUserIdle(run, MIN_IDLE_SEC, { TEAM_AGENT_NAMED_RUN: 'later' });
  assert.equal(other.ok, false);
});

test('[P1-24] 空闲闸：用注入的 ioreg 输出走完整条路径；ioreg 跑不起来按“不空闲”处理，调用的只有 ioreg 的两个只读查询', async () => {
  const calls: string[] = [];
  const verdict = await checkUserIdle((program, args) => {
    calls.push(`${path.basename(program)} ${args.join(' ')}`);
    return Promise.resolve(args.includes('IOHIDSystem') ? idleText(400 * SECOND) : UNLOCKED);
  });
  assert.deepEqual(verdict, { ok: true, idleSec: 400 });
  assert.deepEqual(calls, ['ioreg -c IOHIDSystem', 'ioreg -n Root -d1']);
  const broken = await checkUserIdle(() => Promise.reject(new Error('没有这个程序')));
  assert.ok(!broken.ok && broken.reason.includes('不起窗口'));
});

test('[P1-24] 进程表：只算起点的子孙，不碰兄弟和无关进程', () => {
  const table = parseProcessTable('  1     0\n 10     1\n 11    10\n 12    11\n 20     1\n 21    20\n乱码行\n');
  assert.deepEqual(descendantsOf(10, table), [11, 12]);
  assert.deepEqual(descendantsOf(99, table), []);
});

test('[P1-24] 收尾：先 SIGTERM，宽限期内退出的不再补 SIGKILL；赖着不走的补 SIGKILL', async () => {
  const sent: string[] = [];
  const dead = new Set<number>();
  const result = await terminate([1, 2], 300, {
    signal: (pid, signal) => {
      sent.push(`${signal}:${pid}`);
      if (pid === 1 || signal === 'SIGKILL') dead.add(pid);
    },
    alive: (pid) => !dead.has(pid),
    sleep: () => Promise.resolve(),
  });
  assert.deepEqual(sent, ['SIGTERM:1', 'SIGTERM:2', 'SIGKILL:2']);
  assert.deepEqual(result, []);
});

test('[P1-24] 参数：list 不要 --app；别的检查要；多余参数和缺检查名都不通过', () => {
  assert.ok(parseCheckArgs(['list']).ok);
  assert.ok(!parseCheckArgs(['page']).ok);
  const ok = parseCheckArgs(['page', '--app', 'out/app/Product.app', '--camera']);
  assert.ok(ok.ok && ok.args.camera && path.isAbsolute(ok.args.app ?? ''));
  assert.ok(!parseCheckArgs([]).ok);
  assert.ok(!parseCheckArgs(['page', 'extra', '--app', 'x']).ok);
  assert.ok(!parseCheckArgs(['page', '--app', 'x', '--nope']).ok);
});

test('[P1-24] 定位主程序：Contents/MacOS 里恰有一个文件才行', () => {
  const root = makeTempDir('locate');
  const macos = path.join(root, 'A.app', 'Contents', 'MacOS');
  fs.mkdirSync(macos, { recursive: true });
  assert.ok(!locateExecutable(path.join(root, 'A.app')).ok);
  fs.writeFileSync(path.join(macos, 'Product'), '');
  assert.deepEqual(locateExecutable(path.join(root, 'A.app')), { ok: true, executable: path.join(macos, 'Product') });
  fs.writeFileSync(path.join(macos, 'Other'), '');
  assert.ok(!locateExecutable(path.join(root, 'A.app')).ok);
  assert.ok(!locateExecutable(path.join(root, '没有.app')).ok);
});

test('[P1-24] 用户回来：空闲掉到 20 秒以下就调一次 onReturn；一直空闲不调；停止函数之后不再看', async () => {
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  let idleNs = 400 * SECOND;
  let reads = 0;
  const run = (_program: string, args: readonly string[]): Promise<string> => {
    if (args.includes('IOHIDSystem')) reads += 1;
    return Promise.resolve(args.includes('IOHIDSystem') ? idleText(idleNs) : UNLOCKED);
  };
  const reasons: string[] = [];
  const stop = watchUserReturn((reason) => reasons.push(reason), run, 10);
  try {
    await sleep(60);
    assert.deepEqual(reasons, []);
    idleNs = 3 * SECOND;
    await sleep(80);
    assert.equal(reasons.length, 1);
    assert.match(reasons.join('\n'), /键盘或鼠标/);
    const readsAfter = reads;
    stop();
    await sleep(50);
    assert.equal(reads, readsAfter);
  } finally {
    stop();
  }
});

test('[P1-24][Z-497] 系统程序清单只有 ioreg、ps、hdiutil、open、lsappinfo 和 PATH：没有会弹授权框的 screencapture、osascript；open 只为经启动服务拉起本产品', () => {
  const programs = systemPrograms();
  assert.deepEqual(Object.keys(programs).sort(), ['hdiutil', 'ioreg', 'lsappinfo', 'open', 'path', 'ps']);
  for (const value of Object.values(programs)) assert.ok(!/screencapture|osascript/.test(value), value);
  assert.equal(path.basename(programs.open), 'open');
  assert.equal(path.basename(programs.lsappinfo), 'lsappinfo');
});
