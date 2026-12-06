// HelperSandboxLauncher 对真辅助程序：起的是真的、受沙箱限制的子进程（目标是 node 自己）。
// 只做不弹系统授权框的事：工作文件夹和数据目录都在 out/tmp/ 下，不碰文稿、桌面、下载，不控制别的应用，不用钥匙串（那些归现场实验）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LaunchRequest, RunResult, SandboxedProcess, SandboxPolicy } from '@product/contracts';
import type { AgentId, RunId, ToolCallId } from '@product/protocol';
import { FakeClock, SeededIds, ensureRealHelper, trackPid } from '@product/testkit';
import { DEFAULT_DRAIN_MS, HelperSandboxLauncher, SandboxSetupError } from '../src/sandbox/index.js';
import { readStartedMarker } from '../src/sandbox/marker.js';
import { tempDir } from './support/fixtures.js';

const helperPath = ensureRealHelper();
const NODE = process.execPath;

interface Env {
  launcher: HelperSandboxLauncher;
  clock: FakeClock;
  workspace: string;
  dataDir: string;
  other: string;
  nextRunId(): RunId;
  policy(change?: Partial<SandboxPolicy>): SandboxPolicy;
  request(script: string, change?: Partial<LaunchRequest>): LaunchRequest;
  cleanup(): void;
}

function setup(options: { graceMs?: number; helper?: string } = {}): Env {
  const ws = tempDir('hl-ws');
  const data = tempDir('hl-data');
  const other = tempDir('hl-other');
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 7, clock });
  const launcher = new HelperSandboxLauncher({
    helperPath: options.helper ?? helperPath, dataDir: data.dir, servicePid: process.pid, clock, ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
  });
  const policy = (change: Partial<SandboxPolicy> = {}): SandboxPolicy => ({
    v: 1, read: { mode: 'all_except', deny: [] }, write: [{ path: ws.dir, subtree: true }], net: { mode: 'none' }, exec: { mode: 'any' }, ...change,
  });
  return {
    launcher, clock, workspace: ws.dir, dataDir: data.dir, other: other.dir, nextRunId: () => ids.next('run'), policy,
    request: (script, change = {}) => ({
      runId: ids.next('run'), program: NODE, args: ['-e', script], cwd: ws.dir, sandbox: 'enforce', policy: policy(), env: {}, stdio: 'command',
      subject: { kind: 'tool_call', toolCallId: 'tcl_1' as ToolCallId, agentId: 'agt_1' as AgentId }, ...change,
    }),
    cleanup: () => { ws.cleanup(); data.cleanup(); other.cleanup(); },
  };
}

interface Finished { result: RunResult; stdout: string; stderr: string }

async function text(source: AsyncIterable<Uint8Array>): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of source) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString('utf8');
}

async function finish(process: SandboxedProcess): Promise<Finished> {
  const [stdout, stderr, ended] = await Promise.all([text(process.stdout), text(process.stderr), process.exited]);
  assert.ok(ended.kind === 'exited', ended.kind === 'setup_failed' ? ended.error.message : '');
  return { result: ended, stdout, stderr };
}

async function run(env: Env, request: LaunchRequest): Promise<Finished> {
  return finish(await env.launcher.launch(request));
}

/** 这个进程号还活着吗（信号 0 只探测，不送信号）。 */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // 预期失败：ESRCH，进程已经不在了
    return false;
  }
}

/**
 * 逃出进程组的后代的收拾：只杀自己起的（进程号由父进程在 spawn 之后同步写进文件，不依赖输出管道、不依赖结果），
 * detached 的后代自成一个进程组（组号就是它的进程号），按组杀；杀完等到系统里真的没了再返回。
 */
async function reapDaemon(pidFile: string): Promise<number | undefined> {
  if (!fs.existsSync(pidFile)) return undefined;
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  if (!Number.isInteger(pid) || pid <= 1) return undefined;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // 预期失败：组已经没了；退回按进程号杀，再不行就是已经不在
    if (alive(pid)) process.kill(pid, 'SIGKILL');
  }
  // 不按时间等：每轮让出事件循环、探测一次；真等不到由 node --test 的单条超时收场
  while (alive(pid)) await new Promise<void>((resolve) => { setImmediate(resolve); });
  return pid;
}

