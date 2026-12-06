// ST-1.13 (c) Probes (10 § 11; SR-44: round-to-back comparison of "Is there a new listening port"? Transplant from phase 0.X0-04 (ST-0.2),
// Not imported from the laboratory directory; target to product service Process lsof No, I'm fine.sudo Seeing only the process of getting to the user, the process being measured is the process of the user.
// The other programs on the machine (editor, other line tests) also start: the new bug is separated by process number, and only the problem is that it is the process that is being measured.
import { execFile } from 'node:child_process';
import { systemPrograms } from './programs.js';

export interface Listener { readonly pid: number; readonly command: string; readonly name: string }

/** Parsing `lsof -nP -iTCP -sTCP:LISTEN -F pcfn`Output: p Process number, c Command name, f Descriptor, n The listening address.*/
export function parseListeners(text: string): Listener[] {
  const found: Listener[] = [];
  let pid = -1;
  let command = '';
  let open = false;
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const tag = line.charAt(0);
    const value = line.slice(1);
    if (tag === 'p') { pid = Number(value); command = ''; open = false; }
    else if (tag === 'c') command = value;
    else if (tag === 'f') open = true;
    else if (tag === 'n' && open && pid >= 0 && value !== '') found.push({ pid, command, name: value });
  }
  return found;
}

const keyOf = (listener: Listener): string => `${listener.pid} ${listener.name}`;

/** after It's in there.before I'm not listening.*/
export function newListeners(before: readonly Listener[], after: readonly Listener[]): Listener[] {
  const seen = new Set(before.map(keyOf));
  return after.filter((listener) => !seen.has(keyOf(listener)));
}

/** Listen to the debugger default port 9229.*/
export function onDebugPort(list: readonly Listener[]): Listener[] {
  return list.filter((listener) => listener.name.endsWith(':9229'));
}

/** Fetching all users of this page TCP Listening.lsof The exit code for the absence of a match is one; the rest of the failure means that it was not taken this time, not "no listening".*/
export function listeners(): Promise<Listener[]> {
  return new Promise((resolve, reject) => {
    execFile(systemPrograms().lsof, ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcfn'], { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error === null ? 0 : (typeof error.code === 'number' ? error.code : -1);
      if (code !== 0 && code !== 1) reject(new Error(`lsof 失败：退出码 ${code} ${stderr.slice(0, 200)}`));
      else resolve(parseListeners(stdout));
    });
  });
}
