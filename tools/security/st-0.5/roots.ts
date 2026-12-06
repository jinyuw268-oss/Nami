// ST-0.5 Check for positions in the home directory and not in places (10 Section 11)ST-0.5;range-up phase 0 X0-05 The reason is, X0-05 It's...result.md).
// No full-text search of the entire home directory: that reads the user's private files and may encounter a system of privacy authorization windows.
// Only: ~/Library, and this temporary directory of users (environmental variables)TMPDIR).
// The rest of the temporary directories (e. g. / )private/tmp) by running people for--root Add;do not write absolute paths to the system directory here (CR-15).
import path from 'node:path';

const LIBRARY_SUBDIRS = ['Application Support', 'Caches', 'Preferences', 'Saved Application State', 'HTTPStorages', 'Logs', 'Cookies', 'WebKit'] as const;

/** Name (in the report) directory. The same directory only appears once.*/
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

/** Inactive location: other applications containing user's personal content catalogues or systems locations that require "full disk access" (can't read only)EPERM It's impossible to write about these things.*/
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

/** The main directory in the report is written in $HOME No usernames.*/
export function shortPath(target: string, home: string): string {
  return target === home ? '$HOME' : target.startsWith(`${home}${path.sep}`) ? `$HOME${target.slice(home.length)}` : target;
}
