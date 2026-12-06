// 窗口的加固设置和导航规则（11 第 9.6 节，SR-32、SR-43、SR-45）。都是纯数据和纯函数，窗口真正创建在组装处，
// 逐项对着这里的值写；这样“有没有开 nodeIntegration”之类可以在没有 Electron 的测试里核对。
//
// 不设预加载脚本（preload）：页面拿不到外壳的任何接口，所以外壳要给你看的东西只能走系统对话框和窗口标题。
// `partition` 不带 `persist:` 前缀就是内存会话，浏览器存储不落盘（SR-45）。

export const SESSION_PARTITION = 'product-window';

export const HARDENED_WEB_PREFERENCES = Object.freeze({
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  experimentalFeatures: false,
});

export function serviceOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** 08 第 9.1 节第 4 步：口令放在地址片段里，页面用它换桌面会话。 */
export function loginAddress(port: number, code: string): string {
  return `${serviceOrigin(port)}/#login=${code}`;
}

/** 窗口只许停留在本机服务的来源上；别的地址一律不在窗口里打开。 */
export function isServiceNavigation(url: string, port: number): boolean {
  try {
    return new URL(url).origin === serviceOrigin(port);
  } catch {
    // 预期失败：不是合法的网址，按“不许导航”处理。
    return false;
  }
}

export type ExternalLink = { ok: true; display: string; href: string } | { ok: false };

/** 只有网页链接（http、https）才可能被你确认后交给系统浏览器；`display` 是规范化后的写法（域名转 punycode 等），给你看的就是它。 */
export function externalLink(url: string): ExternalLink {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false };
    return { ok: true, display: parsed.href, href: parsed.href };
  } catch {
    // 预期失败：不是合法的网址，按“不是网页链接”处理。
    return { ok: false };
  }
}
