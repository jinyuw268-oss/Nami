// ST-1.11 2-layer inspection (12 § 4.5, 11 § 8.4, 10 § 11): pillar data.
// Not implemented lsof No outside, no windows, no.Product.app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { connect } from 'node:net';
import { test } from 'node:test';
import type { Clock } from '@product/contracts';
import { item } from '../../accept/items/stage-1/ST-1.11.js';
import { assessOutbound, locateOutboundScript, OUTBOUND_SCRIPT } from '../../accept/support/outbound-gate.js';
import { repoRoot } from '../../check/lib/files.js';
import { GATE_EXIT, MIN_IDLE_SEC } from '../../shell-check/idle.js';
import {
  runOutboundCheck, sampleProcessTree, startRecordingProxy, main,
  type OutboundDeps, type RecordingProxy,
} from '../../shell-check/outbound.js';
import { makeTempDir, writeFiles } from '../support.js';

const SECOND = 1e9;
const idleText = (ns: number): string => `+-o IOHIDSystem  <class IOHIDSystem>\n  | {\n  |   "HIDIdleTime" = ${ns}\n  | }\n`;
const UNLOCKED = '+-o Root  <class IORegistryEntry>\n  {\n    "IOKitBuildVersion" = "Darwin"\n  }\n';
const LOCKED = '+-o Root\n  {\n    "CGSSessionScreenIsLocked" = Yes\n  }\n';
const LSOF = 'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\nother 9 we 15u IPv4 0x1 0t0 TCP 10.0.0.8:40000->203.0.113.9:443 (ESTABLISHED)\nProduct 42 we 16u IPv4 0x2 0t0 TCP 127.0.0.1:40001->203.0.113.10:443 (ESTABLISHED)\nProduct 42 we 18u IPv6 0x4 0t0 TCP [::1]:40002->[2001:db8::10]:443 (ESTABLISHED)\nProduct 42 we 17u IPv4 0x3 0t0 TCP *:4010 (LISTEN)';

const SUMMARY = '记录代理的目标主机：fixture.test\n取样的目标主机：2001:db8::10、203.0.113.10\n两层都只有测试服务商：';

function sendRequest(port: number, head: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port }, () => { socket.end(head); });
    socket.resume();
    socket.on('end', () => { resolve(); });
    socket.on('error', reject);
  });
}

function clockOf(sleeps: number[]): Clock {
  return { now: () => 0, sleep: (ms) => { sleeps.push(ms); return Promise.resolve(); } };
}

function harness(idleNs: number, root: string, summaryPath: string, providers: readonly string[]): {
  deps: OutboundDeps;
  bag: { proxy: number; window: number; sample: number; programs: string[]; sleeps: number[] };
} {
  const bag = { proxy: 0, window: 0, sample: 0, programs: [] as string[], sleeps: [] as number[] };
  const deps: OutboundDeps = {
    runProgram: (program, args) => {
      bag.programs.push(`${path.basename(program)} ${args.join(' ')}`);
      return Promise.resolve(args.includes('IOHIDSystem') ? idleText(idleNs) : root);
    },
    clock: clockOf(bag.sleeps),
    sample: () => { bag.sample += 1; return Promise.resolve(LSOF); },
    testProviders: providers,
    sampleCount: 2,
    summaryPath,
    treePids: [42],
    startProxy: () => { bag.proxy += 1; return Promise.reject(new Error('不该起代理')); },
    launchWindow: () => { bag.window += 1; },
    out: () => undefined,
  };
  return { deps, bag };
}

test('[ST-1.11] 空闲不满 300 秒：退出码 3，不起记录代理，不起窗口，不取样', async () => {
  const dir = makeTempDir('outbound-idle');
  const summaryPath = path.join(dir, 'summary.txt');
  const used = harness((MIN_IDLE_SEC - 1) * SECOND, UNLOCKED, summaryPath, ['fixture.test']);
  const code = await runOutboundCheck(used.deps);
  assert.equal(code, GATE_EXIT);
  assert.equal(used.bag.proxy, 0);
  assert.equal(used.bag.window, 0);
  assert.equal(used.bag.sample, 0);
  assert.equal(used.bag.sleeps.length, 0);
  assert.deepEqual(used.bag.programs, ['ioreg -c IOHIDSystem', 'ioreg -n Root -d1']);
  assert.equal(fs.existsSync(summaryPath), false);
});

