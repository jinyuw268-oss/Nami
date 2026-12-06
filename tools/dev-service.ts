// Development portal (02 Section 7.5; 11)CR-15 With Section 7.1: npm run dev:service -- --data-dir out/tmp/♪ Run-off ♪ [-assembly[--]port <n>] [--ui-dir[Phone < Catalogue >]
// [--model-script[--]script-model[--]script-var Name = value...] [---test-tools] [--mode desktop|standalone] [--app-root[--]helper[Auxiliary program]
// [--control< Socking >.
// Product Entry (@)product/service It's...main) Default to start in separate running mode, with F List of development platforms (in millions of US dollars)packaging/macos/platform.dev.json) and production lists added testkit Plugin for the replacement; only tied 127.0.0.1.
// terminal printing login addresses;in login Change Address, Enter stop Or press Ctrl-C Stop (Section 9.4 of 08) -mode desktop, like the shell: standard input in the first line to write boot, login with a starter password,
// Standard input is off.shell For stopping.
// The data directory must be out/tmp/, and then point to another place and refuse to start unless the visible tape--allow-real-data-dir.
// The page directory does not give the construction product of the border bread (tools/build-ui.ts It's...outDir) without exit code 2 Stop, hint first (11)dev:service I'm not a man.
// --model-script: Press fixtures/scripts/Script name.script.json Reply E2 It's...loadModelScript; when you get up, you put it in a model before you start listening.script-model, Default First)
// Service provider scripted And then you're going to set up a default model, and you're going to test the direct task.DATA, TMP, APP, FAKE_SECRET There's a default value, WS For the rest of the...script-var Here.
// models Position to test.fake-model (--assembly fixtures/assemblies/fake-model.json, acceptance 1-10) and photo of the same script by the double, reply to the same server and in the same way models Writes the incident in the name of the person.
// --test-tools: testkit Test tool (test_echo, test_gate) Register at Extension tool Go; the gate is unattended, and you can use the tool once to hold it.E2 When the shell was killed)
// --app-root: when the directory of the installation location is in, default repository root. Determines that the installation location is not written as the product's own directory, and the tested work folder is in out/tmp/Next time, give another one.out/tmp/The list below.
// --control<Step-word>: control channel for testing (11 Section 7.1, control-channel.ts) replace the controlled clock with the product entry; the patch must also be out/tmp/Down.
// Implementing environment (builtin.exec: See the ancillary program devHelper;file work process @product/exec♪ Compiled entry scripts. Only from ♪npm Only login when script starts shell The environment,
// Tests and other tools go straight up tools/dist/dev-service.js You don't take it.shell- I'm not gonna do it.
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuiltinPlugin } from '@product/contracts';
import type { ActorRef } from '@product/protocol';
import {
  FAKE_MODEL_PLUGIN, FakeToolProvider, fakeModelPlugin, fakeReviewerPlugin, fakeSecret, fakeSubAgentPlugin,
  scriptedConfig, scriptedModelPlugin, type ModelScript, type ProviderScript, type ReviewerScript,
} from '@product/testkit';
import { main, systemSources, type ExecDevOverrides, type MainOptions } from '@product/service';
import { defaultOptions } from './build-ui.js';
import { ControlledClock, startControlServer } from './control-channel.js';
import { repoRoot } from './check/lib/files.js';
import { buildHelper, installDevHelper } from './helper/build.js';
import { loadModelScript, type ScriptVars } from './model-scripts/load.js';
import { parseDnsMapEntry, resolverFromMap, type DnsMap } from './security/st-2.7/dns-map.js';

export type DevArgs = {
  ok: true; dataDir: string; assemblyPath?: string; port?: string; uiDir?: string; control?: string; modelScript?: string; scriptVars?: Readonly<Record<string, string>>;
  scriptModel?: string; testTools?: true; mode?: 'desktop' | 'standalone'; appRoot?: string; helper?: string;
  /** The development portal is injected into the filter agent's analysis. The product entrance is not this parameter.*/
  dnsMap?: DnsMap;
} | { ok: false; problem: string };

const USAGE = '用法：npm run dev:service -- --data-dir out/tmp/<运行号> [--assembly <清单路径>] [--port <n>] [--ui-dir <页面目录>] '
  + '[--model-script <脚本名> [--script-model <模型>] [--script-var 名字=值 …]] [--test-tools] [--mode desktop|standalone] [--app-root <目录>] [--helper <辅助程序>] '
  + '[--control <套接字>] [--dns-map 主机=地址[,地址]] [--allow-real-data-dir]';
const VALUED = new Set([
  '--data-dir', '--assembly', '--port', '--ui-dir', '--control', '--model-script', '--script-model', '--script-var', '--mode', '--app-root', '--helper', '--dns-map',
]);
/** (b) Service providers who have been able to store false script models; models The double is also named when the position is replaced by a double, so the default model doesn't have to be in two.*/
const SCRIPTED_PROVIDER = 'scripted';

