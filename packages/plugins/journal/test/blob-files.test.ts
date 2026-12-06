import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { BlobFiles } from '../src/blobs/files.js';
import { makeTempDir } from './support.js';

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

async function readAll(source: AsyncIterable<Uint8Array>): Promise<string> {
  const parts: Uint8Array[] = [];
  for await (const part of source) parts.push(part);
  return Buffer.concat(parts).toString('utf8');
}

async function* chunks(...parts: string[]): AsyncIterable<Uint8Array> {
  for (const part of parts) yield text(part);
}

function stagingEntries(root: string): string[] {
  return fs.readdirSync(path.join(root, 'staging'));
}

test('[I-18] put：按 sha256 存到 sha256/ab/cd/<摘要>，返回 64 位小写十六进制的引用', async () => {
  const root = makeTempDir('blobs-put');
  const blobs = new BlobFiles(root);
  const bytes = text('一张截图的字节');
  const ref = await blobs.put(bytes, 'image/png');
  const digest = sha(bytes);
  assert.deepEqual(ref, { hash: digest, size: bytes.length, mime: 'image/png' });
  assert.equal(blobs.pathOf(digest), path.join(root, 'sha256', digest.slice(0, 2), digest.slice(2, 4), digest));
  assert.deepEqual(fs.readFileSync(blobs.pathOf(digest)), Buffer.from(bytes));
  assert.deepEqual(stagingEntries(root), []);
});

test('[I-18] put：同样的内容再写一次，自动去重，临时文件丢掉', async () => {
  const root = makeTempDir('blobs-dedupe');
  const blobs = new BlobFiles(root);
  const first = await blobs.put(text('same'), 'text/plain');
  const second = await blobs.put(chunks('sa', 'me'), 'text/plain', { name: 'again.txt' });
  assert.deepEqual(second, { ...first, name: 'again.txt' });
  assert.deepEqual(fs.readdirSync(path.dirname(blobs.pathOf(first.hash))), [first.hash]);
  assert.deepEqual(stagingEntries(root), []);
});

test('[I-18] stage：给一个 staging 里的路径直接写，commit 时算摘要并挪进去', async () => {
  const root = makeTempDir('blobs-stage');
  const blobs = new BlobFiles(root);
  const staged = await blobs.stage();
  assert.ok(staged.path.startsWith(path.join(root, 'staging') + path.sep));
  fs.writeFileSync(staged.path, 'written by the helper');
  const ref = await staged.commit('text/plain');
  assert.deepEqual(ref, { hash: sha(text('written by the helper')), size: 21, mime: 'text/plain' });
  assert.equal(await readAll(blobs.open(ref.hash) ?? chunks()), 'written by the helper');
  assert.deepEqual(stagingEntries(root), []);
});

test('[I-18] has、open：在的读得出来；不在的、摘要写法不对的都是 undefined', async () => {
  const root = makeTempDir('blobs-open');
  const blobs = new BlobFiles(root);
  const ref = await blobs.put(chunks('a', 'b', 'c'), 'text/plain');
  assert.equal(blobs.has(ref.hash), true);
  assert.equal(await readAll(blobs.open(ref.hash) ?? chunks()), 'abc');
  assert.equal(blobs.has('0'.repeat(64)), false);
  assert.equal(blobs.open('0'.repeat(64)), undefined);
  assert.equal(blobs.has('../../etc'), false);
  assert.throws(() => blobs.pathOf('ABC'), /64 位小写十六进制/);
});

test('[I-18] put：写的过程中出错，临时文件不留，也不出现半截的大块内容', async () => {
  const root = makeTempDir('blobs-broken');
  const blobs = new BlobFiles(root);
  async function* broken(): AsyncIterable<Uint8Array> {
    yield text('half');
    throw new Error('source died');
  }
  await assert.rejects(blobs.put(broken(), 'text/plain'), /source died/);
  assert.deepEqual(stagingEntries(root), []);
  assert.equal(fs.existsSync(path.join(root, 'sha256')), false);
});
