// Two types of request target that filter agents can identify (Section 4.3: 06): CONNECT It's...host:port, and the express form of the absolute address HTTP (http://Host [: port]/path.
// Hand over to the host for the 05, and the host actually comes from here, so it's written in the only way: the host goes lowercase, the domain name goes.punycode♪ Take off the end point,
// IP Take the standard address (decimal integer, omitted, IPv4 Maps, 0.0.0.0. These aliases are all returned here, address.ts; all vaguely rejected, no guess.
// Path and query as it is, not standardized (the signature interface is transferred to the other side as it is).
import net from 'node:net';
import { canonicalAddress } from './address.js';

/** form: Not in absolute address form; scheme: No http; host, port: Host or port is not qualified.*/
export type TargetRefusal = 'form' | 'scheme' | 'host' | 'port';

export interface ConnectTarget {
  /** Standardized: lowercase domain name, or standardized IP (IPv6 Without square brackets.*/
  host: string;
  port: number;
}

export interface ForwardTarget extends ConnectTarget {
  /** The requested path to the other side, with queries, without fragments.*/
  path: string;
  /** It's passed to the other side.Host Head: Rewrite by Objective (RFC Section 3.2.2, not written by the client.*/
  hostHeader: string;
}

export type ConnectParse = { ok: true; target: ConnectTarget } | { ok: false; reason: TargetRefusal };
export type ForwardParse = { ok: true; target: ForwardTarget } | { ok: false; reason: TargetRefusal };

// Allows characters to appear in hosts and ports: accept only ASCII, no blanks, control characters, slash, back slash, @, pointy brackets that can easily be compared to the resolution of the two sides.
const AUTHORITY_CHARS = /^[A-Za-z0-9._~%!$&'()*+,;=:[\]-]+$/;
const DECIMAL_PORT = /^\d{1,5}$/;
const ABSOLUTE_FORM = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)(.*)$/s;
const UNSAFE_IN_TARGET = /[\u0000-\u0020\u007f]/;
const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
const DEFAULT_HTTP_PORT = 80;

function splitAuthority(authority: string): { host: string; port: string | undefined } | undefined {
  if (!AUTHORITY_CHARS.test(authority)) return undefined;
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']');
    if (close < 0) return undefined;
    const rest = authority.slice(close + 1);
    if (rest !== '' && !rest.startsWith(':')) return undefined;
    return { host: authority.slice(0, close + 1), port: rest === '' ? undefined : rest.slice(1) };
  }
  const parts = authority.split(':');
  if (parts.length > 2) return undefined;
  return { host: parts[0] ?? '', port: parts[1] };
}

function isDnsName(host: string): boolean {
  return host.length <= MAX_HOST_LENGTH && host.split('.').every((label) => label.length >= 1 && label.length <= MAX_LABEL_LENGTH);
}

function normalizeHost(text: string): string | undefined {
  const candidate = `http://${text}/`;
  if (text === '' || !URL.canParse(candidate)) return undefined;
  const hostname = new URL(candidate).hostname;
  if (hostname.startsWith('[')) return canonicalAddress(hostname.slice(1, -1));
  if (net.isIPv4(hostname)) return canonicalAddress(hostname);
  const name = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
  return isDnsName(name) ? name : undefined;
}

function parsePort(text: string): number | undefined {
  if (!DECIMAL_PORT.test(text)) return undefined;
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : undefined;
}

/** CONNECT Objectives of the authority Form: Host and port must be written.*/
export function parseConnectTarget(authority: string): ConnectParse {
  const parts = splitAuthority(authority);
  const host = parts === undefined ? undefined : normalizeHost(parts.host);
  if (parts === undefined || host === undefined) return { ok: false, reason: 'host' };
  const port = parts.port === undefined ? undefined : parsePort(parts.port);
  return port === undefined ? { ok: false, reason: 'port' } : { ok: true, target: { host, port } };
}

/** Absolute address form http Request target; port default 80.*/
export function parseForwardTarget(requestTarget: string): ForwardParse {
  const match = ABSOLUTE_FORM.exec(requestTarget);
  if (match === null) return { ok: false, reason: 'form' };
  const [, scheme = '', authority = '', rest = ''] = match;
  if (scheme.toLowerCase() !== 'http') return { ok: false, reason: 'scheme' };
  const parts = splitAuthority(authority);
  const host = parts === undefined ? undefined : normalizeHost(parts.host);
  if (parts === undefined || host === undefined) return { ok: false, reason: 'host' };
  const port = parts.port === undefined ? DEFAULT_HTTP_PORT : parsePort(parts.port);
  if (port === undefined) return { ok: false, reason: 'port' };
  const hash = rest.indexOf('#');
  const target = hash < 0 ? rest : rest.slice(0, hash);
  if (UNSAFE_IN_TARGET.test(target)) return { ok: false, reason: 'form' };
  const path = target === '' ? '/' : target.startsWith('?') ? `/${target}` : target;
  const shown = host.includes(':') ? `[${host}]` : host;
  return { ok: true, target: { host, port, path, hostHeader: port === DEFAULT_HTTP_PORT ? shown : `${shown}:${port}` } };
}
