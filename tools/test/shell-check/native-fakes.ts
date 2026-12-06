// 真点原生框那几个测试共用的假驱动：find --app 按应用回窗口（照驱动 find 的输出形状），dialog-press、press 按脚本回。
import type { DriverCall } from '../../shell-check/native.js';

export interface FakeWindow {
  readonly title?: string;
  readonly sheets?: number;
  readonly texts?: readonly string[];
  readonly buttons?: readonly string[];
  /** 密码输入框的个数。 */
  readonly secure?: number;
}

/** 照驱动 find 的输出造一份：每个节点一条（进程号、窗口标题、节点）。 */
export function findReply(pid: number, windows: readonly FakeWindow[]): Record<string, unknown> {
  const matches = windows.flatMap((window) => {
    const at = (node: Record<string, unknown>): Record<string, unknown> => ({ pid, window: window.title ?? null, node });
    return [
      at(window.title === undefined || window.title === '' ? { role: 'AXWindow' } : { role: 'AXWindow', title: window.title }),
      ...Array.from({ length: window.sheets ?? 0 }, () => at({ role: 'AXSheet' })),
      ...(window.texts ?? []).map((value) => at({ role: 'AXStaticText', value })),
      ...(window.buttons ?? []).map((title) => at({ role: 'AXButton', title })),
      ...Array.from({ length: window.secure ?? 0 }, () => at({ role: 'AXTextField', subrole: 'AXSecureTextField' })),
    ];
  });
  return { ok: true, count: matches.length, matches };
}

export function promptWindow(text: string, buttons: readonly string[] = ['不允许', '好'], secure = 0): FakeWindow {
  return { texts: [text], buttons, secure };
}

/**
 * windowsOf(app, round)：第 round 次（从 0 数）find --app <app> 时它有哪些窗口；undefined 表示这个应用没在跑（照驱动回 app_not_running）。
 * 别的命令（dialog-press、press、status）照 presses 回。记下每次调用的参数。
 */
export function fakeDriver(
  windowsOf: (app: string, round: number) => readonly FakeWindow[] | undefined,
  presses: (args: readonly string[]) => Record<string, unknown> = () => ({ ok: true }),
): { call: DriverCall; calls: string[][] } {
  const calls: string[][] = [];
  const rounds = new Map<string, number>();
  const call: DriverCall = (args) => {
    calls.push([...args]);
    if (args[0] === 'find') {
      const app = args[2] ?? '';
      const round = rounds.get(app) ?? 0;
      rounds.set(app, round + 1);
      const windows = windowsOf(app, round);
      if (windows === undefined) return Promise.resolve({ code: 2, json: { ok: false, code: 'app_not_running' } });
      return Promise.resolve({ code: 0, json: findReply(/^\d+$/.test(app) ? Number(app) : 500, windows) });
    }
    const json = presses(args);
    return Promise.resolve({ code: json['ok'] === false ? 2 : 0, json });
  };
  return { call, calls };
}
