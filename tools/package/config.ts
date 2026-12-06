// packaging/macos/bundle.json 的读取与校验（11 第 9.2 至 9.4、9.6 节）。缺项、多项、写错类型都报问题，不靠默认值；
// 以 $ 开头的键是注释。外部来的 JSON 先过这里的校验再用（CR-03）；读 JSON 用 TypeScript 自带的解析（tools/check/lib/json.ts）。
import path from 'node:path';
import { FuseV1Options } from '@electron/fuses';
import { isRecord, readJsonFile, type JsonRecord } from '../check/lib/json.js';

export const DEFAULT_CONFIG = 'packaging/macos/bundle.json';
// 首版只出 Apple 芯片的包（11 第 1.1 节、D-13）；Electron 压缩包与 packaging/node-runtime.json 的 targets 都按这个名字取。
export const TARGET = 'darwin-arm64';
// 10 的 D-17、11 第 9.6 节要显式写出取值的三个熔断位；别的位保持 Electron 默认。
export const REQUIRED_FUSES: readonly string[] = ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments'];
const FUSE_NAMES: readonly string[] = Object.keys(FuseV1Options).filter((key) => Number.isNaN(Number(key)));

export interface BundleEntry { name: string; entry: string; outfile: string; format: 'cjs' | 'esm'; target: string; external: string[] }
export interface CopyEntry { from: string; to: string; required: boolean }
export interface PrebuildStep { name: string; script: string }
export interface BundleConfig {
  app: { name: string; bundleId: string; version: string; category: string; localNetworkUsage: string };
  electron: { mirror: string; zipSha256: string };
  tools: { curl: string; tar: string; codesign: string; ditto: string; plutil: string; git: string };
  layout: { shell: string; node: string; service: string; ui: string; platform: string; licenses: string; helper: string };
  entitlements: { app: string[]; electronHelpers: string[]; node: string[]; helper: string[] };
  modes: { local: { sign: 'adhoc'; hardenedRuntime: boolean } };
  fuses: { local: Record<string, boolean>; release: Record<string, boolean> };
  prebuild: PrebuildStep[];
  bundles: BundleEntry[];
  copies: CopyEntry[];
}
export type Role = keyof BundleConfig['entitlements'];
export type ConfigResult = { ok: true; config: BundleConfig } | { ok: false; problems: string[] };

interface Rule { test(value: string): boolean; say: string }
const isComment = (key: string): boolean => key.startsWith('$');
const where = (at: string, key: string | number): string => (typeof key === 'number' ? `${at}[${key}]` : at === '' ? key : `${at}.${key}`);
const ABSOLUTE: Rule = { test: (value) => value.startsWith('/'), say: '要是绝对路径' };
const RELATIVE: Rule = { test: (value) => !value.startsWith('/') && !value.split('/').includes('..'), say: '要是相对路径，不以 / 开头，不含 ..' };
const SHA256: Rule = { test: (value) => /^[0-9a-f]{64}$/.test(value), say: '要是 64 位小写十六进制' };
const ENTITLEMENT: Rule = { test: (value) => /^com\.apple\.security\.[a-z0-9.-]+$/.test(value), say: '要以 com.apple.security. 开头' };

// 读一层：值要是对象，键只能是 known 里的或以 $ 开头的注释。
function object(value: unknown, at: string, known: readonly string[], problems: string[]): JsonRecord {
  if (!isRecord(value)) {
    problems.push(`${at === '' ? '根' : at} 要是对象`);
    return {};
  }
  for (const key of Object.keys(value)) if (!isComment(key) && !known.includes(key)) problems.push(`${where(at, key)} 是不认识的键`);
  return value;
}

function text(rec: JsonRecord, key: string, at: string, problems: string[], rule?: Rule): string {
  const value = rec[key];
  if (typeof value !== 'string' || value === '') {
    problems.push(`${where(at, key)} 要是非空字符串`);
    return '';
  }
  if (rule !== undefined && !rule.test(value)) {
    problems.push(`${where(at, key)} ${rule.say}`);
    return '';
  }
  return value;
}

function flag(rec: JsonRecord, key: string, at: string, problems: string[]): boolean {
  if (typeof rec[key] !== 'boolean') problems.push(`${where(at, key)} 要是 true 或 false`);
  return rec[key] === true;
}

function items(rec: JsonRecord, key: string, at: string, problems: string[]): unknown[] {
  const value = rec[key];
  if (Array.isArray(value)) return value;
  problems.push(`${where(at, key)} 要是数组`);
  return [];
}

