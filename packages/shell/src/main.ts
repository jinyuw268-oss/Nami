// The entrance to the shell (when packed)esbuild Done.app/main.js, electron No, no, no, no, no.bundle.json It's...bundles).
// Order: Read the list of platforms ready Before rerouting, wait ready• Start the service, open the window (app-start.ts I've got a set order.
// Data catalogue: `-data-dir < absolute path '; useful if not given Electron Original application data catalogue with application name (tentative, to be specified in section 3.7, see delivery notes).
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
  // Apply root directory =..app (bundle.json It's...layout and all of them are relative to it, app-root For development operations.
  const appRoot = argValue('--app-root') ?? path.resolve(process.resourcesPath, '..', '..');
  const manifestPath = argValue('--platform-manifest') ?? path.join(process.resourcesPath, 'platform.json');
  const checked = readManifest(manifestPath);
  if (!checked.ok) throw new Error(`平台清单不合格：${checked.issues.map((issue) => issue.path).join('、')}`);
  const manifest = checked.value;
  // Page Directory:After packing. Contents/Resources/ui;development of running--ui-dir Here.dev:shell The building catalogue for your bread.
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
      // Turn off the last window and do not quit (macOS used to; dot icon back (macOS It's just an event. It's written here.platform/macos.ts;out of the way stop End of the line.
      app.on('window-all-closed', () => undefined);
      registerMacosActivation(app, () => shell.activate());
      app.on('before-quit', (event) => {
        if (shell.state.kind === 'stopped') return;
        event.preventDefault();
        void shell.quit('user'); // Different: by exit completed by quitApp Really quit.
      });
      process.on('SIGTERM', () => void shell.quit('signal')); // Different: Idem
      return shell;
    },
  });
}

// The difference is: failure goes down the back.
void main().catch((error: unknown) => {
  dialog.showErrorBox('启动失败', error instanceof Error ? error.message : '未知错误');
  app.exit(1);
});
