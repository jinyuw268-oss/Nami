// Development portal (11 Section 9.1): npm run dev:shell -- --data-dir out/tmp/Run--platform-manifest<Strategic list of platforms > [--]app-root[--]ui-dir[Phone < Catalogue >]
// Use electron Start the shell: Use first.esbuild- Put it on.packages/shell/src/main.ts Done.out/dev-shell/main.cjs (electron If you don't type it in, it's the same way you pack it.
// Again.node_modules- Yes.electron The executing file runs it. The shell activates the machine service.Node from the list of platforms runtime.node (relatively--app-root,
// Default repository root directory; development list points to the machine Node Section 9.1), so first a list of platforms developed.
// I want this service ready: product entry complete.out/dev-shell/service/service.mjs (Same as packing)bundle.json), for the development of the inventory runtime.service Point it.
// The page directory is the construction of the border bread by default (same)dev:service) Run without hints npm run build:ui;shells for-ui-dir Take it and give it to the service.
// Data Directory Rules and dev:service Same: must be out/tmp/Down, unless the visible tape--allow-real-data-dir (CR-15).
// This entrance opens a real window, which is only manual; automatic testing only detects parameter resolution.packages/Compiled (C)npm run build).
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

/** Position of the current BDS file (relative to the warehouse root); list of platforms developed runtime.service Point it here.*/
export const DEV_SERVICE_OUTFILE = path.join('out', 'dev-shell', 'service', 'service.mjs');

/** - Put it on.bundle.json The entrance outside the shell (in-house service etc.) was reached.out/dev-shell/Down, relative path and packaged Contents/Resources/Same; extra shell.main.cjs. */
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
