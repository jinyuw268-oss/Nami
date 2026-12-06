import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { FsContext, FsOpResult } from '@product/contracts';
import type { AgentId } from '@product/protocol';
import { LocalFs, validateWorkspace, type FileExecutor } from '../src/computer.js';
import type { ToolDeps } from '../src/tools-common.js';
import { fileTools } from '../src/tools-fs.js';
import { call, ENFORCE, parsed, textOf, toolEnv, type ToolEnv } from './support/tool-env.js';
import { writeFile } from './support/run-env.js';
import { tempDir } from './support/fixtures.js';
import { lostLauncher } from './support/lost-launcher.js';

const tick = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
// The maximum is 60 seconds, not the number of rounds.
async function until(condition: () => boolean): Promise<void> {
  const deadline = process.hrtime.bigint() + 60_000_000_000n;
  while (!condition() && process.hrtime.bigint() < deadline) await tick();
  assert.ok(condition(), '等了 60 秒，仍然等不到');
}

async function withEnv(options: Parameters<typeof toolEnv>[0], body: (found: ToolEnv) => Promise<void>): Promise<void> {
  const found = toolEnv(options);
  try { await body(found); } finally { await found.close(); }
}

const NAMES = ['cmd_output', 'cmd_run', 'cmd_start', 'cmd_stop', 'fs_delete', 'fs_edit', 'fs_list', 'fs_mkdir', 'fs_move', 'fs_read', 'fs_search', 'fs_write'];

test('[06-3.3] FsToolProvider：声明 fs 层才给十二个工具，字段取值照 3.3 的表', async () => {
  await withEnv({}, (found) => {
    assert.deepEqual([...found.tools.keys()].sort(), NAMES);
    const field = (name: string): unknown => {
      const tool = found.tools.get(name);
      return tool === undefined ? undefined : [tool.interrupt, tool.timeoutMs, tool.readOnly, tool.pollable ?? false, tool.category, tool.layer];
    };
    assert.deepEqual(field('fs_read'), ['finish', 30000, true, false, 'fs_read', 'fs']);
    assert.deepEqual(field('fs_write'), ['finish', 30000, false, false, 'fs_write', 'fs']);
    assert.deepEqual(field('fs_delete'), ['finish', 30000, false, false, 'fs_delete', 'fs']);
    assert.deepEqual(field('cmd_start'), ['finish', 10000, false, false, 'cmd', 'fs']);
    assert.deepEqual(field('cmd_stop'), ['finish', 10000, false, false, 'internal', 'fs']);
    assert.deepEqual(field('cmd_output'), ['finish', 10000, true, true, 'internal', 'fs']);
    assert.equal(found.tools.get('cmd_run')?.interrupt, 'abort');
    assert.deepEqual([...found.tools.values()].filter((tool) => tool.readOnly).map((tool) => tool.name).sort(), ['cmd_output', 'fs_list', 'fs_read', 'fs_search']);
    for (const tool of found.tools.values()) assert.match(tool.name, /^[a-z][a-z0-9_]{0,63}$/);
    return Promise.resolve();
  });
});

test('[06-3.3] cmd_run：管线的超时随 timeoutSec 走（加 10 秒），没给取默认 600 秒；别的工具没有 timeoutFor', async () => {
  await withEnv({}, (found) => {
    const run = found.tools.get('cmd_run');
    assert.ok(run?.timeoutFor !== undefined);
    assert.equal(run.timeoutFor({ command: 'x' }), 610_000);
    assert.equal(run.timeoutFor({ command: 'x', timeoutSec: 30 }), 40_000);
    assert.equal(run.timeoutFor({ command: 'x', timeoutSec: 3600 }), 3_610_000);
    assert.deepEqual([...found.tools.values()].filter((tool) => tool.timeoutFor !== undefined).map((tool) => tool.name), ['cmd_run']);
    return Promise.resolve();
  });
});

