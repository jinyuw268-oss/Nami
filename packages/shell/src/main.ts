// 外壳的入口（打包时 esbuild 打成 app/main.js，electron 不打进去：bundle.json 的 bundles）。
// 顺序：读平台清单 → ready 之前改路径 → 等 ready → 启动本机服务、开窗口（app-start.ts 固定了这个顺序，有测试）。
// 数据目录：`--data-dir <绝对路径>`；没给就用 Electron 本来的应用数据目录加应用名（暂定，待 00 第 3.7 节写明，见交付说明）。
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog } from 'electron';
import { parseJson, platformManifest, type PlatformManifest } from '@product/protocol';
import { bootShell } from './app-start.js';
import { createDialogs, createExternalOpener, createWindowHost } from './electron-adapter.js';
import { defaultUiDir, serviceLaunchSpec } from './launch.js';
import { FileLogSink, createShellLog } from './log-file.js';
import { registerMacosActivation } from './platform/macos.js';
import { createRealTimers, realClock, realLauncher, realRandom } from './real.js';
import { Shell } from './shell.js';

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function readManifest(file: string): ReturnType<typeof parseJson<PlatformManifest>> {
  return parseJson(fs.readFileSync(file, 'utf8'), platformManifest);
}

async function main(): Promise<void> {
  const productName = app.getName();
  // 应用根目录 = .app（bundle.json 的 layout 都相对它）；--app-root 给开发运行用。
  const appRoot = argValue('--app-root') ?? path.resolve(process.resourcesPath, '..', '..');
  const manifestPath = argValue('--platform-manifest') ?? path.join(process.resourcesPath, 'platform.json');
  const checked = readManifest(manifestPath);
  if (!checked.ok) throw new Error(`平台清单不合格：${checked.issues.map((issue) => issue.path).join('、')}`);
  const manifest = checked.value;
  // 页面目录：打包后是 Contents/Resources/ui；开发运行用 --ui-dir 给（dev:shell 替你填界面包的构建产物目录）。
  const uiDir = argValue('--ui-dir') ?? defaultUiDir(process.resourcesPath);
  const dataDir = argValue('--data-dir') ?? path.join(app.getPath('appData'), productName);
  const timers = createRealTimers();
  const dialogs = createDialogs();
  await bootShell({
    app, dataDir,
    makeDir: (dir) => fs.mkdirSync(dir, { recursive: true, mode: 0o700 }),
    build: (paths) => {
      const log = createShellLog({ clock: realClock, sink: new FileLogSink(paths.logs) });
      const shell = new Shell({
        clock: realClock, timers, launcher: realLauncher, random: realRandom, log, dialogs, productName,
        windowHost: createWindowHost(log), opener: createExternalOpener(log),
        launchSpec: () => serviceLaunchSpec({
          nodePath: path.resolve(appRoot, manifest.runtime.node), servicePath: path.resolve(appRoot, manifest.runtime.service),
          dataDir, platformManifestPath: manifestPath, uiDir, env: process.env,
        }),
        quitApp: () => app.exit(0),
      });
      // 关掉最后一个窗口不退出（macOS 习惯）；点图标回来（macOS 才有的事件，写在 platform/macos.ts）；退出走 stop 收尾。
      app.on('window-all-closed', () => undefined);
      registerMacosActivation(app, () => shell.activate());
      app.on('before-quit', (event) => {
        if (shell.state.kind === 'stopped') return;
        event.preventDefault();
        void shell.quit('user'); // 不等：退出完成时由 quitApp 真正退出
      });
      process.on('SIGTERM', () => void shell.quit('signal')); // 不等：同上
      return shell;
    },
  });
}

// 不等：失败走下面的回调（弹一个错误框后退出），成功就一直跑到退出。
void main().catch((error: unknown) => {
  dialog.showErrorBox('启动失败', error instanceof Error ? error.message : '未知错误');
  app.exit(1);
});
