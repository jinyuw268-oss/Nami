// Computer on this machine (06 Section 2.1): first floor (files and commands). Second, third floor (browser, desktop) to follow, now capabilities Yes, sir.false.
// FsCapability Three methods: resolve Regulate the path by 06 Section 3.1, file File operations (now directly in the current machine service process); P1-20 The project is being conducted in the country, and is being implemented in the country.
// run Commands. Tools to use "Pass Commands" to read "Pass Process"LocalFs There's another way up. It's not.FsCapability The contract.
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
  /** Who executes the document tool; not giving is done directly within the machine service process (no sandbox, only for testing and development portals).*/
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

  /** resolveTarget (06 Section 3.1): The relative path is based on the current directory of the command (no work folder), the true path is taken and is passed in the non-working folder, the draft section.*/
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

  /** cmd_run USE: Except for CommandRun And the end of the line.*/
  runForeground(spec: CommandSpec, context: FsContext): Promise<StartedCommand> {
    return startCommand(this.#deps, spec, context);
  }
}

async function kindOf(entry: string, realKind: 'file' | 'dir' | 'other' | undefined): Promise<{ kind?: NonNullable<ResolvedPath['kind']> }> {
  let link = false;
  try {
    link = (await lstat(entry)).isSymbolicLink();
  } catch {
    // Expected failure: path does not exist, no link to speak, type takes the result of true path
    link = false;
  }
  if (link) return { kind: 'symlink' };
  return realKind === undefined ? {} : { kind: realKind };
}

/** Check when selecting a working folder (06 Section 3.1): must exist, be a directory, not a root, home directory, data directory, application package, and not contain them or sensitive locations.*/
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
