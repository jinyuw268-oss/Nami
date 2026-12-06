// Main key source (03 Section 9.2 Programd D, Section 9.3 MasterKeySource): local_file, key_file, env Three; os_keychain Before external distribution (9.6.
// Shape MasterKeySource (kind, load, create The contract is consolidated and directly declares its realization.
import fs from 'node:fs';
import path from 'node:path';
import { MASTER_KEY_BYTES } from './seal.js';
import { atomicWrite, ensurePrivateDir } from './vault-file.js';

/** Safe random byte source injected by assembly (CR-08). */
export type RandomBytes = (length: number) => Uint8Array;

export type KeyLoad = Uint8Array | { unavailable: string };

export interface KeySource {
  readonly kind: 'local_file' | 'key_file' | 'env';
  load(): Promise<KeyLoad>;
  create(): Promise<Uint8Array>;
}

/** It's 32 original bytes in the file.*/
function readKeyFile(file: string): KeyLoad {
  if (!fs.existsSync(file)) return { unavailable: '主密钥文件不存在' };
  const bytes = fs.readFileSync(file);
  if (bytes.length !== MASTER_KEY_BYTES) return { unavailable: `主密钥文件应为 ${MASTER_KEY_BYTES} 字节` };
  return new Uint8Array(bytes);
}

function fileSource(kind: 'local_file' | 'key_file', file: string, randomBytes: RandomBytes): KeySource {
  return {
    kind,
    load: () => Promise.resolve(readKeyFile(file)),
    create: () => {
      ensurePrivateDir(path.dirname(file));
      const key = randomBytes(MASTER_KEY_BYTES);
      if (key.length !== MASTER_KEY_BYTES) throw new Error(`随机来源应给 ${MASTER_KEY_BYTES} 字节`);
      atomicWrite(file, key);
      return Promise.resolve(key);
    },
  };
}

/** First edition: <Data Catalogue>/secrets/master.key. */
export function localFileSource(secretsDir: string, randomBytes: RandomBytes): KeySource {
  return fileSource('local_file', path.join(secretsDir, 'master.key'), randomBytes);
}

/** Run alone or server: files other than the data directory specified by the start parameter.*/
export function keyFileSource(file: string, randomBytes: RandomBytes): KeySource {
  return fileSource('key_file', file, randomBytes);
}

/**
 * Only the server is recommended for deployment (Article 3 of 9.2). Value is 32 bytes base64...reading the photo, Section 9.4 from the environment (when assembled, it is service).process.env)
 * Deleted, the subsequent subprocess is no longer inherited; this does not prevent the original environment in which the same user program reading process outside the sandbox was initiated (see box).X0-03 Add Item 2 of the Experiment, not protection.
 */
export function envSource(env: Record<string, string | undefined>, name: string): KeySource {
  let loaded: KeyLoad | undefined;
  return {
    kind: 'env',
    load: () => {
      if (loaded === undefined) {
        const text = env[name];
        delete env[name];
        const bytes = text === undefined ? undefined : Buffer.from(text, 'base64');
        loaded = bytes === undefined ? { unavailable: `环境变量 ${name} 没有设置` }
          : bytes.length === MASTER_KEY_BYTES ? new Uint8Array(bytes)
          : { unavailable: `环境变量 ${name} 应为 ${MASTER_KEY_BYTES} 字节的 base64` };
      }
      return Promise.resolve(loaded);
    },
    create: () => Promise.reject(new Error(`环境变量来源不能生成主密钥：请在部署时设置 ${name}`)),
  };
}
