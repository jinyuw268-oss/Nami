// SandboxPolicy Construction (06 Section 4.1, 4.2): The execution boundary, settings, platform support and position calculates the policy. Pure function: the path is sent in by the caller first to the real path, and the file system is not touched here.
// Default policy table:
//   Document work process (default, unobserved): read all, except exec.denyRead;writing work folders, draft areas, temporary catalogues of systems, extraWritable; not connected; only run on your own.
//   Agent Command (default): read and write as above; network is filtered by proxy (returning only to your own proxy port, and you can read and write it in the same way as you do).exec.allowLocalBinding Only denied when opening denyPorts; can be re-started.
//   Agent The command (but not to see, read_only: Only the draft area and system ad hoc catalogue can be written; the rest is the same default file.
// The data catalogue is made unreadable by a secondary program and is not included in the strategy; sandbox Yes none Run without strategy(The caller doesn't call here.).
import type { ExecBoundary, PathPattern, PathRule, SandboxPolicy, SandboxSupport } from '@product/contracts';

/**
 * The four (06 Section 4.2) settings are effective only for operations that are to be started later.settings The path given is the original version of the user's writing (..., ~ or ~);
 * Present.buildPolicy When I'm on my hand, denyRead Expand ~, to the real path (policy-source.ts).
*/
export interface ExecSettings {
  denyRead: readonly string[];
  allowUnixSockets: readonly string[];
  allowLocalBinding: boolean;
  netAllowAll: boolean;
}

export type PolicySubject = 'command' | 'fs_worker';

export interface PolicyInput {
  subject: PolicySubject;
  boundary: ExecBoundary;
  /** The true path to the work folder.*/
  workspace: string;
  /** Draft Area (Preliminary)product-scratch/<agentId> ) real path.attachments/The whole tree is not written (06 Section 3.5).*/
  scratchRoot: string;
  /** shell Set the directory where the snapshot is located (the one in the draft section on the same floor)_shell/Put it in.writeDeny. */
  shellSnapshotDir: string;
  /** Default writeable system temporary directory (platform list)tempWritable After extension, add probe Report.userTempDir The real path.*/
  tempWritable: readonly string[];
  settings: ExecSettings;
  /** Settings exec.allowUnixSockets Path in: Directory or File Decision subtree. */
  unixSockets: readonly { path: string; kind: 'dir' | 'file' }[];
  support: SandboxSupport;
  /** Only if you have the: the proxy port and the port to be rejected by the loop.*/
  net?: { proxyPort: number; denyPorts: readonly number[] };
}

const subtree = (path: string): PathRule => ({ path, subtree: true });
const literal = (path: string): PathRule => ({ path, subtree: false });

function unique(rules: readonly PathRule[]): PathRule[] {
  const seen = new Set<string>();
  const out: PathRule[] = [];
  for (const rule of rules) {
    const key = `${rule.path}\0${rule.subtree}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(rule);
    }
  }
  return out;
}

function isInsideRule(path: string, rule: PathRule): boolean {
  if (!rule.subtree) return path === rule.path;
  return path === rule.path || path.startsWith(rule.path === '/' ? '/' : `${rule.path}/`);
}

/** Auto-implement configuration read-only (06 Section 4.2): on root.git.vscode It's written in the path code, deeper.git/hooks,.git/config Synchronising folder root Three models.*/
export function autoExecWriteDeny(workspace: string): { writeDeny: PathRule[]; writeDenyPatterns: PathPattern[] } {
  const git = `${workspace}/.git`;
  const vscode = `${workspace}/.vscode`;
  return {
    writeDeny: [literal(git), subtree(`${git}/hooks`), literal(`${git}/config`), literal(vscode), subtree(vscode)],
    writeDenyPatterns: ['**/.git/hooks', '**/.git/hooks/**', '**/.git/config'].map((pattern) => ({ root: workspace, pattern })),
  };
}

export function buildPolicy(input: PolicyInput): SandboxPolicy {
  const { boundary, settings, support } = input;
  const lookOnly = input.subject === 'command' && boundary.mode === 'read_only';
  const write = unique([
    ...(lookOnly ? [] : [subtree(input.workspace)]),
    subtree(input.scratchRoot),
    ...input.tempWritable.map(subtree),
    ...(lookOnly ? [] : boundary.extraWritable),
  ]);
  // exec.denyRead;permits your own banned place (extraReadable Take off the whole ban on reading that it covers.
  const deny = unique(settings.denyRead.map(subtree)).filter((rule) => !boundary.extraReadable.some((allowed) => isInsideRule(rule.path, allowed)));

  const policy: SandboxPolicy = {
    v: 1,
    read: { mode: 'all_except', deny },
    write,
    net: { mode: 'none' },
    exec: input.subject === 'command' ? { mode: 'any' } : { mode: 'initial_only' },
  };

  // When the platform fails, writeDeny Do Not Send probe As reported in the report, only 05 was used to identify first-instance and change in documentation (06 Section 4.2)
  if (support.writeDeny) {
    const auto = lookOnly ? { writeDeny: [] as PathRule[], writeDenyPatterns: [] as PathPattern[] } : autoExecWriteDeny(input.workspace);
    const attachments = subtree(`${input.scratchRoot}/attachments`);
    const denied = unique([...auto.writeDeny, subtree(input.shellSnapshotDir), attachments]).filter((rule) => write.some((allowed) => allowed.subtree && isInsideRule(rule.path, allowed)));
    if (denied.length > 0) policy.writeDeny = denied;
    if (auto.writeDenyPatterns.length > 0) policy.writeDenyPatterns = auto.writeDenyPatterns;
  }

  if (input.subject === 'command' && input.net !== undefined) {
    // exec.allowLocalBinding Platform does not support not opening when rejecting by port: still only its own proxy port
    const open = settings.allowLocalBinding && support.loopbackDenyPorts;
    policy.net = { mode: 'proxy', proxyPort: input.net.proxyPort, loopback: open ? { denyPorts: [...input.net.denyPorts] } : 'proxy_only' };
  }
  if (support.unixSocketAllow && input.unixSockets.length > 0) {
    policy.unixSockets = unique(input.unixSockets.map((entry) => (entry.kind === 'dir' ? subtree(entry.path) : literal(entry.path))));
  }
  return policy;
}

/**
 * The one-time approved path is added to this one-time call strategy (06 Section 3.2).
 * buildPolicy No reading onceWritable / onceReadable The fingerprints of the two permanent missions will re-open the permanent missions and the permanent missions will be relaxed once they are approved.
*/
export function withOncePaths(policy: SandboxPolicy, once: { writable: readonly PathRule[]; readable: readonly PathRule[] }): SandboxPolicy {
  if (once.writable.length === 0 && once.readable.length === 0) return policy;
  const write = unique([...policy.write, ...once.writable]);
  if (policy.read.mode !== 'all_except') return { ...policy, write };
  const deny = policy.read.deny.filter((rule) => !once.readable.some((allowed) => isInsideRule(rule.path, allowed)));
  return { ...policy, write, read: { mode: 'all_except', deny } };
}