function strings(rec: JsonRecord, key: string, at: string, problems: string[], rule?: Rule): string[] {
  return items(rec, key, at, problems).map((item, i) => {
    if (typeof item === 'string' && (rule === undefined || rule.test(item))) return item;
    problems.push(`${where(where(at, key), i)} ${rule?.say ?? '要是字符串'}`);
    return '';
  });
}

function readFuses(value: unknown, at: string, problems: string[]): Record<string, boolean> {
  const rec = object(value, at, FUSE_NAMES, problems);
  for (const name of REQUIRED_FUSES) if (typeof rec[name] !== 'boolean') problems.push(`${where(at, name)} 要显式写 true 或 false（10 的 D-17）`);
  const out: Record<string, boolean> = {};
  for (const [name, state] of Object.entries(rec)) {
    if (isComment(name) || !FUSE_NAMES.includes(name)) continue;
    if (typeof state === 'boolean') out[name] = state;
    else if (!REQUIRED_FUSES.includes(name)) problems.push(`${where(at, name)} 要是 true 或 false`);
  }
  return out;
}

function readBundles(root: JsonRecord, problems: string[]): BundleEntry[] {
  const seen = new Set<string>();
  return items(root, 'bundles', '', problems).flatMap((raw, i) => {
    const at = where('bundles', i);
    const item = object(raw, at, ['name', 'entry', 'outfile', 'format', 'target', 'external'], problems);
    const name = text(item, 'name', at, problems);
    if (seen.has(name)) problems.push(`${where(at, 'name')} 重名：${name}`);
    seen.add(name);
    const format = item['format'];
    if (format !== 'cjs' && format !== 'esm') problems.push(`${where(at, 'format')} 只认 cjs、esm`);
    const entry = text(item, 'entry', at, problems, RELATIVE);
    const outfile = text(item, 'outfile', at, problems, RELATIVE);
    const target = text(item, 'target', at, problems, { test: (value) => /^node\d+$/.test(value), say: '要写成 node24 这样' });
    const external = strings(item, 'external', at, problems);
    return format === 'cjs' || format === 'esm' ? [{ name, entry, outfile, format, target, external }] : [];
  });
}

function readCopies(root: JsonRecord, problems: string[]): CopyEntry[] {
  return items(root, 'copies', '', problems).map((raw, i) => {
    const at = where('copies', i);
    const item = object(raw, at, ['from', 'to', 'required'], problems);
    return { from: text(item, 'from', at, problems, RELATIVE), to: text(item, 'to', at, problems, RELATIVE), required: flag(item, 'required', at, problems) };
  });
}

function readPrebuild(root: JsonRecord, problems: string[]): PrebuildStep[] {
  return items(root, 'prebuild', '', problems).map((raw, i) => {
    const at = where('prebuild', i);
    const item = object(raw, at, ['name', 'script'], problems);
    return { name: text(item, 'name', at, problems), script: text(item, 'script', at, problems, RELATIVE) };
  });
}

