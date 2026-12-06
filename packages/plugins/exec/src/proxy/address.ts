// 过滤代理的地址处理（06 第 4.3 节“先解析，再按地址另判”、05 第 5.2 节、10 SR-18）。
// 代理把域名解析成地址以后，交给 05 判的（decideSite 的 resolved）和实际去连的必须是同一个规范写法；
// 指向本机的几种别名先还原成本机地址再交出去：0.0.0.0 一带和 :: 连的就是本机，IPv4 映射的 IPv6 地址连的就是对应的 IPv4。
// 判定层按“公网”放行的东西，到了这里已经不可能是本机的别名。
import net from 'node:net';
import type { PolicyDecision } from '@product/protocol';

const LOOPBACK_V4 = '127.0.0.1';
const LOOPBACK_V6 = '::1';
const V4_TAIL = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/;

/** IPv6 文本展开成 8 个 16 位的组。前提：net.isIPv6 为真，且不带区号。 */
function groupsOf(address: string): number[] {
  let text = address.toLowerCase();
  const tail = V4_TAIL.exec(text);
  if (tail !== null) {
    const [, a, b, c, d] = tail.map(Number);
    text = `${text.slice(0, tail.index)}${(((a ?? 0) << 8) | (b ?? 0)).toString(16)}:${(((c ?? 0) << 8) | (d ?? 0)).toString(16)}`;
  }
  const [head = '', rest] = text.split('::');
  const front = head === '' ? [] : head.split(':');
  const back = rest === undefined || rest === '' ? [] : rest.split(':');
  const zeros = rest === undefined ? [] : Array.from({ length: 8 - front.length - back.length }, () => '0');
  return [...front, ...zeros, ...back].map((group) => Number.parseInt(group, 16));
}

const v4Text = (high: number, low: number): string => `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;

/**
 * 规范化一个 IP 文本；不是合格的 IP（主机名、带区号、带方括号、有空白、IPv4 兼容写法）返回 undefined。
 * 0.0.0.0/8 和 :: 还原成回环地址，IPv4 映射的 IPv6 还原成 IPv4，其余 IPv6 转小写并压缩。
 */
export function canonicalAddress(raw: string): string | undefined {
  if (net.isIPv4(raw)) return raw.startsWith('0.') ? LOOPBACK_V4 : raw;
  if (!net.isIPv6(raw) || raw.includes('%')) return undefined;
  const groups = groupsOf(raw);
  const at = (index: number): number => groups[index] ?? 0;
  const leadingZeros = groups.slice(0, 5).every((group) => group === 0);
  if (leadingZeros && at(5) === 0xffff) return canonicalAddress(v4Text(at(6), at(7)));
  if (leadingZeros && at(5) === 0) return at(6) === 0 && at(7) <= 1 ? LOOPBACK_V6 : undefined;
  const url = new URL(`http://[${raw}]/`);
  return url.hostname.slice(1, -1);
}

// 不是公网的 IPv4 段：[起始地址, 前缀长度]。
const NON_PUBLIC_V4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
];

const v4Number = (address: string): number => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

function inV4Block(value: number, [base, prefix]: readonly [string, number]): boolean {
  const size = 2 ** (32 - prefix);
  const start = v4Number(base);
  return value >= start && value < start + size;
}

function isPublicV6(groups: readonly number[]): boolean {
  const at = (index: number): number => groups[index] ?? 0;
  // NAT64 的知名前缀 64:ff9b::/96：看藏在末尾的 IPv4。
  if (at(0) === 0x64 && at(1) === 0xff9b && groups.slice(2, 6).every((group) => group === 0)) return isPublicAddress(v4Text(at(6), at(7)));
  // 全球单播 2000::/3 以外都不算；里面再去掉：Teredo 2001::/32、文档用 2001:db8::/32、ORCHID 2001:10::/28 与 2001:20::/28、6to4 2002::/16、文档用 3fff::/20。
  if (at(0) < 0x2000 || at(0) > 0x3fff) return false;
  const second = at(1) & 0xfff0;
  if (at(0) === 0x2001 && (at(1) === 0 || at(1) === 0xdb8 || second === 0x10 || second === 0x20)) return false;
  if (at(0) === 0x2002) return false;
  return !(at(0) === 0x3fff && (at(1) & 0xf000) === 0);
}

/**
 * 公网单播地址才算：只有“命令访问公网网站不再逐个问”打开时才用它，保守取值，拿不准的算“不是”，让先问的照旧问。
 * 不是 IP 的返回 false。
 */
export function isPublicAddress(raw: string): boolean {
  const address = canonicalAddress(raw);
  if (address === undefined) return false;
  if (net.isIPv4(address)) {
    const value = v4Number(address);
    return !NON_PUBLIC_V4.some((block) => inV4Block(value, block));
  }
  return isPublicV6(groupsOf(address));
}

/**
 * “命令访问公网网站不再逐个问”打开时（exec.netAllowAll，06 第 4.2、4.3 节）：解析结果是公网地址的，判定回“先问”的当放行；
 * 回“拒绝”的照拒，本机、链路本地、内网地址上的“先问”照旧先问，不因这个开关放宽。
 */
export function relaxForPublic(decision: PolicyDecision, address: string): PolicyDecision {
  return decision === 'ask' && isPublicAddress(address) ? 'allow' : decision;
}
