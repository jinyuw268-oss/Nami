import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { BlobStore, FsContext, FsOp, FsOpResult } from '@product/contracts';
import type { AgentId, TaskId, ToolCallId } from '@product/protocol';
import { MemoryBlobs } from '@product/testkit';
import { LocalFileOps } from '../src/file-ops.js';
import { compileGlob } from '../src/glob.js';
import { sha256Hex } from '../src/file-common.js';
import { tempDir } from './support/fixtures.js';
import { readBlob } from './support/run-env.js';

const root = tempDir('fileops');
after(() => { root.cleanup(); });
const blobs = new MemoryBlobs();
const ops = new LocalFileOps({ blobs });
let counter = 0;

function workspace(): { ws: string; ctx: FsContext } {
  counter += 1;
  const ws = path.join(root.dir, `ws${counter}`);
  fs.mkdirSync(ws, { recursive: true });
  return {
    ws,
    ctx: {
      agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace: ws,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] },
    },
  };
}
const put = (ws: string, relative: string, content: string | Uint8Array): void => {
  fs.mkdirSync(path.dirname(path.join(ws, relative)), { recursive: true });
  fs.writeFileSync(path.join(ws, relative), content);
};
const text = (ws: string, relative: string): string => fs.readFileSync(path.join(ws, relative), 'utf8');
const run = (op: FsOp, ctx: FsContext): Promise<FsOpResult> => ops.execute(op, ctx);
function ok(result: FsOpResult): Extract<FsOpResult, { ok: true }> {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result as Extract<FsOpResult, { ok: true }>;
}
function fail(result: FsOpResult): Extract<FsOpResult, { ok: false }> {
  assert.equal(result.ok, false, JSON.stringify(result));
  return result as Extract<FsOpResult, { ok: false }>;
}

test('[06-3.3] compileGlob：* 一段里任意个字符、** 任意层、? 一个字符、{a,b}；没有斜杠的模式按文件名在任意层匹配', () => {
  const ts = compileGlob('*.ts');
  assert.deepEqual([ts('a.ts'), ts('src/deep/a.ts'), ts('a.tsx'), ts('src/a.js')], [true, true, false, false]);
  const nested = compileGlob('src/**/*.ts');
  assert.deepEqual([nested('src/a.ts'), nested('src/x/y/a.ts'), nested('lib/a.ts')], [true, true, false]);
  const star = compileGlob('src/*.ts');
  assert.deepEqual([star('src/a.ts'), star('src/x/a.ts')], [true, false]);
  assert.equal(compileGlob('file?.md')('file1.md'), true);
  assert.equal(compileGlob('*.{md,txt}')('x/notes.txt'), true);
  assert.equal(compileGlob('*.{md,txt}')('x/notes.js'), false);
  assert.equal(compileGlob('a.b')('axb'), false, '点是字面的点');
});

test('[06-3.3] fs_read：带行号的文本、总行数、是否截断；offset 从 1 起，limit 按行；给出整个文件的 sha256', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'a.txt', 'one\ntwo\nthree\nfour\n');
  const full = ok(await run({ op: 'read', path: 'a.txt' }, ctx)).data as Record<string, unknown>;
  assert.deepEqual([full['startLine'], full['endLine'], full['totalLines'], full['truncated']], [1, 4, 4, false]);
  assert.equal(full['text'], '     1\tone\n     2\ttwo\n     3\tthree\n     4\tfour');
  assert.equal(full['sha256'], sha256Hex(Buffer.from('one\ntwo\nthree\nfour\n')));
  const part = ok(await run({ op: 'read', path: path.join(ws, 'a.txt'), offset: 2, limit: 2 }, ctx)).data as Record<string, unknown>;
  assert.deepEqual([part['text'], part['truncated']], ['     2\ttwo\n     3\tthree', true]);
});

