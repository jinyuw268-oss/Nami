// FileWorkerExecutor (service side): each Agent A permanent file work process changes the strategy, crashes the next re-start, backs up into a large content library.
// Work process internal (in-process)support/worker-process.ts♪ Can't afford the real process; the one in the real sandbox ♪file-worker-real.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { PassThrough, Writable } from 'node:stream';
import type { BlobStore, ExecBoundary, FsContext, FsOp, FsOpResult, PathRule, RunExit, SandboxLauncher, SandboxPolicy } from '@product/contracts';
import { integer, NODE_REQUIRED_ARGS, object, parseJson, type AgentId, type BlobRef, type TaskId, type ToolCallId } from '@product/protocol';
import { FakeClock, MemoryBlobs, SeededIds } from '@product/testkit';
import { FileWorkerExecutor, type FsWorkerPolicySource } from '../src/file-worker/executor.js';
import { BACKUP_DIR_NAME, READY_LINE, encodeLine } from '../src/file-worker/wire.js';
import { scratchLayout } from '../src/scratch.js';
import { tempDir } from './support/fixtures.js';
import { InProcessWorkerLauncher } from './support/worker-process.js';

const EXITED_OK: RunExit = { kind: 'exited', exitCode: 0, signal: null, durationMs: 0, killed: 'no', sandbox: 'enforce', denials: [], leftovers: [], reaped: 0 };
const ME = 'agt_1' as AgentId;
const OTHER = 'agt_2' as AgentId;

/** Write down every time.put Large content library with options.*/
class RecordingBlobs implements BlobStore {
  readonly inner = new MemoryBlobs();
  readonly puts: { mime: string; copy: boolean }[] = [];
  /** For real put Refuse. Use the file to see if the file failed.*/
  failPuts = false;
  put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { copy?: true }): Promise<BlobRef> {
    if (this.failPuts) return Promise.reject(new Error('库写不进去'));
    this.puts.push({ mime, copy: opts?.copy === true });
    return this.inner.put(data, mime);
  }
  stage(): ReturnType<BlobStore['stage']> { return this.inner.stage(); }
  open(ref: BlobRef): ReturnType<BlobStore['open']> { return this.inner.open(ref); }
}

interface Env {
  launcher: InProcessWorkerLauncher;
  blobs: RecordingBlobs;
  executor: FileWorkerExecutor;
  clock: FakeClock;
  workspace: string;
  tempRoot: string;
  /** Changed it, changed the strategy.*/
  denyRead: string[];
  policies: number;
  context(agent?: AgentId, change?: Partial<FsContext>): FsContext;
  cleanup(): void;
}

function setup(): Env {
  const ws = tempDir('fwx-ws');
  const tmp = tempDir('fwx-tmp');
  const clock = new FakeClock();
  const launcher = new InProcessWorkerLauncher();
  const blobs = new RecordingBlobs();
  const state = { denyRead: [] as string[], policies: 0 };
  const policy: FsWorkerPolicySource = {
    policyFor: async ({ context }): Promise<SandboxPolicy> => {
      state.policies += 1;
      return { v: 1, read: { mode: 'all_except', deny: state.denyRead.map((entry) => ({ path: entry, subtree: true })) }, write: [{ path: context.workspace, subtree: true }], net: { mode: 'none' }, exec: { mode: 'initial_only' } };
    },
  };
  const executor = new FileWorkerExecutor({
    launcher, blobs, ids: new SeededIds({ seed: 3, clock }), clock, tempRoot: tmp.dir, policy, worker: { node: '/node', script: '/entry.mjs' },
  });
  return {
    launcher, blobs, executor, clock, workspace: ws.dir, tempRoot: tmp.dir,
    get denyRead() { return state.denyRead; },
    set denyRead(value) { state.denyRead = value; },
    get policies() { return state.policies; },
    context: (agent = ME, change = {}) => ({
      agentId: agent, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace: ws.dir,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] }, ...change,
    }),
    cleanup: () => { ws.cleanup(); tmp.cleanup(); },
  };
}

const write = (name: string, content: string): FsOp => ({ op: 'write', path: name, content });

function readText(result: FsOpResult): string {
  assert.ok(result.ok, JSON.stringify(result));
  return String((result.data as { text: string }).text);
}

