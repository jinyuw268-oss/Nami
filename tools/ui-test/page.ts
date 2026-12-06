// Small tool on this side of the page: Login (one-time login code for address clips, 07 Section 3.1), press data-test Take the elements, wait for the status on the page.
// Selector Only packages/ui It's...TEST_IDS (data-test value; not yet DisplayStateProbe (07 Section 15, G2 The text is read as it appears on the page, and the text is written in the text.
// The words are copied.packages/ui/src/text/texts.ts The interface changed the text here. The probe arrived.connection, activity Change from ProbeFrame Read.
import type { Page } from 'playwright-core';
import type { CspGlobal, CspViolationView, HeadlessBrowser } from './browser.js';
import { scrub, type UiService } from './service.js';

export const UI_TEXT = Object.freeze({
  live: '已连接',
  disconnected: '已断开',
  disconnectedAt: '与本机服务断开 · 最后更新于 ',
  dataDirPermissions: '数据目录别的用户也能读写，请按说明修正',
  unknownActivity: '（未知）',
  working: '工作中',
});

export const testId = (id: string): string => `[data-test="${id}"]`;

/**
 * The conditions in the page are set (teaming in the page, not waiting by fixed). The time is longer: a machine can be busy for several seconds at a time.
 * Conditionalisation in function plus parameters: The content security policy of the page does not allow string execution as script (08 Section 2.2, script-src 'self').
 */
export interface WaitArg { readonly selector: string; readonly text?: string; readonly absent?: string }

export async function waitInPage(page: Page, what: string, predicate: (arg: WaitArg) => boolean, arg: WaitArg, timeoutMs = 60_000): Promise<void> {
  try {
    await page.waitForFunction(predicate, arg, { timeout: timeoutMs, polling: 100 });
  } catch (error) {
    // Expected failure: time out; error in terms of clarity and so on (without the address in the original error).
    throw new Error(`${timeoutMs / 1000} 秒内页面上没等到：${what}（${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}）`);
  }
}

/** The point on the page.DOM (tools No, I don't.DOM the type library). The functions running in the page are sequenced, only reference types, not outside values.*/
export interface PageElement { readonly textContent: string | null; getAttribute(name: string): string | null }
export interface PageDocument { querySelector(selector: string): PageElement | null; querySelectorAll(selector: string): ArrayLike<PageElement> }
export type PageGlobal = { readonly document?: PageDocument };

/** It's on the page.data-test- The elements, and -text) In text text. */
export function hasTestId(arg: WaitArg): boolean {
  const found = (globalThis as PageGlobal).document?.querySelector(arg.selector) ?? null;
  return found !== null && (arg.text === undefined || (found.textContent ?? '').includes(arg.text));
}

/** Some of the pages data-test Text of the elements (no: null). */
export function textOf(page: Page, id: string): Promise<string | null> {
  return page.evaluate((selector) => (globalThis as PageGlobal).document?.querySelector(selector)?.textContent ?? null, testId(id));
}

/**
 * Show Status Export (packages/ui It's...DisplayStateProbe 07 Section 15) for which the examples are used; address clips probe=1 is on the list.__displayStateProbe Go, go, go, go!
 * tools Not dependent@product/ui, Fields Copy packages/ui/src/probe/probe.ts We'll change the place over there.
 */
export interface ProbeFrameView {
  readonly frameId: number;
  /** Local time on the page at finish: performance.timeOrigin + performance.now (). */
  readonly wallAt: number;
  readonly connection: string;
  /** display Yes.deriveDisplay Depolated display of activity as it is (in error)summary I'll wait for your decision.on......). */
  readonly agents: readonly { readonly agentId: string; readonly activity: string; readonly display?: { readonly kind: string; readonly summary?: string } }[];
}
export interface ProbeView {
  current(): ProbeFrameView | null;
  next(afterFrameId: number, timeoutMs: number): Promise<ProbeFrameView>;
}
export type ProbeGlobal = PageGlobal & { readonly __displayStateProbe?: ProbeView };

