// Scenario assembly: real execution records, key libraries, model access (script-based fake models), determination, loop, first tier documentation tools, collaborative programming, running within process.
// Temporary (run the scene first): Production list productPlugins For now, there's only one.journal, secrets- The verdict.base, the file tool ToolDeps I don't have any assembly yet.
// K After the assembly, the place is changed to productPlugins"Script-based fake model."policy, exec The dress is deleted.
// File tool is defaulted to do directly within this machine service process (in the case of the file server)LocalFs I'm not giving it to you.files). Caller In files, the file is handled by the implementer
// (1-outside-write-once Pass FileWorkerExecutor The order is to leave the double starter and not enter the real sandbox.
import fs from 'node:fs';
import path from 'node:path';
import type { BuiltinPlugin, PolicyEngine, PolicyView, ToolProvider } from '@product/contracts';
import { FsToolProvider, LocalFs, type FileExecutor } from '@product/exec';
import { createJournalPlugin } from '@product/journal';
import { createModelsPlugin, modelWiresPlugin, type ImageConverter } from '@product/models';
import { createOrchestratorPlugin } from '@product/orchestrator';
import { createPolicyPlugin } from '@product/policy';
import { json, parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import { createRuntimePlugin } from '@product/runtime';
import { secretsPlugin } from '@product/secrets';
import { FAKE_MODEL_PLUGIN, FakeSandboxLauncher, MemoryBlobs, fakeModelPlugin, scriptedModelPlugin, SeededIds, type FakeClock, type ModelScript } from '@product/testkit';
import { helperImageConverter } from './helper-convert.js';

export interface ScenarioDirs { base: string; workspace: string; data: string; tmp: string; home: string; app: string }

export function loadPlatform(root: string): PlatformManifest {
  const parsed = parseJson(fs.readFileSync(path.join(root, 'packaging', 'macos', 'platform.json'), 'utf8'), json());
  if (!parsed.ok) throw new Error('packaging/macos/platform.json 不是合法的 JSON');
  const checked = platformManifest.check(parsed.value, 'platform.json');
  if (!checked.ok) throw new Error(`packaging/macos/platform.json 不合格：${checked.issues.map((i) => i.message).join('；')}`);
  return checked.value;
}

function policyBase(dirs: ScenarioDirs, platform: PlatformManifest): () => Omit<PolicyView, 'mode' | 'ceiling' | 'grants' | 'onceApprovals' | 'settings'> {
  return () => ({
    workspace: dirs.workspace, scratch: path.join(dirs.tmp, 'scratch'), platform: platform.policy,
    machine: { home: dirs.home, dataDir: dirs.data, appRoot: dirs.app, systemWriteProtected: [], tempWritable: [dirs.tmp], selfAppIds: [] },
    netAllowAll: false, productEndpoints: [],
  });
}

/** Only in protected positions. No.provide: The scene doesn't run the sandbox, nor the listening port.
 * Version 0.0: kernel to write the version of the List service.started The same version as the one that you did when you didn't have the job.*/
function seat(id: 'builtin.exec' | 'builtin.gateway', slot: 'sandbox' | 'gateway', name: string): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id, version: '0.0.0', name, description: '场景不担任这个位置的实现，只占住受保护位置',
      engines: { host: '^1.0', protocol: [1] }, contributes: [{ kind: 'slot', slot, version: 1 }], capabilities: [],
    },
    start: async () => undefined,
  };
}

export interface Assembly {
  plugins: BuiltinPlugin[];
  /** When you fail, write it down.*/
  writeFailures: Error[];
  scripted: ReturnType<typeof scriptedModelPlugin>;
}

