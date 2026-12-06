// 密钥库的内部（03 第 9.3、9.4 节）：加密文件 vault.json 加可换的主密钥来源。值只在内存里，用时经 use 回调给出。
// 不写事件、不管谁能调哪个方法：那是契约层（SecretStore、SecretRedactor）和 check:access 的事。
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Clock } from '@product/contracts';
import type { KeySource, RandomBytes } from './master-key.js';
import { MIN_MATCH_LENGTH } from './matcher.js';
import { IV_BYTES, fingerprint, masterKeyIdOf, openEntry, sealEntry } from './seal.js';
import { atomicWrite, ensurePrivateDir, loosePermissions, parseVaultFile, serializeVaultFile, type VaultFile } from './vault-file.js';

export const DEVICE_PREFIX = 'gateway.device.';
const SALT_BYTES = 16;

export interface VaultOptions {
  dir: string;               // <数据目录>/secrets
  source: KeySource;
  randomBytes: RandomBytes;
  clock: Pick<Clock, 'now'>;
}

export interface VaultHealth {
  usable: boolean;
  masterKeySource: KeySource['kind'];
  protectedByOs: boolean;
  problem?: string;
}

interface Unlocked { key: Uint8Array; salt: Uint8Array; values: Map<string, { value: string; setAt: number }> }

export class Vault {
  private chain: Promise<unknown> = Promise.resolve();
  private readonly options: VaultOptions;
  private state: Unlocked | { key?: undefined; locked?: string };

  private constructor(options: VaultOptions, state: Unlocked | { key?: undefined; locked?: string }) {
    this.options = options;
    this.state = state;
  }

  private get file(): string {
    return path.join(this.options.dir, 'vault.json');
  }

  /** 打不开（主密钥来源或文件读不出来）只算“解不开”，不抛错：密钥库照常担任位置，脱敏只按模式（10 第 4.4 节规则 7）。 */
  static async open(options: VaultOptions): Promise<Vault> {
    try {
      return await Vault.load(options);
    } catch (error) {
      // 预期失败：钥匙串或文件打不开（系统调用的 Error）。以 usable=false 和原因报出，不让服务起不来；别的抛出物照常抛出。
      if (!(error instanceof Error)) throw error;
      return new Vault(options, { locked: `主密钥或密钥文件读不出来：${error.message}` });
    }
  }

  private static async load(options: VaultOptions): Promise<Vault> {
    const file = path.join(options.dir, 'vault.json');
    const loaded = await options.source.load();
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    if (text === undefined) {
      // env 来源生成不了主密钥，环境变量不在时这个库就用不了，health 要报出来；本机文件来源第一次 set 时再生成。
      const state = loaded instanceof Uint8Array ? { key: loaded, salt: new Uint8Array(0), values: new Map() }
        : options.source.kind === 'env' ? { locked: `主密钥不可用：${loaded.unavailable}` } : {};
      return new Vault(options, state);
    }
    const parsed = parseVaultFile(text);
    if (!parsed.ok) return new Vault(options, { locked: 'vault.json 格式不对' });
    if (!(loaded instanceof Uint8Array)) return new Vault(options, { locked: `主密钥丢失：${loaded.unavailable}` });
    if (masterKeyIdOf(loaded) !== parsed.value.masterKeyId) return new Vault(options, { locked: '主密钥与 vault.json 不配' });
    const values = new Map<string, { value: string; setAt: number }>();
    for (const [slot, entry] of Object.entries(parsed.value.entries)) {
      const opened = openEntry(loaded, slot, entry);
      if (!opened.ok) return new Vault(options, { locked: '有条目解不开' });
      values.set(slot, { value: opened.value, setAt: entry.setAt });
    }
    return new Vault(options, { key: loaded, salt: new Uint8Array(Buffer.from(parsed.value.salt, 'base64')), values });
  }

  health(): VaultHealth {
    const base = { masterKeySource: this.options.source.kind, protectedByOs: false };
    if ('locked' in this.state && this.state.locked !== undefined) return { usable: false, ...base, problem: this.state.locked };
    const problems: string[] = [];
    const dir = this.options.dir;
    const loose = loosePermissions([dir, this.file, path.join(dir, 'master.key')]);
    if (loose.length > 0) problems.push(`这些文件别人也能访问：${loose.map((p) => path.basename(p)).join('、')}`);
    const short = this.targets(true).filter((t) => t.value.length < MIN_MATCH_LENGTH).map((t) => t.slot);
    if (short.length > 0) problems.push(`密钥太短，无法检测泄漏：${short.join('、')}`);
    return problems.length === 0 ? { usable: true, ...base } : { usable: true, ...base, problem: problems.join('；') };
  }

