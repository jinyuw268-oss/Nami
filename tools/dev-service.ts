// 开发入口（02 第 7.5 节；11 的 CR-15 与第 7.1 节）：npm run dev:service -- --data-dir out/tmp/<运行号> [--assembly <清单>] [--port <n>] [--ui-dir <页面目录>]
// [--model-script <脚本名> [--script-model <模型>] [--script-var 名字=值 …]] [--test-tools] [--mode desktop|standalone] [--app-root <目录>] [--helper <辅助程序>]
// [--control <套接字>]。
// 产品入口（@product/service 的 main）默认以单独运行模式启动，带 F 的开发用平台清单（packaging/macos/platform.dev.json），生产清单再加 testkit 的替身插件；只绑 127.0.0.1。
// 终端里打印登录地址；输入 login 换新地址，输入 stop 或按 Ctrl-C 停止（08 第 9.4 节）。--mode desktop 时像外壳那样：标准输入第一行要写 boot，用启动口令登录，
// 标准输入关了（外壳不在了）就以 shell 为由停下。
// 数据目录必须在 out/tmp/ 下，指向别处就拒绝启动，除非显式带 --allow-real-data-dir。
// 页面目录不给就用界面包的构建产物（tools/build-ui.ts 的 outDir），不在就以退出码 2 停、提示先构建（11 的 dev:service 一条）。
// --model-script：按 fixtures/scripts/<脚本名>.script.json 回话（E2 的 loadModelScript）；起来以后、开始监听之前把它的一个模型（--script-model，默认第一个）存成
// 服务商 scripted 并设成默认模型，测试直接交代任务即可。变量 DATA、TMP、APP、FAKE_SECRET 有默认值，WS 等其余的用 --script-var 给。
// models 位置换成 test.fake-model（--assembly fixtures/assemblies/fake-model.json，验收 1-10）时，替身照同一份脚本、同一个服务商名回话，并以 models 的名义写事件。
// --test-tools：testkit 的测试工具（test_echo、test_gate）登记在扩展点 tool 上；闸门没人放行，可以把一次工具调用卡住（E2 的“外壳被杀”时点）。
// --app-root：当安装位置的目录，默认仓库根。判定把安装位置当产品自己的目录不许写，测试的工作文件夹在 out/tmp/ 下时另给一个 out/tmp/ 下的目录。
// --control <套接字>：给测试用的控制通道（11 第 7.1 节，control-channel.ts），换上受控时钟交给产品入口；套接字同样必须在 out/tmp/ 下。
// 执行环境（builtin.exec）：辅助程序见 devHelper；文件工作进程用 @product/exec 编译出来的入口脚本。只有从 npm 脚本起的才取登录 shell 的环境，
// 测试和别的工具直接起 tools/dist/dev-service.js 时不取（不在沙箱里跑你自己的 shell 配置）。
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
  /** 开发入口注入给过滤代理的解析表。产品入口没有这个参数。 */
  dnsMap?: DnsMap;
} | { ok: false; problem: string };

const USAGE = '用法：npm run dev:service -- --data-dir out/tmp/<运行号> [--assembly <清单路径>] [--port <n>] [--ui-dir <页面目录>] '
  + '[--model-script <脚本名> [--script-model <模型>] [--script-var 名字=值 …]] [--test-tools] [--mode desktop|standalone] [--app-root <目录>] [--helper <辅助程序>] '
  + '[--control <套接字>] [--dns-map 主机=地址[,地址]] [--allow-real-data-dir]';
const VALUED = new Set([
  '--data-dir', '--assembly', '--port', '--ui-dir', '--control', '--model-script', '--script-model', '--script-var', '--mode', '--app-root', '--helper', '--dns-map',
]);
/** 脚本化假模型存成的服务商；models 位置换成替身时替身也用这个名字，默认模型就不用分两种设。 */
const SCRIPTED_PROVIDER = 'scripted';

/** 文件工作进程的入口：打包时另打成 service/file-worker.mjs，开发时直接用 @product/exec 的编译产物。 */
const FILE_WORKER_SCRIPT = fileURLToPath(new URL('file-worker/entry/main.js', import.meta.resolve('@product/exec')));
const SCRIPT_VAR = /^([A-Z_]+)=(.*)$/s;

