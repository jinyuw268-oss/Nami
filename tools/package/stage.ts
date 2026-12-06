// Retain directory (11 § 9.3 steps 1-5): Put to the %1 app The contents are ready in < temporary > / below, the directory structure and...app It's...Contents/Resources/The blogger adds:
// @electron/packager Again.node, service, ui, platform.json, licenses I'll take it as extra.
// Order of doing things: Any single column missing clears the temporary storage pre-build (e.g.build:ui) → esbuild- A file (input list) - → Shell package.json♪ Cuff resources, ♪ ♪ Take the collateral ♪Node And the license.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { extractMembers } from '../setup/node-runtime.js';
import type { AppNames, BundleConfig, PrebuildStep } from './config.js';
import { run } from './exec.js';
import { checkPlatformManifest } from './platform-paths.js';

export type Outcome = { ok: true } | { ok: false; reason: string };

// Source of the copy entry (e.g.packages/ui/dist-web It's built pre-script, it's not normal until pre-scrambled, so it's not checked here.copyResources Check before you torture him.
export function findMissingInputs(options: { root: string; config: BundleConfig; nodeArchive: string; electronZip: string }): string[] {
  const { root, config, nodeArchive, electronZip } = options;
  const problems: string[] = [];
  for (const step of config.prebuild) {
    if (!fs.existsSync(path.join(root, step.script))) problems.push(`预构建脚本 ${step.script}（${step.name}）不在；它由别的线提供`);
  }
  for (const bundle of config.bundles) {
    if (!fs.existsSync(path.join(root, bundle.entry))) problems.push(`${bundle.name} 的入口 ${bundle.entry} 不在；它由别的线提供`);
  }
  if (!fs.existsSync(nodeArchive)) problems.push(`Node 压缩包 ${nodeArchive} 不在；先运行 npm run setup`);
  if (!fs.existsSync(electronZip)) problems.push(`Electron 压缩包 ${electronZip} 不在；先运行 npm run setup`);
  return problems;
}

export async function defaultPrebuild(root: string, step: PrebuildStep): Promise<Outcome> {
  const result = await run(process.execPath, [path.join(root, step.script)], { cwd: root });
  return result.code === 0 ? { ok: true } : { ok: false, reason: `预构建 ${step.name}（${step.script}）退出码 ${result.code}：${(result.stderr || result.stdout).trim()}` };
}

export async function buildBundles(options: { root: string; config: BundleConfig; stageDir: string; metafileDir: string }): Promise<{ ok: true; inputs: string[] } | { ok: false; reason: string }> {
  const { root, config, stageDir, metafileDir } = options;
  fs.mkdirSync(metafileDir, { recursive: true });
  const inputs = new Set<string>();
  for (const bundle of config.bundles) {
    try {
      const result = await build({
        absWorkingDir: root,
        entryPoints: [path.join(root, bundle.entry)],
        outfile: path.join(stageDir, bundle.outfile),
        bundle: true,
        platform: 'node',
        format: bundle.format,
        target: bundle.target,
        external: bundle.external,
        metafile: true,
        logLevel: 'silent',
      });
      fs.writeFileSync(path.join(metafileDir, `${bundle.name}.json`), `${JSON.stringify(result.metafile)}\n`);
      for (const input of Object.keys(result.metafile.inputs)) inputs.add(input);
    } catch (error) {
      // The expected failure: the source code is wrong, and the source code is wrong.esbuild Throw the description of the location and give it to the caller for printing.
      return { ok: false, reason: `esbuild 打 ${bundle.name}（${bundle.entry}）失败：${error instanceof Error ? error.message : String(error)}` };
    }
  }
  return { ok: true, inputs: [...inputs].sort() };
}

