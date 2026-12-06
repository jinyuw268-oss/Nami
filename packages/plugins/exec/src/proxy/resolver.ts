// 过滤代理默认的域名解析：系统解析（含 /etc/hosts），IPv4 地址排在前面。
// 排序是暂定：开发机常见的是只有 IPv4 能出去而域名同时有 AAAA 记录，先试 IPv4 能少一次必然的失败；只有 IPv6 的名字照样解析得到。
// 域名解析一律由代理做，沙箱里不放解析服务（06 第 4.2 节“已知缺口”）；产品入口不换这个函数（06 第 4.3 节“开发入口的解析注入点”）。
import dns from 'node:dns/promises';
import type { HostResolver } from './types.js';

export const systemResolver: HostResolver = async (host) => {
  const found = await dns.lookup(host, { all: true, order: 'ipv4first' });
  return found.map((entry) => entry.address);
};
