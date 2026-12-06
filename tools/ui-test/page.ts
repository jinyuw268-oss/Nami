// 页面这一侧的小工具：登录（经地址片段的一次性登录码，07 第 3.1 节）、按 data-test 取元素、等页面上的状态。
// 选择器只认 packages/ui 的 TEST_IDS（data-test 的值）；还没有 DisplayStateProbe（07 第 15 节，G2 在写）的地方按页面上看得见的文字判，
// 那几句文字照抄 packages/ui/src/text/texts.ts，界面改了文字这里跟着改。探针到了，connection、activity 改从 ProbeFrame 读。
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
 * 等页面里的条件成立（在页面里轮询，不靠固定等待）。超时给宽：机器忙时一次渲染可能要好几秒。
 * 条件写成函数加参数：页面的内容安全策略不许把字符串当脚本执行（08 第 2.2 节，script-src 'self'）。
 */
export interface WaitArg { readonly selector: string; readonly text?: string; readonly absent?: string }

export async function waitInPage(page: Page, what: string, predicate: (arg: WaitArg) => boolean, arg: WaitArg, timeoutMs = 60_000): Promise<void> {
  try {
    await page.waitForFunction(predicate, arg, { timeout: timeoutMs, polling: 100 });
  } catch (error) {
    // 预期失败：超时；换成说清等什么的错误（不带原错误里的地址）。
    throw new Error(`${timeoutMs / 1000} 秒内页面上没等到：${what}（${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}）`);
  }
}

/** 页面里用到的那一点 DOM（tools 不带 DOM 的类型库）。在页面里跑的函数会被序列化，只能引用类型，不能引用外面的值。 */
export interface PageElement { readonly textContent: string | null; getAttribute(name: string): string | null }
export interface PageDocument { querySelector(selector: string): PageElement | null; querySelectorAll(selector: string): ArrayLike<PageElement> }
export type PageGlobal = { readonly document?: PageDocument };

/** 页面里有这个 data-test 的元素，且（给了 text 时）文字里含 text。 */
export function hasTestId(arg: WaitArg): boolean {
  const found = (globalThis as PageGlobal).document?.querySelector(arg.selector) ?? null;
  return found !== null && (arg.text === undefined || (found.textContent ?? '').includes(arg.text));
}

/** 页面里某个 data-test 元素的文字（没有就是 null）。 */
export function textOf(page: Page, id: string): Promise<string | null> {
  return page.evaluate((selector) => (globalThis as PageGlobal).document?.querySelector(selector)?.textContent ?? null, testId(id));
}

/**
 * 显示状态导出（packages/ui 的 DisplayStateProbe，07 第 15 节）里用例用到的那几项；地址片段带 probe=1 才挂在 __displayStateProbe 上。
 * tools 不依赖 @product/ui，字段照抄 packages/ui/src/probe/probe.ts，那边改了这里跟着改。
 */
export interface ProbeFrameView {
  readonly frameId: number;
  /** 画完时页面的本地时间：performance.timeOrigin + performance.now()。 */
  readonly wallAt: number;
  readonly connection: string;
  /** display 是 deriveDisplay 推算出的显示活动原样（出错的 summary、等你决定的 on……）。 */
  readonly agents: readonly { readonly agentId: string; readonly activity: string; readonly display?: { readonly kind: string; readonly summary?: string } }[];
}
export interface ProbeView {
  current(): ProbeFrameView | null;
  next(afterFrameId: number, timeoutMs: number): Promise<ProbeFrameView>;
}
export type ProbeGlobal = PageGlobal & { readonly __displayStateProbe?: ProbeView };

/** 打开登录地址，等登录完成、主页面出来、连接到“已连接”。登录码只经 goto 交给浏览器，出错时抹掉再抛。probe：地址片段加 probe=1 挂出显示状态导出。 */
export async function openLoggedIn(browser: HeadlessBrowser, service: UiService, opts: { probe?: boolean } = {}): Promise<Page> {
  const page = await browser.newPage();
  try {
    await page.goto(opts.probe === true ? `${service.loginUrl()}&probe=1` : service.loginUrl(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
  } catch (error) {
    // 预期失败：页面打不开；原错误里有登录地址，抹掉再抛。
    throw new Error(`打不开界面：${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}`);
  }
  await waitInPage(page, '登录后出现主页面（data-test=app）或整页故障', hasTestId, { selector: `${testId('app')}, ${testId('page.fault')}` });
  const fault = await textOf(page, 'page.fault');
  if (fault !== null) throw new Error(`界面整页故障：${scrub(fault)}（界面的构建旧了时先跑 npm run build:ui）`);
  await waitInPage(page, `连接状态为“${UI_TEXT.live}”`, hasTestId, { selector: testId('connection-status'), text: UI_TEXT.live });
  if (page.url().includes('login=')) throw new Error('登录后地址里还留着登录码');
  return page;
}

/** 横幅层里现在有哪些横幅（data-banner-id）。 */
export function bannerIds(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const found = (globalThis as PageGlobal).document?.querySelectorAll(selector);
    return found === undefined ? [] : Array.from(found, (element) => element.getAttribute('data-banner-id') ?? '');
  }, testId('banner'));
}

