// Electron Fitness: connect window host, system dialogue box, open external link Electron Go. Here's "one-on-one translation" and the decisions are all over the place:
// Window set in window-policy.ts, the rules for navigation and external links are window-manager.ts, the contents of the dialogue box are in owner-confirm.ts Wait.
// Automatic testing does not touch this file (no-fired windows, no-fired dialogue box); it is by H-3 The smoke is verified in the real application.
// I used it.Electron Interface only macOS Yes, I do. I need to sign in.tools/check/electron-platform-apis.json (Adviser agrees)
import { BrowserWindow, dialog, session, shell } from 'electron';
import type { ShellLog } from './deps.js';
import type { AlertSpec, ConfirmAnswer, ConfirmSpec, Dialogs, PickFolderSpec } from './dialogs.js';
import type { ExternalOpener, ShellWindow, WindowHost, WindowSpec } from './window-manager.js';

const WINDOW_WIDTH = 1280;
const WINDOW_HEIGHT = 820;

function parentWindow(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? undefined;
}

export function createWindowHost(log: ShellLog): WindowHost {
  const configured = new Set<string>();
  const hardenSession = (partition: string): void => {
    if (configured.has(partition)) return;
    configured.add(partition);
    const target = session.fromPartition(partition);
    // Pages cannot be subject to any access to cameras, microphones, positioning, notification, etc. (11 Section 9.6).
    target.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    target.setPermissionCheckHandler(() => false);
  };
  return {
    create(spec: WindowSpec, onClosed: () => void): ShellWindow {
      hardenSession(spec.partition);
      const win = new BrowserWindow({
        width: WINDOW_WIDTH, height: WINDOW_HEIGHT, title: spec.title,
        webPreferences: { ...spec.webPreferences, partition: spec.partition },
      });
      const guard = (event: { preventDefault(): void }, url: string): void => {
        if (spec.allowNavigation(url)) return;
        event.preventDefault();
        spec.onBlocked(url);
      };
      win.webContents.on('will-navigate', guard);
      win.webContents.on('will-redirect', guard);
      win.webContents.setWindowOpenHandler(({ url }) => {
        spec.onBlocked(url);
        return { action: 'deny' };
      });
      // Window title controlled by shell: Page change document.title Do not affect window title (SR-32, ST-1.12).
      win.on('page-title-updated', (event) => event.preventDefault());
      win.on('closed', onClosed);
      return {
        load(url) {
          // Different: The loading failed only in one (without address) and the page itself shows a disconnect.
          void win.loadURL(url).catch(() => log.warn('窗口加载没有成功'));
        },
        setTitle(title) {
          if (!win.isDestroyed()) win.setTitle(title);
        },
        focus() {
          if (win.isDestroyed()) return;
          if (win.isMinimized()) win.restore();
          win.focus();
        },
      };
    },
  };
}

export function createDialogs(): Dialogs {
  return {
    async confirm(spec: ConfirmSpec, signal: AbortSignal): Promise<ConfirmAnswer | undefined> {
      const options = {
        type: 'question' as const, title: spec.title, message: spec.title, detail: spec.paragraphs.join('\n\n'),
        buttons: [spec.confirmLabel, spec.cancelLabel], defaultId: spec.defaultButton === 'confirm' ? 0 : 1, cancelId: 1, noLink: true, signal,
        ...(spec.acknowledgeLabel === undefined ? {} : { checkboxLabel: spec.acknowledgeLabel, checkboxChecked: false }),
      };
      const parent = parentWindow();
      const result = parent === undefined ? await dialog.showMessageBox(options) : await dialog.showMessageBox(parent, options);
      if (signal.aborted) return undefined;
      return { button: result.response === 0 ? 'confirm' : 'cancel', acknowledged: result.checkboxChecked };
    },
    async pickFolder(spec: PickFolderSpec, signal: AbortSignal): Promise<readonly string[] | null> {
      const properties: ('openDirectory' | 'multiSelections' | 'createDirectory')[] = ['openDirectory', 'createDirectory'];
      if (spec.multiple) properties.push('multiSelections');
      const options = { title: spec.title, properties };
      const parent = parentWindow();
      // Selection box not available signal Options: signal The trigger is disabled, and you turn the box off.
      const result = parent === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
      if (signal.aborted || result.canceled) return null;
      return result.filePaths;
    },
    async alert(spec: AlertSpec): Promise<number> {
      const result = await dialog.showMessageBox({
        type: 'warning', title: spec.title, message: spec.title, detail: spec.message, buttons: [...spec.buttons],
        defaultId: spec.defaultIndex, cancelId: spec.buttons.length - 1, noLink: true,
      });
      return result.response;
    },
  };
}

export function createExternalOpener(log: ShellLog): ExternalOpener {
  return {
    open(href) {
      // Different: Opening does not affect the shell; failure (no default browser) only takes one note, without address.
      void shell.openExternal(href).catch(() => log.warn('没能用系统浏览器打开外部链接'));
    },
  };
}
