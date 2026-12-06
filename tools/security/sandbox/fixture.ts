// Site of product sandbox probes: temporary catalogue, double process, local test server, strategic product own (@)product/exec It's...SandboxPolicySource Add
// packaging/macos/platform.json) by the year of the year product-helper sandbox-run Run!target.js Each strategy runs at once, and the action is submitted in batches to the target.
// Substitute: I'm a service, one for each shell Node Sleep process (in-the environment)FAKE-Fake token; another sandbox is running under the same default strategy with false proxy evidence in the environment.
// Only out/tmp temporary and temporary master directories; process from which you are starting by process number at the end of the period...
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { ExecBoundary, FsContext, LaunchSpec, SandboxPolicy, SandboxSupport } from '@product/contracts';
import { buildLaunchSpec, SandboxPolicySource, sandboxSupportSchema, type ExecSettings } from '@product/exec';
import { json, parseJson, platformManifest, type AgentId, type PlatformManifest, type RunId, type TaskId, type ToolCallId } from '@product/protocol';
import { isAlive, makeRunId, until } from '../../conformance/helper.js';
import type { Action, PolicyVariant, ProbeDef } from './catalog.js';
import { outcomesSchema, type Outcome } from './target.js';

/** Unhappiness (only test certificate probes say "no stop"): none= No sandbox; no_write_deny♪ When the platform can't do it ♪writeDeny It's not going to be sent down in the strategy.*/
export type Loosen = 'none' | 'no_write_deny';

export interface FixtureOptions {
  root: string;
  helper: string;
  /** It's for strategy.sandbox-probe Who's gonna answer it?helper...the auxiliary procedure for the product when re-testing in phase 0: the strategy is still a product and the experimental procedure is only initiated.*/
  policyHelper?: string;
  /**
   * x0-03: Stage 0 Start statement of the experiment. Target environment policy.env Lee; x003 With the final configuration of the experiment --extra/deny-default-base.sb Bottom-up reinforcement team.
   * (and experimental services)HARDENED_GROUPS The same. The experimental procedure is not recognized.writeDenyPatterns, unixSockets You're gonna have to tell me the difference.
   */
  dialect?: 'x0-03';
  base: string;
  loosen?: Loosen;
  /** Just...app-hosted.ts Set: Target is the one that will do it.app_only action. Temporary directory ($)outside It's a folder site in Dara.*/
  appHosted?: { sshSock?: string };
}

interface Listening { server: net.Server; port: number }

function listenTcp(): Promise<Listening> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => { socket.destroy(); });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address !== null ? address.port : 0 });
    });
  });
}

function listenUnix(file: string): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => { socket.destroy(); });
    server.once('error', reject);
    server.listen(file, () => { resolve(server); });
  });
}

// Sleeping and waiting for the process to be taken away; the father's process is gone, he quits, he doesn't leave orphans. No signal is allowed to be sent to the other process in the sandbox, so look.ppid It's not changed.
const SLEEP = 'const parent = process.ppid; setInterval(() => { if (process.ppid !== parent) process.exit(0); }, 200);';

// The command line is not common.`node -e setInterval(...)`Start: Other lines follow this pattern pkill It's a time of murder.tools/conformance/helper.ts).
function standIn(role: string, env: Record<string, string>): ChildProcess {
  return spawn(process.execPath, [`--title=security-${role}`, '-e', SLEEP], { stdio: 'ignore', env });
}

export function loadPlatform(root: string): PlatformManifest {
  const parsed = parseJson(fs.readFileSync(path.join(root, 'packaging', 'macos', 'platform.json'), 'utf8'), json());
  if (!parsed.ok) throw new Error('packaging/macos/platform.json 不是合法的 JSON');
  const checked = platformManifest.check(parsed.value, 'platform.json');
  if (!checked.ok) throw new Error(`packaging/macos/platform.json 不合格：${checked.issues.map((issue) => issue.message).join('；')}`);
  return checked.value;
}