test('[ST-1.11] 屏幕锁着：退出码 3，不起记录代理，不起窗口', async () => {
  const dir = makeTempDir('outbound-lock');
  const summaryPath = path.join(dir, 'summary.txt');
  const used = harness(9999 * SECOND, LOCKED, summaryPath, ['fixture.test']);
  const lines: string[] = [];
  const code = await runOutboundCheck({ ...used.deps, out: (line) => { lines.push(line); } });
  assert.equal(code, GATE_EXIT);
  assert.equal(used.bag.proxy, 0);
  assert.equal(used.bag.window, 0);
  assert.match(lines.join('\n'), /CGSSessionScreenIsLocked/);
  assert.match(lines.join('\n'), /什么都没起/);
  assert.equal(fs.existsSync(summaryPath), false);
});

async function runWithProxy(providers: readonly string[], summaryPath: string): Promise<{ code: number; window: number; programs: string[]; sleeps: number[] }> {
  const bag = { window: 0, programs: [] as string[], sleeps: [] as number[], sent: false, port: 0 };
  const code = await runOutboundCheck({
    runProgram: (program, args) => {
      bag.programs.push(`${path.basename(program)} ${args.join(' ')}`);
      return Promise.resolve(args.includes('IOHIDSystem') ? idleText(MIN_IDLE_SEC * SECOND) : UNLOCKED);
    },
    clock: clockOf(bag.sleeps),
    sample: async () => {
      if (!bag.sent) {
        bag.sent = true;
        await sendRequest(bag.port, 'CONNECT fixture.test:443 HTTP/1.1\r\nHost: fixture.test:443\r\n\r\n');
      }
      return LSOF;
    },
    testProviders: providers,
    sampleCount: 2,
    summaryPath,
    treePids: [42],
    startProxy: async () => {
      const proxy: RecordingProxy = await startRecordingProxy();
      bag.port = proxy.port;
      return proxy;
    },
    launchWindow: () => { bag.window += 1; },
    out: () => undefined,
  });
  return { code, window: bag.window, programs: bag.programs, sleeps: bag.sleeps };
}

test('[ST-1.11] 空闲够且没锁：汇总列出记录代理和取样里的目标主机，进程树外的地址不进去', async () => {
  const summaryPath = path.join(makeTempDir('outbound-ok'), 'summary.txt');
  const ran = await runWithProxy(['fixture.test', '203.0.113.10', '2001:db8::10'], summaryPath);
  assert.equal(ran.code, 0);
  assert.equal(ran.window, 0);
  assert.deepEqual(ran.programs, ['ioreg -c IOHIDSystem', 'ioreg -n Root -d1']);
  assert.deepEqual(ran.sleeps, [1000]);
  assert.equal(fs.readFileSync(summaryPath, 'utf8'), `${SUMMARY}是\n`);
});

test('[ST-1.11] 取样里有测试服务商以外的主机：汇总照实列出，并写明不是都落在测试服务商', async () => {
  const summaryPath = path.join(makeTempDir('outbound-foreign'), 'summary.txt');
  const ran = await runWithProxy(['fixture.test'], summaryPath);
  assert.equal(ran.code, 0);
  assert.equal(ran.window, 0);
  assert.equal(fs.readFileSync(summaryPath, 'utf8'), `${SUMMARY}否\n`);
});

const HEADER_ONLY = 'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\n';

async function runCaptured(summaryPath: string, providers: readonly string[], sampleText: string, send: boolean): Promise<string> {
  let port = 0;
  let sent = false;
  await runOutboundCheck({
    runProgram: (_program, args) => Promise.resolve(args.includes('IOHIDSystem') ? idleText(MIN_IDLE_SEC * SECOND) : UNLOCKED),
    clock: clockOf([]),
    sample: async () => {
      if (send && !sent) {
        sent = true;
        await sendRequest(port, 'CONNECT fixture.test:443 HTTP/1.1\r\nHost: fixture.test:443\r\n\r\n');
      }
      return sampleText;
    },
    testProviders: providers,
    sampleCount: 1,
    summaryPath,
    treePids: [42],
    startProxy: async () => {
      const proxy: RecordingProxy = await startRecordingProxy();
      port = proxy.port;
      return proxy;
    },
    launchWindow: () => undefined,
    out: () => undefined,
  });
  return fs.readFileSync(summaryPath, 'utf8');
}

