// 场景的架子：起一个进程内的本机服务（真的插件，脚本化假模型），数据目录、工作文件夹都在 out/tmp/ 下（CR-15）
// 时间只来自 FakeClock，标识来自 SeededIds，随机数来自 SeededRandom，三者的种子取脚本的 ids.seed（11 第 5.6 节）。
// C 的验收条目用这里的入口：open → 配好模型 → 交代任务 → until(条件) → 看记录和文件 → verify → close。
import fs from 'node:fs';
import path from 'node:path';
import type { BuiltinPlugin, Journal, LaunchRequest, Orchestrator, ToolProvider } from '@product/contracts';
import { createWorldProjection } from '@product/projection';
import type { ActorRef, EventEnvelope, EventType, ModelRef, PayloadOf } from '@product/protocol';
import { startService, type RunningService } from '@product/service';
import { FakeClock, fakeSecret, scriptedConfig, SeededIds, SeededRandom, tempDir, type ModelScript } from '@product/testkit';
import { loadModelScript } from '../model-scripts/load.js';
import { discoverInvariants } from '../replay-check/invariant.js';
import { INVARIANTS } from '../replay-check/invariants.js';
import { runVerify } from '../replay-check/verify.js';
import type { VerifyReport } from '../replay-check/verify-report.js';
import { loadPlatform, scenarioPlugins, type Assembly, type ScenarioDirs } from './assembly.js';
import { startScenarioFileWorker, type ScenarioFileWorker } from './file-worker.js';
import { DEFAULT_LIMITS, driveUntil, fastForward, type DriveLimits } from './drive.js';
import { normalize } from './normalize.js';

export const USER: ActorRef = { kind: 'user' };

export function isEvent<T extends EventType>(e: EventEnvelope, type: T): e is EventEnvelope<T> & { data: PayloadOf<T> } {
  return e.type === type;
}
const SERVICE_VERSION = '0.0.0-scenario';
const INVARIANTS_DIR = path.join('tools', 'dist', 'replay-check', 'src', 'invariants');