/** Open the login address, when the login is complete, the main page comes out, connects to "connected." The login code is only through.goto Hand it over to the browser, erase it and throw it when it's wrong.probe Address clip plus probe=1 hang-out display export.*/
export async function openLoggedIn(browser: HeadlessBrowser, service: UiService, opts: { probe?: boolean } = {}): Promise<Page> {
  const page = await browser.newPage();
  try {
    await page.goto(opts.probe === true ? `${service.loginUrl()}&probe=1` : service.loginUrl(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
  } catch (error) {
    // Expected failure: page unopenable; login address in error erases and then throws.
    throw new Error(`打不开界面：${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}`);
  }
  await waitInPage(page, '登录后出现主页面（data-test=app）或整页故障', hasTestId, { selector: `${testId('app')}, ${testId('page.fault')}` });
  const fault = await textOf(page, 'page.fault');
  if (fault !== null) throw new Error(`界面整页故障：${scrub(fault)}（界面的构建旧了时先跑 npm run build:ui）`);
  await waitInPage(page, `连接状态为“${UI_TEXT.live}”`, hasTestId, { selector: testId('connection-status'), text: UI_TEXT.live });
  if (page.url().includes('login=')) throw new Error('登录后地址里还留着登录码');
  return page;
}

/** What banners are in the banners now?data-banner-id). */
export function bannerIds(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const found = (globalThis as PageGlobal).document?.querySelectorAll(selector);
    return found === undefined ? [] : Array.from(found, (element) => element.getAttribute('data-banner-id') ?? '');
  }, testId('banner'));
}

/** There's this.data-banner-id The banner.*/
export function hasBanner(arg: WaitArg): boolean {
  const found = (globalThis as PageGlobal).document?.querySelectorAll(arg.selector);
  return found !== undefined && Array.from(found).some((element) => element.getAttribute('data-banner-id') === arg.text);
}

/** The content security policy that has been reported since this page was opened is irregular (the collector is using a computer to get a security device).launchHeadless Load the page before the page's own script)*/
export function cspViolations(page: Page): Promise<CspViolationView[]> {
  return page.evaluate(() => [...((globalThis as CspGlobal).__cspViolations ?? [])]);
}

type SessionGlobal = PageGlobal & { readonly sessionStorage?: { getItem(key: string): string | null } };

/** Use page-based own session document (in %2)sessionStorage It's...product.session (c) a writing request issued by Section 3.1; path Not /api/v1, body In the page.JSON.stringify. */
export interface PageCommand { readonly method: 'PUT' | 'POST' | 'DELETE'; readonly path: string; readonly body: unknown; readonly key: string }

/** Let's go.PageCommand, only take back the status code: no page on the file.*/
export function commandInPage(page: Page, command: PageCommand): Promise<number> {
  return page.evaluate(async (arg) => {
    const token = (globalThis as SessionGlobal).sessionStorage?.getItem('product.session') ?? '';
    const response = await fetch(`/api/v1${arg.path}`, {
      method: arg.method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': arg.key }, body: JSON.stringify(arg.body),
    });
    return response.status;
  }, command);
}

/** Id., when it fails, bring the first paragraph of the text that answers to the text (the login code and the tokens have been erased) to see which one is wrong.*/
export async function commandResultInPage(page: Page, command: PageCommand): Promise<{ status: number; detail: string }> {
  const raw = await page.evaluate(async (arg) => {
    const token = (globalThis as SessionGlobal).sessionStorage?.getItem('product.session') ?? '';
    const response = await fetch(`/api/v1${arg.path}`, {
      method: arg.method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': arg.key }, body: JSON.stringify(arg.body),
    });
    const text = await response.text();
    return { status: response.status, detail: text.slice(0, 180) };
  }, command);
  return { status: raw.status, detail: scrub(raw.detail) };
}

/** One of the implementing records, only serial numbers, type and association numbers.toolCallId Section 2. 61*/
export interface EventView { readonly seq: number; readonly type: string; readonly corr?: string }
export interface ProbeChatEntryView { readonly kind: string; readonly key: string; readonly seqs: readonly number[]; readonly toolCallId?: string; readonly status?: string }
type ChatProbeGlobal = PageGlobal & { readonly __displayStateProbe?: { chatEntries(): ProbeChatEntryView[] } };