test('[06-3.2] 文件调用经工作进程执行；同一个 Agent 的多次调用用同一个进程，先写后读读得到', async () => {
  const env = setup();
  try {
    const [first, second] = await Promise.all([env.executor.execute(write('a.txt', 'hello\n'), env.context()), env.executor.execute({ op: 'read', path: 'a.txt' }, env.context())]);
    assert.equal(first.ok, true);
    assert.match(readText(second), /hello/);
    assert.equal(fs.readFileSync(path.join(env.workspace, 'a.txt'), 'utf8'), 'hello\n');
    assert.equal(env.launcher.launches.length, 1);
    assert.deepEqual(env.launcher.launches[0]?.subject, { kind: 'fs_worker', agentId: ME });
    assert.equal(env.launcher.launches[0]?.stdio, 'channel');
    assert.deepEqual(env.launcher.launches[0]?.args.slice(0, NODE_REQUIRED_ARGS.length + 1), [...NODE_REQUIRED_ARGS, '/entry.mjs'], '必带的 Node 参数在脚本前面');
    assert.equal(env.launcher.launches[0]?.program, '/node');
    assert.equal(env.launcher.launches[0]?.args.at(-1), path.join(scratchLayout(env.tempRoot, ME).tmp, BACKUP_DIR_NAME), '备份暂存目录在这个 Agent 的草稿区 tmp/ 下');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.2] 每个 Agent 各一个工作进程', async () => {
  const env = setup();
  try {
    await env.executor.execute(write('a.txt', '1'), env.context(ME));
    await env.executor.execute(write('b.txt', '2'), env.context(OTHER));
    assert.deepEqual(env.launcher.launches.map((request) => request.subject), [{ kind: 'fs_worker', agentId: ME }, { kind: 'fs_worker', agentId: OTHER }]);
    await env.executor.closeAll();
    assert.deepEqual(env.launcher.workers.map((worker) => worker.stopped), [1, 1]);
  } finally { env.cleanup(); }
});