export function writeShellManifest(options: { stageDir: string; config: BundleConfig; names: AppNames }): void {
  const { stageDir, config, names } = options;
  const dir = path.join(stageDir, 'app');
  fs.mkdirSync(dir, { recursive: true });
  const manifest = { name: names.name, productName: names.name, version: config.app.version, private: true, main: 'main.js' };
  fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

export function copyResources(options: { root: string; config: BundleConfig; stageDir: string }): { ok: true; copied: string[]; skipped: string[] } | { ok: false; reason: string } {
  const { root, config, stageDir } = options;
  const missing = config.copies.filter((item) => item.required && !fs.existsSync(path.join(root, item.from)));
  if (missing.length > 0) return { ok: false, reason: `必需的资源不在：${missing.map((item) => item.from).join('、')}（预构建应该生成它们）` };
  // Before you can copy the list of platforms, there's no absolute path in the package list; here, no one can call.
  const platform = checkPlatformManifest(root, config);
  if (!platform.ok) return platform;
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const item of config.copies) {
    const from = path.join(root, item.from);
    if (!fs.existsSync(from)) {
      skipped.push(item.to);
      continue;
    }
    const to = path.join(stageDir, item.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true, filter: (source) => path.basename(source) !== '.DS_Store' });
    copied.push(item.to);
  }
  return { ok: true, copied, skipped };
}

export async function extractRuntime(options: {
  config: BundleConfig;
  stageDir: string;
  nodeArchive: string;
  electronZip: string;
  nodeMember: string;
  nodeLicenseMember: string;
}): Promise<Outcome> {
  const { config, stageDir, nodeArchive, electronZip, nodeMember, nodeLicenseMember } = options;
  const node = await extractMembers({
    tar: config.tools.tar,
    archive: nodeArchive,
    extractions: [
      { member: nodeMember, dest: path.join(stageDir, 'node', 'bin', 'node') },
      { member: nodeLicenseMember, dest: path.join(stageDir, 'licenses', 'node-LICENSE') },
    ],
    scratch: path.join(stageDir, '.scratch-node'),
  });
  if (!node.ok) return node;
  // Electron The condensed cape is there.LICENSE and LICENSES.chromium.html (Issued)Chromium To bring them with them; tar Yes.zip.
  return extractMembers({
    tar: config.tools.tar,
    archive: electronZip,
    extractions: [
      { member: 'LICENSE', dest: path.join(stageDir, 'licenses', 'electron-LICENSE') },
      { member: 'LICENSES.chromium.html', dest: path.join(stageDir, 'licenses', 'electron-LICENSES.chromium.html') },
    ],
    scratch: path.join(stageDir, '.scratch-electron'),
  });
}

export interface StageInput {
  root: string;
  config: BundleConfig;
  names: AppNames;
  stageDir: string;
  metafileDir: string;
  nodeArchive: string;
  electronZip: string;
  nodeMember: string;
  nodeLicenseMember: string;
  runPrebuild: (step: PrebuildStep) => Promise<Outcome>;
}

export async function prepareStage(input: StageInput): Promise<{ ok: true; inputs: string[] } | { ok: false; reason: string }> {
  const { root, config, names, stageDir } = input;
  const missing = findMissingInputs({ root, config, nodeArchive: input.nodeArchive, electronZip: input.electronZip });
  if (missing.length > 0) return { ok: false, reason: `缺这些输入：\n  ${missing.join('\n  ')}` };
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  for (const step of config.prebuild) {
    const done = await input.runPrebuild(step);
    if (!done.ok) return done;
  }
  const bundled = await buildBundles({ root, config, stageDir, metafileDir: input.metafileDir });
  if (!bundled.ok) return bundled;
  writeShellManifest({ stageDir, config, names });
  const copied = copyResources({ root, config, stageDir });
  if (!copied.ok) return copied;
  const runtime = await extractRuntime({ config, stageDir, nodeArchive: input.nodeArchive, electronZip: input.electronZip, nodeMember: input.nodeMember, nodeLicenseMember: input.nodeLicenseMember });
  if (!runtime.ok) return runtime;
  return { ok: true, inputs: bundled.inputs };
}