/** Execute one of the records, take data and server time (task view cross-intersect, fail time).*/
export interface EventDataView { readonly seq: number; readonly type: string; readonly ts: number; readonly data: Readonly<Record<string, unknown>> }

/** Page Inline events.list Take it.data and ts Bring it back. No paper.*/
export function eventDataInPage(page: Page, query: { readonly types?: readonly string[] }): Promise<EventDataView[]> {
  return page.evaluate(async (arg) => {
    const token = (globalThis as SessionGlobal).sessionStorage?.getItem('product.session') ?? '';
    const params = new URLSearchParams();
    for (const type of arg.types ?? []) params.append('types', type);
    const response = await fetch(`/api/v1/events?${params.toString()}`, { headers: { authorization: `Bearer ${token}` } });
    if (response.status !== 200) throw new Error(`events.list 回 ${response.status}`);
    const listed = await response.json() as { events: { seq: number; type: string; ts: number; data: Record<string, unknown> }[] };
    return listed.events.map((event) => ({ seq: event.seq, type: event.type, ts: event.ts, data: event.data }));
  }, query);
}

/** Wait for the execution record to show up.plan.proposed, return the program identifier and revision number. Repeat outside the page: the stept function on the page returns Promise It's like it's already been set up.*/
export async function waitForProposed(page: Page, timeoutMs = 90_000): Promise<{ planId: string; revision: number }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const events = await eventDataInPage(page, { types: ['plan.proposed'] });
    const data = events.at(-1)?.data;
    const planId = data?.['planId'];
    if (typeof planId === 'string') {
      const revision = data?.['revision'];
      return { planId, revision: typeof revision === 'number' ? revision : 1 };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${timeoutMs / 1000} 秒内没有 plan.proposed`);
}

/** Page Inline events.list (Take only)seq, type, corr); seqs If you give it, you can take it by serial number.*/
export function eventsInPage(page: Page, query: { readonly types?: readonly string[]; readonly seqs?: readonly number[] }): Promise<EventView[]> {
  return page.evaluate(async (arg) => {
    const token = (globalThis as SessionGlobal).sessionStorage?.getItem('product.session') ?? '';
    const params = new URLSearchParams();
    for (const type of arg.types ?? []) params.append('types', type);
    for (const seq of arg.seqs ?? []) params.append('seqs', String(seq));
    const response = await fetch(`/api/v1/events?${params.toString()}`, { headers: { authorization: `Bearer ${token}` } });
    if (response.status !== 200) throw new Error(`events.list 回 ${response.status}`);
    const listed = await response.json() as { events: { seq: number; type: string; corr?: string }[] };
    return listed.events.map((event) => ({ seq: event.seq, type: event.type, ...(event.corr === undefined ? {} : { corr: event.corr }) }));
  }, query);
}

/** Show dialogue entries already included in the current root of the export status (probe It's...chatEntries ()). */
export function chatEntriesInPage(page: Page): Promise<ProbeChatEntryView[]> {
  return page.evaluate(() => (globalThis as ChatProbeGlobal).__displayStateProbe?.chatEntries() ?? []);
}

function taskDone(): boolean {
  return ((globalThis as ChatProbeGlobal).__displayStateProbe?.chatEntries() ?? []).some((entry) => entry.kind === 'user_request' && entry.status === 'completed');
}

/** When the current mission is completed: "The thing you say" in the dialogue entry is completed (Interface does not show the last words of the model, not text, etc.) Yes.openLoggedIn- Yeah.probe. */
export async function waitForTaskDone(page: Page, timeoutMs = 120_000): Promise<void> {
  try {
    await page.waitForFunction(taskDone, undefined, { timeout: timeoutMs, polling: 250 });
  } catch (error) {
    // Expected failure: time out; in other words, error in terms of clarity, with the type and status of the dialogue line.
    const entries = (await chatEntriesInPage(page)).map((entry) => `${entry.kind}:${entry.status ?? ''}`).join(' ');
    throw new Error(`${timeoutMs / 1000} 秒内任务没完成（对话条目：${entries}；${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}）`);
  }
}
