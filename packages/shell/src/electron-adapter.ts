// Electron 的适配：把窗口宿主、系统对话框、打开外部链接接到 Electron 上。这里只做“一对一翻译”，决定都在别处：
// 窗口设置在 window-policy.ts，导航和外部链接的规则在 window-manager.ts，对话框的内容在 owner-confirm.ts 等。
// 自动测试不碰这个文件（不弹真窗口、不弹真对话框）；它由 H-3 的冒烟在真实应用里验证。
// 用到的 Electron 接口只在 macOS 上有的，要登记进 tools/check/electron-platform-apis.json（架构师同意）。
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
    // 页面不能要摄像头、麦克风、定位、通知等任何权限（11 第 9.6 节）。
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
      // 窗口标题由外壳控制：页面改 document.title 不影响窗口标题（SR-32、ST-1.12）。
      win.on('page-title-updated', (event) => event.preventDefault());
      win.on('closed', onClosed);
      return {
        load(url) {
          // 不等：加载失败只记一笔（不含地址），页面自己会显示断开。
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
      // 选择框没有 signal 选项：signal 触发后结果作废（调用方已经不要了），框本身由你关。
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
      // 不等：打开结果不影响外壳；失败（没有默认浏览器）只记一笔，不含地址。
      void shell.openExternal(href).catch(() => log.warn('没能用系统浏览器打开外部链接'));
    },
  };
}