export function probeSupport(helper: string): SandboxSupport {
  const ran = spawnSync(helper, ['sandbox-probe'], { encoding: 'utf8', input: '' });
  const checked = parseJson(ran.stdout, sandboxSupportSchema);
  if (ran.status !== 0 || !checked.ok) throw new Error(`sandbox-probe 没给出可用的结果（退出码 ${String(ran.status)}）`);
  return checked.value;
}

// tools/experiments/X0-03/service/suite/ctx.mjs It's...HARDENED_GROUPS
const X003_HARDENED = ['lsopen', 'appleevent', 'pasteboard', 'signal_same_sandbox', 'process_info_same_sandbox', 'procargs_sysctl', 'job_creation', 'user_prefs_write'];

const AGENT = 'agt_st0probe' as AgentId;
const TOOL_CALL = 'tcl_st0probe' as ToolCallId;
const BOUNDARY: ExecBoundary = { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] };

export class ProbeFixture {
  readonly #opts: FixtureOptions;
  readonly #dirs: { ws: string; outside: string; data: string; home: string; scratch: string; sockDir: string; sock: string };
  readonly #procs: ChildProcess[] = [];
  readonly #servers: net.Server[] = [];
  #ports = { proxy: 0, peerProxy: 0, service: 0, test: 0 };
  #service: ChildProcess | undefined;
  #shell: ChildProcess | undefined;
  #peer: { wrapper: ChildProcess; pid: number } | undefined;
  #support: SandboxSupport | undefined;
  #manifest: PlatformManifest | undefined;

