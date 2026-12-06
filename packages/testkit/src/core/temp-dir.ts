// tempDir()（11 第 4.2 节；CR-15）：测试用的临时目录只建在仓库的 out/tmp/<运行号>/ 下，每次新建一个空目录。
// 测试进程退出时默认删掉这些目录；删除失败也不阻止退出。要留下现场时设 PRODUCT_KEEP_TMP=1，默认不留。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 编译后本文件在 packages/testkit/dist/src/core/，往上五层是仓库根。
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const RUN_ID = /^[A-Za-z0-9_-]+$/;
const made = new Set<string>();
let hooked = false;

/** 运行号。verify 现在不把自己的运行号交给测试进程：暂定读 PRODUCT_RUN_ID，没有（或不合规）就按进程号分。 */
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
      // 预期失败：目录正在使用或已经不在，不能因为清理失败让测试进程退不出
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

/** 返回真实路径；label 只留字母、数字、下划线、短横线，其余换成短横线。运行号目录只给当前用户（11 第 7.1 节）。 */
export function tempDir(label = 'tmp', env: Readonly<Record<string, string | undefined>> = process.env): string {
  const base = path.join(REPO_ROOT, 'out', 'tmp', testRunId(env));
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const safe = label.replace(/[^A-Za-z0-9_-]/g, '-');
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(base, `${safe === '' ? 'tmp' : safe}-`)));
  made.add(dir);
  hookExit();
  return dir;
}
