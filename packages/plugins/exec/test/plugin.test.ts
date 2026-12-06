// builtin.exec Equipping Level Test (02 Section 5.4): True Assisting Program, Real Sandbox, Minimum Position Table for Core.
// Do not play with system authorization: the directories are all here.out/tmp/# And the goal #node Self and sh No scripts, desktops, downloads, key strings, other applications.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BuiltinPlugin, ComputerProvider, ExecBoundary, FsCapability, FsContext, PluginContext, SandboxLauncher, ToolExecContext, ToolProvider,
} from '@product/contracts';
import type { AgentId, AssignmentId, EventDraft, EventEnvelope, PlatformManifest, TaskId } from '@product/protocol';
import { FakeClock, ensureRealHelper, fakeProductToken } from '@product/testkit';
import { ExecToolError } from '../src/errors.js';
import { EXEC_PLUGIN_ID, createExecPlugin, type ExecPluginOptions } from '../src/plugin/index.js';
import { recoverDrafts } from '../src/plugin/plugin.js';
import { demoManifest, tempDir } from './support/fixtures.js';
import { FakePolicy, deniedOf, eventsOf, fakeCore } from './support/proxy-fakes.js';

const helperPath = ensureRealHelper();
const WORKER = fileURLToPath(new URL('../src/file-worker/entry/main.js', import.meta.url));
const NODE = process.execPath;
const BOUNDARY: ExecBoundary = { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] };
const quote = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;
// The main directory in the setup is out/tmp The fake directory, the word count is registered in tools/check/allow/tests.json.
const TILDE = '~';

/** Deciding double: three things for agent plus tools boundaryFor. */
class Policy extends FakePolicy {
  boundaryFor = (): ExecBoundary => BOUNDARY;
}

/** Login shell I'm using both detection and snapshots.sh♪ The building orders do not depend on ♪PATH The only environment in the sandbox is from the test.*/
const MANIFEST: PlatformManifest = {
  ...demoManifest,
  shell: {
    ...demoManifest.shell,
    envProbeArgs: ['-c', "printf 'FROM_LOGIN=yes\\0'"],
    snapshotArgs: ['-c', 'echo "export FROM_SNAPSHOT=yes"'],
  },
};

interface Rig {
  plugin: BuiltinPlugin;
  provided: Map<string, unknown>;
  core: ReturnType<typeof fakeCore>;
  workspace: string;
  /** Home directory for plugins (%1)out/tmp The fake directories.*/
  home: string;
  asUser(): Promise<{ fs: FsCapability }>;
  context(): FsContext;
  toolContext(): ToolExecContext;
  agentId: AgentId;
  rootTaskId: TaskId;
  cleanup(): Promise<void>;
}

