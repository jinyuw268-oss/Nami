import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { BlobStore, SandboxLauncher } from '@product/contracts';
import { ExecToolError } from '../src/errors.js';
import { startCommand, MAX_STDIN_BYTES } from '../src/command-run.js';
import { SecretInEnvError } from '../src/sandbox/token-scan.js';
import { demoManifest } from './support/fixtures.js';
import { readBlob, runEnv, writeFile } from './support/run-env.js';

async function drain(run: { output: AsyncIterable<{ stream: 'stdout' | 'stderr'; bytes: Uint8Array }> }): Promise<string[]> {
  const seen: string[] = [];
  for await (const part of run.output) seen.push(`${part.stream}:${new TextDecoder().decode(part.bytes)}`);
  return seen;
}

test('[06-3.4] startCommand：经你的 shell 运行（snapshotLoad 加命令原文）、环境整份继承加 env.set 和草稿区变量、沙箱里加代理变量，启动请求带策略', async () => {
  const env = runEnv({ snapshotFile: 'snapshot-file', launcher: { script: () => ({ output: [{ stream: 'stdout', text: 'hi\n' }] }) } });
  try {
    const started = await startCommand(env.deps, { command: 'echo hi' }, env.context());
    await started.run.result;
    const request = env.launcher.launches[0];
    assert.equal(request?.program, demoManifest.shell.program);
    assert.deepEqual(request?.args, ['-c', `${demoManifest.shell.snapshotLoad}\necho hi`]);
    assert.equal(request?.sandbox, 'enforce');
    assert.equal(request?.cwd, env.workspace);
    assert.equal(request?.stdio, 'command');
    assert.deepEqual(request?.subject, { kind: 'tool_call', toolCallId: 'tcl_1', agentId: 'agt_1' });
    assert.equal(request?.env['KEEP_ME'], 'yes');
    assert.equal(request?.env['PRODUCT_SHELL_SNAPSHOT'], 'snapshot-file');
    assert.equal(request?.env['TMPDIR'], path.join(env.tempRoot, 'product-scratch', 'agt_1', 'tmp'));
    assert.equal(request?.env['HTTPS_PROXY'], 'http://127.0.0.1:4321');
    assert.ok(request?.policy !== undefined);
    assert.equal(env.policyRequests.length, 1);
  } finally { env.cleanup(); }
});