test('[06-3.2] 边界（策略）变了就关掉旧的、按新策略起新的；没变就不重起', async () => {
  const env = setup();
  try {
    await env.executor.execute(write('a.txt', '1'), env.context());
    await env.executor.execute(write('b.txt', '2'), env.context());
    assert.equal(env.launcher.launches.length, 1);
    env.denyRead = [path.join(env.tempRoot, 'secret')];
    await env.executor.execute(write('c.txt', '3'), env.context());
    assert.equal(env.launcher.launches.length, 2);
    assert.equal(env.launcher.workers[0]?.stopped, 1, '旧的被停了');
    assert.deepEqual(env.launcher.launches[1]?.policy?.read, { mode: 'all_except', deny: [{ path: path.join(env.tempRoot, 'secret'), subtree: true }] });
    assert.equal(fs.readFileSync(path.join(env.workspace, 'c.txt'), 'utf8'), '3');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[Z-236] 边界为 sandbox none：不问策略、不带策略启动', async () => {
  const env = setup();
  try {
    const none = env.context(ME, { boundary: { mode: 'full_access', sandbox: 'none', extraWritable: [], extraReadable: [] } });
    await env.executor.execute(write('a.txt', '1'), none);
    assert.equal(env.policies, 0);
    assert.deepEqual([env.launcher.launches[0]?.sandbox, env.launcher.launches[0]?.policy], ['none', undefined]);
    await env.executor.execute(write('b.txt', '2'), env.context());
    assert.equal(env.launcher.launches.length, 2, '从不进沙箱换成进沙箱，是另一个边界，要换进程');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.2] 工作进程在两次调用之间崩了：下一次调用换一个新的，什么都不丢', async () => {
  const env = setup();
  try {
    assert.equal((await env.executor.execute(write('a.txt', '1'), env.context())).ok, true);
    env.launcher.workers[0]?.crash();
    const again = await env.executor.execute(write('b.txt', '2'), env.context());
    assert.equal(again.ok, true);
    assert.equal(env.launcher.launches.length, 2);
    assert.equal(fs.readFileSync(path.join(env.workspace, 'b.txt'), 'utf8'), '2');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.2] 工作进程在处理请求时崩了：这一个请求回 io_error（不重试，免得写、删做两遍），之后的调用重新起', async () => {
  const env = setup();
  env.launcher.mute = true;
  try {
    const inFlight = env.executor.execute(write('a.txt', '1'), env.context());
    // We'll let this happen when the work process gets this request.
    while ((env.launcher.workers[0]?.received ?? 0) === 0) await new Promise<void>((resolve) => { setImmediate(resolve); });
    env.launcher.workers[0]?.crash();
    const lost = await inFlight;
    assert.ok(!lost.ok && lost.error === 'io_error' && /文件工作进程/.test(lost.message), JSON.stringify(lost));
    assert.equal(fs.existsSync(path.join(env.workspace, 'a.txt')), false, '没有被偷偷重做');
    env.launcher.mute = false;
    assert.equal((await env.executor.execute(write('c.txt', '3'), env.context())).ok, true);
    assert.equal(env.launcher.launches.length, 2);
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[Z-438] 每次操作带超时和取消：到点、取消都让这一次作废（io_error），工作进程留着；还在排队时作废的不发给它', async () => {
  const env = setup();
  env.launcher.mute = true;
  try {
    const hanging = env.executor.execute({ op: 'read', path: 'a.txt' }, env.context(ME, { timeoutMs: 500 }));
    while ((env.launcher.workers[0]?.received ?? 0) === 0 || env.clock.pending() === 0) await new Promise<void>((resolve) => { setImmediate(resolve); });
    const stop = new AbortController();
    const queued = env.executor.execute({ op: 'read', path: 'b.txt' }, env.context(ME, { signal: stop.signal }));
    stop.abort('停止');
    const second = await queued;
    assert.ok(!second.ok && second.error === 'io_error' && /作废/.test(second.message) && /取消/.test(second.message), JSON.stringify(second));
    await env.clock.advance(500);
    const first = await hanging;
    assert.ok(!first.ok && first.error === 'io_error' && /超过 500 毫秒/.test(first.message), JSON.stringify(first));
    assert.equal(env.launcher.workers[0]?.received, 1, '排队时作废的那个没发出去');
    assert.equal(env.launcher.workers[0]?.stopped, 0, '工作进程留着');
    const already = new AbortController();
    already.abort('停止');
    const skipped = await env.executor.execute({ op: 'read', path: 'c.txt' }, env.context(ME, { signal: already.signal }));
    assert.ok(!skipped.ok && skipped.error === 'io_error', JSON.stringify(skipped));
    assert.deepEqual([env.launcher.launches.length, env.launcher.workers[0]?.received], [1, 1], '一开始就取消了的：不起进程、不发请求');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06b-6.4] 工作进程起不来（沙箱建不起来）：回 io_error 说明原因，不留半个会话；修好后能起', async () => {
  const env = setup();
  try {
    env.launcher.failWith = new Error('规则编译不过');
    const failed = await env.executor.execute(write('a.txt', '1'), env.context());
    assert.ok(!failed.ok && failed.error === 'io_error' && /规则编译不过/.test(failed.message), JSON.stringify(failed));
    env.launcher.failWith = undefined;
    assert.equal((await env.executor.execute(write('a.txt', '1'), env.context())).ok, true);
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.3][Z-383] 删除：工作进程暂存的备份校验摘要后存进大块内容库（原样、copy: true），引用换成库给的，暂存文件删掉', async () => {
  const env = setup();
  try {
    fs.writeFileSync(path.join(env.workspace, 'gone.txt'), 'keep me');
    fs.writeFileSync(path.join(env.workspace, 'same.txt'), 'keep me');
    fs.mkdirSync(path.join(env.workspace, 'dir'));
    fs.writeFileSync(path.join(env.workspace, 'dir', 'x.txt'), 'other');
    const result = await env.executor.execute({ op: 'delete', path: '.', recursive: true }, env.context());
    assert.ok(result.ok, JSON.stringify(result));
    const backups = result.effects?.backups ?? [];
    assert.equal(backups.length, 3);
    assert.deepEqual(env.blobs.puts.map((put) => put.copy), [true, true], '相同内容只存一份（按摘要），每次都是 copy');
    for (const ref of backups) assert.equal(env.blobs.inner.has(ref.hash), true);
    const staged = path.join(scratchLayout(env.tempRoot, ME).tmp, BACKUP_DIR_NAME);
    assert.deepEqual(fs.existsSync(staged) ? fs.readdirSync(staged) : [], [], '暂存的备份存进库后删掉');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.3] 暂存的备份被人动过（摘要对不上）：不当成备份存，回 io_error', async () => {
  const env = setup();
  const claimed = createHash('sha256').update('原来的内容').digest('hex');
  // A script-based answer process: first ready After receiving the request, put a file in the temporary directory with the incorrect contents, and the response claimed that it was summarized as claimed
  const scripted: SandboxLauncher = {
    probe: () => env.launcher.probe(),
    launch: (request) => {
      const backupDir = request.args[request.args.length - 1] ?? '';
      const output = new PassThrough();
      const input = new PassThrough();
      output.write(`${READY_LINE}\n`);
      createInterface({ input }).on('line', (line) => {
        const named = parseJson(line, object({ id: integer() }, { unknownKeys: 'ignore' }));
        if (!named.ok) return;
        fs.mkdirSync(backupDir, { recursive: true });
        fs.writeFileSync(path.join(backupDir, claimed), '被改过的内容');
        output.write(encodeLine({
          id: named.value.id,
          result: { ok: true, data: {}, effects: { created: [], modified: [], deleted: [], backups: [{ hash: claimed, size: 3, mime: 'application/octet-stream' }] } },
        }));
      });
      const done = new Promise<RunExit>((resolve) => { input.on('close', () => { output.end(); resolve(EXITED_OK); }); });
      return Promise.resolve({ runId: request.runId, stdout: output, stderr: (async function* () { /* No error output*/ })(), stdin: Writable.toWeb(input), stop: () => { input.end(); return done.then(() => undefined); }, exited: done });
    },
  };
  const executor = new FileWorkerExecutor({
    launcher: scripted, blobs: env.blobs, ids: new SeededIds({ seed: 4, clock: env.clock }), clock: env.clock, tempRoot: env.tempRoot,
    policy: { policyFor: () => Promise.resolve({ v: 1, read: { mode: 'all_except', deny: [] }, write: [], net: { mode: 'none' }, exec: { mode: 'initial_only' } }) },
    worker: { node: '/node', script: '/entry.mjs' },
  });
  try {
    const result = await executor.execute({ op: 'delete', path: 'x' }, env.context());
    assert.ok(!result.ok && result.error === 'io_error' && /摘要对不上/.test(result.message), JSON.stringify(result));
    assert.deepEqual(env.blobs.puts, [], '没有存进库');
    await executor.closeAll();
  } finally { env.cleanup(); }
});

function onceBoundary(writable: PathRule[], readable: PathRule[] = []): ExecBoundary {
  return Object.assign(
    { mode: 'workspace_auto' as const, sandbox: 'enforce' as const, extraWritable: [] as PathRule[], extraReadable: [] as PathRule[] },
    { onceWritable: writable, onceReadable: readable },
  );
}

test('[06-3.2][Z-504] onceWritable / onceReadable：按这一次调用另起工作进程，做完就退；常驻进程不重起、策略不加这几条', async () => {
  const env = setup();
  try {
    env.denyRead = ['/secret'];
    await env.executor.execute(write('a.txt', '1'), env.context());
    const resident = env.launcher.workers[0];
    const outside = path.join(env.tempRoot, 'once-out');
    const widened = env.context(ME, { boundary: onceBoundary([{ path: outside, subtree: true }], [{ path: '/secret', subtree: true }]) });
    assert.equal((await env.executor.execute(write('b.txt', '2'), widened)).ok, true);
    assert.equal(env.launcher.launches.length, 2);
    assert.equal(resident?.stopped, 0, '常驻进程没被停');
    assert.equal(env.launcher.workers[1]?.stopped, 1, '一次性的做完就退');
    const oncePolicy = env.launcher.launches[1]?.policy;
    assert.ok(oncePolicy !== undefined);
    assert.ok(oncePolicy.read.mode === 'all_except');
    assert.deepEqual(oncePolicy.write.map((rule) => rule.path), [env.workspace, outside]);
    assert.deepEqual(oncePolicy.read.deny, [], '这一次的可读把禁读盖掉');
    assert.deepEqual(env.launcher.launches[0]?.policy?.write.map((rule) => rule.path), [env.workspace]);
    assert.deepEqual(env.launcher.launches[0]?.policy?.read, { mode: 'all_except', deny: [{ path: '/secret', subtree: true }] });
    await env.executor.execute(write('c.txt', '3'), env.context());
    assert.equal(env.launcher.launches.length, 2, '没有一次性路径的调用还用原来的常驻进程');
    assert.equal(resident?.stopped, 0);
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.3][Z-505] 备份入库失败：原文件还在，暂存的备份丢掉，回 io_error', async () => {
  const env = setup();
  try {
    const file = path.join(env.workspace, 'keep.txt');
    fs.writeFileSync(file, 'keep me');
    env.blobs.failPuts = true;
    const failed = await env.executor.execute({ op: 'delete', path: 'keep.txt' }, env.context());
    assert.ok(!failed.ok && failed.error === 'io_error' && /原文件没有改动/.test(failed.message), JSON.stringify(failed));
    assert.equal(fs.readFileSync(file, 'utf8'), 'keep me');
    const staged = path.join(scratchLayout(env.tempRoot, ME).tmp, BACKUP_DIR_NAME);
    assert.deepEqual(fs.existsSync(staged) ? fs.readdirSync(staged) : [], []);
    env.blobs.failPuts = false;
    const deleted = await env.executor.execute({ op: 'delete', path: 'keep.txt' }, env.context());
    assert.ok(deleted.ok, JSON.stringify(deleted));
    assert.equal(fs.existsSync(file), false);
    assert.equal(deleted.effects?.backups?.length, 1);
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});

test('[06-3.3][Z-505] 覆盖前的备份入库失败：原文件一个字都不改', async () => {
  const env = setup();
  try {
    const file = path.join(env.workspace, 'note.txt');
    fs.writeFileSync(file, 'old');
    env.blobs.failPuts = true;
    const failed = await env.executor.execute(write('note.txt', 'new'), env.context());
    assert.ok(!failed.ok && failed.error === 'io_error' && /原文件没有改动/.test(failed.message), JSON.stringify(failed));
    assert.equal(fs.readFileSync(file, 'utf8'), 'old');
    await env.executor.closeAll();
  } finally { env.cleanup(); }
});
