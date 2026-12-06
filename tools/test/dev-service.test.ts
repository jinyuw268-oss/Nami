import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { NODE_REQUIRED_ARGS, parseServiceToShellLine, type ServiceToShell } from '@product/protocol';
import { systemSources } from '@product/service';
import { repoRoot } from '../check/lib/files.js';
import { defaultUiDir, devHelper, devPlatformManifest, parseDevArgs, scriptVarsFor, serviceArgv, uiDirProblem } from '../dev-service.js';

const systemClock = systemSources.clock;

const root = repoRoot;
const tmp = path.join(root, 'out', 'tmp');

test('[CR-15] --data-dir 必须在 out/tmp/ 下：相对路径按当前目录解析，跳出去的（含 ..）拒绝，除非带 --allow-real-data-dir', () => {
  const ok = parseDevArgs(['--data-dir', 'out/tmp/dev'], root, root);
  assert.deepEqual(ok, { ok: true, dataDir: path.join(tmp, 'dev') });
  for (const dir of ['out/tmp', 'out/tmp/../reports', 'docs', 'out/tmpx']) {
    const result = parseDevArgs(['--data-dir', dir], root, root);
    assert.ok(!result.ok, dir);
    assert.match(result.problem, /out\/tmp/);
  }
  assert.deepEqual(parseDevArgs(['--data-dir', 'docs', '--allow-real-data-dir'], root, root), { ok: true, dataDir: path.join(root, 'docs') });
});

test('--assembly 按当前目录解析；缺 --data-dir、不认识的参数、参数缺值都报', () => {
  assert.deepEqual(parseDevArgs(['--data-dir', 'out/tmp/a', '--assembly', 'fixtures/assemblies/fake-model.json'], root, root), {
    ok: true, dataDir: path.join(tmp, 'a'), assemblyPath: path.join(root, 'fixtures', 'assemblies', 'fake-model.json'),
  });
  for (const argv of [[], ['--assembly', 'x.json'], ['--data-dir'], ['--data-dir', 'out/tmp/a', '--verbose']]) {
    assert.ok(!parseDevArgs(argv, root, root).ok, argv.join(' '));
  }
});

test('[P1-13] --model-script、--script-var、--app-root：脚本名照存，变量写成 名字=值，--script-var 离了 --model-script 不收', () => {
  assert.deepEqual(parseDevArgs(['--data-dir', 'out/tmp/a', '--model-script', '1-notes', '--script-var', 'WS=out/tmp/a/ws', '--script-var', 'X_Y=a=b', '--app-root', 'out/tmp/a/app'], root, root), {
    ok: true, dataDir: path.join(tmp, 'a'), modelScript: '1-notes', scriptVars: { WS: 'out/tmp/a/ws', X_Y: 'a=b' }, appRoot: path.join(tmp, 'a', 'app'),
  });
  for (const argv of [['--script-var', 'WS=x'], ['--model-script', '1-notes', '--script-var', 'ws=x'], ['--model-script', '1-notes', '--script-var', 'WS']]) {
    assert.ok(!parseDevArgs(['--data-dir', 'out/tmp/a', ...argv], root, root).ok, argv.join(' '));
  }
  const vars = scriptVarsFor({ dataDir: '/d', appRoot: '/app', scriptVars: { WS: '/w', DATA: '/other' } }, root, '1-notes');
  assert.deepEqual([vars['WS'], vars['DATA'], vars['APP']], ['/w', '/other', '/app']);
  assert.ok((vars['FAKE_SECRET'] ?? '').includes('1-notes'));
  assert.equal(devPlatformManifest(root), path.join(root, 'packaging', 'macos', 'platform.dev.json'));
});

test('[P1-13][1-8] --test-tools、--script-model、--mode：--script-model 要和 --model-script 一起给，--mode 只认 desktop、standalone，照传给产品入口', () => {
  const parsed = parseDevArgs(['--data-dir', 'out/tmp/a', '--model-script', '1-restart', '--script-model', 'gate', '--test-tools', '--mode', 'desktop'], root, root);
  assert.deepEqual(parsed, { ok: true, dataDir: path.join(tmp, 'a'), modelScript: '1-restart', scriptVars: {}, scriptModel: 'gate', testTools: true, mode: 'desktop' });
  assert.ok(parsed.ok);
  assert.deepEqual(serviceArgv(parsed).slice(0, 4), ['--data-dir', path.join(tmp, 'a'), '--mode', 'desktop']);
  for (const argv of [['--script-model', 'gate'], ['--mode', 'phone'], ['--mode']]) {
    assert.ok(!parseDevArgs(['--data-dir', 'out/tmp/a', ...argv], root, root).ok, argv.join(' '));
  }
});

test('[Z-82] --dns-map 只给开发入口：主机=地址，同一个主机可以写多次；格式不对就拒绝', () => {
  const parsed = parseDevArgs([
    '--data-dir', 'out/tmp/a',
    '--dns-map', 'probe.invalid=127.0.0.1',
    '--dns-map', 'probe.invalid=169.254.1.1',
    '--dns-map', 'priv.invalid=10.1.2.3',
  ], root, root);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.dnsMap, [
    ['probe.invalid', ['127.0.0.1', '169.254.1.1']],
    ['priv.invalid', ['10.1.2.3']],
  ]);
  assert.ok(!parseDevArgs(['--data-dir', 'out/tmp/a', '--dns-map', 'not-an-ip'], root, root).ok);
});

