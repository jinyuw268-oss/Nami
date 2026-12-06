// 开发入口的域名解析表（06 第 4.3 节）：只由 tools/dev-service.ts 传给过滤代理。
// 表里没有的名字直接失败，不落到系统解析，免得测试碰到公网。
import type { HostResolver } from '@product/exec';
import net from 'node:net';

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export type DnsMap = readonly (readonly [string, readonly string[]])[];

/** 解析 `--dns-map 主机=地址[,地址]`。地址必须是 IP。 */
export function parseDnsMapEntry(value: string): { host: string; addresses: readonly string[] } | string {
  const eq = value.indexOf('=');
  const host = eq === -1 ? '' : value.slice(0, eq);
  const addresses = eq === -1 ? [] : value.slice(eq + 1).split(',').filter((part) => part !== '');
  if (!HOST.test(host)) return `主机名不合格：${value}`;
  if (addresses.length === 0 || addresses.some((address) => net.isIP(address) === 0)) return `地址要是 IP：${value}`;
  return { host, addresses };
}

export function resolverFromMap(map: DnsMap): HostResolver {
  const table = new Map<string, readonly string[]>();
  for (const [host, addresses] of map) table.set(host, addresses);
  return (host) => {
    const found = table.get(host);
    return found === undefined ? Promise.reject(new Error(`ENOTFOUND ${host}`)) : Promise.resolve(found);
  };
}
