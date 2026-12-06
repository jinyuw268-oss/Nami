import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../check/lib/files.js';
import { makeTempDir } from './support.js';

test('makeTempDir：同一个进程号的旧目录还留在 out/tmp/ 里（进程号被重用）时，新建的目录仍是空的', () => {
  const stale = path.join(repoRoot, 'out', 'tmp', `tools-test-${process.pid}-1`, 'wired');
  fs.mkdirSync(path.join(stale, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(stale, 'tools', 'test-determinism.ts'), '');
  const dir = makeTempDir('wired');
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.notEqual(dir, stale);
  assert.ok(dir.startsWith(path.join(repoRoot, 'out', 'tmp') + path.sep));
  assert.ok(fs.statSync(dir).isDirectory());
  assert.equal(path.basename(dir), 'wired');
  assert.notEqual(makeTempDir('wired'), dir);
});
