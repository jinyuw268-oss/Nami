import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../check/lib/files.js';
import { buildDevServices, DEV_SERVICE_OUTFILE, parseDevShellArgs } from '../dev-shell.js';
import { makeTempDir } from './support.js';

const root = repoRoot;
const tmp = path.join(root, 'out', 'tmp');

test('dev:shell 参数：数据目录要在 out/tmp/ 下（CR-15），平台清单和 --app-root 按当前目录解析，--app-root 缺省是仓库根', () => {
  assert.deepEqual(parseDevShellArgs(['--data-dir', 'out/tmp/dev', '--platform-manifest', 'packaging/dev/platform.json'], root, root), {
    ok: true, dataDir: path.join(tmp, 'dev'), platformManifest: path.join(root, 'packaging', 'dev', 'platform.json'), appRoot: root,
  });
  const withRoot = parseDevShellArgs(['--data-dir', 'out/tmp/dev', '--platform-manifest', 'p.json', '--app-root', 'out/app'], root, root);
  assert.ok(withRoot.ok);
  assert.equal(withRoot.appRoot, path.join(root, 'out', 'app'));
  for (const dir of ['out/tmp', 'out/tmp/../reports', 'docs', 'out/tmpx']) {
    const result = parseDevShellArgs(['--data-dir', dir, '--platform-manifest', 'p.json'], root, root);
    assert.ok(!result.ok, dir);
    assert.match(result.problem, /out\/tmp/);
  }
  const real = parseDevShellArgs(['--data-dir', 'docs', '--platform-manifest', 'p.json', '--allow-real-data-dir'], root, root);
  assert.ok(real.ok);
});

test('dev:shell 参数：缺 --data-dir、缺 --platform-manifest、不认识的参数、参数缺值都报', () => {
  for (const argv of [[], ['--data-dir', 'out/tmp/a'], ['--platform-manifest', 'p.json'], ['--data-dir'], ['--data-dir', 'out/tmp/a', '--platform-manifest', 'p.json', '--verbose'], ['--data-dir', '--platform-manifest', 'p.json']]) {
    const result = parseDevShellArgs(argv, root, root);
    assert.ok(!result.ok, argv.join(' '));
    assert.match(result.problem, /用法/);
  }
});

test('[Z-411] dev:shell 参数：--ui-dir 按当前目录解析、照传；没给就不写（run 里再填界面包的构建产物目录）', () => {
  const given = parseDevShellArgs(['--data-dir', 'out/tmp/dev', '--platform-manifest', 'p.json', '--ui-dir', 'out/ui'], root, root);
  assert.ok(given.ok);
  assert.equal(given.uiDir, path.join(root, 'out', 'ui'));
  const none = parseDevShellArgs(['--data-dir', 'out/tmp/dev', '--platform-manifest', 'p.json'], root, root);
  assert.ok(none.ok);
  assert.equal('uiDir' in none, false);
});

test('[Z-399] dev:shell 启动前先把本机服务打成 out/dev-shell/service/service.mjs（只打包，不开窗口）', async () => {
  assert.equal(DEV_SERVICE_OUTFILE, path.join('out', 'dev-shell', 'service', 'service.mjs'));
  const built = await buildDevServices(root);
  assert.ok(built.ok, JSON.stringify(built));
  assert.equal(built.serviceFile, path.join(root, DEV_SERVICE_OUTFILE));
  const code = fs.readFileSync(built.serviceFile, 'utf8');
  assert.ok(code.length > 1000, '打出来的单文件不该是空的');
  assert.equal(fs.existsSync(path.join(root, 'out', 'dev-shell', 'app', 'main.js')), false, '外壳不在这里打（它另打成 main.cjs）');
});

test('[Z-399] dev:shell 打包失败时说清楚：配置读不了就返回原因，不抛', async () => {
  const empty = makeTempDir('dev-shell-noconfig');
  const built = await buildDevServices(empty);
  assert.ok(!built.ok);
  assert.match(built.reason, /打包配置/);
});