/** Entry to the document process: separate when packed service/file-worker.mjs, directly used for development@product/exec The compilation.*/
const FILE_WORKER_SCRIPT = fileURLToPath(new URL('file-worker/entry/main.js', import.meta.resolve('@product/exec')));
const SCRIPT_VAR = /^([A-Z_]+)=(.*)$/s;

export function defaultUiDir(root: string): string {
  return path.join(root, defaultOptions(root).outDir);
}

/** given:--ui-dir You gave it to me; it's either the default build catalogue, which building command to run first.*/
export function uiDirProblem(dir: string, given: boolean): string | undefined {
  if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true) return undefined;
  return given ? `页面目录 ${dir} 不在或不是目录` : `页面目录 ${dir} 还没有：先运行 npm run build:ui 构建界面，或用 --ui-dir 另给`;
}

export function parseDevArgs(argv: readonly string[], cwd: string, root: string): DevArgs {
  let dataDir: string | undefined;
  let assemblyPath: string | undefined;
  let port: string | undefined;
  let uiDir: string | undefined;
  let control: string | undefined;
  let modelScript: string | undefined;
  let appRoot: string | undefined;
  let helper: string | undefined;
  let scriptModel: string | undefined;
  let mode: 'desktop' | 'standalone' | undefined;
  const scriptVars: Record<string, string> = {};
  const dns = new Map<string, string[]>();
  let allowReal = false;
  let testTools = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--allow-real-data-dir' || arg === '--test-tools') {
      if (arg === '--test-tools') testTools = true;
      else allowReal = true;
      continue;
    }
    if (arg === undefined || !VALUED.has(arg)) return { ok: false, problem: `不认识的参数 ${String(arg)}。${USAGE}` };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) return { ok: false, problem: `${arg} 后面要跟值。${USAGE}` };
    i += 1;
    if (arg === '--data-dir') dataDir = path.resolve(cwd, value);
    else if (arg === '--port') port = value;
    else if (arg === '--ui-dir') uiDir = path.resolve(cwd, value);
    else if (arg === '--control') control = path.resolve(cwd, value);
    else if (arg === '--model-script') modelScript = value;
    else if (arg === '--app-root') appRoot = path.resolve(cwd, value);
    else if (arg === '--helper') helper = path.resolve(cwd, value);
    else if (arg === '--script-model') scriptModel = value;
    else if (arg === '--mode') {
      if (value !== 'desktop' && value !== 'standalone') return { ok: false, problem: `--mode 只能是 desktop 或 standalone，收到 ${value}` };
      mode = value;
    } else if (arg === '--script-var') {
      const match = SCRIPT_VAR.exec(value);
      if (match === null) return { ok: false, problem: `--script-var 要写成 名字=值（名字只用大写字母和下划线），收到 ${value}` };
      scriptVars[match[1] ?? ''] = match[2] ?? '';
    } else if (arg === '--dns-map') {
      const entry = parseDnsMapEntry(value);
      if (typeof entry === 'string') return { ok: false, problem: entry };
      const prev = dns.get(entry.host) ?? [];
      dns.set(entry.host, [...prev, ...entry.addresses]);
    } else assemblyPath = path.resolve(cwd, value);
  }
  if (dataDir === undefined) return { ok: false, problem: `缺 --data-dir。${USAGE}` };
  if (modelScript === undefined && Object.keys(scriptVars).length > 0) return { ok: false, problem: `--script-var 要和 --model-script 一起给。${USAGE}` };
  if (modelScript === undefined && scriptModel !== undefined) return { ok: false, problem: `--script-model 要和 --model-script 一起给。${USAGE}` };
  const inTmp = (p: string): boolean => {
    const rel = path.relative(path.join(root, 'out', 'tmp'), p);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  if (!inTmp(dataDir) && !allowReal) return { ok: false, problem: `数据目录 ${dataDir} 不在 out/tmp/ 下面（CR-15）；确实要用别处的数据目录，加 --allow-real-data-dir` };
  if (control !== undefined && !inTmp(control)) return { ok: false, problem: `控制通道的套接字 ${control} 要放在 out/tmp/<运行号>/ 下面（11 第 7.1 节）` };
  return {
    ok: true, dataDir, ...(assemblyPath === undefined ? {} : { assemblyPath }), ...(port === undefined ? {} : { port }), ...(uiDir === undefined ? {} : { uiDir }),
    ...(control === undefined ? {} : { control }), ...(modelScript === undefined ? {} : { modelScript, scriptVars }), ...(appRoot === undefined ? {} : { appRoot }),
    ...(helper === undefined ? {} : { helper }), ...(scriptModel === undefined ? {} : { scriptModel }), ...(testTools ? { testTools: true as const } : {}),
    ...(mode === undefined ? {} : { mode }),
    ...(dns.size === 0 ? {} : { dnsMap: [...dns].map(([host, addresses]) => [host, addresses] as const) }),
  };
}

