// 过滤代理能认的两种请求目标（06 第 4.3 节）：CONNECT 的 host:port，和绝对地址形式的明文 HTTP（http://主机[:端口]/路径）。
// 交给 05 判的主机、实际去连的主机都从这里出，所以写法要唯一：主机转小写、域名走 punycode、去掉末尾的点，
// IP 取规范地址（十进制整数、省略段、IPv4 映射、0.0.0.0 这些别名都在这里还原，address.ts）；含糊的一律拒绝，不猜。
// 路径和查询原样保留，不做规范化（带签名的接口要靠原样转给对方）。
import net from 'node:net';
import { canonicalAddress } from './address.js';

/** form：不是绝对地址形式；scheme：不是 http；host、port：主机或端口不合格。 */
export type TargetRefusal = 'form' | 'scheme' | 'host' | 'port';

export interface ConnectTarget {
  /** 规范写法：小写域名，或规范的 IP（IPv6 不带方括号）。 */
  host: string;
  port: number;
}

export interface ForwardTarget extends ConnectTarget {
  /** 转给对方的请求路径，含查询，不含片段。 */
  path: string;
  /** 转给对方的 Host 头：按目标重写（RFC 9112 第 3.2.2 节），不用客户端自己写的。 */
  hostHeader: string;
}

export type ConnectParse = { ok: true; target: ConnectTarget } | { ok: false; reason: TargetRefusal };
export type ForwardParse = { ok: true; target: ForwardTarget } | { ok: false; reason: TargetRefusal };

// 主机和端口里允许出现的字符：只收 ASCII，不收空白、控制字符、斜杠、反斜杠、@、尖括号这些容易让两边的解析对不上的。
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

/** CONNECT 的目标（authority 形式）：主机和端口都必须写。 */
export function parseConnectTarget(authority: string): ConnectParse {
  const parts = splitAuthority(authority);
  const host = parts === undefined ? undefined : normalizeHost(parts.host);
  if (parts === undefined || host === undefined) return { ok: false, reason: 'host' };
  const port = parts.port === undefined ? undefined : parsePort(parts.port);
  return port === undefined ? { ok: false, reason: 'port' } : { ok: true, target: { host, port } };
}

/** 绝对地址形式的 http 请求目标；端口缺省 80。 */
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
