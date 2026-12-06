// npm run package -- --mode local ...（11 第 9.3 节）：
// 缺项检查 → verify → 暂存（预构建、esbuild、拷资源、取 Node 与许可证） → 拼包并签名（熔断位在签名之前） → 自检 → 产物 → check:release。
// 取压缩包不在这里做（npm run setup 的事）；这里只核对摘要，缺了就指路。release 档没做（Developer ID 签名与公证要用户在自己的终端做）。
import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile } from '../check/lib/json.js';
import { repoRoot } from '../check/lib/files.js';
import { buildHelper, helperHook } from '../helper/build.js';
import { resolveNodeRuntime } from '../setup/node-runtime.js';
import { assemble, loadPackager, writeEntitlementFiles, type PackagerFn } from './assemble.js';
import { parsePackageArgs, USAGE, type PackageArgs } from './args.js';
import { appNames, defaultDownloadDir, loadBundleConfig, type PrebuildStep } from './config.js';
import { sha256File } from './download.js';
import { resolveElectronZip } from './electron-zip.js';
import { run } from './exec.js';
import { inspectApp, type Runner } from './inspect.js';
import { checkPlatformManifest } from './platform-paths.js';
import { writeOutputs } from './outputs.js';
import { defaultPrebuild, findMissingInputs, prepareStage, type Outcome } from './stage.js';
import { withPrivateTmp } from './tmp.js';

export interface PackageDeps {
  run: Runner;
  verify: (root: string) => Promise<Outcome>;
  prebuild: (step: PrebuildStep) => Promise<Outcome>;
  packager: PackagerFn;
  /** 编译（或取缓存）辅助程序，返回 product-helper 的路径。 */
  buildHelper: (root: string) => Promise<string>;
  log: (line: string) => void;
}

async function defaultVerify(root: string): Promise<Outcome> {
  const result = await run(process.execPath, [path.join(root, 'tools', 'dist', 'verify', 'main.js')], { cwd: root });
  const last = result.stdout.trim().split('\n').pop() ?? '';
  return result.code === 0 ? { ok: true } : { ok: false, reason: `verify 没通过（退出码 ${result.code}）：${last}` };
}