test('[06-4.2] startCommand：sandbox 为 none（完全放开、批准过的沙箱外运行）：不问策略、不给 policy、不设代理变量', async () => {
  const env = runEnv();
  try {
    const started = await startCommand(env.deps, { command: 'echo hi' }, env.context({ sandbox: 'none' }));
    const result = await started.run.result;
    const request = env.launcher.launches[0];
    assert.equal(request?.sandbox, 'none');
    assert.equal(request?.policy, undefined);
    assert.equal(request?.env['HTTPS_PROXY'], undefined);
    assert.equal(env.policyRequests.length, 0);
    assert.equal(result.sandbox, 'none');
    assert.deepEqual(request?.args, ['-c', 'echo hi'], '没有快照就只有命令原文');
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：输出按到达顺序交给 output，完整输出存进大块内容，结果带退出码、用时、拦截记录、reaped、leftovers', async () => {
  const env = runEnv({ launcher: { script: () => ({
    output: [{ stream: 'stdout', text: 'out1\n' }, { stream: 'stderr', text: 'err1\n' }, { stream: 'stdout', text: 'out2\n' }],
    exitCode: 2, reaped: 3, leftovers: [{ pid: 9, command: 'sleep 99' }],
    denials: [{ op: 'write', target: 'outside', via: 'os_log', at: 1 as never }],
  }) } });
  try {
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    const [seen, result] = await Promise.all([drain(started.run), started.run.result]);
    assert.deepEqual(seen, ['stdout:out1\n', 'stderr:err1\n', 'stdout:out2\n']);
    assert.deepEqual([result.exitCode, result.signal, result.timedOut, result.reaped], [2, null, false, 3]);
    assert.deepEqual(result.leftovers, [{ pid: 9, command: 'sleep 99' }]);
    assert.equal(result.denials.length, 1);
    assert.deepEqual(result.networkHosts, []);
    assert.equal(await readBlob(env.blobs, result.outputRef), 'out1\nerr1\nout2\n');
    assert.equal((await started.summary).head, 'out1\nerr1\nout2\n');
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：结果里的头尾：输出超过 16 KB 取头 4096、尾 12288 字节，省掉的字节数写在 omittedBytes；完整的仍全存进大块内容', async () => {
  const big = 'x'.repeat(5000) + '\n' + 'y'.repeat(30_000);
  const env = runEnv({ launcher: { script: () => ({ output: [{ stream: 'stdout', text: big }] }) } });
  try {
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    const result = await started.run.result;
    const summary = await started.summary;
    assert.equal(summary.truncated, true);
    assert.equal(summary.head.length, 4096);
    assert.equal(summary.tail.length, 12288);
    assert.equal(summary.omittedBytes, big.length - 4096 - 12288);
    assert.equal((await readBlob(env.blobs, result.outputRef)).length, big.length);
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：文件变化——命令前后各取快照，新建、修改、删除按绝对路径列出，完整', async () => {
  const env = runEnv({ launcher: { script: () => ({ action: () => {
    writeFile(env.workspace, 'new.txt', 'n');
    writeFile(env.workspace, 'src/changed.txt', 'longer than before');
    fs.rmSync(path.join(env.workspace, 'gone.txt'));
  } }) } });
  try {
    writeFile(env.workspace, 'src/changed.txt', 'a');
    writeFile(env.workspace, 'gone.txt', 'g');
    writeFile(env.workspace, 'stay.txt', 's');
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    const result = await started.run.result;
    assert.deepEqual(result.effects.created, [path.join(env.workspace, 'new.txt')]);
    assert.deepEqual(result.effects.modified, [path.join(env.workspace, 'src', 'changed.txt')]);
    assert.deepEqual(result.effects.deleted, [path.join(env.workspace, 'gone.txt')]);
    assert.equal(result.effects.complete, true);
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：.git、node_modules 里的变化只计数、不列项，结果标不完整', async () => {
  const env = runEnv({ launcher: { script: () => ({ action: () => {
    writeFile(env.workspace, '.git/COMMIT_EDITMSG', 'x');
    writeFile(env.workspace, 'real.txt', 'r');
  } }) } });
  try {
    writeFile(env.workspace, '.git/HEAD', 'ref');
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    const result = await started.run.result;
    assert.deepEqual(result.effects.created, [path.join(env.workspace, 'real.txt')]);
    assert.equal(result.effects.complete, false);
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：超过 timeoutSec 就走停止流程（宽限 3000），结果 timedOut 为真；命令先结束则不超时', async () => {
  const env = runEnv({ launcher: { script: (request) => (request.args.join(' ').includes('hang') ? { holdOpen: true } : {}) } });
  try {
    const hung = await startCommand(env.deps, { command: 'hang', timeoutSec: 5 }, env.context());
    await env.clock.advance(4999);
    assert.equal(env.launcher.processes[0]?.finished, false);
    await env.clock.advance(1);
    const result = await hung.run.result;
    assert.equal(result.timedOut, true);
    assert.deepEqual([result.exitCode, result.signal], [null, 'SIGTERM']);
    assert.equal(env.launcher.processes[0]?.stopCount, 1);
    assert.equal(env.launcher.launches[0]?.graceMs, 3000, '宽限在启动请求里定（Z-401），缺省 3000');
    const quick = await startCommand(env.deps, { command: 'quick', timeoutSec: 5 }, env.context());
    const done = await quick.run.result;
    assert.equal(done.timedOut, false);
    assert.equal(env.clock.pending(), 0, '命令结束后计时取消');
  } finally { env.cleanup(); }
});

test('[06-3.3] startCommand：timeoutSec 缺省 600、最多 3600；stop() 手动停止不算超时', async () => {
  const env = runEnv({ launcher: { script: () => ({ holdOpen: true }) } });
  try {
    const run = await startCommand(env.deps, { command: 'a', timeoutSec: 99_999 }, env.context());
    await env.clock.advance(3_599_999);
    assert.equal(env.launcher.processes[0]?.finished, false);
    await run.run.stop();
    const result = await run.run.result;
    assert.equal(result.timedOut, false);
    assert.equal(result.signal, 'SIGTERM');
    assert.equal(result.killed, 'graceful', '包装进程报的 killed 原样进结果（06 第 3.3 节 cmd_stop 要它）');
    const defaulted = await startCommand(env.deps, { command: 'b' }, env.context());
    await env.clock.advance(599_999);
    assert.equal(env.launcher.processes[1]?.finished, false);
    await env.clock.advance(1);
    assert.equal((await defaulted.run.result).timedOut, true);
  } finally { env.cleanup(); }
});

test('[06-3.3] startCommand：自己退出的命令结果里 killed 为 no', async () => {
  const env = runEnv({ launcher: { script: () => ({ exitCode: 0 }) } });
  try {
    const started = await startCommand(env.deps, { command: 'true' }, env.context());
    assert.equal((await started.run.result).killed, 'no');
  } finally { env.cleanup(); }
});

test('[06-4.5] startCommand：启动失败以 sandbox_setup_failed 报出，不退回不加规则运行，也不留下半个输出文件', async () => {
  const env = runEnv({ launcher: { script: () => ({ setupError: '规则太大' }) } });
  try {
    await assert.rejects(startCommand(env.deps, { command: 'x' }, env.context()), (error: unknown) => error instanceof ExecToolError && error.code === 'sandbox_setup_failed' && /规则太大/.test(error.message));
  } finally { env.cleanup(); }
});

test('[06-4.5][ST-1.8] startCommand：launch 直接拒绝时暂存的输出文件 discard 掉；扫到本产品的令牌报 secret_in_env（说明不带值），别的报 sandbox_setup_failed', async () => {
  const env = runEnv();
  try {
    const staged: string[] = [];
    const blobs: BlobStore = {
      put: (data, mime, opts) => env.blobs.put(data, mime, opts),
      open: (ref) => env.blobs.open(ref),
      stage: async () => {
        const stage = await env.blobs.stage();
        staged.push(stage.path);
        return stage;
      },
    };
    const refusing = (error: Error): SandboxLauncher => ({ probe: () => env.launcher.probe(), launch: () => Promise.reject(error) });
    const leaked = { ...env.deps, blobs, launcher: refusing(new SecretInEnvError([{ kind: 'env', name: 'LEAKED' }])) };
    await assert.rejects(startCommand(leaked, { command: 'x' }, env.context()), (error: unknown) => error instanceof ExecToolError && error.code === 'secret_in_env' && /环境变量 LEAKED/.test(error.message));
    const broken = { ...env.deps, blobs, launcher: refusing(new Error('规则编译不过')) };
    await assert.rejects(startCommand(broken, { command: 'x' }, env.context()), (error: unknown) => error instanceof ExecToolError && error.code === 'sandbox_setup_failed');
    assert.equal(staged.length, 2);
    assert.deepEqual(staged.map((file) => fs.existsSync(file)), [false, false], '暂存文件都删了');
    assert.equal(env.network.ended, 2, '联网登记收回');
  } finally { env.cleanup(); }
});

test('[06-3.4] startCommand：stdin 原样交给启动请求，超过 1 MB 直接拒绝；后台进程不设超时、不取文件快照', async () => {
  const env = runEnv({ launcher: { script: () => ({ holdOpen: true }) } });
  try {
    await assert.rejects(startCommand(env.deps, { command: 'x', stdin: 'a'.repeat(MAX_STDIN_BYTES + 1) }, env.context()), RangeError);
    const background = await startCommand(env.deps, { command: 'server', stdin: 'in', background: { name: 'dev' } }, env.context(), { background: true });
    assert.equal(new TextDecoder().decode(env.launcher.launches[0]?.stdin), 'in');
    assert.equal(env.clock.pending(), 0, '后台进程没有计时');
    writeFile(env.workspace, 'later.txt', 'x');
    env.launcher.processes[0]?.finish({ exitCode: 0 });
    const result = await background.run.result;
    assert.deepEqual(result.effects, { created: [], modified: [], deleted: [], complete: false });
  } finally { env.cleanup(); }
});

test('[06-4.4 第 3 档] startCommand：进沙箱的命令非零退出、错误输出里有提示和边界外路径，结果里补一条推断的拦截；第 2 档已有记录、不进沙箱、退出码为 0 时不推断', async () => {
  const stderr = [{ stream: 'stderr' as const, text: 'touch: /nowhere/outside.txt: Operation not permitted\n' }];
  const env = runEnv({ launcher: { script: (request) => ({ output: stderr, exitCode: request.args.join(' ').includes('fine') ? 0 : 1 }) } });
  try {
    const inferred = await (await startCommand(env.deps, { command: 'touch /nowhere/outside.txt' }, env.context())).run.result;
    assert.deepEqual(inferred.denials.map((denial) => [denial.op, denial.target, denial.via]), [['write', '/nowhere/outside.txt', 'inferred']]);
    const succeeded = await (await startCommand(env.deps, { command: 'fine' }, env.context())).run.result;
    assert.deepEqual(succeeded.denials, []);
    const outside = await (await startCommand(env.deps, { command: 'touch /nowhere/outside.txt' }, env.context({ sandbox: 'none' }))).run.result;
    assert.deepEqual(outside.denials, [], '不进沙箱的运行没有第 2、3 档');
  } finally { env.cleanup(); }
  const reported = runEnv({ launcher: { script: () => ({ output: stderr, exitCode: 1, denials: [{ op: 'write', target: '/nowhere/outside.txt', via: 'os_log', at: 1 as never }] }) } });
  try {
    const result = await (await startCommand(reported.deps, { command: 'x' }, reported.context())).run.result;
    assert.deepEqual(result.denials.map((denial) => denial.via), ['os_log'], '第 2 档已经报了，不再叠第 3 档');
  } finally { reported.cleanup(); }
});

test('[06b-6.4] startCommand：进程退出后才知道启动失败（exited 拒绝）：result 以 sandbox_setup_failed 拒绝，输出和计时照常收尾', async () => {
  const env = runEnv({ launcher: { script: () => ({ output: [{ stream: 'stderr', text: 'product-helper: bad_spec\n' }], exitedError: '规则编译不过' }) } });
  try {
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    const settled = await Promise.allSettled([started.run.result, started.summary, drain(started.run)]);
    const first = settled[0];
    assert.equal(first.status, 'rejected');
    const reason: unknown = first.status === 'rejected' ? first.reason : undefined;
    assert.ok(reason instanceof ExecToolError && reason.code === 'sandbox_setup_failed');
    assert.match(reason.message, /规则编译不过/);
    assert.equal(settled[2].status, 'fulfilled', '输出通道已收尾');
    assert.equal(env.clock.pending(), 0, '计时已取消');
  } finally { env.cleanup(); }
});

test('[06-4.3] startCommand：联网登记。runId 在问策略之前就定了，结果的 networkHosts 取自登记，运行结束登记收回', async () => {
  const env = runEnv({ launcher: { script: () => ({}) } });
  try {
    env.network.hosts.push('example.com', 'registry.example.org');
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    assert.equal(env.policyRequests[0]?.runId, started.run.runId);
    assert.equal(env.network.ended, 0, '运行中不收回');
    const result = await started.run.result;
    assert.deepEqual(result.networkHosts, ['example.com', 'registry.example.org']);
    assert.equal(env.network.ended, 1);
    const free = await (await startCommand(env.deps, { command: 'x' }, env.context({ sandbox: 'none' }))).run.result;
    assert.deepEqual(free.networkHosts, [], '不进沙箱的运行没有登记');
    assert.equal(env.network.ended, 1);
  } finally { env.cleanup(); }
});

test('[06-4.3] startCommand：没走到运行就失败（启动被拒、stdin 超限、进程退出后才发现启动失败）：联网登记也收回', async () => {
  const refused = runEnv({ launcher: { script: () => ({ setupError: '规则编译不过' }) } });
  try {
    await assert.rejects(startCommand(refused.deps, { command: 'x' }, refused.context()), (error) => error instanceof ExecToolError && error.code === 'sandbox_setup_failed');
    assert.equal(refused.network.ended, 1);
  } finally { refused.cleanup(); }
  const tooBig = runEnv();
  try {
    await assert.rejects(startCommand(tooBig.deps, { command: 'x', stdin: 'a'.repeat(MAX_STDIN_BYTES + 1) }, tooBig.context()), RangeError);
    assert.equal(tooBig.network.ended, 1);
  } finally { tooBig.cleanup(); }
  const late = runEnv({ launcher: { script: () => ({ exitedError: '启动失败' }) } });
  try {
    const started = await startCommand(late.deps, { command: 'x' }, late.context());
    await assert.rejects(started.run.result, ExecToolError);
    assert.equal(late.network.ended, 1);
  } finally { late.cleanup(); }
});
