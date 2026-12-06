// 产品沙箱探针的现场：临时目录、替身进程、本机测试服务器，策略用产品自己的（@product/exec 的 SandboxPolicySource 加
// packaging/macos/platform.json），经 product-helper sandbox-run 跑 target.js。每种策略一次运行，动作成批交给目标。
// 替身：本机服务、外壳各一个 Node 睡眠进程（环境里带 FAKE- 假令牌）；另一个沙箱运行是同一份默认策略下的睡眠进程，环境里带假的代理凭据。
// 只用 out/tmp 下的临时目录和临时主目录；结束时按进程号收掉自己起的进程。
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

/** 故意放宽（只给测试证明探针报得出“没拦住”）：none = 不进沙箱；no_write_deny = 当平台做不到 writeDeny，策略里不下发它。 */
export type Loosen = 'none' | 'no_write_deny';

export interface FixtureOptions {
  root: string;
  helper: string;
  /** 算策略用的 sandbox-probe 由谁答；不给就是 helper。在阶段 0 的实验程序上复测时给产品的辅助程序：策略仍是产品的，实验程序只负责启动。 */
  policyHelper?: string;
  /**
   * x0-03：阶段 0 实验的启动说明。目标的环境放在 policy.env 里；x003 带实验最后的配置——extra/deny-default-base.sb 打底加加固组
   * （与实验服务的 HARDENED_GROUPS 相同）。实验程序不认 writeDenyPatterns、unixSockets，照样下发，差别如实报出来。
   */
  dialect?: 'x0-03';
  base: string;
  loosen?: Loosen;
  /** 只有 app-hosted.ts 设：目标才肯做 app_only 的动作。临时目录（$outside）是访达那条建文件夹的地方。 */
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

// 睡着等被收掉；父进程没了（包装进程或本进程意外死掉）就自己退出，不留孤儿。沙箱里不许给别的进程发信号，所以看 ppid 变没变。
const SLEEP = 'const parent = process.ppid; setInterval(() => { if (process.ppid !== parent) process.exit(0); }, 200);';

// 命令行不用常见的 `node -e setInterval(...)` 开头：别的线按这种模式 pkill 时会误杀（见 tools/conformance/helper.ts）。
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

// tools/experiments/X0-03/service/suite/ctx.mjs 的 HARDENED_GROUPS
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
    // Unix 套接字的路径不能超过 104 字节：放在系统临时目录下一个短目录里（不在工作文件夹里）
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

  /** 另一个沙箱运行：默认策略下的睡眠进程，环境里带假的代理凭据；它自己在标准输出报进程号（阶段 0 的实验程序不写已启动标记）。 */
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

  /** 产品的策略：SandboxPolicySource 按平台清单和设置算，联网登记换成本机的测试端口。 */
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

  /** 按策略分批跑，返回每条探针的结果（与 probes 同序）。 */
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
