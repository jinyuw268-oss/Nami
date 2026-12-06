// 场景的文件写入接到执行侧已有的一次性文件工作进程。
// FileWorkerExecutor 看到边界上的 onceWritable、且 sandbox 仍是 enforce 时，按这一次调用另起一个工作进程，做完就退。
// 启动器、策略来源、入口脚本都用 packages/plugins/exec 里现成的，和 file-worker-real 同一条，不另做执行环境。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { LaunchRequest, SandboxLauncher } from '@product/contracts';
import { FileWorkerExecutor, HelperSandboxLauncher, SandboxFsWorkerPolicySource, type FileExecutor } from '@product/exec';
import { ensureRealHelper, MemoryBlobs, SeededIds, type FakeClock } from '@product/testkit';
import { loadPlatform, type ScenarioDirs } from './assembly.js';

const require = createRequire(import.meta.url);

export interface ScenarioFileWorker {
  readonly files: FileExecutor;
  readonly launches: LaunchRequest[];
  close(): Promise<void>;
}

function workerScript(): string {
  const index = require.resolve('@product/exec');
  const script = path.join(path.dirname(index), 'file-worker', 'entry', 'main.js');
  if (!fs.existsSync(script)) throw new Error(`找不到文件工作进程入口：${script}`);
  return script;
}

function real(dir: string): string {
  return fs.realpathSync(dir);
}

/** 给这一条场景用的文件执行器。命令仍走场景原来的替身启动器，这里只接文件。 */
export async function startScenarioFileWorker(opts: {
  root: string;
  dirs: ScenarioDirs;
  clock: FakeClock;
  seed: number;
}): Promise<ScenarioFileWorker> {
  const { dirs, clock } = opts;
  const dataDir = real(dirs.data);
  const tempRoot = real(dirs.tmp);
  const launcher = new HelperSandboxLauncher({
    helperPath: ensureRealHelper(opts.root), dataDir, servicePid: process.pid, clock,
  });
  const support = await launcher.probe();
  const launches: LaunchRequest[] = [];
  const recording: SandboxLauncher = {
    probe: () => launcher.probe(),
    launch: (request) => {
      launches.push(request);
      return launcher.launch(request);
    },
  };
  const executor = new FileWorkerExecutor({
    launcher: recording, blobs: new MemoryBlobs(), ids: new SeededIds({ seed: opts.seed, clock }), clock, tempRoot,
    policy: new SandboxFsWorkerPolicySource({
      manifest: loadPlatform(opts.root),
      machine: { home: real(dirs.home), dataDir, appRoot: real(dirs.app) },
      tempRoot, settings: () => ({ denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false }), support,
    }),
    worker: { node: process.execPath, script: workerScript() },
  });
  return { files: executor, launches, close: () => executor.closeAll() };
}
