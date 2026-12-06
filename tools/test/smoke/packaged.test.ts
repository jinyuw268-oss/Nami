import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { buildHelper } from '../../helper/build.js';
import { loadBundleConfig } from '../../package/config.js';
import { buildBundles } from '../../package/stage.js';
import { describeResult, main, smokeService, smokeShellWindow } from '../../smoke/packaged.js';
import { makeTempDir, writeFiles } from '../support.js';

// The half of the smoke that doesn't open the window: one of them.app (Dernal S.O.S., real platform list, current)Node When "inside"Node" One, only index.html. The page directory,
// Run. We can't start without a program.builtin.exec, 06b Section 10.1) so it's like real bags.Contents/Helpers/Down.
// No, I'm not.Electron, window not opened; every process is being set up smokeService The Lee ends with a process number and the tests are rechecked with no residue.

const PAGE = '<!doctype html><title>smoke-ui</title>\n';
const PLATFORM_TEXT = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', 'platform.json'), 'utf8');
const HELPER = await buildHelper(repoRoot);

let serviceFile: string | undefined;
async function builtService(): Promise<string> {
  if (serviceFile !== undefined) return serviceFile;
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const bundle = loaded.config.bundles.find((item) => item.name === 'service');
  assert.ok(bundle);
  const stage = makeTempDir('smoke-service-stage');
  const built = await buildBundles({ root: repoRoot, config: { ...loaded.config, bundles: [bundle] }, stageDir: stage, metafileDir: makeTempDir('smoke-service-meta') });
  assert.ok(built.ok, JSON.stringify(built));
  serviceFile = path.join(stage, bundle.outfile);
  return serviceFile;
}

function makeApp(service: string | { text: string }, extra: Record<string, string> = {}): string {
  const app = path.join(makeTempDir('smoke-app'), 'Product.app');
  const resources = path.join(app, 'Contents', 'Resources');
  writeFiles(app, {
    'Contents/Resources/platform.json': PLATFORM_TEXT,
    'Contents/Resources/ui/index.html': PAGE,
    ...extra,
  });
  fs.mkdirSync(path.join(resources, 'node', 'bin'), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(resources, 'node', 'bin', 'node'));
  fs.mkdirSync(path.join(app, 'Contents', 'Helpers'), { recursive: true });
  fs.symlinkSync(HELPER, path.join(app, 'Contents', 'Helpers', 'product-helper'));
  fs.mkdirSync(path.join(resources, 'service'), { recursive: true });
  const target = path.join(resources, 'service', 'service.mjs');
  if (typeof service === 'string') fs.copyFileSync(service, target);
  else fs.writeFileSync(target, service.text);
  return app;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Expected failure: the process is no longer in place.
    return false;
  }
}

