// Suspend to discard (01 sect. 6.4): discard Delete the suspense file, not submit; clear last unsubmitted suspense directory when the library is started.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { coreEventCatalog } from '@product/protocol';
import { makeContractEnv, MemoryJournal } from '@product/testkit';
import { openBuiltinJournal } from '../src/read/index.js';
import { StoreBlobs } from '../src/writer/index.js';
import { JOURNAL, TEST_PROJECTION } from './read-support.js';

test('[I-18] 暂存的 discard：删掉暂存文件和它的目录，不提交；重复调用也不出错', async () => {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  const blobs = new StoreBlobs(store, { stagingDir: env.tempDir('discard-staging') });
  const staged = await blobs.stage();
  await writeFile(staged.path, '写了一半');
  assert.equal(typeof staged.discard, 'function');
  await staged.discard?.();
  assert.equal(fs.existsSync(path.dirname(staged.path)), false);
  await staged.discard?.();
});

test('[I-18] 打开执行记录时清掉暂存目录里上次留下的未提交暂存（stage-、put- 开头的），别的不动', async () => {
  const env = makeContractEnv('direct');
  const stagingDir = env.tempDir('leftover-staging');
  for (const name of ['stage-abc', 'put-def']) {
    fs.mkdirSync(path.join(stagingDir, name));
    fs.writeFileSync(path.join(stagingDir, name, 'blob'), '上次崩溃留下的');
  }
  fs.writeFileSync(path.join(stagingDir, 'keep.txt'), '不是暂存');
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  await openBuiltinJournal({ store, clock: env.clock, ids: env.ids, catalog: coreEventCatalog, projection: TEST_PROJECTION, source: JOURNAL, stagingDir });
  assert.deepEqual(fs.readdirSync(stagingDir).sort(), ['keep.txt']);
});