test('[06-3.3] fs_read：二进制只给大小（binary），图片返回图片内容，目录、不存在、太大各有各的错误码，路径是真实路径', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'blob.bin', Uint8Array.from([1, 2, 0, 3]));
  put(ws, 'pic.png', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));
  fs.mkdirSync(path.join(ws, 'dir'));
  const binary = fail(await run({ op: 'read', path: 'blob.bin' }, ctx));
  assert.equal(binary.error, 'binary');
  assert.match(binary.message, /4 字节/);
  const image = ok(await run({ op: 'read', path: 'pic.png' }, ctx)).data as Record<string, unknown>;
  assert.deepEqual([image['kind'], image['mime'], image['size']], ['image', 'image/png', 10]);
  assert.equal(fail(await run({ op: 'read', path: 'dir' }, ctx)).error, 'io_error');
  const missing = fail(await run({ op: 'read', path: 'nope.txt' }, ctx));
  assert.deepEqual([missing.error, missing.path], ['not_found', path.join(ws, 'nope.txt')]);
  put(ws, 'huge.txt', Buffer.alloc(10 * 1024 * 1024 + 1, 0x61));
  assert.equal(fail(await run({ op: 'read', path: 'huge.txt' }, ctx)).error, 'too_large');
});

test('[06-3.3] fs_list：depth 默认 1，glob 过滤，相对路径、种类、大小；按路径排序', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'b.txt', 'bb'); put(ws, 'a.md', 'a'); put(ws, 'sub/c.txt', 'ccc'); put(ws, 'sub/deep/d.txt', 'd');
  const flat = ok(await run({ op: 'list', path: '.' }, ctx)).data as { entries: { path: string; kind: string; size: number }[]; truncated: boolean };
  assert.deepEqual(flat.entries.map((entry) => [entry.path, entry.kind]), [['a.md', 'file'], ['b.txt', 'file'], ['sub', 'dir']]);
  assert.equal(flat.entries[1]?.size, 2);
  const deep = ok(await run({ op: 'list', path: '.', depth: 3, glob: '*.txt' }, ctx)).data as { entries: { path: string }[] };
  assert.deepEqual(deep.entries.map((entry) => entry.path), ['b.txt', 'sub/c.txt', 'sub/deep/d.txt']);
  assert.equal(fail(await run({ op: 'list', path: 'b.txt' }, ctx)).error, 'io_error');
});

test('[06-3.3] fs_search：按正则找文本，路径、行号、行文本；跳过二进制和 .git、node_modules；glob 过滤；maxResults 截断', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'src/a.ts', 'const needle = 1;\nother\nneedle again\n');
  put(ws, 'src/b.md', 'needle in docs\n');
  put(ws, 'node_modules/x/index.js', 'needle hidden\n');
  put(ws, '.git/config', 'needle hidden\n');
  put(ws, 'bin.dat', Uint8Array.from([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0x00]));
  const all = ok(await run({ op: 'search', pattern: 'needle' }, ctx)).data as { results: { path: string; line: number; text: string }[]; truncated: boolean };
  assert.deepEqual(all.results.map((hit) => [hit.path, hit.line]), [['src/a.ts', 1], ['src/a.ts', 3], ['src/b.md', 1]]);
  const onlyTs = ok(await run({ op: 'search', pattern: 'needle', glob: '*.ts' }, ctx)).data as { results: unknown[] };
  assert.equal(onlyTs.results.length, 2);
  const capped = ok(await run({ op: 'search', pattern: 'needle', maxResults: 1 }, ctx)).data as { results: unknown[]; truncated: boolean };
  assert.deepEqual([capped.results.length, capped.truncated], [1, true]);
  assert.equal(fail(await run({ op: 'search', pattern: '(' }, ctx)).error, 'io_error');
});

test('[06-3.3] fs_write：新建（连父目录）、覆盖，返回字节数、sha256、是否新建；effects 分新建与修改；expectedHash 对不上报 conflict 且不动文件', async () => {
  const { ws, ctx } = workspace();
  const created = ok(await run({ op: 'write', path: 'x/y/new.txt', content: '你好' }, ctx));
  assert.deepEqual(created.data, { bytes: 6, sha256: sha256Hex(new TextEncoder().encode('你好')), created: true });
  assert.deepEqual(created.effects, { created: [path.join(ws, 'x', 'y', 'new.txt')], modified: [], deleted: [] });
  const hash = sha256Hex(new TextEncoder().encode('你好'));
  const replaced = ok(await run({ op: 'write', path: 'x/y/new.txt', content: 'v2', expectedHash: hash }, ctx));
  assert.equal((replaced.data as { created: boolean }).created, false);
  assert.deepEqual(replaced.effects?.modified, [path.join(ws, 'x', 'y', 'new.txt')]);
  const stale = fail(await run({ op: 'write', path: 'x/y/new.txt', content: 'v3', expectedHash: hash }, ctx));
  assert.equal(stale.error, 'conflict');
  assert.equal(text(ws, 'x/y/new.txt'), 'v2');
  assert.equal(fail(await run({ op: 'write', path: 'gone.txt', content: 'x', expectedHash: hash }, ctx)).error, 'conflict');
  assert.equal(fail(await run({ op: 'write', path: 'x', content: 'x' }, ctx)).error, 'io_error', '目录不能当文件写');
  assert.deepEqual(fs.readdirSync(path.join(ws, 'x', 'y')), ['new.txt'], '没有留下临时文件');
});

