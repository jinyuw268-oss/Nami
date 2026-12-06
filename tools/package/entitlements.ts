// 签名时每个文件按“角色”拿 entitlements（取 X0-01 实测的值，写在 bundle.json 的 entitlements 里）：
// 主程序与 Electron 的 Helper 各一份、附带的 Node 一份、辅助程序一份。这里只管 plist 文本、判定文件属于哪个角色、认 Mach-O。
import fs from 'node:fs';
import type { BundleConfig, Role } from './config.js';

export function entitlementsPlist(keys: readonly string[]): string {
  const body = keys.map((key) => `  <key>${key}</key>\n  <true/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${body}${body === '' ? '' : '\n'}</dict>\n</plist>\n`;
}

export function roleOf(file: string, layout: BundleConfig['layout']): Role {
  if (file.endsWith(`/${layout.node}`)) return 'node';
  if (file.endsWith(`/${layout.helper}`)) return 'helper';
  if (/\/Contents\/Frameworks\/[^/]* Helper[^/]*\.app(\/|$)/.test(file)) return 'electronHelpers';
  return 'app';
}

// Mach-O 的四种开头：64 位（两种字节序）与通用二进制（两种字节序）。
const MACHO_MAGIC: ReadonlySet<number> = new Set([0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);

export function isMachO(file: string): boolean {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(4);
    const read = fs.readSync(fd, head, 0, 4, 0);
    return read === 4 && MACHO_MAGIC.has(head.readUInt32BE(0));
  } finally {
    fs.closeSync(fd);
  }
}
