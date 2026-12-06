// 浏览器环境（2026-11-12）：界面里唯一直接碰浏览器的时间、定时器、随机数、地址、存储、渲染根的文件
// 只导出给 startApp 注入的东西（browserDeps）；别的文件不许直接碰（check:injected、check:uiclock 兜着）。
// 位置说明：裁决写的是 packages/ui/src/browserEnv.ts，但 check:uiclock（CR-24）只许 src/clock/ 下出现 setTimeout 与
// requestAnimationFrame，那份清单没有豁免，所以放在 clock/ 里；路径与裁决不同，待架构师确认。
// 页面对象（window）整个由调用方传进来，测试用假的；只有 performance、setTimeout、crypto.getRandomValues 三样直接用全局，
// 它们是 injected.json 里登记的三条豁免。
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createApiClient, type ApiClient, type ClientClock, type CredentialStore } from '@product/client';
import { makeId, type CommandId, type EpochMs, type MessageId, type TaskId } from '@product/protocol';
import type { AppDeps } from '../main.js';
import type { DisplayStateProbe } from '../probe/probe.js';
import type { KeyValueStorage } from '../store/persist.js';
import type { FragmentPort } from '../store/store.js';
import { formatClockTime } from '../text/format.js';
import type { ClockEnv } from './frameClock.js';

/** startApp 要的那一份里，除了推算模型以外的全部（推算模型由入口给）。 */
export type BrowserDeps = Omit<AppDeps<unknown>, 'world' | 'probe'> & {
  readonly env: ClockEnv;
  /** 把探针挂到 globalThis.__displayStateProbe（07 第 15.3 节）；入口把它和推算模型一起交给 startApp 的 probe。 */
  readonly exposeProbe: (probe: DisplayStateProbe) => void;
};

/** 页面对象里用到的那一小部分；真实的 window 满足它。 */
export interface BrowserWindow {
  readonly document: {
    readonly visibilityState: string;
    getElementById(id: string): RootContainer | null;
    addEventListener(type: 'visibilitychange', fn: () => void): void;
    removeEventListener(type: 'visibilitychange', fn: () => void): void;
  };
  readonly location: { readonly hash: string; readonly pathname: string; readonly search: string };
  readonly history: { replaceState(data: unknown, unused: string, url: string): void };
  readonly localStorage: KeyValueStorage;
  readonly sessionStorage: KeyValueStorage;
  addEventListener(type: 'hashchange', fn: () => void): void;
  removeEventListener(type: 'hashchange', fn: () => void): void;
  requestAnimationFrame(fn: (time: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  /** 显示状态导出挂在这里（只在地址片段带 probe=1 时）。 */
  __displayStateProbe?: DisplayStateProbe;
}

/** 页面里放根的元素；真实的是 HTMLElement，这里只要求它是个节点。 */
export interface RootContainer { readonly nodeType: number }

export type MakeRoot = (container: RootContainer) => { render(node: ReactElement): void };

// 真实的 createRoot 要 Element；#root 一定是元素（index.html 里的 div），这里把节点收窄成它。
const realRoot: MakeRoot = (container) => createRoot(container as Element);

export function browserClockEnv(win: BrowserWindow): ClockEnv {
  return {
    // 本页面的单调时间：页面起点的系统时间加上单调计时；系统时间被改了也不会倒退。
    localNow: () => performance.timeOrigin + performance.now(),
    requestFrame: (fn) => win.requestAnimationFrame(() => { fn(); }),
    cancelFrame: (handle) => { win.cancelAnimationFrame(handle); },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => { clearTimeout(handle); },
    isVisible: () => win.document.visibilityState === 'visible',
    onVisibilityChange(fn) {
      win.document.addEventListener('visibilitychange', fn);
      return () => { win.document.removeEventListener('visibilitychange', fn); };
    },
  };
}

/** 系统随机数；页面里没有别的随机源。每个数取 32 位，除以 2^32，落在 [0, 1)。 */
export function secureRandom(): { next(): number } {
  return {
    next() {
      const word = new Uint32Array(1);
      crypto.getRandomValues(word);
      return (word[0] ?? 0) / 4_294_967_296;
    },
  };
}

export function fragmentPort(win: BrowserWindow): FragmentPort {
  return {
    read: () => win.location.hash,
    // replaceState：不往历史里堆条目，登录码抹掉后也不会留在“后退”里；它不触发 hashchange，所以只有外部改动才通知。
    write(hash) { win.history.replaceState(null, '', `${win.location.pathname}${win.location.search}${hash}`); },
    onChange(fn) {
      win.addEventListener('hashchange', fn);
      return () => { win.removeEventListener('hashchange', fn); };
    },
  };
}

// 隐私模式等情况下，读 localStorage 属性本身就会抛安全错误：取不到就当没有。
function storageOrUndefined(get: () => KeyValueStorage): KeyValueStorage | undefined {
  try {
    return get();
  } catch (error) {
    // 预期失败：浏览器不让这个页面用存储；界面偏好只留在内存里，登录会话只在这一页里有效。
    if (error instanceof DOMException) return undefined;
    throw error;
  }
}

const TOKEN_KEY = 'product.session';

/** 桌面窗口的会话凭据放 sessionStorage（08 第 9.4 节）；没法用存储时只留在内存里。 */
function credentialStore(win: BrowserWindow): CredentialStore {
  let memory: string | null = null;
  const session = (): KeyValueStorage | undefined => storageOrUndefined(() => win.sessionStorage);
  return {
    get: () => session()?.getItem(TOKEN_KEY) ?? memory,
    set(token) {
      memory = token;
      session()?.setItem(TOKEN_KEY, token);
    },
    clear() {
      memory = null;
      session()?.removeItem(TOKEN_KEY);
    },
  };
}

export function browserDeps(win: BrowserWindow = window, makeRoot: MakeRoot = realRoot): BrowserDeps {
  const env = browserClockEnv(win);
  const random = secureRandom();
  const credentials = credentialStore(win);
  // 命令编号的时间部分用本页面的时间（只要求同一前缀下大致有序，不要求等于服务器时间）。
  const newCommandId = (): CommandId => makeId('cmd', Math.floor(env.localNow()), random);
  const newTaskId = (): TaskId => makeId('tsk', Math.floor(env.localNow()), random);
  const newMessageId = (): MessageId => makeId('msg', Math.floor(env.localNow()), random);
  const local: KeyValueStorage | undefined = storageOrUndefined(() => win.localStorage);
  let root: ReturnType<MakeRoot> | undefined;
  return {
    env,
    exposeProbe(probe) { win.__displayStateProbe = probe; },
    newCommandId,
    newTaskId,
    newMessageId,
    fragment: fragmentPort(win),
    ...(local === undefined ? {} : { storage: local }),
    formatTime: (at: EpochMs) => formatClockTime(at),
    createClient: (clock: ClientClock): ApiClient => createApiClient({ credentials, clock, newCommandId, random }),
    render(element) {
      if (root === undefined) {
        const container = win.document.getElementById('root');
        if (container === null) throw new TypeError('页面里没有 #root 元素（index.html 由 build:ui 生成，不该缺）');
        root = makeRoot(container);
      }
      root.render(element);
    },
  };
}
