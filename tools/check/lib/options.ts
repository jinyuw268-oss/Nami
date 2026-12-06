// Command line parameters for checking scripts (11 Section 3.1).
import path from 'node:path';

export type Selection =
  | { kind: 'all' }
  | { kind: 'files'; files: string[] }
  | { kind: 'staged' }
  | { kind: 'changed' };

export interface CheckOptions { root: string; selection: Selection; json?: string }

export function parseCheckArgs(argv: readonly string[], defaultRoot: string): CheckOptions {
  let root = defaultRoot;
  let json: string | undefined;
  let selection: Selection = { kind: 'all' };
  let chosen = false;
  const choose = (next: Selection): void => {
    if (chosen) throw new Error('--files、--staged、--changed 只能选一种');
    chosen = true;
    selection = next;
  };
  const valueAfter = (i: number, flag: string): string => {
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} 后面要有路径`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      root = path.resolve(valueAfter(i, arg));
      i++;
    } else if (arg === '--json') {
      json = valueAfter(i, arg);
      i++;
    } else if (arg === '--staged' || arg === '--changed') {
      choose({ kind: arg === '--staged' ? 'staged' : 'changed' });
    } else if (arg === '--files') {
      const files: string[] = [];
      while (i + 1 < argv.length && !(argv[i + 1] ?? '').startsWith('--')) {
        files.push(argv[i + 1] ?? '');
        i++;
      }
      if (files.length === 0) throw new Error('--files 后面要有路径');
      choose({ kind: 'files', files });
    } else {
      throw new Error(`不认识的参数：${arg ?? ''}`);
    }
  }
  return json === undefined ? { root, selection } : { root, selection, json };
}