export function scenarioDirs(base: string): ScenarioDirs {
  const dirs = { base, workspace: path.join(base, 'ws'), data: path.join(base, 'data'), tmp: path.join(base, 'tmp'), home: path.join(base, 'home'), app: path.join(base, 'app') };
  for (const dir of [dirs.workspace, dirs.data, dirs.tmp, dirs.home, dirs.app]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dirs;
}

/** 确定性的“安全随机数”：只给场景用，主密钥每次一样，记录才能逐字节相同。 */
function seededBytes(seed: number): { bytes(n: number): Uint8Array } {
  const random = new SeededRandom(seed);
  return { bytes: (n) => Uint8Array.from({ length: n }, () => Math.floor(random.next() * 256)) };
}

export interface OpenOptions {
  /** 仓库根。 */
  root: string;
  /** fixtures/scripts/ 下的脚本名，如 '1-notes'。 */
  script: string;
  /** 不给就在 out/tmp/ 下新建；给了就用它（确定性自测两次用同一个位置，记录里的路径才逐字节相同）。 */
  base?: string;
  /** 场景另装的工具（如 testkit 的闸门工具）。 */
  providers?: readonly ToolProvider[];
  /** 场景另装的插件（如 FakeSubAgentProvider；2-provider / 2-16）。 */
  extraPlugins?: readonly BuiltinPlugin[];
  /**
   * 文件写入走执行侧已有的一次性文件工作进程（FileWorkerExecutor），不在本机服务进程里直接写。
   * 1-outside-write-once 用：批准的那一次带 onceWritable，由工作进程在 enforce 沙箱里写出去。
   */
  fileWorker?: boolean;
  /**
   * 接着别的进程留下的数据目录跑（1-restart：子进程被杀后在这里重启）：时钟从 clockStartAt 起，免得比记录里最后一条还早；
   * 种子按已起过 starts 次算，新标识不和那边的撞；脚本先经 adjust（如去掉那边已用掉的轮次）。
   */
  resume?: { clockStartAt: number; starts: number; adjust?: (script: ModelScript) => ModelScript };
  /** 模型接入换成 fixtures/assemblies/fake-model.json 的 test.fake-model，执行记录按装配认成 models。 */
  fakeModel?: boolean;
  /** 图片转换走本机 product-helper（2-22）。不设就按发不了处理。 */
  helperConvert?: boolean;
}

export class Scenario {
  readonly clock: FakeClock;
  readonly dirs: ScenarioDirs;
  readonly script: ModelScript;
  readonly logs: string[] = [];
  /** 这次场景的假密钥：脚本里的 ${FAKE_SECRET} 换成它，verify 时交给 I-17 查明文。 */
  readonly secret: string;
  readonly #root: string;
  #service: RunningService | undefined;
  #assembly: Assembly | undefined;
  #starts = 0;
  readonly #providers: readonly ToolProvider[];
  readonly #extraPlugins: readonly BuiltinPlugin[];
  readonly #fileWorker: boolean;
  readonly #fakeModel: boolean;
  readonly #helperConvert: boolean;
  #worker: ScenarioFileWorker | undefined;

  private constructor(root: string, script: ModelScript, dirs: ScenarioDirs, secret: string, opts: OpenOptions) {
    this.#root = root;
    this.script = opts.resume?.adjust?.(script) ?? script;
    this.dirs = dirs;
    this.secret = secret;
    this.clock = new FakeClock(opts.resume?.clockStartAt ?? script.clock.startAt);
    this.#starts = opts.resume?.starts ?? 0;
    this.#providers = opts.providers ?? [];
    this.#extraPlugins = opts.extraPlugins ?? [];
    this.#fileWorker = opts.fileWorker === true;
    this.#fakeModel = opts.fakeModel === true;
    this.#helperConvert = opts.helperConvert === true;
  }

  static async open(opts: OpenOptions): Promise<Scenario> {
    const dirs = scenarioDirs(opts.base ?? tempDir(`scenario-${opts.script}`));
    const secret = fakeSecret(opts.script);
    const script = loadModelScript(opts.root, opts.script, { WS: dirs.workspace, TMP: dirs.tmp, DATA: dirs.data, APP: dirs.app, FAKE_SECRET: secret });
    const s = new Scenario(opts.root, script, dirs, secret, opts);
    await s.start();
    return s;
  }

  get service(): RunningService {
    if (this.#service === undefined) throw new Error('服务没在跑');
    return this.#service;
  }

  /** 场景只读记录、读大块内容，不写事件。 */
  journal(): Journal {
    return this.service.kernel.journalFor({ plugin: 'test.scenario', version: SERVICE_VERSION });
  }

  orchestrator(): Orchestrator {
    const o = this.service.kernel.slot('orchestrator');
    if (o === undefined) throw new Error('orchestrator 位置没有实现');
    return o;
  }

  /** 这次场景里文件工作进程实际收到的启动请求。没开 fileWorker 时是空的。 */
  fileWorkerLaunches(): readonly LaunchRequest[] {
    return this.#worker?.launches ?? [];
  }

  /** 起服务（首次或重启）。重启换一个种子，免得新标识和重启前的撞上。 */
  async start(): Promise<void> {
    if (this.#service !== undefined) throw new Error('服务已经在跑');
    const seed = this.script.ids.seed + this.#starts * 7919;
    this.#starts += 1;
    let worker: ScenarioFileWorker | undefined;
    try {
      if (this.#fileWorker) worker = await startScenarioFileWorker({ root: this.#root, dirs: this.dirs, clock: this.clock, seed: seed + 2 });
      this.#worker = worker;
      this.#assembly = scenarioPlugins({
        script: this.script, dirs: this.dirs, platform: loadPlatform(this.#root), clock: this.clock,
        policy: () => this.#service?.kernel.slot('policy'), providers: this.#providers,
        extraPlugins: this.#extraPlugins,
        ...(this.#assembly === undefined ? {} : { scripted: this.#assembly.scripted }),
        ...(worker === undefined ? {} : { files: worker.files }),
        ...(this.#fakeModel ? { fakeModel: true } : {}),
        ...(this.#helperConvert ? { helperConvert: true } : {}),
      });
      this.#service = await startService({
        dataDir: this.dirs.data, plugins: this.#assembly.plugins, version: SERVICE_VERSION, mode: 'standalone',
        ...(this.#fakeModel ? { assemblyPath: path.join(this.#root, 'fixtures', 'assemblies', 'fake-model.json') } : {}),
        projectionVersion: createWorldProjection().projectionVersion, clock: this.clock, random: new SeededRandom(seed),
        secureRandom: seededBytes(seed), ids: new SeededIds({ seed, clock: this.clock }),
        logSink: { write: (line) => { this.logs.push(line); } }, onLogError: (error) => { this.logs.push(`日志写不了：${error.message}`); },
      });
    } catch (error) {
      this.#worker = undefined;
      if (worker !== undefined) await worker.close();
      throw error;
    }
  }

  /** 关服务（写 service.stopping）。重启 = stop() 再 start()。 */
  async stop(): Promise<void> {
    const running = this.#service;
    this.#service = undefined;
    const worker = this.#worker;
    this.#worker = undefined;
    try {
      if (running !== undefined) await running.stop('user');
      const failures = this.#assembly?.writeFailures ?? [];
      if (failures.length > 0) throw new Error(`执行记录写失败：${failures.map((e) => e.message).join('；')}`);
    } finally {
      if (worker !== undefined) await worker.close();
    }
  }

  /** 存脚本化假模型的配置并设成默认模型；modelId 不给取脚本里第一个。 */
  async useScriptedModel(modelId?: string): Promise<ModelRef> {
    const models = this.service.kernel.slot('models');
    if (models === undefined) throw new Error('models 位置没有实现');
    const saved = await models.saveProvider(scriptedConfig(this.script), USER);
    if (!saved.ok) throw new Error(`假模型配置存不进去：${saved.errors.map((e) => e.message).join('；')}`);
    const ref: ModelRef = { providerId: 'scripted', modelId: modelId ?? Object.keys(this.script.models)[0] ?? '' };
    await models.setDefaultModel(ref, USER);
    return ref;
  }

  /** 脚本里 expect 没对上的地方（ScriptedModel 记下的）。 */
  scriptedViolations(): readonly string[] {
    return this.#assembly?.scripted.model().violations ?? [];
  }

  async events(): Promise<EventEnvelope[]> {
    const out: EventEnvelope[] = [];
    for await (const e of this.journal().read({})) out.push(e);
    return out;
  }

  /** 推虚拟时间直到条件成立（每步先等真实 I/O 做完，见 drive.ts）。 */
  async until(done: (events: readonly EventEnvelope[]) => boolean, limits: DriveLimits = DEFAULT_LIMITS): Promise<EventEnvelope[]> {
    const journal = this.journal();
    let seen: EventEnvelope[] = [];
    await driveUntil(this.clock, async () => { seen = await this.events(); return done(seen); }, () => journal.head(), limits);
    return seen;
  }

  /** 快进 ms 毫秒的虚拟时间（“等了一小时还在等”这类）：一步拨到下一个到期的等待，见 drive.ts。 */
  async fastForward(ms: number, limits: DriveLimits = DEFAULT_LIMITS): Promise<EventEnvelope[]> {
    const journal = this.journal();
    await fastForward(this.clock, ms, () => journal.head(), limits);
    return this.events();
  }

  /**
   * 关服务后对数据目录跑 replay-check verify（全部不变量，final 模式；起检阶段晚于 stage 的记 not_due）。
   * I-17 查 this.secret 加 secrets 里另给的假密钥（都是 fakeSecret() 生成的），文件放在数据目录外。
   */
  async verify(opts: { stage?: number; secrets?: readonly string[] } = {}): Promise<VerifyReport> {
    if (this.#service !== undefined) throw new Error('先 stop() 再 verify：final 模式要读完整的数据目录');
    const checks = await discoverInvariants(path.join(this.#root, INVARIANTS_DIR));
    const secrets = path.join(this.dirs.base, 'fake-secrets.txt');
    fs.writeFileSync(secrets, [this.secret, ...(opts.secrets ?? [])].map((s) => `${s}\n`).join(''), { mode: 0o600 });
    return runVerify({
      source: { kind: 'data_dir', path: this.dirs.data }, mode: 'final', selection: INVARIANTS.map((i) => i.id), stage: opts.stage ?? 1, secrets,
    }, checks);
  }

  /** 规范化后的记录（11 第 5.6 节），黄金文件存的就是它。 */
  async normalized(): Promise<string[]> {
    const journal = this.journal();
    const blobText = async (ref: Parameters<typeof journal.blobs.open>[0]): Promise<string | undefined> => {
      if (!/^(text\/|application\/json)/.test(ref.mime)) return undefined;
      const opened = await journal.blobs.open(ref);
      if ('purged' in opened) return undefined;
      const parts: Uint8Array[] = [];
      for await (const part of opened) parts.push(part);
      return Buffer.concat(parts).toString('utf8');
    };
    return normalize({ events: await this.events(), dirs: { WS: this.dirs.workspace, TMP: this.dirs.tmp, DATA: this.dirs.data }, blobText });
  }

  /** 关服务、删临时目录。 */
  async close(): Promise<void> {
    await this.stop();
    fs.rmSync(this.dirs.base, { recursive: true, force: true });
  }
}
