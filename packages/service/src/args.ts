// Start parameters for this machine service (08 Section 9.3 plus 02 Section 7.1 -assembly Only those who don't know, those who don't.bad_arguments.
// It's gonna be filled with: data-dir,--platform-manifest,--ui-dir (page table of contents)
import fs from 'node:fs';
import path from 'node:path';
import { parseJson, platformManifest, type PlatformManifest, type RunMode } from '@product/protocol';

export interface ServiceArgs {
  dataDir: string;
  mode: RunMode;
  port?: number;
  assemblyPath?: string;
  platform: PlatformManifest;
  uiDir: string;
}

export type ParsedArgs = { ok: true; args: ServiceArgs } | { ok: false; problem: string };

const VALUED = new Set(['--data-dir', '--mode', '--port', '--assembly', '--platform-manifest', '--ui-dir']);

export const SERVICE_USAGE =
  '用法：service --data-dir <路径> --platform-manifest <路径> --ui-dir <页面目录> [--mode desktop|standalone] [--port <n>] [--assembly <清单>]';

export function parseServiceArgs(argv: readonly string[], cwd: string): ParsedArgs {
  const given = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i] ?? '';
    const value = argv[i + 1];
    if (!VALUED.has(flag)) return { ok: false, problem: `不认识的参数 ${flag}。${SERVICE_USAGE}` };
    if (value === undefined || value.startsWith('--')) return { ok: false, problem: `${flag} 后面要跟值。${SERVICE_USAGE}` };
    if (given.has(flag)) return { ok: false, problem: `${flag} 给了两次` };
    given.set(flag, value);
  }
  const dataDir = given.get('--data-dir');
  if (dataDir === undefined) return { ok: false, problem: `缺 --data-dir（08 第 9.3 节：不猜各系统惯用的位置）。${SERVICE_USAGE}` };
  const manifestPath = given.get('--platform-manifest');
  if (manifestPath === undefined) return { ok: false, problem: `缺 --platform-manifest（08 第 9.3 节）。${SERVICE_USAGE}` };
  const uiDirGiven = given.get('--ui-dir');
  if (uiDirGiven === undefined) return { ok: false, problem: `缺 --ui-dir（08 第 9.3 节）。${SERVICE_USAGE}` };
  const mode = given.get('--mode') ?? 'standalone';
  if (mode !== 'desktop' && mode !== 'standalone') return { ok: false, problem: `--mode 只能是 desktop 或 standalone，收到 ${mode}` };
  const platform = readManifest(path.resolve(cwd, manifestPath));
  if (!platform.ok) return platform;
  const uiDir = path.resolve(cwd, uiDirGiven);
  const problem = directoryProblem(uiDir);
  if (problem !== undefined) return { ok: false, problem: `页面目录 ${uiDir} ${problem}` };
  const args: ServiceArgs = { dataDir: path.resolve(cwd, dataDir), mode, platform: platform.value, uiDir };
  const port = given.get('--port');
  if (port !== undefined) {
    const n = Number(port);
    if (!/^[0-9]{1,5}$/.test(port) || n > 65535) return { ok: false, problem: `--port 要是 0 到 65535 的整数，收到 ${port}` };
    args.port = n;
  }
  const assembly = given.get('--assembly');
  if (assembly !== undefined) args.assemblyPath = path.resolve(cwd, assembly);
  return { ok: true, args };
}

function readManifest(file: string): { ok: true; value: PlatformManifest } | { ok: false; problem: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    // Expected failure: documents are not available or read, press bad_arguments Report(08 I'm sorry 9.3 Section).
    if (error instanceof Error && 'code' in error) return { ok: false, problem: `平台清单 ${file} 读不出：${String(error.code)}` };
    throw error;
  }
  const checked = parseJson(text, platformManifest);
  if (!checked.ok) return { ok: false, problem: `平台清单 ${file} 校验不过：${checked.issues.map((i) => `${i.path} ${i.message}`).join('；')}` };
  return { ok: true, value: checked.value };
}

function directoryProblem(dir: string): string | undefined {
  try {
    return fs.statSync(dir).isDirectory() ? undefined : '不是目录';
  } catch (error) {
    // Expected failure: Directory is not available, press bad_arguments Report(08 I'm sorry 9.3 Section).
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '不在';
    throw error;
  }
}