test('[ST-1.11] 记录代理没有任何目标主机：即使取样里的地址都在测试服务商里，也不能写成是', async () => {
  const summaryPath = path.join(makeTempDir('outbound-empty-proxy'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test', '203.0.113.10', '2001:db8::10'], LSOF, false);
  assert.match(text, /记录代理的目标主机：（无）/);
  assert.match(text, /两层都只有测试服务商：否/);
});

test('[ST-1.11] 记录代理和取样都是空列表：不能写成两层都只有测试服务商', async () => {
  const summaryPath = path.join(makeTempDir('outbound-empty-both'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test'], HEADER_ONLY, false);
  assert.equal(text, '记录代理的目标主机：（无）\n取样的目标主机：（无）\n两层都只有测试服务商：否\n');
});

test('[ST-1.11] 取样是空列表：记录代理里只有测试服务商也不能写成是', async () => {
  const summaryPath = path.join(makeTempDir('outbound-empty-sample'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test'], HEADER_ONLY, true);
  assert.match(text, /记录代理的目标主机：fixture\.test/);
  assert.match(text, /取样的目标主机：（无）/);
  assert.match(text, /两层都只有测试服务商：否/);
});

const PROXY_SELF = 'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\nProduct 42 we 16u IPv4 0x2 0t0 TCP 10.0.0.2:40001->127.0.0.1:9 (ESTABLISHED)\n';
const PROXY_SELF_AND_OTHER = `${PROXY_SELF}Product 42 we 17u IPv4 0x3 0t0 TCP 10.0.0.2:40002->198.51.100.9:443 (ESTABLISHED)\n`;

test('[ST-1.11] 只有连到记录代理自身地址时，取样不算出现了外部主机', async () => {
  const summaryPath = path.join(makeTempDir('outbound-proxy-self'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test'], PROXY_SELF, true);
  assert.match(text, /记录代理的目标主机：fixture\.test/);
  assert.match(text, /取样的目标主机：127\.0\.0\.1/);
  assert.match(text, /两层都只有测试服务商：是/);
});

test('[ST-1.11] 取样里除了代理自身地址还有别的非测试服务商：仍然是否', async () => {
  const summaryPath = path.join(makeTempDir('outbound-proxy-self-other'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test'], PROXY_SELF_AND_OTHER, true);
  assert.match(text, /取样的目标主机：127\.0\.0\.1、198\.51\.100\.9/);
  assert.match(text, /两层都只有测试服务商：否/);
});

test('[ST-1.11] 记录代理是空的，取样只有代理自身地址：不能写成是', async () => {
  const summaryPath = path.join(makeTempDir('outbound-empty-proxy-self'), 'summary.txt');
  const text = await runCaptured(summaryPath, ['fixture.test'], PROXY_SELF, false);
  assert.match(text, /记录代理的目标主机：（无）/);
  assert.match(text, /取样的目标主机：127\.0\.0\.1/);
  assert.match(text, /两层都只有测试服务商：否/);
});

test('[ST-1.11] 取样命令行是 lsof -i -n -P，交给注入的运行器，不在本机执行', async () => {
  const calls: string[] = [];
  const text = await sampleProcessTree((program, args) => {
    calls.push(`${path.basename(program)} ${args.join(' ')}`);
    return Promise.resolve('桩\n');
  });
  assert.deepEqual(calls, ['lsof -i -n -P']);
  assert.equal(text, '桩\n');
});
test('[ST-1.11] 参数不全就退出，不去查空闲', async () => {
  const lines: string[] = [];
  let idleChecks = 0;
  const code = await main([], (line) => { lines.push(line); }, () => {
    idleChecks += 1;
    return Promise.reject(new Error('不该查空闲'));
  });
  assert.equal(code, 2);
  assert.equal(idleChecks, 0);
  assert.match(lines.join('\n'), /--summary/);
});
function ctx(root: string): { root: string; stage: 1; profile: 'local'; evidenceDir: string; log: () => undefined } {
  return { root, stage: 1, profile: 'local', evidenceDir: 'out/x', log: () => undefined };
}

function rootWithScript(): string {
  const root = makeTempDir('outbound-script');
  writeFiles(root, { [OUTBOUND_SCRIPT]: '// 桩：条目只确认这个文件在，不起代理、不取样\n' });
  return root;
}

test('[ST-1.11] 验收条目能在仓库根找到 outbound.ts', () => {
  const found = locateOutboundScript(repoRoot);
  assert.equal(found, path.join(repoRoot, OUTBOUND_SCRIPT));
  assert.equal(fs.existsSync(found ?? ''), true);
});

test('[ST-1.11] 根目录没有脚本：没运行，说明找不到，不报通过', async () => {
  assert.equal(item.kind, 'semi');
  const result = await item.run?.(ctx(makeTempDir('outbound-noscript')));
  assert.equal(result?.status, 'not_run');
  assert.match(result?.notes.join('') ?? '', /没运行：等 \S/);
  assert.match(result?.notes.join('') ?? '', /找不到/);
  assert.match(result?.notes.join('') ?? '', /outbound\.ts/);
});

test('[ST-1.11] 验收仍报没运行：脚本已在，仍等打包并且等人看汇总，不报通过', async () => {
  assert.equal(item.kind, 'semi');
  const result = await item.run?.(ctx(rootWithScript()));
  assert.equal(result?.status, 'not_run');
  assert.match(result?.notes.join('') ?? '', /没运行：等.*等人看汇总.*outbound\.ts.*不算通过/);
});

function gatePaths(): { script: string; app: string } {
  const root = makeTempDir('outbound-gate');
  return { script: path.join(root, OUTBOUND_SCRIPT), app: path.join(root, 'Product.app') };
}

test('[ST-1.11] 脚本在、没打包：不去查空闲，不起捕获', async () => {
  let idle = 0;
  let started = 0;
  const paths = gatePaths();
  const result = await assessOutbound({
    locateScript: () => paths.script,
    locatePackage: () => undefined,
    checkIdle: () => { idle += 1; return Promise.reject(new Error('没打包不该查空闲')); },
    startCapture: () => { started += 1; return Promise.reject(new Error('不该起捕获')); },
  });
  assert.equal(result.status, 'not_run');
  assert.equal(idle, 0);
  assert.equal(started, 0);
  assert.match(result.note, /没运行：等.*等人看汇总.*outbound\.ts.*不算通过/);
});

test('[ST-1.11] 有包但空闲不够：没运行，不起捕获，不报通过', async () => {
  let started = 0;
  const paths = gatePaths();
  const result = await assessOutbound({
    locateScript: () => paths.script,
    locatePackage: () => ({ app: paths.app }),
    checkIdle: () => Promise.resolve({ ok: false, reason: '用户 12 秒前还在动键盘或鼠标（要求空闲至少 300 秒），不起窗口' }),
    startCapture: () => { started += 1; return Promise.resolve(); },
  });
  assert.equal(result.status, 'not_run');
  assert.equal(started, 0);
  assert.match(result.note, /没运行：等 \S/);
  assert.match(result.note, /12 秒前/);
  assert.match(result.note, /outbound\.ts/);
  assert.match(result.note, /不算通过/);
});

test('[ST-1.11] 空闲够且有包：仍没运行，等人看汇总，不起捕获', async () => {
  let started = 0;
  const paths = gatePaths();
  const result = await assessOutbound({
    locateScript: () => paths.script,
    locatePackage: () => ({ app: paths.app }),
    checkIdle: () => Promise.resolve({ ok: true, idleSec: 400 }),
    startCapture: () => { started += 1; return Promise.resolve(); },
  });
  assert.equal(result.status, 'not_run');
  assert.equal(started, 0);
  assert.match(result.note, /没运行：等 \S/);
  assert.match(result.note, /汇总/);
  assert.match(result.note, /不算通过/);
});
