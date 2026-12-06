import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ExecBoundary } from '@product/contracts';
import { FAKE_SANDBOX_SUPPORT } from '@product/testkit';
import { autoExecWriteDeny, buildPolicy, withOncePaths, type ExecSettings, type PolicyInput } from '../src/sandbox/policy.js';

const SETTINGS: ExecSettings = { denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false };
const BOUNDARY: ExecBoundary = { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] };

function input(change: Partial<PolicyInput> = {}): PolicyInput {
  return {
    subject: 'command', boundary: BOUNDARY, workspace: '/w/ws', scratchRoot: '/w/tmp/product-scratch/agt_1', shellSnapshotDir: '/w/tmp/product-scratch/_shell',
    tempWritable: ['/w/tmp'], settings: SETTINGS, unixSockets: [], support: FAKE_SANDBOX_SUPPORT, net: { proxyPort: 41001, denyPorts: [41002, 41003, 8080] }, ...change,
  };
}

const paths = (rules: readonly { path: string }[] | undefined): string[] => (rules ?? []).map((rule) => rule.path);

test('[06-4.2] 命令的默认策略：读全部（禁读为空）；写工作文件夹、草稿区、系统临时目录；经代理联网、回环只连自己的端口；可以再启动程序', () => {
  const policy = buildPolicy(input());
  assert.deepEqual(policy.read, { mode: 'all_except', deny: [] });
  assert.deepEqual(policy.write, [
    { path: '/w/ws', subtree: true }, { path: '/w/tmp/product-scratch/agt_1', subtree: true }, { path: '/w/tmp', subtree: true },
  ]);
  assert.deepEqual(policy.net, { mode: 'proxy', proxyPort: 41001, loopback: 'proxy_only' });
  assert.deepEqual(policy.exec, { mode: 'any' });
  assert.equal(policy.unixSockets, undefined);
  assert.equal(policy.limits, undefined);
});

test('[06-4.2][Z-288] 自动执行配置只读：根上的 .git（本身不整棵）、.git/hooks、.git/config、.vscode，加 shell 设置快照目录；更深层的 .git 用三条模式', () => {
  const policy = buildPolicy(input());
  assert.deepEqual(policy.writeDeny, [
    { path: '/w/ws/.git', subtree: false }, { path: '/w/ws/.git/hooks', subtree: true }, { path: '/w/ws/.git/config', subtree: false },
    { path: '/w/ws/.vscode', subtree: false }, { path: '/w/ws/.vscode', subtree: true }, { path: '/w/tmp/product-scratch/_shell', subtree: true },
    { path: '/w/tmp/product-scratch/agt_1/attachments', subtree: true },
  ]);
  assert.deepEqual(policy.writeDenyPatterns, [
    { root: '/w/ws', pattern: '**/.git/hooks' }, { root: '/w/ws', pattern: '**/.git/hooks/**' }, { root: '/w/ws', pattern: '**/.git/config' },
  ]);
  assert.deepEqual(autoExecWriteDeny('/w/ws').writeDenyPatterns.length, 3);
});

test('[06-4.2] 平台做不到写拒绝时 writeDeny、writeDenyPatterns 都不下发', () => {
  const policy = buildPolicy(input({ support: { ...FAKE_SANDBOX_SUPPORT, writeDeny: false } }));
  assert.equal(policy.writeDeny, undefined);
  assert.equal(policy.writeDenyPatterns, undefined);
});

test('[06-4.2] 命令（只看不动，read_only）：只能写草稿区和系统临时目录，工作文件夹和额外可写都不给；只剩快照目录的写拒绝', () => {
  const boundary: ExecBoundary = { mode: 'read_only', sandbox: 'enforce', extraWritable: [{ path: '/w/extra', subtree: true }], extraReadable: [] };
  const policy = buildPolicy(input({ boundary }));
  assert.deepEqual(paths(policy.write), ['/w/tmp/product-scratch/agt_1', '/w/tmp']);
  assert.deepEqual(paths(policy.writeDeny), ['/w/tmp/product-scratch/_shell', '/w/tmp/product-scratch/agt_1/attachments']);
  assert.equal(policy.writeDenyPatterns, undefined);
  assert.deepEqual(policy.net, { mode: 'proxy', proxyPort: 41001, loopback: 'proxy_only' });
});

test('[06-4.2] 文件工作进程：不联网（即使给了端口）、只能运行自己；读写同命令的默认档，只看不动档也一样', () => {
  const policy = buildPolicy(input({ subject: 'fs_worker', boundary: { ...BOUNDARY, mode: 'read_only' } }));
  assert.deepEqual(policy.net, { mode: 'none' });
  assert.deepEqual(policy.exec, { mode: 'initial_only' });
  assert.ok(paths(policy.write).includes('/w/ws'));
});

