// Document process for real sandbox: FileWorkerExecutor → SandboxFsWorkerPolicySource → HelperSandboxLauncher (channel♪ True-aided program ♪ Real-entry script. ♪
// Do not play with system authorization: the directories are all here.out/tmp/No scripts, desktops, downloads, key strings, other applications.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FsContext, FsOp, FsOpResult } from '@product/contracts';
import type { AgentId, TaskId, ToolCallId } from '@product/protocol';
import { FakeClock, MemoryBlobs, SeededIds, ensureRealHelper } from '@product/testkit';
import { FileWorkerExecutor } from '../src/file-worker/executor.js';
import { HelperSandboxLauncher, SandboxFsWorkerPolicySource } from '../src/sandbox/index.js';
import { demoManifest, tempDir } from './support/fixtures.js';

const helperPath = ensureRealHelper();
const ENTRY = fileURLToPath(new URL('../src/file-worker/entry/main.js', import.meta.url));

interface Rig {
  executor: FileWorkerExecutor;
  blobs: MemoryBlobs;
  workspace: string;
  outside: string;
  context: FsContext;
  cleanup(): void;
}

async function rig(): Promise<Rig> {
  const ws = tempDir('fwr-ws');
  const temp = tempDir('fwr-tmp');
  const data = tempDir('fwr-data');
  const home = tempDir('fwr-home');
  const outside = tempDir('fwr-outside');
  const clock = new FakeClock();
  const launcher = new HelperSandboxLauncher({ helperPath, dataDir: data.dir, servicePid: process.pid, clock });
  const support = await launcher.probe();
  const machine = { home: home.dir, dataDir: data.dir, appRoot: path.join(temp.dir, 'app') };
  const blobs = new MemoryBlobs();
  const executor = new FileWorkerExecutor({
    launcher, blobs, ids: new SeededIds({ seed: 5, clock }), clock, tempRoot: temp.dir,
    policy: new SandboxFsWorkerPolicySource({
      manifest: demoManifest, machine, tempRoot: temp.dir, settings: () => ({ denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false }), support,
    }),
    worker: { node: process.execPath, script: ENTRY },
  });
  return {
    executor, blobs, workspace: ws.dir, outside: outside.dir,
    context: {
      agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace: ws.dir,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] },
    },
    cleanup: () => { ws.cleanup(); temp.cleanup(); data.cleanup(); home.cleanup(); outside.cleanup(); },
  };
}

const run = (found: Rig, op: FsOp): Promise<FsOpResult> => found.executor.execute(op, found.context);

test('[06-3.2][06-4.2] 文件工作进程在真沙箱里：工作文件夹里读写删得了，外面写不进（denied_by_sandbox），删除前的备份进大块内容库', async () => {
  const found = await rig();
  try {
    assert.equal((await run(found, { op: 'write', path: 'a.txt', content: 'hello\n' })).ok, true);
    assert.equal(fs.readFileSync(path.join(found.workspace, 'a.txt'), 'utf8'), 'hello\n');
    const read = await run(found, { op: 'read', path: 'a.txt' });
    assert.ok(read.ok && /hello/.test(String((read.data as { text: string }).text)), JSON.stringify(read));

    const blocked = await run(found, { op: 'write', path: path.join(found.outside, 'x.txt'), content: 'no' });
    assert.ok(!blocked.ok && blocked.error === 'denied_by_sandbox', JSON.stringify(blocked));
    assert.equal(fs.existsSync(path.join(found.outside, 'x.txt')), false);

    const deleted = await run(found, { op: 'delete', path: 'a.txt' });
    assert.ok(deleted.ok, JSON.stringify(deleted));
    const backups = deleted.effects?.backups ?? [];
    assert.equal(backups.length, 1);
    assert.equal(found.blobs.has(backups[0]?.hash ?? ''), true);
    assert.equal(fs.existsSync(path.join(found.workspace, 'a.txt')), false);
  } finally { await found.executor.closeAll(); found.cleanup(); }
});

test('[06-4.2] 文件工作进程也受自动执行配置只读的限制：.git/hooks 里写不进，别处照写', async () => {
  const found = await rig();
  try {
    fs.mkdirSync(path.join(found.workspace, '.git', 'hooks'), { recursive: true });
    const hook = await run(found, { op: 'write', path: '.git/hooks/pre-commit', content: 'x' });
    assert.ok(!hook.ok && hook.error === 'denied_by_sandbox', JSON.stringify(hook));
    assert.equal(fs.existsSync(path.join(found.workspace, '.git', 'hooks', 'pre-commit')), false);
    assert.equal((await run(found, { op: 'write', path: 'ok.txt', content: 'x' })).ok, true);
  } finally { await found.executor.closeAll(); found.cleanup(); }
});

test('[06-3.2][Z-504] 只这一次的可写路径：这一次能写到工作文件夹外，下一次没有这几条就写不进', async () => {
  const found = await rig();
  try {
    const outside = path.join(found.outside, 'once.txt');
    const widened = {
      ...found.context,
      boundary: Object.assign({}, found.context.boundary, { onceWritable: [{ path: found.outside, subtree: true }] }),
    };
    const once = await found.executor.execute({ op: 'write', path: outside, content: 'out\n' }, widened);
    assert.equal(once.ok, true, JSON.stringify(once));
    assert.equal(fs.readFileSync(outside, 'utf8'), 'out\n');
    const again = await found.executor.execute({ op: 'write', path: path.join(found.outside, 'no.txt'), content: 'no' }, found.context);
    assert.ok(!again.ok && again.error === 'denied_by_sandbox', JSON.stringify(again));
    assert.equal(fs.existsSync(path.join(found.outside, 'no.txt')), false);
  } finally { await found.executor.closeAll(); found.cleanup(); }
});

test('[06-3.2][Z-518] 只这一次批准的是一个文件：这一次能写成这个文件，同目录另一个文件写不进', async () => {
  const found = await rig();
  try {
    const file = path.join(found.outside, 'once.txt');
    const other = path.join(found.outside, 'other.txt');
    const widened = {
      ...found.context,
      boundary: Object.assign({}, found.context.boundary, { onceWritable: [{ path: file, subtree: false }] }),
    };
    const once = await found.executor.execute({ op: 'write', path: file, content: 'out\n' }, widened);
    assert.equal(once.ok, true, JSON.stringify(once));
    assert.equal(fs.readFileSync(file, 'utf8'), 'out\n');
    const sibling = await found.executor.execute({ op: 'write', path: other, content: 'no' }, widened);
    assert.ok(!sibling.ok && sibling.error === 'denied_by_sandbox', JSON.stringify(sibling));
    assert.equal(fs.existsSync(other), false);
  } finally { await found.executor.closeAll(); found.cleanup(); }
});
