// 主密钥来源（03 第 9.2 节方案丁、第 9.3 节 MasterKeySource）：local_file、key_file、env 三种；os_keychain 对外分发前做（9.6）。
// 形状照 MasterKeySource（kind、load、create），契约合并后直接声明实现它。
import fs from 'node:fs';
import path from 'node:path';
import { MASTER_KEY_BYTES } from './seal.js';
import { atomicWrite, ensurePrivateDir } from './vault-file.js';

/** 安全随机字节的来源，由装配处注入（CR-08）。 */
export type RandomBytes = (length: number) => Uint8Array;

export type KeyLoad = Uint8Array | { unavailable: string };

export interface KeySource {
  readonly kind: 'local_file' | 'key_file' | 'env';
  load(): Promise<KeyLoad>;
  create(): Promise<Uint8Array>;
}

/** 文件里就是 32 个原始字节。 */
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

/** 首版：<数据目录>/secrets/master.key。 */
export function localFileSource(secretsDir: string, randomBytes: RandomBytes): KeySource {
  return fileSource('local_file', path.join(secretsDir, 'master.key'), randomBytes);
}

/** 单独运行或服务器：启动参数指定的数据目录以外的文件。 */
export function keyFileSource(file: string, randomBytes: RandomBytes): KeySource {
  return fileSource('key_file', file, randomBytes);
}

/**
 * 只建议服务器部署用（9.2 第 3 条）。值是 32 字节的 base64。读完照 9.4 节从传入的环境（装配时是本机服务的 process.env）
 * 里删掉，之后启动的子进程不再继承；这挡不住沙箱外的同用户程序读进程启动时的原始环境（X0-03 追加实验第 2 项），不算保护。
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