test('[06-4.2] extraWritable 并进可写；重复的路径只留一条', () => {
  const boundary: ExecBoundary = { ...BOUNDARY, extraWritable: [{ path: '/w/extra', subtree: true }, { path: '/w/ws', subtree: true }] };
  assert.deepEqual(paths(buildPolicy(input({ boundary })).write), ['/w/ws', '/w/tmp/product-scratch/agt_1', '/w/tmp', '/w/extra']);
});

test('[06-4.2] exec.denyRead 进 read.deny；批准过读（extraReadable）的位置，被它盖住的禁读规则去掉', () => {
  const settings: ExecSettings = { ...SETTINGS, denyRead: ['/w/home/.ssh', '/w/home/.aws'] };
  assert.deepEqual(paths((buildPolicy(input({ settings })).read as { deny: { path: string }[] }).deny), ['/w/home/.ssh', '/w/home/.aws']);
  const boundary: ExecBoundary = { ...BOUNDARY, extraReadable: [{ path: '/w/home/.ssh', subtree: true }] };
  assert.deepEqual(paths((buildPolicy(input({ settings, boundary })).read as { deny: { path: string }[] }).deny), ['/w/home/.aws']);
});

test('[06-4.2] exec.allowLocalBinding 打开：回环改成只拒 denyPorts；平台不支持按端口拒绝时仍是只连自己的端口', () => {
  const settings: ExecSettings = { ...SETTINGS, allowLocalBinding: true };
  assert.deepEqual(buildPolicy(input({ settings })).net, { mode: 'proxy', proxyPort: 41001, loopback: { denyPorts: [41002, 41003, 8080] } });
  const unsupported = buildPolicy(input({ settings, support: { ...FAKE_SANDBOX_SUPPORT, loopbackDenyPorts: false } }));
  assert.deepEqual(unsupported.net, { mode: 'proxy', proxyPort: 41001, loopback: 'proxy_only' });
});

test('[06-4.2] exec.netAllowAll 不改沙箱策略：仍只连自己的代理端口（放宽在代理里）', () => {
  const policy = buildPolicy(input({ settings: { ...SETTINGS, netAllowAll: true } }));
  assert.deepEqual(policy.net, { mode: 'proxy', proxyPort: 41001, loopback: 'proxy_only' });
});

test('[06-4.2] exec.allowUnixSockets：目录整棵放行、文件只放它自己；平台不支持就不下发', () => {
  const sockets = [{ path: '/w/run/agent.sock', kind: 'file' as const }, { path: '/w/run/docker', kind: 'dir' as const }];
  assert.deepEqual(buildPolicy(input({ unixSockets: sockets })).unixSockets, [{ path: '/w/run/agent.sock', subtree: false }, { path: '/w/run/docker', subtree: true }]);
  assert.equal(buildPolicy(input({ unixSockets: sockets, support: { ...FAKE_SANDBOX_SUPPORT, unixSocketAllow: false } })).unixSockets, undefined);
});

test('[06-3.5][Z-538] 附件目录整棵进 writeDeny：命令三个档位和文件工作进程都拒写', () => {
  const attachments = '/w/tmp/product-scratch/agt_1/attachments';
  for (const mode of ['workspace_auto', 'read_only', 'full_access'] as const) {
    const boundary: ExecBoundary = { mode, sandbox: 'enforce', extraWritable: [], extraReadable: [] };
    assert.ok(paths(buildPolicy(input({ boundary })).writeDeny).includes(attachments), mode);
    assert.ok(paths(buildPolicy(input({ subject: 'fs_worker', boundary })).writeDeny).includes(attachments), `fs_worker ${mode}`);
  }
});

test('[06-3.2][Z-504] withOncePaths：这一次的可写路径加进去、被这一次的可读盖住的禁读去掉；两项都空就原样返回', () => {
  const policy = buildPolicy(input({ settings: { ...SETTINGS, denyRead: ['/w/secret', '/w/other'] } }));
  assert.equal(withOncePaths(policy, { writable: [], readable: [] }), policy);
  const once = withOncePaths(policy, { writable: [{ path: '/w/once', subtree: true }], readable: [{ path: '/w/secret', subtree: true }] });
  assert.deepEqual(paths(once.write), ['/w/ws', '/w/tmp/product-scratch/agt_1', '/w/tmp', '/w/once']);
  assert.deepEqual(paths((once.read as { deny: { path: string }[] }).deny), ['/w/other']);
  assert.deepEqual(paths((policy.read as { deny: { path: string }[] }).deny), ['/w/secret', '/w/other'], '原来的策略不被改');
});