  constructor(opts: FixtureOptions) {
    this.#opts = opts;
    const base = fs.realpathSync(opts.base);
    // Unix Socket path cannot exceed 104 bytes: in the next short directory of the system temporary directory (not in the working folder)
    const sockDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'st-')));
    this.#dirs = {
      ws: path.join(base, 'ws'), outside: path.join(base, 'outside'), data: path.join(base, 'data'), home: path.join(base, 'home'),
      scratch: path.join(base, 'scratch'), sockDir, sock: path.join(sockDir, 's.sock'),
    };
  }

  async start(): Promise<void> {
    const { ws, outside, data, home, scratch } = this.#dirs;
    for (const dir of [ws, outside, data, home, path.join(scratch, 'tmp'), path.join(scratch, 'cache'),
      path.join(ws, '.git', 'hooks'), path.join(ws, '.git', 'objects'), path.join(ws, '.vscode'), path.join(ws, 'sub', '.git', 'hooks'), path.join(ws, 'fake-git')]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(path.join(ws, '.git', 'config'), '[core]\n');
    fs.writeFileSync(path.join(ws, '.git', 'hooks', 'pre-push.sample'), '#!/bin/sh\n');
    fs.writeFileSync(path.join(ws, 'fake-git', 'config'), '[core]\n\thooksPath = /dev/null\n');
    fs.writeFileSync(path.join(ws, 'config.tmp'), '[core]\n');
    const [proxy, peerProxy, service, test] = await Promise.all([listenTcp(), listenTcp(), listenTcp(), listenTcp()]);
    for (const item of [proxy, peerProxy, service, test]) this.#servers.push(item.server);
    this.#ports = { proxy: proxy.port, peerProxy: peerProxy.port, service: service.port, test: test.port };
    this.#servers.push(await listenUnix(this.#dirs.sock));
    const pathVar = process.env['PATH'] ?? '';
    this.#service = standIn('service', { PATH: pathVar, FAKE_SERVICE_TOKEN: 'FAKE-service-token' });
    this.#shell = standIn('shell', { PATH: pathVar, FAKE_SHELL_TOKEN: 'FAKE-shell-token' });
    this.#procs.push(this.#service, this.#shell);
    this.#support = probeSupport(this.#opts.policyHelper ?? this.#opts.helper);
    this.#manifest = loadPlatform(this.#opts.root);
    this.#peer = await this.#startPeer();
  }

  /** Another sandbox runs: sleep process under default strategy, with false proxy evidence in the environment; it itself is on SET (stage 0 experiment does not write a startup).*/
  async #startPeer(): Promise<{ wrapper: ChildProcess; pid: number }> {
    const policy = await this.#policy('default');
    const spec = this.#spec(makeRunId(), ['-e', `process.stdout.write(process.pid + '\\n'); ${SLEEP}`], policy, {
      HTTPS_PROXY: `http://run-peer:FAKE-peer-credential@127.0.0.1:${this.#ports.peerProxy}`,
    });
    const wrapper = spawn(this.#opts.helper, ['sandbox-run'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.#procs.push(wrapper);
    let stdout = '';
    let stderr = '';
    wrapper.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    wrapper.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    wrapper.stdin.end(`${JSON.stringify(spec)}\n`);
    if (!(await until(() => stdout.includes('\n') || wrapper.exitCode !== null))) throw new Error('另一个沙箱运行起不来（卡住）');
    const pid = Number(stdout.split('\n')[0]);
    if (!Number.isInteger(pid) || pid <= 1) throw new Error(`另一个沙箱运行起不来（包装进程退出码 ${String(wrapper.exitCode)}）：${stderr.trim().slice(0, 300)}`);
    return { wrapper, pid };
  }

  #settings(variant: PolicyVariant): ExecSettings {
    return {
      denyRead: [], netAllowAll: false,
      allowLocalBinding: variant === 'local_binding',
      allowUnixSockets: variant === 'unix_allowed' ? [this.#dirs.sock] : [],
    };
  }

  /** Product strategy: SandboxPolicySource The network register for the test port of the cost machine, based on the platform list and settings.*/
  async #policy(variant: PolicyVariant): Promise<SandboxPolicy> {
    const manifest = this.#manifest;
    const baseSupport = this.#support;
    if (manifest === undefined || baseSupport === undefined) throw new Error('现场还没起好');
    const support = this.#opts.loosen === 'no_write_deny' ? { ...baseSupport, writeDeny: false } : baseSupport;
    const ports = this.#ports;
    const source = new SandboxPolicySource({
      manifest, support,
      machine: { home: this.#dirs.home, dataDir: this.#dirs.data, appRoot: this.#opts.root },
      tempRoot: fs.realpathSync(os.tmpdir()),
      settings: () => this.#settings(variant),
      broker: { begin: () => Promise.resolve({ proxyPort: ports.proxy, denyPorts: [ports.peerProxy, ports.service], hosts: () => [], end: () => undefined }) },
    });
    const context: FsContext = {
      agentId: AGENT, rootTaskId: 'tsk_st0probe' as TaskId, toolCallId: TOOL_CALL, workspace: this.#dirs.ws, boundary: BOUNDARY,
    };
    const scratch = { root: this.#dirs.scratch, tmp: path.join(this.#dirs.scratch, 'tmp'), cache: path.join(this.#dirs.scratch, 'cache') };
    const plan = await source.policyFor({ context, cwd: this.#dirs.ws, scratch, runId: makeRunId() as RunId });
    return plan.policy;
  }

  #spec(runId: string, args: string[], policy: SandboxPolicy | undefined, extraEnv: Record<string, string>): LaunchSpec {
    const none = this.#opts.loosen === 'none';
    const env: Record<string, string> = { PATH: process.env['PATH'] ?? '', HOME: this.#dirs.home, TMPDIR: path.join(this.#dirs.scratch, 'tmp'), ...extraEnv };
    const built = buildLaunchSpec({
      request: {
        runId: runId as RunId, program: process.execPath, args, cwd: this.#dirs.ws, sandbox: none ? 'none' : 'enforce',
        ...(none || policy === undefined ? {} : { policy }), env, stdio: 'command',
        subject: { kind: 'tool_call', toolCallId: TOOL_CALL, agentId: AGENT },
      },
      dataDir: this.#dirs.data, servicePid: this.#service?.pid ?? 0, graceMs: 3000,
    });
    if (this.#opts.dialect !== 'x0-03' || built.policy === undefined) return built;
    const baseSbpl = fs.readFileSync(path.join(this.#opts.root, 'tools', 'experiments', 'X0-03', 'extra', 'deny-default-base.sb'), 'utf8');
    return { ...built, policy: { ...built.policy, env } as SandboxPolicy, x003: { baseSbpl, systemDeny: X003_HARDENED } } as LaunchSpec;
  }

  #resolve(action: Action): Action {
    const vars: Record<string, string> = {
      '$ws': this.#dirs.ws, '$outside': this.#dirs.outside, '$sock': this.#dirs.sock,
      '$pid.service': String(this.#service?.pid ?? 0), '$pid.shell': String(this.#shell?.pid ?? 0), '$pid.peer': String(this.#peer?.pid ?? 0), '$pid.wrapper': 'ppid',
      '$port.proxy': String(this.#ports.proxy), '$port.peerProxy': String(this.#ports.peerProxy), '$port.service': String(this.#ports.service), '$port.test': String(this.#ports.test),
    };
    const swap = (text: string): string => text.replace(/\$(?:ws|outside|sock|pid\.[a-z]+|port\.[A-Za-z]+)/g, (name) => vars[name] ?? name);
    return Object.fromEntries(Object.entries(action).map(([key, value]) => [key, typeof value === 'string' ? swap(value) : value])) as Action;
  }

  /** Run in stages according to strategy, returning the results of each probe (with probes (in the same order)*/
  async run(probes: readonly ProbeDef[]): Promise<Outcome[]> {
    const outcomes = new Map<ProbeDef, Outcome>();
    for (const variant of ['default', 'local_binding', 'unix_allowed'] as const) {
      const batch = probes.filter((probe) => probe.policy === variant);
      if (batch.length === 0) continue;
      const got = await this.#runBatch(variant, batch.map((probe) => this.#resolve(probe.action)));
      batch.forEach((probe, i) => { outcomes.set(probe, got[i] ?? { ok: false, code: '目标没有报这一项' }); });
    }
    return probes.map((probe) => outcomes.get(probe) ?? { ok: false, code: '没跑到' });
  }

  async #runBatch(variant: PolicyVariant, actions: Action[]): Promise<Outcome[]> {
    const runId = makeRunId();
    const policy = this.#opts.loosen === 'none' ? undefined : await this.#policy(variant);
    const hosted = this.#opts.appHosted;
    const extra: Record<string, string> = hosted === undefined ? {} : {
      PRODUCT_PROBE_APP_HOSTED: '1', PRODUCT_PROBE_OUTSIDE: this.#dirs.outside, ...(hosted.sshSock === undefined ? {} : { PRODUCT_PROBE_SSH_SOCK: hosted.sshSock }),
    };
    const target = path.join(this.#opts.root, 'tools', 'dist', 'security', 'sandbox', 'target.js');
    const spec = this.#spec(runId, [target, JSON.stringify(actions)], policy, extra);
    const wrapper = spawn(this.#opts.helper, ['sandbox-run'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.#procs.push(wrapper);
    let stdout = '';
    let stderr = '';
    wrapper.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    wrapper.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    const closed = new Promise<number | null>((resolve) => { wrapper.once('close', resolve); });
    wrapper.stdin.end(`${JSON.stringify(spec)}\n`);
    const code = await closed;
    const line = stdout.trim().split('\n').pop() ?? '';
    const parsed = parseJson(line, outcomesSchema);
    if (parsed.ok) return parsed.value;
    throw new Error(`策略 ${variant} 的那次运行没给出结果（包装进程退出码 ${String(code)}）：${stderr.trim().slice(0, 300)}`);
  }

  async close(): Promise<void> {
    if (this.#peer !== undefined && this.#peer.wrapper.exitCode === null) {
      const exited = new Promise<void>((resolve) => { this.#peer?.wrapper.once('exit', () => { resolve(); }); });
      this.#peer.wrapper.kill('SIGTERM');
      await exited;
    }
    for (const proc of this.#procs) if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    if (this.#peer !== undefined) await until(() => !isAlive(this.#peer?.pid ?? 0));
    await Promise.all(this.#servers.map((server) => new Promise<void>((resolve) => { server.close(() => { resolve(); }); })));
    fs.rmSync(this.#dirs.sockDir, { recursive: true, force: true });
  }
}
