import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTestArtifact, measure, needsConsent, pathProblem } from '../../../check/lib/commit-rules.js';

test('[CR-14] 不该进仓库的路径：.env、私钥、钥匙串、原件目录、依赖与产物目录，任一层、不分大小写；.env.example 和同名的普通文件放行', () => {
  const blocked = [
    '.env', '.env.local', 'sub/.env.production', 'k.pem', 'x/id_rsa', 'x/id_ed25519.pub', 'a.p12', 'b.key', 'login.keychain', 'x.keychain-db',
    'agent形象/DOUBAO.png', 'node_modules/x/y.js', 'packages/a/node_modules/x', 'out/reports/x.json', 'a/out/b', '.build/x', 'a/.build/x',
    '.DS_Store', 'a/.DS_Store', 'ID_RSA', 'Out/x',
  ];
  for (const file of blocked) assert.notEqual(pathProblem(file), undefined, file);
  for (const file of ['.env.example', 'docs/x.md', 'packages/x/src/out.ts', 'tools/hooks/pre-commit', 'packages/x/src/outline/a.ts', 'agent.md']) {
    assert.equal(pathProblem(file), undefined, file);
  }
  assert.match(pathProblem('x/id_rsa') ?? '', /私钥/);
  assert.match(pathProblem('.env') ?? '', /\.env/);
});

test('[CR-17] 既有测试、夹具、黄金文件、验收条目：路径的认法', () => {
  const yes = [
    'packages/a/test/x.ts', 'tools/test/check/x.test.ts', 'a/b.test.tsx', 'fixtures/golden/1.events.jsonl', 'tools/check/fixtures/x/y.ts',
    'packages/testkit/scenarios/1-notes.ts', 'tools/accept/items/stage-1/1-1.ts', 'packages/plugins/policy/decide.cases.json',
  ];
  for (const file of yes) assert.equal(isTestArtifact(file), true, file);
  for (const file of ['packages/a/src/x.ts', 'tools/check/direction.ts', 'docs/x.md', 'packages/testkit/src/core/index.ts', 'tools/accept/main.ts']) {
    assert.equal(isTestArtifact(file), false, file);
  }
});

test('[CR-17] 改检查脚本与豁免清单要用户同意：修改与删除要，allow 下任何改动都要，新增的检查与样例、open-items.json、trace-ids.json 只增编号不要', () => {
  const change = (path: string, status: string, removed = 0): { path: string; status: string; removed: number } => ({ path, status, removed });
  assert.equal(needsConsent(change('tools/check/direction.ts', 'M')), true);
  assert.equal(needsConsent(change('tools/check/lib/run.ts', 'D')), true);
  assert.equal(needsConsent(change('tools/check/fixtures/direction/pass/package.json', 'M')), true);
  assert.equal(needsConsent(change('tools/check/allow/secrets.json', 'A')), true);
  assert.equal(needsConsent(change('tools/check/allow/secrets.json', 'M')), true);
  assert.equal(needsConsent(change('tools/check/escapes.ts', 'A')), false);
  assert.equal(needsConsent(change('tools/check/fixtures/escapes/fail/a.ts', 'A')), false);
  assert.equal(needsConsent(change('tools/check/open-items.json', 'M')), false);
  assert.equal(needsConsent(change('tools/check/trace-ids.json', 'M', 0)), false);
  assert.equal(needsConsent(change('tools/check/trace-ids.json', 'M', 2)), true);
  assert.equal(needsConsent(change('packages/a/src/x.ts', 'M')), false);
  assert.equal(needsConsent(change('tools/verify/main.ts', 'M')), false);
});

test('[CR-20] 数大小：只算 packages/ 与 tools/，不含 tools/experiments/、锁文件、fixtures、golden、dist；包按目录分，插件各算一个', () => {
  const lines = (path: string, added: number, removed = 0): { path: string; added: number; removed: number } => ({ path, added, removed });
  const counted = measure([
    lines('packages/protocol/src/a.ts', 100, 20), lines('packages/protocol/test/a.test.ts', 30),
    lines('packages/plugins/journal/src/a.ts', 5), lines('packages/plugins/policy/src/a.ts', 5),
    lines('tools/check/x.ts', 7), lines('tools/hooks/pre-commit', 1, 1),
  ]);
  assert.deepEqual(counted, { files: 6, lines: 169, packages: ['packages/plugins/journal', 'packages/plugins/policy', 'packages/protocol', 'tools'] });
  const ignored = measure([
    lines('package-lock.json', 999), lines('packages/a/package-lock.json', 999), lines('tools/check/fixtures/x/y.ts', 999),
    lines('fixtures/golden/a.jsonl', 999), lines('packages/a/dist/x.js', 999), lines('tools/experiments/X0-01/a.mjs', 999),
    lines('docs/a.md', 999), lines('packaging/a.json', 999), lines('helper/macos/a.swift', 999), lines('packages/a/Cargo.lock', 9),
  ]);
  assert.deepEqual(ignored, { files: 0, lines: 0, packages: [] });
});