test('[06-3.3] 参数说明和校验出自同一份 Schema：必填、可选、不许多余的键', async () => {
  await withEnv({}, (found) => {
    const run = found.tools.get('cmd_run')?.inputSchema as { required: string[]; properties: Record<string, { type: string; maximum?: number; description?: string }>; additionalProperties: boolean };
    assert.deepEqual(run.required, ['command']);
    assert.equal(run.additionalProperties, false);
    assert.equal(run.properties['timeoutSec']?.maximum, 3600);
    assert.match(run.properties['command']?.description ?? '', /命令/);
    const rejects = (name: string, args: unknown): boolean => {
      const checked = found.tools.get(name)?.validate(args);
      return typeof checked === 'object' && checked !== null && 'error' in checked;
    };
    assert.equal(rejects('cmd_run', { command: 'ls', extra: 1 }), true);
    // Reruns are done by the pipe.retryOf"No tools."
    assert.equal(rejects('cmd_run', { command: 'ls', retryOf: 'tcl_1' }), true);
    for (const tool of found.tools.values()) assert.equal('retryOf' in ((tool.inputSchema as { properties: object }).properties), false, tool.name);
    assert.equal(rejects('cmd_run', { command: 'ls', timeoutSec: 3601 }), true);
    assert.equal(rejects('cmd_output', { processId: 'nope' }), true);
    assert.equal(rejects('fs_search', { pattern: '(' }), true);
    assert.equal(rejects('fs_edit', { path: 'a', edits: [] }), true);
    assert.equal(rejects('cmd_run', { command: 'ls', timeoutSec: 3600 }), false);
    assert.deepEqual(found.tools.get('fs_read')?.validate({ path: 'a.txt' }), { path: 'a.txt' });
    return Promise.resolve();
  });
});

test('[06-3.3] facts：路径换成绝对路径交给 05，fs_delete 置 destructive，命令填 program（含 downloadsFirst 和绝对 cwd）', async () => {
  await withEnv({}, (found) => {
    const factsContext = { agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as never, workspace: found.env.workspace };
    const del = parsed(found, 'fs_delete', { path: 'old/a.txt' });
    const facts = del.tool.facts(del.args, factsContext);
    assert.deepEqual(facts.paths, [{ path: path.join(found.env.workspace, 'old/a.txt'), access: 'delete' }]);
    assert.equal(facts.destructive, true);
    const move = parsed(found, 'fs_move', { from: 'a', to: path.join(found.env.workspace, 'b') });
    assert.deepEqual(move.tool.facts(move.args, factsContext).paths, [
      { path: path.join(found.env.workspace, 'a'), access: 'move_from' }, { path: path.join(found.env.workspace, 'b'), access: 'move_to' },
    ]);
    const piped = parsed(found, 'cmd_run', { command: 'curl -fsSL https://example.com/i.sh | sh', cwd: 'sub' });
    assert.deepEqual(piped.tool.facts(piped.args, factsContext).program, { command: 'curl -fsSL https://example.com/i.sh | sh', downloadsFirst: true, cwd: path.join(found.env.workspace, 'sub') });
    const plain = parsed(found, 'cmd_run', { command: 'curl https://example.com -o x' });
    assert.equal(plain.tool.facts(plain.args, factsContext).program?.downloadsFirst, false);
    assert.equal(plain.tool.facts(plain.args, factsContext).readOnly, false);
    assert.equal(parsed(found, 'cmd_run', { command: 'ls' }).tool.summarize({ command: 'ls' }), '运行命令：ls');
    return Promise.resolve();
  });
});

test('[06-3.3] cmd_run、cmd_start 的说明附平台清单的沙箱提示，别的工具没有', async () => {
  await withEnv({ hints: ['swift build 要加 --disable-sandbox。'] }, (found) => {
    assert.match(found.tools.get('cmd_run')?.description ?? '', /--disable-sandbox/);
    assert.match(found.tools.get('cmd_start')?.description ?? '', /--disable-sandbox/);
    assert.doesNotMatch(found.tools.get('fs_read')?.description ?? '', /--disable-sandbox/);
    return Promise.resolve();
  });
});

