import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir, testRunId } from '../../src/core/temp-dir.js';

// This document is available at www.un.org/sc/un.htm.packages/testkit/dist/test/core/Five floors up to the warehouse.
const repoRoot = fs.realpathSync(fileURLToPath(new URL('../../../../../', import.meta.url)));

test('[CR-15] tempDir：建在仓库的 out/tmp/<运行号>/ 下，每次新建、互不相同、是空目录', () => {
  const a = tempDir('journal');
  const b = tempDir('journal');
  const base = path.join(repoRoot, 'out', 'tmp', testRunId());
  assert.ok(a.startsWith(base + path.sep), `${a} 不在 ${base} 下`);
  assert.ok(b.startsWith(base + path.sep));
  assert.notEqual(a, b);
  assert.match(path.basename(a), /^journal-/);
  assert.deepEqual(fs.readdirSync(a), []);
  assert.equal(fs.realpathSync(a), a);
});

test('[CR-15] tempDir：标签里不合规的字符换成短横线，不给标签用 tmp', () => {
  assert.match(path.basename(tempDir('a/b c')), /^a-b-c-/);
  assert.match(path.basename(tempDir()), /^tmp-/);
});

test('[CR-15] testRunId：有合规的 PRODUCT_RUN_ID 就用它，没有或不合规就用 pid-<进程号>', () => {
  assert.equal(testRunId({ PRODUCT_RUN_ID: '20261111-193118-343' }), '20261111-193118-343');
  assert.equal(testRunId({}), `pid-${process.pid}`);
  assert.equal(testRunId({ PRODUCT_RUN_ID: '../escape' }), `pid-${process.pid}`);
  assert.equal(testRunId({ PRODUCT_RUN_ID: '' }), `pid-${process.pid}`);
});
