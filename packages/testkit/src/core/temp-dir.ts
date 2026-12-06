// tempDir (11) Section 4.2; CR-15: The temporary catalogue used for the test is only built in the warehouse out/tmp/< Run-in > / Add an empty directory each time.
// The directories are deleted by default when the testing process exits; the deletion failed and the exit was not prevented. Leaves the field setting PRODUCT_KEEP_TMP=1, not by default.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This document is available at www.un.org/sc/un.htm.packages/testkit/dist/src/core/Five floors up to the warehouse.
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const RUN_ID = /^[A-Za-z0-9_-]+$/;
const made = new Set<string>();
let hooked = false;

/** Run number.verify Do not give your running number to the test process: read it provisionally PRODUCT_RUN_ID No, no, no, no.*/
export function testRunId(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const given = env['PRODUCT_RUN_ID'];
  return given !== undefined && RUN_ID.test(given) ? given : `pid-${process.pid}`;
}

function keepTemp(env: Readonly<Record<string, string | undefined>>): boolean {
  return env['PRODUCT_KEEP_TMP'] === '1';
}

function removeMade(): void {
  if (keepTemp(process.env)) return;
  for (const dir of made) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
      // Expected failure: Directory is in use or no longer in place and the process cannot be reversed because of cleanup failure
      if (!['ENOENT', 'EBUSY', 'EPERM', 'ENOTEMPTY'].includes(code)) throw error;
    }
  }
  made.clear();
}

function hookExit(): void {
  if (hooked) return;
  hooked = true;
  process.once('exit', removeMade);
}

/** (a) Returning to the true path; label Letters, numbers, underlined, short lines, the rest of them replaced by short lines. The RIN directory is only available to current users (11).*/
export function tempDir(label = 'tmp', env: Readonly<Record<string, string | undefined>> = process.env): string {
  const base = path.join(REPO_ROOT, 'out', 'tmp', testRunId(env));
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const safe = label.replace(/[^A-Za-z0-9_-]/g, '-');
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(base, `${safe === '' ? 'tmp' : safe}-`)));
  made.add(dir);
  hookExit();
  return dir;
}