test('[06-3.3] fs_write：覆盖时保留原来的权限位；内容超过 10 MB 报 too_large', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'run.sh', '#!/bin/sh\n');
  fs.chmodSync(path.join(ws, 'run.sh'), 0o755);
  ok(await run({ op: 'write', path: 'run.sh', content: '#!/bin/sh\necho\n' }, ctx));
  assert.equal(fs.statSync(path.join(ws, 'run.sh')).mode & 0o777, 0o755);
  assert.equal(fail(await run({ op: 'write', path: 'big.txt', content: 'a'.repeat(10 * 1024 * 1024 + 1) }, ctx)).error, 'too_large');
});

test('[06-3.3] fs_edit：按原文替换；找不到报 not_found、不唯一报 not_unique，出错时文件一个字都不改；replaceAll 全换；多处按顺序', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'e.txt', 'alpha beta alpha\ngamma\n');
  assert.equal(fail(await run({ op: 'edit', path: 'e.txt', edits: [{ old: 'alpha', new: 'A' }] }, ctx)).error, 'not_unique');
  assert.equal(fail(await run({ op: 'edit', path: 'e.txt', edits: [{ old: 'gamma', new: 'G' }, { old: 'missing', new: 'M' }] }, ctx)).error, 'not_found');
  assert.equal(text(ws, 'e.txt'), 'alpha beta alpha\ngamma\n', '第二处出错，第一处也不落盘');
  const done = ok(await run({ op: 'edit', path: 'e.txt', edits: [{ old: 'alpha', new: 'A', replaceAll: true }, { old: 'gamma', new: 'G' }] }, ctx));
  assert.equal(text(ws, 'e.txt'), 'A beta A\nG\n');
  assert.equal((done.data as { replacements: number }).replacements, 3);
  assert.equal((done.data as { sha256: string }).sha256, sha256Hex(new TextEncoder().encode('A beta A\nG\n')));
  assert.equal(fail(await run({ op: 'edit', path: 'e.txt', edits: [{ old: 'A', new: 'B' }], expectedHash: 'deadbeef' }, ctx)).error, 'conflict');
  put(ws, 'b.bin', Uint8Array.from([0, 1]));
  assert.equal(fail(await run({ op: 'edit', path: 'b.bin', edits: [{ old: 'x', new: 'y' }] }, ctx)).error, 'binary');
  assert.equal(fail(await run({ op: 'edit', path: 'nope', edits: [{ old: 'x', new: 'y' }] }, ctx)).error, 'not_found');
});

test('[06-3.3] fs_move：能确定来去，effects 报 moved；目标已存在要 overwrite；不能把目录移进自己', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'a.txt', 'a'); put(ws, 'b.txt', 'b'); put(ws, 'd/f.txt', 'f');
  const moved = ok(await run({ op: 'move', from: 'a.txt', to: 'sub/a2.txt' }, ctx));
  assert.deepEqual(moved.effects?.moved, [{ from: path.join(ws, 'a.txt'), to: path.join(ws, 'sub', 'a2.txt') }]);
  assert.equal(text(ws, 'sub/a2.txt'), 'a');
  assert.equal(fail(await run({ op: 'move', from: 'b.txt', to: 'sub/a2.txt' }, ctx)).error, 'conflict');
  ok(await run({ op: 'move', from: 'b.txt', to: 'sub/a2.txt', overwrite: true }, ctx));
  assert.equal(text(ws, 'sub/a2.txt'), 'b');
  assert.equal(fail(await run({ op: 'move', from: 'd', to: 'd/inner' }, ctx)).error, 'io_error');
  assert.equal(fail(await run({ op: 'move', from: 'nope', to: 'x' }, ctx)).error, 'not_found');
  assert.equal(fail(await run({ op: 'move', from: 'sub/a2.txt', to: 'd', overwrite: true }, ctx)).error, 'conflict', '不能覆盖目录');
});

