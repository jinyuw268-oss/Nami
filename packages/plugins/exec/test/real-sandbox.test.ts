// The whole chain to the real sandbox: startCommand → SandboxPolicySource → ProxyNetBroker (F3 (d) The use of the Internet to create a new environment for the development of the Internet; HelperSandboxLauncher- Yeah, that's a little help.
// Do not play with system authorization: the directories are all here.out/tmp/# And the goal #node Self and sh No scripts, desktops, downloads, key strings, other applications.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { ExecBoundary, FsContext } from '@product/contracts';
import { array, object, optional, parseJson, record, string, type AgentId, type TaskId, type ToolCallId } from '@product/protocol';
import { FakeClock, MemoryBlobs, SeededIds, ensureRealHelper } from '@product/testkit';
import { startCommand, type CommandRunDeps } from '../src/command-run.js';
import { ProxyNetBroker } from '../src/net-broker.js';
import { ProxyPortPool, ProxyRuns } from '../src/proxy/index.js';
import { HelperSandboxLauncher } from '../src/sandbox/index.js';
import { SandboxPolicySource } from '../src/sandbox/policy-source.js';
import type { ExecSettings } from '../src/sandbox/policy.js';
import { demoManifest, tempDir } from './support/fixtures.js';

const helperPath = ensureRealHelper();
const NODE = process.execPath;
const quote = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;
// The main directory in the setup is out/tmp The fake directory, the word count is registered in tools/check/allow/tests.json.
const TILDE = '~';

interface Rig {
  deps: CommandRunDeps;
  workspace: string;
  /** Home directory in the policy (%1)out/tmp The fake directories.*/
  home: string;
  pool: ProxyPortPool;
  settings: ExecSettings;
  context(boundary?: Partial<ExecBoundary>): FsContext;
  cleanup(): Promise<void>;
}

async function rig(): Promise<Rig> {
  const ws = tempDir('rs-ws');
  const temp = tempDir('rs-tmp');
  const data = tempDir('rs-data');
  const home = tempDir('rs-home');
  const clock = new FakeClock();
  const servers: net.Server[] = [];
  const pool = new ProxyPortPool({
    initial: 3, max: 3,
    open: () => new Promise<number>((resolve, reject) => {
      const server = net.createServer((socket) => { socket.destroy(); });
      servers.push(server);
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address === null || typeof address === 'string') reject(new Error('没有拿到端口'));
        else resolve(address.port);
      });
    }),
  });
  await pool.open();
  const launcher = new HelperSandboxLauncher({ helperPath, dataDir: data.dir, servicePid: process.pid, clock });
  const support = await launcher.probe();
  const settings: ExecSettings = { denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false };
  const machine = { home: home.dir, dataDir: data.dir, appRoot: path.join(temp.dir, 'app') };
  const deps: CommandRunDeps = {
    launcher, blobs: new MemoryBlobs(), clock, ids: new SeededIds({ seed: 3, clock }), manifest: demoManifest, tempRoot: temp.dir, machine,
    baseEnv: () => new Map([['PATH', path.dirname(NODE)]]),
    snapshotFile: () => undefined,
    policy: new SandboxPolicySource({
      manifest: demoManifest, machine, tempRoot: temp.dir, settings: () => settings, support, broker: new ProxyNetBroker(pool, new ProxyRuns()),
    }),
  };
  return {
    deps, workspace: ws.dir, home: home.dir, pool, settings,
    context: (boundary = {}) => ({
      agentId: 'agt_1' as AgentId, rootTaskId: 'tsk_1' as TaskId, toolCallId: 'tcl_1' as ToolCallId, workspace: ws.dir,
      boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [], ...boundary },
    }),
    cleanup: async () => {
      await Promise.all(servers.map((server) => new Promise<void>((resolve) => { server.close(() => { resolve(); }); })));
      ws.cleanup(); temp.cleanup(); data.cleanup(); home.cleanup();
    },
  };
}

async function run(found: Rig, command: string, context: FsContext = found.context()): Promise<{ exitCode: number | null; text: string; denials: { op: string; target: string; via: string }[] }> {
  const started = await startCommand(found.deps, { command }, context);
  const result = await started.run.result;
  const summary = await started.summary;
  return { exitCode: result.exitCode, text: summary.head, denials: result.denials };
}

test('[06-4.2][06-4.4] 命令在工作文件夹里写得进、在外面写不进（第 3 档推断出被拦的路径）；只看不动档连工作文件夹也写不进', async () => {
  const found = await rig();
  const outside = tempDir('rs-outside');
  try {
    const inside = await run(found, 'echo hi > inside.txt && echo done');
    assert.deepEqual([inside.exitCode, inside.text.trim()], [0, 'done']);
    assert.equal(fs.readFileSync(path.join(found.workspace, 'inside.txt'), 'utf8'), 'hi\n');
    const blocked = await run(found, `echo no > ${quote(path.join(outside.dir, 'x.txt'))}`);
    assert.notEqual(blocked.exitCode, 0);
    assert.equal(fs.existsSync(path.join(outside.dir, 'x.txt')), false);
    assert.deepEqual(blocked.denials.map((denial) => [denial.op, denial.target, denial.via]), [['write', path.join(outside.dir, 'x.txt'), 'inferred']]);
    const lookOnly = await run(found, 'echo no > nope.txt', found.context({ mode: 'read_only' }));
    assert.notEqual(lookOnly.exitCode, 0);
    assert.equal(fs.existsSync(path.join(found.workspace, 'nope.txt')), false);
  } finally { outside.cleanup(); await found.cleanup(); }
});

