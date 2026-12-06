// 路径规范化与工作文件夹检查的纯规则（06 第 3.1 节）。
// 这里只有几何事实：真实路径是什么、在不在某个目录里、工作文件夹合不合格。怎么归类归 05，
// ResolvedPath、FsCapability 这些接口类型归 contracts，等 P1-07 之后由 resolveTarget、validateWorkspace 包一层再用这里的函数。
import fs from 'node:fs';
import path from 'node:path';

/** 比较前统一做 Unicode NFC 规范化（06 第 3.1 节）。大小写是否敏感交给真实路径的结果，不自行判断。 */
export function toCompareForm(value: string): string {
  return value.normalize('NFC');
}

const stripTrailingSeparators = (value: string): string => {
  const root = path.parse(value).root;
  let end = value.length;
  while (end > root.length && value.endsWith(path.sep, end)) end -= path.sep.length;
  return value.slice(0, end);
};

/** 两个绝对路径指向同一个位置（NFC 后逐字相等，忽略末尾分隔符）。 */
export function sameLocation(a: string, b: string): boolean {
  if (!path.isAbsolute(a) || !path.isAbsolute(b)) return false;
  return stripTrailingSeparators(toCompareForm(path.resolve(a))) === stripTrailingSeparators(toCompareForm(path.resolve(b)));
}

/** child 在 parent 里面（含自己）。按路径段比较：同一个前缀的兄弟目录不算。两个都要是绝对路径。 */
export function isInside(parent: string, child: string): boolean {
  if (!path.isAbsolute(parent) || !path.isAbsolute(child)) return false;
  const relation = path.relative(toCompareForm(path.resolve(parent)), toCompareForm(path.resolve(child)));
  return relation === '' || (relation !== '..' && !relation.startsWith(`..${path.sep}`) && !path.isAbsolute(relation));
}

export type RealKind = 'file' | 'dir' | 'other';
export interface RealPath { real: string; exists: boolean; kind?: RealKind }

const MAX_LINK_HOPS = 40;

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function kindOf(real: string): RealKind | undefined {
  try {
    const stat = fs.statSync(real);
    return stat.isFile() ? 'file' : stat.isDirectory() ? 'dir' : 'other';
  } catch {
    // 预期失败：刚取到真实路径又被删掉，当作种类未知
    return undefined;
  }
}

/**
 * 相对路径以 base 为准；先消去 ..，再对已存在的最长前缀取真实路径，接上不存在的余下部分。
 * 悬空的符号链接按它指向的位置算，因为往它写会写到目标处。绕成圈、层数过多时放弃解析，按不存在、原样拼接返回。
 */
export function resolveReal(input: string, base: string): RealPath {
  let pending = path.resolve(base, input);
  for (let hops = 0; hops <= MAX_LINK_HOPS; hops += 1) {
    const rest: string[] = [];
    let current = pending;
    for (;;) {
      try {
        const real = fs.realpathSync.native(current);
        const joined = rest.length === 0 ? real : path.join(real, ...rest);
        if (rest.length > 0) return { real: joined, exists: false };
        const kind = kindOf(real);
        return kind === undefined ? { real, exists: true } : { real, exists: true, kind };
      } catch (error) {
        if (errorCode(error) !== 'ENOENT' && errorCode(error) !== 'ENOTDIR' && errorCode(error) !== 'ELOOP') return { real: pending, exists: false };
      }
      let target: string | undefined;
      try {
        if (fs.lstatSync(current).isSymbolicLink()) target = path.resolve(path.dirname(current), fs.readlinkSync(current));
      } catch {
        // 预期失败：这一段本来就不存在（lstat 报不存在），不是符号链接，接着往上找已存在的前缀
        target = undefined;
      }
      if (target !== undefined) {
        pending = rest.length === 0 ? target : path.join(target, ...rest);
        break;
      }
      const parent = path.dirname(current);
      if (parent === current) return { real: pending, exists: false };
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
  return { real: pending, exists: false };
}

/** 本机的位置：主目录、数据目录、应用包，以及平台清单列出的敏感位置（06 第 3.1 节“选定时的检查”）。 */
export interface MachineLocations {
  home: string;
  dataDir: string;
  appRoot: string;
  sensitive: readonly string[];
}

export type WorkspaceRefusal =
  | 'not_absolute' | 'not_a_directory' | 'filesystem_root' | 'home_directory'
  | 'data_directory' | 'app_bundle' | 'sensitive_location' | 'contains_protected';

export type WorkspaceCheck = { ok: true; real: string } | { ok: false; reason: WorkspaceRefusal };

/**
 * 工作文件夹合不合格：必须是已存在的目录，按真实路径判断；不得是文件系统的根、主目录本身、数据目录或其中的位置，
 * 也不得包含数据目录、应用包或敏感位置（06 第 3.1 节）。选定工作文件夹等于授权“里面随便写”，范围过大就架空了。
*/
export function checkWorkspacePath(input: string, machine: MachineLocations): WorkspaceCheck {
  if (!path.isAbsolute(input)) return { ok: false, reason: 'not_absolute' };
  const resolved = resolveReal(input, path.parse(input).root);
  if (!resolved.exists || resolved.kind !== 'dir') return { ok: false, reason: 'not_a_directory' };
  const real = resolved.real;
  if (sameLocation(real, path.parse(real).root)) return { ok: false, reason: 'filesystem_root' };
  const real_of = (value: string): string => resolveReal(value, path.parse(path.resolve(value)).root).real;
  const home = real_of(machine.home);
  const dataDir = real_of(machine.dataDir);
  const appRoot = real_of(machine.appRoot);
  const sensitive = machine.sensitive.map(real_of);
  if (sameLocation(real, home)) return { ok: false, reason: 'home_directory' };
  if (isInside(dataDir, real)) return { ok: false, reason: 'data_directory' };
  if (isInside(appRoot, real)) return { ok: false, reason: 'app_bundle' };
  if (sensitive.some((place) => isInside(place, real))) return { ok: false, reason: 'sensitive_location' };
  if ([dataDir, appRoot, ...sensitive].some((place) => isInside(real, place))) return { ok: false, reason: 'contains_protected' };
  return { ok: true, real };
}