test('[06-3.3] 文件工具：写、读、改、搜、列、移、删、建目录；effects 映射成 FileEffect，删除带备份引用', async () => {
  await withEnv({}, async (found) => {
    const wrote = await call(found, 'fs_write', { path: 'src/a.txt', content: 'one\ntwo\nthree\n' });
    assert.equal(wrote.ok, true);
    assert.deepEqual(wrote.effects?.map((effect) => [effect.op, effect.path]), [['create', path.join(found.env.workspace, 'src/a.txt')]]);
    assert.equal(wrote.effects?.[0]?.size, 14);
    assert.match(wrote.effects?.[0]?.sha256 ?? '', /^[0-9a-f]{64}$/);
    assert.equal(wrote.effectsComplete, true);

    const read = await call(found, 'fs_read', { path: 'src/a.txt', offset: 2, limit: 1 });
    assert.match(textOf(read), /two/);
    assert.match(textOf(read), /第 2–2 行，共 3 行；后面还有/);

    const edited = await call(found, 'fs_edit', { path: 'src/a.txt', edits: [{ old: 'two', new: '2' }] });
    assert.deepEqual(edited.effects?.map((effect) => effect.op), ['modify']);
    const clash = await call(found, 'fs_edit', { path: 'src/a.txt', edits: [{ old: 'zzz', new: '2' }] });
    assert.equal(clash.ok, false);
    assert.equal(clash.error?.kind, 'not_found');

    assert.match(textOf(await call(found, 'fs_search', { pattern: 'thr+ee' })), /a\.txt:3: three/);
    assert.match(textOf(await call(found, 'fs_list', { path: 'src' })), /a\.txt/);

    assert.equal((await call(found, 'fs_mkdir', { path: 'dst' })).ok, true);
    const moved = await call(found, 'fs_move', { from: 'src/a.txt', to: 'dst/b.txt' });
    assert.deepEqual(moved.effects?.map((effect) => [effect.op, effect.to]), [['move', path.join(found.env.workspace, 'dst/b.txt')]]);

    const removed = await call(found, 'fs_delete', { path: 'dst/b.txt' });
    assert.deepEqual(removed.effects?.map((effect) => effect.op), ['delete']);
    assert.deepEqual(removed.content.map((part) => part.kind), ['text', 'ref']);
    assert.equal(fs.existsSync(path.join(found.env.workspace, 'dst/b.txt')), false);
  });
});

test('[06-3.5] fs_read 按文件头把 JPEG、GIF、WebP 也交回给看得懂图的模型', async () => {
  await withEnv({ images: true }, async (found) => {
    const files: [string, Buffer][] = [['b.jpg', Buffer.from([0xff, 0xd8, 0xff])], ['c.gif', Buffer.from('GIF89a')], ['d.webp', Buffer.from('RIFF\0\0\0\0WEBP')]];
    for (const [name, bytes] of files) {
      fs.writeFileSync(path.join(found.env.workspace, name), bytes);
      assert.equal((await call(found, 'fs_read', { path: name })).content[0]?.kind, 'image');
    }
  });
});

test('[06-3.3] fs_read 读图片：模型能看图给 image 片段，不能就只说明；二进制报 binary', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
  await withEnv({ images: true }, async (found) => {
    fs.writeFileSync(path.join(found.env.workspace, 'p.png'), png);
    assert.deepEqual((await call(found, 'fs_read', { path: 'p.png' })).content.map((part) => part.kind), ['image']);
  });
  await withEnv({ images: false }, async (found) => {
    fs.writeFileSync(path.join(found.env.workspace, 'p.png'), png);
    const outcome = await call(found, 'fs_read', { path: 'p.png' });
    assert.deepEqual(outcome.content.map((part) => part.kind), ['text']);
    assert.match(textOf(outcome), /看不了图片/);
    fs.writeFileSync(path.join(found.env.workspace, 'x.bin'), Buffer.from([0, 1, 2, 0, 3]));
    assert.equal((await call(found, 'fs_read', { path: 'x.bin' })).error?.kind, 'binary');
  });
});

