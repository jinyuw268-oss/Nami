// 本机的“电脑”（06 第 2.1 节）：第一层（文件与命令）。第二、三层（浏览器、桌面）后面的阶段接，现在 capabilities 里是 false。
// FsCapability 的三个方法：resolve 按 06 第 3.1 节规范化路径，file 走文件操作（现在直接在本机服务进程里；P1-20 换成沙箱里的文件工作进程），
// run 起命令（后台进程也从这里启动）。工具要用到的“起前台命令拿头尾”“读后台进程”这些，在 LocalFs 上另有方法，不属于 FsCapability 的契约。
import { lstat } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import type {
  CommandRun, CommandSpec, Computer, ComputerDescriptor, ComputerHealth, ComputerProvider, FsCapability, FsContext, FsOp, FsOpResult,
} from '@product/contracts';
import type { ComputerId, PlatformManifest, PluginId, ResolvedPath } from '@product/protocol';
import { startCommand, type CommandRunDeps, type StartedCommand } from './command-run.js';
import { LocalFileOps } from './file-ops.js';
import { checkWorkspacePath, isInside, resolveReal, type MachineLocations, type WorkspaceCheck } from './paths.js';
import { BackgroundProcesses, type ProcessReporter } from './processes.js';
import { scratchLayout } from './scratch.js';

export interface FileExecutor { execute(op: FsOp, context: FsContext): Promise<FsOpResult> }

export interface LocalFsDeps extends CommandRunDeps {
  reporter: ProcessReporter;
  /** 文件工具由谁执行；不给就是本机服务进程内直接做（没有沙箱，只给测试和开发入口）。 */
  files?: FileExecutor;
}

export class LocalFs implements FsCapability {
  readonly processes: BackgroundProcesses;
  readonly #deps: LocalFsDeps;
  readonly #files: FileExecutor;

  constructor(deps: LocalFsDeps) {
    this.#deps = deps;
    this.#files = deps.files ?? new LocalFileOps({ blobs: deps.blobs });
    this.processes = new BackgroundProcesses(deps, deps.reporter, deps.ids);
  }

  /** resolveTarget（06 第 3.1 节）：相对路径以命令的当前目录（没有就是工作文件夹）为基准，取真实路径，判在不在工作文件夹、草稿区里。 */
  async resolve(input: string, context: FsContext, base?: { cwd: string }): Promise<ResolvedPath> {
    const from = base?.cwd ?? context.workspace;
    const found = resolveReal(input, from);
    const workspace = resolveReal(context.workspace, context.workspace).real;
    const scratch = scratchLayout(this.#deps.tempRoot, context.agentId).root;
    return {
      input, real: found.real, inWorkspace: isInside(workspace, found.real), inScratch: isInside(scratch, found.real), exists: found.exists,
      ...(await kindOf(resolvePath(from, input), found.kind)),
    };
  }

  file(op: FsOp, context: FsContext): Promise<FsOpResult> {
    return this.#files.execute(op, context);
  }

  async run(spec: CommandSpec, context: FsContext): Promise<CommandRun> {
    if (spec.background !== undefined) return (await this.processes.start(spec, spec.background.name, context)).run;
    return (await startCommand(this.#deps, spec, context)).run;
  }

  /** cmd_run 用：除了 CommandRun 还要结束后的头尾。 */
  runForeground(spec: CommandSpec, context: FsContext): Promise<StartedCommand> {
    return startCommand(this.#deps, spec, context);
  }
}

async function kindOf(entry: string, realKind: 'file' | 'dir' | 'other' | undefined): Promise<{ kind?: NonNullable<ResolvedPath['kind']> }> {
  let link = false;
  try {
    link = (await lstat(entry)).isSymbolicLink();
  } catch {
    // 预期失败：路径不存在，没有链接可言，种类取真实路径的结果
    link = false;
  }
  if (link) return { kind: 'symlink' };
  return realKind === undefined ? {} : { kind: realKind };
}

/** 选定工作文件夹时的检查（06 第 3.1 节）：必须已存在、是目录，不得是根、主目录、数据目录、应用包，也不得包含它们或敏感位置。 */
export function validateWorkspace(input: string, machine: MachineLocations): WorkspaceCheck {
  return checkWorkspacePath(input, machine);
}

export const LOCAL_COMPUTER_ID: ComputerId = 'local';
const PROVIDER_ID: PluginId = 'builtin.exec';

export class LocalComputerProvider implements ComputerProvider {
  readonly kind = 'local' as const;
  readonly #fs: LocalFs;
  readonly #manifest: PlatformManifest;

  constructor(deps: { fs: LocalFs; manifest: PlatformManifest }) {
    this.#fs = deps.fs;
    this.#manifest = deps.manifest;
  }

  list(): ComputerDescriptor[] {
    return [{
      id: LOCAL_COMPUTER_ID, provider: PROVIDER_ID, kind: 'local', label: `这台电脑（${this.#manifest.os.displayName}）`,
      capabilities: { fs: true, browser: false, desktop: false },
      environment: {
        osDisplayName: this.#manifest.os.displayName,
        shell: { kind: this.#manifest.shell.kind, displayName: this.#manifest.shell.displayName },
        shortcutModifier: this.#manifest.desktop.shortcutModifier,
      },
    }];
  }

  open(id: ComputerId): Promise<Computer> {
    const descriptor = this.list().find((candidate) => candidate.id === id);
    if (descriptor === undefined) return Promise.reject(new RangeError(`没有这台电脑：${id}`));
    const health: ComputerHealth = {
      fs: 'ok',
      browser: { unavailable: 'launch_failed', detail: '专用浏览器还没接入（后面的阶段）' },
      desktop: { unavailable: 'unsupported', detail: '桌面操作还没接入（后面的阶段）' },
    };
    return Promise.resolve({ descriptor, fs: this.#fs, health: () => Promise.resolve(health) });
  }
}
