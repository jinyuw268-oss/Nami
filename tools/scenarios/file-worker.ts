// The scene document is written into the one-time document work process already in place on the executive side.
// FileWorkerExecutor Seeing the border.onceWritable and sandbox Still.enforce When you call this time, you start another process and you leave.
// Starter, strategic source, entry script.packages/plugins/exec And...file-worker-real Same article, no other enforcement environment.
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

/** The file executeer for this scene. The order is still on the original double launcher, only the file is here.*/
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
