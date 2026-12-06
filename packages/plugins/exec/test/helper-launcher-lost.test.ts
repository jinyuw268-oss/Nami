// The packaging process is gone.06b Section 6.4: started.json Four readings, and no later check-up process numbers, start-up time, then take in orphans.
// The auxiliary program is backed by script: it reads the startup instructions, runs the files in the catalogue by script, leaves (or does not leave) an orphan in a self-contained process group, then exits. It does not enter the real sandbox.
// All waiting is state (process is gone, results are out); fake clocks are used to push the width and drain in the starter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LaunchRequest, RunExit, SandboxPolicy } from '@product/contracts';
import { parseJson, type AgentId, type ToolCallId } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { HelperSandboxLauncher, SandboxSetupError, startedMarkerSchema, type ProcessProbe } from '../src/sandbox/index.js';
import { tempDir } from './support/fixtures.js';

type Script = 'orphan-matching' | 'orphan-stale-start' | 'orphan-gone' | 'garbage-marker' | 'marker-and-result' | 'tmp-marker-only' | 'nothing';

/** Is the process number still alive?*/
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Expected failure: ESRCH The process is gone.
    return false;
  }
}

/** now It's the time of the fake clock in the test: the mark.startedAt The same clock that checks with the trigger, without touching the real wall clock.*/
function fakeHelper(dir: string, script: Script, now: number): string {
  const file = path.join(dir, 'fake-helper');
  const source = `#!${process.execPath}
const fs = process.getBuiltinModule('node:fs');
const cp = process.getBuiltinModule('node:child_process');
const script = ${JSON.stringify(script)};
const now = ${now};
if (process.argv[2] !== 'sandbox-run') process.exit(2);
let text = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { text += chunk; if (text.includes('\\n')) go(); });
let started = false;
function go() {
  if (started) return;
  started = true;
  const spec = JSON.parse(text.split('\\n')[0]);
  const dir = spec.dataDir + '/exec/runs/' + spec.runId;
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, body) => fs.writeFileSync(dir + '/' + name, typeof body === 'string' ? body : JSON.stringify(body));
  const marker = (pid, startedAt) => ({ v: 1, runId: spec.runId, pid, startedAt });
  const orphan = () => { const child = cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 90000)'], { detached: true, stdio: 'ignore' }); child.unref(); return child.pid; };
  if (script === 'orphan-matching') write('started.json', marker(orphan(), now));
  else if (script === 'orphan-stale-start') write('started.json', marker(orphan(), now - 3600000));
  else if (script === 'orphan-gone') write('started.json', marker(cp.spawnSync(process.execPath, ['-e', '']).pid, now));
  else if (script === 'garbage-marker') write('started.json', '{ 这不是 json');
  else if (script === 'tmp-marker-only') write('.started.json.tmp-abc', JSON.stringify(marker(1, 1)));
  else if (script === 'marker-and-result') {
    write('started.json', marker(1, now));
    write('result.json', { v: 1, runId: spec.runId, pid: 1, startedAt: now - 5, endedAt: now, exitCode: 0, signal: null, killed: 'no', sandbox: 'enforce', leftovers: [], reaped: 0, mechanism: 'fake' });
  }
  process.exit(0);
}
`;
  fs.writeFileSync(file, source, { mode: 0o755 });
  return file;
}

interface Rig { launcher: HelperSandboxLauncher; clock: FakeClock; dataDir: string; request(): LaunchRequest; orphans: number[]; cleanup(): void }

const POLICY: SandboxPolicy = { v: 1, read: { mode: 'all_except', deny: [] }, write: [], net: { mode: 'none' }, exec: { mode: 'any' } };