function macosMinimum(root: string): { ok: true; value: string } | { ok: false; reason: string } {
  try {
    const value = readJsonFile(root, 'packaging/macos/toolchain.json').value['macosMinimum'];
    return typeof value === 'string' ? { ok: true, value } : { ok: false, reason: 'packaging/macos/toolchain.json 里没有 macosMinimum' };
  } catch (error) {
    // 预期失败：文件不在或不是合法的 JSON。
    return { ok: false, reason: `读不了 packaging/macos/toolchain.json：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function runPackage(args: PackageArgs, root: string, env: NodeJS.ProcessEnv, deps: PackageDeps): Promise<{ exit: number }> {
  const fail = (...lines: string[]): { exit: number } => {
    for (const line of lines) deps.log(line);
    return { exit: 1 };
  };
  if (args.mode === 'release') {
    return fail('release 档现在没做：Developer ID 签名和公证要用户在自己的终端做（11 第 2.3 节第 9 项），凭据只从那个终端的环境变量读。', '先出 local 档：npm run package -- --mode local');
  }
  const loaded = loadBundleConfig(root, args.config);
  if (!loaded.ok) return fail(`${args.config} 有问题：`, ...loaded.problems.map((line) => `  ${line}`));
  const { config } = loaded;
  const names = appNames(config, args.variant);
  if (!names.ok) return fail(names.reason);
  // 平台清单里的绝对路径：几分钟的 verify 之前就拦下（拷资源时还会再查一次，stage.ts）。
  const platform = checkPlatformManifest(root, config);
  if (!platform.ok) return fail(platform.reason);
  const minimum = macosMinimum(root);
  if (!minimum.ok) return fail(minimum.reason);
  let dir: string;
  if (args.downloadDir !== undefined) dir = path.resolve(root, args.downloadDir);
  else {
    const fallback = defaultDownloadDir(env);
    if (!fallback.ok) return fail(fallback.reason);
    dir = fallback.dir;
  }
  const electron = resolveElectronZip({ root, config, downloadDir: dir });
  if (!electron.ok) return fail(electron.reason);
  const node = resolveNodeRuntime(root);
  if (!node.ok) return fail(node.reason);
  const nodeArchive = path.join(dir, node.runtime.file);
  // 已有的压缩包再核对一次摘要（取回后被换过、被截断都能发现）；没有的在缺项检查里指路。
  for (const [label, file, sha256] of [['Electron', electron.zip.file, electron.zip.sha256], ['Node', nodeArchive, node.runtime.sha256]] as const) {
    if (!fs.existsSync(file)) continue;
    const actual = await sha256File(file);
    if (actual !== sha256) return fail(`${label} 压缩包 ${file} 的 SHA-256 是 ${actual}，要 ${sha256}；删掉它再运行 npm run setup`);
  }
  const missing = findMissingInputs({ root, config, nodeArchive, electronZip: electron.zip.file });
  if (missing.length > 0) return fail('缺这些输入，先备齐再打包：', ...missing.map((line) => `  ${line}`));

  if (args.skipVerify) deps.log('跳过 verify（--skip-verify）：这一次不是正式出包');
  else {
    deps.log('第 1 步：verify');
    const verified = await deps.verify(root);
    if (!verified.ok) return fail(verified.reason);
  }

  const outDir = path.resolve(root, args.out);
  const stageDir = path.join(root, 'out', `stage${names.names.suffix}`);
  const metafileDir = path.join(outDir, 'metafiles');
  fs.mkdirSync(outDir, { recursive: true });
  deps.log('第 2 至 5 步：暂存');
  const staged = await prepareStage({
    root,
    config,
    names: names.names,
    stageDir,
    metafileDir,
    nodeArchive,
    electronZip: electron.zip.file,
    nodeMember: node.runtime.member,
    nodeLicenseMember: node.runtime.licenseMember,
    runPrebuild: deps.prebuild,
  });
  if (!staged.ok) return fail(staged.reason);

  deps.log('第 6 步：辅助程序、拼包与签名');
  let helperBinary: string;
  try {
    helperBinary = await deps.buildHelper(root);
  } catch (error) {
    return fail(`辅助程序没编出来：${error instanceof Error ? error.message : String(error)}`, '看 helper/macos 的源文件；单独试：npm run helper:build');
  }
  const assembled = await withPrivateTmp(root, `pack${names.names.suffix}`, async (privateTmp) =>
    assemble(
      {
        config,
        names: names.names,
        stageDir,
        packagerOut: path.join(root, 'out', `packager${names.names.suffix}`),
        electronVersion: electron.zip.version,
        electronZipDir: path.dirname(electron.zip.file),
        privateTmp,
        macosMinimum: minimum.value,
        entitlementFiles: writeEntitlementFiles(path.join(privateTmp, 'entitlements'), config),
        afterCopyExtraResources: [helperHook(helperBinary, names.names.dotApp, config.layout.helper)],
        finalDir: outDir,
        mode: 'local',
      },
      deps.packager,
    ),
  );
  if (!assembled.ok) return fail(assembled.reason);

  deps.log('第 7 步：自检');
  const inspected = await inspectApp({ app: assembled.app, config, names: names.names, mode: 'local', macosMinimum: minimum.value, run: deps.run });
  if (inspected.problems.length > 0) return fail('成品自检没通过：', ...inspected.problems.map((line) => `  ${line}`));

  deps.log('第 8 步：产物');
  const written = await writeOutputs({
    root,
    config,
    names: names.names,
    mode: 'local',
    app: assembled.app,
    outDir,
    metafiles: path.relative(outDir, metafileDir),
    nodeVersion: node.runtime.version,
    fuses: inspected.facts.fuses,
    bytes: inspected.facts.bytes,
    run: deps.run,
  });
  if (!written.ok) return fail(written.reason);

  deps.log('第 9 步：check:release');
  const released = await deps.run(process.execPath, [path.join(root, 'tools', 'dist', 'check', 'release.js'), '--report', written.info]);
  deps.log(released.stdout.trimEnd());
  if (released.code !== 0) return fail(`check:release 退出码 ${released.code}`, released.stderr.trim());
  deps.log(`PACKAGE PASS mode=local app=${assembled.app} zip=${written.zip} bytes=${inspected.facts.bytes}`);
  return { exit: 0 };
}

async function main(): Promise<number> {
  const parsed = parsePackageArgs(process.argv.slice(2));
  if (!parsed.ok) {
    process.stderr.write(`${parsed.reason}\n${USAGE}\n`);
    return 2;
  }
  const loaded = await loadPackager();
  if (!loaded.ok) {
    process.stderr.write(`${loaded.reason}\n`);
    return 2;
  }
  const log = (line: string): void => void process.stdout.write(`${line}\n`);
  const result = await runPackage(parsed.args, repoRoot, process.env, {
    run,
    verify: defaultVerify,
    prebuild: (step) => defaultPrebuild(repoRoot, step),
    packager: loaded.packager,
    buildHelper,
    log,
  });
  return result.exit;
}

if (import.meta.main) process.exitCode = await main();
