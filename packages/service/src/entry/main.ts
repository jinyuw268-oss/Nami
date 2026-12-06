// 本机服务的产品入口（打包后是 runtime/service/service.mjs，11 第 9.3 节）：node --disable-sigusr1 service.mjs --data-dir … [--mode desktop]。
// 真实的时钟、随机数、标识、安全随机数和进程的标准输入输出只在这一个文件里：check:injected 的豁免与 check:access 的 stdio 放行
// 都只登记它。生产清单也在这里；开发入口另加替身后调同一个 main。
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { sep } from 'node:path';
import type { BuiltinPlugin, Clock } from '@product/contracts';
import { checkWorkspacePath, machineLocations, type ExecPluginOptions, type WorkspaceCheck } from '@product/exec';
import { createJournalPlugin } from '@product/journal';
import { modelsPlugin, modelWiresPlugin } from '@product/models';
import { createOrchestratorPlugin } from '@product/orchestrator';
import { createWorldProjection } from '@product/projection';
import { makeId, type PlatformManifest } from '@product/protocol';
import { createRuntimePlugin } from '@product/runtime';
import { secretsPlugin } from '@product/secrets';
import { execPlugin } from '../assembly/exec.js';
import { policyPlugin } from '../assembly/policy.js';
import { commandSandboxSettings } from '../assembly/settings.js';
import { runService, type ServiceHooks, type ServiceIo, type ServiceSetup, type ServiceSources } from '../run.js';
import { ServiceStartError } from '../service.js';

export const SERVICE_VERSION = '0.1.0';

const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  }),
};

export const systemSources: ServiceSources = {
  clock: systemClock,
  random: { next: () => Math.random() },
  secureRandom: { bytes: (n) => new Uint8Array(randomBytes(n)) },
  ids: { next: (prefix) => makeId(prefix, systemClock.now(), { next: () => Math.random() }) },
};

/**
 * 本机的真实路径和本机服务自己的环境。appRoot 按入口文件和平台清单的 runtime.service 推（应用包里的位置），命令行改不了它；
 * 只有在进程里调 main 的开发入口能经 MainOptions.appRoot 另给，安装包里的 service.mjs 只以无参数的 main 启动。
 */
