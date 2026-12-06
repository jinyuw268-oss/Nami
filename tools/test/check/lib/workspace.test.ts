import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoRoot } from '../../../check/lib/files.js';
import { listWorkspaces } from '../../../check/lib/workspace.js';
import { makeTempDir, writeFiles } from '../../support.js';

test('按根 package.json 的 workspaces 展开：目录/* 和单个目录', () => {
  const dir = makeTempDir('ws');
  writeFiles(dir, {
    'package.json': '{ "name": "r", "workspaces": ["pkgs/*", "tools"] }\n',
    'pkgs/b/package.json': '{ "name": "@x/b" }\n',
    'pkgs/a/package.json': '{ "name": "@x/a", "dependencies": { "@x/b": "0.0.0" } }\n',
    'pkgs/not-a-package/readme.md': 'no package.json\n',
    'tools/package.json': '{ "name": "@x/tools" }\n',
  });
  const found = listWorkspaces(dir);
  assert.deepEqual(found.map((p) => [p.dir, p.name]), [['pkgs/a', '@x/a'], ['pkgs/b', '@x/b'], ['tools', '@x/tools']]);
  assert.deepEqual(found[0]?.manifest['dependencies'], { '@x/b': '0.0.0' });
});

test('本仓库：21 个包加 tools', () => {
  const found = listWorkspaces(repoRoot);
  assert.equal(found.length, 22);
  assert.ok(found.some((p) => p.dir === 'packages/plugins/journal' && p.name === '@product/journal'));
  assert.ok(found.some((p) => p.dir === 'tools' && p.name === '@product/tools'));
});
