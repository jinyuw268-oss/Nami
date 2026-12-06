import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LaunchRequest, SandboxPolicy } from '@product/contracts';
import type { AgentId, RunId, ToolCallId } from '@product/protocol';
import { FakeSandboxLauncher } from '../../src/index.js';

const POLICY: SandboxPolicy = { v: 1, read: { mode: 'all_except', deny: [] }, write: [], net: { mode: 'none' }, exec: { mode: 'any' } };

function request(change: Partial<LaunchRequest> = {}): LaunchRequest {
  return {
    runId: 'run_1' as RunId, program: 'sh', args: ['-c', 'echo hi'], cwd: 'work', sandbox: 'enforce', policy: POLICY, env: { A: '1' }, stdio: 'command',
    subject: { kind: 'tool_call', toolCallId: 'tcl_1' as ToolCallId, agentId: 'agt_1' as AgentId }, ...change,
  };
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<string> {
  const parts: string[] = [];
  for await (const chunk of stream) parts.push(new TextDecoder().decode(chunk));
  return parts.join('');
}

test('[06-4.5] FakeSandboxLauncher：按脚本送输出、给退出码，记下收到的启动请求', async () => {
  const launcher = new FakeSandboxLauncher({ script: () => ({ output: [{ stream: 'stdout', text: 'hi\n' }, { stream: 'stderr', text: 'warn\n' }], exitCode: 3, reaped: 2 }) });
  const process = await launcher.launch(request());
  const [out, err, result] = await Promise.all([collect(process.stdout), collect(process.stderr), process.exited]);
  assert.deepEqual([out, err], ['hi\n', 'warn\n']);
  assert.ok(result.kind === 'exited');
  assert.deepEqual([result.exitCode, result.signal, result.killed, result.sandbox, result.reaped], [3, null, 'no', 'enforce', 2]);
  assert.equal(launcher.launches[0]?.env['A'], '1');
});

test('[06-4.5] FakeSandboxLauncher：和真包装程序一样，enforce 必带 policy、none 不许带，不退回不加规则运行', async () => {
  const launcher = new FakeSandboxLauncher();
  const { policy: _dropped, ...withoutPolicy } = request();
  await assert.rejects(launcher.launch(withoutPolicy), /policy/);
  await assert.rejects(launcher.launch(request({ sandbox: 'none' })), /policy/);
  assert.equal(launcher.launches.length, 0);
  const free = await launcher.launch(withoutPolicy2());
  const freeEnd = await free.exited;
  assert.ok(freeEnd.kind === 'exited');
  assert.equal(freeEnd.sandbox, 'none');
});

function withoutPolicy2(): LaunchRequest {
  const { policy: _dropped, ...rest } = request({ sandbox: 'none' });
  return rest;
}

test('[06-4.5] FakeSandboxLauncher：holdOpen 的进程一直跑，stop 记次数、以终止信号结束；finish 可以让它自己退出', async () => {
  const launcher = new FakeSandboxLauncher({ script: () => ({ holdOpen: true }) });
  const background = await launcher.launch(request());
  const first = launcher.processes[0];
  assert.equal(first?.finished, false);
  first?.emit('stdout', 'tick\n');
  await background.stop();
  const stopped = await background.exited;
  assert.ok(stopped.kind === 'exited');
  assert.deepEqual([stopped.exitCode, stopped.signal, stopped.killed], [null, 'SIGTERM', 'graceful']);
  assert.equal(first?.stopCount, 1);
  assert.equal(await collect(background.stdout), 'tick\n');
  const other = await launcher.launch(request({ runId: 'run_2' as RunId }));
  launcher.processes[1]?.finish({ exitCode: 7 });
  const ended = await other.exited;
  assert.ok(ended.kind === 'exited');
  assert.equal(ended.exitCode, 7);
});

test('[06-4.5][Z-401] FakeSandboxLauncher：exitedError 让 exited 给出 setup_failed（带 SandboxSetupError），永不拒绝；stop 照样返回', async () => {
  const launcher = new FakeSandboxLauncher({ script: () => ({ holdOpen: true, exitedError: '规则编译不过' }) });
  const process = await launcher.launch(request());
  await process.stop();
  const ended = await process.exited;
  assert.ok(ended.kind === 'setup_failed');
  assert.deepEqual([ended.error.name, ended.error.code, ended.error.message], ['SandboxSetupError', 'sandbox_failed', '规则编译不过']);
  assert.equal(launcher.processes[0]?.failed, true);
});

test('[06-4.5] FakeSandboxLauncher：脚本的 action 在退出前执行；setupError 拒绝启动', async () => {
  const seen: string[] = [];
  const launcher = new FakeSandboxLauncher({ script: (req) => (req.runId === 'run_9' ? { setupError: '规则太大' } : { action: (r) => { seen.push(r.cwd); } }) });
  await (await launcher.launch(request())).exited;
  assert.deepEqual(seen, ['work']);
  await assert.rejects(launcher.launch(request({ runId: 'run_9' as RunId })), /规则太大/);
});