/**
 * Supporting procedure: -helper- I'll use it if I give it to you.npm Scripts start installDevHelper Put it on.out/dev/product-helper, temporary signature, marking for development variants;
 * The cache of the source summary when testing and other tools are directly from this document (in %2)out/helper/No copy, no signature, no more source code.
 * Several tests will not change the same running file at the same time.
*/
export async function devHelper(given: string | undefined, fromNpmScript: boolean, root: string): Promise<{ ok: true; path: string } | { ok: false; reason: string }> {
  if (given !== undefined) return { ok: true, path: given };
  if (!fromNpmScript) return { ok: true, path: await buildHelper(root) };
  const installed = await installDevHelper(root);
  return installed.ok ? { ok: true, path: installed.path } : installed;
}

/** Default script of the double model: a model, each time a word is answered, and the last round is repeated.model-script. */
export const DEV_MODEL_SCRIPT: ModelScript = {
  format: 1, name: 'dev-service', clock: { startAt: 0 }, ids: { seed: 1 },
  models: {
    'fake-1': {
      caps: { contextWindow: 128_000, maxOutput: 4_096, tools: true, images: false },
      turns: [{ id: 'answer', reply: { text: '好的，我是替身模型，这句话来自 dev:service 的默认剧本。', usage: { input: 10, output: 20 }, stop: 'end' } }],
      onExhausted: 'repeat_last',
    },
  },
};

/** Default value for variables in scripts; given to the same name --script-var I'll take care of it.*/
export function scriptVarsFor(args: { dataDir: string; appRoot?: string; scriptVars?: ScriptVars }, root: string, name: string): ScriptVars {
  return { DATA: args.dataDir, TMP: fs.realpathSync(tmpdir()), APP: args.appRoot ?? root, FAKE_SECRET: fakeSecret(name), ...args.scriptVars };
}

const DEV_ACTOR: ActorRef = { kind: 'user' };

/** The one that's built into the default model:-script-model Here, the default script is the first; nothing in the script is wrong.*/
export function scriptModelOf(script: ModelScript, wanted: string | undefined): string | undefined {
  const modelId = wanted ?? Object.keys(script.models)[0];
  return modelId !== undefined && Object.hasOwn(script.models, modelId) ? modelId : undefined;
}

/** Script-in simulation models into service providers scripted, modelId Set as default model (and B♪ The scenes ♪useScriptedModel Same thing.*/
export function useScript(script: ModelScript, modelId: string): NonNullable<MainOptions['afterStart']> {
  return async (kernel) => {
    const models = kernel.slot('models');
    if (models === undefined) throw new Error('models 位置没有担任者，没法设脚本化假模型');
    const saved = await models.saveProvider(scriptedConfig(script, SCRIPTED_PROVIDER), DEV_ACTOR);
    if (!saved.ok) throw new Error(`假模型配置存不进去：${saved.errors.map((e) => e.message).join('；')}`);
    await models.setDefaultModel({ providerId: SCRIPTED_PROVIDER, modelId }, DEV_ACTOR);
  };
}

/** --test-tools: testkit It's...test_echo, test_gate Register at Extension tool Top (%1)runtime Take All tool- What?*/
export function testToolsPlugin(): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id: 'test.tools', version: '0.1.0', name: '测试工具', description: 'testkit 的回声和闸门工具，只给测试用',
      engines: { host: '^1.0', protocol: [1] }, contributes: [{ kind: 'point', point: 'tool', id: 'test', version: 1, title: '测试工具' }], capabilities: [],
    },
    start(ctx) {
      ctx.provide('tool', new FakeToolProvider(), 'test');
      return Promise.resolve();
    },
  };
}

/** Default trial script for the development portal: all approvals (receivable 2-19/ scenes may be changed).*/
const DEV_REVIEWER_SCRIPT: ReviewerScript = { format: 1, answers: [{ when: {}, decision: 'approve' }] };

/** Default external to the development portal Agent Script (in %1)fixtures/scripts/demo.provider.json (in English)*/
const DEV_PROVIDER_SCRIPT: ProviderScript = {
  format: 1,
  name: 'demo',
  jobs: {
    实现: {
      visibility: 'opaque',
      onStop: 'end_immediately',
      steps: [
        { progress: '开始实现', stage: 'draft' },
        { writeFile: { path: 'out.txt', content: 'hello from fake subagent\n' } },
        { sendMessage: { to: 'supervisor', kind: 'notice', body: '写好了' } },
        { complete: { outputs: ['out.txt'] } },
      ],
    },
  },
};



