// check:toolchain (11) Checks per line in section 1.1;11 Section 3.2: In use Node Equals.node-version, engines.node The blogger adds:
// Internal SQLite Not less than 3.51.3, disguised TypeScript Same as root.package.json The lock version, packaging/node-runtime.json The summary fields are complete;
// macOS Go, go, go!xcodebuild -version and packaging/macos/toolchain.json (a) Consistency; helper/macos/Package.swift The minimum system version is consistent with it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isRecord, parseJsonObject, type JsonDoc } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'check:toolchain';
const NODE_VERSION = '.node-version';
const NODE_RUNTIME = 'packaging/node-runtime.json';
const MACOS_TOOLCHAIN = 'packaging/macos/toolchain.json';
const PACKAGE_SWIFT = 'helper/macos/Package.swift';
const SQLITE_MIN = '3.51.3';

export interface ToolchainEnv {
  node: string;
  sqlite: string;
  typescript: string;
  xcode?: { version: string; build: string } | { error: string };
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function majorMinor(version: string): string {
  const [major = '0', minor = '0'] = version.split('.');
  return `${major}.${minor}`;
}

function readXcode(): NonNullable<ToolchainEnv['xcode']> {
  try {
    const out = execFileSync('xcodebuild', ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { version: /^Xcode (\S+)/m.exec(out)?.[1] ?? '', build: /^Build version (\S+)/m.exec(out)?.[1] ?? '' };
  } catch (error) {
    // Expected failure: not installed Xcode or xcodebuild Can't run, it's a problem, not a script.
    return { error: error instanceof Error ? error.message.split('\n')[0] ?? error.message : String(error) };
  }
}

function readEnv(): ToolchainEnv {
  const env: ToolchainEnv = { node: process.version, sqlite: process.versions.sqlite ?? '', typescript: ts.version };
  return process.platform === 'darwin' ? { ...env, xcode: readXcode() } : env;
}

export function createCheck(env: () => ToolchainEnv): CheckDefinition {
  return { name: 'toolchain', rules: [RULE], fileScoped: false, run: (ctx) => checkToolchain(ctx, env()) };
}

function checkToolchain(ctx: CheckContext, env: ToolchainEnv): RawFinding[] {
  const found: RawFinding[] = [];
  const at = (file: string, line: number, col: number, message: string, hint: string): void => {
    found.push({ rule: RULE, file, line, col, message, hint });
  };
  const atKey = (doc: JsonDoc, key: readonly (string | number)[], message: string, hint: string): void => {
    at(doc.file, doc.positionOf(key).line, doc.positionOf(key).col, message, hint);
  };
  const load = (file: string): JsonDoc | undefined => {
    if (!fs.existsSync(path.join(ctx.root, file))) {
      at(file, 1, 1, `没有 ${file}`, '按 11 第 1.1 节建这个文件');
      return undefined;
    }
    const parsed = parseJsonObject(file, ctx.readText(file));
    if (!parsed.ok) at(file, parsed.line, parsed.col, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return parsed.ok ? parsed.doc : undefined;
  };

  const pinned = fs.existsSync(path.join(ctx.root, NODE_VERSION)) ? ctx.readText(NODE_VERSION).trim() : '';
  if (pinned === '') at(NODE_VERSION, 1, 1, '没有 .node-version 或内容为空', '写上锁定的 Node 版本，例如 26.13.0');
  else if (env.node !== `v${pinned}`) at(NODE_VERSION, 1, 1, `正在用的 Node 是 ${env.node}，.node-version 写的是 ${pinned}`, '换成 .node-version 写的版本');
  if (compareVersions(env.sqlite, SQLITE_MIN) < 0) at(NODE_VERSION, 1, 1, `Node 内置的 SQLite 是 ${env.sqlite || '（没有）'}，低于 ${SQLITE_MIN}`, `换一个内置 SQLite 不低于 ${SQLITE_MIN} 的 Node`);

  const manifest = load('package.json');
  if (manifest !== undefined) {
    const engine = isRecord(manifest.value['engines']) ? manifest.value['engines']['node'] : undefined;
    if (engine !== pinned) atKey(manifest, ['engines', 'node'], `engines.node 是 ${JSON.stringify(engine ?? null)}，与 .node-version 的 ${pinned} 不一致`, '改成同一个版本');
    const locked = isRecord(manifest.value['devDependencies']) ? manifest.value['devDependencies']['typescript'] : undefined;
    if (locked !== env.typescript) atKey(manifest, ['devDependencies', 'typescript'], `装着的 TypeScript 是 ${env.typescript}，package.json 锁的是 ${JSON.stringify(locked ?? null)}`, '运行 npm ci 按锁文件重装');
  }

  const runtime = load(NODE_RUNTIME);
  if (runtime !== undefined) {
    if (runtime.value['version'] !== pinned) atKey(runtime, ['version'], `附带的 Node 版本是 ${JSON.stringify(runtime.value['version'] ?? null)}，与 .node-version 的 ${pinned} 不一致`, '改成同一个版本，摘要一并从官方 SHASUMS256.txt 重取');
    const targets = runtime.value['targets'];
    if (!isRecord(targets) || Object.keys(targets).length === 0) atKey(runtime, ['targets'], '没有列出任何目标的压缩包', '按 11 第 1.1 节写上各目标的文件名与 SHA-256');
    for (const [name, target] of Object.entries(isRecord(targets) ? targets : {})) {
      const file = isRecord(target) ? target['file'] : undefined;
      const sha256 = isRecord(target) ? target['sha256'] : undefined;
      if (typeof file !== 'string' || file === '') atKey(runtime, ['targets', name], `目标 ${name} 缺压缩包文件名 file`, '写上官方压缩包的文件名');
      if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) atKey(runtime, ['targets', name, 'sha256'], `目标 ${name} 的 sha256 不是 64 位小写十六进制`, '照官方 SHASUMS256.txt 填写');
    }
  }

  const toolchain = load(MACOS_TOOLCHAIN);
  const minimum = toolchain?.value['macosMinimum'];
  if (toolchain !== undefined) {
    for (const key of ['xcodeVersion', 'xcodeBuild', 'macosMinimum']) {
      if (typeof toolchain.value[key] !== 'string') atKey(toolchain, [key], `缺 ${key}`, '按 11 第 1.1 节填写');
    }
    const xcode = env.xcode;
    if (xcode !== undefined && 'error' in xcode) atKey(toolchain, ['xcodeBuild'], `xcodebuild -version 跑不起来：${xcode.error}`, '装好 Xcode（11 第 1.1 节）');
    if (xcode !== undefined && !('error' in xcode)) {
      if (xcode.version !== toolchain.value['xcodeVersion']) atKey(toolchain, ['xcodeVersion'], `本机 Xcode 是 ${xcode.version}，toolchain.json 写的是 ${String(toolchain.value['xcodeVersion'])}`, '换成锁定的 Xcode，或报架构师同意后改 toolchain.json（11 第 2.3 节，Z-216）');
      if (xcode.build !== toolchain.value['xcodeBuild']) atKey(toolchain, ['xcodeBuild'], `本机 Xcode 构建号是 ${xcode.build}，toolchain.json 写的是 ${String(toolchain.value['xcodeBuild'])}`, '换成锁定的 Xcode，或报架构师同意后改 toolchain.json（11 第 2.3 节，Z-216）');
    }
  }

  if (typeof minimum === 'string' && fs.existsSync(path.join(ctx.root, PACKAGE_SWIFT))) {
    const swift = ctx.readText(PACKAGE_SWIFT);
    const match = /\.macOS\(\s*(?:\.v(\d+)(?:_(\d+))?|"(\d+(?:\.\d+)*)")\s*\)/.exec(swift);
    if (match === null) {
      at(PACKAGE_SWIFT, 1, 1, 'Package.swift 里没有 .macOS(...) 平台项', `加上 platforms: [.macOS(...)]，与 toolchain.json 的 ${minimum} 一致`);
    } else {
      const declared = match[3] ?? `${match[1] ?? '0'}.${match[2] ?? '0'}`;
      if (majorMinor(declared) !== majorMinor(minimum)) {
        const line = swift.slice(0, match.index).split('\n').length;
        at(PACKAGE_SWIFT, line, 1, `Package.swift 的最低系统是 ${declared}，toolchain.json 写的是 ${minimum}`, '改成一致（11 第 1.1 节）');
      }
    }
  }
  return found;
}

export const check: CheckDefinition = createCheck(readEnv);

if (import.meta.main) process.exitCode = await main(check);