test('[06-3.3] fs_delete：删除前把文件备份进大块内容并列出引用；非空目录要 recursive；统计文件数和字节数', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'one.txt', 'precious'); put(ws, 'tree/a.txt', 'aa'); put(ws, 'tree/sub/b.txt', 'bbb');
  const single = ok(await run({ op: 'delete', path: 'one.txt' }, ctx));
  assert.equal(fs.existsSync(path.join(ws, 'one.txt')), false);
  assert.equal(single.effects?.backups?.length, 1);
  const backup = single.effects?.backups?.[0];
  assert.ok(backup !== undefined);
  assert.equal(await readBlob(blobs, backup), 'precious');
  assert.equal(fail(await run({ op: 'delete', path: 'tree' }, ctx)).error, 'conflict');
  const tree = ok(await run({ op: 'delete', path: 'tree', recursive: true }, ctx));
  assert.deepEqual(tree.data, { files: 2, bytes: 5, backedUp: 2, notBackedUp: 0 });
  assert.deepEqual(tree.effects?.deleted, [path.join(ws, 'tree', 'a.txt'), path.join(ws, 'tree', 'sub', 'b.txt')]);
  assert.equal(fs.existsSync(path.join(ws, 'tree')), false);
  assert.equal(fail(await run({ op: 'delete', path: 'tree' }, ctx)).error, 'not_found');
});

test('[06-3.3] fs_delete：超过 10 MB 的文件不备份，结果里数明白；符号链接只删链接本身', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'outside/keep.txt', 'keep');
  put(ws, 'big.bin', Buffer.alloc(10 * 1024 * 1024 + 1, 1));
  const big = ok(await run({ op: 'delete', path: 'big.bin' }, ctx));
  assert.deepEqual([(big.data as { backedUp: number }).backedUp, (big.data as { notBackedUp: number }).notBackedUp], [0, 1]);
  fs.mkdirSync(path.join(ws, 'inside'));
  fs.symlinkSync(path.join(ws, 'outside'), path.join(ws, 'inside', 'link'));
  ok(await run({ op: 'delete', path: 'inside/link' }, ctx));
  assert.equal(text(ws, 'outside/keep.txt'), 'keep', '链接指向的东西还在');
});

test('[06-3.3] fs_mkdir：新建连父目录，已有目录不是错误也没有 effects，同名文件报 conflict', async () => {
  const { ws, ctx } = workspace();
  const first = ok(await run({ op: 'mkdir', path: 'p/q/r' }, ctx));
  assert.deepEqual([(first.data as { created: boolean }).created, first.effects?.created], [true, [path.join(ws, 'p', 'q', 'r')]]);
  const again = ok(await run({ op: 'mkdir', path: 'p/q/r' }, ctx));
  assert.deepEqual([(again.data as { created: boolean }).created, again.effects], [false, undefined]);
  put(ws, 'file', 'x');
  assert.equal(fail(await run({ op: 'mkdir', path: 'file' }, ctx)).error, 'conflict');
});

test('[06-3.2] 系统拒绝访问时带确切路径报 denied_by_sandbox（06 据此写拦截记录）', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'locked/f.txt', 'x');
  fs.chmodSync(path.join(ws, 'locked'), 0o500);
  try {
    const denied = fail(await run({ op: 'write', path: 'locked/new.txt', content: 'x' }, ctx));
    assert.deepEqual([denied.error, denied.path], ['denied_by_sandbox', path.join(ws, 'locked', 'new.txt')]);
  } finally { fs.chmodSync(path.join(ws, 'locked'), 0o700); }
});

test('[06-3.3][Z-383] fs_delete：备份传 copy: true（原样存，不经脱敏改写）', async () => {
  const { ws, ctx } = workspace();
  put(ws, 'one.txt', 'keep');
  const options: ({ copy?: true } | undefined)[] = [];
  const recording: BlobStore = {
    put: (data, mime, opts) => { options.push(opts); return blobs.put(data, mime); },
    stage: () => blobs.stage(),
    open: (ref) => blobs.open(ref),
  };
  ok(await new LocalFileOps({ blobs: recording }).execute({ op: 'delete', path: 'one.txt' }, ctx));
  assert.deepEqual(options, [{ copy: true }]);
});