export interface MachinePaths {
  readonly home: string;
  readonly tmp: string;
  readonly entryFile: string;
  readonly appRoot?: string;
  /** 命令的环境底子（06 第 3.4 节）：装配根取一份交给 builtin.exec，插件不自己读进程环境。 */
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** 只给开发入口和测试：换辅助程序、文件工作进程脚本的位置，不取登录 shell 的环境。产品入口不给，用平台清单里的位置。
 * resolve 是过滤代理的域名解析注入（06 第 4.3 节）：产品入口不传，只有开发入口在测试时传。*/
export type ExecDevOverrides = Pick<ExecPluginOptions, 'helperPath' | 'worker' | 'probe' | 'resolve'>;

function appRootOf(machine: MachinePaths, runtimeService: string): string | undefined {
  if (machine.appRoot !== undefined) return machine.appRoot;
  const suffix = `${sep}${runtimeService.split('/').join(sep)}`;
  return machine.entryFile.endsWith(suffix) ? machine.entryFile.slice(0, -suffix.length) : undefined;
}

/** 组生产清单要的：B 的场景、C 的验收不经进程入口时也用它（自己给数据目录、平台清单和本机路径）。 */
export interface ProductAssembly {
  readonly dataDir: string;
  readonly platform: PlatformManifest;
  readonly home: string;
  /** 系统临时目录的真实路径。 */
  readonly tmp: string;
  /** 应用根：判定把它当产品自己的位置，执行环境按它找平台清单里的程序。 */
  readonly appRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly exec?: ExecDevOverrides;
  /** 只给开发入口和测试：插件以哪个模块名写（担任 models 位置的 test.fake-model 写成 models，验收 1-10）；产品入口不给。 */
  readonly journalModules?: Readonly<Record<string, string>>;
  onWriteFailed(error: Error): void;
  /** 本机接口的地址，监听之前是空表。 */
  endpoints(): { host: string; port: number }[];
}

/** 生产清单（02 第 5.1 节的固定表里已经有 BuiltinPlugin 的）；builtin.gateway 由 runService 装。 */
export function productPlugins(a: ProductAssembly): BuiltinPlugin[] {
  const roots = { home: a.home, tmp: a.tmp, dataDir: a.dataDir, appRoot: a.appRoot };
  return [
    createJournalPlugin({ onWriteFailed: (error) => a.onWriteFailed(error), ...(a.journalModules === undefined ? {} : { modules: a.journalModules }) }),
    secretsPlugin, modelsPlugin, modelWiresPlugin,
    policyPlugin({ platform: a.platform, roots, endpoints: () => a.endpoints() }),
    execPlugin({
      manifest: a.platform, appRoot: a.appRoot, home: a.home, env: a.env, tempRoot: a.tmp,
      productPorts: () => a.endpoints().map((endpoint) => endpoint.port), ...a.exec,
    }),
    createRuntimePlugin(),
    createOrchestratorPlugin(),
  ];
}

/** 建任务时检查工作文件夹（06 第 3.1 节）：只用执行的 checkWorkspacePath；本机位置含 world 里设置 exec.denyRead 的当前值，每次现拼。 */
export function workspaceChecker(a: ProductAssembly): (path: string, world: unknown) => WorkspaceCheck {
  return (path, world) => checkWorkspacePath(path, machineLocations({
    manifest: a.platform, home: a.home, dataDir: a.dataDir, appRoot: a.appRoot, tempRoot: a.tmp, denyRead: commandSandboxSettings(world).denyRead,
  }));
}

/** 应用根推不出来就装不上审批判定：启动失败并说明原因，不降级（安装包里只从自己所在的位置推）。 */
export function assemblyOf(hooks: ServiceHooks, machine: MachinePaths, dev: DevAssembly = {}): ProductAssembly {
  const { platform, dataDir } = hooks.args;
  const appRoot = appRootOf(machine, platform.runtime.service);
  if (appRoot === undefined) {
    throw new ServiceStartError('assembly', `推不出应用根：本机服务的入口 ${machine.entryFile} 不在平台清单 runtime.service（${platform.runtime.service}）写的位置，审批判定装不上，不能启动`);
  }
  return {
    dataDir, platform, home: machine.home, tmp: machine.tmp, appRoot, env: machine.env, ...dev,
    onWriteFailed: (error) => hooks.onWriteFailed(error), endpoints: () => hooks.endpoints(),
  };
}

/** 只有开发入口和测试给的那几样。 */
export type DevAssembly = Pick<ProductAssembly, 'exec' | 'journalModules'>;

function processIo(argv: readonly string[]): ServiceIo {
  return {
    argv, cwd: process.cwd(), pid: process.pid, stdinIsTerminal: process.stdin.isTTY,
    write: (text) => { process.stdout.write(text); },
    notice: (text) => { process.stderr.write(`${text}\n`); },
    onInput: (chunk, end) => {
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (data) => chunk(String(data)));
      process.stdin.on('end', end);
    },
    onSignal: (handler) => {
      process.once('SIGINT', handler);
      process.once('SIGTERM', handler);
    },
    exit: (code) => process.exit(code),
  };
}

/** 只有开发入口给：替身的时钟等来源、仓库根当应用目录、执行环境的开发用位置。 */
export interface MainOptions extends DevAssembly {
  readonly sources?: ServiceSources;
  readonly appRoot?: string;
  readonly afterStart?: ServiceSetup['afterStart'];
}

/** extra：开发入口加的替身插件（02 第 7.5 节第 2 条）。返回退出码；标准输入在返回前关掉，不让它把进程吊着。 */
export async function main(argv: readonly string[], extra: readonly BuiltinPlugin[] = [], opts: MainOptions = {}): Promise<number> {
  const machine: MachinePaths = {
    home: homedir(), tmp: realpathSync(tmpdir()), entryFile: import.meta.filename, env: { ...process.env }, ...(opts.appRoot === undefined ? {} : { appRoot: opts.appRoot }),
  };
  const dev: DevAssembly = { ...(opts.exec === undefined ? {} : { exec: opts.exec }), ...(opts.journalModules === undefined ? {} : { journalModules: opts.journalModules }) };
  const code = await runService(processIo(argv), opts.sources ?? systemSources, {
    plugins: (hooks) => [...productPlugins(assemblyOf(hooks, machine, dev)), ...extra], version: SERVICE_VERSION,
    projectionVersion: createWorldProjection().projectionVersion, checkWorkspace: (hooks) => workspaceChecker(assemblyOf(hooks, machine, dev)),
    ...(opts.afterStart === undefined ? {} : { afterStart: opts.afterStart }),
  });
  process.stdin.destroy();
  return code;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
