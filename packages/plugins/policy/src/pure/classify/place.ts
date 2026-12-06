// 一个规范化后的路径在哪里、写删它归哪类（05 第 3.4 节）；文件工具、命令的路径参数和重定向目标、沙箱拦截都用这一份。
// 数据目录、本产品安装位置、主目录、系统临时目录、systemWriteProtected 取 PolicyView.machine。
import type { ActionCategory, PolicyPlatformData } from '@product/protocol';
import { SHELL_CONFIG_NAMES } from '../data.js';
import { isAutoExecPath, isCredentialFile, isWithin } from '../paths.js';

export interface Machine {
  readonly home: string; readonly dataDir: string; readonly appRoot: string;
  readonly systemWriteProtected: readonly string[]; readonly tempWritable: readonly string[]; readonly selfAppIds: readonly string[];
}
export interface Place {
  readonly workspace: string; readonly scratch: string; readonly machine: Machine; readonly platform: PolicyPlatformData;
  /** 只有有效档位是完全放开时为真。为真时数据目录和安装位置不再单独归 product_protected。 */
  readonly fullAccess?: boolean;
}

export const isProduct = (path: string, at: Place): boolean => isWithin(path, at.machine.dataDir) || isWithin(path, at.machine.appRoot);

/** 默认档和只看不动仍把数据目录、安装位置归 product_protected。完全放开不归。 */
export const blocksProductPath = (path: string, at: Place): boolean => isProduct(path, at) && at.fullAccess !== true;

/** 工作文件夹、本 Agent 的草稿区、系统临时目录（9.3）。 */
export const isInside = (path: string, at: Place): boolean =>
  isWithin(path, at.workspace) || isWithin(path, at.scratch) || at.machine.tempWritable.some((t) => isWithin(path, t));

/** 删它就是：根、主目录本身、systemWriteProtected 的某一项或它的上级、整个数据目录（3.4）。 */
export const isCatastrophic = (path: string, at: Place): boolean =>
  path === '/' || path === at.machine.home || path === at.machine.dataDir || at.machine.systemWriteProtected.some((p) => isWithin(p, path));

/** 授权对象不许放宽到的位置（6.2）。 */
export const isUngrantable = (path: string, at: Place): boolean =>
  path === '/' || path === at.machine.home || at.machine.systemWriteProtected.includes(path) || isProduct(path, at);

/** 写入目标的基本类别（3.4 fs_write 一行）。 */
export function writeCategory(path: string, at: Place): ActionCategory {
  if (blocksProductPath(path, at)) return 'product_protected';
  if (isAutoExecPath(path, at.workspace)) return 'auto_exec_config';
  return isInside(path, at) ? 'fs_write' : 'fs_outside';
}

/** 删除目标的基本类别（3.4 fs_delete 一行）。 */
export function deleteCategory(path: string, at: Place): ActionCategory {
  if (isCatastrophic(path, at)) return 'catastrophic';
  if (blocksProductPath(path, at)) return 'product_protected';
  if (isAutoExecPath(path, at.workspace)) return 'auto_exec_config';
  return isInside(path, at) ? 'fs_delete' : 'fs_outside';
}

// 平台清单的位置可以写 ~ 开头（06b 第 9 节的变量已由加载方展开）
function expand(pattern: string, home: string): string {
  return pattern === '~' || pattern.startsWith('~/') ? home + pattern.slice(1) : pattern;
}

/** 写入目标按路径模式叠加的类别（3.4 末两句）：凭据文件、钥匙串一类 → secrets；shell 启动文件、.gitconfig、平台的配置位置 → system_config。 */
export function writeOverlays(path: string, at: Place): ActionCategory[] {
  const out: ActionCategory[] = [];
  if (isCredentialFile(path) || at.platform.credentialPaths.some((p) => isWithin(path, expand(p, at.machine.home)))) out.push('secrets');
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (SHELL_CONFIG_NAMES.has(name) || at.platform.systemConfigPaths.some((p) => isWithin(path, expand(p, at.machine.home)))) out.push('system_config');
  return out;
}
