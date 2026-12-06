// 第二层：专用浏览器（06 第 5 节；动作类型全文在 06b 第 13 节）。网页内容一律标为不可信，由 04 包装后交给模型。
import type { AgentId, BlobRef, LiveFrame } from '@product/protocol';
import type { ActionContext, ComputerSession, ForwardedInput } from './computer.js';

export interface PageSnapshot {
  snapshotId: string;
  /** 生成时的动作纪元。 */
  epoch: number;
  url: string;
  title: string;
  tabs: { tabId: string; url: string; title: string; active: boolean }[];
  dialog?: { kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string };
  /** 最多 300 个可操作元素。 */
  elements: {
    /** 例如 e12；跨源框架里的写成 f2:e5。 */
    ref: string;
    role: string; name: string;
    /** states：checked、disabled、expanded 等；密码框永远没有 value。 */
    value?: string; states?: string[];
    /** 只在密码框上出现：有没有值（10 SR-79）。 */
    filled?: boolean;
    href?: string;
  }[];
  /** 按阅读顺序的正文，最多 12000 字。 */
  text: string;
  textTruncated: boolean;
  /** 模型能看图且要求截图时。 */
  screenshot?: BlobRef;
  untrusted: true;
}

export interface BrowserCapability {
  open(agentId: AgentId, opts: { profileId: string }): Promise<BrowserSession>;
}

export interface BrowserSession extends ComputerSession {
  readonly kind: 'browser';
  observe(opts: { screenshot?: boolean; fullText?: boolean }, ctx: ActionContext): Promise<PageSnapshot>;
  act(action: BrowserAction, ctx: ActionContext): Promise<BrowserActionResult>;
  /** LiveFrame 见 01 第 8.2 节。 */
  subscribeLive(sink: (frame: LiveFrame) => void): () => void;
  /** 只在你接管时接受；不留痕（06 第 5.7 节）。 */
  userInput(ev: ForwardedInput): Promise<void>;
  /** 你点“关闭这个浏览器”（08 computer.close）。 */
  closeByUser(): Promise<void>;
  /** 你点“在窗口中打开”（08 computer.openWindow）。 */
  reopenWindowed(): Promise<void>;
}

export type BrowserAction =
  | { kind: 'open'; url: string; newTab?: boolean }
  | { kind: 'click'; ref: string }
  | { kind: 'type'; ref: string; text: string; clear?: boolean; submit?: boolean }
  | { kind: 'press'; keys: string }
  | { kind: 'select'; ref: string; values: string[] }
  | { kind: 'scroll'; ref?: string; dy: number }
  | { kind: 'history'; action: 'back' | 'forward' | 'reload' }
  | { kind: 'tabs'; action: 'list' | 'switch' | 'close'; tabId?: string }
  | { kind: 'dialog'; action: 'accept' | 'dismiss'; promptText?: string }
  | { kind: 'upload'; ref: string; path: string }
  | { kind: 'wait'; for: 'load' | 'text'; text?: string; timeoutMs?: number }
  | { kind: 'close' };

export interface BrowserActionResult {
  navigated?: { url: string; title: string };
  newTabId?: string;
  dialog?: { kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string };
  /** 动作引起的导航被拦下。 */
  blocked?: { blockId: string; outcome: 'denied' | 'abandoned' };
  /** type 的读回核对。 */
  textCheck?: { ok: boolean; actual?: string };
  keyframes: { before?: BlobRef; after: BlobRef };
  /** 带 observe: true 时。 */
  snapshot?: PageSnapshot;
}

/** 06 只算事实，怎么归类归 05。 */
export interface PageSignals {
  pageUrl: string;
  /** 05 拿它对支付网站清单。 */
  pageHost: string;
  /** buttonText：按钮上的可见文字（最多 200 字），05 拿它对支付词。 */
  target?: { role: string; name: string; tag: string; inputType?: string; isSubmit: boolean; buttonText?: string };
  form?: { method: 'get' | 'post' | 'dialog'; action: string };
  frame?: { crossOrigin: boolean; origin: string };
  hasPasswordField: boolean;
  /** 页面上有 autocomplete 为 cc-number、cc-csc 一类的输入框（05 第 3.6 节）。 */
  payment: { cardFields: boolean };
}
