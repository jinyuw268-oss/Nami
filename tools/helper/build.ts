// 辅助程序 product-helper 的构建与放置（06b 第 8 节；打包 11 第 9.2 节）。打包脚本归 H，开发用的放置由起本机服务的一方调用；这里只给函数和命令。
// - buildHelper：swift build -c release，按 helper/macos 全部源文件的摘要缓存在 out/helper/<摘要>/product-helper（与一致性用例共用同一份）。
// - installHelper：拷进 .app 的 layout.helper（Contents/Helpers/product-helper），不签名：拼包时 osx-sign 按 layout.helper 认出它，
//   用临时签名、Hardened Runtime、entitlements.helper（空）和固定标识 <bundle id>.product-helper 签（tools/package/sign.ts）。
//   所以要在签名之前调：放进 packager 的 afterCopyExtraResources 钩子里。
// - installDevHelper：拷到 out/dev/product-helper（platform.dev.json 的 helper.executable），自己做临时签名，
//   标识用开发变体的 <bundle id>.dev.product-helper，不与打出来的包同名（同一标识的两份程序，系统按标识找时可能找错）。
// 只用临时签名（codesign -s -，不查钥匙串）；不用任何证书。
import fs from 'node:fs';
import path from 'node:path';
import { ensureHelper, PRODUCT } from '../conformance/helper.js';
import type { PackagerHook } from '../package/assemble.js';
import { appNames, loadBundleConfig } from '../package/config.js';
import { run } from '../package/exec.js';

export const DEV_HELPER = path.join('out', 'dev', PRODUCT);
const DEV_VARIANT = 'dev';

/** 编译（或取缓存）并返回 product-helper 的路径。 */
export async function buildHelper(root: string): Promise<string> {
  return await ensureHelper(root);
}

/** 把 binary 拷到 app 里的 relative（取 bundle.json 的 layout.helper），先写临时文件再改名；返回目标路径。 */
export function installHelper(binary: string, app: string, relative: string): string {
  const target = path.join(app, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const staging = `${target}.tmp-${process.pid}`;
  fs.copyFileSync(binary, staging);
  fs.chmodSync(staging, 0o755);
  fs.renameSync(staging, target);
  return target;
}

/** 给 packager 的 afterCopyExtraResources：把辅助程序放进正在拼的 .app。签名在这之后（osx-sign 按 layout.helper 认出它）。 */
export function helperHook(binary: string, dotApp: string, relative: string): PackagerHook {
  return ({ buildPath }) => {
    installHelper(binary, path.join(buildPath, dotApp), relative);
    return Promise.resolve();
  };
}

export type DevHelperResult = { ok: true; path: string; identifier: string } | { ok: false; reason: string };

/** 编译并放到 target（默认 out/dev/product-helper），临时签名、Hardened Runtime、固定标识。 */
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

// npm run helper:build            编译，打印产物路径
// npm run helper:build -- --dev   另放到 out/dev/product-helper 并临时签名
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
