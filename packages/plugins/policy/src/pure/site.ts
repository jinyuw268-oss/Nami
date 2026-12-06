// 网站匹配（05 第 5.2 节）：matchSite 只按主机和端口；解析到本机、私有、链路本地地址时按地址另判（SR-18）。
// 浏览器渠道和代理渠道用同一份授权、同一个函数（5.3）；设置“命令联网：全部允许”（exec.netAllowAll）只管代理渠道。
import type { SiteRule } from '@product/protocol';
import { PUBLIC_SUFFIXES } from './data.js';

/** 小写、去掉末尾的点和 IPv6 的方括号（5.2 SiteRule.host 的写法）。 */
export function normalizeHost(host: string): string {
  const lower = host.toLowerCase().replace(/\.$/, '');
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export const isIp = (host: string): boolean => IPV4.test(host) || host.includes(':');

export function matchSite(rule: SiteRule, host: string, port: number): boolean {
  const h = normalizeHost(host);
  const ports = rule.ports ?? [80, 443];
  if (!ports.includes(port)) return false;
  if (h === rule.host) return true;
  return rule.subdomains && !isIp(h) && h.endsWith(`.${rule.host}`);
}

export type AddressKind = 'loopback' | 'link_local' | 'private' | 'public';

const MAPPED = /^(?:::|(?:0{1,4}:){5})ffff:(?:(\d{1,3}(?:\.\d{1,3}){3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/;
const ALL_ZERO = /^[0:]*$/;

/** IPv4 映射的 IPv6（::ffff:a.b.c.d 或 ::ffff:xxxx:xxxx）还原成 IPv4，连的就是它。 */
function unmapped(a: string): string {
  const m = MAPPED.exec(a);
  if (m === null) return a;
  if (m[1] !== undefined) return m[1];
  const [hi, lo] = [parseInt(m[2] ?? '0', 16), parseInt(m[3] ?? '0', 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

// 0.0.0.0 一带和 ::（全零）连的就是本机，按回环算，与 F3 代理的还原一致
export function addressKind(address: string): AddressKind {
  const a = unmapped(normalizeHost(address));
  const v4 = IPV4.exec(a);
  if (v4 !== null) {
    const [x, y] = [Number(v4[1]), Number(v4[2])];
    if (x === 127 || x === 0) return 'loopback';
    if (x === 169 && y === 254) return 'link_local';
    if (x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)) return 'private';
    return 'public';
  }
  if (a.includes(':') && (ALL_ZERO.test(a) || /^[0:]*:0*1$/.test(a))) return 'loopback';
  if (/^fe[89ab]/.test(a)) return 'link_local';
  if (/^f[cd]/.test(a)) return 'private';
  return 'public';
}

/** 浏览器里算清单内的本机回环地址（5.1 第 5 条）。 */
export const isLoopbackName = (host: string): boolean => {
  const h = normalizeHost(host);
  return h === 'localhost' || h.endsWith('.localhost') || (isIp(h) && addressKind(h) === 'loopback');
};

/** 批准时可放宽到的“所在域及其子域名”（5.4 第 2 条）；基底至少两段且不是公共后缀与共享托管，否则没有。 */
export function widerSite(host: string): SiteRule | undefined {
  const h = normalizeHost(host);
  if (isIp(h)) return undefined;
  const labels = h.split('.');
  for (let take = 2; take <= labels.length; take += 1) {
    const base = labels.slice(labels.length - take).join('.');
    if (!PUBLIC_SUFFIXES.has(base)) return { host: base, subdomains: true };
  }
  return undefined;
}

/** “主机:端口”或地址里的主机、端口；没写端口时按协议取 80、443。 */
export function splitHostPort(target: string): { host: string; port: number } | undefined {
  const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(target);
  return m === null ? undefined : { host: normalizeHost(m[1] ?? ''), port: Number(m[2]) };
}
