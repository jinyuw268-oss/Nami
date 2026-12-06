// 测试的公用件：临时目录都建在 out/tmp/ 下（CR-15），不碰用户主目录里的真实文件；平台清单用中性取值（同 protocol 的清单测试）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PlatformManifest } from '@product/protocol';

const TMP_ROOT = fileURLToPath(new URL('../../../../../../out/tmp/', import.meta.url));

/** 建一个临时目录（真实路径），返回路径和清理函数。 */
export function tempDir(prefix: string): { dir: string; cleanup(): void } {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP_ROOT, `exec-${prefix}-`)));
  return { dir, cleanup: () => { fs.rmSync(dir, { recursive: true, force: true }); } };
}

export const demoManifest: PlatformManifest = {
  manifestVersion: 1,
  os: { family: 'demo', displayName: 'Demo OS' },
  runtime: { node: 'runtime/node/bin/node', service: 'runtime/service/service.mjs' },
  helper: { executable: 'helpers/product-helper', route: 'A', standaloneRoute: 'A', permissionsHolder: '本产品', selfAppIds: ['com.example.product'] },
  shell: {
    program: '/bin/sh', args: ['-c'], envProbeArgs: ['-i', '-l', '-c', 'dump-env -0'], snapshotArgs: ['-i', '-l', '-c', 'dump-settings'],
    snapshotLoad: '[ -r "$PRODUCT_SHELL_SNAPSHOT" ] && . "$PRODUCT_SHELL_SNAPSHOT"', kind: 'posix', displayName: 'sh',
  },
  env: {
    drop: ['NODE_OPTIONS', 'NODE_CHANNEL_FD'],
    set: { TMPDIR: '${scratch}/tmp', NO_COLOR: '1', TERM: 'dumb' },
    cacheVars: { npm_config_cache: '${scratch}/cache/npm', XDG_CACHE_HOME: '${scratch}/cache/xdg' },
  },
  policy: { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] },
  sandbox: {
    sensitiveReadDeny: ['${dataDir}'], tempWritable: ['${tmp}'], runtimeReadRoots: ['${appRoot}/runtime'], systemWriteProtected: ['${appRoot}'],
    denialPatterns: ['operation not permitted'], detection: ['os_error', 'os_log', 'inferred'], loopback: 'proxy_only',
  },
  browser: { channel: 'chrome', installHelpUrl: 'https://example.com/chrome', cftAllowed: false },
  desktop: { available: false, permissions: [], settingsUrls: {}, shortcutModifier: 'Meta', agentHints: [] },
};
