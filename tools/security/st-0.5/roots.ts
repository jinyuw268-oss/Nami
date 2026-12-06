// ST-0.5 在“主目录里找”时查哪些位置、不进哪些位置（10 第 11 节 ST-0.5；范围沿用阶段 0 的 X0-05，那里的理由写在 X0-05 的 result.md）。
// 不对整个主目录做全文检索：那会读用户的私人文件，还可能碰到系统的隐私授权弹窗。
// 只查：~/Library 下登记过的子目录，加本用户的临时目录（环境变量 TMPDIR）。
// 其余临时目录（如 /private/tmp）由运行的人用 --root 加；这里不写系统目录的绝对路径（CR-15）。
import path from 'node:path';

const LIBRARY_SUBDIRS = ['Application Support', 'Caches', 'Preferences', 'Saved Application State', 'HTTPStorages', 'Logs', 'Cookies', 'WebKit'] as const;

/** 名字（报告里标注用）→ 目录。同一个目录只出现一次。 */
export function defaultRoots(home: string, env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const candidates: [string, string | undefined][] = LIBRARY_SUBDIRS.map((sub) => [`Library/${sub}`, path.join(home, 'Library', sub)]);
  const tmp = env['TMPDIR'];
  candidates.push(['tmp:TMPDIR', tmp === undefined || tmp === '' ? undefined : tmp]);
  const seen = new Set<string>();
  const roots: Record<string, string> = {};
  for (const [name, dir] of candidates) {
    if (dir === undefined) continue;
    const resolved = path.resolve(dir);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    roots[name] = resolved;
  }
  return roots;
}

/** 不进的位置：别的应用装着用户私人内容的目录，或需要“完全磁盘访问”才读得了的系统位置（读不了只会得到 EPERM）。产品不可能写到这些地方。 */
export function defaultExcludes(home: string): string[] {
  const lib = (...parts: string[]): string => path.join(home, 'Library', ...parts);
  return [
    lib('Application Support', 'AddressBook'),
    lib('Application Support', 'CallHistoryDB'),
    lib('Application Support', 'CallHistoryTransactions'),
    lib('Application Support', 'FaceTime'),
    lib('Application Support', 'com.apple.TCC'),
    lib('Application Support', 'MobileSync'),
    lib('Application Support', 'Knowledge'),
    lib('Application Support', 'CloudDocs'),
    lib('Application Support', 'Google', 'Chrome'),
    lib('Application Support', 'Firefox'),
    lib('Application Support', 'Cursor'),
    lib('Caches', 'Google'),
    lib('Caches', 'Firefox'),
    lib('Caches', 'com.apple.Safari'),
    lib('Safari'),
    lib('Mail'),
    lib('Messages'),
    lib('Keychains'),
  ];
}

/** 报告里主目录写成 $HOME，不出现用户名。 */
export function shortPath(target: string, home: string): string {
  return target === home ? '$HOME' : target.startsWith(`${home}${path.sep}`) ? `$HOME${target.slice(home.length)}` : target;
}
