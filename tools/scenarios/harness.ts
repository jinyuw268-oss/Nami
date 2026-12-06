// The frame of the scene: the local service (real plugin, script-based sham model) in a process, the data catalogue, the work folders are all available out/tmp/Down (%1)CR-15)
// Time only comes from FakeClock, the ID is from SeededIds, random number from SeededRandom The three of them took the script.ids.seed (11 Section 5.6)
// C The receiving and inspection entry is used here at the entry: open♪ Get the model ♪ ♪ Get the task ♪until♪ See the records and the files ♪verify → close.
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

/** Certain "safe random numbers": only for scenes, with the same primary key, can the records be identical by by bytes.*/
function seededBytes(seed: number): { bytes(n: number): Uint8Array } {
  const random = new SeededRandom(seed);
  return { bytes: (n) => Uint8Array.from({ length: n }, () => Math.floor(random.next() * 256)) };
}

export interface OpenOptions {
  /** Base of the warehouse.*/
  root: string;
  /** fixtures/scripts/Script name below, e.g. '1-notes'. */
  script: string;
  /** It's right there.out/tmp/Newer; gave it (same position twice for certainty, the path in the record is the same bytes).*/
  base?: string;
  /** Tools for the scenes to be installed (e.g., testkit The tools for the gates.*/
  providers?: readonly ToolProvider[];
  /** Plugin to be installed on the scene (e.g.FakeSubAgentProvider;2-provider / 2-16). */
  extraPlugins?: readonly BuiltinPlugin[];
  /**
   * Document is written to the one-time document work process already in place on the side of the implementation (FileWorkerExecutor Not in this machine service process.
   * 1-outside-write-once Use: The one time I approved onceWritable, by the process enforce Write it in the sandbox.
   */
  fileWorker?: boolean;
  /**
   * Then another process left the directory running (1-restart: Restart here after the subprocess is killed: clock from clockStartAt- Raise before the last one in the record;
   * Thrust has been lifted starts Second count, no new markings against the other side; script first.adjust"If you remove the wheel that's been used over there."
   */
  resume?: { clockStartAt: number; starts: number; adjust?: (script: ModelScript) => ModelScript };
  /** Model access for fixtures/assemblies/fake-model.json It's...test.fake-model, the execution record is recognized as a suit models. */
  fakeModel?: boolean;
  /** Image Converter product-helper (2-22). No, no, no, no.*/
  helperConvert?: boolean;
}

export class Scenario {
  readonly clock: FakeClock;
  readonly dirs: ScenarioDirs;
  readonly script: ModelScript;
  readonly logs: string[] = [];
  /** Fake key for this scene: ${ in script FAKE_SECRET♪ In exchange for it, verify I'll give it to you.I-17 Find out what's going on.*/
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

  /** The scenes are only for the record, for the big pieces, not for the events.*/
  journal(): Journal {
    return this.service.kernel.journalFor({ plugin: 'test.scenario', version: SERVICE_VERSION });
  }

  orchestrator(): Orchestrator {
    const o = this.service.kernel.slot('orchestrator');
    if (o === undefined) throw new Error('orchestrator 位置没有实现');
    return o;
  }

  /** The file process actually received a request for a start-up on this scene.fileWorker Time is empty.*/
  fileWorkerLaunches(): readonly LaunchRequest[] {
    return this.#worker?.launches ?? [];
  }

  /** Start service (first or re-start). Restart to replace a seed before a new mark and a collision before the re-launch.*/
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

  /** Off-service (writing)service.stopping). Relaunch =stop () Again start (). */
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

  /** (a) The configuration of the script-based false model and its setting into a default model; modelId No first in the script.*/
  async useScriptedModel(modelId?: string): Promise<ModelRef> {
    const models = this.service.kernel.slot('models');
    if (models === undefined) throw new Error('models 位置没有实现');
    const saved = await models.saveProvider(scriptedConfig(this.script), USER);
    if (!saved.ok) throw new Error(`假模型配置存不进去：${saved.errors.map((e) => e.message).join('；')}`);
    const ref: ModelRef = { providerId: 'scripted', modelId: modelId ?? Object.keys(this.script.models)[0] ?? '' };
    await models.setDefaultModel(ref, USER);
    return ref;
  }

  /** In the script.expect No match for the top.ScriptedModel I'll take it from here.*/
  scriptedViolations(): readonly string[] {
    return this.#assembly?.scripted.model().violations ?? [];
  }

  async events(): Promise<EventEnvelope[]> {
    const out: EventEnvelope[] = [];
    for await (const e of this.journal().read({})) out.push(e);
    return out;
  }

  /** Pushing virtual time until conditions are established (first step for real)I/O I'll see you later.drive.ts). */
  async until(done: (events: readonly EventEnvelope[]) => boolean, limits: DriveLimits = DEFAULT_LIMITS): Promise<EventEnvelope[]> {
    const journal = this.journal();
    let seen: EventEnvelope[] = [];
    await driveUntil(this.clock, async () => { seen = await this.events(); return done(seen); }, () => journal.head(), limits);
    return seen;
  }

  /** Come on.ms millisecond virtual time ( "waiting an hour" etc.): one step to the next waiting period. See drive.ts. */
  async fastForward(ms: number, limits: DriveLimits = DEFAULT_LIMITS): Promise<EventEnvelope[]> {
    const journal = this.journal();
    await fastForward(this.clock, ms, () => journal.head(), limits);
    return this.events();
  }

  /**
   * Run to the data directory after closing service replay-check verify (All of them, no variables, final mode;delaying after stage The note.not_due).
   * I-17 Cha.this.secret Add secrets A fake key is given in the box.fakeSecret () Generated), file is placed outside the data directory.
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

  /** The standardized record (11, section 5.6) is the gold file.*/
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

  /** Off the service, off the temporary directory.*/
  async close(): Promise<void> {
    await this.stop();
    fs.rmSync(this.dirs.base, { recursive: true, force: true });
  }
}
