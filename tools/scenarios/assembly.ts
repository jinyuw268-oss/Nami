// 场景的装配：真的执行记录、密钥库、模型接入（接脚本化假模型）、判定、做事循环、第一层文件工具、协作编排，进程内跑。
// 临时（让场景先跑起来）：生产清单 productPlugins 目前只有 journal、secrets，判定的 base、文件工具的 ToolDeps 也还没有生产装法
// K 补齐生产装配以后，这里改成“productPlugins 加脚本化假模型”，本文件里 policy、exec 的装法删掉。
// 文件工具默认在本机服务进程内直接做（LocalFs 不给 files）。调用方传入 files 时，文件操作交给那个执行器
// （1-outside-write-once 传 FileWorkerExecutor，写入走一次性文件工作进程）。命令仍走替身启动器、不进真沙箱。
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

/** 只占住受保护位置，不 provide：场景不跑真沙箱、也不监听端口。
 * 版本用 0.0.0：内核把清单版本写进 service.started，和没有担任者时填的版本相同，场景黄金文件不用改。*/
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
  /** 写失败时记下，场景结束时报出来。 */
  writeFailures: Error[];
  scripted: ReturnType<typeof scriptedModelPlugin>;
}

/** policy() 在服务起来以后才有值：文件工具取边界时才读。重启时传回上一次的 scripted，脚本接着上次的轮次走。 */
export function scenarioPlugins(opts: {
  script: ModelScript; dirs: ScenarioDirs; platform: PlatformManifest; clock: FakeClock; policy: () => PolicyEngine | undefined;
  scripted?: Assembly['scripted'];
  /** 场景另装的工具（如 testkit 的闸门工具），和文件工具一起交给做事循环。 */
  providers?: readonly ToolProvider[];
  /** 场景另装的插件（如 FakeSubAgentProvider，挂扩展点；2-provider / 2-16）。 */
  extraPlugins?: readonly BuiltinPlugin[];
  /** 文件操作交给谁。不给就在本机服务进程里直接写。 */
  files?: FileExecutor;
  /** test.fake-model 担任 models：写入时按装配模块表认成 models，不认成 fake-model。 */
  fakeModel?: boolean;
  /** 图片转换走本机 product-helper 的 img.convert（2-22）。不设就用恒 unsupported 的替身。 */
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
  // 场景沙箱空壳故意不 provide（见 seat）；models 现 requires sandbox，默认经 HelperClient 转图。
  // 注入 convert 替身（恒 unsupported）：场景不真转图，也不去取空壳未 provide 的 sandbox；产品入口仍走 HelperClient。
  // helperConvert：2-22 用本机 product-helper 的 img.convert，暂存放在场景的 tmp 下。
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
    // 文件工具在进程里做、不进真沙箱，也不开 HTTP。这两个受保护位置仍要有担任者，否则内核拒绝启动。
    seat('builtin.exec', 'sandbox', '场景沙箱空壳'), seat('builtin.gateway', 'gateway', '场景接口空壳'),
    ...(opts.extraPlugins ?? []),
  ];
  return { plugins, writeFailures, scripted };
}
