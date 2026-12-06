// Supporting Program product-helper Build and Place (06b Section 8 Packing 11 Section 9.2. Packing of scripts H, the location for the development is called by the parent who serves the machine; here only functions and commands are given.
// - buildHelper: swift build -c release Press helper/macos Summary of all source files slowly exists out/helper/< Summary > /product-helper (Same as the example of consistency).
// - installHelper:Crossed.app It's...layout.helper (Contents/Helpers/product-helper), no signature: when wrapping osx-sign Press layout.helper I'm not sure if I'm going to be able to do this.
//   I'm not sure if I can get a chance to get a chance to get a chance to get a chance to get a chance to get a better chance.Hardened Runtime, entitlements.helper (empty) and fixed markings <bundle id>.product-helper Sign tools/package/sign.ts).
//   So we have to move before the signature: put it in.packager It's...afterCopyExtraResources In the hook.
// - installDevHelper:Chattering out/dev/product-helper (platform.dev.json It's...helper.executable I'll make my own temporary signature.
//   Mark the < for the development variant bundle id>.dev.product-helper Not the same name as the package that was put out (two programs for the same marking, the system may be wrong when searching for the tag).
// Only temporary signatures (in US$)codesign -s- No key strings; no certificates.
import fs from 'node:fs';
import path from 'node:path';
import { ensureHelper, PRODUCT } from '../conformance/helper.js';
import type { PackagerHook } from '../package/assemble.js';
import { appNames, loadBundleConfig } from '../package/config.js';
import { run } from '../package/exec.js';

export const DEV_HELPER = path.join('out', 'dev', PRODUCT);
const DEV_VARIANT = 'dev';

/** Compile (or pick up cache) and return product-helper The path.*/
export async function buildHelper(root: string): Promise<string> {
  return await ensureHelper(root);
}

/** - Put it on.binary Cuffed app- Yes.relative (takes)bundle.json It's...layout.helper) Write a temporary file before changing name; return to target path.*/
export function installHelper(binary: string, app: string, relative: string): string {
  const target = path.join(app, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const staging = `${target}.tmp-${process.pid}`;
  fs.copyFileSync(binary, staging);
  fs.chmodSync(staging, 0o755);
  fs.renameSync(staging, target);
  return target;
}

/** Here.packager It's...afterCopyExtraResources: Put the auxiliary program in the spell.app...Signed after this.osx-sign Press layout.helper Recognize it.*/
export function helperHook(binary: string, dotApp: string, relative: string): PackagerHook {
  return ({ buildPath }) => {
    installHelper(binary, path.join(buildPath, dotApp), relative);
    return Promise.resolve();
  };
}

export type DevHelperResult = { ok: true; path: string; identifier: string } | { ok: false; reason: string };

/** Compile and place target (Default)out/dev/product-helper), provisional signature, Hardened Runtime- It's a fixed mark.*/
export async function installDevHelper(root: string, target: string = path.join(root, DEV_HELPER)): Promise<DevHelperResult> {
  const config = loadBundleConfig(root);
  if (!config.ok) return { ok: false, reason: `读不了打包配置：${config.problems.join('；')}` };
  const names = appNames(config.config, DEV_VARIANT);
  if (!names.ok) return { ok: false, reason: names.reason };
  const identifier = `${names.names.bundleId}.${PRODUCT}`;
  installHelper(await buildHelper(root), path.dirname(target), path.basename(target));
  const signed = await run(config.config.tools.codesign, ['--force', '--sign', '-', '--options', 'runtime', '--identifier', identifier, target]);
  if (signed.code !== 0) return { ok: false, reason: `codesign 退出码 ${signed.code}：${signed.stderr.trim()}` };
  return { ok: true, path: target, identifier };
}

// npm run helper:build Compile, print product path
// npm run helper:build -- --dev Save out/dev/product-helper And sign it temporarily.
async function main(argv: readonly string[]): Promise<number> {
  const root = process.cwd();
  const unknown = argv.filter((arg) => arg !== '--dev');
  if (unknown.length > 0) {
    process.stderr.write(`helper:build 不认识的参数：${unknown.join(' ')}（只有 --dev）\n`);
    return 2;
  }
  if (!argv.includes('--dev')) {
    process.stdout.write(`${JSON.stringify({ binary: await buildHelper(root) })}\n`);
    return 0;
  }
  const dev = await installDevHelper(root);
  if (!dev.ok) {
    process.stderr.write(`helper:build --dev 失败：${dev.reason}\n`);
    return 1;
  }
  process.stdout.write(`${JSON.stringify({ path: dev.path, identifier: dev.identifier })}\n`);
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
