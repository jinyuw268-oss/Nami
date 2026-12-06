import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildBaseEnvironment, buildCommandEnv, expandPathVariables, shellInvocation, SNAPSHOT_VARIABLE, type PathVariableValues } from '../src/env.js';
import { ensureScratch, scratchLayout, shellSnapshotLocation } from '../src/scratch.js';
import { captureShellSnapshot, PROBE_TIMEOUT_MS, probeLoginEnvironment, type ProbeRequest, type ProbeRunner } from '../src/shell-environment.js';
import { demoManifest, tempDir } from './support/fixtures.js';

const scratchDir = tempDir('env');
after(() => { scratchDir.cleanup(); });

const VARIABLES: PathVariableValues = { home: 'H', tmp: 'T', dataDir: 'D', appRoot: 'A', scratch: 'S' };

test('[06-3.4] expandPathVariables：五个变量展开；没有值的变量、不认识的变量都抛出（清单加载时已校验过，到这里是调用方的错）', () => {
  assert.equal(expandPathVariables('${scratch}/cache/${home}', VARIABLES), 'S/cache/H');
  assert.equal(expandPathVariables('no variables', VARIABLES), 'no variables');
  assert.throws(() => expandPathVariables('${scratch}/x', { home: 'H' }), RangeError);
  assert.throws(() => expandPathVariables('${nope}', VARIABLES), RangeError);
});

test('[06-3.4] buildBaseEnvironment：本机服务的环境 + 登录 shell 的探测结果盖上去，再去掉 env.drop；探测失败只用自己的', () => {
  const service = { PATH: '/service', HOME: 'h', NODE_OPTIONS: '--x', GONE: undefined };
  const probed = new Map([['PATH', '/login'], ['EXTRA', 'e'], ['NODE_CHANNEL_FD', '3']]);
  const merged = buildBaseEnvironment(service, probed, ['NODE_OPTIONS', 'NODE_CHANNEL_FD']);
  assert.deepEqual([...merged].sort(), [['EXTRA', 'e'], ['HOME', 'h'], ['PATH', '/login']]);
  const fallback = buildBaseEnvironment(service, undefined, ['NODE_OPTIONS']);
  assert.deepEqual([...fallback].sort(), [['HOME', 'h'], ['PATH', '/service']]);
});

test('[06-3.4] buildCommandEnv：整份继承，不挑名单；env.set、cacheVars 展开 ${scratch}；有快照才设 PRODUCT_SHELL_SNAPSHOT', () => {
  const base = new Map([['PATH', '/p'], ['MY_SECRET_TOKEN', 'keep-me-too'], ['TERM', 'xterm']]);
  const env = buildCommandEnv({ base, env: demoManifest.env, variables: VARIABLES, snapshotFile: 'S/snapshot' });
  assert.equal(env['PATH'], '/p');
  assert.equal(env['MY_SECRET_TOKEN'], 'keep-me-too', '你环境里的东西照你配的原样传下去，不查不删');
  assert.equal(env['TERM'], 'dumb', 'env.set 盖过继承来的');
  assert.equal(env['TMPDIR'], 'S/tmp');
  assert.equal(env['npm_config_cache'], 'S/cache/npm');
  assert.equal(env[SNAPSHOT_VARIABLE], 'S/snapshot');
  assert.equal(env['HTTP_PROXY'], undefined, '没给代理端口就不设代理变量');
  assert.equal(buildCommandEnv({ base, env: demoManifest.env, variables: VARIABLES })[SNAPSHOT_VARIABLE], undefined);
});

test('[06-4.3] buildCommandEnv：沙箱里的运行加代理变量（大小写各一份、NO_PROXY、NODE_USE_ENV_PROXY），盖过继承来的代理设置', () => {
  const base = new Map([['HTTPS_PROXY', 'http://corporate.invalid:3128']]);
  const env = buildCommandEnv({ base, env: demoManifest.env, variables: VARIABLES, proxyPort: 4321 });
  for (const name of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) assert.equal(env[name], 'http://127.0.0.1:4321', name);
  for (const name of ['NO_PROXY', 'no_proxy']) assert.equal(env[name], 'localhost,127.0.0.1,::1', name);
  assert.equal(env['NODE_USE_ENV_PROXY'], '1');
});

test('[06-3.4] shellInvocation：program + args + [snapshotLoad、换行、命令原文]；没有快照或这个系统不拍快照时只有命令原文', () => {
  const withSnapshot = shellInvocation(demoManifest.shell, 'echo hi', true);
  assert.equal(withSnapshot.program, demoManifest.shell.program);
  assert.deepEqual(withSnapshot.args, ['-c', `${demoManifest.shell.snapshotLoad}\necho hi`]);
  assert.deepEqual(shellInvocation(demoManifest.shell, 'echo hi', false).args, ['-c', 'echo hi']);
  const noSnapshotSystem = { ...demoManifest.shell, snapshotArgs: [], snapshotLoad: '' };
  assert.deepEqual(shellInvocation(noSnapshotSystem, 'echo hi', true).args, ['-c', 'echo hi']);
});