/** policy () Value after service: file tool reads only when border is taken. Last sent back when restarted scripted Scripts go on the last turn.*/
export function scenarioPlugins(opts: {
  script: ModelScript; dirs: ScenarioDirs; platform: PlatformManifest; clock: FakeClock; policy: () => PolicyEngine | undefined;
  scripted?: Assembly['scripted'];
  /** Tools for the scenes to be installed (e.g., testkit The door tools, the file tools, the work cycle.*/
  providers?: readonly ToolProvider[];
  /** Plugin to be installed on the scene (e.g.FakeSubAgentProvider, hang extension points; 2-provider / 2-16). */
  extraPlugins?: readonly BuiltinPlugin[];
  /** Who's going to do the file? Write it in the machine service.*/
  files?: FileExecutor;
  /** test.fake-model Appointments models: Recognized as a form of assembly module when written models I don't think so.fake-model. */
  fakeModel?: boolean;
  /** Image Converter product-helper It's...img.convert (2-22).unsupported The double.*/
  helperConvert?: boolean;
}): Assembly {
  const writeFailures: Error[] = [];
  const { dirs, clock } = opts;
  const local = new LocalFs({
    launcher: new FakeSandboxLauncher(), blobs: new MemoryBlobs(), clock, ids: new SeededIds({ seed: opts.script.ids.seed + 1, clock }),
    manifest: opts.platform, tempRoot: dirs.tmp, machine: { home: dirs.home, dataDir: dirs.data, appRoot: dirs.app },
    baseEnv: () => new Map([['HOME', dirs.home]]), snapshotFile: () => undefined,
    policy: { policyFor: () => Promise.reject(new Error('场景装配还没接沙箱策略（T3b 等生产装配）')) },
    reporter: { started: () => undefined, exited: () => undefined },
    ...(opts.files === undefined ? {} : { files: opts.files }),
  });
  const tools = new FsToolProvider({
    boundaryFor: (ctx) => {
      const engine = opts.policy();
      if (engine === undefined) return Promise.reject(new Error('policy 位置还没有引擎'));
      return Promise.resolve(engine.boundaryFor({ agentId: ctx.agentId, rootTaskId: ctx.rootTaskId, toolCallId: ctx.toolCallId }));
    },
    agentHints: opts.platform.desktop.agentHints,
    reportDenials: () => Promise.reject(new Error('场景装配还没接 sandbox.denied 的写法（T3b 等生产装配）')),
    clock,
  }, local);
  const scripted = opts.scripted ?? scriptedModelPlugin(opts.script);
  // The scene was empty.provide (See seat); models Current requires sandbox, Default Passage HelperClient- The map.
  // Injection convert- A double.unsupported: The scene is not a true one, and it's not empty.provide It's...sandbox; product entry remains HelperClient.
  // helperConvert: 2-22 Using the machine product-helper It's...img.convert I'll put it in the room.tmp Down.
  const noScenarioConvert: ImageConverter = async () => ({ ok: false, reason: 'unsupported' });
  const convert = opts.helperConvert === true
    ? helperImageConverter(path.join(dirs.tmp, 'img-convert'))
    : noScenarioConvert;
  const models = opts.fakeModel === true
    ? fakeModelPlugin({ script: opts.script, providerId: 'scripted' })
    : createModelsPlugin({ convert });
  const plugins = [
    createJournalPlugin({
      onWriteFailed: (error) => { writeFailures.push(error); },
      ...(opts.fakeModel === true ? { modules: { [FAKE_MODEL_PLUGIN]: 'models' } } : {}),
    }), secretsPlugin, models, modelWiresPlugin, scripted,
    createPolicyPlugin({ base: policyBase(dirs, opts.platform) }), createRuntimePlugin({ providers: [tools, ...(opts.providers ?? [])] }), createOrchestratorPlugin(),
    // The file tools are made in the process, not in the sandbox, not open.HTTP...there will be a hold on these two protected positions, otherwise the kernel will refuse to start...
    seat('builtin.exec', 'sandbox', '场景沙箱空壳'), seat('builtin.gateway', 'gateway', '场景接口空壳'),
    ...(opts.extraPlugins ?? []),
  ];
  return { plugins, writeFailures, scripted };
}
