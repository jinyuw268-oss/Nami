import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CHECKS } from '../../shell-check/checks.js';
import { GATE_EXIT } from '../../shell-check/idle.js';
import { listLines, main, type MainDeps } from '../../shell-check/main.js';
import type { LaunchServicesOptions } from '../../shell-check/ls-launch.js';
import { outcomeOf } from '../../shell-check/outcome.js';
import { REAL_BOXES, type CheckSpec } from '../../shell-check/registry.js';
import { makeTempDir } from '../support.js';

function fakeApp(): string {
  const app = path.join(makeTempDir('app'), 'Product.app');
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'Product'), '');
  return app;
}

function harness(idle: { ok: true; idleSec: number } | { ok: false; reason: string }, checks: readonly CheckSpec[] = CHECKS): { deps: MainDeps; lines: string[]; started: string[] } {
  const lines: string[] = [];
  const started: string[] = [];
  const deps: MainDeps = {
    checkIdle: () => Promise.resolve(idle),
    watch: () => () => undefined,
    out: (line) => lines.push(line),
    checks,
    makeWorkDir: () => makeTempDir('work'),
    startPlain: () => { started.push('plain'); throw new Error('不该起'); },
    startPlaywright: () => { started.push('playwright'); return Promise.reject(new Error('不该起')); },
    startLaunchServices: () => { started.push('launch-services'); return Promise.reject(new Error('不该起')); },
    driverCall: () => () => Promise.reject(new Error('不该调驱动')),
    onTerminate: () => () => undefined,
  };
  return { deps, lines, started };
}

test('[P1-24] list：每项检查都列出名字、检查什么、约多久、原生框，还有要真点的原生框；不起任何东西、不看空闲', async () => {
  const { deps, lines, started } = harness({ ok: false, reason: '不该被调用' });
  assert.equal(await main(['list'], deps), 0);
  const text = lines.join('\n');
  for (const check of CHECKS) assert.ok(text.includes(check.name) && text.includes(check.what), check.name);
  for (const entry of REAL_BOXES) assert.ok(text.includes(entry.box), entry.box);
  assert.deepEqual(started, []);
  assert.ok(listLines(CHECKS).length > CHECKS.length);
});

test('[P1-24] 检查名没重复，十项里要求的窗口检查都在', () => {
  const names = CHECKS.map((check) => check.name);
  assert.equal(new Set(names).size, names.length);
  for (const expected of ['smoke', 'ls-smoke', 'page', 'session-memory', 'restart', 'env-i', 'write-failure', 'st09', 'native-external-link', 'native-download', 'native-pick-folder', 'native-owner-confirm', 'native-write-failure']) assert.ok(names.includes(expected), expected);
});

test('[P1-24] 用户不空闲或屏幕锁着：退出码 3，什么都不起，不建工作目录之外的东西', async () => {
  const { deps, lines, started } = harness({ ok: false, reason: '用户 12 秒前还在动键盘或鼠标' });
  assert.equal(await main(['page', '--app', fakeApp()], deps), GATE_EXIT);
  assert.deepEqual(started, []);
  assert.ok(lines.join('\n').includes('什么都没起'));
});

test('[P1-24] 参数不对、检查名不存在、包不对：退出码 2，也不起任何东西、不看空闲', async () => {
  for (const argv of [[], ['page'], ['不存在', '--app', fakeApp()], ['page', '--app', '/不存在/Product.app']]) {
    const { deps, started } = harness({ ok: true, idleSec: 999 });
    assert.equal(await main(argv, deps), 2, argv.join(' '));
    assert.deepEqual(started, []);
  }
});

test('[P1-24] 闸过了之后按顺序跑所选的检查；检查自己抛错记为 fail，不影响后面的；退出码按三态汇总', async () => {
  const ran: string[] = [];
  const specs: CheckSpec[] = [
    { name: 'a', what: 'A', approxSec: 1, launcher: 'plain', nativeBoxes: '无', run: () => { ran.push('a'); return Promise.resolve([outcomeOf('a', [], ['没做'])]); } },
    { name: 'b', what: 'B', approxSec: 1, launcher: 'plain', nativeBoxes: '无', run: () => { ran.push('b'); return Promise.reject(new Error('炸了')); } },
    { name: 'c', what: 'C', approxSec: 1, launcher: 'plain', nativeBoxes: '无', run: () => { ran.push('c'); return Promise.resolve([outcomeOf('c', [])]); } },
  ];
  const { deps, lines } = harness({ ok: true, idleSec: 999 }, specs);
  assert.equal(await main(['all', '--app', fakeApp()], deps), 1);
  assert.deepEqual(ran, ['a', 'b', 'c']);
  assert.ok(lines.some((line) => line.includes('检查自己出错了：炸了')));
  assert.ok(lines.includes('a INCOMPLETE') && lines.includes('c PASS'));
  const { deps: onlyA } = harness({ ok: true, idleSec: 999 }, specs.slice(0, 1));
  assert.equal(await main(['a', '--app', fakeApp()], onlyA), 4);
});

test('[Z-473] native-* 项：包里读不到标识（驱动用不了）就报“没做，原因”，不起外壳、不调驱动，退出码 4', async () => {
  for (const name of ['native-external-link', 'native-download', 'native-pick-folder', 'native-write-failure']) {
    const { deps, lines, started } = harness({ ok: true, idleSec: 999 });
    assert.equal(await main([name, '--app', fakeApp()], deps), 4, name);
    assert.deepEqual(started, [], name);
    assert.ok(lines.join('\n').includes('没做，原因'), name);
  }
});

test('[Z-497] 经启动服务拉起的两项：包里读不到标识就不拉起，ls-smoke 记不通过、page --camera 记没做完，都不起 Playwright', async () => {
  const { deps, lines, started } = harness({ ok: true, idleSec: 999 });
  assert.equal(await main(['ls-smoke', '--app', fakeApp()], deps), 1);
  assert.deepEqual(started, []);
  assert.ok(lines.join('\n').includes('经启动服务没拉起来'));
  const camera = harness({ ok: true, idleSec: 999 });
  assert.equal(await main(['page', '--camera', '--app', fakeApp()], camera.deps), 4);
  assert.deepEqual(camera.started, []);
});

test('[Z-497] 交给启动服务的：包的真实路径、主程序、本产品标识、这一项自己的数据目录和输出目录，外加调试口参数', async () => {
  const app = fakeApp();
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<plist><dict><key>CFBundleIdentifier</key><string>com.example.product</string><key>CFBundleName</key><string>Product</string></dict></plist>');
  const { deps } = harness({ ok: true, idleSec: 999 });
  const seen: LaunchServicesOptions[] = [];
  const withLs: MainDeps = { ...deps, startLaunchServices: (options) => { seen.push(options); return Promise.reject(new Error('假的：不真拉起')); } };
  assert.equal(await main(['ls-smoke', '--app', app], withLs), 1);
  const [options] = seen;
  assert.ok(options !== undefined);
  const real = fs.realpathSync(app);
  assert.equal(options.app, real);
  assert.equal(options.executable, path.join(real, 'Contents', 'MacOS', 'Product'));
  assert.equal(options.bundleId, 'com.example.product');
  assert.ok(path.isAbsolute(options.dataDir) && options.dataDir.endsWith(path.join('ls-smoke', 'data')));
  assert.equal(path.basename(options.outDir), 'ls-smoke');
  assert.deepEqual(options.extraArgs, ['--remote-debugging-port=0']);
});