/**
 * testkit Plugin for the replacement (02 Section 7.5 Article 2): test.fake-model Appointments models Places to be named in the assembly list (--assembly) Follow the same script to serve the vendor scripted Answers;
 * test.scripted-model Register at Extension model_provider (a) Up; test.fake-reviewer / test.fake-subagent Registration reviewer, subagent_provider (P2-11);
 * --test-tools And then the test tool.
 */
export function devPlugins(script: ModelScript, testTools = false): BuiltinPlugin[] {
  return [
    fakeModelPlugin({ script, providerId: SCRIPTED_PROVIDER }),
    scriptedModelPlugin(script),
    fakeReviewerPlugin({ script: DEV_REVIEWER_SCRIPT }),
    fakeSubAgentPlugin({ script: DEV_PROVIDER_SCRIPT }),
    ...(testTools ? [testToolsPlugin()] : []),
  ];
}

/** Parameters to be given to product entry: the default is to run alone, the port is to be distributed by the system without giving it to it.*/
export function serviceArgv(args: Extract<DevArgs, { ok: true }>): string[] {
  return [
    '--data-dir', args.dataDir, '--mode', args.mode ?? 'standalone',
    ...(args.assemblyPath === undefined ? [] : ['--assembly', args.assemblyPath]), ...(args.port === undefined ? [] : ['--port', args.port]),
    ...(args.uiDir === undefined ? [] : ['--ui-dir', args.uiDir]),
  ];
}

export async function run(argv: readonly string[]): Promise<number> {
  const args = parseDevArgs(argv, process.cwd(), repoRoot);
  if (!args.ok) {
    process.stderr.write(`${args.problem}\n`);
    return 2;
  }
  const uiDir = args.uiDir ?? defaultUiDir(repoRoot);
  const uiProblem = uiDirProblem(uiDir, args.uiDir !== undefined);
  if (uiProblem !== undefined) {
    process.stderr.write(`${uiProblem}\n`);
    return 2;
  }
  let script: ModelScript | undefined;
  let afterStart: MainOptions['afterStart'];
  if (args.modelScript !== undefined) {
    try {
      script = loadModelScript(repoRoot, args.modelScript, scriptVarsFor(args, repoRoot, args.modelScript));
    } catch (error) {
      // Expected failure: absence of script, incorrect format, variable not given, non-reporting by parameters.
      process.stderr.write(`假模型脚本 ${args.modelScript} 用不了：${error instanceof Error ? error.message : String(error)}\n`);
      return 2;
    }
    const modelId = scriptModelOf(script, args.scriptModel);
    if (modelId === undefined) {
      process.stderr.write(`假模型脚本 ${args.modelScript} 里没有模型 ${args.scriptModel ?? '（脚本是空的）'}\n`);
      return 2;
    }
    afterStart = useScript(script, modelId);
  }
  const fromNpmScript = process.env['npm_lifecycle_event'] === 'dev:service';
  const helper = await devHelper(args.helper, fromNpmScript, repoRoot);
  if (!helper.ok) {
    process.stderr.write(`辅助程序放不好：${helper.reason}\n`);
    return 1;
  }
  const exec: ExecDevOverrides = {
    helperPath: helper.path, worker: { node: process.execPath, script: FILE_WORKER_SCRIPT }, ...(fromNpmScript ? {} : { probe: 'skip' as const }),
    ...(args.dnsMap === undefined ? {} : { resolve: resolverFromMap(args.dnsMap) }),
  };
  fs.mkdirSync(args.dataDir, { recursive: true, mode: 0o700 });
  const argvForService = [...serviceArgv({ ...args, uiDir }), '--platform-manifest', devPlatformManifest(repoRoot)];
  const plugins = devPlugins(script ?? DEV_MODEL_SCRIPT, args.testTools === true);
  const opts: MainOptions = {
    appRoot: args.appRoot ?? repoRoot, exec, journalModules: { [FAKE_MODEL_PLUGIN]: 'models' }, ...(afterStart === undefined ? {} : { afterStart }),
  };
  if (args.control === undefined) return main(argvForService, plugins, opts);
  const clock = new ControlledClock(systemSources.clock);
  const control = await startControlServer(args.control, clock);
  try {
    return await main(argvForService, plugins, { ...opts, sources: { ...systemSources, clock } });
  } finally {
    await control.close();
  }
}

/** Use in development F The list of development platforms, which apply the directory as the repository root: builtin.policy, runtime It's not enough to get it on.*/
export function devPlatformManifest(root: string): string {
  return path.join(root, 'packaging', 'macos', 'platform.dev.json');
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
