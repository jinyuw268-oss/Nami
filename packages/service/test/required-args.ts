// Process entry test shared: 08 Value of Section 9.3 2 required parameters. Platform list F..the development list, the page catalogues make only index.html The double.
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

/** --platform-manifest,--ui-dir Two.*/
export function requiredArgs(name: string): string[] {
  return ['--platform-manifest', DEV_MANIFEST, '--ui-dir', uiDir(name)];
}
