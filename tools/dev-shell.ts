// 开发入口（11 第 9.1 节）：npm run dev:shell -- --data-dir out/tmp/<运行号> --platform-manifest <平台清单> [--app-root <目录>] [--ui-dir <页面目录>]
// 用 electron 启动外壳：先用 esbuild 把 packages/shell/src/main.ts 打成 out/dev-shell/main.cjs（electron 不打进去，与打包配置同一写法），
// 再用 node_modules 里的 electron 可执行文件跑它。外壳启动本机服务用的 Node 取平台清单的 runtime.node（相对 --app-root，
// 默认仓库根目录；开发清单指向本机装的那份 Node，11 第 9.1 节），所以要先给一份开发用的平台清单。
// 本机服务也要先打好：产品入口打成 out/dev-shell/service/service.mjs（与打包同一份 bundle.json），开发清单的 runtime.service 指向它
// 页面目录默认是界面包的构建产物（同 dev:service），不在就提示先运行 npm run build:ui；外壳用 --ui-dir 收下它交给本机服务。
// 数据目录规矩与 dev:service 一样：必须在 out/tmp/ 下，除非显式带 --allow-real-data-dir（CR-15）。
// 这个入口会开真窗口，只给人手工跑；自动测试只测参数解析。前提：packages/ 已编译（npm run build）。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { repoRoot } from './check/lib/files.js';
import { defaultUiDir, uiDirProblem } from './dev-service.js';
import { loadBundleConfig } from './package/config.js';
import { buildBundles } from './package/stage.js';

export type DevShellArgs =
  | { ok: true; dataDir: string; platformManifest: string; appRoot: string; uiDir?: string }
  | { ok: false; problem: string };

const USAGE = '用法：npm run dev:shell -- --data-dir out/tmp/<运行号> --platform-manifest <平台清单> [--app-root <目录>] [--ui-dir <页面目录>] [--allow-real-data-dir]';
const VALUE_FLAGS = ['--data-dir', '--platform-manifest', '--app-root', '--ui-dir'] as const;

export function parseDevShellArgs(argv: readonly string[], cwd: string, root: string): DevShellArgs {
  const values = new Map<string, string>();
  let allowReal = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--allow-real-data-dir') {
      allowReal = true;
      continue;
    }
    if (!VALUE_FLAGS.some((flag) => flag === arg)) return { ok: false, problem: `不认识的参数 ${arg}。${USAGE}` };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) return { ok: false, problem: `${arg} 后面要跟路径。${USAGE}` };
    values.set(arg, path.resolve(cwd, value));
    i += 1;
  }
  const dataDir = values.get('--data-dir');
  const platformManifest = values.get('--platform-manifest');
  if (dataDir === undefined) return { ok: false, problem: `缺 --data-dir。${USAGE}` };
  if (platformManifest === undefined) return { ok: false, problem: `缺 --platform-manifest。${USAGE}` };
  const rel = path.relative(path.join(root, 'out', 'tmp'), dataDir);
  const inside = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  if (!inside && !allowReal) return { ok: false, problem: `数据目录 ${dataDir} 不在 out/tmp/ 下面（CR-15）；确实要用别处的数据目录，加 --allow-real-data-dir` };
  const uiDir = values.get('--ui-dir');
  return { ok: true, dataDir, platformManifest, appRoot: values.get('--app-root') ?? root, ...(uiDir === undefined ? {} : { uiDir }) };
}

/** 开发时本机服务单文件的位置（相对仓库根）；开发用的平台清单把 runtime.service 指到这里。 */
export const DEV_SERVICE_OUTFILE = path.join('out', 'dev-shell', 'service', 'service.mjs');

/** 把 bundle.json 里除外壳以外的入口（本机服务等）打到 out/dev-shell/ 下，相对路径与打包的 Contents/Resources/ 一致；外壳自己另打成 main.cjs。 */
export async function buildDevServices(root: string): Promise<{ ok: true; serviceFile: string } | { ok: false; reason: string }> {
  const loaded = loadBundleConfig(root);
  if (!loaded.ok) return { ok: false, reason: `读不了打包配置：${JSON.stringify(loaded)}` };
  const stageDir = path.join(root, 'out', 'dev-shell');
  const built = await buildBundles({
    root, stageDir, metafileDir: path.join(stageDir, 'meta'),
    config: { ...loaded.config, bundles: loaded.config.bundles.filter((bundle) => bundle.name !== 'shell') },
  });
  return built.ok ? { ok: true, serviceFile: path.join(root, DEV_SERVICE_OUTFILE) } : built;
}

function electronExecutable(): string | undefined {
  const value: unknown = createRequire(import.meta.url)('electron');
  return typeof value === 'string' ? value : undefined;
}

export async function run(argv: readonly string[]): Promise<number> {
  const args = parseDevShellArgs(argv, process.cwd(), repoRoot);
  if (!args.ok) {
    process.stderr.write(`${args.problem}\n`);
    return 2;
  }
  const entry = path.join(repoRoot, 'packages', 'shell', 'src', 'main.ts');
  if (!fs.existsSync(entry)) {
    process.stderr.write(`外壳入口还不存在：${entry}\n`);
    return 1;
  }
  const executable = electronExecutable();
  if (executable === undefined) {
    process.stderr.write('找不到 electron 的可执行文件：先 npm ci\n');
    return 1;
  }
  const uiDir = args.uiDir ?? defaultUiDir(repoRoot);
  const uiProblem = uiDirProblem(uiDir, args.uiDir !== undefined);
  if (uiProblem !== undefined) {
    process.stderr.write(`${uiProblem}\n`);
    return 2;
  }
  const services = await buildDevServices(repoRoot);
  if (!services.ok) {
    process.stderr.write(`${services.reason}\n`);
    return 1;
  }
  const outfile = path.join(repoRoot, 'out', 'dev-shell', 'main.cjs');
  await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning' });
  fs.mkdirSync(args.dataDir, { recursive: true, mode: 0o700 });
  const child = spawn(executable, [outfile, '--data-dir', args.dataDir, '--platform-manifest', args.platformManifest, '--app-root', args.appRoot, '--ui-dir', uiDir], { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
  return new Promise<number>((resolve) => child.on('close', (code) => resolve(code ?? 1)));
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
