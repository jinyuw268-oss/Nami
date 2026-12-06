// 浏览器（05 第 3.6 节）和桌面（第 10 节）的归类：开始前按参数和声明的效果，派发前再按页面信号、控件探测（4.4）。
// 声明只能变严（3.1）；页面和软件的文字只用来变严，evidence 里标明来源。
import type { ActionCategory, AppIdentity, ClassifiedAction, DeclaredEffect, Grant, Recognition, ToolCallFacts } from '@product/protocol';
import { OUTWARD_WORDS, PAYMENT_HOSTS } from '../data.js';
import { appGrant, type Who } from '../grants.js';
import { isLoopbackName, normalizeHost } from '../site.js';
import type { Found } from './found.js';
import { blocksProductPath, type Place } from './place.js';

export interface Surface extends Place {
  readonly who: Who;
  readonly grants: readonly Grant[];
  readonly productEndpoints: readonly { readonly host: string; readonly port: number }[];
}
interface PageView { pageHost: string; target?: { name: string; isSubmit: boolean; buttonText?: string; inputType?: string }; form?: { method: string }; payment: { cardFields: boolean } }
interface Probe { readable: boolean; role?: string; label?: string; secure?: boolean; windowTitle: string; app: AppIdentity }

const DECLARED: Readonly<Record<DeclaredEffect, ActionCategory>> = {
  none: 'browse', navigate: 'browse', submit: 'submit', delete: 'submit', upload: 'submit', send: 'send', publish: 'publish', purchase: 'payment',
};
const EXTERNAL: Readonly<Record<NonNullable<ToolCallFacts['external']>['kind'], ActionCategory>> = { send: 'send', publish: 'publish', submit: 'submit', pay: 'payment' };

const act = (category: ActionCategory, target: ClassifiedAction['target'], recognizedBy: Recognition, evidence: string): ClassifiedAction =>
  ({ category, target, recognizedBy, evidence: [evidence] });