function rig(script: Script, makeProbe?: (clock: FakeClock) => ProcessProbe): Rig {
  const scratch = tempDir('lost');
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 11, clock });
  const helperPath = fakeHelper(scratch.dir, script, clock.now());
  const processes = makeProbe?.(clock);
  const dataDir = path.join(scratch.dir, 'data');
  fs.mkdirSync(dataDir);
  const launcher = new HelperSandboxLauncher({ helperPath, dataDir, servicePid: process.pid, clock, ...(processes === undefined ? {} : { processes }) });
  const orphans: number[] = [];
  return {
    launcher, clock, dataDir, orphans,
    request: () => ({
      runId: ids.next('run'), program: process.execPath, args: ['-e', ''], cwd: scratch.dir, sandbox: 'enforce', policy: POLICY, env: {}, stdio: 'command',
      subject: { kind: 'tool_call', toolCallId: 'tcl_1' as ToolCallId, agentId: 'agt_1' as AgentId },
    }),
    cleanup: () => {
      // Only self-generated: double-hatting the orphan's process number.started.json Lee.
      for (const pid of orphans) {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          // Expected failure: already captured by the starter
          continue;
        }
      }
      scratch.cleanup();
    },
  };
}

/**
 * When this process is gone, we'll find out when the load is high and the core hasn't taken it off, and we'll be wrongly told "is still there."
 * By status, etc.; the limit on the wall time is just a stop card.
*/
async function untilGone(pid: number): Promise<void> {
  const deadline = process.hrtime.bigint() + 30_000_000_000n;
  while (alive(pid)) {
    assert.ok(process.hrtime.bigint() < deadline, `进程 ${pid} 一直没退出`);
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
}

/** Pushing the clock until it's done (detonating and grouping in the starter waiting for clocks); ending in state, not time.*/
async function advancing<T>(clock: FakeClock, work: Promise<T>): Promise<T> {
  let done = false;
  const guarded = work.finally(() => { done = true; });
  while (!done) {
    if (clock.pending() > 0) await clock.advance(50);
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
  return guarded;
}

async function finish(env: Rig, request: LaunchRequest): Promise<RunExit> {
  const child = await env.launcher.launch(request);
  const drain = async (source: AsyncIterable<Uint8Array>): Promise<void> => { for await (const chunk of source) void chunk; };
  const [ended] = await advancing(env.clock, Promise.all([child.exited, drain(child.stdout), drain(child.stderr)]));
  return ended;
}

function orphanPid(env: Rig, request: LaunchRequest): number {
  const text = fs.readFileSync(path.join(env.dataDir, 'exec', 'runs', request.runId, 'started.json'), 'utf8');
  const checked = parseJson(text, startedMarkerSchema);
  assert.ok(checked.ok, '替身写下的 started.json 合乎格式');
  env.orphans.push(checked.value.pid);
  return checked.value.pid;
}

test('[06b-6.4][Z-416] 只有 started.json、没有结果：wrapperLost；进程号还在、启动时间对得上就把孤儿的进程组收掉，记进 reaped；运行目录留着', async () => {
  const env = rig('orphan-matching');
  try {
    const request = env.request();
    const ended = await finish(env, request);
    assert.equal(ended.kind, 'exited');
    if (ended.kind !== 'exited') return;
    const pid = orphanPid(env, request);
    assert.equal(ended.wrapperLost, true);
    assert.equal(ended.exitCode, null);
    assert.ok(ended.reaped >= 1, '收掉的算进 reaped');
    assert.deepEqual(ended.leftovers, []);
    await untilGone(pid);
    assert.equal(alive(pid), false, '孤儿已经没了');
    assert.equal(fs.existsSync(path.join(env.dataDir, 'exec', 'runs', request.runId)), true, '运行目录留着查');
  } finally { env.cleanup(); }
});

test('[06b-6.4][Z-416] 进程号对得上、启动时间对不上（进程号被别的程序用了）：不杀，原样列进 leftovers，reaped 为 0', async () => {
  const env = rig('orphan-stale-start');
  try {
    const request = env.request();
    const ended = await finish(env, request);
    assert.ok(ended.kind === 'exited');
    const pid = orphanPid(env, request);
    assert.equal(ended.wrapperLost, true);
    assert.equal(ended.reaped, 0);
    assert.deepEqual(ended.leftovers.map((entry) => entry.pid), [pid]);
    assert.equal(alive(pid), true, '没杀');
    assert.equal(fs.existsSync(path.join(env.dataDir, 'exec', 'runs', request.runId)), true);
  } finally { env.cleanup(); }
});

test('[06b-6.4][Z-416] 核对用注入的进程探测：启动时间差在容差里才杀，差在容差外不杀（不碰真进程）', async () => {
  const described: number[] = [];
  const probe = (offsetMs: number) => (clock: FakeClock): ProcessProbe => ({
    describe: (pid) => { described.push(pid); return Promise.resolve({ startedAt: clock.now() + offsetMs, command: 'node server.js' }); },
    groupSize: () => Promise.resolve(1),
  });
  const near = rig('orphan-matching', probe(1500));
  try {
    const request = near.request();
    const ended = await finish(near, request);
    assert.ok(ended.kind === 'exited');
    const pid = orphanPid(near, request);
    assert.deepEqual(described, [pid]);
    assert.equal(ended.reaped, 1, '容差内按对上的收；组里的个数取自探测');
    await untilGone(pid);
    assert.equal(alive(pid), false);
  } finally { near.cleanup(); }
  const far = rig('orphan-matching', probe(60_000));
  try {
    const request = far.request();
    const ended = await finish(far, request);
    assert.ok(ended.kind === 'exited');
    const pid = orphanPid(far, request);
    assert.deepEqual([ended.reaped, ended.leftovers.map((entry) => entry.command)], [0, ['node server.js']]);
    assert.equal(alive(pid), true);
  } finally { far.cleanup(); }
});

test('[06b-6.4][Z-416] 标记里的进程已经不在了：wrapperLost 照报，没有可收的，reaped 为 0、leftovers 为空', async () => {
  const env = rig('orphan-gone');
  try {
    const ended = await finish(env, env.request());
    assert.ok(ended.kind === 'exited');
    assert.deepEqual([ended.wrapperLost, ended.reaped, ended.leftovers], [true, 0, []]);
  } finally { env.cleanup(); }
});

test('[06b-6.4][Z-416] started.json 解析不了也按“可能已经运行”算：wrapperLost，没有进程号可核对所以什么都不杀', async () => {
  const env = rig('garbage-marker');
  try {
    const ended = await finish(env, env.request());
    assert.ok(ended.kind === 'exited');
    assert.deepEqual([ended.wrapperLost, ended.reaped, ended.leftovers], [true, 0, []]);
  } finally { env.cleanup(); }
});

test('[06b-6.4][Z-416] 两个文件都没有 = 目标没起来，按启动失败；只有 .started.json.tmp-* 的临时文件也算没有（忽略）', async () => {
  for (const script of ['nothing', 'tmp-marker-only'] as const) {
    const env = rig(script);
    try {
      const ended = await finish(env, env.request());
      assert.equal(ended.kind, 'setup_failed', script);
      if (ended.kind === 'setup_failed') assert.ok(ended.error instanceof SandboxSetupError);
    } finally { env.cleanup(); }
  }
});

test('[06b-6.4][Z-416] 有 result.json 以它为准：同时有 started.json 也是正常结束，不是 wrapperLost；用完删掉运行目录', async () => {
  const env = rig('marker-and-result');
  try {
    const request = env.request();
    const ended = await finish(env, request);
    assert.ok(ended.kind === 'exited');
    assert.equal(ended.wrapperLost, undefined);
    assert.equal(ended.exitCode, 0);
    assert.equal(fs.existsSync(path.join(env.dataDir, 'exec', 'runs', request.runId)), false);
  } finally { env.cleanup(); }
});
