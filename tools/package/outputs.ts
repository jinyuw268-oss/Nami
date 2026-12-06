// Product (11 Section 9.3 step 8): zip (ditto), SHA256SUMS, build-info.json (Text-chain version, submission number, melting bit, to check:release Find the path to the input list.
import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile } from '../check/lib/json.js';
import type { AppNames, BundleConfig } from './config.js';
import { sha256File } from './download.js';
import type { Runner } from './inspect.js';
import type { FuseStates } from './fuses.js';

export async function zipApp(options: { ditto: string; app: string; zip: string; run: Runner }): Promise<{ ok: true } | { ok: false; reason: string }> {
  fs.rmSync(options.zip, { force: true });
  const result = await options.run(options.ditto, ['-c', '-k', '--sequesterRsrc', '--keepParent', options.app, options.zip]);
  if (result.code === 0) return { ok: true };
  fs.rmSync(options.zip, { force: true });
  return { ok: false, reason: `ditto 打 zip 失败（退出码 ${result.code}）：${result.stderr.trim()}` };
}

// One line: "Summary", two spaces, file name (relative)dir I'm not sure.shasum -a 256 -c Read the same format.
export async function writeSha256Sums(dir: string, files: readonly string[]): Promise<string> {
  const lines: string[] = [];
  for (const file of files) lines.push(`${await sha256File(path.join(dir, file))}  ${file}`);
  const target = path.join(dir, 'SHA256SUMS');
  fs.writeFileSync(target, `${lines.join('\n')}\n`);
  return target;
}

export function packageVersion(root: string, name: string): string | null {
  try {
    const version = readJsonFile(root, `node_modules/${name}/package.json`).value['version'];
    return typeof version === 'string' ? version : null;
  } catch {
    // Expected failure: Unpacked or not legal JSON, version null Don't let it get in the way.
    return null;
  }
}

export async function gitCommit(options: { git: string; root: string; run: Runner }): Promise<string | null> {
  const head = await options.run(options.git, ['-C', options.root, 'rev-parse', '--short', 'HEAD']);
  if (head.code !== 0) return null;
  const dirty = await options.run(options.git, ['-C', options.root, 'status', '--porcelain']);
  return `${head.stdout.trim()}${dirty.code === 0 && dirty.stdout.trim() !== '' ? '-dirty' : ''}`;
}

export interface BuildInfoInput {
  config: BundleConfig;
  names: AppNames;
  mode: 'local';
  electronVersion: string;
  nodeVersion: string;
  tools: Record<string, string | null>;
  commit: string | null;
  builtAt: string;
  fuses: FuseStates;
  app: string;
  zip: string;
  metafiles: string;
  bytes: number;
}

export function buildInfo(input: BuildInfoInput): Record<string, unknown> {
  return {
    schema: 1,
    mode: input.mode,
    appName: input.names.name,
    bundleId: input.names.bundleId,
    appVersion: input.config.app.version,
    electronVersion: input.electronVersion,
    nodeVersion: input.nodeVersion,
    tools: input.tools,
    commit: input.commit,
    builtAt: input.builtAt,
    fuses: input.fuses,
    app: input.app,
    zip: input.zip,
    metafiles: input.metafiles,
    bytes: input.bytes,
  };
}

export async function writeOutputs(options: {
  root: string;
  config: BundleConfig;
  names: AppNames;
  mode: 'local';
  app: string;
  outDir: string;
  metafiles: string;
  nodeVersion: string;
  fuses: FuseStates;
  bytes: number;
  run: Runner;
}): Promise<{ ok: true; zip: string; sums: string; info: string } | { ok: false; reason: string }> {
  const { root, config, names, outDir } = options;
  const zipName = `${names.name}.zip`;
  const zip = path.join(outDir, zipName);
  const zipped = await zipApp({ ditto: config.tools.ditto, app: options.app, zip, run: options.run });
  if (!zipped.ok) return zipped;
  const sums = await writeSha256Sums(outDir, [zipName]);
  const electronVersion = packageVersion(root, 'electron');
  if (electronVersion === null) return { ok: false, reason: 'node_modules 里没有 electron 包；先运行 npm ci' };
  const info = buildInfo({
    config,
    names,
    mode: options.mode,
    electronVersion,
    nodeVersion: options.nodeVersion,
    tools: { esbuild: packageVersion(root, 'esbuild'), packager: packageVersion(root, '@electron/packager'), fuses: packageVersion(root, '@electron/fuses') },
    commit: await gitCommit({ git: config.tools.git, root, run: options.run }),
    builtAt: new Date().toISOString(),
    fuses: options.fuses,
    app: path.relative(outDir, options.app),
    zip: zipName,
    metafiles: options.metafiles,
    bytes: options.bytes,
  });
  const infoFile = path.join(outDir, 'build-info.json');
  fs.writeFileSync(infoFile, `${JSON.stringify(info, null, 2)}\n`);
  return { ok: true, zip, sums, info: infoFile };
}