  /** 主密钥不可用时按 9.4 节生成新的主密钥和新文件，旧条目丢弃；env 来源生成不了。 */
  set(slot: string, value: string): Promise<{ fingerprint: string } | { unavailable: string }> {
    return this.serial(async () => {
      let state = this.state;
      if (state.key === undefined || state.salt.length === 0) {
        if (state.key === undefined && this.options.source.kind === 'env') return { unavailable: '环境变量来源的主密钥不可用' };
        const key = state.key ?? await this.options.source.create();
        state = { key, salt: this.options.randomBytes(SALT_BYTES), values: state.key === undefined ? new Map() : state.values };
      }
      const values = new Map(state.values);
      values.set(slot, { value, setAt: this.options.clock.now() });
      this.write({ ...state, values });
      this.state = { ...state, values };
      return { fingerprint: fingerprint(state.salt, value) };
    });
  }

  remove(slot: string): Promise<boolean> {
    return this.serial(() => {
      const state = this.state;
      if (state.key === undefined || !state.values.has(slot)) return Promise.resolve(false);
      const values = new Map(state.values);
      values.delete(slot);
      this.write({ ...state, values });
      this.state = { ...state, values };
      return Promise.resolve(true);
    });
  }

  status(prefix = ''): { slot: string; setAt: number; fingerprint: string }[] {
    const state = this.state;
    if (state.key === undefined) return [];
    return [...state.values].filter(([slot]) => slot.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([slot, { value, setAt }]) => ({ slot, setAt, fingerprint: fingerprint(state.salt, value) }));
  }

  /** 一个密钥位的元数据；没有就 undefined。 */
  entry(slot: string): { setAt: number; fingerprint: string } | undefined {
    const state = this.state;
    const found = state.key === undefined ? undefined : state.values.get(slot);
    return state.key === undefined || found === undefined ? undefined : { setAt: found.setAt, fingerprint: fingerprint(state.salt, found.value) };
  }

  async use<T>(slot: string, fn: (value: string) => Promise<T>): Promise<T | { missing: true }> {
    const entry = this.state.key === undefined ? undefined : this.state.values.get(slot);
    return entry === undefined ? { missing: true } : fn(entry.value);
  }

  /** 逐项比较全部设备令牌哈希，不因命中提前结束；长度不同先各取 SHA-256 再比。 */
  findByDigest(prefix: typeof DEVICE_PREFIX, digest: string): string | null {
    const state = this.state;
    if (state.key === undefined) return null;
    const wanted = createHash('sha256').update(digest, 'utf8').digest();
    let hit: string | null = null;
    for (const [slot, { value }] of state.values) {
      if (!slot.startsWith(prefix)) continue;
      const same = timingSafeEqual(createHash('sha256').update(value, 'utf8').digest(), wanted);
      if (same && hit === null) hit = slot;
    }
    return hit;
  }

  /** 给匹配器的目标：设备令牌哈希不参与；includeShort 只给 health 列出太短的。 */
  targets(includeShort = false): { slot: string; value: string }[] {
    const state = this.state;
    if (state.key === undefined) return [];
    return [...state.values].filter(([slot, { value }]) => !slot.startsWith(DEVICE_PREFIX) && (includeShort || value.length >= MIN_MATCH_LENGTH))
      .map(([slot, { value }]) => ({ slot, value }));
  }

  private write(state: Unlocked): void {
    const entries: VaultFile['entries'] = {};
    for (const [slot, { value, setAt }] of state.values) {
      entries[slot] = { ...sealEntry(state.key, slot, value, this.options.randomBytes(IV_BYTES)), setAt };
    }
    const file: VaultFile = { v: 1, masterKeyId: masterKeyIdOf(state.key), salt: Buffer.from(state.salt).toString('base64'), entries };
    ensurePrivateDir(this.options.dir);
    atomicWrite(this.file, Buffer.from(serializeVaultFile(file), 'utf8'));
  }

  /** 写入一个接一个；前一项失败不挡后一项，失败本身经返回的 Promise 交给调用方。 */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task);
    this.chain = Promise.allSettled([run]);
    return run;
  }
}
