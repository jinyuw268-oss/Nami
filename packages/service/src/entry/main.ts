// The product entrance for this machine.runtime/service/service.mjs Section 9.3: node --disable-sigusr1 service.mjs --data-dir... [--mode desktop].
// Real clocks, random numbers, identification, secure random numbers and standard input output for process only in this file: check:injected and the check:access It's...stdio Let go!
// It's only registered. The production list is here. The development portal is double-backed.main.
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
 * The real path of the machine and the environment it serves.appRoot By entry document and list of platforms runtime.service Push (place in the application package) and order lines cannot change it;
 * Only in the process.main The portals are open.MainOptions.appRoot Here, in the bag.service.mjs Only without arguments main Start.
 */
export interface MachinePaths {
  readonly home: string;
  readonly tmp: string;
  readonly entryFile: string;
  readonly appRoot?: string;
  /** Environmental base of the command (06 Section 3.4): assembly root to take a copy to the builtin.exec, the plugin does not read the process environment itself.*/
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** Only for development portals and tests: switching to support programs, location of file work process scripts, not login shell Environment. Product entry denied, location on platform list.
 * resolve The filter agent's domain name is analyzed into (06 Section 4.3): the product is not passed on, only the development portal is passed during the test.*/
export type ExecDevOverrides = Pick<ExecPluginOptions, 'helperPath' | 'worker' | 'probe' | 'resolve'>;

function appRootOf(machine: MachinePaths, runtimeService: string): string | undefined {
  if (machine.appRoot !== undefined) return machine.appRoot;
  const suffix = `${sep}${runtimeService.split('/').join(sep)}`;
  return machine.entryFile.endsWith(suffix) ? machine.entryFile.slice(0, -suffix.length) : undefined;
}

/** For the list of group production: B The scene, C It is also used when the process is not in place (to provide the data catalogue, platform list and the machine path).*/
export interface ProductAssembly {
  readonly dataDir: string;
  readonly platform: PlatformManifest;
  readonly home: string;
  /** The real path to the temporary directory of the system.*/
  readonly tmp: string;
  /** Application root: determines that it should be considered the product's own location and that the environment should follow the procedure it uses to find the platform list.*/
  readonly appRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly exec?: ExecDevOverrides;
  /** Only for development portals and tests: which module is the plugin written in (beginning)models Location test.fake-model Written models Receiving and Inspection 1-10; product entry denied.*/
  readonly journalModules?: Readonly<Record<string, string>>;
  onWriteFailed(error: Error): void;
  /** The address of the interface, which was empty before the wiretaps.*/
  endpoints(): { host: string; port: number }[];
}

/** Production lists (02 Section 5.1 fixed tables already exist)BuiltinPlugin The following are some of the most recent examples of the recent events: builtin.gateway By runService Pitch.*/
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

/** Check working folders while creating a task (06 Section 3.1): only implemented checkWorkspacePath;places on-line world Inner Settings exec.denyRead The current value, each time it's a go.*/
export function workspaceChecker(a: ProductAssembly): (path: string, world: unknown) => WorkspaceCheck {
  return (path, world) => checkWorkspacePath(path, machineLocations({
    manifest: a.platform, home: a.home, dataDir: a.dataDir, appRoot: a.appRoot, tempRoot: a.tmp, denyRead: commandSandboxSettings(world).denyRead,
  }));
}

/** Application cannot be pushed without a warrant: no start-up failure and reasons for failure to downgrade (the package is pushed from its own location).*/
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

/** Only the ones that were developed and tested.*/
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

/** Only the development entrance to: the double clock, the warehouse root application catalogue, the location of the environment for development.*/
export interface MainOptions extends DevAssembly {
  readonly sources?: ServiceSources;
  readonly appRoot?: string;
  readonly afterStart?: ServiceSetup['afterStart'];
}

/** extra: Development portal double plugin (02 Section 7.5 Article 2). Return exit code; standard input is closed before return, not allowing it to hang the process.*/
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
