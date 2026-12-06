// Read it.system-programs.json System program to call for probes (lsof, zsh) and the smallest of the child-to-child processes when sending a signal PATH.
import { repoRoot } from '../../check/lib/files.js';
import { readJsonFile } from '../../check/lib/json.js';

export interface SystemPrograms { readonly lsof: string; readonly zsh: string; readonly path: string }

let cached: SystemPrograms | undefined;

export function systemPrograms(): SystemPrograms {
  if (cached !== undefined) return cached;
  const file = 'tools/security/st-1.13/system-programs.json';
  const value = readJsonFile(repoRoot, file).value;
  const pick = (key: string): string => {
    const entry = new Map(Object.entries(value)).get(key);
    if (typeof entry !== 'string' || entry === '') throw new Error(`${file} 缺 ${key}`);
    return entry;
  };
  cached = { lsof: pick('lsof'), zsh: pick('zsh'), path: pick('path') };
  return cached;
}
