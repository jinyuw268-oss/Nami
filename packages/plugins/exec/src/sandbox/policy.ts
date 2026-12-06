// SandboxPolicy 的构建（06 第 4.1、4.2 节）：由执行边界、设置、平台支持和位置算出策略。纯函数：路径都由调用方先取成真实路径传进来，这里不碰文件系统。
// 默认策略表：
//   文件工作进程（默认档、只看不动档）：读全部，除 exec.denyRead；写工作文件夹、草稿区、系统临时目录、extraWritable；不联网；只能运行自己。
//   Agent 的命令（默认档）：读写同上；联网经过滤代理（回环只连得上自己的代理端口，exec.allowLocalBinding 打开时只拒 denyPorts）；可以再启动程序。
//   Agent 的命令（只看不动，read_only）：只能写草稿区和系统临时目录；其余同默认档。
// 数据目录由辅助程序强制不可读写，策略里不放；sandbox 为 none 的运行不要策略（调用方不调这里）。
import type { ExecBoundary, PathPattern, PathRule, SandboxPolicy, SandboxSupport } from '@product/contracts';

/**
 * 设置的四项（06 第 4.2 节），都只对以后启动的运行生效。settings 给的路径是用户写的原样（…、~ 或 ~…）；
 * 交到 buildPolicy 手上时 denyRead 已展开 ~、取成真实路径（policy-source.ts）。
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
  /** 工作文件夹的真实路径。 */
  workspace: string;
  /** 草稿区（product-scratch/<agentId>）的真实路径。其下 attachments/ 整棵拒写（06 第 3.5 节）。 */
  scratchRoot: string;
  /** shell 设置快照所在的目录（草稿区同一层的 _shell/），放进 writeDeny。 */
  shellSnapshotDir: string;
  /** 默认可写的系统临时目录（平台清单 tempWritable 展开后，加 probe 报的 userTempDir），真实路径。 */
  tempWritable: readonly string[];
  settings: ExecSettings;
  /** 设置 exec.allowUnixSockets 里的路径：是目录还是文件决定 subtree。 */
  unixSockets: readonly { path: string; kind: 'dir' | 'file' }[];
  support: SandboxSupport;
  /** 命令才有：分到的代理端口和回环要拒绝的端口。 */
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

/** 自动执行配置只读（06 第 4.2 节）：根上的.git.vscode 写成路径规则，更深层的.git/hooks、.git/config 写成以工作文件夹为 root 的三条模式。 */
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
  // exec.denyRead；批准过读你自己禁读的位置（extraReadable）把整条被它盖住的禁读规则去掉
  const deny = unique(settings.denyRead.map(subtree)).filter((rule) => !boundary.extraReadable.some((allowed) => isInsideRule(rule.path, allowed)));

  const policy: SandboxPolicy = {
    v: 1,
    read: { mode: 'all_except', deny },
    write,
    net: { mode: 'none' },
    exec: input.subject === 'command' ? { mode: 'any' } : { mode: 'initial_only' },
  };

  // 平台做不到时 writeDeny 不下发（probe 如实报告），只靠 05 先问和文件变化记录事后标出（06 第 4.2 节）
  if (support.writeDeny) {
    const auto = lookOnly ? { writeDeny: [] as PathRule[], writeDenyPatterns: [] as PathPattern[] } : autoExecWriteDeny(input.workspace);
    const attachments = subtree(`${input.scratchRoot}/attachments`);
    const denied = unique([...auto.writeDeny, subtree(input.shellSnapshotDir), attachments]).filter((rule) => write.some((allowed) => allowed.subtree && isInsideRule(rule.path, allowed)));
    if (denied.length > 0) policy.writeDeny = denied;
    if (auto.writeDenyPatterns.length > 0) policy.writeDenyPatterns = auto.writeDenyPatterns;
  }

  if (input.subject === 'command' && input.net !== undefined) {
    // exec.allowLocalBinding 平台不支持按端口拒绝时开不了：仍是只连自己的代理端口
    const open = settings.allowLocalBinding && support.loopbackDenyPorts;
    policy.net = { mode: 'proxy', proxyPort: input.net.proxyPort, loopback: open ? { denyPorts: [...input.net.denyPorts] } : 'proxy_only' };
  }
  if (support.unixSocketAllow && input.unixSockets.length > 0) {
    policy.unixSockets = unique(input.unixSockets.map((entry) => (entry.kind === 'dir' ? subtree(entry.path) : literal(entry.path))));
  }
  return policy;
}

/**
 * 一次性批准的路径只加在这一次调用的策略上（06 第 3.2 节）。
 * buildPolicy 不读 onceWritable / onceReadable：那两项一进常驻进程的指纹，常驻进程就会重起，批准一次就把常驻边界放宽了。
*/
export function withOncePaths(policy: SandboxPolicy, once: { writable: readonly PathRule[]; readable: readonly PathRule[] }): SandboxPolicy {
  if (once.writable.length === 0 && once.readable.length === 0) return policy;
  const write = unique([...policy.write, ...once.writable]);
  if (policy.read.mode !== 'all_except') return { ...policy, write };
  const deny = policy.read.deny.filter((rule) => !once.readable.some((allowed) => isInsideRule(rule.path, allowed)));
  return { ...policy, write, read: { mode: 'all_except', deny } };
}