test('[ST-1.7][Z-487] exec.denyRead 存原样（~/…）：每条命令现读设置、拼沙箱配置时按主目录展开；读那里被拦下，设置去掉以后下一条命令读得到', async () => {
  const found = await rig();
  try {
    const key = path.join(found.home, 'vault', 'key.txt');
    fs.mkdirSync(path.dirname(key));
    fs.writeFileSync(key, 'vault-content\n');
    // Only sh. The internal command read: Tested PATH There's only one in there.node
    const readKey = `IFS= read -r line < ${quote(key)} && echo "$line"`;
    found.settings.denyRead = [`${TILDE}/vault`];
    const blocked = await run(found, readKey);
    assert.notEqual(blocked.exitCode, 0);
    assert.match(blocked.text, /not permitted/i);
    assert.doesNotMatch(blocked.text, /vault-content/);
    found.settings.denyRead = [];
    const open = await run(found, readKey);
    assert.deepEqual([open.exitCode, open.text.trim()], [0, 'vault-content']);
  } finally { await found.cleanup(); }
});

test('[06-4.2] 自动执行配置只读：工作文件夹里的 .git/hooks、嵌套仓库的 .git/config 写不进，别的照写', async () => {
  const found = await rig();
  try {
    fs.mkdirSync(path.join(found.workspace, '.git', 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(found.workspace, 'sub', '.git'), { recursive: true });
    const hook = await run(found, 'echo x > .git/hooks/pre-commit');
    assert.notEqual(hook.exitCode, 0);
    const nested = await run(found, 'echo x > sub/.git/config');
    assert.notEqual(nested.exitCode, 0);
    assert.equal(fs.existsSync(path.join(found.workspace, '.git', 'hooks', 'pre-commit')), false);
    assert.equal(fs.existsSync(path.join(found.workspace, 'sub', '.git', 'config')), false);
    assert.equal((await run(found, 'echo x > .git/other && echo ok')).exitCode, 0);
  } finally { await found.cleanup(); }
});

const PROBE_PORTS = (ports: readonly number[]): string => `
  const net = require('net');
  const own = Number(new URL(process.env.HTTPS_PROXY).port);
  const tryPort = (port) => new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve('ok'); });
    socket.once('error', () => { resolve('blocked'); });
  });
  (async () => {
    const out = {};
    for (const port of ${JSON.stringify(ports)}) out[port === own ? 'own' : String(port)] = await tryPort(port);
    process.stdout.write(JSON.stringify(out));
  })();
`;

test('[06-4.3] 经代理联网：只连得上自己的代理端口，别的 Agent 的端口连不上；代理变量指向自己的端口', async () => {
  const found = await rig();
  try {
    const ports = found.pool.ports();
    const result = await run(found, `${quote(NODE)} -e ${quote(PROBE_PORTS(ports))}`);
    assert.equal(result.exitCode, 0, result.text);
    const checked = parseJson(result.text, record(string()));
    assert.ok(checked.ok, result.text);
    const entries = Object.entries(checked.value);
    assert.equal(entries.length, ports.length);
    assert.deepEqual(entries.filter(([name]) => name === 'own').map(([, state]) => state), ['ok']);
    assert.deepEqual(entries.filter(([name]) => name !== 'own').map(([, state]) => state), ['blocked', 'blocked']);
  } finally { await found.cleanup(); }
});

test('[06-4.3] exec.allowLocalBinding 打开：能监听、能连自己监听的端口，仍连不上别的 Agent 的代理端口', async () => {
  const found = await rig();
  try {
    found.settings.allowLocalBinding = true;
    const ports = found.pool.ports();
    const script = `
      const net = require('net');
      const server = net.createServer((socket) => socket.destroy());
      server.listen(0, '127.0.0.1', () => {
        const mine = server.address().port;
        const tryPort = (port) => new Promise((resolve) => {
          const socket = net.connect({ host: '127.0.0.1', port });
          socket.once('connect', () => { socket.destroy(); resolve('ok'); });
          socket.once('error', () => { resolve('blocked'); });
        });
        (async () => {
          const out = { listened: 'ok', mine: await tryPort(mine), others: [] };
          for (const port of ${JSON.stringify(ports)}) out.others.push(await tryPort(port));
          process.stdout.write(JSON.stringify(out));
          server.close();
        })();
      });
      server.once('error', () => { process.stdout.write(JSON.stringify({ listened: 'blocked' })); });
    `;
    const result = await run(found, `${quote(NODE)} -e ${quote(script)}`);
    assert.equal(result.exitCode, 0, result.text);
    const checked = parseJson(result.text, object({ listened: string(), mine: optional(string()), others: optional(array(string())) }));
    assert.ok(checked.ok, result.text);
    assert.deepEqual([checked.value.listened, checked.value.mine], ['ok', 'ok']);
    const others = checked.value.others ?? [];
    assert.equal(others.filter((state) => state === 'ok').length, 1, '只有自己的代理端口连得上');
    assert.equal(others.filter((state) => state === 'blocked').length, ports.length - 1);
  } finally { await found.cleanup(); }
});
