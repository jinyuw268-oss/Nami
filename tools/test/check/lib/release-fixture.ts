// check:release 的测试共用：运行时造一个假的 .app（合成的框架二进制带熔断位）、假的 codesign 与 plutil、跑检查的小函数。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../../check/lib/files.js';
import { runCheck } from '../../../check/lib/run.js';
import type { CheckReport } from '../../../check/lib/report.js';
import { makeReleaseCheck, type ReleaseOptions } from '../../../check/release.js';
import { loadBundleConfig, type BundleConfig } from '../../../package/config.js';
import type { Runner } from '../../../package/inspect.js';
import { makeTempDir, writeFiles } from '../../support.js';

// 像密钥的串都在运行时拼出来，源码里没有一个完整的（CR-14）。
export const BODY43 = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb7cDe0fGh3';
export const DEVICE_TOKEN = ['dvt', BODY43].join('_');
export const PEM = ['-----BEGIN', 'RSA PRIVATE', 'KEY-----'].join(' ');
export const FAKE = ['FAKE', 'secret', 'q7Lm2Np9Rt4Vw8Xz'].join('-');
export const PREFIX = ['@@test-only', ''].join('@@/');

// 假 .app 里的平台清单用真的那份（F 的 packaging/macos/platform.json）：check:release 现在会读它、查路径。
export const PLATFORM_TEXT = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', 'platform.json'), 'utf8');

export function config(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

// 熔断位：RunAsNode 关、CookieEncryption 关、NodeOptions 关、CliInspect 开，其余是 Electron 的默认。
export const LOCAL_FUSES = [0x30, 0x30, 0x30, 0x31, 0x30, 0x30, 0x30, 0x31, 0x31];
export const PLIST = { NSLocalNetworkUsageDescription: '本应用在本机运行服务，并让同一局域网里的手机打开它的页面。' };

export interface Fixture { root: string; app: string; metafiles: string }

export function fixture(extra: Record<string, string | Uint8Array> = {}, fuses: readonly number[] = LOCAL_FUSES): Fixture {
  const root = makeTempDir('release-root');
  const app = path.join(root, 'out', 'app', 'Product-h-test.app');
  writeFiles(app, {
    'Contents/Info.plist': 'plist',
    'Contents/Frameworks/Electron Framework.framework/Electron Framework': Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, 9, ...fuses])]),
    'Contents/Resources/app/main.js': 'console.log(1);\n',
    'Contents/Resources/node/bin/node': Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0]),
    // 辅助程序已进包（F2 的 installHelper，2026-11-12 22:35）：布局检查不再把它当“不算缺”。
    'Contents/Helpers/product-helper': Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0]),
    'Contents/Resources/service/main.js': 'console.log(2);\n',
    'Contents/Resources/ui/index.html': '<p>ui</p>\n',
    'Contents/Resources/platform.json': PLATFORM_TEXT,
    'Contents/Resources/licenses/node-LICENSE': 'MIT\n',
    ...extra,
  });
  const metafiles = path.join(root, 'out', 'app', 'metafiles');
  writeFiles(metafiles, { 'shell.json': JSON.stringify({ inputs: { 'packages/shell/src/main.ts': {}, 'packages/protocol/src/index.ts': {} } }) });
  return { root, app, metafiles };
}

export function runner(over: { verify?: number; plist?: Record<string, unknown> } = {}, calls: string[] = []): Runner {
  return async (command, args) => {
    calls.push(`${path.basename(command)} ${args[0] ?? ''}`);
    if (path.basename(command) === 'codesign') return { code: over.verify ?? 0, stdout: '', stderr: over.verify === undefined || over.verify === 0 ? 'valid on disk' : 'code object is not signed' };
    if (path.basename(command) === 'plutil') return { code: 0, stdout: JSON.stringify(over.plist ?? PLIST), stderr: '' };
    return { code: 127, stdout: '', stderr: command };
  };
}

export function options(f: Fixture, over: Partial<ReleaseOptions> = {}): ReleaseOptions {
  return { root: f.root, app: f.app, metafiles: f.metafiles, mode: 'local', config: config(), run: runner(), ...over };
}

export async function check(f: Fixture, over: Partial<ReleaseOptions> = {}): Promise<CheckReport> {
  return runCheck(makeReleaseCheck(options(f, over)), f.root, { kind: 'all' });
}

export const where = (report: CheckReport): string[] => report.findings.map((item) => `${item.rule} ${item.file}`);

