// Website matching (Section 5.2 05): matchSite Only by host and port; read to the machine, private, local address of the link, as appropriate (see also the address)SR-18).
// Browser channels and proxy channels are used with the same authorization, the same function (5.3); and set up "Orders are connected: All allowed" (Previously, p. 3)exec.netAllowAll I'm just talking about the agency.
import type { SiteRule } from '@product/protocol';
import { PUBLIC_SUFFIXES } from './data.js';

/** Lowercase, remove the endpoint and IPv6 square brackets (5.2)SiteRule.host It's written in a way.*/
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

/** IPv4 Map IPv6 (:: ffff:a.b.c.d or--ffff:xxxx:xxxx Reverted IPv4 That's it.*/
function unmapped(a: string): string {
  const m = MAPPED.exec(a);
  if (m === null) return a;
  if (m[1] !== undefined) return m[1];
  const [hi, lo] = [parseInt(m[2] ?? '0', 16), parseInt(m[3] ?? '0', 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

// 0.0.0.0 and * (all zero) are the machines, in return, with F3 Agent's return is consistent.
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

/** The address of the ring in the list in the browser (5.1 Art. 5)*/
export const isLoopbackName = (host: string): boolean => {
  const h = normalizeHost(host);
  return h === 'localhost' || h.endsWith('.localhost') || (isIp(h) && addressKind(h) === 'loopback');
};

/** "The domain and its sub-domains" (Article 2 of 5.4) that can be relaxed upon approval; at least two sub-departures of the base and not public suffixing and shared hosting, otherwise none.*/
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

/** "Maximity: Port" or host in address, port; 80,443. When no port is written, take it according to protocol*/
export function splitHostPort(target: string): { host: string; port: number } | undefined {
  const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(target);
  return m === null ? undefined : { host: normalizeHost(m[1] ?? ''), port: Number(m[2]) };
}
