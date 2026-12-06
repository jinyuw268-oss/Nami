// 越界推断（06 第 4.4 节第 3 档）：命令非零退出，错误输出里出现平台清单 sandbox.denialPatterns 列的提示（不分大小写），
// 并能找出一个在边界外的路径，就记一条“推断的写入拦截”；找不出路径，目标记为 unknown。可能漏，也可能不准，所以只作第 2 档的补充。
// 纯函数：什么算边界外，由这次运行的策略定：不在 write 里的，或在 write 里却被 writeDeny、writeDenyPatterns 盖住的。
import path from 'node:path';
import type { DenialRecord, SandboxPolicy } from '@product/contracts';
import type { EpochMs } from '@product/protocol';
import { compileGlob } from '../glob.js';
import { isInside } from '../paths.js';

/** 一次运行最多记几条推断；同一个路径只记一次。 */
export const MAX_INFERRED = 5;

export interface InferInput {
  exitCode: number | null;
  /** 错误输出（够长的结尾就行，调用方只留最后一段）。 */
  stderr: string;
  /** 平台清单 sandbox.denialPatterns。 */
  patterns: readonly string[];
  cwd: string;
  home: string;
  /** 报错的程序自己的路径（shell 的名字常作为前缀写在错误行开头，如“<shell>: <路径>: …”），不当作被拦的目标。 */
  ignore?: readonly string[];
  policy: SandboxPolicy;
  at: EpochMs;
}

// kill 被拦：系统不写违规记录，只能从输出里认：shell 内建的 kill 和 kill 命令的报错都带 “kill” 和 “operation not permitted”。
const KILL_BLOCKED = /(?:^|[\s:/(])kill\b[^\n]*operation not permitted/i;

// 以 /、./、../、~/ 开头的一段，到空白、引号、冒号、逗号、分号、右括号为止。
const PATH_TOKEN = /(?:^|[\s'"`(=])((?:~|\.{1,2})?\/[^\s'"`:,;)]*)/g;

function absolute(token: string, input: InferInput): string {
  if (token.startsWith('~/')) return path.join(input.home, token.slice(2));
  return path.resolve(input.cwd, token);
}

export function outsideBoundary(target: string, policy: SandboxPolicy): boolean {
  const writable = policy.write.some((rule) => (rule.subtree ? isInside(rule.path, target) : rule.path === target));
  if (!writable) return true;
  if (policy.writeDeny?.some((rule) => (rule.subtree ? isInside(rule.path, target) : rule.path === target)) === true) return true;
  return policy.writeDenyPatterns?.some((entry) => isInside(entry.root, target) && compileGlob(entry.pattern)(path.relative(entry.root, target))) === true;
}

export function inferDenials(input: InferInput): DenialRecord[] {
  if (input.exitCode === null || input.exitCode === 0) return [];
  const needles = input.patterns.map((pattern) => pattern.toLowerCase()).filter((pattern) => pattern !== '');
  if (needles.length === 0) return [];
  const hits = input.stderr.split('\n').filter((line) => needles.some((needle) => line.toLowerCase().includes(needle)));
  if (hits.length === 0) return [];
  const targets: string[] = [];
  let signalBlocked = false;
  for (const line of hits) {
    if (KILL_BLOCKED.test(line)) {
      // 发信号被拦：记一条 exec，这一行里的数字是进程号，不是路径
      signalBlocked = true;
      continue;
    }
    for (const match of line.matchAll(PATH_TOKEN)) {
      const token = match[1];
      if (token === undefined || token.length < 2) continue;
      const target = absolute(token, input);
      if (input.ignore?.includes(target) === true) continue;
      if (outsideBoundary(target, input.policy) && !targets.includes(target)) targets.push(target);
    }
  }
  const shown = targets.length === 0 && !signalBlocked ? ['unknown'] : targets.slice(0, MAX_INFERRED);
  const written = shown.map((target): DenialRecord => ({ op: 'write', target, via: 'inferred', at: input.at }));
  return signalBlocked ? [{ op: 'exec', target: 'kill', via: 'inferred', at: input.at }, ...written] : written;
}
