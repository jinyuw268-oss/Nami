// 拼 .app（11 第 9.3 节第 6 步）：@electron/packager 的参数与调用。熔断位在“额外资源拷完之后、签名之前”改（签名要盖住改过的框架二进制）。
// packager 的类型文件引了 @types/debug（仓库没装，也不为此加依赖），所以参数形状在这里自己写，运行时再核对 packager 是个函数、返回的是目录列表。
import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from '../check/lib/json.js';
import type { AppNames, BundleConfig, Role } from './config.js';
import { entitlementsPlist } from './entitlements.js';
import { applyFuses, frameworkBinary, type FuseStates } from './fuses.js';
import { osxSignOptions, type OsxSignOptions } from './sign.js';

export interface PackagerHookArgs { buildPath: string }
export type PackagerHook = (args: PackagerHookArgs) => Promise<void>;

export interface PackagerOptions {
  dir: string;
  out: string;
  name: string;
  appBundleId: string;
  appVersion: string;
  appCategoryType: string;
  platform: 'darwin';
  arch: 'arm64';
  electronVersion: string;
  electronZipDir: string;
  tmpdir: string;
  asar: false;
  prune: false;
  overwrite: true;
  extraResource: string[];
  extendInfo: Record<string, string>;
  afterCopyExtraResources: PackagerHook[];
  osxSign: OsxSignOptions;
}
export type PackagerFn = (options: PackagerOptions) => Promise<string[]>;

export interface PackagerInput {
  config: BundleConfig;
  names: AppNames;
  stageDir: string;
  packagerOut: string;
  electronVersion: string;
  electronZipDir: string;
  privateTmp: string;
  macosMinimum: string;
  entitlementFiles: Readonly<Record<Role, string>>;
  afterCopyExtraResources: PackagerHook[];
  onSign?: (role: Role, file: string) => void;
}

const RESOURCES = 'Contents/Resources/';

// 暂存目录里要当额外资源拷进 Contents/Resources/ 的项：取 layout 里各项在 Resources 下的第一段，暂存里有才列。
function extraResources(config: BundleConfig, stageDir: string): string[] {
  const { node, service, ui, platform, licenses } = config.layout;
  const tops = new Set<string>();
  for (const relative of [node, service, ui, platform, licenses]) {
    if (relative.startsWith(RESOURCES)) tops.add(relative.slice(RESOURCES.length).split('/')[0] ?? '');
  }
  return [...tops].filter((top) => top !== '' && top !== 'app' && fs.existsSync(path.join(stageDir, top))).map((top) => path.join(stageDir, top));
}

export function packagerOptions(input: PackagerInput): PackagerOptions {
  const { config, names, stageDir } = input;
  const sign = osxSignOptions({ config, names, entitlementFiles: input.entitlementFiles, ...(input.onSign === undefined ? {} : { onSign: input.onSign }) });
  return {
    dir: path.join(stageDir, 'app'),
    out: input.packagerOut,
    name: names.name,
    appBundleId: names.bundleId,
    appVersion: config.app.version,
    appCategoryType: config.app.category,
    platform: 'darwin',
    arch: 'arm64',
    electronVersion: input.electronVersion,
    electronZipDir: input.electronZipDir,
    tmpdir: input.privateTmp,
    asar: false,
    prune: false,
    overwrite: true,
    extraResource: extraResources(config, stageDir),
    extendInfo: { LSMinimumSystemVersion: input.macosMinimum, NSLocalNetworkUsageDescription: config.app.localNetworkUsage },
    afterCopyExtraResources: input.afterCopyExtraResources,
    osxSign: sign,
  };
}

export function writeEntitlementFiles(dir: string, config: BundleConfig): Record<Role, string> {
  fs.mkdirSync(dir, { recursive: true });
  const write = (role: Role): string => {
    const file = path.join(dir, `${role}.plist`);
    fs.writeFileSync(file, entitlementsPlist(config.entitlements[role]));
    return file;
  };
  return { app: write('app'), electronHelpers: write('electronHelpers'), node: write('node'), helper: write('helper') };
}

// 真的 packager：按名字动态加载（不让 TypeScript 去读它的类型文件），再核对形状。
export async function loadPackager(): Promise<{ ok: true; packager: PackagerFn } | { ok: false; reason: string }> {
  const specifier = '@electron/packager';
  try {
    const mod: unknown = await import(specifier);
    const fn = isRecord(mod) ? mod['packager'] : undefined;
    if (typeof fn !== 'function') return { ok: false, reason: '@electron/packager 没有导出 packager 函数；检查它的版本（11 第 1.1 节锁 20.3.0）' };
    return {
      ok: true,
      packager: async (options) => {
        const result: unknown = await fn(options);
        if (!Array.isArray(result) || !result.every((item) => typeof item === 'string')) throw new Error('@electron/packager 返回的不是目录列表');
        return result.map(String);
      },
    };
  } catch (error) {
    // 预期失败：没装 @electron/packager（没跑 npm ci），把原因交给调用方。
    return { ok: false, reason: `加载不了 @electron/packager：${error instanceof Error ? error.message : String(error)}；先运行 npm ci` };
  }
}

export interface AssembleInput extends PackagerInput { finalDir: string; mode: 'local' }
export type AssembleResult = { ok: true; app: string; fuses: { before: FuseStates; after: FuseStates } } | { ok: false; reason: string };

export async function assemble(input: AssembleInput, packager: PackagerFn): Promise<AssembleResult> {
  const { config, names, finalDir } = input;
  let fuses: { before: FuseStates; after: FuseStates } | undefined;
  const flip: PackagerHook = async ({ buildPath }) => {
    const applied = await applyFuses(frameworkBinary(path.join(buildPath, names.dotApp)), config.fuses[input.mode]);
    if (!applied.ok) throw new Error(applied.reason);
    fuses = { before: applied.before, after: applied.after };
  };
  fs.rmSync(input.packagerOut, { recursive: true, force: true });
  try {
    const built = await packager(packagerOptions({ ...input, afterCopyExtraResources: [flip, ...input.afterCopyExtraResources] }));
    const [outPath] = built;
    if (outPath === undefined) return { ok: false, reason: 'packager 没有产出目录' };
    const produced = path.join(outPath, names.dotApp);
    if (!fs.existsSync(produced)) return { ok: false, reason: `packager 的产出里没有 ${names.dotApp}（${outPath}）` };
    if (fuses === undefined) return { ok: false, reason: '熔断位的步骤没有跑到（packager 没调额外资源之后的钩子）' };
    const app = path.join(finalDir, names.dotApp);
    fs.rmSync(app, { recursive: true, force: true });
    fs.renameSync(produced, app);
    return { ok: true, app, fuses };
  } catch (error) {
    // 预期失败：packager 或钩子抛错（签名失败、熔断位改不了），原因交给调用方。
    return { ok: false, reason: `拼包失败：${error instanceof Error ? error.message : String(error)}` };
  } finally {
    fs.rmSync(input.packagerOut, { recursive: true, force: true });
  }
}
