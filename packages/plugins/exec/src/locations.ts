// 本机几处位置的拼法（06 第 3.1、4.2 节）：建任务时检查工作文件夹要的 MachineLocations（K 在装配里用）
// 沙箱策略和拦截记录比对都要的 exec.denyRead。设置里存的是用户写的原样：以 / 开头，或是 ~、以 ~ 开头；~ 在这里按主目录展开。
import { tmpdir } from 'node:os';
import { isAbsolute, parse } from 'node:path';
import type { PlatformManifest } from '@product/protocol';
import { expandPathVariables } from './env.js';
import { isInside, resolveReal, type MachineLocations } from './paths.js';

/** 设置里的一项展开 ~：只认 ~ 和 ~/…，别的原样返回（相对路径 settings.set 已经拒收）。 */
export function expandHome(entry: string, home: string): string {
  if (entry === '~') return home;
  return entry.startsWith('~/') ? `${home}/${entry.slice(2)}` : entry;
}

/** exec.denyRead 的一条：设置里写的原样、展开 ~ 以后的位置、它的真实路径（系统沙箱按真实路径拦）。 */
export interface DenyReadEntry { entry: string; expanded: string; real: string }

export function denyReadEntries(entries: readonly string[], home: string): DenyReadEntry[] {
  return entries.map((entry) => {
    const expanded = expandHome(entry, home);
    return { entry, expanded, real: resolveReal(expanded, home).real };
  });
}

/**
 * 被拦的读落在 exec.denyRead 的哪一条里：给设置里写的原样，哪条都不落给 undefined。
 * 记录里的路径可能是真实路径（系统日志），也可能是命令自己写的样子，两种都比；同时落在几条里取最里面的那条。
*/
export function denyReadEntryFor(target: string, entries: readonly DenyReadEntry[]): string | undefined {
  if (!isAbsolute(target)) return undefined;
  const real = resolveReal(target, parse(target).root).real;
  let best: DenyReadEntry | undefined;
  for (const candidate of entries) {
    const hit = [candidate.real, candidate.expanded].some((place) => isInside(place, target) || isInside(place, real));
    if (hit && (best === undefined || candidate.real.length > best.real.length)) best = candidate;
  }
  return best?.entry;
}

export interface MachineLocationsInput {
  manifest: PlatformManifest;
  /** 用户主目录、本产品的数据目录（整个，不是某个插件的子目录）、应用根：和交给 createExecPlugin 的同一份。 */
  home: string;
  dataDir: string;
  appRoot: string;
  /** 设置 exec.denyRead 这一刻的值，用户写的原样。 */
  denyRead: readonly string[];
  /** 平台清单里 ${tmp} 的值；默认取系统临时目录。 */
  tempRoot?: string;
}

/**
 * 建任务时检查工作文件夹（06 第 3.1 节 validateWorkspace）要的本机位置。sensitive = 平台清单的 sandbox.sensitiveReadDeny
 * （展开路径变量）加设置 exec.denyRead（展开 ~）。不含 policy.credentialPaths：06 第 3.1 节没列它，凭据位置不再特殊对待。
 * 设置随时会改：每次检查现拼，别存着。清单里带 ${scratch} 的项跳过：它只在给某个 Agent 起命令时才有值（06b 第 9 节），而且落在系统临时目录下面。
*/
export function machineLocations(input: MachineLocationsInput): MachineLocations {
  const variables = { home: input.home, tmp: input.tempRoot ?? tmpdir(), dataDir: input.dataDir, appRoot: input.appRoot };
  const fromManifest = [...input.manifest.sandbox.sensitiveReadDeny]
    .filter((template) => !template.includes('${scratch}'))
    .map((template) => expandPathVariables(template, variables));
  const fromSettings = input.denyRead.map((entry) => expandHome(entry, input.home));
  const sensitive = [...new Set([...fromManifest, ...fromSettings])].filter((place) => isAbsolute(place));
  return { home: input.home, dataDir: input.dataDir, appRoot: input.appRoot, sensitive };
}