export function defaultUiDir(root: string): string {
  return path.join(root, defaultOptions(root).outDir);
}

/** given：--ui-dir 是你给的；不是就是默认的构建产物目录，提示里写先运行哪条构建命令。 */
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
 * 辅助程序：--helper 给了就用它；从 npm 脚本起的调 installDevHelper，放到 out/dev/product-helper、临时签名、标识用开发变体；
 * 测试和别的工具直接起本文件时用按源码摘要缓存的那份（out/helper/<摘要>），不拷贝、不签名，源码没变就不再编译，
 * 几个测试同时起也不会去改同一个正在运行的文件。
*/
export async function devHelper(given: string | undefined, fromNpmScript: boolean, root: string): Promise<{ ok: true; path: string } | { ok: false; reason: string }> {
  if (given !== undefined) return { ok: true, path: given };
  if (!fromNpmScript) return { ok: true, path: await buildHelper(root) };
  const installed = await installDevHelper(root);
  return installed.ok ? { ok: true, path: installed.path } : installed;
}

/** 替身模型默认的剧本：一个模型，每次都答一句话就结束，用完重复最后一轮。要按脚本回话用 --model-script。 */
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

/** 脚本里变量的默认值；给了同名的 --script-var 以给的为准。 */
export function scriptVarsFor(args: { dataDir: string; appRoot?: string; scriptVars?: ScriptVars }, root: string, name: string): ScriptVars {
  return { DATA: args.dataDir, TMP: fs.realpathSync(tmpdir()), APP: args.appRoot ?? root, FAKE_SECRET: fakeSecret(name), ...args.scriptVars };
}

const DEV_ACTOR: ActorRef = { kind: 'user' };

/** 设成默认模型的那个：--script-model 给的，默认脚本里第一个；脚本里没有就是参数不对。 */
export function scriptModelOf(script: ModelScript, wanted: string | undefined): string | undefined {
  const modelId = wanted ?? Object.keys(script.models)[0];
  return modelId !== undefined && Object.hasOwn(script.models, modelId) ? modelId : undefined;
}

/** 把脚本化假模型存成服务商 scripted、modelId 设成默认模型（和 B 的场景 useScriptedModel 同一个做法）。 */
export function useScript(script: ModelScript, modelId: string): NonNullable<MainOptions['afterStart']> {
  return async (kernel) => {
    const models = kernel.slot('models');
    if (models === undefined) throw new Error('models 位置没有担任者，没法设脚本化假模型');
    const saved = await models.saveProvider(scriptedConfig(script, SCRIPTED_PROVIDER), DEV_ACTOR);
    if (!saved.ok) throw new Error(`假模型配置存不进去：${saved.errors.map((e) => e.message).join('；')}`);
    await models.setDefaultModel({ providerId: SCRIPTED_PROVIDER, modelId }, DEV_ACTOR);
  };
}

/** --test-tools：testkit 的 test_echo、test_gate 登记在扩展点 tool 上（runtime 取全部 tool 提供者）。 */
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

/** 开发入口默认的代审脚本：一律批准（验收 2-19 / 场景可另换）。 */
const DEV_REVIEWER_SCRIPT: ReviewerScript = { format: 1, answers: [{ when: {}, decision: 'approve' }] };

/** 开发入口默认的外部 Agent 脚本（fixtures/scripts/demo.provider.json 的精简版）。 */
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
 * testkit 的替身插件（02 第 7.5 节第 2 条）：test.fake-model 担任 models 位置要在装配清单里点名（--assembly），照同一份脚本、以服务商 scripted 回话；
 * test.scripted-model 登记在扩展点 model_provider 上；test.fake-reviewer / test.fake-subagent 登记 reviewer、subagent_provider（P2-11）；
 * --test-tools 再加测试工具。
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

/** 交给产品入口的参数：默认单独运行，端口不给就由系统分配。 */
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
      // 预期失败：脚本不在、格式不对、变量没给值，按参数不对报。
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

/** 开发时用 F 的开发平台清单，应用目录当仓库根：builtin.policy、runtime 和文件工具才装得上。 */
export function devPlatformManifest(root: string): string {
  return path.join(root, 'packaging', 'macos', 'platform.dev.json');
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