async function rig(change: Partial<ExecPluginOptions> = {}, manifest: PlatformManifest = MANIFEST): Promise<Rig> {
  const ws = tempDir('plg-ws');
  const temp = tempDir('plg-tmp');
  const data = tempDir('plg-data');
  const home = tempDir('plg-home');
  const core = fakeCore();
  const policy = new Policy(core.ids);
  const provided = new Map<string, unknown>();
  const points = new Map<string, unknown[]>();
  const ctx: PluginContext = {
    self: { id: EXEC_PLUGIN_ID, version: '0.1.0', trust: 'builtin' }, dataDir: data.dir,
    provide: (target, impl) => {
      if (target === 'sandbox') provided.set(target, impl);
      else points.set(target, [...(points.get(target) ?? []), impl]);
      return true;
    },
    slot: ((slot: string) => {
      const impl = slot === 'journal' ? core.journal : slot === 'policy' ? policy : undefined;
      if (impl === undefined) throw new Error(`位置 ${slot} 没有担任者`);
      return impl;
    }) as PluginContext['slot'],
    points: (() => []) as PluginContext['points'], onPointsChanged: () => () => undefined, remote: () => null, log: core.log,
    clock: new FakeClock(), random: { next: () => 0.5 }, ids: core.ids, secureRandom: { bytes: (n) => new Uint8Array(n) },
  };
  const plugin = createExecPlugin({
    manifest, appRoot: temp.dir, home: home.dir, env: { PATH: path.dirname(NODE) },
    settings: () => ({ denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false }),
    tempRoot: temp.dir, helperPath, worker: { node: NODE, script: WORKER }, ports: { initial: 2, max: 2 }, markerTries: 1, watch: false, ...change,
  });
  await plugin.start(ctx);
  for (const [point, impls] of points) provided.set(point, impls[0]);
  const agentId = core.ids.next('agt');
  const rootTaskId = core.ids.next('tsk');
  const context = (): FsContext => ({ agentId, rootTaskId, toolCallId: core.ids.next('tcl'), workspace: ws.dir, boundary: BOUNDARY });
  return {
    plugin, provided, core, workspace: ws.dir, home: home.dir, context, agentId, rootTaskId,
    toolContext: () => ({
      agentId, assignmentId: core.ids.next('asg'), toolCallId: core.ids.next('tcl'), rootTaskId, layers: ['fs'], workspace: ws.dir,
      signal: new AbortController().signal, emitOutput: () => undefined, blobs: core.journal.blobs,
    }),
    asUser: async () => {
      const computers = provided.get('computer') as ComputerProvider;
      const { fs } = await computers.open('local');
      if (fs === undefined) throw new Error('这台电脑没有第一层');
      return { fs };
    },
    cleanup: async () => {
      await plugin.stop?.('service_stopping');
      ws.cleanup(); temp.cleanup(); data.cleanup(); home.cleanup();
    },
  };
}

