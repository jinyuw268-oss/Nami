// Command for running PolicySource (command-run.ts: Before the order to enter the sandbox is activated, a proxy port is required to register with the network.
// Calculates the policy for this command by default policy sheet and four settings for 4.2; registration is run and adjusted by command at the end of operation net.end ().
// Path to real path here (${in list of platforms)tmp} After expansion, after expansion in settings ~buildPolicy Do not touch the file system.
import type { SandboxPolicy, SandboxSupport } from '@product/contracts';
import type { PlatformManifest } from '@product/protocol';
import type { PolicyRequest, PolicySource } from '../command-run.js';
import { expandPathVariables } from '../env.js';
import type { FsWorkerPolicySource } from '../file-worker/executor.js';
import { denyReadEntries, expandHome } from '../locations.js';
import type { NetBroker } from '../net-broker.js';
import { resolveReal } from '../paths.js';
import { shellSnapshotLocation } from '../scratch.js';
import { buildPolicy, type ExecSettings, type PolicyInput } from './policy.js';

export interface SandboxPolicySourceDeps {
  manifest: PlatformManifest;
  machine: { home: string; dataDir: string; appRoot: string };
  /** The real path to the temporary directory of the system.*/
  tempRoot: string;
  /** Take the four settings of this moment (actuary only for subsequent start-up, so each command is now available). The path is the original version of the user's writing, and spread here.*/
  settings(): ExecSettings;
  /** On startup probe () Results. 11*/
  support: SandboxSupport;
  broker: NetBroker;
}

/** Policy input for commands and file work processes shared: both path to real path (${in list of platforms)tmp♪ When it's expanded, when it's expanded ♪*/
function commonInput(deps: Omit<SandboxPolicySourceDeps, 'broker'>, context: PolicyRequest['context'], scratch: PolicyRequest['scratch']): Omit<PolicyInput, 'subject' | 'net'> {
  const { manifest, machine, tempRoot, support } = deps;
  const settings = deps.settings();
  const real = (path: string): string => resolveReal(path, machine.home).real;
  const variables = { home: machine.home, tmp: tempRoot, dataDir: machine.dataDir, appRoot: machine.appRoot };
  const tempWritable = [
    ...manifest.sandbox.tempWritable.map((template) => real(expandPathVariables(template, variables))),
    ...(support.userTempDir === undefined ? [] : [real(support.userTempDir)]),
  ];
  const unixSockets = settings.allowUnixSockets.flatMap((path) => {
    const found = resolveReal(expandHome(path, machine.home), machine.home);
    return found.exists ? [{ path: found.real, kind: found.kind === 'dir' ? 'dir' as const : 'file' as const }] : [];
  });
  return {
    boundary: context.boundary, workspace: context.workspace, scratchRoot: scratch.root,
    shellSnapshotDir: shellSnapshotLocation(tempRoot).dir, tempWritable,
    settings: { ...settings, denyRead: denyReadEntries(settings.denyRead, machine.home).map((entry) => entry.real) }, unixSockets, support,
  };
}

export class SandboxPolicySource implements PolicySource {
  readonly #deps: SandboxPolicySourceDeps;

  constructor(deps: SandboxPolicySourceDeps) {
    this.#deps = deps;
  }

  /** Command policy without connection (entry on startup)shell Environment, photo shoot, 06 Section 3.4: same as default slot, net Yes none, not register with the Internet.*/
  offlinePolicy(request: Pick<PolicyRequest, 'context' | 'scratch'>): SandboxPolicy {
    return buildPolicy({ subject: 'command', ...commonInput(this.#deps, request.context, request.scratch) });
  }

  async policyFor(request: PolicyRequest): ReturnType<PolicySource['policyFor']> {
    const { context, scratch, runId } = request;
    const common = commonInput(this.#deps, context, scratch);
    // Registration before starting the sandbox process: the process is linked to the agent to find which operation it belongs to; any subsequent failure takes back the registration
    const net = await this.#deps.broker.begin({ agentId: context.agentId, rootTaskId: context.rootTaskId, runId, toolCallId: context.toolCallId });
    try {
      const policy = buildPolicy({ subject: 'command', ...common, net: { proxyPort: net.proxyPort, denyPorts: net.denyPorts } });
      return { policy, proxyPort: net.proxyPort, net };
    } catch (error) {
      net.end();
      throw error;
    }
  }
}

/** Strategy for the document process (06 Section 4.2): without networking, only running on your own, so you do not register online; the strategy is calculated as a change in boundaries or settings (the process is replaced by the implementer).*/
export class SandboxFsWorkerPolicySource implements FsWorkerPolicySource {
  readonly #deps: Omit<SandboxPolicySourceDeps, 'broker'>;

  constructor(deps: Omit<SandboxPolicySourceDeps, 'broker'>) {
    this.#deps = deps;
  }

  policyFor(request: { context: PolicyRequest['context']; scratch: PolicyRequest['scratch'] }): Promise<SandboxPolicy> {
    return Promise.resolve(buildPolicy({ subject: 'fs_worker', ...commonInput(this.#deps, request.context, request.scratch) }));
  }
}
