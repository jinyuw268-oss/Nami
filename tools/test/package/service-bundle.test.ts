import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { array, boolean, encodePipeLine, NODE_REQUIRED_ARGS, object, optional, parseJson, parseServiceToShellLine, platformManifest, record, string, type ServiceToShell } from '@product/protocol';
import { repoRoot } from '../../check/lib/files.js';
import { buildHelper } from '../../helper/build.js';
import { loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { buildBundles, findMissingInputs } from '../../package/stage.js';
import { makeTempDir } from '../support.js';

// 本机服务的产品入口（K：packages/service/src/entry/main.ts）打成 service/service.mjs，放进应用包的 Contents/Resources/service/（11 第 9.2 节）。
// 这里不启动 Electron、不开窗口：用 Node 直接跑打好的单文件，看它认外壳给的参数、按裁决 的退出码退出。
// 外壳（packages/shell）发的参数在它的 launch.test.ts 里钉死；下面 SHELL_ARGS 与它是同一份写法，两边任何一边改了都会有测试变红。

function config(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

function serviceBundle(cfg: BundleConfig): BundleConfig['bundles'][number] {
  const found = cfg.bundles.find((bundle) => bundle.name === 'service');
  assert.ok(found, 'bundle.json 的 bundles 里没有 service');
  return found;
}

const PLATFORM_JSON = path.join(repoRoot, 'packaging', 'macos', 'platform.json');

test('[11-9.2] bundle.json 里有 service：入口是产品入口，产物是 service/service.mjs，与平台清单的 runtime.service 对得上', () => {
  const cfg = config();
  const bundle = serviceBundle(cfg);
  assert.equal(bundle.entry, 'packages/service/src/entry/main.ts');
  assert.equal(bundle.outfile, 'service/service.mjs');
  assert.equal(bundle.format, 'esm');
  assert.deepEqual(bundle.external, [], '本机服务不带外部依赖（node: 内置模块除外）：SQLite 用 node:sqlite');
  const parsed = parseJson(fs.readFileSync(PLATFORM_JSON, 'utf8'), platformManifest);
  assert.ok(parsed.ok);
  assert.equal(path.posix.join('Contents/Resources', bundle.outfile), parsed.value.runtime.service);
  assert.equal(path.posix.dirname(path.posix.join('Contents/Resources', bundle.outfile)), cfg.layout.service);
});

test('[11-9.2] 入口源文件在：缺输入检查里没有 service 的问题', () => {
  const problems = findMissingInputs({ root: repoRoot, config: config(), nodeArchive: PLATFORM_JSON, electronZip: PLATFORM_JSON });
  assert.equal(problems.some((line) => line.includes('service')), false, problems.join('\n'));
});

test('[Z-411] 页面目录：打包配置把界面的构建产物放到 layout.ui（Contents/Resources/ui）；出包前先构建界面', () => {
  const cfg = config();
  assert.equal(cfg.layout.ui, 'Contents/Resources/ui');
  const copy = cfg.copies.find((item) => item.from === 'packages/ui/dist-web');
  assert.ok(copy, 'copies 里没有界面的构建产物');
  assert.equal(path.posix.join('Contents/Resources', copy.to), cfg.layout.ui);
  assert.equal(copy.required, true);
  assert.ok(cfg.prebuild.some((step) => step.name === 'build:ui'));
});

let built: { stage: string; outfile: string; inputs: string[]; imports: string[] } | undefined;

// 外部引用从 esbuild 元数据文件的 outputs[*].imports 里取 external 的那些：在打包结果的文本里找 from "…"，会把数据里的 "from": "09:00" 也认成外部包。
const metafileSchema = object({
  outputs: record(object({ imports: array(object({ path: string(), external: optional(boolean()) }, { unknownKeys: 'ignore' })) }, { unknownKeys: 'ignore' })),
}, { unknownKeys: 'ignore' });

function externalImports(metafile: string): string[] {
  const parsed = parseJson(fs.readFileSync(metafile, 'utf8'), metafileSchema);
  assert.ok(parsed.ok, '元数据文件读不出来');
  return Object.values(parsed.value.outputs).flatMap((output) => output.imports.filter((item) => item.external === true).map((item) => item.path));
}

// 打在拼出来的应用包里（Contents/Resources/ 下，和平台清单的 runtime.service 对得上），并像真包一样放辅助程序：
// 本机服务按自己所在的位置推应用根，推不出来不启动，没有辅助程序 builtin.exec 起不来。
async function buildService(): Promise<{ stage: string; outfile: string; inputs: string[]; imports: string[] }> {
  if (built !== undefined) return built;
  const cfg = config();
  const bundle = serviceBundle(cfg);
  const app = path.join(makeTempDir('service-stage'), 'Product.app');
  const stage = path.join(app, 'Contents', 'Resources');
  fs.mkdirSync(path.join(app, 'Contents', 'Helpers'), { recursive: true });
  fs.symlinkSync(await buildHelper(repoRoot), path.join(app, 'Contents', 'Helpers', 'product-helper'));
  const metafileDir = makeTempDir('service-meta');
  const result = await buildBundles({ root: repoRoot, config: { ...cfg, bundles: [bundle] }, stageDir: stage, metafileDir });
  assert.ok(result.ok, JSON.stringify(result));
  const outfile = path.join(stage, bundle.outfile);
  built = { stage, outfile, inputs: result.inputs, imports: externalImports(path.join(metafileDir, `${bundle.name}.json`)) };
  return built;
}

test('[SR-82] 打出来的 service.mjs：输入里没有 packages/testkit/、tools/，外部引用只有 node: 内置模块', async () => {
  const out = await buildService();
  assert.ok(fs.existsSync(out.outfile));
  assert.deepEqual(out.inputs.filter((input) => input.startsWith('packages/testkit/') || input.startsWith('tools/')), []);
  assert.ok(out.imports.length > 0 && out.imports.every((name) => name.startsWith('node:')), `外部引用：${out.imports.join('、')}`);
  assert.ok(out.inputs.includes('packages/service/src/entry/main.ts'));
});

// ——— 真起一个进程（只有 Node，没有 Electron，没有窗口）———

const SHELL_ARGS = (dataDir: string, manifest: string, uiDir: string): string[] => ['--data-dir', dataDir, '--mode', 'desktop', '--platform-manifest', manifest, '--ui-dir', uiDir];

// 外壳交的页面目录：应用包里的 Contents/Resources/ui，这里造一个只有 index.html 的替身。
function makeUiDir(): string {
  const dir = makeTempDir('service-ui');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ui</title>\n');
  return dir;
}

interface Run {
  child: ChildProcessWithoutNullStreams;
  lines: ServiceToShell[];
  stderr: string[];
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  waitFor(type: ServiceToShell['type'], ms?: number): Promise<ServiceToShell>;
}

// HOME 换成临时目录：本机服务启动时在沙箱里起登录 shell 取环境（06 第 3.4 节），不让它读你自己的 shell 配置。
function launch(script: string, args: readonly string[]): Run {
  const env = { PATH: process.env['PATH'] ?? '', HOME: makeTempDir('service-home') };
  const child = spawn(process.execPath, [...NODE_REQUIRED_ARGS, script, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env });
  const lines: ServiceToShell[] = [];
  const stderr: string[] = [];
  const waiters: Array<() => void> = [];
  let pending = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text: string) => {
    pending += text;
    for (let at = pending.indexOf('\n'); at >= 0; at = pending.indexOf('\n')) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      const parsed = parseServiceToShellLine(line);
      assert.ok(parsed.ok, `管道上的一行不合格：${line.length} 个字符`);
      lines.push(parsed.value);
      for (const wake of waiters.splice(0)) wake();
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text: string) => stderr.push(text));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on('close', (code, signal) => {
      for (const wake of waiters.splice(0)) wake();
      resolve({ code, signal });
    });
  });
  const waitFor = async (type: ServiceToShell['type'], ms = 30_000): Promise<ServiceToShell> => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = lines.find((line) => line.type === type);
      if (hit !== undefined) return hit;
      const left = deadline - Date.now();
      assert.ok(left > 0, `${ms} 毫秒内没等到 ${type}；已收到 ${lines.map((line) => line.type).join('、')}；stderr：${stderr.join('').slice(0, 400)}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };
  return { child, lines, stderr, exited, waitFor };
}

async function finish(run: Run): Promise<void> {
  if (run.child.exitCode === null && run.child.signalCode === null) run.child.kill('SIGKILL');
  await run.exited;
}

test('[Z-388] 参数不对：退出码 2，管道上有 failed（bad_arguments）', async () => {
  const { outfile } = await buildService();
  const run = launch(outfile, ['--no-such-option', 'x']);
  try {
    const end = await run.exited;
    assert.equal(end.code, 2);
    const failed = run.lines.find((line) => line.type === 'failed');
    assert.equal(failed?.type === 'failed' ? failed.code : undefined, 'bad_arguments');
  } finally {
    await finish(run);
  }
});

test('[Z-388] 缺 --data-dir：同样是退出码 2', async () => {
  const { outfile } = await buildService();
  const run = launch(outfile, ['--mode', 'desktop']);
  try {
    assert.equal((await run.exited).code, 2);
  } finally {
    await finish(run);
  }
});

test('[Z-411] 页面目录不存在：退出码 2，failed 的码是 bad_arguments（--ui-dir 是 08 第 9.3 节的必填项，给了就查）', async () => {
  const { outfile } = await buildService();
  const gone = path.join(makeTempDir('service-ui-gone'), 'none');
  const run = launch(outfile, SHELL_ARGS(makeTempDir('service-data-noui'), PLATFORM_JSON, gone));
  try {
    assert.equal((await run.exited).code, 2);
    const failed = run.lines.find((line) => line.type === 'failed');
    assert.equal(failed?.type === 'failed' ? failed.code : undefined, 'bad_arguments');
  } finally {
    await finish(run);
  }
});

test('[Z-388] 桌面模式下标准输入一上来就关了（没有 boot 行）：退出码 1，failed 的码是 boot_secret_missing', async () => {
  const { outfile } = await buildService();
  const dataDir = makeTempDir('service-data-noboot');
  const run = launch(outfile, SHELL_ARGS(dataDir, PLATFORM_JSON, makeUiDir()));
  try {
    run.child.stdin.end();
    const end = await run.exited;
    assert.equal(end.code, 1);
    const failed = run.lines.find((line) => line.type === 'failed');
    assert.equal(failed?.type === 'failed' ? failed.code : undefined, 'boot_secret_missing');
  } finally {
    await finish(run);
  }
});

test('[Z-388] 外壳的参数加 boot 行：starting、ready（桌面模式）、components，再收到 stop 以退出码 0 退出；ready 行里没有登录码', async () => {
  const { outfile } = await buildService();
  const dataDir = makeTempDir('service-data-ok');
  const run = launch(outfile, SHELL_ARGS(dataDir, PLATFORM_JSON, makeUiDir()));
  try {
    run.child.stdin.write(`${encodePipeLine({ type: 'boot', v: 1, bootSecret: `lgc_${'A'.repeat(43)}` })}`);
    const ready = await run.waitFor('ready');
    assert.equal(ready.type === 'ready' ? ready.mode : undefined, 'desktop');
    assert.equal(ready.type === 'ready' && ready.port > 0, true);
    assert.equal(ready.type === 'ready' ? ready.pid : undefined, run.child.pid);
    assert.equal('firstLoginCode' in ready, false);
    await run.waitFor('components');
    assert.ok(fs.existsSync(dataDir), '数据目录在');
    // 页面目录交过去了：回环地址上 GET / 拿到那份 index.html（08 第 6.2 节 static.get；只连本机，没有窗口）。
    const page = await fetch(`http://127.0.0.1:${ready.type === 'ready' ? ready.port : 0}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>ui<\/title>/);
    run.child.stdin.write(encodePipeLine({ type: 'stop', reason: 'user', graceMs: 2000 }));
    const end = await run.exited;
    assert.equal(end.code, 0);
    assert.ok(run.lines.some((line) => line.type === 'stopping'));
  } finally {
    await finish(run);
  }
});

