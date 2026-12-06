// Inline Plugins builtin.exec (02 Section 5.1, 5.4; 06 Sections 1 to 4): sandbox Position and hand over the first layer tool on the extension point (tool) and HAB computer ()computer).
// Start-up time assembly: helper starter (detect what the machine supports), filtering agents and port pools, strategic source for command running, file work process implementer, back-office process, event writing.
// You have to get ready first: journal (writing events, large content library), policy (Enforce boundary, network determination)...and must be based on assembly roots.K I'll see you at the table.ExecPluginOptions.
// Protected parts: failure to lift sandboxes (no supporting program, no detection failed) allows start-up failure and no back-up of unruled operation (no back-up of the system)06b Section 10.1.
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
  /** Platform list (verified). Relative path in all of them.appRoot Benchmarks; development of inventories can write absolute paths.*/
  manifest: PlatformManifest;
  /** Application root directory: a resource directory in the application package after packing, and a work tree root directory when developed.*/
  appRoot: string;
  /** The true path to the user home directory.*/
  home: string;
  /** This machine serves its own environment (the environmental base of the order, 06 Section 3.4); the assembly root is sent in, and the plugin does not read the process environment itself.*/
  env: Readonly<Record<string, string | undefined>>;
  /** Four execution settings for this moment (in thousands of US dollars)exec.denyRead etc.); only effective for operations that are subsequently started, so each command is now available.*/
  settings(): ExecSettings;
  /** Ports of this product listening to itself (in-house service, interface): These are still rejected when setting up a command loop (06 Section 4.3); the monitor will not know until it sounds, so it is a function.*/
  productPorts?(): readonly number[];
  /** The process number of the machine service; the packaging process monitors it, and it ends the whole tree without it. Default the current process.*/
  servicePid?: number;
  /** System temporary directory; default access system, then real path... Draft area, shell Put the picture under it.*/
  tempRoot?: string;
  /** The following is for testing and development only: changing the support program, location of the file work process, login shell The detection, the interpretation of domain names, the size of the port pool.*/
  helperPath?: string;
  worker?: { node: string; script: string };
  probe?: ProbeRunner | 'skip';
  resolve?: HostResolver;
  ports?: { initial?: number; max?: number };
  /** Wait until "started" marks the number of times the process number is taken; in the test of the clock is not gone, 1.*/
  markerTries?: number;
  /** For testing only: Here false I can't afford to stay here.sandbox-watch It's a few seconds to read the system log; it's not in the product.*/
  watch?: boolean;
  /** Hand over the draft area management after startup and stop it.undefined (06 Section 4.2 scratch.status, scratch.clear). */
  onScratch?(admin: LocalScratchAdmin | undefined): void;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** Program location in the List: Relative path is based on the application root and absolute path (development of the List) is used as it is.*/
function located(appRoot: string, path: string): string {
  return resolve(appRoot, path);
}

/** Enter the entry script for the file work process next to the server service entrance (packaged configuration)bundle.json It's...file-worker Output: service/file-worker.mjs). */
function defaultWorker(manifest: PlatformManifest, appRoot: string): { node: string; script: string } {
  return {
    node: located(appRoot, manifest.runtime.node),
    script: join(dirname(located(appRoot, manifest.runtime.service)), 'file-worker.mjs'),
  };
}

/** Section 9.1. 4 Line in the step field: When restarting, it also marks the running backstage process, writing computer.process_exited (service_restart); cause Pointed from kernel service.started. */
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
  // The procedure started with this product is always absolute and without PATH Search (10)SR-19, ST-1.14): Node, the secondary program is encoded as an absolute path by the application root.shell Written directly from the list
  const shell = opts.manifest.shell.program;
  if (!isAbsolute(shell)) throw new Error(`平台清单的 shell.program 要写绝对路径（现在是“${shell}”）：本产品起的程序不经 PATH 找（10 SR-19）`);
  // Permanent sandbox-watch (Stage 2: First, detection begins to know if there is a system log; not wrong at first (six 1, 3 only), but the auxiliary program itself cannot be reported in the back.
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

  // Filter agent: Command the only exit to the network. A listening at each port in the port pool, press "Who's the port that's coming in?" to identify the one.Agent Which one is it?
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

  // Login shell Environment and shell Setup snapshot: Failure to access is not an error (06 Section 3.4)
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

  // Repossess the proxy port under its name after the root mission; this Agent Take back its own port when you leave this mission (06 Section 4.3).
  // The assignment is over and this is over.Agent The back-stage process, the process of taking away its documentation.
  const endedAgent = (agentId: AgentId): void => {
    // Different: finish in the back and fail only by logging (process itself ends with service).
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