// TODO(P1-24-1)：packaging/macos/bundle.json 的 app.name（Product）、app.bundleId（com.example.product）和 app.localNetworkUsage 的文案
// 都是临时写法，产品名由用户在阶段 9 之前定；定名后全局替换，文案由用户在阶段 9 定稿（用户裁决，2026-11-12）。
export function validateBundleConfig(value: unknown): ConfigResult {
  const problems: string[] = [];
  const root = object(value, '', ['schema', 'app', 'electron', 'tools', 'layout', 'entitlements', 'modes', 'fuses', 'prebuild', 'bundles', 'copies'], problems);
  if (root['schema'] !== 1) problems.push('schema 要是 1');
  const app = object(root['app'], 'app', ['name', 'bundleId', 'version', 'category', 'localNetworkUsage'], problems);
  const electron = object(root['electron'], 'electron', ['mirror', 'zipSha256'], problems);
  const tools = object(root['tools'], 'tools', ['curl', 'tar', 'codesign', 'ditto', 'plutil', 'git'], problems);
  const layout = object(root['layout'], 'layout', ['shell', 'node', 'service', 'ui', 'platform', 'licenses', 'helper'], problems);
  const ents = object(root['entitlements'], 'entitlements', ['app', 'electronHelpers', 'node', 'helper'], problems);
  const modes = object(root['modes'], 'modes', ['local'], problems);
  const local = object(modes['local'], 'modes.local', ['sign', 'hardenedRuntime'], problems);
  if (local['sign'] !== 'adhoc') problems.push('modes.local.sign 现在只认 adhoc');
  const fuses = object(root['fuses'], 'fuses', ['local', 'release'], problems);
  const relative = (key: string): string => text(layout, key, 'layout', problems, RELATIVE);
  const absolute = (key: string): string => text(tools, key, 'tools', problems, ABSOLUTE);
  const config: BundleConfig = {
    app: {
      name: text(app, 'name', 'app', problems, { test: (item) => /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(item), say: '只能用字母、数字、空格、点、下划线、连字符' }),
      bundleId: text(app, 'bundleId', 'app', problems, { test: (item) => /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(item), say: '要写成反向域名（com.example.x）' }),
      version: text(app, 'version', 'app', problems, { test: (item) => /^\d+\.\d+\.\d+$/.test(item), say: '要写成 1.2.3' }),
      category: text(app, 'category', 'app', problems),
      localNetworkUsage: text(app, 'localNetworkUsage', 'app', problems),
    },
    electron: {
      mirror: text(electron, 'mirror', 'electron', problems, { test: (item) => /^https:\/\/\S+\/$/.test(item), say: '要是 https 地址，以 / 结尾' }),
      zipSha256: text(electron, 'zipSha256', 'electron', problems, SHA256),
    },
    tools: { curl: absolute('curl'), tar: absolute('tar'), codesign: absolute('codesign'), ditto: absolute('ditto'), plutil: absolute('plutil'), git: absolute('git') },
    layout: { shell: relative('shell'), node: relative('node'), service: relative('service'), ui: relative('ui'), platform: relative('platform'), licenses: relative('licenses'), helper: relative('helper') },
    entitlements: {
      app: strings(ents, 'app', 'entitlements', problems, ENTITLEMENT),
      electronHelpers: strings(ents, 'electronHelpers', 'entitlements', problems, ENTITLEMENT),
      node: strings(ents, 'node', 'entitlements', problems, ENTITLEMENT),
      helper: strings(ents, 'helper', 'entitlements', problems, ENTITLEMENT),
    },
    modes: { local: { sign: 'adhoc', hardenedRuntime: flag(local, 'hardenedRuntime', 'modes.local', problems) } },
    fuses: { local: readFuses(fuses['local'], 'fuses.local', problems), release: readFuses(fuses['release'], 'fuses.release', problems) },
    prebuild: readPrebuild(root, problems),
    bundles: readBundles(root, problems),
    copies: readCopies(root, problems),
  };
  return problems.length === 0 ? { ok: true, config } : { ok: false, problems };
}

export function loadBundleConfig(root: string, file: string = DEFAULT_CONFIG): ConfigResult {
  const absolute = path.resolve(root, file);
  try {
    return validateBundleConfig(readJsonFile(path.dirname(absolute), path.basename(absolute)).value);
  } catch (error) {
    // 预期失败：文件不在或不是合法的 JSON，按问题返回，让调用方打印。
    return { ok: false, problems: [`${file}：${error instanceof Error ? error.message : String(error)}`] };
  }
}

export interface AppNames { name: string; bundleId: string; dotApp: string; suffix: string; variant: string | null }

// 变体给测试构建另起应用名和标识：系统授权记录与 ~/Library/Preferences/<标识>.plist 都按标识区分，不和正式构建共用。
export function appNames(config: BundleConfig, variant?: string): { ok: true; names: AppNames } | { ok: false; reason: string } {
  const { name, bundleId } = config.app;
  if (variant === undefined) return { ok: true, names: { name, bundleId, dotApp: `${name}.app`, suffix: '', variant: null } };
  if (!/^[a-z0-9][a-z0-9-]{0,15}$/.test(variant)) return { ok: false, reason: `--variant 只能用小写字母、数字、连字符，最长 16 个字符，收到 ${JSON.stringify(variant)}` };
  return { ok: true, names: { name: `${name}-${variant}`, bundleId: `${bundleId}.${variant}`, dotApp: `${name}-${variant}.app`, suffix: `-${variant}`, variant } };
}

// 共用的下载目录：各条线、各个工作树共用一份，取过一次就不再取（每次仍核对摘要）。
export function defaultDownloadDir(env: NodeJS.ProcessEnv): { ok: true; dir: string } | { ok: false; reason: string } {
  const home = env['HOME'];
  if (home === undefined || home === '') return { ok: false, reason: '环境变量 HOME 没有设置，不知道下载目录放哪；用 --download-dir 指定' };
  return { ok: true, dir: path.join(home, '.local', 'share', 'team-agent', 'toolchain', '_download') };
}
