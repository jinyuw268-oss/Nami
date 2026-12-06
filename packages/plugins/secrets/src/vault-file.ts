// vault.json Format and key directory file operation (03 Section 9.4): The directory and file are read and writeable only by the current user; write a temporary file, drop a disc, and change name.
import fs from 'node:fs';
import path from 'node:path';
import { integer, literal, object, parseJson, record, string, type Checked, type Infer } from '@product/protocol';

const base64 = string({ pattern: /^[A-Za-z0-9+/]*={0,2}$/ });

const vaultEntry = object({ iv: base64, data: base64, tag: base64, setAt: integer({ min: 0 }) });

const vaultFile = object({
  v: literal(1),
  masterKeyId: string({ pattern: /^[0-9a-f]{8,32}$/ }),
  salt: base64,
  entries: record(vaultEntry),
});

export type VaultEntry = Infer<typeof vaultEntry>;
export type VaultFile = Infer<typeof vaultFile>;

export function parseVaultFile(text: string): Checked<VaultFile> {
  return parseJson(text, vaultFile);
}

export function serializeVaultFile(file: VaultFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

/** Temporary files are the same directory as the target (renamed atoms); rename the directory once more, and change the name itself.*/
export function atomicWrite(file: string, bytes: Uint8Array): void {
  const dir = path.dirname(file);
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.tmp`);
  const fd = fs.openSync(temp, 'w', 0o600);
  try {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(temp, 0o600);
  fs.renameSync(temp, file);
  const dirFd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(dirFd);
  } finally {
    fs.closeSync(dirFd);
  }
}

/** The group or other person has any permissions, or does not belong to the current user's path; the non-existent skips.*/
export function loosePermissions(paths: readonly string[]): string[] {
  const uid = process.getuid?.();
  return paths.filter((p) => {
    const stat = fs.statSync(p, { throwIfNoEntry: false });
    if (stat === undefined) return false;
    return (stat.mode & 0o077) !== 0 || (uid !== undefined && stat.uid !== uid);
  });
}
