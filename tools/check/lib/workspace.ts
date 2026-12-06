// Press root package.json It's...workspaces Lists the workspace packages (11 Section 1.2). Only the "catalogue/*" and the "single catalogue" are used.
import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, type JsonRecord } from './json.js';

export interface WorkspacePackage { dir: string; name: string; manifest: JsonRecord }

function hasManifest(root: string, dir: string): boolean {
  return fs.existsSync(path.join(root, dir, 'package.json'));
}

export function listWorkspaces(root: string): WorkspacePackage[] {
  const patterns = readJsonFile(root, 'package.json').value['workspaces'];
  if (!Array.isArray(patterns)) return [];
  const dirs = new Set<string>();
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue;
    if (pattern.endsWith('/*')) {
      const base = pattern.slice(0, -2);
      if (!fs.existsSync(path.join(root, base))) continue;
      for (const entry of fs.readdirSync(path.join(root, base), { withFileTypes: true })) {
        if (entry.isDirectory() && hasManifest(root, `${base}/${entry.name}`)) dirs.add(`${base}/${entry.name}`);
      }
    } else if (hasManifest(root, pattern)) {
      dirs.add(pattern);
    }
  }
  return [...dirs].sort().map((dir) => {
    const manifest = readJsonFile(root, `${dir}/package.json`).value;
    const name = manifest['name'];
    if (typeof name !== 'string') throw new Error(`${dir}/package.json 没有 name`);
    return { dir, name, manifest };
  });
}