// 兜底：测试进程被硬杀、来不及收拾时，后代自己在这么久之后退出（只是安全网，正常路径由 reapDaemon 收拾）
const DAEMON_SELF_EXIT_MS = 90_000;

test('[06b-6.1] probe：真辅助程序报本机支持什么，格式过校验', async () => {
  const env = setup();
  try {
    const support = await env.launcher.probe();
    assert.match(support.mechanism, /^sandbox-exec\//);
    assert.deepEqual(support.netModes, ['none', 'proxy']);
    assert.equal(support.writeDeny, true);
    assert.equal(typeof support.userTempDir, 'string');
  } finally { env.cleanup(); }
});

test('[06b-6.2][06b-6.4] 带沙箱运行：输出原样到、退出码、结果取自结果文件，用完删掉这次的结果目录', async () => {
  const env = setup();
  try {
    const request = env.request('process.stdout.write("out-line\\n"); process.stderr.write("err-line\\n"); require("fs").writeFileSync("made.txt", "x"); process.exit(3)');
    const found = await run(env, request);
    assert.equal(found.stdout, 'out-line\n');
    assert.equal(found.stderr, 'err-line\n');
    assert.deepEqual([found.result.exitCode, found.result.signal, found.result.killed, found.result.sandbox], [3, null, 'no', 'enforce']);
    assert.deepEqual([found.result.reaped, found.result.leftovers, found.result.denials], [0, [], []]);
    assert.equal(fs.readFileSync(path.join(env.workspace, 'made.txt'), 'utf8'), 'x');
    assert.equal(fs.existsSync(path.join(env.dataDir, 'exec', 'runs', request.runId)), false);
  } finally { env.cleanup(); }
});

test('[06-4.2] 策略真的生效：工作文件夹外写不进去（第 1 档系统错误），里面写得进', async () => {
  const env = setup();
  try {
    const outside = path.join(env.other, 'no.txt');
    const found = await run(env, env.request(`try { require("fs").writeFileSync(${JSON.stringify(outside)}, "x"); } catch (error) { process.stderr.write(String(error.code)); process.exit(9); }`));
    assert.equal(found.result.exitCode, 9);
    assert.match(found.stderr, /EPERM|EACCES/);
    assert.equal(fs.existsSync(outside), false);
  } finally { env.cleanup(); }
});

test('[06-4.2] writeDeny 真的生效：可写范围里的受保护子目录写不进去', async () => {
  const env = setup();
  try {
    const guarded = path.join(env.workspace, '.guard');
    fs.mkdirSync(guarded);
    const request = env.request(`try { require("fs").writeFileSync(${JSON.stringify(path.join(guarded, 'f'))}, "x"); } catch (error) { process.exit(9); }`, {
      policy: env.policy({ writeDeny: [{ path: guarded, subtree: true }] }),
    });
    assert.equal((await run(env, request)).result.exitCode, 9);
    assert.deepEqual(fs.readdirSync(guarded), []);
  } finally { env.cleanup(); }
});

test('[06b-6.2] 标准输入：说明那一行之后的字节原样交给目标，写完即关', async () => {
  const env = setup();
  try {
    const found = await run(env, env.request('let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(s.toUpperCase()))', { stdin: new TextEncoder().encode('你好 abc') }));
    assert.equal(found.stdout, '你好 ABC');
    assert.equal(found.result.exitCode, 0);
  } finally { env.cleanup(); }
});

test('[Z-236] sandbox none：不带策略也能跑，结果里标 none', async () => {
  const env = setup();
  try {
    const request = env.request('process.stdout.write("free")', { sandbox: 'none' });
    delete request.policy;
    const found = await run(env, request);
    assert.deepEqual([found.stdout, found.result.sandbox, found.result.exitCode], ['free', 'none', 0]);
  } finally { env.cleanup(); }
});

test('[06-4.5] stop：先请它退出（graceful），不响应的在宽限后强杀（forced）', async () => {
  const env = setup({ graceMs: 400 });
  try {
    const polite = await env.launcher.launch(env.request('console.log("up"); setInterval(()=>{}, 1000)'));
    const output = polite.stdout[Symbol.asyncIterator]();
    assert.equal(Buffer.from((await output.next()).value ?? new Uint8Array()).toString('utf8'), 'up\n');
    await polite.stop();
    const gentle = await polite.exited;
    assert.ok(gentle.kind === 'exited');
    assert.deepEqual([gentle.killed, gentle.signal], ['graceful', 'SIGTERM']);

    const stubborn = await env.launcher.launch(env.request('process.on("SIGTERM",()=>{}); console.log("up"); setInterval(()=>{}, 1000)'));
    const stubbornOutput = stubborn.stdout[Symbol.asyncIterator]();
    await stubbornOutput.next();
    const started = await readStartedMarker(env.dataDir, stubborn.runId);
    assert.equal(started.state, 'ok');
    const targetPid = started.state === 'ok' ? started.marker.pid : 0;
    // 测试进程被硬杀时 finally 不跑；独立收尾进程记下这个会忽略 SIGTERM 的目标，管道断了再收。
    await trackPid(targetPid, 'helper-launcher SIGTERM fixture');
    await stubborn.stop();
    const forced = await stubborn.exited;
    assert.ok(forced.kind === 'exited');
    assert.deepEqual([forced.killed, forced.signal], ['forced', 'SIGKILL']);
    assert.equal(alive(targetPid), false, '忽略 SIGTERM 的目标结束后不能留下');
  } finally { env.cleanup(); }
});

test('[06b-6.2][Z-401] 宽限在启动时定：请求里的 graceMs 进启动说明，优先于启动器的默认；都没给取 3000', async () => {
  // 替身辅助程序：把启动说明那一行存成文件就退出（没有结果文件，所以进程按启动失败收尾）；只看说明里写了什么
  const stub = tempDir('hl-stub');
  const script = path.join(stub.dir, 'helper.sh');
  fs.writeFileSync(script, '#!/bin/sh\nhead -n 1 > "$(dirname "$0")/spec.json"\n', { mode: 0o755 });
  const env = setup({ helper: script, graceMs: 700 });
  const plain = setup({ helper: script });
  try {
    const specOf = async (found: Env, request: LaunchRequest): Promise<{ graceMs?: number }> => {
      const ended = await (await found.launcher.launch(request)).exited;
      assert.equal(ended.kind, 'setup_failed', '替身没有写结果文件');
      const match = /"graceMs":(\d+)/.exec(fs.readFileSync(path.join(stub.dir, 'spec.json'), 'utf8'));
      return match?.[1] === undefined ? {} : { graceMs: Number(match[1]) };
    };
    assert.deepEqual(await specOf(env, env.request('0', { graceMs: 250 })), { graceMs: 250 }, '请求里给了：用请求的');
    assert.deepEqual(await specOf(env, env.request('0')), { graceMs: 700 }, '请求没给：用启动器的默认');
    assert.deepEqual(await specOf(plain, plain.request('0')), { graceMs: 3000 }, '都没给：3000');
  } finally { env.cleanup(); plain.cleanup(); stub.cleanup(); }
});

test('[06-4.5] 逃出进程组的后代攥着输出管道：包装进程退出后再等 drainMs 就收尾，leftovers 只报告；后代按组清掉且确认没有残留', async () => {
  const env = setup();
  const pidFile = path.join(env.workspace, 'daemon.pid');
  let daemon: number | undefined;
  try {
    const script = [
      'const { spawn } = require("child_process");',
      `const d = spawn(process.execPath, ["-e", "setTimeout(()=>process.exit(0),${DAEMON_SELF_EXIT_MS}); setInterval(()=>{},1000)"], { detached: true, stdio: ["ignore", "inherit", "inherit"] });`,
      `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(d.pid));`,
      'process.exit(0);',
    ].join('');
    const process_ = await env.launcher.launch(env.request(script));
    const done = finish(process_);
    let settled = false;
    // 不等：只记下 finish 有没有结束，下面按“结束了”或“启动器排了 drainMs 的等待”两者先到的收尾
    void done.then(() => { settled = true; }, () => { settled = true; });
    while (!settled && env.clock.pending() === 0) await new Promise<void>((resolve) => { setImmediate(resolve); });
    const waiting = env.clock.pending();
    if (waiting > 0) await env.clock.advance(DEFAULT_DRAIN_MS);
    const found = await done;
    assert.equal(waiting, 1, '输出管道没结束，启动器在等 drainMs');
    assert.equal(found.result.exitCode, 0);
  } finally {
    // 不管上面成败都收拾：只杀自己起的那个后代的进程组
    daemon = await reapDaemon(pidFile);
    env.cleanup();
  }
  assert.ok(daemon !== undefined, '后代的进程号该已记下');
  assert.equal(alive(daemon), false, '后代不能留在系统里');
});

test('[06b-6.4][Z-401] 启动失败：setupError 是 exited 里的一种结果 setup_failed（带 SandboxSetupError 和包装进程给的码），exited 不拒绝，不退回不加规则运行', async () => {
  const env = setup();
  try {
    const notReal = env.request('0', { policy: env.policy({ write: [{ path: `${env.workspace}/../x`, subtree: true }] }) });
    const badSpec = await (await env.launcher.launch(notReal)).exited;
    assert.ok(badSpec.kind === 'setup_failed');
    assert.ok(badSpec.error instanceof SandboxSetupError && badSpec.error.code === 'bad_spec');
    const missing = env.request('0', { program: path.join(env.workspace, 'nope') });
    const spawnFailed = await (await env.launcher.launch(missing)).exited;
    assert.ok(spawnFailed.kind === 'setup_failed');
    assert.ok(spawnFailed.error instanceof SandboxSetupError && spawnFailed.error.code === 'spawn_failed');
    const secondGoes = env.request('process.stdout.write("still works")');
    assert.equal((await run(env, secondGoes)).stdout, 'still works');
  } finally { env.cleanup(); }
});

test('[06b-6.4][Z-401] 每个 exited 都有人接：启动失败时没人等 exited，也不冒出未处理的拒绝（那会让本机服务整个退出）', async () => {
  const env = setup();
  const unhandled: unknown[] = [];
  const listener = (reason: unknown): void => { unhandled.push(reason); };
  process.on('unhandledRejection', listener);
  try {
    const dropped = await env.launcher.launch(env.request('0', { program: path.join(env.workspace, 'nope') }));
    // stop 等的是 exited 落定；除此之外没有任何人接 exited。exited 本身永不拒绝，启动失败是它的一种结果
    await dropped.stop();
    assert.equal((await dropped.exited).kind, 'setup_failed');
    for (let turn = 0; turn < 20; turn += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', listener);
    env.cleanup();
  }
});

test('[06b-6.2] enforce 不带策略、none 带策略：launch 直接拒绝；找不到辅助程序：spawn_failed', async () => {
  const env = setup();
  const lost = setup({ helper: 'no-such-helper-binary' });
  try {
    const bare = env.request('0');
    delete bare.policy;
    await assert.rejects(env.launcher.launch(bare), (error) => error instanceof SandboxSetupError && error.code === 'bad_spec');
    await assert.rejects(env.launcher.launch(env.request('0', { sandbox: 'none' })), (error) => error instanceof SandboxSetupError && error.code === 'bad_spec');
    await assert.rejects(lost.launcher.launch(lost.request('0')), (error) => error instanceof SandboxSetupError && error.code === 'spawn_failed');
  } finally { env.cleanup(); lost.cleanup(); }
});

test('[06-3.2] channel：标准输入长期开着，按行来回；关掉输入后目标自己退出', async () => {
  const env = setup();
  try {
    const process_ = await env.launcher.launch(env.request('require("readline").createInterface({input: process.stdin}).on("line", l => console.log("echo:" + l))', { stdio: 'channel' }));
    const input = process_.stdin;
    assert.ok(input !== undefined);
    const writer = input.getWriter();
    const output = process_.stdout[Symbol.asyncIterator]();
    await writer.write(new TextEncoder().encode('one\n'));
    assert.equal(Buffer.from((await output.next()).value ?? new Uint8Array()).toString('utf8'), 'echo:one\n');
    await writer.write(new TextEncoder().encode('two\n'));
    assert.equal(Buffer.from((await output.next()).value ?? new Uint8Array()).toString('utf8'), 'echo:two\n');
    await writer.close();
    const ended = await process_.exited;
    assert.ok(ended.kind === 'exited');
    assert.equal(ended.exitCode, 0);
  } finally { env.cleanup(); }
});
