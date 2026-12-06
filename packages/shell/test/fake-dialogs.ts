// 假的系统对话框和假的服务句柄（本人确认、选文件夹、提示框的测试用）。不弹真对话框。
import type { ShellToService } from '@product/protocol';
import type { AlertSpec, ConfirmAnswer, ConfirmSpec, Dialogs, PickFolderSpec } from '../src/dialogs.js';
import type { LoginCodeGrant } from '../src/service-run.js';
import type { ServiceHandle } from '../src/supervisor.js';

/** 假的服务句柄：记下写给服务的消息；accepting=false 时模拟“服务已经没了，写不进去”。 */
export class FakeService implements ServiceHandle {
  readonly sent: ShellToService[] = [];
  accepting = true;
  send(message: ShellToService): boolean {
    if (!this.accepting) return false;
    this.sent.push(message);
    return true;
  }
  mintLoginCode(): Promise<LoginCodeGrant> {
    return Promise.reject(new Error('测试里没用到'));
  }
}

interface PendingConfirm { spec: ConfirmSpec; signal: AbortSignal; answer(value: ConfirmAnswer | undefined): void; fail(): void }
interface PendingPick { spec: PickFolderSpec; signal: AbortSignal; answer(value: readonly string[] | null): void; fail(): void }

/** 假的系统对话框：弹出时只是登记，由测试决定“你点了什么”。signal 触发时按真实现的约定关掉并返回空结果。 */
export class FakeDialogs implements Dialogs {
  readonly confirms: PendingConfirm[] = [];
  readonly picks: PendingPick[] = [];
  readonly alerts: { spec: AlertSpec; press(index: number): void; fail(): void }[] = [];

  alert(spec: AlertSpec): Promise<number> {
    return new Promise((resolve, reject) => {
      this.alerts.push({ spec, press: resolve, fail: () => reject(new Error('提示框坏了')) });
    });
  }

  confirm(spec: ConfirmSpec, signal: AbortSignal): Promise<ConfirmAnswer | undefined> {
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(undefined));
      this.confirms.push({ spec, signal, answer: resolve, fail: () => reject(new Error('对话框坏了')) });
    });
  }

  pickFolder(spec: PickFolderSpec, signal: AbortSignal): Promise<readonly string[] | null> {
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(null));
      this.picks.push({ spec, signal, answer: resolve, fail: () => reject(new Error('选择框坏了')) });
    });
  }
}

/** 让已经排队的 Promise 回调跑完。 */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}
