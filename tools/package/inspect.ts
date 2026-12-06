// Self-check of finished products (11 Section 9.3 step 7): codesign --verify, the signatures of the players and entitlements (Pushed)X0-01 Section 8 of the Constitution)Info.plist Keys, melt-out, volume.
// The subprocess is passed through.run, module tests are fake; actually packaged exec.ts It's...run.
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseJsonObject } from '../check/lib/json.js';
import type { AppNames, BundleConfig } from './config.js';
import type { RunResult } from './exec.js';
import { frameworkBinary, fuseMismatches, readFuseStates, type FuseStates } from './fuses.js';

export type Runner = (command: string, args: readonly string[]) => Promise<RunResult>;
export interface SignatureFacts { signature: string | null; flags: string | null; identifier: string | null; entitlements: string[] }
export interface ExpectedSignature { identifier: string | undefined; entitlements: readonly string[]; hardened: boolean }

export function parseCodesignDetails(stderr: string): { signature: string | null; flags: string | null; identifier: string | null } {
  return {
    signature: /^Signature=(\S+)/m.exec(stderr)?.[1] ?? null,
    flags: /flags=(\S+)/.exec(stderr)?.[1] ?? null,
    identifier: /^Identifier=(\S+)/m.exec(stderr)?.[1] ?? null,
  };
}

export function parseEntitlementKeys(xml: string): string[] {
  return [...xml.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1] ?? '');
}

export function signatureProblems(label: string, facts: SignatureFacts, expected: ExpectedSignature): string[] {
  const problems: string[] = [];
  if (facts.signature !== 'adhoc') problems.push(`${label} 的签名是 ${String(facts.signature)}，local 档要是 adhoc`);
  if (expected.hardened && !(facts.flags ?? '').includes('runtime')) problems.push(`${label} 没开 Hardened Runtime（标志 ${String(facts.flags)}）`);
  if (expected.identifier !== undefined && facts.identifier !== expected.identifier) problems.push(`${label} 的签名标识是 ${String(facts.identifier)}，要是 ${expected.identifier}`);
  const have = [...facts.entitlements].sort();
  const want = [...expected.entitlements].sort();
  if (have.join('\n') !== want.join('\n')) problems.push(`${label} 的 entitlements 是 [${have.join('、')}]，要是 [${want.join('、')}]`);
  return problems;
}

interface Target { key: string; label: string; relative: string; expected: ExpectedSignature }

// Electron The frame doesn't have its own entitlements The mark is...Electron Official; Helper The mark is <bundle id>.helper (packager I'm not.
function targets(config: BundleConfig, names: AppNames): Target[] {
  const hardened = config.modes.local.hardenedRuntime;
  return [
    { key: 'app', label: '主程序', relative: '', expected: { identifier: names.bundleId, entitlements: config.entitlements.app, hardened } },
    { key: 'framework', label: 'Electron 框架', relative: 'Contents/Frameworks/Electron Framework.framework', expected: { identifier: 'com.github.Electron.framework', entitlements: [], hardened } },
    { key: 'rendererHelper', label: 'Electron Helper（Renderer）', relative: `Contents/Frameworks/${names.name} Helper (Renderer).app`, expected: { identifier: `${names.bundleId}.helper`, entitlements: config.entitlements.electronHelpers, hardened } },
    { key: 'node', label: '附带的 Node', relative: config.layout.node, expected: { identifier: `${names.bundleId}.node`, entitlements: config.entitlements.node, hardened } },
    { key: 'helper', label: '辅助程序', relative: config.layout.helper, expected: { identifier: `${names.bundleId}.product-helper`, entitlements: config.entitlements.helper, hardened } },
  ];
}

function directoryBytes(dir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? directoryBytes(full) : fs.lstatSync(full).size;
  }
  return total;
}

export interface InspectFacts { signatures: Record<string, SignatureFacts | 'absent'>; infoPlist: Record<string, unknown>; fuses: FuseStates; bytes: number }
export interface InspectResult { problems: string[]; facts: InspectFacts }

export async function inspectApp(options: { app: string; config: BundleConfig; names: AppNames; mode: 'local'; macosMinimum: string; run: Runner }): Promise<InspectResult> {
  const { app, config, names, run } = options;
  const codesign = config.tools.codesign;
  const problems: string[] = [];
  const verify = await run(codesign, ['--verify', '--deep', '--strict', '--verbose=2', app]);
  if (verify.code !== 0) problems.push(`codesign --verify --deep --strict 退出码 ${verify.code}：${(verify.stderr || verify.stdout).trim()}`);

  const signatures: Record<string, SignatureFacts | 'absent'> = {};
  for (const target of targets(config, names)) {
    const full = path.join(app, target.relative);
    if (!fs.existsSync(full)) {
      signatures[target.key] = 'absent';
      problems.push(`${target.label} 不在：${target.relative}`);
      continue;
    }
    const detail = await run(codesign, ['-dv', '--verbose=2', full]);
    const ents = await run(codesign, ['-d', '--entitlements', '-', '--xml', full]);
    const facts: SignatureFacts = { ...parseCodesignDetails(detail.stderr), entitlements: parseEntitlementKeys(ents.stdout) };
    signatures[target.key] = facts;
    problems.push(...signatureProblems(target.label, facts, target.expected));
  }

  const plistRun = await run(config.tools.plutil, ['-convert', 'json', '-o', '-', path.join(app, 'Contents', 'Info.plist')]);
  let infoPlist: Record<string, unknown> = {};
  const parsed = plistRun.code === 0 ? parseJsonObject('Info.plist', plistRun.stdout) : undefined;
  if (parsed?.ok === true && isRecord(parsed.doc.value)) infoPlist = parsed.doc.value;
  else problems.push(`读不了 Info.plist：${plistRun.stderr.trim() || (parsed?.ok === false ? parsed.message : '')}`);
  const expectedPlist: Record<string, string> = {
    CFBundleIdentifier: names.bundleId,
    CFBundleName: names.name,
    LSMinimumSystemVersion: options.macosMinimum,
    NSLocalNetworkUsageDescription: config.app.localNetworkUsage,
  };
  for (const [key, want] of Object.entries(expectedPlist)) {
    if (infoPlist[key] !== want) problems.push(`Info.plist 的 ${key} 是 ${JSON.stringify(infoPlist[key])}，要是 ${JSON.stringify(want)}`);
  }

  const fuseRead = await readFuseStates(frameworkBinary(app));
  let fuses: FuseStates = {};
  if (fuseRead.ok) {
    fuses = fuseRead.states;
    for (const wrong of fuseMismatches(fuses, config.fuses[options.mode])) problems.push(`熔断位 ${wrong.name} 是 ${wrong.actual}，${options.mode} 档要是 ${wrong.expected}`);
  } else {
    problems.push(fuseRead.reason);
  }
  return { problems, facts: { signatures, infoPlist, fuses, bytes: directoryBytes(app) } };
}