test('[06-3.1] scratchLayout：product-scratch/<agentId>/ 分 tmp、cache，_shell 在同一层；不收带路径分隔符、点、_shell 的名字', () => {
  const layout = scratchLayout('root', 'agt_1');
  assert.deepEqual(layout, { root: path.join('root', 'product-scratch', 'agt_1'), tmp: path.join('root', 'product-scratch', 'agt_1', 'tmp'), cache: path.join('root', 'product-scratch', 'agt_1', 'cache') });
  assert.equal(shellSnapshotLocation('root').file, path.join('root', 'product-scratch', '_shell', 'snapshot.zsh'));
  for (const bad of ['', '.', '..', 'a/b', 'a\\b', '_shell']) assert.throws(() => scratchLayout('root', bad), RangeError, bad);
});

test('[06-3.1] ensureScratch：建出 tmp、cache，重复调用不报错', async () => {
  const layout = scratchLayout(scratchDir.dir, 'agt_ensure');
  await ensureScratch(layout);
  await ensureScratch(layout);
  assert.equal(fs.statSync(layout.tmp).isDirectory(), true);
  assert.equal(fs.statSync(layout.cache).isDirectory(), true);
});

class StubRunner implements ProbeRunner {
  readonly requests: ProbeRequest[] = [];
  readonly #reply: { ok: boolean; stdout: string };
  constructor(reply: { ok: boolean; stdout: string }) { this.#reply = reply; }
  run(request: ProbeRequest): Promise<{ ok: boolean; stdout: Uint8Array }> {
    this.requests.push(request);
    return Promise.resolve({ ok: this.#reply.ok, stdout: new TextEncoder().encode(this.#reply.stdout) });
  }
}

test('[06-3.4] probeLoginEnvironment：用 shell.program + envProbeArgs 跑一次、10 秒超时，输出按 NUL 拆；失败或没输出返回 undefined', async () => {
  const ok = new StubRunner({ ok: true, stdout: 'PATH=/x\0LANG=C\0' });
  const env = await probeLoginEnvironment(ok, demoManifest.shell, { A: '1' });
  assert.deepEqual([...(env ?? [])], [['PATH', '/x'], ['LANG', 'C']]);
  assert.deepEqual(ok.requests, [{ program: demoManifest.shell.program, args: demoManifest.shell.envProbeArgs, env: { A: '1' }, timeoutMs: PROBE_TIMEOUT_MS }]);
  assert.equal(PROBE_TIMEOUT_MS, 10_000);
  assert.equal(await probeLoginEnvironment(new StubRunner({ ok: false, stdout: 'PATH=/x\0' }), demoManifest.shell, {}), undefined);
  assert.equal(await probeLoginEnvironment(new StubRunner({ ok: true, stdout: '' }), demoManifest.shell, {}), undefined);
  const none = new StubRunner({ ok: true, stdout: 'PATH=/x\0' });
  assert.equal(await probeLoginEnvironment(none, { ...demoManifest.shell, envProbeArgs: [] }, {}), undefined);
  assert.equal(none.requests.length, 0, '这个系统不取环境就不跑');
});

test('[06-3.4] captureShellSnapshot：标准输出写进快照文件（只有本用户可读写）；失败、没输出、这个系统不拍都返回 undefined 且不建文件', async () => {
  const location = shellSnapshotLocation(path.join(scratchDir.dir, 'snap'));
  const runner = new StubRunner({ ok: true, stdout: 'alias ll=ls\n' });
  assert.equal(await captureShellSnapshot(runner, demoManifest.shell, {}, location), location.file);
  assert.equal(fs.readFileSync(location.file, 'utf8'), 'alias ll=ls\n');
  assert.equal(fs.statSync(location.file).mode & 0o077, 0);
  assert.deepEqual(runner.requests[0]?.args, demoManifest.shell.snapshotArgs);
  const other = shellSnapshotLocation(path.join(scratchDir.dir, 'snap2'));
  assert.equal(await captureShellSnapshot(new StubRunner({ ok: false, stdout: 'x' }), demoManifest.shell, {}, other), undefined);
  assert.equal(await captureShellSnapshot(new StubRunner({ ok: true, stdout: '' }), demoManifest.shell, {}, other), undefined);
  assert.equal(await captureShellSnapshot(new StubRunner({ ok: true, stdout: 'x' }), { ...demoManifest.shell, snapshotArgs: [] }, {}, other), undefined);
  assert.equal(fs.existsSync(other.dir), false);
});