/** 文字命中关键词表的类别（中文按子串，英文按整词，小写比较）。 */
export function wordCategories(text: string | undefined): ActionCategory[] {
  if (text === undefined || text === '') return [];
  const lower = text.toLowerCase();
  const hit = (w: string): boolean => /^[\x20-\x7e]+$/.test(w) ? new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z])`).test(lower) : lower.includes(w);
  return OUTWARD_WORDS.filter((g) => g.words.some(hit)).map((g) => g.category);
}

function productAddress(host: string, port: number, at: Surface): boolean {
  return at.productEndpoints.some((e) => e.port === port && (normalizeHost(e.host) === host || (isLoopbackName(e.host) && isLoopbackName(host))));
}

export function parseUrl(url: string): URL | undefined {
  try { return new URL(url); } catch (error) {   // 预期失败：写不成 URL 的地址，调用方按不支持的协议处理
    if (!(error instanceof TypeError)) throw error;
    return undefined;
  }
}

/** 一个要打开的地址（3.6 第一行）。 */
export function openUrl(url: string, layer: 'browser', at: Surface): Found {
  const parsed = parseUrl(url);
  if (parsed === undefined) return { action: act('site', { kind: 'site', host: '-', port: 0, scheme: '-' }, 'fact', `${url} 不是合法的地址`), layer, rule: 'scheme' };
  const scheme = parsed.protocol.replace(/:$/, '');
  if (scheme === 'file') {
    const path = decodeURIComponent(parsed.pathname);
    const category = blocksProductPath(path, at) ? 'product_protected' : 'fs_read';
    return { action: act(category, { kind: 'path', path, op: 'read' }, 'fact', `读文件 ${path}`), layer };
  }
  const host = normalizeHost(parsed.hostname || '-');
  const port = parsed.port === '' ? (scheme === 'https' ? 443 : 80) : Number(parsed.port);
  if (scheme !== 'http' && scheme !== 'https') return { action: act('site', { kind: 'site', host, port, scheme }, 'fact', `协议 ${scheme} 不支持`), layer, rule: 'scheme' };
  if (productAddress(host, port, at)) return { action: act('product_protected', { kind: 'site', host, port, scheme }, 'fact', `${host}:${port} 是本产品的地址`), layer };
  return { action: act('site', { kind: 'site', host, port, scheme }, 'fact', `访问 ${host}`), layer, site: { channel: 'browser' } };
}

/** 浏览器的点击、按键、选择、输入：开始前按声明，派发前再加页面信号（3.6 第二行）。 */
export function browserInput(facts: ToolCallFacts, declared: DeclaredEffect | undefined, page: PageView | undefined): Found[] {
  const first = facts.urls?.[0] === undefined ? undefined : parseUrl(facts.urls[0]);
  const to = page?.pageHost ?? normalizeHost(first?.hostname || '-');
  const out: Found[] = [];
  const add = (category: ActionCategory, by: Recognition, evidence: string): void => {
    if (out.some((f) => f.action.category === category)) return;
    const target = category === 'browse' || category === 'credential_entry' ? { kind: 'none' as const } : { kind: 'outward' as const, channel: 'browser' as const, to };
    out.push({ action: act(category, target, by, evidence), layer: 'browser' });
  };
  add(declared === undefined ? 'browse' : DECLARED[declared], 'declared', `声明的效果是 ${declared ?? 'none'}`);
  if (facts.external !== undefined) add(EXTERNAL[facts.external.kind], 'declared', `工具参数写的对外效果是 ${facts.external.kind}`);
  if (page !== undefined) {
    const text = page.target?.buttonText ?? page.target?.name;
    if (page.payment.cardFields || PAYMENT_HOSTS.some((h) => page.pageHost === h || page.pageHost.endsWith(`.${h}`))) add('payment', 'signal', '页面有支付表单或在支付网站上');
    for (const category of wordCategories(text)) add(category === 'fs_delete' ? 'submit' : category, 'signal', `来自页面的文字（未核实）：${text ?? ''}`);
    if (page.target?.isSubmit === true && page.form?.method === 'post') add('submit', 'signal', 'POST 表单的提交按钮');
    if (facts.tool === 'browser_type' && page.target?.inputType === 'password') add('credential_entry', 'signal', '往密码框里输入');
  }
  return out;
}

const isEnter = (chord: string): boolean => chord === 'Enter' || chord.endsWith('+Enter') || chord === 'Return' || chord.endsWith('+Return');

/** 桌面工具（10.2、10.3）；probe 是派发前的控件探测。 */
export function desktop(facts: ToolCallFacts, declared: DeclaredEffect | undefined, probe: Probe | undefined, at: Surface): Found[] {
  const app: AppIdentity = probe?.app ?? { id: facts.app?.id ?? facts.app?.name ?? '-', name: facts.app?.name ?? '-' };
  const target = { kind: 'app' as const, app };
  const base = facts.category === 'desktop_observe' ? 'desktop_observe' : 'desktop_input';
  const of = (category: ActionCategory, by: Recognition, evidence: string, extra: Partial<Found> = {}): Found =>
    ({ action: act(category, category === 'send' || category === 'publish' || category === 'submit' ? { kind: 'outward', channel: 'desktop', to: app.id } : target, by, evidence), layer: 'desktop', app, ...extra });
  if (at.machine.selfAppIds.includes(app.id)) return [of('product_protected', 'fact', '本产品自己的窗口', { rule: 'never_app' })];
  const catalog = at.platform.appCatalog.find((e) => e.appId === app.id)?.strictness;
  if (catalog === 'never') return [of('desktop_app', 'fact', `${app.name} 永不授权`, { rule: 'never_app' })];
  const out: Found[] = [of(base, 'fact', `在 ${app.name} 里操作`)];
  if (base === 'desktop_observe') return out;
  const grant = appGrant(at.grants, app, at.who);
  if (grant === undefined) return [...out, of('desktop_app', 'fact', `${app.name} 没有授权`)];
  const strictness = grant.strictness ?? catalog ?? 'normal';
  const push = (f: Found): void => { if (!out.some((o) => o.action.category === f.action.category && o.rule === f.rule)) out.push(f); };
  const declaredCategory = declared === undefined ? undefined : declared === 'delete' ? 'fs_delete' : DECLARED[declared];
  if (declaredCategory !== undefined && declaredCategory !== 'browse') push(of(declaredCategory, 'declared', `声明的效果是 ${declared ?? ''}`));
  if (probe !== undefined) {
    for (const category of wordCategories(probe.label)) push(of(category, 'signal', `来自软件的文字（未核实）：${probe.label ?? ''}`));
    if (wordCategories(probe.windowTitle).includes('payment')) push(of('payment', 'signal', `来自软件的窗口标题（未核实）：${probe.windowTitle}`));
    if (probe.secure === true && facts.tool === 'desktop_type') push(of('credential_entry', 'signal', '往安全输入框里输入'));
  }
  const chords = facts.input?.chords ?? [];
  const risky = facts.input?.newline === true || chords.some(isEnter);
  const unsafeChord = chords.some((c) => !isEnter(c) && !at.platform.safeShortcuts.includes(c));
  const unreadable = probe !== undefined && (!probe.readable || probe.role === undefined || probe.label === undefined);
  if (strictness === 'every_action') push(of(base, 'fact', `${app.name} 每一步都先问`, { guarded: true, rule: 'outward_app', scopes: ['once'] }));
  else if (strictness === 'outward' && (risky || unsafeChord || unreadable)) {
    push(of('send', 'signal', risky ? '对外先问的软件里按回车或输入带换行的文字' : unsafeChord ? '对外先问的软件里按不在安全清单里的组合键' : '对外先问的软件里点读不出的控件', { rule: 'outward_app' }));
  }
  return out;
}
