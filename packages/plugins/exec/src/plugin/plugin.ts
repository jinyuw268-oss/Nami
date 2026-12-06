// 内置插件 builtin.exec（02 第 5.1、5.4 节；06 第 1 至 4 节）：担任 sandbox 位置，并在扩展点上交出第一层工具（tool）和本机电脑（computer）。
// 启动时装配：辅助程序启动器（探测一次本机支持什么）、过滤代理和端口池、命令运行的策略来源、文件工作进程的执行器、后台进程、事件写入。
// 要先就绪的位置：journal（写事件、大块内容库）、policy（执行边界、联网判定）。要由装配根（K）给的东西见 ExecPluginOptions。
// 受保护部件：沙箱起不来（找不到辅助程序、探测失败）就让启动失败，不退回不加规则运行（06b 第 10.1 节）。
import { realpath, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { BuiltinPlugin, HelperClient, Journal, PluginContext, SandboxLauncher } from '@product/contracts';
import type { AgentId, EventDraft, PlatformManifest, ProcessId } from '@product/protocol';
import { LocalComputerProvider, LocalFs, type LocalFsDeps } from '../computer.js';
import { buildBaseEnvironment } from '../env.js';
import { FileWorkerExecutor } from '../file-worker/executor.js';
import { denyReadEntries, denyReadEntryFor } from '../locations.js';
import { ProxyNetBroker, identifyByPort } from '../net-broker.js';
import { EgressProxy, ProxyPortPool, ProxyRuns, type HostResolver } from '../proxy/index.js';
import { ProxyPortWatch } from '../proxy/port-release.js';
import { HelperSandboxLauncher } from '../sandbox/helper-launcher.js';
import { SandboxWatch } from '../sandbox/watch.js';
import type { ExecSettings } from '../sandbox/policy.js';
import { SandboxFsWorkerPolicySource, SandboxPolicySource } from '../sandbox/policy-source.js';
import { shellSnapshotLocation } from '../scratch.js';
import { LocalScratchAdmin } from '../scratch-admin.js';
import { captureShellSnapshot, probeLoginEnvironment, type ProbeRunner } from '../shell-environment.js';
import { FsToolProvider } from '../tools.js';
import { ExecEvents } from './events.js';
import { LauncherProbeRunner } from './probe.js';
import { sandboxSlotImpl } from './sandbox-slot.js';

export const EXEC_PLUGIN_ID = 'builtin.exec';
const VERSION = '0.1.0';

export interface ExecPluginOptions {
  /** 平台清单（已校验）。里面的相对路径都以 appRoot 为基准；开发清单可以写绝对路径。 */
  manifest: PlatformManifest;
  /** 应用根目录：打包后是应用包里的资源目录，开发时是工作树根目录。 */
  appRoot: string;
  /** 用户主目录的真实路径。 */
  home: string;
  /** 本机服务自己的环境（命令的环境底子，06 第 3.4 节）；装配根取一份传进来，插件不自己读进程环境。 */
  env: Readonly<Record<string, string | undefined>>;
  /** 这一刻的四个执行设置（exec.denyRead 等）；只对以后启动的运行生效，所以每条命令现取。 */
  settings(): ExecSettings;
  /** 本产品自己监听的端口（本机服务、界面）：设置允许命令监听回环时仍要拒绝这些（06 第 4.3 节）；监听起来以后才知道，所以是函数。 */
  productPorts?(): readonly number[];
  /** 本机服务的进程号；包装进程监视它，它不在了就结束整棵树。默认当前进程。 */
  servicePid?: number;
  /** 系统临时目录；默认取系统给的，然后取真实路径。草稿区、shell 快照放在它下面。 */
  tempRoot?: string;
  /** 以下只给测试和开发入口：换掉辅助程序、文件工作进程的位置、登录 shell 的探测、域名解析、端口池大小。 */
  helperPath?: string;
  worker?: { node: string; script: string };
  probe?: ProbeRunner | 'skip';
  resolve?: HostResolver;
  ports?: { initial?: number; max?: number };
  /** 等“已启动”标记拿进程号的次数；时钟不走的测试里给 1。 */
  markerTries?: number;
  /** 只给测试：给 false 就不起常驻的 sandbox-watch（它读系统日志，起来要几秒）；产品里不传。 */
  watch?: boolean;
  /** 启动后把草稿区管理交出来，停止时交 undefined（06 第 4.2 节 scratch.status、scratch.clear）。 */
  onScratch?(admin: LocalScratchAdmin | undefined): void;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** 清单里的程序位置：相对路径以应用根为基准，绝对路径（开发清单）原样用。 */
function located(appRoot: string, path: string): string {
  return resolve(appRoot, path);
}

/** 文件工作进程的入口脚本放在本机服务入口旁边（打包配置 bundle.json 的 file-worker 输出：service/file-worker.mjs）。 */
function defaultWorker(manifest: PlatformManifest, appRoot: string): { node: string; script: string } {
  return {
    node: located(appRoot, manifest.runtime.node),
    script: join(dirname(located(appRoot, manifest.runtime.service)), 'file-worker.mjs'),
  };
}

/** 01 第 9.1 节第 4 步本领域的那一行：重启时还标着在跑的后台进程，写 computer.process_exited（service_restart）；cause 由内核指向 service.started。 */
export function recoverDrafts(view: unknown): EventDraft[] {
  if (!isRecord(view) || !isRecord(view['processes'])) return [];
  const drafts: EventDraft[] = [];
  for (const [key, entry] of Object.entries(view['processes'])) {
    if (!isRecord(entry) || entry['running'] !== true) continue;
    const agentId = typeof entry['agentId'] === 'string' ? entry['agentId'] : undefined;
    const toolCallId = typeof entry['toolCallId'] === 'string' ? entry['toolCallId'] : undefined;
    const draft: EventDraft<'computer.process_exited'> = {
      type: 'computer.process_exited', provenance: 'observed', actor: { kind: 'system', module: 'exec' },
      scope: agentId === undefined ? {} : { agentId: agentId as AgentId }, ...(toolCallId === undefined ? {} : { corr: toolCallId }),
      data: { processId: key as ProcessId, exitCode: null, signal: null, reason: 'service_restart' },
    };
    drafts.push(draft);
  }
  return drafts;
}

interface Running {
  fs: LocalFs;
  executor: FileWorkerExecutor;
  events: ExecEvents;
  proxy: EgressProxy;
  watch: SandboxWatch;
  stopWatching(): void;
}

type Assembled = { running: Running; launcher: SandboxLauncher; provider: FsToolProvider; computers: LocalComputerProvider; helperPath: string; scratch: LocalScratchAdmin };

async function assemble(ctx: PluginContext, opts: ExecPluginOptions): Promise<Assembled> {
  // 本产品起的程序一律用绝对路径、不经 PATH 找（10 SR-19，ST-1.14）：Node、辅助程序按应用根拼成绝对路径，shell 由清单直接写
  const shell = opts.manifest.shell.program;
  if (!isAbsolute(shell)) throw new Error(`平台清单的 shell.program 要写绝对路径（现在是“${shell}”）：本产品起的程序不经 PATH 找（10 SR-19）`);
  // 常驻的 sandbox-watch（第 2 档）：先起它，探测才知道有没有系统日志这一档；起不来不是错误（只剩第 1、3 档），但辅助程序本身找不到会在后面的探测里报错
  const helperPath = opts.helperPath ?? located(opts.appRoot, opts.manifest.helper.executable);
  const watch = new SandboxWatch({ helperPath, clock: ctx.clock, log: ctx.log });
  if (opts.watch !== false) await watch.start();
  try {
    return await assembleWith(ctx, opts, watch, helperPath);
  } catch (error) {
    await watch.stop();
    throw error;
  }
}

async function assembleWith(ctx: PluginContext, opts: ExecPluginOptions, watch: SandboxWatch, helperPath: string): Promise<Assembled> {
  const { manifest, appRoot } = opts;
  const journal: Journal = ctx.slot('journal');
  const policy = ctx.slot('policy');
  await mkdir(ctx.dataDir, { recursive: true, mode: 0o700 });
  const dataDir = await realpath(ctx.dataDir);
  const tempRoot = await realpath(opts.tempRoot ?? tmpdir());
  const machine = { home: opts.home, dataDir, appRoot };

  const events = new ExecEvents({
    journal, ids: ctx.ids, clock: ctx.clock, log: ctx.log, dataDir, ...(opts.markerTries === undefined ? {} : { markerTries: opts.markerTries }),
    denyReadEntry: (target) => denyReadEntryFor(target, denyReadEntries(opts.settings().denyRead, opts.home)),
  });
  const launcher = new HelperSandboxLauncher({
    helperPath, dataDir, servicePid: opts.servicePid ?? process.pid, clock: ctx.clock,
    watchState: () => (watch.state === 'ready' ? 'ready' : watch.state === 'unavailable' ? 'unavailable' : 'other'),
    reportLeak: (subject, fields) => events.reportLeak(subject, fields),
  });
  const support = await launcher.probe();

  // 过滤代理：命令联网的唯一出口。端口池里的每个端口一个监听，按“连进来的是哪个端口”认出是哪个 Agent、哪次运行
  const runs = new ProxyRuns();
  const holder: { proxy?: EgressProxy } = {};
  const pool = new ProxyPortPool({
    open: () => {
      if (holder.proxy === undefined) return Promise.reject(new Error('过滤代理还没建好'));
      return holder.proxy.listen();
    },
    ...(opts.ports?.initial === undefined ? {} : { initial: opts.ports.initial }),
    ...(opts.ports?.max === undefined ? {} : { max: opts.ports.max }),
  });
  const proxy = new EgressProxy({
    ids: ctx.ids, journal, policy, identify: identifyByPort(pool, runs), log: ctx.log,
    netAllowAll: () => opts.settings().netAllowAll,
    ...(opts.resolve === undefined ? {} : { resolve: opts.resolve }),
  });
  holder.proxy = proxy;
  await pool.open();
  const broker = new ProxyNetBroker(pool, runs, opts.productPorts ?? (() => []));

  const policySource = new SandboxPolicySource({ manifest, machine, tempRoot, settings: opts.settings, support, broker });
  const fsWorkerPolicy = new SandboxFsWorkerPolicySource({ manifest, machine, tempRoot, settings: opts.settings, support });

  // 登录 shell 的环境和 shell 设置快照：取不到都不是错误（06 第 3.4 节）
  const runner = opts.probe === 'skip' ? undefined : opts.probe ?? new LauncherProbeRunner({ launcher, policy: policySource, ids: ctx.ids, clock: ctx.clock, tempRoot });
  const serviceEnv = Object.fromEntries(Object.entries(opts.env).flatMap(([name, value]) => (value === undefined ? [] : [[name, value] as const])));
  const probed = runner === undefined ? undefined : await probeLoginEnvironment(runner, manifest.shell, serviceEnv);
  const baseEnv = buildBaseEnvironment(opts.env, probed, manifest.env.drop);
  const snapshotFile = runner === undefined ? undefined : await captureShellSnapshot(runner, manifest.shell, serviceEnv, shellSnapshotLocation(tempRoot));

  const executor = new FileWorkerExecutor({
    launcher, blobs: journal.blobs, ids: ctx.ids, clock: ctx.clock, tempRoot, policy: fsWorkerPolicy, worker: opts.worker ?? defaultWorker(manifest, appRoot),
  });
  const fsDeps: LocalFsDeps = {
    launcher, blobs: journal.blobs, clock: ctx.clock, ids: ctx.ids, manifest, tempRoot, machine,
    baseEnv: () => baseEnv, snapshotFile: () => snapshotFile, policy: policySource, reporter: events.reporter, files: executor,
    watch, reportLate: (toolCtx, records) => { events.reportLate(toolCtx, records); },
  };
  const fs = new LocalFs(fsDeps);
  const provider = new FsToolProvider({
    boundaryFor: (toolCtx) => Promise.resolve(policy.boundaryFor({ agentId: toolCtx.agentId, rootTaskId: toolCtx.rootTaskId, toolCallId: toolCtx.toolCallId })),
    agentHints: manifest.desktop.agentHints, reportDenials: (toolCtx, records) => events.reportDenials(toolCtx, records), clock: ctx.clock,
  }, fs);

  // 根任务结束收回它名下的代理端口；这个 Agent 离开这个根任务时收回它自己的端口（06 第 4.3 节）。
  // 委派结束同时结束这个 Agent 的后台进程、收掉它的文件工作进程。
  const endedAgent = (agentId: AgentId): void => {
    // 不等：收尾在后台走，失败只记日志（进程自己也会随服务结束）
    void fs.processes.endAll(agentId, 'assignment_ended').then(() => executor.release(agentId)).catch((error: unknown) => {
      ctx.log.error('委派结束时收尾后台进程失败', { agentId, reason: error instanceof Error ? error.message : String(error) });
    });
  };
  const ports = new ProxyPortWatch();
  const stopWatching = journal.subscribe(journal.head(), (event) => {
    const { type, scope } = event;
    const release = ports.note(event);
    if (release.releaseTask !== undefined) pool.releaseTask(release.releaseTask);
    if (release.releaseAgent !== undefined) pool.release(release.releaseAgent.agentId, release.releaseAgent.rootTaskId);
    if ((type === 'assignment.completed' || type === 'assignment.failed' || type === 'assignment.cancelled' || type === 'assignment.interrupted') && scope.agentId !== undefined) {
      endedAgent(scope.agentId);
    }
  });
  return {
    running: { fs, executor, events, proxy, watch, stopWatching },
    launcher,
    provider,
    computers: new LocalComputerProvider({ fs, manifest }),
    helperPath,
    scratch: new LocalScratchAdmin(tempRoot, journal),
  };
}

export function createExecPlugin(opts: ExecPluginOptions): BuiltinPlugin {
  let running: Running | undefined;
  return {
    manifest: {
      manifestVersion: 1, id: EXEC_PLUGIN_ID, version: VERSION, name: '执行环境',
      description: '沙箱启动、文件与命令工具、过滤代理、后台进程；这台电脑',
      engines: { host: '^1.0', protocol: [1] }, requires: ['journal', 'policy'],
      contributes: [
        { kind: 'slot', slot: 'sandbox', version: 1 },
        { kind: 'point', point: 'tool', id: 'fs', version: 1, title: '文件与命令' },
        { kind: 'point', point: 'computer', id: 'local', version: 1, title: '这台电脑' },
      ],
      capabilities: [],
    },
    async start(ctx) {
      const built = await assemble(ctx, opts);
      running = built.running;
      opts.onScratch?.(built.scratch);
      const slotImpl: SandboxLauncher & HelperClient = sandboxSlotImpl(built.launcher, { helperPath: built.helperPath });
      if (!ctx.provide('sandbox', slotImpl)) ctx.log.info('sandbox 位置已有担任者，内置沙箱没被选上');
      ctx.provide('tool', built.provider, 'fs');
      ctx.provide('computer', built.computers, 'local');
    },
    recover(ctx) {
      return Promise.resolve(recoverDrafts(ctx.slot('journal').view()));
    },
    async stop() {
      const live = running;
      running = undefined;
      opts.onScratch?.(undefined);
      if (live === undefined) return;
      live.stopWatching();
      await live.fs.processes.endEverything('service_restart');
      await live.executor.closeAll();
      await live.watch.stop();
      await live.events.idle();
      await live.proxy.close();
    },
  };
}
