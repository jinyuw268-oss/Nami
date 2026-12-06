// Second level: Special browser (06 Section 5; action type full text in 06b Section 13. Web content is marked as not credible and packaged and handed over to the model.
import type { AgentId, BlobRef, LiveFrame } from '@product/protocol';
import type { ActionContext, ComputerSession, ForwardedInput } from './computer.js';

export interface PageSnapshot {
  snapshotId: string;
  /** The action age of generation.*/
  epoch: number;
  url: string;
  title: string;
  tabs: { tabId: string; url: string; title: string; active: boolean }[];
  dialog?: { kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string };
  /** Up to 300 operational elements.*/
  elements: {
    /** For example: e12;writing in cross-source frames f2:e5. */
    ref: string;
    role: string; name: string;
    /** states: checked, disabled, expanded Wait; password frames never exist value. */
    value?: string; states?: string[];
    /** Only appear on password box: is there a value (10)SR-79). */
    filled?: boolean;
    href?: string;
  }[];
  /** Read the text in the order, maximum 12,000 words.*/
  text: string;
  textTruncated: boolean;
  /** The model can see the map and request a cut.*/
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
  /** LiveFrame See 01 Section 8.2.*/
  subscribeLive(sink: (frame: LiveFrame) => void): () => void;
  /** Accept only when you take over; no marks (06 Section 5.7).*/
  userInput(ev: ForwardedInput): Promise<void>;
  /** You order "Close this browser."computer.close). */
  closeByUser(): Promise<void>;
  /** You dot "open in the window."computer.openWindow). */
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
  /** The navigation caused by the movement was stopped.*/
  blocked?: { blockId: string; outcome: 'denied' | 'abandoned' };
  /** type Readback check.*/
  textCheck?: { ok: boolean; actual?: string };
  keyframes: { before?: BlobRef; after: BlobRef };
  /** - Yeah.observe: true Time.*/
  snapshot?: PageSnapshot;
}

/** 06. Just as a matter of fact, how to classify it as 05.0.*/
export interface PageSignals {
  pageUrl: string;
  /** Take it to the pay website list.*/
  pageHost: string;
  /** buttonText: Visible text on button (up to 200 words), 05 to take the payment word.*/
  target?: { role: string; name: string; tag: string; inputType?: string; isSubmit: boolean; buttonText?: string };
  form?: { method: 'get' | 'post' | 'dialog'; action: string };
  frame?: { crossOrigin: boolean; origin: string };
  hasPasswordField: boolean;
  /** It's on the page.autocomplete Yes cc-number, cc-csc Type of input box (05 Section 3.6).*/
  payment: { cardFields: boolean };
}
