import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseJson } from '@product/protocol';
import { READY_LINE, encodeLine, workerResponseSchema, type WorkerResponse } from '../src/file-worker/wire.js';
import { runFileWorker } from '../src/file-worker/worker.js';
import { tempDir } from './support/fixtures.js';

interface Session { send(value: unknown): void; sendRaw(line: string): void; end(): Promise<void>; lines: string[] }

function session(backupDir: string): Session {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines: string[] = [];
  createInterface({ input: output }).on('line', (line) => { lines.push(line); });
  const done = runFileWorker({ input, output, backupDir });
  return {
    lines,
    send: (value) => { input.write(encodeLine(value)); },
    sendRaw: (line) => { input.write(`${line}\n`); },
    end: async () => { input.end(); await done; output.end(); await new Promise<void>((resolve) => { setImmediate(resolve); }); },
  };
}

function responses(found: Session): WorkerResponse[] {
  return found.lines.filter((line) => line !== READY_LINE).map((line) => {
    const checked = parseJson(line, workerResponseSchema);
    assert.ok(checked.ok, line);
    return checked.value;
  });
}

test('[06-3.2] 文件工作进程：先发 ready，再按请求执行并用 id 对上响应', async () => {
  const ws = tempDir('worker-ws');
  const backups = tempDir('worker-bk');
  try {
    const found = session(backups.dir);
    found.send({ id: 1, workspace: ws.dir, op: { op: 'write', path: 'a.txt', content: 'hello\n' } });
    found.send({ id: 2, workspace: ws.dir, op: { op: 'read', path: 'a.txt' } });
    await found.end();
    assert.equal(found.lines[0], READY_LINE);
    const byId = new Map(responses(found).map((response) => [response.id, response.result]));
    assert.equal(byId.get(1)?.ok, true);
    const read = byId.get(2);
    assert.ok(read?.ok);
    assert.match(String((read.data as { text: string }).text), /hello/);
    assert.equal(fs.readFileSync(path.join(ws.dir, 'a.txt'), 'utf8'), 'hello\n');
  } finally { ws.cleanup(); backups.cleanup(); }
});

test('[06-3.2] 删除前的备份写进备份目录（文件名是内容的 sha256），响应里带同一个引用', async () => {
  const ws = tempDir('worker-ws');
  const backups = tempDir('worker-bk');
  try {
    fs.writeFileSync(path.join(ws.dir, 'gone.txt'), 'keep me');
    const found = session(path.join(backups.dir, 'sub'));
    found.send({ id: 7, workspace: ws.dir, op: { op: 'delete', path: 'gone.txt' } });
    await found.end();
    const result = responses(found)[0]?.result;
    assert.ok(result?.ok);
    const hash = createHash('sha256').update('keep me').digest('hex');
    assert.deepEqual(result.effects?.backups?.map((ref) => ref.hash), [hash]);
    assert.equal(fs.readFileSync(path.join(backups.dir, 'sub', hash), 'utf8'), 'keep me');
    assert.equal(fs.existsSync(path.join(ws.dir, 'gone.txt')), false);
  } finally { ws.cleanup(); backups.cleanup(); }
});

test('[06-3.2] 不合格的请求：有 id 就回 io_error，不是 JSON 或没有 id 的丢掉，后面的请求照常执行', async () => {
  const ws = tempDir('worker-ws');
  const backups = tempDir('worker-bk');
  try {
    const found = session(backups.dir);
    found.sendRaw('这不是 JSON');
    found.send({ id: 3, workspace: ws.dir, op: { op: 'frobnicate' } });
    found.send({ workspace: ws.dir, op: { op: 'mkdir', path: 'x' } });
    found.send({ id: 4, workspace: ws.dir, op: { op: 'mkdir', path: 'x' } });
    await found.end();
    const all = responses(found);
    assert.deepEqual(all.map((response) => response.id).sort(), [3, 4]);
    const bad = all.find((response) => response.id === 3)?.result;
    assert.ok(bad !== undefined && !bad.ok);
    assert.equal(bad.error, 'io_error');
    assert.equal(all.find((response) => response.id === 4)?.result.ok, true);
    assert.ok(fs.statSync(path.join(ws.dir, 'x')).isDirectory());
  } finally { ws.cleanup(); backups.cleanup(); }
});

const ENTRY = fileURLToPath(new URL('../src/file-worker/entry/main.js', import.meta.url));

test('[06-3.2][Z-401] 入口脚本作为真进程跑：备份暂存目录取自第一个参数，输入关了自己退出', async () => {
  const ws = tempDir('worker-ws');
  const backups = tempDir('worker-bk');
  const child = spawn(process.execPath, ['--disable-sigusr1', ENTRY, backups.dir], { env: {}, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    fs.writeFileSync(path.join(ws.dir, 'f.txt'), 'x');
    const lines: string[] = [];
    createInterface({ input: child.stdout }).on('line', (line) => { lines.push(line); });
    const closed = new Promise<number | null>((resolve) => { child.once('close', resolve); });
    child.stdin.write(encodeLine({ id: 1, workspace: ws.dir, op: { op: 'delete', path: 'f.txt' } }));
    child.stdin.end();
    assert.equal(await closed, 0);
    assert.equal(lines[0], READY_LINE);
    const hash = createHash('sha256').update('x').digest('hex');
    assert.equal(fs.readFileSync(path.join(backups.dir, hash), 'utf8'), 'x');
    assert.equal(fs.existsSync(path.join(ws.dir, 'f.txt')), false);
  } finally {
    // Just pack up the process that you started; it's out on the normal path.
    if (child.exitCode === null) child.kill('SIGKILL');
    ws.cleanup();
    backups.cleanup();
  }
});

test('[06-3.2][Z-401] 入口脚本没给备份暂存目录：说明用法、退出码 2，不开始读输入', async () => {
  const child = spawn(process.execPath, [ENTRY], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] });
  try {
    const errors: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => { errors.push(chunk); });
    const code = await new Promise<number | null>((resolve) => { child.once('close', resolve); });
    assert.equal(code, 2);
    assert.match(Buffer.concat(errors).toString('utf8'), /用法/);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});