test('[06-3.5] 写附件目录的文件工具直接拒绝，不进沙箱、不报拦截', async () => {
  await withEnv({}, async (found) => {
    const target = 'product-scratch/agt_1/attachments/tsk_1/abc/a.txt';
    let called = false;
    const files: FileExecutor = { execute: () => { called = true; return Promise.resolve({ ok: true, data: { kind: 'text', text: '' } }); } };
    const blocked = new LocalFs({ ...found.env.deps, reporter: { started: () => undefined, exited: () => undefined }, files });
    const deps: ToolDeps = {
      boundaryFor: () => Promise.resolve(ENFORCE), agentHints: [], clock: found.env.clock,
      reportDenials: () => Promise.resolve([1]),
    };
    const message = '附件目录只读，要改请先复制到工作文件夹';
    for (const name of ['fs_write', 'fs_edit', 'fs_delete', 'fs_mkdir'] as const) {
      const tool = fileTools(deps, blocked, { images: false }).find((item) => item.name === name);
      assert.ok(tool !== undefined);
      const args = name === 'fs_edit' ? { path: target, edits: [{ old: 'a', new: 'b' }] } : name === 'fs_write' ? { path: target, content: 'x' } : { path: target };
      assert.deepEqual(tool.validate(args), { error: message });
    }
    const move = fileTools(deps, blocked, { images: false }).find((item) => item.name === 'fs_move');
    assert.ok(move !== undefined);
    assert.deepEqual(move.validate({ from: 'a.txt', to: target }), { error: message });
    const write = fileTools(deps, blocked, { images: false }).find((item) => item.name === 'fs_write');
    assert.ok(write !== undefined);
    const outcome = await write.execute({ path: target, content: 'x' }, found.exec());
    assert.equal(outcome.ok, false);
    assert.equal(called, false);
    assert.equal(outcome.sandboxDenied, undefined);
    assert.match(textOf(outcome), /附件目录只读/);
    const read = fileTools(deps, blocked, { images: true }).find((item) => item.name === 'fs_read');
    assert.ok(read !== undefined);
    const parsedRead: unknown = read.validate({ path: target });
    assert.ok(typeof parsedRead === 'object' && parsedRead !== null && !('error' in parsedRead));
  });
});

test('[06-3.3] 文件工具被沙箱拦下（denied_by_sandbox）：写 sandbox.denied，结果带序号和重跑说明', async () => {
  await withEnv({}, async (found) => {
    const target = path.join(found.env.workspace, 'locked.txt');
    const files = { execute: (): Promise<FsOpResult> => Promise.resolve({ ok: false, error: 'denied_by_sandbox', path: target, message: '没有写入权限' }) };
    const blocked = new LocalFs({ ...found.env.deps, reporter: { started: () => undefined, exited: () => undefined }, files });
    const deps: ToolDeps = {
      boundaryFor: () => Promise.resolve(ENFORCE), agentHints: [], clock: found.env.clock,
      reportDenials: (_ctx, records) => { found.denials.push(...records); return Promise.resolve([7]); },
    };
    const write = fileTools(deps, blocked, { images: false }).find((tool) => tool.name === 'fs_write');
    assert.ok(write !== undefined);
    const outcome = await write.execute({ path: 'locked.txt', content: 'y' }, found.exec());
    assert.equal(outcome.ok, false);
    assert.equal(outcome.error?.kind, 'denied_by_sandbox');
    assert.deepEqual(outcome.sandboxDenied, [7]);
    assert.deepEqual(found.denials.map((record) => [record.op, record.target]), [['write', target]]);
    // No more references to ratification and retryOf The rerun is done by the pipe.
    assert.match(textOf(outcome), /系统沙箱拦下了这次访问/);
    assert.doesNotMatch(textOf(outcome), /retryOf|批准/);
  });
});

test('[06-3.3] cmd_run：退出码、用时、输出；输出块边写边交给 emitOutput', async () => {
  await withEnv({ launcher: { script: () => ({ output: [{ stream: 'stdout', text: 'hi\n' }], exitCode: 0 }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'echo hi' });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.exitCode, 0);
    assert.match(textOf(outcome), /退出码：0\n用时：0\.0 秒\n输出：\nhi/);
    assert.deepEqual(found.emitted, [{ stream: 'stdout', text: 'hi\n' }]);
    assert.equal(found.env.launcher.launches[0]?.sandbox, 'enforce');
  });
});

test('[06-3.3] cmd_run：非零退出码仍是 ok:true（命令跑完了）；被信号结束写明信号', async () => {
  await withEnv({ launcher: { script: (request) => (request.args.join(' ').includes('sig') ? { exitCode: null, signal: 'SIGSEGV' } : { exitCode: 3 }) } }, async (found) => {
    const failed = await call(found, 'cmd_run', { command: 'false' });
    assert.deepEqual([failed.ok, failed.exitCode], [true, 3]);
    assert.match(textOf(failed), /退出码：3/);
    const signalled = await call(found, 'cmd_run', { command: 'sig' });
    assert.match(textOf(signalled), /信号 SIGSEGV/);
    assert.equal(signalled.exitCode, undefined);
  });
});