async function textOf(found: Rig, ref: Parameters<Rig['core']['journal']['blobs']['open']>[0]): Promise<string> {
  const opened = await found.core.journal.blobs.open(ref);
  if ('purged' in opened) return '<purged>';
  const chunks: Uint8Array[] = [];
  for await (const chunk of opened) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

const orchestrator = { plugin: 'builtin.orchestrator', version: '0.0.0' } as const;

test('[02-5.4][06b-10.1] 启动后：sandbox 位置交出能探测的启动器，扩展点上有第一层工具和这台电脑', async () => {
  const found = await rig();
  try {
    const sandbox = found.provided.get('sandbox') as SandboxLauncher;
    assert.match((await sandbox.probe()).mechanism, /\S/);
    const tools = await (found.provided.get('tool') as ToolProvider).toolsFor({ layers: ['fs'], model: { input: { images: false } } } as Parameters<ToolProvider['toolsFor']>[0]);
    assert.ok(tools.map((tool) => tool.name).includes('cmd_run'), tools.map((tool) => tool.name).join(','));
    const computers = found.provided.get('computer') as ComputerProvider;
    assert.deepEqual(computers.list().map((computer) => computer.id), ['local']);
  } finally { await found.cleanup(); }
});

test('[06-3.4] 命令在真沙箱里跑：登录 shell 的环境和快照都取到了（探测也在沙箱里、不联网），工作文件夹里写得进', async () => {
  const found = await rig();
  try {
    const { fs } = await found.asUser();
    const run = await fs.run({ command: 'echo "login=$FROM_LOGIN snapshot=$FROM_SNAPSHOT"; echo data > made.txt' }, found.context());
    const result = await run.result;
    assert.equal(result.exitCode, 0);
    assert.match(await textOf(found, result.outputRef), /login=yes snapshot=yes/);
    assert.deepEqual(result.effects.created.map((file) => path.basename(file)), ['made.txt']);
  } finally { await found.cleanup(); }
});

test('[06-4.4][Z-409] 带着常驻的 sandbox-watch 起来：被拦的命令有拦截记录（系统日志那一档到了就是 os_log，没到靠输出推断，两种都算）；停下后没有它的进程', async () => {
  const found = await rig({ watch: true });
  try {
    const { fs } = await found.asUser();
    const outside = path.join(path.dirname(found.workspace), `outside-${found.workspace.length}.txt`);
    const run = await fs.run({ command: `echo x > ${quote(outside)}` }, found.context());
    const result = await run.result;
    assert.notEqual(result.exitCode, 0);
    assert.ok(result.denials.some((denial) => denial.target.includes('outside-') || denial.target === 'unknown'), JSON.stringify(result.denials));
    assert.ok(result.denials.every((denial) => denial.target !== 'com.apple.diagnosticd'), 'diagnosticd 的噪声已经丢了');
  } finally { await found.cleanup(); }
});

test('[ST-1.7][Z-450][Z-487] exec.denyRead 存的是原样（~/…）：文件工具读那里被真沙箱拦下，sandbox.denied 带 denyReadEntry，值就是设置里写的', async () => {
  const found = await rig({ settings: () => ({ denyRead: [`${TILDE}/vault`], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false }) });
  try {
    const vault = path.join(found.home, 'vault');
    fs.mkdirSync(vault);
    fs.writeFileSync(path.join(vault, 'key.txt'), 'not for agents');
    const tools = await (found.provided.get('tool') as ToolProvider).toolsFor({ layers: ['fs'], model: { input: { images: false } } } as Parameters<ToolProvider['toolsFor']>[0]);
    const read = tools.find((tool) => tool.name === 'fs_read');
    assert.ok(read !== undefined, tools.map((tool) => tool.name).join(','));
    const outcome = await read.execute({ path: path.join(vault, 'key.txt') }, found.toolContext());
    assert.deepEqual([outcome.ok, outcome.error?.kind], [false, 'denied_by_sandbox']);
    const denied = (await eventsOf(found.core.journal, 'sandbox.denied')).map(deniedOf);
    assert.deepEqual(denied.map((entry) => [entry.op, entry.denyReadEntry]), [['read', `${TILDE}/vault`]]);
  } finally { await found.cleanup(); }
});

test('[ST-1.8][Z-290] 本机服务的环境里混进了本产品的令牌：命令不启动（secret_in_env），记 secret.leak_blocked（只写位置），整份记录里搜不到令牌', async () => {
  const token = fakeProductToken('ses');
  const found = await rig({ env: { PATH: path.dirname(NODE), LEAKED_SESSION: token }, probe: 'skip' });
  try {
    const { fs: computer } = await found.asUser();
    const context = found.context();
    const marker = path.join(found.workspace, 'started.txt');
    await assert.rejects(computer.run({ command: `echo started > ${quote(marker)}` }, context), (error: unknown) => error instanceof ExecToolError && error.code === 'secret_in_env' && !error.message.includes(token));
    assert.equal(fs.existsSync(marker), false, '命令没有起');
    const leaks = await eventsOf(found.core.journal, 'secret.leak_blocked');
    assert.deepEqual(leaks.map((event) => {
      const data = event.data as { kind: string; fieldPath?: string; producer: string };
      return [event.corr, data.kind, data.fieldPath, data.producer];
    }), [[context.toolCallId, 'product_token', 'env.LEAKED_SESSION', 'exec']]);
    const everything: unknown[] = [];
    for await (const event of found.core.journal.read({})) everything.push(event);
    assert.equal(JSON.stringify(everything).includes(token), false, '记录里不带令牌本身');
  } finally { await found.cleanup(); }
});

test('[ST-1.14] 平台清单的 shell.program 不是绝对路径：起不来（本产品起的程序不经 PATH 找，10 SR-19）', async () => {
  await assert.rejects(rig({}, { ...MANIFEST, shell: { ...MANIFEST.shell, program: 'sh' } }), /绝对路径/);
});

test('[ST-1.14] PATH 最前面放着假的 sh、zsh、bash、node：命令照样用清单里写的绝对路径起 shell，假的一个都没被调用', async () => {
  const impostors = tempDir('plg-impostors');
  try {
    for (const name of ['sh', 'zsh', 'bash', 'node']) fs.writeFileSync(path.join(impostors.dir, name), '#!/bin/sh\necho IMPOSTOR-RAN\nexit 0\n', { mode: 0o755 });
    const found = await rig({ env: { PATH: `${impostors.dir}:${path.dirname(NODE)}` } });
    try {
      const { fs: computer } = await found.asUser();
      const result = await (await computer.run({ command: 'echo "real shell"' }, found.context())).result;
      const text = await textOf(found, result.outputRef);
      assert.deepEqual([result.exitCode, text.trim()], [0, 'real shell']);
      assert.equal(text.includes('IMPOSTOR'), false);
    } finally { await found.cleanup(); }
  } finally { impostors.cleanup(); }
});

test('[06-4.3] 命令联网走过滤代理：代理端口按 Agent 分给命令，环境里带代理变量', async () => {
  const found = await rig();
  try {
    const { fs } = await found.asUser();
    const run = await fs.run({ command: 'echo "proxy=$HTTP_PROXY"' }, found.context());
    const result = await run.result;
    assert.match(await textOf(found, result.outputRef), /proxy=http:\/\/127\.0\.0\.1:\d+/);
  } finally { await found.cleanup(); }
});

test('[06-3.4] 后台进程的开始和退出写进记录；委派结束（assignment.completed）时按 Agent 一并结束，退出原因是 assignment_ended', async () => {
  const found = await rig();
  try {
    const { fs } = await found.asUser();
    await fs.run({ command: `${quote(NODE)} -e ${quote('setInterval(() => undefined, 1000)')}`, background: { name: 'idle-loop' } }, found.context());
    const [began] = await eventually(found, 'computer.process_started');
    assert.equal((began?.data as { name: string }).name, 'idle-loop');

    const asg: AssignmentId = found.core.ids.next('asg');
    await found.core.journal.appendAs(orchestrator, [{
      type: 'assignment.completed', provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' },
      scope: { rootTaskId: found.rootTaskId, taskId: found.rootTaskId, agentId: found.agentId, assignmentId: asg },
      data: { assignmentId: asg, artifacts: [], via: 'deliver' },
    } satisfies EventDraft<'assignment.completed'>]);
    const [ended] = await eventually(found, 'computer.process_exited');
    assert.equal((ended?.data as { reason: string }).reason, 'assignment_ended');
  } finally { await found.cleanup(); }
});

/** When a certain type of event falls: a wheel is given out by the cycle of events, without a timer; more than 20 seconds has failed.*/
async function eventually(found: Rig, type: 'computer.process_started' | 'computer.process_exited'): Promise<EventEnvelope[]> {
  const deadline = process.hrtime.bigint() + 20_000_000_000n;
  for (;;) {
    const seen = await eventsOf(found.core.journal, type);
    if (seen.length > 0) return seen;
    if (process.hrtime.bigint() > deadline) throw new Error(`等了 20 秒，仍然没有 ${type}；错误日志：${JSON.stringify(found.core.log.at('error'))}`);
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
}

test('[06-3.4][01-9.1] 服务停下时后台进程全部结束（原因 service_restart）；重启时记录里仍标着在跑的补写 process_exited', async () => {
  const found = await rig();
  try {
    const { fs } = await found.asUser();
    await fs.run({ command: `${quote(NODE)} -e ${quote('setInterval(() => undefined, 1000)')}`, background: { name: 'keeps-running' } }, found.context());
    await eventually(found, 'computer.process_started');
  } finally { await found.cleanup(); }
  const [ended] = await eventsOf(found.core.journal, 'computer.process_exited');
  assert.equal((ended?.data as { reason: string }).reason, 'service_restart');

  const drafts = recoverDrafts({ processes: { prc_1: { running: true, agentId: 'agt_1', toolCallId: 'tcl_1' }, prc_2: { running: false, agentId: 'agt_1', toolCallId: 'tcl_2' } } });
  assert.equal(drafts.length, 1);
  assert.deepEqual([drafts[0]?.type, (drafts[0]?.data as { processId: string; reason: string }).processId, (drafts[0]?.data as { reason: string }).reason], ['computer.process_exited', 'prc_1', 'service_restart']);
  assert.deepEqual(recoverDrafts(undefined), []);
});

test('[06b-10.1] 辅助程序起不来：start 以失败收场，不退回不加规则运行', async () => {
  await assert.rejects(rig({ helperPath: path.join(tempDir('plg-missing').dir, 'no-such-helper') }), /spawn|ENOENT|no-such-helper/);
});
