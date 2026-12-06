// 进程入口测试共用：08 第 9.3 节两个必填参数的值。平台清单用 F 的开发清单，页面目录造一个只有 index.html 的替身。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '@product/testkit';

export const DEV_MANIFEST = fileURLToPath(new URL('../../../../packaging/macos/platform.dev.json', import.meta.url));

export function uiDir(name: string): string {
  const dir = tempDir(name);
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ui</title>\n');
  return dir;
}

/** --platform-manifest、--ui-dir 两项。 */
export function requiredArgs(name: string): string[] {
  return ['--platform-manifest', DEV_MANIFEST, '--ui-dir', uiDir(name)];
}