/** 有这个 data-banner-id 的横幅。 */
export function hasBanner(arg: WaitArg): boolean {
  const found = (globalThis as PageGlobal).document?.querySelectorAll(arg.selector);
  return found !== undefined && Array.from(found).some((element) => element.getAttribute('data-banner-id') === arg.text);
}

/** 这个页面打开以来报过的内容安全策略违规（收集器由 launchHeadless 在页面自己的脚本之前装上）。 */
export function cspViolations(page: Page): Promise<CspViolationView[]> {
  return page.evaluate(() => [...((globalThis as CspGlobal).__cspViolations ?? [])]);
}

type SessionGlobal = PageGlobal & { readonly sessionStorage?: { getItem(key: string): string | null } };

/** 在页面里用页面自己的会话凭据（sessionStorage 的 product.session，07 第 3.1 节）发的一条写请求；path 不带 /api/v1，body 在页面里 JSON.stringify。 */
export interface PageCommand { readonly method: 'PUT' | 'POST' | 'DELETE'; readonly path: string; readonly body: unknown; readonly key: string }

/** 发 PageCommand，只拿回状态码：凭据不出页面。 */
export function commandInPage(page: Page, command: PageCommand): Promise<number> {
  return page.evaluate(async (arg) => {
    const token = (globalThis as SessionGlobal).sessionStorage?.getItem('product.session') ?? '';
    const response = await fetch(`/api/v1${arg.path}`, {
      method: arg.method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': arg.key }, body: JSON.stringify(arg.body),
    });
    return response.status;
  }, command);
}

/** 同上，失败时带上回应正文的前一段（已抹登录码和令牌），方便看是哪一个错误码。 */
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

/** 执行记录里的一条，只取序号、类型和关联号（工具调用的关联号就是 toolCallId，01 第 2 节）。 */
export interface EventView { readonly seq: number; readonly type: string; readonly corr?: string }
export interface ProbeChatEntryView { readonly kind: string; readonly key: string; readonly seqs: readonly number[]; readonly toolCallId?: string; readonly status?: string }
type ChatProbeGlobal = PageGlobal & { readonly __displayStateProbe?: { chatEntries(): ProbeChatEntryView[] } };

/** 执行记录里的一条，带上数据和服务器时间（任务视图对照交接、失败时刻用）。 */
export interface EventDataView { readonly seq: number; readonly type: string; readonly ts: number; readonly data: Readonly<Record<string, unknown>> }

/** 页面里调 events.list，把 data 和 ts 带回来。凭据不出页面。 */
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

/** 等执行记录里出现 plan.proposed，交回方案标识和修订号。在页面外轮询：页面里的异步函数一返回 Promise 就会被当成已经成立。 */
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

/** 页面里调 events.list（只取 seq、type、corr）；seqs 给了就按序号取。 */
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

/** 显示状态导出里当前根任务已载入的对话条目（probe 的 chatEntries()）。 */
export function chatEntriesInPage(page: Page): Promise<ProbeChatEntryView[]> {
  return page.evaluate(() => (globalThis as ChatProbeGlobal).__displayStateProbe?.chatEntries() ?? []);
}

function taskDone(): boolean {
  return ((globalThis as ChatProbeGlobal).__displayStateProbe?.chatEntries() ?? []).some((entry) => entry.kind === 'user_request' && entry.status === 'completed');
}

/** 等当前根任务完成：对话条目里“你交代的事”是 completed（界面不显示模型最后说的话，不按文字等）。要 openLoggedIn 带 probe。 */
export async function waitForTaskDone(page: Page, timeoutMs = 120_000): Promise<void> {
  try {
    await page.waitForFunction(taskDone, undefined, { timeout: timeoutMs, polling: 250 });
  } catch (error) {
    // 预期失败：超时；换成说清等什么的错误，带上对话条目的种类和状态。
    const entries = (await chatEntriesInPage(page)).map((entry) => `${entry.kind}:${entry.status ?? ''}`).join(' ');
    throw new Error(`${timeoutMs / 1000} 秒内任务没完成（对话条目：${entries}；${scrub(error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error))}）`);
  }
}
