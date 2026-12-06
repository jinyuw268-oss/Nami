// Host 与 Origin（08 第 5.2 节）：只用来挡浏览器（域名重绑定、跨站），认证从不依赖它们（5.1 的 A-03）。
// 局域网的名单另收 Bonjour 名（D-16）：平台清单的 lan.bonjourNameCommand 的输出加.local；清单没给的系统只有 os.hostname。

export function loopbackHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

/** addresses 是本机当前的私有地址（IPv4），hostname 是 os.hostname()，bonjourOutput 是 lan.bonjourNameCommand 的标准输出。 */
export function lanHosts(port: number, addresses: readonly string[], hostname: string, bonjourOutput?: string): string[] {
  const bonjour = bonjourOutput?.trim() ?? '';
  const names = [...addresses, hostname, ...(bonjour === '' ? [] : [`${bonjour}.local`])];
  return [...new Set(names.map((name) => `${name.toLowerCase()}:${port}`))];
}

export function hostAllowed(host: string | undefined, allowed: readonly string[]): boolean {
  if (host === undefined) return false;
  const wanted = host.toLowerCase();
  return allowed.some((candidate) => candidate.toLowerCase() === wanted);
}

/** 不带 Origin 的请求放行（命令行工具、同源的 GET），它们仍然要凭据。 */
export function originAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined) return true;
  if (!origin.startsWith('http://')) return false;
  return hostAllowed(origin.slice('http://'.length), allowed);
}
