// vault.json 的格式与密钥目录的文件操作（03 第 9.4 节）：目录与文件只有当前用户可读写；先写临时文件、落盘、再改名。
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

/** 临时文件与目标同目录（改名才是原子的）；改名后再给目录落一次盘，改名本身才算写下。 */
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

/** 组或其他人有任何权限、或不归当前用户的路径；不存在的跳过。只报不改：改权限要你知道。 */
export function loosePermissions(paths: readonly string[]): string[] {
  const uid = process.getuid?.();
  return paths.filter((p) => {
    const stat = fs.statSync(p, { throwIfNoEntry: false });
    if (stat === undefined) return false;
    return (stat.mode & 0o077) !== 0 || (uid !== undefined && stat.uid !== uid);
  });
}
