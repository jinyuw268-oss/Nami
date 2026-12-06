// sandbox-watch 交来的记录怎么变成 DenialRecord（06 第 4.4 节第 2 档；06b 第 6.5 节）。纯函数，不碰进程、不碰文件。
// 做三件事：① 丢掉打底规则必然产生的噪声（mach-lookup com.apple.diagnosticd）
// ② 建硬链接一类的记录，target 里是链接和目标两个路径，拆开，任一路径落在受保护的位置就按受保护的判，拆不清按最保守的判
// ③ 转成 DenialRecord（来源 os_log）。
// 不做：判断要不要转成审批请求（05 的事）；“没收到记录”不是“没被拦”，这里只处理收到的。
import path from 'node:path';
import type { DenialRecord, WatchedDenial } from '@product/contracts';
import { isInside } from '../paths.js';

/** 打底规则不放行、几乎每条命令都撞上一次的系统诊断服务。丢它不是放宽沙箱：规则不变，只是不把它当成命令要做的事报出去。 */
export const NOISE_MACH_SERVICE = 'com.apple.diagnosticd';

export function isNoise(watched: Pick<WatchedDenial, 'operation' | 'target'>): boolean {
  return watched.operation === 'mach-lookup' && watched.target === NOISE_MACH_SERVICE;
}

/** 建硬链接一类的操作：系统在操作名后面写两个路径。 */
export function isLinkOperation(operation: string): boolean {
  return operation.startsWith('forbidden-link') || operation.startsWith('file-link');
}

export interface LinkContext {
  /** 受保护的位置：数据目录、本产品的安装位置（05 第 9.1 节）。 */
  protectedRoots: readonly string[];
  /** 这个路径在这次运行允许写的范围内吗；不给就不排序。 */
  writable?(target: string): boolean;
}

const SEPARATOR = ' /';

/** 把“<路径一> <路径二>”所有可能的切法列出来：第二个路径必须以 / 开头；路径里有空格时可能不止一种。 */
export function splitCandidates(target: string): [string, string][] {
  const found: [string, string][] = [];
  if (!target.startsWith('/')) return found;
  let at = target.indexOf(SEPARATOR);
  while (at !== -1) {
    const first = target.slice(0, at);
    const second = target.slice(at + 1);
    if (first !== '' && second.length > 1) found.push([first, second]);
    at = target.indexOf(SEPARATOR, at + 1);
  }
  return found;
}

function protectedBy(roots: readonly string[], target: string): boolean {
  return roots.some((root) => isInside(path.resolve(root), path.resolve(target)));
}

/**
 * 硬链接记录的 target 变成一条或两条要报的目标。
 * - 任何一种切法里有路径落在受保护的位置：只报那个路径（按受保护的判，取判得最严的）；
 * - 只有一种切法（切得清）：两个路径都报，不在允许写范围里的排前面（交给判定的只有第一条）；
 * - 有不止一种切法（路径里有空格）又都不碰受保护的位置：整段原样报成一个目标，它不会落在任何允许写的范围里，按最保守的判。
 */
export function linkTargets(target: string, context: LinkContext): string[] {
  const candidates = splitCandidates(target);
  if (candidates.length === 0) return [target];
  for (const [first, second] of candidates) {
    if (protectedBy(context.protectedRoots, first)) return [first];
    if (protectedBy(context.protectedRoots, second)) return [second];
  }
  const only = candidates[0];
  if (candidates.length > 1 || only === undefined) return [target];
  const writable = context.writable;
  return writable === undefined ? [...only] : [...only].sort((left, right) => Number(writable(left)) - Number(writable(right)));
}

/** 一条 sandbox-watch 记录变成要进 RunResult.denials 的记录；噪声返回空数组。 */
export function recordsOf(watched: WatchedDenial, context: LinkContext): DenialRecord[] {
  if (isNoise(watched)) return [];
  const targets = isLinkOperation(watched.operation) ? linkTargets(watched.target, context) : [watched.target === '' ? 'unknown' : watched.target];
  return targets.map((target): DenialRecord => ({ op: watched.op, target, via: 'os_log', at: watched.at }));
}
