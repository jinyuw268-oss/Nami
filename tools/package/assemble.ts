// Spell.app (11 Section 9.3 6 Steps): @electron/packager The parameters and call. The melting slots are changed before "the extra resources are copied."
// packager Type file leads @types/debug (Stockroom is not installed and does not depend on it) So the parameter shape is written here and checked when running packager It's a function. It's a list of directories that returns.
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

// We'll need to make extra copies in the temporary directory.Contents/Resources/Item: layout The rest of the stuff is here.Resources Next paragraph, there's a list of talent in the spare.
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

// Really?packager: Load by name dynamic (not allowed)TypeScript Read the type of file, check the shape.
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
    // Expected failure: not installed@electron/packager"I didn't run."npm ci Give the caller the reason.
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
    // Expected failure: packager Or the hook is thrown wrong, because it's the caller.
    return { ok: false, reason: `拼包失败：${error instanceof Error ? error.message : String(error)}` };
  } finally {
    fs.rmSync(input.packagerOut, { recursive: true, force: true });
  }
}