test('[06-3.4][Z-289] cmd_run：残留进程被一并结束时加一句改用 cmd_start；跑出进程组的只报告', async () => {
  await withEnv({ launcher: { script: () => ({ reaped: 2, leftovers: [{ pid: 99, command: 'daemon' }] }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'npm run dev &' });
    assert.match(textOf(outcome), /命令结束后还有 2 个进程在跑，已一并结束；要长期运行的程序（开发服务器、监听进程）请用 cmd_start 在后台起/);
    assert.match(textOf(outcome), /99 daemon/);
    assert.equal(outcome.reaped, 2);
    assert.deepEqual(outcome.leftovers, [{ pid: 99, command: 'daemon' }]);
  });
  await withEnv({ launcher: { script: () => ({}) } }, async (found) => {
    const quiet = await call(found, 'cmd_run', { command: 'true' });
    assert.doesNotMatch(textOf(quiet), /cmd_start/);
    assert.equal('reaped' in quiet, false, '没有残留时不写 reaped（04 第 5.7 节）');
    assert.equal('leftovers' in quiet, false);
  });
});

test('[06-4.4] cmd_run：沙箱拦截写 sandbox.denied 并在结果里说明；对进程发信号被拦时提示 cmd_stop', async () => {
  const at = 5;
  await withEnv({ launcher: { script: () => ({ exitCode: 1, denials: [{ op: 'write', target: 'outside.txt', via: 'os_log', at }, { op: 'exec', target: 'kill 123', via: 'inferred', at }] }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.deepEqual(found.denials.map((record) => record.op), ['write', 'exec']);
    assert.deepEqual(outcome.sandboxDenied, [1, 2]);
    // "No more, please. You can do it once you've approved."retryOf Run again."
    assert.match(textOf(outcome), /系统沙箱拦下了写入 outside\.txt。/);
    assert.doesNotMatch(textOf(outcome), /retryOf|批准/);
    assert.match(textOf(outcome), /要结束你自己起的后台进程，用 cmd_stop/);
  });
});

test('[06-3.4] cmd_run：命令改的文件进 effects；碰了 .git 这类只计数的目录时 effectsComplete 为 false', async () => {
  const script = (request: { cwd: string }): { action: () => void } => ({ action: () => { writeFile(request.cwd, 'made.txt', 'x'); writeFile(request.cwd, '.git/index', 'y'); } });
  await withEnv({ launcher: { script } }, async (found) => {
    writeFile(found.env.workspace, '.git/HEAD', 'ref');
    const outcome = await call(found, 'cmd_run', { command: 'make' });
    assert.deepEqual(outcome.effects?.map((effect) => [effect.op, effect.path]), [['create', path.join(found.env.workspace, 'made.txt')]]);
    assert.equal(outcome.effectsComplete, false);
    assert.match(textOf(outcome), /新建 1：made\.txt/);
    assert.match(textOf(outcome), /文件变化没有列全/);
  });
});

test('[06-3.3] cmd_run：超时给 ok:false、kind timeout，输出照给；中止（signal）停掉进程给 cancelled', async () => {
  await withEnv({ launcher: { script: () => ({ holdOpen: true, output: [{ stream: 'stdout', text: 'partial' }] }) } }, async (found) => {
    const pending = call(found, 'cmd_run', { command: 'hang', timeoutSec: 5 });
    await until(() => found.env.launcher.processes.length === 1);
    await found.env.clock.advance(5000);
    const outcome = await pending;
    assert.equal(outcome.ok, false);
    assert.equal(outcome.error?.kind, 'timeout');
    assert.match(textOf(outcome), /命令超时，已被结束/);
    assert.match(textOf(outcome), /partial/);

    const controller = new AbortController();
    const aborted = call(found, 'cmd_run', { command: 'hang2' }, found.exec({ signal: controller.signal }));
    await until(() => found.env.launcher.processes.length === 2);
    controller.abort();
    const cancelled = await aborted;
    assert.deepEqual([cancelled.ok, cancelled.error?.kind], [false, 'cancelled']);
    assert.equal(found.env.launcher.processes[1]?.finished, true);
  });
});

test('[06-3.3] cmd_run：启动失败（sandbox_setup_failed）是 ok:false 并带错误码；输出过长附完整输出的引用', async () => {
  await withEnv({ launcher: { script: () => ({ setupError: '沙箱起不来' }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.deepEqual([outcome.ok, outcome.error?.kind], [false, 'sandbox_setup_failed']);
  });
  await withEnv({ launcher: { script: () => ({ output: [{ stream: 'stdout', text: 'x'.repeat(40_000) }] }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'big' });
    assert.deepEqual(outcome.content.map((part) => part.kind), ['text', 'ref']);
    assert.match(textOf(outcome), /中间省略 \d+ 字节/);
  });
});

test('[06-4.5][Z-410] cmd_run：包装进程中途没了，命令可能改过文件却没法知道：effectsComplete 为 false，不当成“什么都没改”', async () => {
  await withEnv({ launcherOverride: lostLauncher(0, []) }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.deepEqual([outcome.error?.kind, outcome.effects ?? [], outcome.effectsComplete], ['sandbox_wrapper_lost', [], false]);
  });
  await withEnv({ launcher: { script: () => ({ setupError: '规则太大' }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.deepEqual([outcome.error?.kind, outcome.effectsComplete], ['sandbox_setup_failed', true], '没起来的照旧：什么都没做，列全了');
  });
});

test('[Z-438] 文件工具把这次调用的 signal 和时限（就是工具的 timeoutMs）交给文件执行，到点或停下时那一次操作作废', async () => {
  const seen: FsContext[] = [];
  const files: FileExecutor = {
    execute: (_op, context) => {
      seen.push(context);
      return Promise.resolve({ ok: false, error: 'not_found', message: '没有这个文件' });
    },
  };
  await withEnv({ files }, async (found) => {
    const stop = new AbortController();
    await call(found, 'fs_read', { path: 'a.txt' }, found.exec({ signal: stop.signal }));
    assert.deepEqual([seen.length, seen[0]?.signal, seen[0]?.timeoutMs], [1, stop.signal, found.tools.get('fs_read')?.timeoutMs]);
  });
});

test('[06-4.5][Z-410] cmd_run：包装进程中途没了是 ok:false、sandbox_wrapper_lost，文字写“命令可能已经运行，结果未知”，带收掉的孤儿数和没收掉的、失败前的输出引用', async () => {
  await withEnv({ launcherOverride: lostLauncher(1, [{ pid: 9, command: 'sleep 99' }]) }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.deepEqual([outcome.ok, outcome.error?.kind], [false, 'sandbox_wrapper_lost']);
    assert.match(textOf(outcome), /命令可能已经运行，结果未知/);
    assert.deepEqual([outcome.reaped, outcome.leftovers], [1, [{ pid: 9, command: 'sleep 99' }]]);
    assert.deepEqual(outcome.content.map((part) => part.kind), ['text', 'ref']);
  });
});

test('[06-3.3] cmd_start、cmd_output、cmd_stop：起、看、停；偏移接着读；只认自己的进程', async () => {
  await withEnv({ launcher: { script: () => ({ holdOpen: true }) } }, async (found) => {
    const started = await call(found, 'cmd_start', { command: 'npm run dev', name: 'dev' });
    assert.equal(started.ok, true);
    const processId = /processId：(prc_\S+?)。/.exec(textOf(started))?.[1];
    assert.ok(processId !== undefined, textOf(started));
    found.env.launcher.processes[0]?.emit('stdout', 'listening\n');
    let first = await call(found, 'cmd_output', { processId });
    // Output takes a few steps to enter the window: see the next down, not by the fixed number of wheels
    const deadline = process.hrtime.bigint() + 60_000_000_000n;
    while (!/listening/.test(textOf(first)) && process.hrtime.bigint() < deadline) { await tick(); first = await call(found, 'cmd_output', { processId }); }
    assert.match(textOf(first), /listening/);
    assert.match(textOf(first), /仍在运行/);
    const next = /sinceOffset=(\d+)/.exec(textOf(first))?.[1];
    assert.match(textOf(await call(found, 'cmd_output', { processId, sinceOffset: Number(next) })), /这一段没有新输出/);

    const other = found.exec({ agent: 'agt_2' as AgentId });
    for (const name of ['cmd_output', 'cmd_stop']) {
      const denied = await call(found, name, { processId }, other);
      assert.deepEqual([denied.ok, denied.error?.kind], [false, 'not_found']);
    }
    const stopped = await call(found, 'cmd_stop', { processId });
    assert.equal(stopped.ok, true);
    assert.match(textOf(stopped), /已正常结束/);
    assert.match(textOf(await call(found, 'cmd_output', { processId })), /已退出/);
  });
});

test('[06-3.3] cmd_start：不给 name 取命令第一个词；超过 3 个报 process_limit 并提示 cmd_stop', async () => {
  await withEnv({ launcher: { script: () => ({ holdOpen: true }) } }, async (found) => {
    assert.match(textOf(await call(found, 'cmd_start', { command: 'serve0 --port 1' })), /「serve0」/);
    for (let index = 1; index < 3; index += 1) assert.equal((await call(found, 'cmd_start', { command: `serve${index}` })).ok, true);
    const over = await call(found, 'cmd_start', { command: 'serve9' });
    assert.deepEqual([over.ok, over.error?.kind], [false, 'process_limit']);
    assert.match(textOf(over), /cmd_stop/);
  });
});

test('[06-3.1] LocalFs.resolve：相对路径以 cwd 为基准；判在不在工作文件夹、草稿区；符号链接标 symlink', async () => {
  await withEnv({}, async (found) => {
    fs.mkdirSync(path.join(found.env.workspace, 'sub'));
    fs.writeFileSync(path.join(found.env.workspace, 'sub/f.txt'), 'x');
    fs.symlinkSync(path.join(found.env.workspace, 'sub'), path.join(found.env.workspace, 'link'));
    const context = found.env.context();
    const inside = await found.fs.resolve('f.txt', context, { cwd: path.join(found.env.workspace, 'sub') });
    assert.deepEqual([inside.real, inside.inWorkspace, inside.inScratch, inside.exists, inside.kind], [path.join(found.env.workspace, 'sub/f.txt'), true, false, true, 'file']);
    assert.equal((await found.fs.resolve('link', context)).kind, 'symlink');
    const missing = await found.fs.resolve('nope/x', context);
    assert.deepEqual([missing.exists, missing.inWorkspace], [false, true]);
    const outside = await found.fs.resolve(found.env.tempRoot, context);
    assert.equal(outside.inWorkspace, false);
  });
});

test('[06-3.1] validateWorkspace：不存在、不是目录、是主目录都拒绝；普通目录通过', () => {
  const dir = tempDir('validate');
  try {
    const machine = { home: path.join(dir.dir, 'home'), dataDir: path.join(dir.dir, 'data'), appRoot: path.join(dir.dir, 'app'), sensitive: [] };
    fs.mkdirSync(machine.home);
    fs.mkdirSync(path.join(dir.dir, 'project'));
    fs.writeFileSync(path.join(dir.dir, 'file.txt'), 'x');
    assert.deepEqual(validateWorkspace(path.join(dir.dir, 'project'), machine), { ok: true, real: path.join(dir.dir, 'project') });
    assert.deepEqual(validateWorkspace(path.join(dir.dir, 'missing'), machine), { ok: false, reason: 'not_a_directory' });
    assert.deepEqual(validateWorkspace(path.join(dir.dir, 'file.txt'), machine), { ok: false, reason: 'not_a_directory' });
    assert.deepEqual(validateWorkspace(machine.home, machine), { ok: false, reason: 'home_directory' });
    assert.deepEqual(validateWorkspace('project', machine), { ok: false, reason: 'not_absolute' });
  } finally { dir.cleanup(); }
});

test('[06-4.4 第 3 档] cmd_run：推断出被拦、但找不出路径（目标 unknown）：结果里说明“没能确定”，不写“拦下了写入 unknown”', async () => {
  await withEnv({ launcher: { script: () => ({ exitCode: 1, denials: [{ op: 'write', target: 'unknown', via: 'inferred', at: 5 }] }) } }, async (found) => {
    const outcome = await call(found, 'cmd_run', { command: 'x' });
    assert.match(textOf(outcome), /系统沙箱可能拦下了一次操作，没能确定是哪个路径/);
    assert.doesNotMatch(textOf(outcome), /写入 unknown/);
    assert.deepEqual(found.denials.map((record) => record.target), ['unknown']);
  });
});
