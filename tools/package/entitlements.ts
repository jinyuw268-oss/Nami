// Every file is signed by the "Performance"entitlements (takes)X0-01 The measured value, written in bundle.json It's...entitlements:
// Main Program and Electron It's...Helper One each, by the way.Node One.,A side program..Just here. plist Text, decide which role the document is.Mach-O.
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

// Mach-O and General Binary (two bytes).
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
