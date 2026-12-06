// Address processing of filter agents (06 Section 4.3 "Decomposition first and then Alternative to Address", 05 Section 5.2, 10 SR-18).
// After the proxy has deciphered the domain name to the address, it is given to the 05 decision (see also the text of the 05 decision).decideSite It's...resolved (i) The actual removal must be in the same normative formulation;
// The first two of the two are the first to be able to get the machine back to the original cost address: 0.0.0.0 and the next one is the machine.IPv4 Map IPv6 The address line is the same.IPv4.
// The decision level is free on the Internet. It can't be an alias of the machine.
import net from 'node:net';
import type { PolicyDecision } from '@product/protocol';

const LOOPBACK_V4 = '127.0.0.1';
const LOOPBACK_V6 = '::1';
const V4_TAIL = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/;

/** IPv6 Text expanded into 8 16-bit groups. Presupposition: net.isIPv6 For real, and without the area number.*/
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
 * Normalize one.IP text;not qualified IP (hostname, area number, square brackets, blank, IPv4 Compatible) Return undefined.
 * 0.0.0.0/8 and * Reverted to a loop address, IPv4 Map IPv6 Reverted IPv4 The rest IPv6 Turn lowercase and compress.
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

// Not on the Internet.IPv4 Paragraph: [Start address, prefix length].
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
  // NAT64 The famous prefix 64: ff9b::/96: Look at the end of the hole IPv4.
  if (at(0) === 0x64 && at(1) === 0xff9b && groups.slice(2, 6).every((group) => group === 0)) return isPublicAddress(v4Text(at(6), at(7)));
  // Global Radio 2000: 3:3 Not counting; remove it from the inside: Teredo 2001:32, document 2001: db8::/32, ORCHID 2001:10:28 and 2001:20:28, 6to4 2002:16, for document 3fff::/20.
  if (at(0) < 0x2000 || at(0) > 0x3fff) return false;
  const second = at(1) & 0xfff0;
  if (at(0) === 0x2001 && (at(1) === 0 || at(1) === 0xdb8 || second === 0x10 || second === 0x20)) return false;
  if (at(0) === 0x2002) return false;
  return !(at(0) === 0x3fff && (at(1) & 0xf000) === 0);
}

/**
 * The Internet single address counts: it's only used when "ordered to access the Internet site without asking each other" and to take a conservative value, and to take an incorrect "no" and to ask the same question first.
 * No, it's not.IP_Other Organiser false.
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
 * "Order to access the Internet website without asking each other"exec.netAllowAll,06 Section 4.2,4.3: The decomposition of the public address is determined by the "first-in-first-in-first-in-first-out" release;
 * Back to "no" for "no" and "first ask" for "no" on the local link and the inside address, not for the switch.
 */
export function relaxForPublic(decision: PolicyDecision, address: string): PolicyDecision {
  return decision === 'ask' && isPublicAddress(address) ? 'allow' : decision;
}