test('[P1-24] 冒烟（不开窗口的一半）：包里的 Node 起包里的本机服务，ready、components、只绑回环、GET / 回页面、stop 退出码 0、没有残留', async () => {
  const app = makeApp(await builtService());
  const result = await smokeService({ app, dataDir: makeTempDir('smoke-data-ok') });
  assert.equal(result.ok, true, describeResult(result).join('\n'));
  assert.deepEqual(result.steps.map((step) => step.name), ['包里的东西', '握手：ready', '握手：components', '只绑 127.0.0.1', 'GET /', '按 stop 退出', '没有残留']);
  assert.ok(result.pid !== undefined && !alive(result.pid), '被测进程不该还在');
  const text = describeResult(result).join('\n');
  assert.doesNotMatch(text, /lgc_|#login|loginUrl|"type":"ready"/, '输出里不放口令、登录地址、ready 整行（SR-43）');
  assert.match(text, /port=\d+ pid=\d+/);
});

test('[P1-24] 冒烟：包里少了页面就在第一步报，不起进程', async () => {
  const app = makeApp(await builtService());
  fs.rmSync(path.join(app, 'Contents', 'Resources', 'ui', 'index.html'));
  const result = await smokeService({ app, dataDir: makeTempDir('smoke-data-noui') });
  assert.equal(result.ok, false);
  assert.equal(result.pid, undefined);
  assert.equal(result.steps.length, 1);
  assert.match(result.steps[0]?.detail ?? '', /ui/);
});

test('[P1-24] 冒烟：平台清单读不了或没过校验也报', async () => {
  const bad = makeApp(await builtService(), { 'Contents/Resources/platform.json': '{}\n' });
  const result = await smokeService({ app: bad, dataDir: makeTempDir('smoke-data-badmanifest') });
  assert.equal(result.ok, false);
  assert.equal(result.steps[0]?.name, '平台清单');
  const gone = makeApp(await builtService());
  fs.rmSync(path.join(gone, 'Contents', 'Resources', 'platform.json'));
  assert.equal((await smokeService({ app: gone, dataDir: makeTempDir('smoke-data-nomanifest') })).steps[0]?.name, '平台清单');
});

test('[P1-24] 冒烟：本机服务一直不握手，超时就按进程号结束它，不留进程', async () => {
  const app = makeApp({ text: 'setTimeout(() => undefined, 600000);\n' });
  const result = await smokeService({ app, dataDir: makeTempDir('smoke-data-hang'), readyTimeoutMs: 600 });
  assert.equal(result.ok, false);
  assert.equal(result.steps.find((step) => step.name === '握手：ready')?.ok, false);
  assert.equal(result.steps.at(-1)?.name, '没有残留');
  assert.equal(result.steps.at(-1)?.ok, true);
  assert.ok(result.pid !== undefined && !alive(result.pid));
});

test('[P1-24] 冒烟：本机服务握手以后不理 stop，超时报“没按 stop 退出”并强杀，不留进程', async () => {
  const script = `process.stdin.resume();
process.stdout.write(JSON.stringify({ type: 'ready', v: 1, apiVersion: 1, port: 1, pid: process.pid, mode: 'desktop', startedAt: 1 }) + '\\n');
setTimeout(() => undefined, 600000);
`;
  const app = makeApp({ text: script });
  const result = await smokeService({ app, dataDir: makeTempDir('smoke-data-nostop'), stopTimeoutMs: 600, componentsTimeoutMs: 300, listListeners: () => Promise.resolve([]) });
  assert.equal(result.ok, false);
  const stop = result.steps.find((step) => step.name === '按 stop 退出');
  assert.equal(stop?.ok, false);
  assert.match(stop?.detail ?? '', /强杀/);
  assert.equal(result.steps.at(-1)?.ok, true);
  assert.ok(result.pid !== undefined && !alive(result.pid));
});

test('[P1-24] 冒烟：监听不在 127.0.0.1（比如绑了所有地址）、或取不到这个进程的监听，都报', async () => {
  const app = makeApp(await builtService());
  const wide = await smokeService({ app, dataDir: makeTempDir('smoke-data-wide'), listListeners: (pid) => Promise.resolve([{ pid, name: '*:1' }]) });
  assert.equal(wide.ok, false);
  assert.match(wide.steps.find((step) => step.name === '只绑 127.0.0.1')?.detail ?? '', /不在 127\.0\.0\.1/);
  assert.ok(wide.pid !== undefined && !alive(wide.pid));
  const none = await smokeService({ app, dataDir: makeTempDir('smoke-data-none'), listListeners: () => Promise.resolve([]) });
  assert.equal(none.steps.find((step) => step.name === '只绑 127.0.0.1')?.ok, false);
  assert.equal(none.ok, false);
});

test('[P1-24] 冒烟：要起外壳窗口的一半现在只回“等实验结束”，不起任何东西；命令行 --window 退出码 3，缺参数、数据目录在 out/tmp 之外退出码 2', async () => {
  const waiting = smokeShellWindow();
  assert.equal(waiting.status, 'waiting');
  assert.match(waiting.reason, /实验结束/);
  assert.ok(waiting.todo.length >= 5);
  const app = makeApp({ text: '' });
  assert.equal(await main(['--app', app, '--window']), 3);
  assert.equal(await main([]), 2);
  assert.equal(await main(['--app', app, '--data-dir', path.join(repoRoot, 'docs')]), 2);
  assert.equal(await main(['--app', app, '--bogus']), 2);
});
