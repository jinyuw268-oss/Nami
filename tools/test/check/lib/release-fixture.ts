// check:release Test sharing: Create a fake on-time app (synthetic framework binary band melting bit), fake codesign and plutil- Run-checking little functions.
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

// A string like a key is all spelled out while running, and there is no complete source code (CR-14).
export const BODY43 = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb7cDe0fGh3';
export const DEVICE_TOKEN = ['dvt', BODY43].join('_');
export const PEM = ['-----BEGIN', 'RSA PRIVATE', 'KEY-----'].join(' ');
export const FAKE = ['FAKE', 'secret', 'q7Lm2Np9Rt4Vw8Xz'].join('-');
export const PREFIX = ['@@test-only', ''].join('@@/');

// False app The list of platforms in the list is the real one.F It's...packaging/macos/platform.json): check:release Now read it, find the path.
export const PLATFORM_TEXT = fs.readFileSync(path.join(repoRoot, 'packaging', 'macos', 'platform.json'), 'utf8');

export function config(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

// Melting breakpoint: RunAsNode Off, CookieEncryption Off, NodeOptions Off, CliInspect Open, the rest.Electron Default.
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
    // Support program packaged (F2 It's...installHelper 2026-11-12 22:35: Layout check no longer considers it "not missing".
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

