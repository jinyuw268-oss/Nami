import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSecret } from '@product/testkit';
import { buildNeedles, scanFile, scanTree } from '../../security/st-0.5/scan.js';
import { makeTempDir, writeFiles } from '../support.js';

const CODE = fakeSecret('login-code');

test('[ST-0.5] 探针：buildNeedles：每个值展开成 utf8、utf16le、三种对齐的 base64，标签里不含值', () => {
  const needles = buildNeedles([{ label: 'loginCode', value: CODE }]);
  assert.deepEqual(needles.map((needle) => needle.label), ['loginCode/utf8', 'loginCode/utf16le', 'loginCode/base64@0', 'loginCode/base64@1', 'loginCode/base64@2']);
  assert.ok(needles.every((needle) => !needle.label.includes(CODE)));
});

test('[ST-0.5] 探针：buildNeedles：太短的值会到处命中，拒绝', () => {
  assert.throws(() => buildNeedles([{ label: 'x', value: 'abc' }]), /太短/);
});

async function found(content: Buffer | string, chunkSize?: number): Promise<string[]> {
  const dir = makeTempDir('st05-file');
  const file = path.join(dir, 'f.bin');
  fs.writeFileSync(file, content);
  const result = await scanFile(file, buildNeedles([{ label: 'v', value: CODE }]), chunkSize);
  return [...result.found].sort();
}

test('[ST-0.5] 探针：scanFile：明文、UTF-16、嵌在 base64 里（三种字节对齐）都找得到，没有就没有', async () => {
  assert.deepEqual(await found(`前缀 ${CODE} 后缀`), ['v/utf8']);
  assert.deepEqual(await found(Buffer.from(`xx${CODE}`, 'utf16le')), ['v/utf16le']);
  for (const pad of [0, 1, 2]) {
    const wrapped = Buffer.from(`${'A'.repeat(pad)}${CODE}`, 'utf8').toString('base64');
    assert.ok((await found(wrapped)).includes(`v/base64@${pad}`), `对齐 ${pad}`);
  }
  assert.deepEqual(await found('什么都没有'), []);
});

test('[ST-0.5] 探针：scanFile：值正好跨读块的边界也找得到', async () => {
  const filler = 'z'.repeat(64);
  assert.deepEqual(await found(`${filler}${CODE}${filler}`, 70), ['v/utf8']);
  assert.deepEqual(await found(`${filler}${CODE.slice(0, 5)}`, 70), []);
});

function tree(): { root: string } {
  const root = makeTempDir('st05-tree');
  writeFiles(root, { 'a/hit.log': `x ${CODE}`, 'a/miss.log': 'nothing here', 'b/deep/hit.txt': CODE, 'skip/hit.txt': CODE });
  return { root };
}

const needles = buildNeedles([{ label: 'v', value: CODE }]);

test('[ST-0.5] 探针：scanTree：命中按路径排序，只给路径和标签；exclude 的子树整棵不进', async () => {
  const { root } = tree();
  const result = await scanTree({ roots: [root], needles, exclude: [path.join(root, 'skip')] });
  assert.deepEqual(result.hits.map((hit) => path.relative(root, hit.path)), ['a/hit.log', 'b/deep/hit.txt']);
  assert.deepEqual(result.hits[0]?.labels, ['v/utf8']);
  assert.equal(JSON.stringify(result).includes(CODE), false);
  assert.equal(result.roots[root]?.filesRead, 3);
});

test('[ST-0.5] 探针：scanTree：since 之前就没动过的文件不读；符号链接不跟；超大文件只计数', async () => {
  const { root } = tree();
  const old = (Date.now() - 86_400_000) / 1000;
  fs.utimesSync(path.join(root, 'a', 'hit.log'), old, old);
  fs.symlinkSync(path.join(root, 'b'), path.join(root, 'link'));
  const result = await scanTree({ roots: [root], needles, since: Date.now() - 60_000, maxFileBytes: 20 });
  const stats = result.roots[root];
  assert.equal(stats?.symlinksSkipped, 1);
  assert.equal(result.hits.some((hit) => hit.path.endsWith('a/hit.log')), false);
  assert.equal(stats?.skippedLarge, 2, JSON.stringify(stats)); // Two files with only value exceeding 20 bytes; 12 bytes miss.log Read it.
  const noLimit = await scanTree({ roots: [root], needles, since: Date.now() - 60_000 });
  assert.deepEqual(noLimit.hits.map((hit) => path.relative(root, hit.path)), ['b/deep/hit.txt', 'skip/hit.txt']);
});

test('[ST-0.5] 探针：scanTree：根不存在记下来；读不了的目录记进 dirsDenied，其余照查', async () => {
  const { root } = tree();
  fs.chmodSync(path.join(root, 'b'), 0o000);
  try {
    const result = await scanTree({ roots: [root, path.join(root, '没有这个根')], needles });
    assert.equal(result.roots[path.join(root, '没有这个根')]?.exists, false);
    assert.equal(result.roots[root]?.dirsDenied, 1);
    assert.deepEqual(result.hits.map((hit) => path.relative(root, hit.path)), ['a/hit.log', 'skip/hit.txt']);
  } finally {
    fs.chmodSync(path.join(root, 'b'), 0o755);
  }
});
