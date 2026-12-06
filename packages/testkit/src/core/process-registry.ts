// processRegistry（11 第 4.2 节）：测试启动的进程都登记在这里，测试结束时必须都已退出，否则测试失败。
// 用法：spawn 之后 processRegistry.add(child, '名字')；测试末尾（或 afterEach 里）processRegistry.assertAllExited()。
import type { ChildProcess } from 'node:child_process';

interface Entry { readonly label: string; readonly child: ChildProcess }

const exited = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null;

class ProcessRegistry {
  #entries: Entry[] = [];

  add<P extends ChildProcess>(child: P, label: string): P {
    const entry: Entry = { label, child };
    const forget = (): void => {
      this.#entries = this.#entries.filter((other) => other !== entry);
    };
    this.#entries.push(entry);
    child.once('exit', forget);
    // 没启动起来（没有进程号）的不算还在跑。
    child.once('error', () => {
      if (child.pid === undefined) forget();
    });
    return child;
  }

  running(): { label: string; pid: number | undefined }[] {
    return this.#entries.filter((entry) => !exited(entry.child)).map((entry) => ({ label: entry.label, pid: entry.child.pid }));
  }

  /** 还有没退出的：先 SIGKILL 收掉，再抛错列出名字和进程号。 */
  assertAllExited(): void {
    const left = this.#entries.filter((entry) => !exited(entry.child));
    if (left.length === 0) return;
    for (const entry of left) entry.child.kill('SIGKILL');
    const names = left.map((entry) => `${entry.label}（进程号 ${String(entry.child.pid)}）`).join('、');
    throw new Error(`测试结束时还有进程没退出，已强制结束：${names}`);
  }
}

export const processRegistry = new ProcessRegistry();