test('[P1-13][Z-461] --helper 按当前目录解析；给了就直接用它，不编译、不拷贝、不签名', async () => {
  assert.deepEqual(parseDevArgs(['--data-dir', 'out/tmp/a', '--helper', 'out/helper/x/product-helper'], root, root), {
    ok: true, dataDir: path.join(tmp, 'a'), helper: path.join(root, 'out', 'helper', 'x', 'product-helper'),
  });
  for (const fromNpmScript of [true, false]) {
    assert.deepEqual(await devHelper('/given/product-helper', fromNpmScript, path.join(tmp, 'no-such-root')), { ok: true, path: '/given/product-helper' });
  }
});

test('systemClock.sleep：到时完成；signal 触发时以 signal.reason 拒绝', async () => {
  await systemClock.sleep(1, new AbortController().signal);
  const controller = new AbortController();
  const pending = systemClock.sleep(60_000, controller.signal);
  controller.abort(new Error('停'));
  await assert.rejects(pending, /停/);
  assert.ok(systemClock.now() > 0);
});

test('交给产品入口的参数：单独运行，--assembly、--port 照传', () => {
  assert.deepEqual(serviceArgv({ ok: true, dataDir: '/d' }), ['--data-dir', '/d', '--mode', 'standalone']);
  assert.deepEqual(serviceArgv({ ok: true, dataDir: '/d', assemblyPath: '/a.json', port: '0' }), ['--data-dir', '/d', '--mode', 'standalone', '--assembly', '/a.json', '--port', '0']);
});

test('[Z-391] 页面目录：--ui-dir 按当前目录解析、照传；默认指到界面包的构建产物，不在就提示先运行 npm run build:ui', () => {
  fs.mkdirSync(tmp, { recursive: true });
  const ui = fs.mkdtempSync(path.join(tmp, 'dev-ui-'));
  const given = parseDevArgs(['--data-dir', 'out/tmp/a', '--ui-dir', path.relative(root, ui)], root, root);
  assert.deepEqual(given, { ok: true, dataDir: path.join(root, 'out', 'tmp', 'a'), uiDir: ui });
  assert.ok(given.ok);
  assert.deepEqual(serviceArgv(given), ['--data-dir', path.join(root, 'out', 'tmp', 'a'), '--mode', 'standalone', '--ui-dir', ui]);
  assert.equal(defaultUiDir(root), path.join(root, 'packages', 'ui', 'dist-web'));
  assert.equal(uiDirProblem(ui, false), undefined);
  assert.match(uiDirProblem(path.join(ui, 'none'), false) ?? '', /npm run build:ui/);
  assert.match(uiDirProblem(path.join(ui, 'none'), true) ?? '', /不是目录/);
});

test('[CR-15] dev:service 能起能停：ready 带回环登录地址，登录码换得到会话；SIGTERM 后写 stopping、退出 0（08 第 9.4、9.5 节）', async () => {
  const dataDir = path.join(tmp, `dev-service-test-${process.pid}`);
  fs.rmSync(dataDir, { recursive: true, force: true });
  const uiDir = fs.mkdtempSync(path.join(tmp, 'dev-service-ui-'));
  const child = spawn(process.execPath, [...NODE_REQUIRED_ARGS, path.join(root, 'tools', 'dist', 'dev-service.js'), '--data-dir', dataDir, '--ui-dir', uiDir], {
    cwd: root, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const messages: ServiceToShell[] = [];
  let buffer = '';
  const ready = new Promise<Extract<ServiceToShell, { type: 'ready' }>>((resolve, reject) => {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const parsed = parseServiceToShellLine(line);
        if (!parsed.ok) return reject(new Error(`读不懂的管道行：${line}`));
        messages.push(parsed.value);
        if (parsed.value.type === 'ready') resolve(parsed.value);
        if (parsed.value.type === 'failed') reject(new Error(parsed.value.message));
      }
    });
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr += chunk; });
  const exited = new Promise<number | null>((resolve) => { child.once('exit', (code) => resolve(code)); });
  try {
    const up = await ready;
    assert.equal(up.mode, 'standalone');
    const code = up.loginUrl?.split('#login=')[1] ?? '';
    assert.match(up.loginUrl ?? '', /^http:\/\/127\.0\.0\.1:[0-9]+\/#login=lgc_/);
    const response = await fetch(`http://127.0.0.1:${up.port}/api/v1/session`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode: code }),
    });
    assert.equal(response.status, 200);
    const { token } = await response.json() as { token: string };
    const used = await fetch(`http://127.0.0.1:${up.port}/api/v1/workspaces/used`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(used.status, 200);
    assert.deepEqual(await used.json(), []);
    const components = messages.find((m) => m.type === 'components');
    const policy = components?.type === 'components' ? components.report.components.find((c) => c.slot === 'policy') : undefined;
    assert.deepEqual([policy?.plugin, policy?.state], ['builtin.policy', 'active']);
  } finally {
    child.kill('SIGTERM');
  }
  assert.equal(await exited, 0, stderr);
  assert.deepEqual(messages.map((m) => m.type), ['starting', 'starting', 'starting', 'starting', 'ready', 'components', 'stopping']);
  fs.rmSync(dataDir, { recursive: true, force: true });
});