// ——— file-worker（06 第 3.2 节：随应用发布的文件工作进程脚本；：源文件是 entry/main.ts）———

test('[Z-401] bundle.json 里有 file-worker：入口是 entry/main.ts，产物放在 layout.service 目录下，打出来的单文件只引用 node: 内置模块、不带测试替身', async () => {
  const cfg = config();
  const bundle = cfg.bundles.find((item) => item.name === 'file-worker');
  assert.ok(bundle, 'bundle.json 的 bundles 里没有 file-worker');
  assert.equal(bundle.entry, 'packages/plugins/exec/src/file-worker/entry/main.ts');
  assert.equal(bundle.outfile, 'service/file-worker.mjs');
  assert.deepEqual(bundle.external, []);
  assert.equal(path.posix.dirname(path.posix.join('Contents/Resources', bundle.outfile)), cfg.layout.service);
  const metafileDir = makeTempDir('file-worker-meta');
  const result = await buildBundles({ root: repoRoot, config: { ...cfg, bundles: [bundle] }, stageDir: makeTempDir('file-worker-stage'), metafileDir });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.inputs.filter((input) => input.startsWith('packages/testkit/') || input.startsWith('tools/')), []);
  const names = externalImports(path.join(metafileDir, `${bundle.name}.json`));
  assert.ok(names.every((name) => name.startsWith('node:')), `外部引用：${names.join('、')}`);
});
